# Shopping de Flores — catálogo Vue com checkout no modelo da loja

Esta versão mantém **Vue 3, Vite e o Supabase existente**, consultando os produtos de `public.produtos_novo`. A referência de aparência e regras é o projeto **Shopping**, recebido em `shopping_finallllll.zip`, snapshot de **19/11/2026**. A interface foi adaptada a partir de `referencia_shopping/fonte/apps/web`, especialmente `HomePage`, `Header`, `ProductCard`, `ProductPage`, `CheckoutPage` e seus auxiliares.

O backup funerário React/Express/PocketBase é outro sistema: não é a fonte desta versão e nenhum banco, cliente, pedido ou credencial dele foi importado.

## O que esta versão oferece

- Identidade Shopping: logo original, cabeçalho com busca, faixa de categorias, banners atuais de `site_banners`, carrosséis, cards, galeria e rodapé. As imagens dos produtos continuam vindo do catálogo existente.
- Busca, categorias, ordenação, ofertas e carregamento de mais produtos. Os carrosséis usam `carrossel_categoria`, quando cadastrado; sem esse agrupamento, há uma apresentação por categorias disponíveis.
- **Cesta com vários produtos**, quantidades, remoção, subtotal e revisão de disponibilidade. O navegador persiste somente IDs e quantidades da cesta; os produtos e preços são consultados novamente.
- Checkout conforme a organização da Shopping: no computador, formulários completos e resumo lateral; no celular, Cartinha → Endereço → Data/horário → Seus dados → Revisão. O pagamento abre em uma janela após a criação e conferência do pedido. Produtos, quantidades, preços e regras são conferidos novamente antes de criar o pedido.
- CEP automático, máscaras de CPF/telefone/CEP, períodos em cartões, cupom em card separado e edição por seção na revisão móvel. Fechar e reabrir o pagamento preserva o mesmo pedido e o Pix existente.
- Um frete por pedido: a entrega expressa **substitui** o frete normal. Não se soma frete por unidade ou por linha da cesta.
- Cupons, Pix, cartão de crédito pelo Card Payment Brick e recuperação de um Pix autorizado neste navegador. Não há confirmação de pagamento baseada apenas na exibição de um QR Code.

O fluxo ativo aceita entrega `standard` ou `express`; **retirada não foi implementada neste checkout**. A adaptação não reproduz todos os módulos administrativos, PDV, assinaturas, favoritos ou personalizadores do projeto Shopping. Nos itens enviados ao pedido, `size`, `card` e `bouquet_composition` são `null`, e `addons` é uma lista vazia.

Veja [LEIA-ME-CHECKOUT-SHOPPING.md](./LEIA-ME-CHECKOUT-SHOPPING.md) para as diferenças desta revisão e a prévia demonstrativa.

## Executar e compilar

Use Node.js **24.15 ou posterior na linha 24**, ou **22.22.2 ou posterior na linha 22**, conforme as dependências de testes do lockfile.

```bash
npm ci
npm run dev
```

```bash
npm test
npm run build
npm run preview
```

`npm run build` executa TypeScript e gera `dist/`. Os cenários e o resultado final da validação estão em [VALIDACAO.md](./VALIDACAO.md); os testes usam respostas simuladas e não efetuam cobranças reais.

### Configuração pública do frontend

Configure a URL do **mesmo Supabase usado pela Shopping** e uma chave pública de acesso:

| Variável | Finalidade |
|---|---|
| `VITE_SUPABASE_URL` | URL HTTPS do projeto existente. |
| `VITE_SUPABASE_ANON_KEY` **ou** `VITE_SUPABASE_PUBLISHABLE_KEY` | Chave pública do projeto. |

`vite.config.ts` também aceita os aliases públicos `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_PUBLISHABLE_KEY` e `SUPABASE_ANON_KEY`. Não inclua token privado Mercado Pago, `service_role` ou credenciais de banco no frontend.

Para hospedar, use o build Vite e a pasta `dist/`; `vercel.json` já contém a reescrita das rotas da SPA. Variáveis Vite são incorporadas no build: uma mudança de configuração exige recompilar o frontend.

**A instalação desta versão é do frontend. Ela usa as funções já publicadas na Shopping; não exige executar SQL ou publicar as cópias de Edge Functions incluídas neste pacote.** Leia [supabase/README.md](./supabase/README.md) antes de usar qualquer arquivo dessa pasta.

## Rotas

| Rota | Uso |
|---|---|
| `/`, `/catalogo`, `/produtos` | Vitrine e filtros. |
| `/catalogo/produto/:slug`, `/produto/:slug` | Detalhes; o identificador também pode ser o ID. |
| `/carrinho` | Cesta com vários produtos. |
| `/checkout` | Compra dos itens da cesta. |
| `/checkout/:id` | Compatibilidade com compra direta de um produto. |
| `/retomar-pagamento` | Recuperação do Pix salvo neste navegador, mediante token emitido pelo servidor. |
| `/admin/catalogo/login`, `/admin/catalogo/:section?` | Painel legado do catálogo; mantém suas dependências e autorização próprias. |

## Dependências da Shopping

O frontend lê `produtos_novo`, `site_banners`, `categories`, `categories_with_stats`, `delivery_periods`, `coupons`, `system_settings`, `express_delivery_settings` e o ID de vendedor em `profiles`. `orders` é consultada como alternativa somente quando `create_order` não devolver total e metadados suficientes. O painel legado usa `digital_catalog_*` e não substitui o gerenciador principal da Shopping.

As operações de compra são a RPC **`create_order`** e as Edge Functions **`validate-delivery-cep`**, **`validate-first-purchase`**, **`get-server-time`**, **`get-mp-public-key`**, **`generate-pix`**, **`process-payment`**, **`verify-mp-payment`**, **`recover-checkout`** e **`sync-ecommerce-cartinha`**. Os corpos das chamadas, regras de cupom/entrega e limites estão em [DIAGNOSTICO-E-CORRECOES.md](./DIAGNOSTICO-E-CORRECOES.md).

Não houve alteração remota de dados, migração, publicação do site/Edge Functions ou pagamento real nesta entrega. Build e testes locais não homologam o Supabase, as políticas de acesso, os webhooks ou a conta Mercado Pago publicados. Os documentos em `docs/historico/` pertencem a versões anteriores e não substituem as instruções atuais.
