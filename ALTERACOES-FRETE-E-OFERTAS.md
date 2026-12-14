# Alterações no catálogo — Shopping de Flores

- Vitrine: seção agora se chama **Ofertas Exclusivas** (sem a palavra Umbler); marcador público de categoria 'Exclusivo Umbler' foi removido. A flag `exclusivo_umbler` e o gerenciamento administrativo permanecem intactos.
- Todos os cartões de produtos exibem **FRETE GRÁTIS** (entrega normal); a página do produto e o carrinho reforçam o benefício.
- Checkout: entrega normal já estava configurada com `standardShipping=0` após validação do CEP e continua assim. A entrega expressa mantém o adicional retornado por `validate-delivery-cep` e agora tem botão maior, com estado selecionado, valor extra e selo 'Até 3 horas*'.
- A indicação de até 3 horas é **comercial/visual**, sujeita a pagamento, disponibilidade e confirmação; não altera as regras de agenda nem valida esse prazo automaticamente no backend. Confirme a capacidade operacional antes da publicação. Se a operação exigir compromisso rígido de 3 horas, implemente validação no backend e no agendamento primeiro.
- Mantida validação de cidade atendida, cobrança de expressa, quantidade e integração do pedido. Não alteramos Supabase, banco de dados nem preços base.

## Validação
Não foi possível executar `npm run build` porque `vue-tsc` não estava instalado (a instalação de dependências não foi concluída neste ambiente). Execute `npm ci && npm run build && npm test` antes de publicar.
