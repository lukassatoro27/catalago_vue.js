# Entrega normal gratuita no catálogo Vue
Após validar CEP e cidade atendida, o checkout aplica frete normal zero, inclusive nos itens, metadados e total. A entrega expressa continua opcional e usa a tarifa retornada pelo serviço de CEP. Não há tentativa automática de reenviar pedidos rejeitados.

## Implantação obrigatória no Supabase
A função create_order de produção não está incluída neste projeto. A regra autoritativa precisa reconhecer a gratuidade para o catálogo Vue, com escopo validado no servidor, e calcular frete normal zero, preservando validação de CEP, tarifa expressa, cupons e total. Não confiar apenas no campo origin enviado pelo cliente. Não substituir a RPC pela migração histórica de cupom. Não desabilitar FREIGHT_MISMATCH. Se o servidor continuar exigindo 40, rejeitará também zero; não publicar antes de homologar.

Consulta somente leitura para obter a função real:
```sql
SELECT pg_get_functiondef(p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='create_order';
```
