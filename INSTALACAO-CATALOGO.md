# Checkout independente do catálogo
1. Execute somente supabase/migrations/20261210_create_order_catalogo.sql no SQL Editor do projeto atual.
2. Publique o frontend Vue deste ZIP. Não publique as Edge Functions compartilhadas nem snapshots antigos.
3. Teste entrega normal (Pix = produtos menos cupom), expressa (adiciona price_express), cidade inválida e preços adulterados. Confira total_amount e Pix no ambiente de teste.
4. Teste também o site original sem alterações. A RPC nova grava na mesma tabela orders, com metadata.origin=catalogo_vue.

A nova RPC é pública para permitir checkout de convidados: qualquer pessoa pode acessar a oferta de frete grátis do catálogo; não é uma autorização restrita a domínio. Complementos e cartões pagos não são aceitos pela RPC nova. Cupons mantêm regras da função fornecida, com frete normal zerado; homologar especialmente primeira compra, expressa e produtos Leve Mais. Não há execução em banco real nesta entrega. Para rollback, reverta o frontend e remova apenas a RPC nova se não utilizada.
