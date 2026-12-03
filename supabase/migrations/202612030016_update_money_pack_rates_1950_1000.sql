-- ============================================================================
-- Migration 0016: Update Official Money Pack Rates (1T = ₦1,950 | 500B = ₦1,000)
--                 + Live Admin-Editable Currency Rate Settings
-- ============================================================================

-- 1. Add dynamic rate columns to money_pack_settings and set to 1T = 1,950 | 500B = 1,000
ALTER TABLE public.money_pack_settings
  ADD COLUMN IF NOT EXISTS rate_per_trillion_ngn INTEGER NOT NULL DEFAULT 1950 CHECK (rate_per_trillion_ngn > 0),
  ADD COLUMN IF NOT EXISTS half_trillion_rate_ngn INTEGER NOT NULL DEFAULT 1000 CHECK (half_trillion_rate_ngn > 0);

UPDATE public.money_pack_settings
SET
  rate_per_trillion_ngn = 1950,
  half_trillion_rate_ngn = 1000
WHERE id = 1;

-- 2. Public read-only RPC for live currency rates (safe for Home page guests + members)
CREATE OR REPLACE FUNCTION public.get_public_money_pack_rates()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rate_1t INTEGER := 1950;
  v_rate_500b INTEGER := 1000;
  v_enabled BOOLEAN := true;
BEGIN
  SELECT
    COALESCE(rate_per_trillion_ngn, 1950),
    COALESCE(half_trillion_rate_ngn, 1000),
    COALESCE(is_enabled, true)
  INTO v_rate_1t, v_rate_500b, v_enabled
  FROM public.money_pack_settings
  WHERE id = 1;

  RETURN jsonb_build_object(
    'rate_per_trillion_ngn', COALESCE(v_rate_1t, 1950),
    'half_trillion_rate_ngn', COALESCE(v_rate_500b, 1000),
    'is_enabled', COALESCE(v_enabled, true)
  );
END;
$$;

-- 3. Update create_trillion_quote_order to enforce live 1T = ₦1,950 & 500B = ₦1,000 rates
CREATE OR REPLACE FUNCTION public.create_trillion_quote_order(
  p_trillions NUMERIC,
  p_lagos_life_username TEXT,
  p_buyer_note TEXT DEFAULT NULL
)
RETURNS public.money_pack_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_trillions NUMERIC := ROUND(COALESCE(p_trillions, 0) * 2) / 2.0;
  v_whole_t INTEGER;
  v_has_half BOOLEAN;
  v_username TEXT := regexp_replace(trim(COALESCE(p_lagos_life_username, '')), '^@', '');
  v_enabled BOOLEAN := true;
  v_base_rate INTEGER := 1950; -- Default ₦1,950 per 1T
  v_half_rate INTEGER := 1000; -- Default ₦1,000 per 500B (0.5T)
  v_base_total INTEGER;
  v_discount INTEGER := 0;
  v_vip_tier TEXT := NULL;
  v_total_price INTEGER;
  v_pack_code TEXT;
  v_pack_label TEXT;
  v_order_code TEXT;
  v_order public.money_pack_orders;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: approved membership required to place an order.';
  END IF;

  SELECT
    COALESCE(is_enabled, true),
    COALESCE(rate_per_trillion_ngn, 1950),
    COALESCE(half_trillion_rate_ngn, 1000)
  INTO v_enabled, v_base_rate, v_half_rate
  FROM public.money_pack_settings
  WHERE id = 1;

  IF COALESCE(v_enabled, false) = false THEN
    RAISE EXCEPTION 'Marketplace currency orders are temporarily paused.';
  END IF;

  IF v_trillions < 0.5 OR v_trillions > 1000 THEN
    RAISE EXCEPTION 'Order amount must be between 0.5T (500B minimum) and 1000T (maximum).';
  END IF;

  IF char_length(v_username) < 2 OR char_length(v_username) > 64 THEN
    RAISE EXCEPTION 'Please enter a valid LagosLife username.';
  END IF;

  v_whole_t := floor(v_trillions)::INTEGER;
  v_has_half := (v_trillions - v_whole_t) >= 0.5;
  v_base_total := (v_whole_t * v_base_rate) + CASE WHEN v_has_half THEN v_half_rate ELSE 0 END;

  -- Apply active VIP membership discount if present
  SELECT tier, discount_percent INTO v_vip_tier, v_discount
  FROM public.vip_memberships
  WHERE user_id = v_uid
    AND expires_at > now();

  v_discount := COALESCE(v_discount, 0);
  v_total_price := ROUND(v_base_total * (100 - v_discount) / 100.0)::INTEGER;
  v_pack_code := CASE WHEN v_trillions = 0.5 THEN '500B' ELSE '1T' END;
  v_pack_label := CASE
    WHEN v_trillions = 0.5 THEN '500B'
    WHEN v_has_half THEN v_whole_t || '.5T'
    ELSE v_whole_t || 'T'
  END;
  v_order_code := 'VTR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.money_pack_orders (
    order_code,
    buyer_id,
    lagos_life_username,
    pack_code,
    pack_label,
    quantity,
    in_game_amount,
    unit_price_ngn,
    total_price_ngn,
    discount_percent,
    vip_tier,
    status,
    buyer_note
  )
  VALUES (
    v_order_code,
    v_uid,
    v_username,
    v_pack_code,
    v_pack_label,
    GREATEST(1, ROUND(v_trillions)::INTEGER),
    ROUND(v_trillions * 1000000000000)::BIGINT,
    CASE WHEN v_trillions = 0.5 THEN v_half_rate ELSE v_base_rate END,
    v_total_price,
    v_discount,
    v_vip_tier,
    'awaiting_payment',
    NULLIF(trim(COALESCE(p_buyer_note, '')), '')
  )
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, target_user_id, metadata)
  VALUES (
    v_uid,
    'money_pack_order_created',
    'money_pack_order',
    v_order.id,
    v_uid,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'pack_label', v_order.pack_label,
      'trillions', v_trillions,
      'discount_percent', v_discount,
      'vip_tier', v_vip_tier,
      'total_price_ngn', v_order.total_price_ngn,
      'lagos_life_username', v_order.lagos_life_username
    )
  );

  RETURN v_order;
