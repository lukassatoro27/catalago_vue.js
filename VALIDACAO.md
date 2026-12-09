# Validação — catálogo no padrão Shopping de Flores

Revisão concluída em 09/12/2026. Este relatório descreve a validação da cópia entregue, não uma publicação no site ou uma homologação do banco em produção.

## Resultado executado

| Verificação | Resultado |
| --- | --- |
| `npm test` | **66 testes aprovados; nenhuma falha, cancelamento ou teste ignorado.** |
| `npm run build` | **Aprovado:** verificação TypeScript com `vue-tsc --noEmit` e compilação Vite. |
| Ambiente | Node.js 24.22.3; Vite 7.3.8; dependências fixadas no `package-lock.json`. |
| Compilação | 1.659 módulos; JavaScript de aproximadamente 450 kB e CSS de 53,6 kB, antes da compressão. |

## Fluxo de compra testado

Oito cenários montam os componentes Vue reais de checkout e cartão em DOM simulado (jsdom), com Supabase e SDK do Mercado Pago simulados. O acesso à rede é proibido nesses testes.

1. Entrega, CEP, data e comprador; aplicação de cupom com teto; criação do pedido; Pix pendente e posterior confirmação de pagamento.
2. Total do servidor diferente do apresentado: bloqueia pagamento e impede repetir a criação do pedido nessa mesma tela depois de receber seu identificador.
3. Cartão pelo Card Payment Brick: usa o total confirmado, encaminha token, emissor e parcelas e consulta o pedido. Confere mínimo de uma parcela, limite cadastrado e exclusão de débito/pré-pago.
4. Resposta explícita `payment_created: false`: remove o Pix anterior e libera nova escolha de pagamento. Um erro de rede, isoladamente, não produz esse efeito.
5. Pix com prazo ultrapassado: oculta o código e mantém o pedido bloqueado mesmo quando a recuperação retorna `can_regenerate`. Um cancelamento confirmado encerra o pedido nessa tela.
6. Cesta com dois produtos e quantidades diferentes: subtotal de R$ 350,00 e um único frete normal de R$ 20,00, total de R$ 370,00. A cesta é descontada somente após confirmação de pagamento.
7. Cesta com entrega expressa: R$ 35,00 substituem o frete normal de R$ 20,00, total de R$ 385,00. O campo `subtotal` permanece R$ 350,00, sem frete.
8. CPF inválido: bloqueia o avanço e não cria pedido nem pagamento.

Os demais testes cobrem cálculo e arredondamento de cupons, limites e validade, compatibilidade das colunas de `coupons`, respostas Pix, divergência de total/desconto, erros HTTP, carregamento do SDK, agenda em São Paulo, pausas de venda, suspensão da expressa e recuperação do Pix vinculada ao pedido correto.

## Referência visual e limites

O visual foi adaptado a partir do código `shopping_finallllll.zip`, cuja referência salva é de 19/11/2026. O site público Shopping de Flores também foi aberto para conferir cabeçalho, cores, navegação, banner e disposição dos produtos. Banners e produtos da versão entregue vêm das tabelas atuais configuradas no Supabase.

A prévia local da versão alterada não pôde ser aberta no navegador remoto: o endereço local recusou a conexão. Portanto, **não foi concluída uma inspeção visual da versão entregue no navegador**, nem uma conferência visual de todos os tamanhos de tela. Compilação e testes DOM passaram; a aparência final deve ser conferida na homologação com os dados reais e no celular.

## Cupom PROMO90

O nome do cupom não determina seu desconto. O cadastro real não foi consultado ou modificado nesta revisão.

O PROMO90 dos testes é uma fixture fictícia de **10% com teto de R$ 10,00**, utilizada para conferir R$ 100,00 em produto + R$ 20,00 em entrega − R$ 10,00 de desconto = R$ 110,00. Isso não afirma que essa seja a regra comercial do cupom real.

A compatibilidade foi testada com o esquema de nove colunas encontrado no código da Shopping e com as cinco regras opcionais presentes no catálogo recebido. Somente uma coluna opcional explicitamente ausente na resposta do banco pode ser retirada da consulta; erros de permissão, erros genéricos e campos obrigatórios continuam bloqueando a validação. Regras opcionais existentes continuam sendo respeitadas.

## O que não foi executado

- Nenhuma publicação no site, migração de banco ou alteração de produto, preço, estoque ou cupom.
- Nenhum pedido, Pix, pagamento ou mensagem real.
- Nenhuma substituição das funções publicadas no Supabase.
- Nenhuma comprovação de que o backend atualmente publicado coincide integralmente com o código de referência recebido.

O frontend confere o total e o desconto retornados por `create_order`. Essa conferência não substitui a validação de preços, frete, cupom, estoque e identidade no servidor. O SQL de referência recebido não prova qual versão está publicada. A consulta `diagnostico/Diagnostico_PROMO90_Somente_Leitura.sql` ajuda a conferir o cadastro e a definição real antes da homologação.

## Conteúdo do pacote

Fontes Vue, testes, lockfile, exemplo de configuração pública, guias, diagnóstico somente de leitura e arquivos Supabase recebidos para referência. Não inclui `node_modules`, build configurado, arquivo de ambiente privado, dados de clientes ou banco do backup funerário. A prévia isolada com produtos ilustrativos também fica fora da entrega.

Para instalar esta versão, configurar as variáveis públicas para o mesmo projeto Supabase da Shopping, executar `npm ci`, `npm test` e `npm run build` e publicar o frontend pelo processo habitual. Os arquivos SQL e funções recebidos não precisam ser executados ou republicados para essa adaptação visual.
