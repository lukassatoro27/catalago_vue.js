# Diagnóstico e contratos — catálogo integrado à Shopping

## 1. Referência e alcance

Esta versão usa como referência **`shopping_finallllll.zip`, snapshot de 19/11/2026**, extraído em `referencia_shopping/fonte`. Mantém o Vue e o Supabase do catálogo, com os produtos existentes em `produtos_novo`. O backup funerário PocketBase tem outros contratos e não foi migrado.

Foram adaptados vitrine, detalhes, cesta com vários produtos e checkout. Isso não equivale a copiar todos os módulos administrativos/PDV da Shopping nem a homologar seu backend. Os arquivos de pagamento e SQL recebidos no pacote não foram publicados. A instalação desta entrega é somente do frontend; veja [supabase/README.md](./supabase/README.md).

## 2. Correções e comportamentos atuais

| Área | Comportamento implementado |
|---|---|
| Aparência | Logo e ativos públicos da Shopping; banners de `site_banners`. Checkout com formulários completos no desktop, cinco etapas apenas no celular, cupom separado do resumo e pagamento em modal. |
| Cesta | Vários produtos/quantidades em `cart.ts`; IDs e quantidades persistidos localmente. Produto indisponível ou quantidade acima do estoque bloqueiam a continuidade. |
| Valores | Produtos e preços são atualizados antes do pedido. Alteração de preço exige nova revisão. O pagamento só recebe o total confirmado pelo servidor. |
| Frete | Um frete no total da cesta. Expressa substitui normal; não se multiplica pela quantidade. |
| Cupom | Compatibilidade com campos opcionais ausentes, cálculo em centavos, respeito a `max_discount`, elegibilidade e primeira compra. |
| Cartão | Brick oficial entrega o token; bandeira e parcelas não são deduzidas por regex. Débito e pré-pago ficam excluídos da configuração do Brick. |
| Pix/estado | Distingue QR de Copia e Cola, aprovado, análise, pendência, recusa e cancelamento. Uma autorização de cartão não é tratada como captura aprovada. |
| Recuperação | Usa `recover-checkout` com token emitido pelo servidor. A recuperação consulta o pagamento existente; não gera outra cobrança. |

O teto de parcelas do checkout é o menor `max_installments` válido entre os itens que informam esse campo. Sem um teto cadastrado, não é criado um limite fixo pelo frontend. As opções finais continuam sujeitas ao Brick e ao backend.

## 3. Entrega, horários e pausas

Fonte local: `src/lib/delivery.ts`, `src/lib/checkoutConfig.ts` e `src/views/Checkout.vue`.

Os cortes usam **America/Sao_Paulo**. Quando `get-server-time` responde, o frontend ajusta seu relógio com esse retorno; sem essa leitura, utiliza o relógio do dispositivo. A validação do servidor continua necessária.

| Regra | Aplicação no frontend |
|---|---|
| Mesmo dia | Até **18:00**, inclusive por minuto. A partir de 18:01, a primeira data passa a ser amanhã. |
| Manhã para hoje | Disponível até 10:00; faixa exibida 08:00–13:00. |
| Tarde para hoje | Disponível até 16:00; faixa exibida 13:00–18:00. |
| Noite para hoje | Até 18:00, somente para Campinas/SP; faixa exibida 18:00–22:00. |
| Datas futuras | Mantêm os períodos ativos recebidos, sem os cortes de hoje. O item legado “Amanhã” é removido da lista, pois a data já é escolhida no calendário. |
| Domingo | Só há pausa quando `system_settings.bloquear_vendas_domingo` está habilitado e o dia atual em SP é domingo. |
| Pausa do dia | `bloquear_vendas_hoje` usa `enabled` e `valid_date`; bloqueia entregas para hoje quando a data configurada coincide com hoje, permitindo escolher data futura. |
| Expressa | Exige CEP validado, `expressPrice > 0`, leitura conhecida de `express_delivery_settings` e ausência de pausa aplicável. O helper avalia `is_disabled`, `disabled_from` e `disabled_until`; na seleção atual, recebe a data corrente. |

Não existe bloqueio incondicional de todos os domingos. As configurações são lidas novamente antes de criar o pedido. Falhas de leitura não alteram configurações do servidor; não demonstram que o serviço está liberado em produção.

