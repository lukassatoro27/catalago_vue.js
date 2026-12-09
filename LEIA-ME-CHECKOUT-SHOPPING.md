# Checkout no modelo da Shopping de Flores

## O que mudou nesta revisão

O checkout foi reorganizado para seguir a página de compra do projeto Shopping de Flores. A tela anterior usava a mesma sequência de etapas no computador e no celular. Agora cada tamanho de tela apresenta a organização correspondente ao modelo da loja.

### No computador

- Todos os formulários ficam disponíveis na mesma página.
- A coluna principal reúne Seus Dados, Entrega e Mensagem Especial (Cartinha).
- Cupom de Desconto fica em um card próprio, acima do Resumo da Compra.
- O resumo mostra subtotal, frete, desconto e total, com o botão **Ir para Pagamento**.
- A edição de produtos e quantidades permanece na cesta.

### No celular

A sequência passa a ser:

1. **Sua cartinha** — mensagem opcional; pode continuar sem mensagem.
2. **Endereço de entrega** — recebedor, telefone, CEP e endereço.
3. **Data e horário** — modalidade, data e período disponível.
4. **Seus dados** — comprador, e-mail, CPF e telefone.
5. **Revisão e pagamento** — seções com botão Editar, cupom e resumo.

Uma barra mostra o progresso. Os dados permanecem preenchidos quando o cliente volta para editar uma seção.

### Na janela de pagamento

Depois de conferir e criar o pedido, abre a janela **Finalizar Pagamento**, com Pix e Cartão de Crédito. Fechar a janela e clicar em Retomar pagamento volta ao mesmo pedido; não cria automaticamente outro pedido nem outro Pix. O cartão continua usando o formulário oficial do Mercado Pago já integrado no catálogo.

## Detalhes ajustados

O CEP é consultado automaticamente ao completar oito dígitos ou ao sair do campo. CPF, CEP e telefones recebem máscaras. Cidade e UF vêm da consulta do CEP. Data e período só são liberados para um endereço atendido; os períodos aparecem como cartões com nome e horário.

A cartinha ganhou um bloco próprio. O cupom aplicado aparece em destaque com o valor do desconto e um botão para remover. Campos obrigatórios inválidos são destacados e impedem a criação do pedido.

O checkout usa as mesmas chamadas Supabase da versão anterior: `validate-delivery-cep`, `create_order`, `generate-pix`, `process-payment`, `recover-checkout` e `verify-mp-payment`, além dos auxiliares já documentados. Frete único, expressa substituindo normal, conferência de preços, cupom e bloqueios de pagamento pendente foram preservados.

O seletor de entrega normal/expressa continua disponível no checkout para manter a escolha funcional no catálogo. A referência da Shopping apresenta essa escolha na cesta. O pagamento por cartão mantém a interface do Brick, e não o formulário manual antigo. Não foi acrescentado login Google nesta revisão.

## Conferir e instalar

Use `catalogo_shopping_checkout_modelo_shopping.zip` como projeto atualizado. Configure as mesmas variáveis públicas do Supabase e siga os comandos do README: `npm ci`, `npm test`, `npm run build`. A publicação utiliza a pasta `dist/`.

Esta é uma atualização do frontend. Não é necessário executar os SQLs ou publicar as cópias de funções da pasta Supabase para aplicar a mudança de checkout.

A prévia `Previa_Checkout_Shopping.html`, entregue separadamente, serve para conhecer a organização da tela. Ela usa dados fictícios e não gera pedidos, Pix ou pagamentos reais. O projeto do ZIP usa as integrações reais quando configurado.

## Validação

**71 testes aprovados, sem falhas, e compilação TypeScript/Vite aprovada.** Os testes incluem os componentes reais em DOM simulado, com backend e SDK simulados. Foram conferidos os novos riscos de fechamento/reabertura do modal, validação desktop, navegação e edição no celular e respostas atrasadas de CEP.

A inspeção visual final no navegador e a homologação com o Supabase publicado continuam pendentes. Nenhum site, banco, cupom ou função publicada foi alterado e nenhuma cobrança real foi feita nesta entrega. O relatório completo está em `VALIDACAO.md` dentro do ZIP.
