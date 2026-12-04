-- ============================================================================
-- Migration 0017: Flutterwave Live Gateway, FIFO Auto-Disbursement Queue,
--                 Live 1T/NGN Currency Price Chart & Buy/Sell Trading Desk
-- ============================================================================
-- SECURITY NOTE:
-- Live Secret Keys (`FLWSECK-...`) are NEVER stored in migration files or Git.
-- They are stored strictly in `public.gateway_private_secrets` (zero SELECT grants)
-- via `public.admin_configure_flutterwave_vault(...)` over TLS.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA extensions;

-- ============================================================================
-- 1. EXPAND MONEY PACK SETTINGS FOR FLUTTERWAVE & LIVE TRADING DESK
-- ============================================================================
ALTER TABLE public.money_pack_settings
  ADD COLUMN IF NOT EXISTS rate_per_trillion_ngn INTEGER NOT NULL DEFAULT 1950 CHECK (rate_per_trillion_ngn > 0),
  ADD COLUMN IF NOT EXISTS half_trillion_rate_ngn INTEGER NOT NULL DEFAULT 1000 CHECK (half_trillion_rate_ngn > 0),
  ADD COLUMN IF NOT EXISTS flutterwave_public_key TEXT NOT NULL DEFAULT 'FLWPUBK-5ffeabe42dcfaf007294095142cb164f-X',
  ADD COLUMN IF NOT EXISTS flutterwave_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pass_gateway_fee BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sell_rate_per_trillion_ngn INTEGER NOT NULL DEFAULT 1450 CHECK (sell_rate_per_trillion_ngn > 0),
  ADD COLUMN IF NOT EXISTS sell_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS daily_sell_limit_trillions NUMERIC(12, 2) NOT NULL DEFAULT 100 CHECK (daily_sell_limit_trillions >= 0),
  ADD COLUMN IF NOT EXISTS collector_lagos_life_username TEXT NOT NULL DEFAULT 'BigBroda_Soft',
  ADD COLUMN IF NOT EXISTS auto_disburse_enabled BOOLEAN NOT NULL DEFAULT true;

UPDATE public.money_pack_settings
SET
  rate_per_trillion_ngn = CASE WHEN rate_per_trillion_ngn = 2000 THEN 1950 ELSE rate_per_trillion_ngn END,
  half_trillion_rate_ngn = CASE WHEN half_trillion_rate_ngn = 1100 THEN 1000 ELSE half_trillion_rate_ngn END,
  flutterwave_public_key = COALESCE(NULLIF(btrim(flutterwave_public_key), ''), 'FLWPUBK-5ffeabe42dcfaf007294095142cb164f-X'),
  updated_at = now()
WHERE id = 1;

-- ============================================================================
-- 2. PRIVATE SERVER-ONLY GATEWAY VAULT & IDEMPOTENT PAYMENT LEDGER
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.gateway_private_secrets (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  flutterwave_secret_key TEXT NOT NULL DEFAULT '',
  flutterwave_encryption_key TEXT NOT NULL DEFAULT '',
  flutterwave_webhook_hash TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.gateway_private_secrets (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.gateway_private_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.gateway_private_secrets FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.verified_gateway_payments (
  flutterwave_tx_id TEXT PRIMARY KEY,
  tx_ref TEXT NOT NULL UNIQUE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('money_pack', 'vip_upgrade', 'wallet_deposit')),
  target_id UUID NOT NULL,
  amount_paid_ngn NUMERIC(18, 2) NOT NULL,
  raw_currency TEXT NOT NULL DEFAULT 'NGN',
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.verified_gateway_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.verified_gateway_payments FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 3. EXPAND MONEY PACK ORDERS & VIP REQUESTS FOR INSTANT GATEWAY + FIFO QUEUE
-- ============================================================================
ALTER TABLE public.money_pack_orders
  DROP CONSTRAINT IF EXISTS money_pack_orders_status_check;

ALTER TABLE public.money_pack_orders
  ADD CONSTRAINT money_pack_orders_status_check CHECK (
    status IN (
      'awaiting_payment',
      'payment_submitted',
      'paid_queued',
      'sending',
      'completed',
      'rejected',
      'cancelled'
    )
  );

ALTER TABLE public.money_pack_orders
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'flutterwave' CHECK (
    payment_method IN ('flutterwave', 'wallet', 'manual_bank')
  ),
  ADD COLUMN IF NOT EXISTS payment_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS gateway_tx_ref TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS flutterwave_tx_id TEXT,
  ADD COLUMN IF NOT EXISTS gateway_fee_ngn INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payable_total_ngn INTEGER,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_in_game_amount BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS money_pack_orders_fifo_queue_idx
  ON public.money_pack_orders (status, paid_at ASC, created_at ASC)
  WHERE status IN ('paid_queued', 'sending');

ALTER TABLE public.vip_upgrade_requests
  ADD COLUMN IF NOT EXISTS gateway_tx_ref TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS flutterwave_tx_id TEXT,
  ADD COLUMN IF NOT EXISTS payable_total_ngn INTEGER;

-- ============================================================================
-- 4. LIVE CURRENCY TRADING CHART & WALLET / SELL / WITHDRAWAL TABLES
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.currency_rate_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buy_rate_1t INTEGER NOT NULL CHECK (buy_rate_1t > 0),
  buy_rate_500b INTEGER NOT NULL CHECK (buy_rate_500b > 0),
  sell_rate_1t INTEGER NOT NULL CHECK (sell_rate_1t > 0),
  note TEXT NOT NULL DEFAULT '',
  changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS currency_rate_history_created_idx
  ON public.currency_rate_history (created_at DESC);

ALTER TABLE public.currency_rate_history REPLICA IDENTITY FULL;
ALTER TABLE public.currency_rate_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.currency_rate_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.currency_rate_history TO anon, authenticated;

DROP POLICY IF EXISTS "currency_rate_history_select_all" ON public.currency_rate_history;
CREATE POLICY "currency_rate_history_select_all"
  ON public.currency_rate_history
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Seed realistic 24h market ticks ending at current rate (idempotent: only if empty)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.currency_rate_history LIMIT 1) THEN
    INSERT INTO public.currency_rate_history (buy_rate_1t, buy_rate_500b, sell_rate_1t, note, created_at)
    VALUES
      (1650, 850, 1250, 'Market Session Open', now() - INTERVAL '23 hours'),
      (1700, 880, 1300, 'Morning Accumulation', now() - INTERVAL '20 hours'),
      (1620, 840, 1220, 'Morning Dip', now() - INTERVAL '18 hours'),
      (1750, 900, 1320, 'Midday Recovery', now() - INTERVAL '15 hours'),
      (1820, 940, 1380, 'High Party Demand', now() - INTERVAL '12 hours'),
      (1780, 920, 1350, 'Afternoon Pullback', now() - INTERVAL '9 hours'),
      (1880, 960, 1410, 'Evening Volume Surge', now() - INTERVAL '6 hours'),
      (1920, 980, 1430, 'Prime Session Rally', now() - INTERVAL '3 hours'),
      (1890, 970, 1410, 'Healthy Consolidation', now() - INTERVAL '90 minutes'),
      (1950, 1000, 1450, 'Current Official VATAR Rate', now());
  END IF;
END;
$$;

-- Member Naira Trading Wallet
CREATE TABLE IF NOT EXISTS public.trading_wallets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  balance_ngn NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (balance_ngn >= 0),
  total_bought_trillions NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_sold_trillions NUMERIC(18, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.trading_wallets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trading_wallets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trading_wallets TO authenticated;

DROP POLICY IF EXISTS "trading_wallets_select_own_or_admin" ON public.trading_wallets;
CREATE POLICY "trading_wallets_select_own_or_admin"
  ON public.trading_wallets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_active_admin(auth.uid()));

CREATE TABLE IF NOT EXISTS public.trading_wallet_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('credit', 'debit')),
  amount_ngn NUMERIC(18, 2) NOT NULL CHECK (amount_ngn > 0),
  category TEXT NOT NULL CHECK (
    category IN ('deposit', 'buy_currency', 'sell_currency', 'withdrawal', 'withdrawal_refund')
  ),
  reference TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS trading_wallet_ledger_user_idx
  ON public.trading_wallet_ledger (user_id, created_at DESC);