O cálculo é `subtotal dos produtos + frete selecionado − desconto`. Os identificadores enviados são `standard`/`express` em `p_delivery_type` e `business-days`/`express` em `metadata.shipping_type`. Retirada não integra este fluxo. O campo `shippingCost` em cada item é informativo: **não somar esse campo por linha**; o frete efetivo do pedido está em `metadata.shipping_cost`.

## 4. Cupom e PROMO90

**PROMO90 é apenas o código. Ele não informa, por si só, “90%”.** O comportamento depende do registro em `coupons` e da regra publicada de `create_order`.

- O código é aparado e convertido para maiúsculas. Os tipos aceitos são `percentage` e `fixed`.
- A validação confere atividade, datas, mínimo e limite de uso; um percentual acima de 100 ou dados inválidos são recusados.
- A prévia comum usa **produtos + frete**, respeita `max_discount` e não ultrapassa a base. Não existe desconto Pix fixo adicional neste checkout.
- Quando `allow_promotional_products` é `false`, a presença de produto promocional impede aplicar o cupom.
- Primeira compra usa o valor autorizado por `validate-first-purchase`, com ações `check` e `reserve`. Um cupom comum que exija validação adicional de CPF não suportada é recusado.
- Alteração de total, CPF, e-mail ou telefone invalida o cupom aplicado e solicita reaplicação.

**Compatibilidade de esquema:** `is_first_purchase`, `require_cpf_validation`, `max_discount`, `allow_promotional_products` e `start_date` só recebem valores padrão quando o banco retorna uma mensagem reconhecida de coluna opcional inexistente. Os padrões são `false`, `false`, `null`, `null` e `null`, respectivamente. Erros de permissão, campos obrigatórios ausentes, duplicidade ou resposta incompleta não desativam regras silenciosamente. Se uma coluna opcional existe, seu valor é usado e validado.

Depois de `create_order`, o cliente confere `total_amount`, `metadata.coupon_code` e `metadata.discount_amount` em centavos. Divergência ou `COUPON_MISMATCH` bloqueia o pagamento; não força um desconto no navegador.

Para investigar o cadastro real do PROMO90, há `diagnostico/Diagnostico_PROMO90_Somente_Leitura.sql` (somente SELECT). Compare o cadastro, as permissões e a definição publicada da RPC. Essa consulta não foi executada no ambiente remoto nesta entrega, e o funcionamento real do PROMO90 não foi confirmado.

## 5. APIs chamadas pelo frontend

O SDK Supabase usa o projeto configurado e sua sessão/chave pública. As Edge Functions abaixo são chamadas com **POST**, JSON, em `/functions/v1/<nome>`. A RPC usa **POST** em `/rest/v1/rpc/create_order`. Leituras de tabelas/views são consultas REST do SDK, não chamadas às APIs PocketBase.

| Função | Corpo principal | Uso/retorno consumido |
|---|---|---|
| `get-server-time` | `{}` | `now`, para ajuste do relógio. |
| `validate-delivery-cep` | `{"cep":"13041670"}` | `valid`, `served`, `shippingCost`, `expressPrice`, `city`, `state`, `street`, `neighborhood`; só libera entrega com cidade/UF e frete válidos. |
| `get-mp-public-key` | `{}` | `publicKey` do Brick. |
| `validate-first-purchase` | Ver abaixo. | `valid`, `eligible`, `coupon.code`, `coupon.discount_amount`; `reservation` exigida ao reservar. |
| `generate-pix` | Ver abaixo. | Status, `payment_id`, `qr_code`/`pix_code`, validade e `resume_token`; também aceita o formato nativo Mercado Pago. |
| `process-payment` | Ver abaixo. | Identificador e status do pagamento tokenizado. |
| `verify-mp-payment` | `{"order_id":"<id-pedido>"}` | Consulta do pagamento quando não há token de recuperação Pix. |
| `recover-checkout` | `{"orderId":"<id-pedido>","resumeToken":"<token-emitido-pelo-servidor>"}` | `order_id`, estado do pedido/pagamento e Pix existente autorizado. |
| `sync-ecommerce-cartinha` | `{"order_id":"<id-pedido>"}` | Solicita sincronização após criar pedido com mensagem; não é condição de aprovação do pagamento. |