END;
$$;

-- 4. Update fixed tier create_money_pack_order RPC to match 500B = ₦1,000 & 1T = ₦1,950
CREATE OR REPLACE FUNCTION public.create_money_pack_order(
  p_pack_code TEXT,
  p_quantity INTEGER DEFAULT 1,
  p_lagos_life_username TEXT DEFAULT NULL,
  p_buyer_note TEXT DEFAULT NULL
)
RETURNS public.money_pack_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_code TEXT := upper(trim(COALESCE(p_pack_code, '')));
  v_qty INTEGER := COALESCE(p_quantity, 1);
  v_username TEXT := trim(COALESCE(p_lagos_life_username, ''));
  v_unit_amount BIGINT;
  v_unit_price INTEGER;
  v_rate_1t INTEGER := 1950;
  v_rate_500b INTEGER := 1000;
  v_pack_label TEXT;
  v_order_code TEXT;
  v_enabled BOOLEAN := true;
  v_order public.money_pack_orders;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: approved membership required to order money packs.';
  END IF;

  SELECT
    COALESCE(is_enabled, true),
    COALESCE(rate_per_trillion_ngn, 1950),
    COALESCE(half_trillion_rate_ngn, 1000)
  INTO v_enabled, v_rate_1t, v_rate_500b
  FROM public.money_pack_settings
  WHERE id = 1;

  IF COALESCE(v_enabled, false) = false THEN
    RAISE EXCEPTION 'Money pack orders are temporarily paused.';
  END IF;

  IF v_qty < 1 OR v_qty > 20 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 20.';
  END IF;

  IF v_username = '' THEN
    SELECT lagos_life_username INTO v_username
    FROM public.profiles
    WHERE id = v_uid;
  END IF;

  IF char_length(trim(COALESCE(v_username, ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter a valid LagosLife username.';
  END IF;

  CASE v_code
    WHEN '100B' THEN v_unit_amount := 100000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 0.2)::INTEGER);
    WHEN '200B' THEN v_unit_amount := 200000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 0.4)::INTEGER);
    WHEN '300B' THEN v_unit_amount := 300000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 0.6)::INTEGER);
    WHEN '400B' THEN v_unit_amount := 400000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 0.8)::INTEGER);
    WHEN '500B' THEN v_unit_amount := 500000000000;  v_unit_price := v_rate_500b;
    WHEN '600B' THEN v_unit_amount := 600000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 1.2)::INTEGER);
    WHEN '700B' THEN v_unit_amount := 700000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 1.4)::INTEGER);
    WHEN '800B' THEN v_unit_amount := 800000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 1.6)::INTEGER);
    WHEN '900B' THEN v_unit_amount := 900000000000;  v_unit_price := GREATEST(100, ROUND(v_rate_500b * 1.8)::INTEGER);
    WHEN '1T'   THEN v_unit_amount := 1000000000000; v_unit_price := v_rate_1t;
    ELSE
      RAISE EXCEPTION 'Invalid money pack tier: %', v_code;
  END CASE;

  v_pack_label := CASE WHEN v_qty > 1 THEN v_qty || 'x ' || v_code ELSE v_code END;
  v_order_code := 'VTR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.money_pack_orders (
    order_code,
    buyer_id,
    lagos_life_username,
    pack_code,
    pack_label,
    quantity,
    in_game_amount,
    unit_price_ngn,
    total_price_ngn,
    status,
    buyer_note
  )
  VALUES (
    v_order_code,
    v_uid,
    v_username,
    v_code,
    v_pack_label,
    v_qty,
    v_unit_amount * v_qty,
    v_unit_price,
    v_unit_price * v_qty,
    'awaiting_payment',
    NULLIF(trim(COALESCE(p_buyer_note, '')), '')
  )
  RETURNING * INTO v_order;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, target_user_id, metadata)
  VALUES (
    v_uid,
    'money_pack_order_created',
    'money_pack_order',
    v_order.id,
    v_uid,
    jsonb_build_object(
      'order_code', v_order.order_code,
      'pack_label', v_order.pack_label,
      'total_price_ngn', v_order.total_price_ngn,
      'lagos_life_username', v_order.lagos_life_username
    )
  );

  RETURN v_order;