ALTER TABLE public.trading_wallet_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trading_wallet_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trading_wallet_ledger TO authenticated;

DROP POLICY IF EXISTS "trading_wallet_ledger_select_own_or_admin" ON public.trading_wallet_ledger;
CREATE POLICY "trading_wallet_ledger_select_own_or_admin"
  ON public.trading_wallet_ledger
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_active_admin(auth.uid()));

-- Wallet Top-Up Intents (Flutterwave)
CREATE TABLE IF NOT EXISTS public.trading_wallet_deposits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tx_ref TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credit_amount_ngn INTEGER NOT NULL CHECK (credit_amount_ngn >= 500),
  payable_total_ngn INTEGER NOT NULL CHECK (payable_total_ngn >= 500),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'cancelled')),
  flutterwave_tx_id TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.trading_wallet_deposits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trading_wallet_deposits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trading_wallet_deposits TO authenticated;

DROP POLICY IF EXISTS "trading_wallet_deposits_select_own_or_admin" ON public.trading_wallet_deposits;
CREATE POLICY "trading_wallet_deposits_select_own_or_admin"
  ON public.trading_wallet_deposits
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_active_admin(auth.uid()));

-- Sell LagosLife Currency Orders (Player -> VATAR Collector -> Wallet or Bank)
CREATE TABLE IF NOT EXISTS public.currency_sell_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code TEXT NOT NULL UNIQUE,
  seller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  trillions NUMERIC(12, 2) NOT NULL CHECK (trillions >= 0.5),
  in_game_amount BIGINT NOT NULL CHECK (in_game_amount > 0),
  rate_per_trillion_ngn INTEGER NOT NULL CHECK (rate_per_trillion_ngn > 0),
  payout_amount_ngn INTEGER NOT NULL CHECK (payout_amount_ngn > 0),
  sender_lagos_life_username TEXT NOT NULL,
  collector_lagos_life_username TEXT NOT NULL,
  transfer_job_id TEXT,
  transfer_receipt_ref TEXT,
  payout_destination TEXT NOT NULL DEFAULT 'wallet' CHECK (
    payout_destination IN ('wallet', 'bank')
  ),
  bank_name TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_verification' CHECK (
    status IN ('pending_verification', 'credited_wallet', 'paid_bank', 'rejected')
  ),
  admin_note TEXT,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS currency_sell_orders_seller_idx
  ON public.currency_sell_orders (seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS currency_sell_orders_status_idx
  ON public.currency_sell_orders (status, created_at DESC);

ALTER TABLE public.currency_sell_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.currency_sell_orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.currency_sell_orders TO authenticated;

DROP POLICY IF EXISTS "currency_sell_orders_select_own_or_admin" ON public.currency_sell_orders;
CREATE POLICY "currency_sell_orders_select_own_or_admin"
  ON public.currency_sell_orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = seller_id OR public.is_active_admin(auth.uid()));

-- Wallet Bank Withdrawal Requests
CREATE TABLE IF NOT EXISTS public.wallet_withdrawal_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount_ngn INTEGER NOT NULL CHECK (amount_ngn >= 500),
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'rejected')),
  admin_note TEXT,
  reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wallet_withdrawal_requests_status_idx
  ON public.wallet_withdrawal_requests (status, created_at DESC);

ALTER TABLE public.wallet_withdrawal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.wallet_withdrawal_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wallet_withdrawal_requests TO authenticated;

DROP POLICY IF EXISTS "wallet_withdrawals_select_own_or_admin" ON public.wallet_withdrawal_requests;
CREATE POLICY "wallet_withdrawals_select_own_or_admin"
  ON public.wallet_withdrawal_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_active_admin(auth.uid()));

-- Add currency_rate_history and money_pack_orders to Realtime publication
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'currency_rate_history'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.currency_rate_history;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'money_pack_orders'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.money_pack_orders;
    END IF;
  END IF;
END;
$$;