### Criação do pedido

Exemplo de formato; IDs, datas, dados e valores abaixo são ilustrativos. Repita os objetos de `p_items` para cada produto. O cupom vai em **`p_metadata`**, não em um parâmetro `p_coupon_code`.

```json
{
  "p_user_id": null,
  "p_total_amount": 235,
  "p_items": [
    {
      "id": "<id-produto>",
      "product_id": "<id-produto>",
      "product_name": "Produto de exemplo",
      "name": "Produto de exemplo",
      "image_url": "<url-publica-do-produto>",
      "price": 100,
      "quantity": 2,
      "size": null,
      "addons": [],
      "bouquet_composition": null,
      "card": null,
      "shippingCost": 20,
      "deliveryType": "express",
      "expressPrice": 35
    }
  ],
  "p_delivery_address": {
    "name": "<destinatario>",
    "recipientName": "<destinatario>",
    "phone": "<telefone>",
    "street": "<logradouro>",
    "number": "<numero>",
    "complement": "",
    "neighborhood": "<bairro>",
    "district": "<bairro>",
    "city": "Campinas",
    "state": "SP",
    "zipCode": "13041670"
  },
  "p_payment_method": "pending",
  "p_delivery_type": "express",
  "p_delivery_period": "Tarde",
  "p_delivery_date": "2026-12-15",
  "p_buyer_phone": "<telefone-comprador>",
  "p_recipient_phone": "<telefone-destinatario>",
  "p_seller_id": null,
  "p_metadata": {
    "email": "comprador@example.com",
    "cpf": "<cpf-sem-formatacao>",
    "buyer_name": "<comprador>",
    "recipient_name": "<destinatario>",
    "delivery_date": "2026-12-15",
    "delivery_period": "Tarde",
    "delivery_period_id": "<id-periodo>",
    "delivery_period_start": "13:00:00",
    "delivery_period_end": "18:00:00",
    "cartinha": null,
    "shipping_cost": 35,
    "express_shipping_cost": 35,
    "shipping_type": "express",
    "delivery_type": "express",
    "subtotal": 200,
    "coupon_code": null,
    "discount_amount": 0,
    "tax": 0,
    "origin": "catalogo_vue",
    "attribution_consent": "denied"
  }
}
```

`p_user_id` vem da sessão, quando houver; `p_seller_id` vem da leitura do vendedor configurado, quando disponível. A RPC deve devolver o pedido com `id`, `total_amount` e `metadata`, como objeto ou lista de um objeto. Se faltar total/metadados, o cliente tenta uma leitura autorizada de `orders`; sem confirmação, bloqueia o pagamento.

### Primeira compra, Pix e cartão

```json
{
  "cpf": "<cpf>",
  "email": "comprador@example.com",
  "phone": "<telefone>",
  "userId": null,
  "orderId": null,
  "cartSubtotal": 235,
  "action": "check"
}
```

Em `validate-first-purchase`, `cartSubtotal` recebe a base elegível, que nesta versão inclui o frete. `action` muda para `reserve` antes de criar o pedido e novamente com o ID do pedido para vincular a reserva.

```json
{
  "orderId": "<id-pedido>",
  "amount": 235,
  "description": "Pedido Catálogo #<id-pedido>",
  "userEmail": "comprador@example.com"
}
```

Em `generate-pix`, `resumeToken` é acrescentado somente quando já foi emitido pelo servidor. `amount` é o total confirmado do pedido.

```json
{
  "orderId": "<id-pedido>",
  "token": "<token-gerado-pelo-brick>",
  "amount": 235,
  "installments": 1,
  "paymentMethodId": "<id-do-meio-retornado-pelo-brick>",
  "issuerId": "<id-do-emissor-quando-presente>",
  "payer": {
    "email": "comprador@example.com",
    "identification": { "type": "CPF", "number": "<cpf>" }
  },
  "idempotencyKey": "<uuid-da-tentativa>"
}
```

Em `process-payment`, `payer` preserva os campos do Brick, com e-mail de fallback do comprador; `issuerId` é opcional. Não são enviados número completo do cartão ou CVV pelo código do checkout.

## 6. Confirmação, recuperação e limites

