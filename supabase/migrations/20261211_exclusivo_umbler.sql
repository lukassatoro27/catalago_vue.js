BEGIN;
ALTER TABLE public.produtos_novo ADD COLUMN IF NOT EXISTS exclusivo_umbler boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_produtos_novo_umbler ON public.produtos_novo (exclusivo_umbler) WHERE exclusivo_umbler;
INSERT INTO public.produtos_novo (nome,slug,descricao,preco,promo_preco,ativo,exclusivo_umbler)
SELECT v.nome,v.slug,v.nome,v.preco,v.promo,false,true FROM (VALUES
('10 Rosas Colombianas + Ferrero Rocher','10-rosas-colombianas-ferrero-rocher-umbler',329.90,179.00),
('6 Rosas + Ferrero Rocher','6-rosas-ferrero-rocher-umbler',219.00,129.00),
('3 Rosas + Ferrero Rocher','3-rosas-ferrero-rocher-umbler',129.00,79.00)
) v(nome,slug,preco,promo) WHERE NOT EXISTS (SELECT 1 FROM public.produtos_novo p WHERE p.slug=v.slug);
COMMIT;
NOTIFY pgrst, 'reload schema';