-- ============================================================================
-- 5. GATEWAY VAULT CONFIGURATION RPCs (Write-Only Secret Key Storage)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_configure_flutterwave_vault(
  p_public_key TEXT,
  p_secret_key TEXT DEFAULT NULL,
  p_encryption_key TEXT DEFAULT NULL,
  p_webhook_hash TEXT DEFAULT NULL,
  p_pass_gateway_fee BOOLEAN DEFAULT true,
  p_flutterwave_enabled BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_has_secret BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  UPDATE public.money_pack_settings
  SET
    flutterwave_public_key = COALESCE(NULLIF(trim(COALESCE(p_public_key, '')), ''), flutterwave_public_key),
    pass_gateway_fee = COALESCE(p_pass_gateway_fee, pass_gateway_fee),
    flutterwave_enabled = COALESCE(p_flutterwave_enabled, flutterwave_enabled),
    updated_by = v_uid
  WHERE id = 1;

  INSERT INTO public.gateway_private_secrets (
    id,
    flutterwave_secret_key,
    flutterwave_encryption_key,
    flutterwave_webhook_hash,
    updated_by,
    updated_at
  )
  VALUES (
    1,
    COALESCE(NULLIF(trim(COALESCE(p_secret_key, '')), ''), ''),
    COALESCE(NULLIF(trim(COALESCE(p_encryption_key, '')), ''), ''),
    COALESCE(NULLIF(trim(COALESCE(p_webhook_hash, '')), ''), ''),
    v_uid,
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    flutterwave_secret_key = CASE
      WHEN NULLIF(trim(COALESCE(p_secret_key, '')), '') IS NOT NULL
        THEN trim(p_secret_key)
      ELSE public.gateway_private_secrets.flutterwave_secret_key
    END,
    flutterwave_encryption_key = CASE
      WHEN NULLIF(trim(COALESCE(p_encryption_key, '')), '') IS NOT NULL
        THEN trim(p_encryption_key)
      ELSE public.gateway_private_secrets.flutterwave_encryption_key
    END,
    flutterwave_webhook_hash = CASE
      WHEN NULLIF(trim(COALESCE(p_webhook_hash, '')), '') IS NOT NULL
        THEN trim(p_webhook_hash)
      ELSE public.gateway_private_secrets.flutterwave_webhook_hash
    END,
    updated_by = v_uid,
    updated_at = now();

  SELECT (char_length(flutterwave_secret_key) > 10)
  INTO v_has_secret
  FROM public.gateway_private_secrets
  WHERE id = 1;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, metadata)
  VALUES (
    v_uid,
    'flutterwave_vault_updated',
    'gateway_settings',
    jsonb_build_object(
      'flutterwave_enabled', p_flutterwave_enabled,
      'pass_gateway_fee', p_pass_gateway_fee,
      'has_secret_key', v_has_secret
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'has_secret_key', v_has_secret
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_gateway_vault_status()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_secret TEXT := '';
  v_hash TEXT := '';
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT flutterwave_secret_key, flutterwave_webhook_hash
  INTO v_secret, v_hash
  FROM public.gateway_private_secrets
  WHERE id = 1;

  RETURN jsonb_build_object(
    'has_secret_key', char_length(COALESCE(v_secret, '')) > 10,
    'secret_key_masked', CASE
      WHEN char_length(COALESCE(v_secret, '')) > 12
        THEN left(v_secret, 10) || '••••••••' || right(v_secret, 4)
      ELSE ''
    END,
    'has_webhook_hash', char_length(COALESCE(v_hash, '')) > 3
  );
END;
$$;

-- ============================================================================
-- 6. PUBLIC MARKET OVERVIEW RPC (Rates + Gateway Public Key + 24h Stats)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_money_pack_rates()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_settings public.money_pack_settings;
  v_open_24h INTEGER;
  v_high_24h INTEGER;
  v_low_24h INTEGER;
  v_sold_today NUMERIC := 0;
BEGIN
  SELECT * INTO v_settings
  FROM public.money_pack_settings
  WHERE id = 1;

  SELECT h.buy_rate_1t
  INTO v_open_24h
  FROM public.currency_rate_history h
  WHERE h.created_at >= now() - INTERVAL '24 hours'
  ORDER BY h.created_at ASC
  LIMIT 1;

  SELECT MAX(h.buy_rate_1t), MIN(h.buy_rate_1t)
  INTO v_high_24h, v_low_24h
  FROM public.currency_rate_history h
  WHERE h.created_at >= now() - INTERVAL '24 hours';

  SELECT COALESCE(SUM(s.trillions), 0)
  INTO v_sold_today
  FROM public.currency_sell_orders s
  WHERE s.created_at >= date_trunc('day', now())
    AND s.status <> 'rejected';

  RETURN jsonb_build_object(
    'rate_per_trillion_ngn', COALESCE(v_settings.rate_per_trillion_ngn, 1950),
    'half_trillion_rate_ngn', COALESCE(v_settings.half_trillion_rate_ngn, 1000),
    'sell_rate_per_trillion_ngn', COALESCE(v_settings.sell_rate_per_trillion_ngn, 1450),
    'is_enabled', COALESCE(v_settings.is_enabled, true),
    'sell_enabled', COALESCE(v_settings.sell_enabled, true),
    'daily_sell_limit_trillions', COALESCE(v_settings.daily_sell_limit_trillions, 100),
    'remaining_sell_limit_trillions', GREATEST(0, COALESCE(v_settings.daily_sell_limit_trillions, 100) - v_sold_today),
    'collector_lagos_life_username', COALESCE(v_settings.collector_lagos_life_username, 'BigBroda_Soft'),
    'flutterwave_public_key', COALESCE(v_settings.flutterwave_public_key, ''),
    'flutterwave_enabled', COALESCE(v_settings.flutterwave_enabled, true),
    'pass_gateway_fee', COALESCE(v_settings.pass_gateway_fee, true),
    'auto_disburse_enabled', COALESCE(v_settings.auto_disburse_enabled, true),
    'open_24h', COALESCE(v_open_24h, v_settings.rate_per_trillion_ngn, 1950),
    'high_24h', GREATEST(COALESCE(v_high_24h, 1950), COALESCE(v_settings.rate_per_trillion_ngn, 1950)),
    'low_24h', LEAST(COALESCE(v_low_24h, 1950), COALESCE(v_settings.rate_per_trillion_ngn, 1950))
  );
END;
$$;

-- ============================================================================
-- 7. UPGRADE ORDER CREATION RPCs WITH GATEWAY FEE & TX_REF GENERATION
-- ============================================================================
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
  v_settings public.money_pack_settings;
  v_base_rate INTEGER := 1950;
  v_half_rate INTEGER := 1000;
  v_base_total INTEGER;
  v_discount INTEGER := 0;
  v_vip_tier TEXT := NULL;
  v_total_price INTEGER;
  v_gateway_fee INTEGER := 0;
  v_payable_total INTEGER;
  v_pack_code TEXT;
  v_pack_label TEXT;
  v_order_code TEXT;
  v_tx_ref TEXT;
  v_order public.money_pack_orders;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: approved membership required to place an order.';
  END IF;

  SELECT * INTO v_settings
  FROM public.money_pack_settings
  WHERE id = 1;

  IF COALESCE(v_settings.is_enabled, true) = false THEN
    RAISE EXCEPTION 'Marketplace currency orders are temporarily paused.';
  END IF;

  IF v_trillions < 0.5 OR v_trillions > 1000 THEN
    RAISE EXCEPTION 'Order amount must be between 0.5T (500B minimum) and 1000T (maximum).';
  END IF;

  IF char_length(v_username) < 2 OR char_length(v_username) > 64 THEN
    RAISE EXCEPTION 'Please enter a valid LagosLife username.';
  END IF;

  v_base_rate := COALESCE(v_settings.rate_per_trillion_ngn, 1950);
  v_half_rate := COALESCE(v_settings.half_trillion_rate_ngn, 1000);
  v_whole_t := floor(v_trillions)::INTEGER;
  v_has_half := (v_trillions - v_whole_t) >= 0.5;
  v_base_total := (v_whole_t * v_base_rate) + CASE WHEN v_has_half THEN v_half_rate ELSE 0 END;

  SELECT tier, discount_percent INTO v_vip_tier, v_discount
  FROM public.vip_memberships
  WHERE user_id = v_uid
    AND expires_at > now();

  v_discount := COALESCE(v_discount, 0);
  v_total_price := ROUND(v_base_total * (100 - v_discount) / 100.0)::INTEGER;

  IF COALESCE(v_settings.pass_gateway_fee, true) THEN
    v_payable_total := CEIL(v_total_price / (1.0 - 0.014))::INTEGER;
    v_gateway_fee := GREATEST(0, v_payable_total - v_total_price);
  ELSE
    v_payable_total := v_total_price;
    v_gateway_fee := 0;
  END IF;

  v_pack_code := CASE WHEN v_trillions = 0.5 THEN '500B' ELSE '1T' END;
  v_pack_label := CASE
    WHEN v_trillions = 0.5 THEN '500B'
    WHEN v_has_half THEN v_whole_t || '.5T'
    ELSE v_whole_t || 'T'
  END;
  v_order_code := 'VTR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_tx_ref := 'MPK-' || v_order_code || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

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
    gateway_fee_ngn,
    payable_total_ngn,
    gateway_tx_ref,
    payment_method,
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
    v_gateway_fee,
    v_payable_total,
    v_tx_ref,
    'flutterwave',
    v_discount,
    v_vip_tier,
    'awaiting_payment',
    NULLIF(trim(COALESCE(p_buyer_note, '')), '')
  )
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

-- Upgrade VIP Upgrade Request to attach gateway_tx_ref & payable_total_ngn
CREATE OR REPLACE FUNCTION public.request_vip_upgrade(
  p_tier TEXT
)
RETURNS public.vip_upgrade_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_tier TEXT := lower(trim(COALESCE(p_tier, '')));
  v_discount INTEGER;
  v_price INTEGER;
  v_pass_fee BOOLEAN := true;
  v_payable INTEGER;
  v_code TEXT;
  v_tx_ref TEXT;
  v_req public.vip_upgrade_requests;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: approved membership required.';
  END IF;

  CASE v_tier
    WHEN 'gold'     THEN v_discount := 5;  v_price := 30000;
    WHEN 'platinum' THEN v_discount := 8;  v_price := 50000;
    WHEN 'diamond'  THEN v_discount := 12; v_price := 100000;
    WHEN 'elite'    THEN v_discount := 20; v_price := 200000;
    ELSE
      RAISE EXCEPTION 'Invalid VIP tier: %', p_tier;
  END CASE;

  SELECT COALESCE(pass_gateway_fee, true)
  INTO v_pass_fee
  FROM public.money_pack_settings
  WHERE id = 1;

  v_payable := CASE
    WHEN v_pass_fee THEN CEIL(v_price / (1.0 - 0.014))::INTEGER
    ELSE v_price
  END;

  v_code := 'VIP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  v_tx_ref := v_code || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);

  INSERT INTO public.vip_upgrade_requests (
    request_code,
    user_id,
    tier,
    discount_percent,
    price_ngn,
    payable_total_ngn,
    gateway_tx_ref,
    status
  )
  VALUES (
    v_code,
    v_uid,
    v_tier,
    v_discount,
    v_price,
    v_payable,
    v_tx_ref,
    'awaiting_payment'
  )
  RETURNING * INTO v_req;

  RETURN v_req;
END;
$$;

-- Create Wallet Top-Up Intent
CREATE OR REPLACE FUNCTION public.create_wallet_deposit_intent(
  p_amount_ngn INTEGER
)
RETURNS public.trading_wallet_deposits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt INTEGER := COALESCE(p_amount_ngn, 0);
  v_pass_fee BOOLEAN := true;
  v_payable INTEGER;
  v_tx_ref TEXT;
  v_dep public.trading_wallet_deposits;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Approved membership required.';
  END IF;

  IF v_amt < 500 OR v_amt > 50000000 THEN
    RAISE EXCEPTION 'Wallet deposit must be between ₦500 and ₦50,000,000.';
  END IF;

  SELECT COALESCE(pass_gateway_fee, true)
  INTO v_pass_fee
  FROM public.money_pack_settings
  WHERE id = 1;

  v_payable := CASE
    WHEN v_pass_fee THEN CEIL(v_amt / (1.0 - 0.014))::INTEGER
    ELSE v_amt
  END;

  v_tx_ref := 'WAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

  INSERT INTO public.trading_wallet_deposits (
    tx_ref,
    user_id,
    credit_amount_ngn,
    payable_total_ngn,
    status
  )
  VALUES (
    v_tx_ref,
    v_uid,
    v_amt,
    v_payable,
    'pending'
  )
  RETURNING * INTO v_dep;

  RETURN v_dep;
END;
$$;

-- ============================================================================
-- 8. SERVER-TO-SERVER FLUTTERWAVE VERIFICATION ENGINE
-- ============================================================================
CREATE OR REPLACE FUNCTION public.verify_flutterwave_payment(
  p_tx_ref TEXT,
  p_transaction_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = extensions, public
AS $$
DECLARE
  v_clean_tx_id TEXT := regexp_replace(trim(COALESCE(p_transaction_id, '')), '[^0-9A-Za-z_-]', '', 'g');
  v_clean_ref TEXT := trim(COALESCE(p_tx_ref, ''));
  v_secret_key TEXT;
  v_http_status INTEGER;
  v_raw_body TEXT;
  v_json JSONB;
  v_flw_status TEXT;
  v_flw_currency TEXT;
  v_flw_ref TEXT;
  v_flw_amount NUMERIC;
  v_mpk public.money_pack_orders;
  v_vip public.vip_upgrade_requests;
  v_dep public.trading_wallet_deposits;
  v_queue_pos INTEGER := 1;
  v_admin RECORD;
BEGIN
  IF v_clean_tx_id = '' OR v_clean_ref = '' THEN
    RAISE EXCEPTION 'Missing Flutterwave transaction reference or ID.';
  END IF;

  -- Idempotency check: if already verified, return success immediately
  IF EXISTS (
    SELECT 1 FROM public.verified_gateway_payments
    WHERE flutterwave_tx_id = v_clean_tx_id OR tx_ref = v_clean_ref
  ) THEN
    RETURN jsonb_build_object('ok', true, 'already_verified', true);
  END IF;

  SELECT flutterwave_secret_key INTO v_secret_key
  FROM public.gateway_private_secrets
  WHERE id = 1;

  IF char_length(COALESCE(v_secret_key, '')) < 10 THEN
    RAISE EXCEPTION 'Payment gateway secret key has not been configured in the Admin Vault yet.';
  END IF;

  -- Authoritative server-to-server verification call to Flutterwave v3 API
  SELECT status, content
  INTO v_http_status, v_raw_body
  FROM extensions.http((
    'GET',
    'https://api.flutterwave.com/v3/transactions/' || v_clean_tx_id || '/verify',
    ARRAY[
      extensions.http_header('Authorization', 'Bearer ' || v_secret_key),
      extensions.http_header('Accept', 'application/json')
    ],
    NULL,
    NULL
  )::extensions.http_request);

  IF v_http_status <> 200 THEN
    RAISE EXCEPTION 'Flutterwave verification failed (HTTP %). Please wait a moment and click Verify again.', v_http_status;
  END IF;

  v_json := v_raw_body::JSONB;
  v_flw_status := lower(COALESCE(v_json #>> '{data,status}', ''));
  v_flw_currency := upper(COALESCE(v_json #>> '{data,currency}', ''));
  v_flw_ref := COALESCE(v_json #>> '{data,tx_ref}', '');
  v_flw_amount := COALESCE((v_json #>> '{data,amount}')::NUMERIC, 0);

  IF COALESCE(v_json ->> 'status', '') <> 'success' OR v_flw_status <> 'successful' THEN
    RAISE EXCEPTION 'Payment is not yet marked successful by Flutterwave (status: %).', COALESCE(NULLIF(v_flw_status, ''), 'pending');
  END IF;

  IF v_flw_currency <> 'NGN' THEN
    RAISE EXCEPTION 'Invalid payment currency (%). Expected NGN.', v_flw_currency;
  END IF;

  IF v_flw_ref <> v_clean_ref THEN
    RAISE EXCEPTION 'Transaction reference mismatch.';
  END IF;

  -- TARGET A: MONEY PACK / CURRENCY ORDER (`MPK-...`)
  IF v_clean_ref LIKE 'MPK-%' THEN
    SELECT * INTO v_mpk
    FROM public.money_pack_orders
    WHERE gateway_tx_ref = v_clean_ref
    FOR UPDATE;

    IF v_mpk.id IS NULL THEN
      RAISE EXCEPTION 'Matching currency order not found.';
    END IF;

    IF v_flw_amount + 1 < v_mpk.total_price_ngn THEN
      RAISE EXCEPTION 'Paid amount (₦%) is less than required order amount (₦%).', v_flw_amount, v_mpk.total_price_ngn;
    END IF;

    INSERT INTO public.verified_gateway_payments (
      flutterwave_tx_id, tx_ref, user_id, target_type, target_id, amount_paid_ngn, raw_currency
    ) VALUES (
      v_clean_tx_id, v_clean_ref, v_mpk.buyer_id, 'money_pack', v_mpk.id, v_flw_amount, v_flw_currency
    );

    UPDATE public.money_pack_orders
    SET
      status = CASE
        WHEN status IN ('completed', 'sending') THEN status
        ELSE 'paid_queued'
      END,
      payment_verified = true,
      payment_method = 'flutterwave',
      flutterwave_tx_id = v_clean_tx_id,
      paid_at = COALESCE(paid_at, now()),
      payment_submitted_at = COALESCE(payment_submitted_at, now())
    WHERE id = v_mpk.id
    RETURNING * INTO v_mpk;

    SELECT COUNT(*)::INTEGER INTO v_queue_pos
    FROM public.money_pack_orders q
    WHERE q.status IN ('paid_queued', 'sending')
      AND COALESCE(q.paid_at, q.created_at) <= COALESCE(v_mpk.paid_at, v_mpk.created_at);

    INSERT INTO public.user_notifications (user_id, type, title, body, link_path)
    VALUES (
      v_mpk.buyer_id,
      'money_pack',
      'Payment Verified (' || v_mpk.order_code || ') — Queue #' || v_queue_pos::TEXT,
      v_mpk.pack_label || ' for @' || v_mpk.lagos_life_username || ' is verified and queued for automatic disbursement!',
      '/dashboard/marketplace'
    );

    FOR v_admin IN
      SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role IN ('admin', 'super_admin')
    LOOP
      INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
      VALUES (
        v_admin.user_id,
        'money_pack',
        'PAID VIA FLUTTERWAVE (' || v_mpk.order_code || ')',
        '₦' || v_mpk.total_price_ngn::TEXT || ' verified for ' || v_mpk.pack_label || ' → @' || v_mpk.lagos_life_username || ' (Auto-Queue #' || v_queue_pos::TEXT || ')',
        '/admin/marketplace',
        v_mpk.buyer_id
      );
    END LOOP;

    RETURN jsonb_build_object(
      'ok', true,
      'target_type', 'money_pack',
      'order_id', v_mpk.id,
      'queue_position', v_queue_pos
    );

  -- TARGET B: VIP MEMBERSHIP INSTANT ACTIVATION (`VIP-...`)
  ELSIF v_clean_ref LIKE 'VIP-%' THEN
    SELECT * INTO v_vip
    FROM public.vip_upgrade_requests
    WHERE gateway_tx_ref = v_clean_ref
    FOR UPDATE;

    IF v_vip.id IS NULL THEN
      RAISE EXCEPTION 'Matching VIP request not found.';
    END IF;

    IF v_flw_amount + 1 < v_vip.price_ngn THEN
      RAISE EXCEPTION 'Paid amount is less than VIP tier price.';
    END IF;

    INSERT INTO public.verified_gateway_payments (
      flutterwave_tx_id, tx_ref, user_id, target_type, target_id, amount_paid_ngn, raw_currency
    ) VALUES (
      v_clean_tx_id, v_clean_ref, v_vip.user_id, 'vip_upgrade', v_vip.id, v_flw_amount, v_flw_currency
    );

    UPDATE public.vip_upgrade_requests
    SET
      status = 'approved',
      flutterwave_tx_id = v_clean_tx_id,
      payment_submitted_at = now(),
      approved_at = now(),
      admin_note = 'Auto-activated instantly via verified Flutterwave payment.'
    WHERE id = v_vip.id;

    INSERT INTO public.vip_memberships (
      user_id, tier, discount_percent, monthly_price_ngn, started_at, expires_at
    ) VALUES (
      v_vip.user_id, v_vip.tier, v_vip.discount_percent, v_vip.price_ngn, now(), now() + INTERVAL '30 days'
    )
    ON CONFLICT (user_id) DO UPDATE SET
      tier = EXCLUDED.tier,
      discount_percent = EXCLUDED.discount_percent,
      monthly_price_ngn = EXCLUDED.monthly_price_ngn,
      started_at = now(),
      expires_at = GREATEST(public.vip_memberships.expires_at, now()) + INTERVAL '30 days';

    INSERT INTO public.user_notifications (user_id, type, title, body, link_path)
    VALUES (
      v_vip.user_id,
      'system',
      upper(v_vip.tier) || ' VIP Activated Instantly!',
      'Your ' || v_vip.discount_percent::TEXT || '% discount is now live for the next 30 days.',
      '/dashboard/marketplace'
    );

    RETURN jsonb_build_object(
      'ok', true,
      'target_type', 'vip_upgrade',
      'tier', v_vip.tier
    );

  -- TARGET C: NAIRA TRADING WALLET TOP-UP (`WAL-...`)
  ELSIF v_clean_ref LIKE 'WAL-%' THEN
    SELECT * INTO v_dep
    FROM public.trading_wallet_deposits
    WHERE tx_ref = v_clean_ref
    FOR UPDATE;

    IF v_dep.id IS NULL THEN
      RAISE EXCEPTION 'Matching wallet deposit not found.';
    END IF;

    IF v_flw_amount + 1 < v_dep.credit_amount_ngn THEN
      RAISE EXCEPTION 'Paid amount is less than wallet deposit amount.';
    END IF;

    INSERT INTO public.verified_gateway_payments (
      flutterwave_tx_id, tx_ref, user_id, target_type, target_id, amount_paid_ngn, raw_currency
    ) VALUES (
      v_clean_tx_id, v_clean_ref, v_dep.user_id, 'wallet_deposit', v_dep.id, v_flw_amount, v_flw_currency
    );

    UPDATE public.trading_wallet_deposits
    SET
      status = 'completed',
      flutterwave_tx_id = v_clean_tx_id,
      completed_at = now()
    WHERE id = v_dep.id;

    INSERT INTO public.trading_wallets (user_id, balance_ngn, updated_at)
    VALUES (v_dep.user_id, v_dep.credit_amount_ngn, now())
    ON CONFLICT (user_id) DO UPDATE SET
      balance_ngn = public.trading_wallets.balance_ngn + EXCLUDED.balance_ngn,
      updated_at = now();

    INSERT INTO public.trading_wallet_ledger (
      user_id, direction, amount_ngn, category, reference, description
    ) VALUES (
      v_dep.user_id,
      'credit',
      v_dep.credit_amount_ngn,
      'deposit',
      v_dep.tx_ref,
      'Instant Flutterwave Wallet Top-Up'
    );

    INSERT INTO public.user_notifications (user_id, type, title, body, link_path)
    VALUES (
      v_dep.user_id,
      'money_pack',
      'Wallet Funded: +₦' || v_dep.credit_amount_ngn::TEXT,
      'Your VATAR Trading Wallet has been credited and is ready for instant 0-fee trades.',
      '/exchange'
    );

    RETURN jsonb_build_object(
      'ok', true,
      'target_type', 'wallet_deposit',
      'credited_ngn', v_dep.credit_amount_ngn
    );
  END IF;

  RAISE EXCEPTION 'Unrecognized transaction reference prefix: %', v_clean_ref;
END;
$$;

-- ============================================================================
-- 9. FIFO QUEUE POSITION & PROGRESS TRACKING RPCs
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_money_pack_queue_positions()
RETURNS TABLE (
  order_id UUID,
  queue_position INTEGER,
  status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  SELECT
    o.id AS order_id,
    ROW_NUMBER() OVER (
      ORDER BY
        CASE WHEN o.status = 'sending' THEN 0 ELSE 1 END ASC,
        COALESCE(o.paid_at, o.created_at) ASC
    )::INTEGER AS queue_position,
    o.status
  FROM public.money_pack_orders o
  WHERE o.status IN ('paid_queued', 'sending');
END;
$$;

-- Update pending badge count to include paid_queued
CREATE OR REPLACE FUNCTION public.get_pending_money_pack_count()
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_orders INTEGER := 0;
  v_sells INTEGER := 0;
  v_withdrawals INTEGER := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*)::INTEGER INTO v_orders
  FROM public.money_pack_orders
  WHERE status IN ('paid_queued', 'payment_submitted', 'sending');

  SELECT COUNT(*)::INTEGER INTO v_sells
  FROM public.currency_sell_orders
  WHERE status = 'pending_verification';

  SELECT COUNT(*)::INTEGER INTO v_withdrawals
  FROM public.wallet_withdrawal_requests
  WHERE status = 'pending';

  RETURN v_orders + v_sells + v_withdrawals;
END;
$$;

-- Allow Admin to update money_pack_orders including delivered_in_game_amount
DROP FUNCTION IF EXISTS public.admin_update_money_pack_order(UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.admin_update_money_pack_order(
  p_order_id UUID,
  p_new_status TEXT,
  p_admin_note TEXT DEFAULT NULL,
  p_delivered_amount BIGINT DEFAULT NULL
)
RETURNS public.money_pack_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_order public.money_pack_orders;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  IF p_new_status NOT IN ('paid_queued', 'sending', 'completed', 'rejected') THEN
    RAISE EXCEPTION 'Invalid admin order status: %', p_new_status;
  END IF;

  UPDATE public.money_pack_orders
  SET
    status = p_new_status,
    admin_note = COALESCE(NULLIF(trim(COALESCE(p_admin_note, '')), ''), admin_note),
    delivered_in_game_amount = CASE
      WHEN p_new_status = 'completed' THEN in_game_amount
      WHEN p_delivered_amount IS NOT NULL THEN GREATEST(delivered_in_game_amount, p_delivered_amount)
      ELSE delivered_in_game_amount
    END,
    approved_by = COALESCE(approved_by, v_uid),
    approved_at = COALESCE(approved_at, now()),
    completed_at = CASE WHEN p_new_status = 'completed' THEN now() ELSE completed_at END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Money pack order not found.';
  END IF;

  RETURN v_order;
END;
$$;

-- ============================================================================
-- 10. LIVE TRADING DESK RPCs (Wallet Buy, Sell Currency, Withdrawals, Admin Market Maker)
-- ============================================================================

-- A. Instant 0-Fee Buy Using VATAR Naira Trading Wallet
CREATE OR REPLACE FUNCTION public.buy_currency_with_wallet(
  p_trillions NUMERIC,
  p_lagos_life_username TEXT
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
  v_settings public.money_pack_settings;
  v_wallet public.trading_wallets;
  v_discount INTEGER := 0;
  v_vip_tier TEXT := NULL;
  v_base_total INTEGER;
  v_total_price INTEGER;
  v_pack_code TEXT;
  v_pack_label TEXT;
  v_order_code TEXT;
  v_order public.money_pack_orders;
  v_admin RECORD;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Approved membership required.';
  END IF;

  IF v_trillions < 0.5 OR v_trillions > 1000 THEN
    RAISE EXCEPTION 'Order must be between 0.5T (500B) and 1000T.';
  END IF;

  IF char_length(v_username) < 2 THEN
    RAISE EXCEPTION 'Enter a valid LagosLife username.';
  END IF;

  SELECT * INTO v_settings FROM public.money_pack_settings WHERE id = 1;
  IF COALESCE(v_settings.is_enabled, true) = false THEN
    RAISE EXCEPTION 'Currency buying is temporarily paused.';
  END IF;

  v_whole_t := floor(v_trillions)::INTEGER;
  v_has_half := (v_trillions - v_whole_t) >= 0.5;
  v_base_total := (v_whole_t * COALESCE(v_settings.rate_per_trillion_ngn, 1950))
    + CASE WHEN v_has_half THEN COALESCE(v_settings.half_trillion_rate_ngn, 1000) ELSE 0 END;

  SELECT tier, discount_percent INTO v_vip_tier, v_discount
  FROM public.vip_memberships
  WHERE user_id = v_uid AND expires_at > now();

  v_discount := COALESCE(v_discount, 0);
  v_total_price := ROUND(v_base_total * (100 - v_discount) / 100.0)::INTEGER;

  SELECT * INTO v_wallet
  FROM public.trading_wallets
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_wallet.user_id IS NULL OR v_wallet.balance_ngn < v_total_price THEN
    RAISE EXCEPTION 'Insufficient VATAR Wallet balance (need ₦%, available ₦%). Top up your wallet or pay directly with Flutterwave.',
      v_total_price, COALESCE(v_wallet.balance_ngn, 0);
  END IF;

  UPDATE public.trading_wallets
  SET
    balance_ngn = balance_ngn - v_total_price,
    total_bought_trillions = total_bought_trillions + v_trillions,
    updated_at = now()
  WHERE user_id = v_uid;

  v_pack_code := CASE WHEN v_trillions = 0.5 THEN '500B' ELSE '1T' END;
  v_pack_label := CASE
    WHEN v_trillions = 0.5 THEN '500B'
    WHEN v_has_half THEN v_whole_t || '.5T'
    ELSE v_whole_t || 'T'
  END;
  v_order_code := 'VTR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.money_pack_orders (
    order_code, buyer_id, lagos_life_username, pack_code, pack_label,
    quantity, in_game_amount, unit_price_ngn, total_price_ngn, payable_total_ngn,
    payment_method, payment_verified, paid_at, payment_submitted_at,
    discount_percent, vip_tier, status
  ) VALUES (
    v_order_code, v_uid, v_username, v_pack_code, v_pack_label,
    GREATEST(1, ROUND(v_trillions)::INTEGER),
    ROUND(v_trillions * 1000000000000)::BIGINT,
    COALESCE(v_settings.rate_per_trillion_ngn, 1950),
    v_total_price, v_total_price,
    'wallet', true, now(), now(),
    v_discount, v_vip_tier, 'paid_queued'
  )
  RETURNING * INTO v_order;

  INSERT INTO public.trading_wallet_ledger (
    user_id, direction, amount_ngn, category, reference, description
  ) VALUES (
    v_uid, 'debit', v_total_price, 'buy_currency', v_order_code,
    'Bought ' || v_pack_label || ' for @' || v_username
  );

  FOR v_admin IN
    SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role IN ('admin', 'super_admin')
  LOOP
    INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
    VALUES (
      v_admin.user_id, 'money_pack',
      'WALLET TRADE BUY (' || v_order_code || ')',
      v_pack_label || ' paid from Wallet (₦' || v_total_price::TEXT || ') → @' || v_username,
      '/admin/marketplace', v_uid
    );
  END LOOP;

  RETURN v_order;
END;
$$;

-- B. Submit Sell Order (After Player Dispatches In-Game Currency to Collector)
CREATE OR REPLACE FUNCTION public.submit_currency_sell_order(
  p_trillions NUMERIC,
  p_sender_lagos_life_username TEXT,
  p_transfer_job_id TEXT DEFAULT NULL,
  p_transfer_receipt_ref TEXT DEFAULT NULL,
  p_payout_destination TEXT DEFAULT 'wallet',
  p_bank_name TEXT DEFAULT '',
  p_account_number TEXT DEFAULT '',
  p_account_name TEXT DEFAULT ''
)
RETURNS public.currency_sell_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_trillions NUMERIC := ROUND(COALESCE(p_trillions, 0) * 2) / 2.0;
  v_sender TEXT := regexp_replace(trim(COALESCE(p_sender_lagos_life_username, '')), '^@', '');
  v_dest TEXT := lower(trim(COALESCE(p_payout_destination, 'wallet')));
  v_settings public.money_pack_settings;
  v_sold_today NUMERIC := 0;
  v_sell_rate INTEGER;
  v_payout_ngn INTEGER;
  v_code TEXT;
  v_sell public.currency_sell_orders;
  v_admin RECORD;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Approved membership required.';
  END IF;

  IF v_trillions < 0.5 OR v_trillions > 500 THEN
    RAISE EXCEPTION 'Sell amount must be between 0.5T (500B) and 500T.';
  END IF;

  IF char_length(v_sender) < 2 THEN
    RAISE EXCEPTION 'Enter the LagosLife username sending the currency.';
  END IF;

  IF v_dest NOT IN ('wallet', 'bank') THEN
    RAISE EXCEPTION 'Invalid payout destination.';
  END IF;

  IF v_dest = 'bank' AND (
    char_length(trim(COALESCE(p_bank_name, ''))) < 2
    OR char_length(trim(COALESCE(p_account_number, ''))) < 10
    OR char_length(trim(COALESCE(p_account_name, ''))) < 2
  ) THEN
    RAISE EXCEPTION 'Complete bank name, 10-digit account number, and account name are required for bank cashouts.';
  END IF;

  SELECT * INTO v_settings FROM public.money_pack_settings WHERE id = 1;

  IF COALESCE(v_settings.sell_enabled, true) = false THEN
    RAISE EXCEPTION 'Sell-backs are temporarily paused by the market desk.';
  END IF;

  SELECT COALESCE(SUM(s.trillions), 0)
  INTO v_sold_today
  FROM public.currency_sell_orders s
  WHERE s.created_at >= date_trunc('day', now())
    AND s.status <> 'rejected';

  IF v_sold_today + v_trillions > COALESCE(v_settings.daily_sell_limit_trillions, 100) THEN
    RAISE EXCEPTION 'Exceeds remaining daily market buyback cap (%T left today).',
      GREATEST(0, COALESCE(v_settings.daily_sell_limit_trillions, 100) - v_sold_today);
  END IF;

  v_sell_rate := COALESCE(v_settings.sell_rate_per_trillion_ngn, 1450);
  v_payout_ngn := ROUND(v_trillions * v_sell_rate)::INTEGER;
  v_code := 'SEL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.currency_sell_orders (
    order_code, seller_id, trillions, in_game_amount,
    rate_per_trillion_ngn, payout_amount_ngn,
    sender_lagos_life_username, collector_lagos_life_username,
    transfer_job_id, transfer_receipt_ref,
    payout_destination, bank_name, account_number, account_name, status
  ) VALUES (
    v_code, v_uid, v_trillions, ROUND(v_trillions * 1000000000000)::BIGINT,
    v_sell_rate, v_payout_ngn,
    v_sender, COALESCE(v_settings.collector_lagos_life_username, 'BigBroda_Soft'),
    NULLIF(trim(COALESCE(p_transfer_job_id, '')), ''),
    NULLIF(trim(COALESCE(p_transfer_receipt_ref, '')), ''),
    v_dest,
    trim(COALESCE(p_bank_name, '')),
    trim(COALESCE(p_account_number, '')),
    trim(COALESCE(p_account_name, '')),
    'pending_verification'
  )
  RETURNING * INTO v_sell;

  FOR v_admin IN
    SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role IN ('admin', 'super_admin')
  LOOP
    INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
    VALUES (
      v_admin.user_id, 'money_pack',
      'NEW CURRENCY SELL (' || v_code || ')',
      '@' || v_sender || ' sold ' || v_trillions::TEXT || 'T for ₦' || v_payout_ngn::TEXT || ' (' || upper(v_dest) || '). Verify receipt & credit!',
      '/admin/marketplace', v_uid
    );
  END LOOP;

  RETURN v_sell;
END;
$$;

-- C. Admin Verify & Settle Currency Sell Order (1-Tap Credit Wallet or Mark Bank Paid)
CREATE OR REPLACE FUNCTION public.admin_process_currency_sell_order(
  p_sell_order_id UUID,
  p_decision TEXT,
  p_admin_note TEXT DEFAULT NULL
)
RETURNS public.currency_sell_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_dec TEXT := lower(trim(COALESCE(p_decision, '')));
  v_sell public.currency_sell_orders;
  v_next_status TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  SELECT * INTO v_sell
  FROM public.currency_sell_orders
  WHERE id = p_sell_order_id
  FOR UPDATE;

  IF v_sell.id IS NULL THEN
    RAISE EXCEPTION 'Sell order not found.';
  END IF;

  IF v_sell.status <> 'pending_verification' THEN
    RAISE EXCEPTION 'Sell order has already been processed (%).', v_sell.status;
  END IF;

  IF v_dec = 'approve' THEN
    IF v_sell.payout_destination = 'wallet' THEN
      v_next_status := 'credited_wallet';

      INSERT INTO public.trading_wallets (user_id, balance_ngn, total_sold_trillions, updated_at)
      VALUES (v_sell.seller_id, v_sell.payout_amount_ngn, v_sell.trillions, now())
      ON CONFLICT (user_id) DO UPDATE SET
        balance_ngn = public.trading_wallets.balance_ngn + EXCLUDED.balance_ngn,
        total_sold_trillions = public.trading_wallets.total_sold_trillions + EXCLUDED.total_sold_trillions,
        updated_at = now();

      INSERT INTO public.trading_wallet_ledger (
        user_id, direction, amount_ngn, category, reference, description
      ) VALUES (
        v_sell.seller_id, 'credit', v_sell.payout_amount_ngn, 'sell_currency',
        v_sell.order_code, 'Sold ' || v_sell.trillions::TEXT || 'T @ ₦' || v_sell.rate_per_trillion_ngn::TEXT || '/T'
      );
    ELSE
      v_next_status := 'paid_bank';

      INSERT INTO public.trading_wallets (user_id, balance_ngn, total_sold_trillions, updated_at)
      VALUES (v_sell.seller_id, 0, v_sell.trillions, now())
      ON CONFLICT (user_id) DO UPDATE SET
        total_sold_trillions = public.trading_wallets.total_sold_trillions + EXCLUDED.total_sold_trillions,
        updated_at = now();
    END IF;
  ELSIF v_dec = 'reject' THEN
    v_next_status := 'rejected';
  ELSE
    RAISE EXCEPTION 'Decision must be approve or reject.';
  END IF;

  UPDATE public.currency_sell_orders
  SET
    status = v_next_status,
    admin_note = NULLIF(trim(COALESCE(p_admin_note, '')), ''),
    reviewed_by = v_uid,
    reviewed_at = now(),
    updated_at = now()
  WHERE id = v_sell.id
  RETURNING * INTO v_sell;

  INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
  VALUES (
    v_sell.seller_id,
    'money_pack',
    CASE
      WHEN v_next_status = 'credited_wallet' THEN 'Sell Settled: +₦' || v_sell.payout_amount_ngn::TEXT || ' in Wallet!'
      WHEN v_next_status = 'paid_bank' THEN 'Bank Payout Sent: ₦' || v_sell.payout_amount_ngn::TEXT
      ELSE 'Sell Order Rejected (' || v_sell.order_code || ')'
    END,
    v_sell.trillions::TEXT || 'T (' || v_sell.order_code || ')' || COALESCE(' — ' || v_sell.admin_note, ''),
    '/exchange',
    v_uid
  );

  RETURN v_sell;
END;
$$;

-- D. Request Naira Wallet Withdrawal to Bank
CREATE OR REPLACE FUNCTION public.request_wallet_withdrawal(
  p_amount_ngn INTEGER,
  p_bank_name TEXT,
  p_account_number TEXT,
  p_account_name TEXT
)
RETURNS public.wallet_withdrawal_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_amt INTEGER := COALESCE(p_amount_ngn, 0);
  v_wallet public.trading_wallets;
  v_code TEXT;
  v_req public.wallet_withdrawal_requests;
  v_admin RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF v_amt < 500 THEN
    RAISE EXCEPTION 'Minimum bank withdrawal is ₦500.';
  END IF;

  IF char_length(trim(COALESCE(p_bank_name, ''))) < 2
     OR char_length(trim(COALESCE(p_account_number, ''))) < 10
     OR char_length(trim(COALESCE(p_account_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Valid bank name, 10-digit account number, and account name are required.';
  END IF;

  SELECT * INTO v_wallet
  FROM public.trading_wallets
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_wallet.user_id IS NULL OR v_wallet.balance_ngn < v_amt THEN
    RAISE EXCEPTION 'Insufficient wallet balance.';
  END IF;

  UPDATE public.trading_wallets
  SET balance_ngn = balance_ngn - v_amt, updated_at = now()
  WHERE user_id = v_uid;

  v_code := 'WDR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.wallet_withdrawal_requests (
    request_code, user_id, amount_ngn, bank_name, account_number, account_name, status
  ) VALUES (
    v_code, v_uid, v_amt, trim(p_bank_name), trim(p_account_number), trim(p_account_name), 'pending'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.trading_wallet_ledger (
    user_id, direction, amount_ngn, category, reference, description
  ) VALUES (
    v_uid, 'debit', v_amt, 'withdrawal', v_code,
    'Withdrawal to ' || trim(p_bank_name) || ' (' || trim(p_account_number) || ')'
  );

  FOR v_admin IN
    SELECT DISTINCT ur.user_id FROM public.user_roles ur WHERE ur.role IN ('admin', 'super_admin')
  LOOP
    INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
    VALUES (
      v_admin.user_id, 'money_pack',
      'WALLET WITHDRAWAL (' || v_code || ' — ₦' || v_amt::TEXT || ')',
      trim(p_bank_name) || ' • ' || trim(p_account_number) || ' (' || trim(p_account_name) || ')',
      '/admin/marketplace', v_uid
    );
  END LOOP;

  RETURN v_req;
END;
$$;

-- E. Admin Process Wallet Withdrawal (Mark Paid or Reject + Auto-Refund)
CREATE OR REPLACE FUNCTION public.admin_process_wallet_withdrawal(
  p_withdrawal_id UUID,
  p_decision TEXT,
  p_admin_note TEXT DEFAULT NULL
)
RETURNS public.wallet_withdrawal_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_dec TEXT := lower(trim(COALESCE(p_decision, '')));
  v_req public.wallet_withdrawal_requests;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_req
  FROM public.wallet_withdrawal_requests
  WHERE id = p_withdrawal_id
  FOR UPDATE;

  IF v_req.id IS NULL OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending withdrawal request not found.';
  END IF;

  IF v_dec = 'paid' THEN
    UPDATE public.wallet_withdrawal_requests
    SET status = 'paid', admin_note = NULLIF(trim(COALESCE(p_admin_note, '')), ''),
        reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;
  ELSIF v_dec = 'reject' THEN
    UPDATE public.wallet_withdrawal_requests
    SET status = 'rejected', admin_note = NULLIF(trim(COALESCE(p_admin_note, '')), ''),
        reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
    WHERE id = v_req.id
    RETURNING * INTO v_req;

    UPDATE public.trading_wallets
    SET balance_ngn = balance_ngn + v_req.amount_ngn, updated_at = now()
    WHERE user_id = v_req.user_id;

    INSERT INTO public.trading_wallet_ledger (
      user_id, direction, amount_ngn, category, reference, description
    ) VALUES (
      v_req.user_id, 'credit', v_req.amount_ngn, 'withdrawal_refund',
      v_req.request_code, 'Refunded rejected withdrawal'
    );
  ELSE
    RAISE EXCEPTION 'Decision must be paid or reject.';
  END IF;

  INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
  VALUES (
    v_req.user_id, 'money_pack',
    CASE
      WHEN v_req.status = 'paid' THEN 'Withdrawal Paid: ₦' || v_req.amount_ngn::TEXT
      ELSE 'Withdrawal Refunded to Wallet (' || v_req.request_code || ')'
    END,
    v_req.bank_name || ' • ' || v_req.account_number || COALESCE(' — ' || v_req.admin_note, ''),
    '/exchange', v_uid
  );

  RETURN v_req;
END;
$$;

-- F. Admin 1-Tap Market Maker (Updates Live Buy/Sell Rates + Appends Chart Tick + Optional Broadcast)
CREATE OR REPLACE FUNCTION public.admin_move_market_rates(
  p_buy_rate_1t INTEGER,
  p_buy_rate_500b INTEGER DEFAULT NULL,
  p_sell_rate_1t INTEGER DEFAULT NULL,
  p_sell_enabled BOOLEAN DEFAULT NULL,
  p_daily_sell_limit_trillions NUMERIC DEFAULT NULL,
  p_collector_username TEXT DEFAULT NULL,
  p_auto_disburse_enabled BOOLEAN DEFAULT NULL,
  p_note TEXT DEFAULT '',
  p_broadcast BOOLEAN DEFAULT false
)
RETURNS public.money_pack_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_prev public.money_pack_settings;
  v_updated public.money_pack_settings;
  v_next_buy_1t INTEGER;
  v_next_buy_500b INTEGER;
  v_next_sell_1t INTEGER;
  v_direction TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  SELECT * INTO v_prev FROM public.money_pack_settings WHERE id = 1;

  v_next_buy_1t := GREATEST(100, COALESCE(p_buy_rate_1t, v_prev.rate_per_trillion_ngn, 1950));
  v_next_buy_500b := GREATEST(50, COALESCE(p_buy_rate_500b, ROUND(v_next_buy_1t * 0.52)::INTEGER));
  v_next_sell_1t := GREATEST(50, COALESCE(p_sell_rate_1t, v_prev.sell_rate_per_trillion_ngn, 1450));

  IF v_next_sell_1t >= v_next_buy_1t THEN
    RAISE EXCEPTION 'Sell-Back price (₦%) must stay lower than Buy price (₦%) to protect your profit spread.',
      v_next_sell_1t, v_next_buy_1t;
  END IF;

  UPDATE public.money_pack_settings
  SET
    rate_per_trillion_ngn = v_next_buy_1t,
    half_trillion_rate_ngn = v_next_buy_500b,
    sell_rate_per_trillion_ngn = v_next_sell_1t,
    sell_enabled = COALESCE(p_sell_enabled, sell_enabled),
    daily_sell_limit_trillions = COALESCE(p_daily_sell_limit_trillions, daily_sell_limit_trillions),
    collector_lagos_life_username = COALESCE(
      NULLIF(regexp_replace(trim(COALESCE(p_collector_username, '')), '^@', ''), ''),
      collector_lagos_life_username
    ),
    auto_disburse_enabled = COALESCE(p_auto_disburse_enabled, auto_disburse_enabled),
    updated_by = v_uid
  WHERE id = 1
  RETURNING * INTO v_updated;

  -- Append chart candle/tick whenever Buy or Sell rate changes
  IF v_prev.rate_per_trillion_ngn IS DISTINCT FROM v_next_buy_1t
     OR v_prev.sell_rate_per_trillion_ngn IS DISTINCT FROM v_next_sell_1t THEN
    INSERT INTO public.currency_rate_history (
      buy_rate_1t, buy_rate_500b, sell_rate_1t, note, changed_by
    ) VALUES (
      v_next_buy_1t, v_next_buy_500b, v_next_sell_1t,
      left(trim(COALESCE(p_note, '')), 120), v_uid
    );
  END IF;

  IF COALESCE(p_broadcast, false) THEN
    v_direction := CASE
      WHEN v_next_buy_1t < COALESCE(v_prev.rate_per_trillion_ngn, v_next_buy_1t) THEN 'Market Dip! 1T Dropped to ₦' || v_next_buy_1t::TEXT
      WHEN v_next_buy_1t > COALESCE(v_prev.rate_per_trillion_ngn, v_next_buy_1t) THEN 'Market Rally! 1T Now ₦' || v_next_buy_1t::TEXT || ' (Sell @ ₦' || v_next_sell_1t::TEXT || ')'
      ELSE 'Live Rate Update: Buy ₦' || v_next_buy_1t::TEXT || ' / Sell ₦' || v_next_sell_1t::TEXT
    END;

    INSERT INTO public.user_notifications (user_id, type, title, body, link_path, actor_id)
    SELECT
      m.user_id,
      'money_pack',
      v_direction,
      'Buy 1T @ ₦' || v_next_buy_1t::TEXT || ' • Sell 1T @ ₦' || v_next_sell_1t::TEXT || COALESCE(' — ' || NULLIF(trim(COALESCE(p_note, '')), ''), ''),
      '/exchange',
      v_uid
    FROM public.memberships m
    WHERE m.status = 'approved'
      AND m.user_id <> v_uid;
  END IF;

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 11. FUNCTION GRANTS
-- ============================================================================
REVOKE ALL ON FUNCTION public.admin_configure_flutterwave_vault(TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_configure_flutterwave_vault(TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_gateway_vault_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_gateway_vault_status() TO authenticated;

REVOKE ALL ON FUNCTION public.get_public_money_pack_rates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_money_pack_rates() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_trillion_quote_order(NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_trillion_quote_order(NUMERIC, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.request_vip_upgrade(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_vip_upgrade(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.create_wallet_deposit_intent(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_wallet_deposit_intent(INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.verify_flutterwave_payment(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_flutterwave_payment(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_money_pack_queue_positions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_money_pack_queue_positions() TO authenticated;

REVOKE ALL ON FUNCTION public.get_pending_money_pack_count() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_pending_money_pack_count() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_money_pack_order(UUID, TEXT, TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_money_pack_order(UUID, TEXT, TEXT, BIGINT) TO authenticated;

REVOKE ALL ON FUNCTION public.buy_currency_with_wallet(NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_currency_with_wallet(NUMERIC, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_currency_sell_order(NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_currency_sell_order(NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_process_currency_sell_order(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_currency_sell_order(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.request_wallet_withdrawal(INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_wallet_withdrawal(INTEGER, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_process_wallet_withdrawal(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_wallet_withdrawal(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_move_market_rates(INTEGER, INTEGER, INTEGER, BOOLEAN, NUMERIC, TEXT, BOOLEAN, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_move_market_rates(INTEGER, INTEGER, INTEGER, BOOLEAN, NUMERIC, TEXT, BOOLEAN, TEXT, BOOLEAN) TO authenticated;