END;
$$;

-- 5. Upgrade admin_update_money_pack_settings so Admin can also adjust 1T & 500B prices anytime
DROP FUNCTION IF EXISTS public.admin_update_money_pack_settings(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN);
CREATE OR REPLACE FUNCTION public.admin_update_money_pack_settings(
  p_bank_name TEXT,
  p_account_number TEXT,
  p_account_name TEXT,
  p_whatsapp_number TEXT,
  p_telegram_url TEXT DEFAULT 'https://t.me/VatarLifeStyleBySoft',
  p_is_enabled BOOLEAN DEFAULT true,
  p_rate_per_trillion_ngn INTEGER DEFAULT NULL,
  p_half_trillion_rate_ngn INTEGER DEFAULT NULL
)
RETURNS public.money_pack_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_settings public.money_pack_settings;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  IF p_rate_per_trillion_ngn IS NOT NULL AND p_rate_per_trillion_ngn < 100 THEN
    RAISE EXCEPTION '1T price must be at least ₦100.';
  END IF;

  IF p_half_trillion_rate_ngn IS NOT NULL AND p_half_trillion_rate_ngn < 50 THEN
    RAISE EXCEPTION '500B price must be at least ₦50.';
  END IF;

  UPDATE public.money_pack_settings
  SET
    bank_name = trim(COALESCE(p_bank_name, '')),
    account_number = trim(COALESCE(p_account_number, '')),
    account_name = trim(COALESCE(p_account_name, '')),
    whatsapp_number = regexp_replace(trim(COALESCE(p_whatsapp_number, '')), '[^0-9]', '', 'g'),
    telegram_url = trim(COALESCE(p_telegram_url, 'https://t.me/VatarLifeStyleBySoft')),
    is_enabled = COALESCE(p_is_enabled, true),
    rate_per_trillion_ngn = COALESCE(p_rate_per_trillion_ngn, rate_per_trillion_ngn, 1950),
    half_trillion_rate_ngn = COALESCE(p_half_trillion_rate_ngn, half_trillion_rate_ngn, 1000),
    updated_by = v_uid
  WHERE id = 1
  RETURNING * INTO v_settings;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, metadata)
  VALUES (
    v_uid,
    'money_pack_settings_updated',
    'money_pack_settings',
    NULL,
    jsonb_build_object(
      'bank_name', v_settings.bank_name,
      'is_enabled', v_settings.is_enabled,
      'rate_per_trillion_ngn', v_settings.rate_per_trillion_ngn,
      'half_trillion_rate_ngn', v_settings.half_trillion_rate_ngn
    )
  );

  RETURN v_settings;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_money_pack_rates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_money_pack_rates() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_trillion_quote_order(NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_trillion_quote_order(NUMERIC, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.create_money_pack_order(TEXT, INTEGER, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_money_pack_order(TEXT, INTEGER, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_money_pack_settings(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_money_pack_settings(TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INTEGER, INTEGER) TO authenticated;
