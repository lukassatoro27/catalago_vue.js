-- DIAGNÓSTICO SOMENTE DE LEITURA — PROMO90
-- Executar no SQL Editor do MESMO projeto Supabase configurado na Vercel.
-- Não cria/edita cupons, pedidos, funções ou permissões.
-- Enviar o JSON retornado para conferir a regra real do cupom e da create_order.
-- Se coupons não existir, o erro também identifica uma dependência ausente.

SELECT jsonb_build_object(
  'consultado_em', now(),
  'cupom_pesquisado', 'PROMO90',
  'cadastros_encontrados', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'code', to_jsonb(c)->'code',
      'discount_type', to_jsonb(c)->'discount_type',
      'discount_value', to_jsonb(c)->'discount_value',
      'max_discount', to_jsonb(c)->'max_discount',
      'min_value', to_jsonb(c)->'min_value',
      'active', to_jsonb(c)->'active',
      'start_date', to_jsonb(c)->'start_date',
      'expiry_date', to_jsonb(c)->'expiry_date',
      'copy_count', to_jsonb(c)->'copy_count',
      'use_count', to_jsonb(c)->'use_count',
      'final_use_count', to_jsonb(c)->'final_use_count',
      'is_first_purchase', to_jsonb(c)->'is_first_purchase',
      'require_cpf_validation', to_jsonb(c)->'require_cpf_validation',
      'allow_promotional_products', to_jsonb(c)->'allow_promotional_products'
    )), '[]'::jsonb)
    FROM public.coupons c
    WHERE upper(btrim(to_jsonb(c)->>'code')) = 'PROMO90'
  ),
  'colunas_coupons', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('nome', column_name, 'tipo', data_type) ORDER BY ordinal_position), '[]'::jsonb)
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='coupons'
  ),
  'create_order_publicada', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'assinatura', pg_get_function_identity_arguments(p.oid),
      'definicao', pg_get_functiondef(p.oid)
    )), '[]'::jsonb)
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='create_order' AND p.prokind='f'
  ),
  'tabelas_checkout_presentes', (
    SELECT coalesce(jsonb_agg(table_name ORDER BY table_name), '[]'::jsonb)
    FROM information_schema.tables
    WHERE table_schema='public'
      AND table_name IN ('produtos_novo','delivery_periods','orders','coupons')
  ),
  'seguranca_coupons', (
    SELECT jsonb_build_object('rls_ativo', c.relrowsecurity, 'rls_forcado', c.relforcerowsecurity)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname='coupons' AND c.relkind IN ('r','p')
  ),
  'privilegios_leitura_coupons', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('role', grantee, 'privilegio', privilege_type)), '[]'::jsonb)
    FROM information_schema.role_table_grants
    WHERE table_schema='public' AND table_name='coupons'
      AND grantee IN ('anon','authenticated','PUBLIC') AND privilege_type='SELECT'
  ),
  'politicas_leitura_coupons', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'nome', policyname, 'roles', roles, 'operacao', cmd, 'condicao', qual
    )), '[]'::jsonb)
    FROM pg_policies
    WHERE schemaname='public' AND tablename='coupons' AND cmd IN ('SELECT','ALL')
  )
) AS diagnostico_promocao;
