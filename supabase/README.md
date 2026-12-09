# Arquivos Supabase recebidos — não são uma instalação do checkout

**Esta versão deve ser instalada como frontend Vue. Ela chama as funções já publicadas no Supabase da Shopping. Não é necessário executar SQL ou publicar as cópias de funções desta pasta para usar a adaptação visual e a cesta.**

Os caminhos foram preservados para comparação e histórico:

| Arquivo/pasta | Situação |
|---|---|
| `schema.sql` | Esquema legado do catálogo. Não instala o checkout moderno da Shopping. |
| `LEIA-ANTES-PRODUTOS.sql` | Orientações recebidas sobre o catálogo; não autoriza migrar os produtos existentes. |
| `referencia/` | Snapshot anterior de `create_order`, mantido fora de migrações executáveis. Não representa necessariamente a função publicada. |
| `functions/generate-pix/` e `functions/process-payment/` | Cópias locais herdadas da revisão anterior. Não foram implantadas por esta entrega nem devem substituir automaticamente as versões em produção. |
| `migrations/` | Contém a orientação de referência; esta entrega não propõe migração do checkout. |

Não execute `supabase db push`, `schema.sql` ou `supabase functions deploy` indiscriminadamente como etapa de instalação deste pacote. Qualquer mudança futura de backend exige comparar a versão realmente publicada e seus consumidores antes de preparar uma alteração específica.

As dependências e os corpos das chamadas estão em [DIAGNOSTICO-E-CORRECOES.md](../DIAGNOSTICO-E-CORRECOES.md). Os snapshots desta pasta não incluem todas as funções, políticas, triggers e webhooks necessários; sua presença também não demonstra homologação do ambiente real.

Configure somente a URL e a chave pública do Supabase no frontend. Tokens privados de pagamento e credenciais privilegiadas permanecem no backend; nenhum valor secreto foi incluído na documentação.
