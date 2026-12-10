CREATE OR REPLACE FUNCTION public.create_order_catalogo(p_user_id uuid, p_total_amount numeric, p_items jsonb, p_delivery_address jsonb, p_payment_method text, p_delivery_type text, p_delivery_period text, p_delivery_date date, p_buyer_phone text, p_recipient_phone text, p_metadata jsonb, p_seller_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
  v_current_user_id uuid;
  v_sp_now timestamp;
  v_sp_date date;
  v_sp_hour int;
  v_sp_minute int;
  v_now_minutes int;
  v_item_subtotal numeric := 0;
  v_addons_cards_total numeric := 0;
  v_freight numeric := 0;
  v_discount numeric := 0;
  v_coupon_code text;
  v_coupon record;
  v_coupon_limit numeric;
  v_coupon_expected numeric;
  v_expected_total numeric := 0;
  v_item jsonb;
  v_verified_price numeric;
  v_verified_leve boolean;
  v_variant_id uuid;
  v_product_id uuid;
  v_v_price numeric;
  v_v_promo numeric;
  v_p_price numeric;
  v_p_promo numeric;
  v_p_ativo boolean;
  v_v_active boolean;
  v_parent_ativo boolean;
  v_p_leve boolean;
  v_new_items jsonb := '[]'::jsonb;
  v_i int;
  v_delivery_city text;
  v_city_freight numeric := 0;
  v_city_express numeric := 0;
  v_city_found boolean := false;
  v_recalc_embedded numeric := 0;
  v_recalc_separate numeric := 0;
  v_recalc_freight numeric := 0;
  v_has_leve_mais boolean := false;
  v_has_regular boolean := false;
  v_item_leve boolean;
  v_leve_carrier_used boolean := false;
  v_is_pickup boolean := false;
  v_pickup_unit_id uuid;
  v_pickup_unit record;
  v_eligible_base numeric := 0;
  v_item_promo boolean := false;
  v_allow_leve boolean := false;
  v_allow_promo boolean := true;
  v_max_discount numeric := 0;
  v_item_is_carrier boolean := false;
BEGIN
  v_current_user_id := auth.uid();
  IF p_user_id IS DISTINCT FROM v_current_user_id THEN RAISE EXCEPTION 'User ID mismatch'; END IF;
  IF v_current_user_id IS NOT NULL THEN
    IF p_user_id IS DISTINCT FROM v_current_user_id THEN
       RAISE EXCEPTION 'User ID mismatch: Authenticated users must use their own ID.';
    END IF;
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
      RAISE EXCEPTION 'Order must contain at least one item.';
  END IF;

  v_is_pickup := (p_delivery_type = 'pickup');

  v_sp_now  := NOW() AT TIME ZONE 'America/Sao_Paulo';
  v_sp_date := v_sp_now::date;
  v_sp_hour := EXTRACT(HOUR FROM v_sp_now)::int;
  v_sp_minute := EXTRACT(MINUTE FROM v_sp_now)::int;
  v_now_minutes := v_sp_hour * 60 + v_sp_minute;

  IF p_delivery_date IS NOT NULL AND p_delivery_date < v_sp_date THEN
      RAISE EXCEPTION 'PAST_DATE: Essa data ja passou. Escolha uma nova data.';
  END IF;

  IF p_delivery_date IS NOT NULL AND p_delivery_date = v_sp_date THEN
    IF v_is_pickup AND v_now_minutes > 1140 THEN
        RAISE EXCEPTION 'CUTOFF_EXCEEDED: O horario para retirada no mesmo dia encerrou as 19h (horario de Brasilia). Selecione uma data a partir de amanha.';
    ELSIF NOT v_is_pickup AND v_now_minutes > 1080 THEN
        RAISE EXCEPTION 'CUTOFF_EXCEEDED: O horario para entrega no mesmo dia encerrou as 18h (horario de Brasilia). Selecione uma data a partir de amanha.';
    END IF;
  END IF;

  IF p_delivery_date IS NOT NULL AND p_delivery_date = v_sp_date AND p_delivery_period IS NOT NULL THEN
    IF v_is_pickup THEN
      IF p_delivery_period ILIKE 'manh%' AND v_now_minutes > 720 THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Manha nao esta mais disponivel para retirada hoje (limite 12h). Selecione outro periodo ou data futura.';
      END IF;
      IF p_delivery_period ILIKE 'tard%' AND v_now_minutes > 1140 THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Tarde nao esta mais disponivel para retirada hoje (limite 19h). Selecione outro periodo ou data futura.';
      END IF;
      IF p_delivery_period ILIKE 'noit%' THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Noite nao esta disponivel para retirada na loja. Selecione outro periodo ou data futura.';
      END IF;
    ELSE
      IF p_delivery_period ILIKE 'manh%' AND v_now_minutes > 600 THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Manha nao esta mais disponivel para hoje (limite 10h). Selecione outro periodo ou data futura.';
      END IF;
      IF p_delivery_period ILIKE 'tard%' AND v_now_minutes > 960 THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Tarde nao esta mais disponivel para hoje (limite 16h). Selecione outro periodo ou data futura.';
      END IF;
      IF p_delivery_period ILIKE 'noit%' AND v_now_minutes > 1080 THEN
          RAISE EXCEPTION 'CUTOFF_EXCEEDED: O periodo Noite nao esta mais disponivel para entrega hoje (limite 18h). Selecione outro periodo ou data futura.';
      END IF;
    END IF;
  END IF;

  IF v_is_pickup THEN
    BEGIN
      v_pickup_unit_id := (p_metadata->>'pickup_unit_id')::uuid;
    EXCEPTION WHEN OTHERS THEN v_pickup_unit_id := NULL; END;
    IF v_pickup_unit_id IS NULL THEN
      RAISE EXCEPTION 'PICKUP_UNIT_REQUIRED: Selecione a unidade para retirada.';
    END IF;
    SELECT * INTO v_pickup_unit FROM public.pickup_units WHERE id = v_pickup_unit_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PICKUP_UNIT_INVALID: Unidade de retirada indisponivel.';
    END IF;
  END IF;

  FOR v_i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
    v_item := p_items->v_i;
    IF COALESCE((v_item->>'quantity')::numeric,0) <= 0 OR mod((v_item->>'quantity')::numeric,1) <> 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
    IF COALESCE(v_item->'addons','[]'::jsonb) <> '[]'::jsonb OR COALESCE(v_item->'card','null'::jsonb) <> 'null'::jsonb THEN RAISE EXCEPTION 'CATALOG_ADDONS_UNSUPPORTED'; END IF;
    v_verified_price := NULL;
    v_verified_leve := NULL;
    v_item_promo := false;
    BEGIN
      v_variant_id := (v_item->>'variant_id')::uuid;
    EXCEPTION WHEN OTHERS THEN v_variant_id := NULL; END;

    IF v_variant_id IS NOT NULL THEN
      SELECT pv.price, pv.promotional_price, pv.is_active, p.ativo, p.is_leve_tambem
        INTO v_v_price, v_v_promo, v_v_active, v_parent_ativo, v_p_leve
        FROM product_variants pv
        JOIN produtos_novo p ON p.id = pv.product_id
        WHERE pv.id = v_variant_id;
      IF FOUND THEN
        IF v_v_active = false OR v_parent_ativo = false THEN
          RAISE EXCEPTION 'PRODUCT_INACTIVE: Um dos produtos do pedido nao esta mais disponivel para compra.';
        END IF;
        IF v_v_promo IS NOT NULL AND v_v_promo > 0 AND v_v_promo < v_v_price THEN
          v_verified_price := v_v_promo;
          v_item_promo := true;
        ELSE
          v_verified_price := v_v_price;
        END IF;
        v_verified_leve := COALESCE(v_p_leve, false);
      END IF;
    ELSE
      BEGIN
        v_product_id := (v_item->>'product_id')::uuid;
      EXCEPTION WHEN OTHERS THEN v_product_id := NULL; END;
      IF v_product_id IS NOT NULL THEN
        SELECT preco, promo_preco, ativo, is_leve_tambem
          INTO v_p_price, v_p_promo, v_p_ativo, v_p_leve
          FROM produtos_novo WHERE id = v_product_id;
        IF FOUND THEN
          IF v_p_ativo = false THEN
            RAISE EXCEPTION 'PRODUCT_INACTIVE: Um dos produtos do pedido nao esta mais disponivel para compra.';
          END IF;
          IF v_p_promo IS NOT NULL AND v_p_promo > 0 AND v_p_promo < v_p_price THEN
            v_verified_price := v_p_promo;
            v_item_promo := true;
          ELSE
            v_verified_price := v_p_price;
          END IF;
          v_verified_leve := COALESCE(v_p_leve, false);
        END IF;
      END IF;
    END IF;

    IF v_verified_price IS NOT NULL THEN
      v_item := jsonb_set(v_item, '{price}', to_jsonb(v_verified_price));
      v_item := jsonb_set(v_item, '{unit_price}', to_jsonb(v_verified_price));
    ELSE
      RAISE EXCEPTION 'PRODUCT_INVALID: Produto ou variacao nao encontrado.';
    END IF;
    IF v_verified_leve IS NOT NULL THEN
      v_item := jsonb_set(v_item, '{is_leve_tambem}', to_jsonb(v_verified_leve));
    END IF;
    v_item := jsonb_set(v_item, '{is_promotional}', to_jsonb(v_item_promo));

    v_item_subtotal := v_item_subtotal + v_verified_price * COALESCE((v_item->>'quantity')::numeric, 1);
    v_addons_cards_total := v_addons_cards_total +
      ( COALESCE((SELECT SUM(COALESCE((a->>'price')::numeric, 0) * COALESCE((a->>'quantity')::numeric, 1)) FROM jsonb_array_elements(COALESCE(v_item->'addons','[]'::jsonb)) a), 0)
        + COALESCE((v_item->'card'->'model'->>'price')::numeric, 0)
      ) * COALESCE((v_item->>'quantity')::numeric, 1);
    v_new_items := v_new_items || jsonb_build_array(v_item);
  END LOOP;

  p_items := v_new_items;

  -- Catalogo: entrega normal gratuita; expressa validada pelo banco.
  IF p_delivery_type IS NULL OR p_delivery_type NOT IN ('standard','express') THEN
    RAISE EXCEPTION 'DELIVERY_TYPE_INVALID';
  END IF;
  v_delivery_city := NULLIF(BTRIM(COALESCE(p_delivery_address->>'city','')),'');
  SELECT sc.shipping_cost, sc.price_express INTO v_city_freight, v_city_express
    FROM public.shipping_cities sc WHERE sc.is_active = true
    AND lower(btrim(sc.city_name)) = lower(v_delivery_city) LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'FREIGHT_MISMATCH: Cidade nao atendida.'; END IF;
  v_freight := 0;
  IF p_delivery_type = 'express' THEN
    IF COALESCE(v_city_express,0) <= 0 THEN RAISE EXCEPTION 'EXPRESS_UNAVAILABLE'; END IF;
    v_freight := v_city_express;
  END IF;
  IF ABS(v_freight - COALESCE((p_metadata->>'shipping_cost')::numeric,0)) > 0.02 THEN
    RAISE EXCEPTION 'FREIGHT_MISMATCH: Frete inconsistente. Esperado %, recebido %.', v_freight, p_metadata->>'shipping_cost';
  END IF;
  p_metadata := COALESCE(p_metadata,'{}'::jsonb) || jsonb_build_object('origin','catalogo_vue','shipping_cost',v_freight,'operational_shipping_cost',COALESCE(v_city_freight,0),'express_shipping_cost',v_freight);
  v_city_freight := 0;

  -- ===== Coupon / discount =====
  v_discount := COALESCE((p_metadata->>'discount_amount')::numeric, 0);
  v_coupon_code := NULLIF(UPPER(BTRIM(COALESCE(p_metadata->>'coupon_code',''))), '');
  IF v_coupon_code IS NULL THEN
    IF v_discount <> 0 THEN
      RAISE EXCEPTION 'INVALID_COUPON: Desconto sem cupom nao e permitido.';
    END IF;
  ELSE
    SELECT code, discount_type, discount_value, active, expiry_date, min_value, copy_count, use_count,
           is_first_purchase, allow_leve_mais_products, allow_promotional_products, max_discount
      INTO v_coupon FROM public.coupons WHERE UPPER(code) = v_coupon_code FOR UPDATE;
    IF NOT FOUND OR v_coupon.active IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'INVALID_COUPON: Cupom inexistente ou inativo.';
    END IF;
    IF v_coupon.expiry_date IS NOT NULL AND v_coupon.expiry_date < NOW() THEN
      RAISE EXCEPTION 'EXPIRED_COUPON: Cupom expirado.';
    END IF;
    IF v_item_subtotal + v_addons_cards_total + v_freight < COALESCE(v_coupon.min_value,0) THEN
      RAISE EXCEPTION 'MINIMUM_COUPON: Pedido abaixo do minimo exigido.';
    END IF;
    IF COALESCE(v_coupon.copy_count,0)>0 AND COALESCE(v_coupon.use_count,0)>=COALESCE(v_coupon.copy_count,0) THEN
      RAISE EXCEPTION 'COUPON_LIMIT: Cupom esgotado.';
    END IF;
    IF v_coupon.discount_value IS NULL OR v_coupon.discount_value < 0 THEN
      RAISE EXCEPTION 'INVALID_COUPON: Valor de desconto invalido.';
    END IF;

    v_allow_leve := COALESCE(v_coupon.allow_leve_mais_products, false);
    v_allow_promo := COALESCE(v_coupon.allow_promotional_products, true);
    v_max_discount := COALESCE(v_coupon.max_discount, 0);
    -- Base elegivel = VALOR FINAL dos produtos elegiveis, INCLUINDO o frete
    -- normal embutido por unidade (carrier) em TODAS as modalidades,
    -- inclusive retirada no local (mesmo valor da entrega em Campinas). A
    -- taxa expressa, addons e cartoes nao integram a base. O frete embutido
    -- nao e multiplicado: apenas itens carrier (regular, ou primeiro Leve
    -- Mais quando nao ha regular) embutem o frete da cidade por unidade;
    -- complementos seguem no preco base.
    v_has_regular := false;
    FOR v_i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
      v_item := p_items->v_i;
      IF NOT COALESCE((v_item->>'is_leve_tambem')::boolean, false) THEN
        v_has_regular := true;
      END IF;
    END LOOP;
    v_eligible_base := 0;
    v_leve_carrier_used := false;
    FOR v_i IN 0 .. jsonb_array_length(p_items) - 1 LOOP
      v_item := p_items->v_i;
      v_item_leve := COALESCE((v_item->>'is_leve_tambem')::boolean, false);
      v_item_promo := COALESCE((v_item->>'is_promotional')::boolean, false);
      IF NOT v_item_leve THEN
        v_item_is_carrier := true;
      ELSIF v_has_regular OR v_leve_carrier_used THEN
        v_item_is_carrier := false;
      ELSE
        v_leve_carrier_used := true;
        v_item_is_carrier := true;
      END IF;
      IF v_item_leve AND NOT v_allow_leve THEN
        CONTINUE;
      END IF;
      IF v_item_promo AND NOT v_allow_promo THEN
        CONTINUE;
      END IF;
      v_eligible_base := v_eligible_base +
        ( COALESCE((v_item->>'price')::numeric, 0)
          + CASE WHEN v_item_is_carrier THEN v_city_freight ELSE 0 END
        ) * COALESCE((v_item->>'quantity')::numeric, 1);
    END LOOP;

    v_coupon_limit := v_eligible_base;
    IF v_coupon.discount_type = 'percentage' THEN
      IF v_coupon.discount_value > 100 THEN RAISE EXCEPTION 'INVALID_COUPON: Percentual invalido.'; END IF;
      v_coupon_expected := v_coupon_limit * v_coupon.discount_value / 100;
      IF v_max_discount > 0 THEN
        v_coupon_expected := LEAST(v_coupon_expected, v_max_discount);
      END IF;
      v_coupon_expected := ROUND(LEAST(v_coupon_expected, v_coupon_limit), 2);
    ELSE
      v_coupon_expected := ROUND(LEAST(v_coupon_limit, v_coupon.discount_value), 2);
    END IF;
    RAISE LOG 'create_order coupon check: code=%, eligible_base=%, expected=%, received=%',
      v_coupon_code, v_eligible_base, v_coupon_expected, v_discount;
    IF ABS(v_discount - v_coupon_expected)>0.009 THEN
      RAISE EXCEPTION 'COUPON_MISMATCH: Desconto nao corresponde a regra do cupom.';
    END IF;
    p_metadata := jsonb_set(p_metadata,'{coupon_code}',to_jsonb(v_coupon_code));
  END IF;
  IF v_discount < 0 THEN RAISE EXCEPTION 'INVALID_COUPON: Desconto negativo.'; END IF;
  v_expected_total := v_item_subtotal + v_addons_cards_total + v_freight - v_discount;
  IF v_expected_total <= 0 THEN
    RAISE EXCEPTION 'ZERO_TOTAL: Cupons que zeram a compra exigem fluxo proprio sem cobranca.';
  END IF;
  IF ABS(v_expected_total - p_total_amount) > 0.02 THEN
      RAISE EXCEPTION 'TOTAL_MISMATCH: Valor total inconsistente. Esperado %, recebido %.', v_expected_total, p_total_amount;
  END IF;

  INSERT INTO orders (
    user_id, status, total_amount, items, delivery_address, payment_method,
    delivery_type, delivery_period, delivery_date, buyer_phone, recipient_phone,
    metadata, seller_id, pickup_unit_id, pickup_status, created_at
  ) VALUES (
    p_user_id, 'pending', v_expected_total, p_items, p_delivery_address, p_payment_method,
    p_delivery_type, p_delivery_period, p_delivery_date, p_buyer_phone, p_recipient_phone,
    p_metadata, p_seller_id,
    CASE WHEN v_is_pickup THEN v_pickup_unit_id ELSE NULL END,
    CASE WHEN v_is_pickup THEN 'reserva_confirmada' ELSE NULL END,
    NOW()
  )
  RETURNING to_jsonb(orders.*) INTO v_result;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_order_catalogo(uuid,numeric,jsonb,jsonb,text,text,text,date,text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_catalogo(uuid,numeric,jsonb,jsonb,text,text,text,date,text,text,jsonb,uuid) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