A confirmação é consultada a cada sete segundos por até dez minutos, pausando na aba oculta; falhas repetidas interrompem o acompanhamento automático. A recuperação persiste somente `orderId`, `resumeToken`, `paymentId` e `createdAt`. Não salva CPF, endereço, itens completos ou dados de cartão nessa referência.

O cliente não repete pagamentos automaticamente. Timeout ou erro HTTP não provam que uma cobrança deixou de existir. Uma nova tentativa só é liberada pelo estado de recusa/cancelamento aplicável ou pela resposta explícita `payment_created: false`; pedidos encerrados permanecem bloqueados. A existência desse campo no cliente não garante que toda função publicada já o emita.

Se o retorno da criação do pedido trouxer ID, ele é guardado mesmo quando a conferência de valores falha. Perda da resposta de `create_order` antes de obter o ID e recuperação de cartão após recarregar dependem de garantias adicionais do backend. A tela de retomada restaura apenas o Pix autorizado salvo neste navegador.

**Nenhum banco remoto, SQL, configuração de frete/cupom ou função publicada foi alterado; não houve deploy nem pagamento real.** A implantação existente ainda precisa confirmar autorização, preços, desconto, estoque, idempotência, webhooks e os contratos listados acima. Consulte [VALIDACAO.md](./VALIDACAO.md) para a execução local e seus limites; este documento não fixa a contagem de testes.


## 7. Revisão do checkout: formulário, celular e modal

A fonte de apresentação continua sendo `CheckoutPage.jsx` e `PaymentMethodModal.jsx` da Shopping. `SmartCheckout.jsx` e o checkout funerário do backup não foram usados como modelo dessa tela.

| Tela | Organização desta versão |
| --- | --- |
| Celular, abaixo de 768 px | Uma etapa visível por vez: Cartinha, Endereço, Data/horário, Seus dados e Revisão. Cupom e resumo aparecem na revisão. |
| Tablet, de 768 a 1.023 px | Todos os cards visíveis, na ordem Cartinha, Entrega, Seus dados e resumo. |
| Desktop, a partir de 1.024 px | Formulários em duas partes da largura, cupom/resumo em uma. Ordem da coluna principal: Seus dados, Entrega e Cartinha. |
| Pagamento | Janela central com Pix e Cartão de Crédito, aberta após `create_order` e conferência do valor. |

O CEP é consultado ao completar oito dígitos após 600 ms, ou imediatamente ao sair do campo. Um identificador de requisição impede que uma resposta atrasada valide outro CEP. Cidade/UF permanecem determinadas pelo serviço; data e período ficam bloqueados antes da confirmação. CPF, CEP e telefones recebem máscaras visuais; o CPF enviado em `p_metadata` continua sem pontuação.

A validação de todas as informações ocorre antes de criar o pedido, inclusive quando o formulário completo é usado no desktop. No celular, cada avanço valida sua seção e a revisão oferece botões Editar. A cartinha é opcional, com ação explícita para continuar sem mensagem. A troca de dia em São Paulo limpa CEP, data e período de um formulário ainda não enviado, preservando os demais campos.

O estado financeiro fica no componente pai. Fechar o modal não limpa `orderId`, total confirmado, Pix, chave de tentativa do cartão ou bloqueio por pagamento pendente/incerto. Ao reabrir, o mesmo pedido é exibido; não são chamados `create_order` ou `generate-pix` automaticamente. O diálogo não fecha enquanto uma operação está em andamento. Com o diálogo fechado, novas submissões ficam bloqueadas tanto no Brick quanto na função de pagamento; um callback tardio do SDK não inicia uma cobrança.

A aparência do formulário de cartão continua sendo a do Brick oficial, para conservar a tokenização e o limite de parcelas do catálogo. O seletor funcional de modalidade normal/expressa permanece no checkout, enquanto a referência original o apresenta na cesta. Não foi acrescentado um botão de login Google sem configurar e homologar esse provedor. Essas diferenças são explícitas: esta revisão reproduz a organização e a apresentação do checkout, mantendo as integrações existentes.

As alterações desta revisão estão em `src/views/Checkout.vue`, `src/components/CheckoutPaymentDialog.vue`, `src/checkout-shopping.css`, na importação de estilos em `src/main.ts` e nos testes de interação. Os contratos de Supabase e os módulos de cálculo de cupom/pagamento não foram substituídos.
