-- ============================================================================
-- Migration 0015: Real-Time In-App Notifications & Bulletproof Order Chat Delivery
-- ============================================================================
-- Provides:
-- 1. Self-healing order chat schema (`buyer_id`, `seller_id` denormalization on
--    `marketplace_order_messages` for zero-subquery Supabase Realtime RLS).
-- 2. `marketplace_order_chat_reads` per-order read-receipt tracking.
-- 3. `user_notifications` real-time push table (`supabase_realtime` enabled).
-- 4. Server-authoritative triggers for:
--      - Direct Buyer <-> Vendor <-> Admin chat messages
--      - New marketplace orders & status transitions
--      - Pending vendor listings & admin moderation results
--      - Official Money Pack order submissions & completions
-- 5. Admin-safe order/chat RPCs + unread badge summary RPCs.
-- ============================================================================

-- ============================================================================
-- 1. ENSURE ORDER CHAT MESSAGES TABLE & DENORMALIZED PARTICIPANTS FOR REALTIME
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.marketplace_order_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('buyer', 'seller', 'admin')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.marketplace_order_messages
  ADD COLUMN IF NOT EXISTS buyer_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS seller_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- Backfill any existing messages with buyer_id / seller_id from marketplace_orders
UPDATE public.marketplace_order_messages m
SET
  buyer_id = o.buyer_id,
  seller_id = o.seller_id
FROM public.marketplace_orders o
WHERE o.id = m.order_id
  AND (m.buyer_id IS NULL OR m.seller_id IS NULL);

CREATE INDEX IF NOT EXISTS marketplace_order_messages_order_idx
  ON public.marketplace_order_messages (order_id, created_at ASC);

CREATE INDEX IF NOT EXISTS marketplace_order_messages_buyer_idx
  ON public.marketplace_order_messages (buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS marketplace_order_messages_seller_idx
  ON public.marketplace_order_messages (seller_id, created_at DESC);

ALTER TABLE public.marketplace_order_messages REPLICA IDENTITY FULL;
ALTER TABLE public.marketplace_order_messages ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.marketplace_order_messages TO authenticated;

-- Fast direct-column RLS so Supabase Realtime (walrus) delivers INSERT events
-- instantaneously without cross-table subquery bottlenecks
DROP POLICY IF EXISTS "order_messages_select_participants_or_admin" ON public.marketplace_order_messages;
CREATE POLICY "order_messages_select_participants_or_admin"
  ON public.marketplace_order_messages
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = sender_id
    OR auth.uid() = buyer_id
    OR auth.uid() = seller_id
    OR public.is_active_admin(auth.uid())
  );

-- ============================================================================
-- 2. PER-ORDER CHAT READ TRACKING
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.marketplace_order_chat_reads (
  order_id UUID NOT NULL REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, user_id)
);

ALTER TABLE public.marketplace_order_chat_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.marketplace_order_chat_reads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.marketplace_order_chat_reads TO authenticated;

DROP POLICY IF EXISTS "order_chat_reads_select_own" ON public.marketplace_order_chat_reads;
CREATE POLICY "order_chat_reads_select_own"
  ON public.marketplace_order_chat_reads
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- ============================================================================
-- 3. REAL-TIME IN-APP NOTIFICATIONS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN (
      'chat_message',
      'order_placed',
      'order_status',
      'listing_moderated',
      'listing_comment',
      'money_pack',
      'system'
    )
  ),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link_path TEXT NOT NULL DEFAULT '/dashboard',
  order_id UUID REFERENCES public.marketplace_orders(id) ON DELETE CASCADE,
  listing_id UUID REFERENCES public.marketplace_listings(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_notifications_user_unread_idx
  ON public.user_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS user_notifications_user_created_idx
  ON public.user_notifications (user_id, created_at DESC);

ALTER TABLE public.user_notifications REPLICA IDENTITY FULL;
ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.user_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_notifications TO authenticated;

DROP POLICY IF EXISTS "user_notifications_select_own" ON public.user_notifications;
CREATE POLICY "user_notifications_select_own"
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Enable Supabase Realtime publication on both chat messages and notifications
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'marketplace_order_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.marketplace_order_messages;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'user_notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.user_notifications;
    END IF;
  END IF;
END;
$$;

-- ============================================================================
-- 4. UPGRADE ORDER & CHAT RPCs (Allow Active Admins + Return Sender Username)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_order_chat_messages(
  p_order_id UUID
)
RETURNS TABLE (
  id UUID,
  order_id UUID,
  sender_id UUID,
  sender_username TEXT,
  sender_role TEXT,
  body TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
  v_order public.marketplace_orders;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_is_admin := public.is_active_admin(v_uid);

  SELECT * INTO v_order
  FROM public.marketplace_orders o
  WHERE o.id = p_order_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF NOT v_is_admin AND v_order.buyer_id <> v_uid AND v_order.seller_id <> v_uid THEN
    RAISE EXCEPTION 'Unauthorized: only the buyer, vendor, or an admin can view this order chat.';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.order_id,
    m.sender_id,
    COALESCE(p.username, 'member')::TEXT AS sender_username,
    m.sender_role,
    m.body,
    m.created_at
  FROM public.marketplace_order_messages m
  LEFT JOIN public.profiles p ON p.id = m.sender_id
  WHERE m.order_id = p_order_id
  ORDER BY m.created_at ASC
  LIMIT 300;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_order_chat_message(
  p_order_id UUID,
  p_body TEXT
)
RETURNS public.marketplace_order_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
  v_clean TEXT := trim(COALESCE(p_body, ''));
  v_order public.marketplace_orders;
  v_role TEXT;
  v_msg public.marketplace_order_messages;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_is_admin := public.is_active_admin(v_uid);

  IF char_length(v_clean) < 1 OR char_length(v_clean) > 1000 THEN
    RAISE EXCEPTION 'Message must be between 1 and 1000 characters.';
  END IF;

  SELECT * INTO v_order
  FROM public.marketplace_orders
  WHERE id = p_order_id;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.buyer_id = v_uid AND (public.is_approved_member(v_uid) OR v_is_admin) THEN
    v_role := 'buyer';
  ELSIF v_order.seller_id = v_uid AND (public.is_approved_member(v_uid) OR v_is_admin) THEN
    v_role := 'seller';
  ELSIF v_is_admin THEN
    v_role := 'admin';
  ELSE
    RAISE EXCEPTION 'Unauthorized: only order participants or active admins can message in this chat.';
  END IF;

  INSERT INTO public.marketplace_order_messages (
    order_id,
    sender_id,
    buyer_id,
    seller_id,
    sender_role,
    body
  )
  VALUES (
    p_order_id,
    v_uid,
    v_order.buyer_id,
    v_order.seller_id,
    v_role,
    v_clean
  )
  RETURNING * INTO v_msg;

  -- Mark sender's own read cursor up to date
  INSERT INTO public.marketplace_order_chat_reads (order_id, user_id, last_read_at)
  VALUES (p_order_id, v_uid, now())
  ON CONFLICT (order_id, user_id)
  DO UPDATE SET last_read_at = EXCLUDED.last_read_at;

  RETURN v_msg;
END;
$$;

-- Ensure Admins can also fetch their own buyer/seller orders cleanly via get_my_marketplace_orders()
CREATE OR REPLACE FUNCTION public.get_my_marketplace_orders()
RETURNS TABLE (
  id UUID,
  listing_id UUID,
  listing_title TEXT,
  listing_category TEXT,
  buyer_id UUID,
  buyer_username TEXT,
  seller_id UUID,
  seller_username TEXT,
  requested_game_currency_amount BIGINT,
  agreed_price_amount NUMERIC,
  agreed_price_currency TEXT,
  recipient_lagos_life_username TEXT,
  fulfillment_mode TEXT,
  status TEXT,
  buyer_note TEXT,
  seller_note TEXT,
  seller_marked_sent_at TIMESTAMPTZ,
  buyer_confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL OR (
    NOT public.is_approved_member(v_user_id)
    AND NOT public.is_active_admin(v_user_id)
  ) THEN
    RAISE EXCEPTION 'Approved membership required.';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.listing_id,
    l.title AS listing_title,
    l.category AS listing_category,
    o.buyer_id,
    COALESCE(bp.username, 'buyer')::TEXT AS buyer_username,
    o.seller_id,
    COALESCE(sp.username, 'seller')::TEXT AS seller_username,
    o.requested_game_currency_amount,
    o.agreed_price_amount,
    o.agreed_price_currency,
    o.recipient_lagos_life_username,
    o.fulfillment_mode,
    o.status,
    o.buyer_note,
    o.seller_note,
    o.seller_marked_sent_at,
    o.buyer_confirmed_at,
    o.created_at,
    o.updated_at
  FROM public.marketplace_orders o
  JOIN public.marketplace_listings l ON l.id = o.listing_id
  LEFT JOIN public.profiles bp ON bp.id = o.buyer_id
  LEFT JOIN public.profiles sp ON sp.id = o.seller_id
  WHERE o.buyer_id = v_user_id
     OR o.seller_id = v_user_id
  ORDER BY o.updated_at DESC, o.created_at DESC;
END;
$$;

-- ============================================================================
-- 5. AUTOMATIC NOTIFICATION TRIGGERS (Server-Authoritative Delivery)
-- ============================================================================

-- A. Notify recipient(s) immediately whenever an Order Chat message is sent
CREATE OR REPLACE FUNCTION public.handle_notify_order_chat_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.marketplace_orders;
  v_listing_title TEXT;
  v_sender_username TEXT;
  v_preview TEXT;
BEGIN
  SELECT * INTO v_order
  FROM public.marketplace_orders
  WHERE id = NEW.order_id;

  IF v_order.id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(title, 'Marketplace Order')
  INTO v_listing_title
  FROM public.marketplace_listings
  WHERE id = v_order.listing_id;

  SELECT COALESCE(username, 'member')
  INTO v_sender_username
  FROM public.profiles
  WHERE id = NEW.sender_id;

  v_preview := left(NEW.body, 140);

  -- Bump parent order updated_at so active conversations float to top
  UPDATE public.marketplace_orders
  SET updated_at = now()
  WHERE id = NEW.order_id;

  -- Buyer sent message -> notify Seller
  IF NEW.sender_id = v_order.buyer_id AND v_order.seller_id <> NEW.sender_id THEN
    INSERT INTO public.user_notifications (
      user_id, type, title, body, link_path, order_id, listing_id, actor_id
    ) VALUES (
      v_order.seller_id,
      'chat_message',
      'New message from @' || v_sender_username,
      v_listing_title || ': "' || v_preview || '"',
      '/dashboard/marketplace/orders?tab=sales&order=' || v_order.id::TEXT || '&chat=1',
      v_order.id,
      v_order.listing_id,
      NEW.sender_id
    );
  -- Seller sent message -> notify Buyer
  ELSIF NEW.sender_id = v_order.seller_id AND v_order.buyer_id <> NEW.sender_id THEN
    INSERT INTO public.user_notifications (
      user_id, type, title, body, link_path, order_id, listing_id, actor_id
    ) VALUES (
      v_order.buyer_id,
      'chat_message',
      'Vendor @' || v_sender_username || ' replied',
      v_listing_title || ': "' || v_preview || '"',
      '/dashboard/marketplace/orders?tab=purchases&order=' || v_order.id::TEXT || '&chat=1',
      v_order.id,
      v_order.listing_id,
      NEW.sender_id
    );
  -- Admin stepped into third-party chat -> notify both Buyer and Seller
  ELSE
    IF v_order.buyer_id <> NEW.sender_id THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        v_order.buyer_id,
        'chat_message',
        'Admin @' || v_sender_username || ' messaged on your order',
        v_listing_title || ': "' || v_preview || '"',
        '/dashboard/marketplace/orders?tab=purchases&order=' || v_order.id::TEXT || '&chat=1',
        v_order.id,
        v_order.listing_id,
        NEW.sender_id
      );
    END IF;

    IF v_order.seller_id <> NEW.sender_id AND v_order.seller_id <> v_order.buyer_id THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        v_order.seller_id,
        'chat_message',
        'Admin @' || v_sender_username || ' messaged on your sale',
        v_listing_title || ': "' || v_preview || '"',
        '/dashboard/marketplace/orders?tab=sales&order=' || v_order.id::TEXT || '&chat=1',
        v_order.id,
        v_order.listing_id,
        NEW.sender_id
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_order_chat_message ON public.marketplace_order_messages;
CREATE TRIGGER trg_notify_order_chat_message
  AFTER INSERT ON public.marketplace_order_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_notify_order_chat_message();

-- B. Notify Seller when a new Marketplace Order is placed + notify participants on status updates
CREATE OR REPLACE FUNCTION public.handle_notify_marketplace_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_listing_title TEXT;
  v_buyer_username TEXT;
  v_seller_username TEXT;
  v_admin RECORD;
BEGIN
  SELECT COALESCE(title, 'Marketplace Item')
  INTO v_listing_title
  FROM public.marketplace_listings
  WHERE id = NEW.listing_id;

  SELECT COALESCE(username, 'buyer') INTO v_buyer_username FROM public.profiles WHERE id = NEW.buyer_id;
  SELECT COALESCE(username, 'seller') INTO v_seller_username FROM public.profiles WHERE id = NEW.seller_id;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.user_notifications (
      user_id, type, title, body, link_path, order_id, listing_id, actor_id
    ) VALUES (
      NEW.seller_id,
      'order_placed',
      'New Order from @' || v_buyer_username,
      v_listing_title || ' (' || NEW.agreed_price_currency || ' ' || NEW.agreed_price_amount::TEXT || ') — Tap to chat & fulfil.',
      '/dashboard/marketplace/orders?tab=sales&order=' || NEW.id::TEXT || '&chat=1',
      NEW.id,
      NEW.listing_id,
      NEW.buyer_id
    );
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'accepted' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.buyer_id,
        'order_status',
        'Order Accepted by @' || v_seller_username,
        v_listing_title || ' — Coordinate payment & delivery in Order Chat.',
        '/dashboard/marketplace/orders?tab=purchases&order=' || NEW.id::TEXT || '&chat=1',
        NEW.id,
        NEW.listing_id,
        NEW.seller_id
      );
    ELSIF NEW.status = 'rejected' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.buyer_id,
        'order_status',
        'Order Declined by @' || v_seller_username,
        v_listing_title || COALESCE(' — ' || NEW.seller_note, ''),
        '/dashboard/marketplace/orders?tab=purchases&order=' || NEW.id::TEXT,
        NEW.id,
        NEW.listing_id,
        NEW.seller_id
      );
    ELSIF NEW.status = 'in_progress' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.buyer_id,
        'order_status',
        'Delivery In Progress',
        '@' || v_seller_username || ' started fulfilling ' || v_listing_title || '.',
        '/dashboard/marketplace/orders?tab=purchases&order=' || NEW.id::TEXT || '&chat=1',
        NEW.id,
        NEW.listing_id,
        NEW.seller_id
      );
    ELSIF NEW.status = 'seller_marked_sent' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.buyer_id,
        'order_status',
        'Delivery Sent — Please Confirm Receipt',
        '@' || v_seller_username || ' marked ' || v_listing_title || ' as delivered.',
        '/dashboard/marketplace/orders?tab=purchases&order=' || NEW.id::TEXT,
        NEW.id,
        NEW.listing_id,
        NEW.seller_id
      );
    ELSIF NEW.status = 'buyer_confirmed' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.seller_id,
        'order_status',
        'Buyer Confirmed Receipt!',
        '@' || v_buyer_username || ' confirmed delivery for ' || v_listing_title || '.',
        '/dashboard/marketplace/orders?tab=sales&order=' || NEW.id::TEXT,
        NEW.id,
        NEW.listing_id,
        NEW.buyer_id
      );
    ELSIF NEW.status = 'cancelled' THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, order_id, listing_id, actor_id
      ) VALUES (
        NEW.seller_id,
        'order_status',
        'Order Cancelled by @' || v_buyer_username,
        v_listing_title || ' was cancelled before fulfilment.',
        '/dashboard/marketplace/orders?tab=sales&order=' || NEW.id::TEXT,
        NEW.id,
        NEW.listing_id,
        NEW.buyer_id
      );
    ELSIF NEW.status = 'disputed' THEN
      FOR v_admin IN
        SELECT DISTINCT ur.user_id
        FROM public.user_roles ur
        WHERE ur.role IN ('admin', 'super_admin')
      LOOP
        INSERT INTO public.user_notifications (
          user_id, type, title, body, link_path, order_id, listing_id
        ) VALUES (
          v_admin.user_id,
          'order_status',
          'Dispute Opened on Order',
          v_listing_title || ' (@' || v_buyer_username || ' vs @' || v_seller_username || ')',
          '/admin/marketplace',
          NEW.id,
          NEW.listing_id
        );
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_marketplace_order ON public.marketplace_orders;
CREATE TRIGGER trg_notify_marketplace_order
  AFTER INSERT OR UPDATE OF status ON public.marketplace_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_notify_marketplace_order();

-- C. Notify Admins on new Pending Vendor Listing & notify Vendor when Listing is Approved/Rejected
CREATE OR REPLACE FUNCTION public.handle_notify_listing_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seller_username TEXT;
  v_admin RECORD;
BEGIN
  SELECT COALESCE(username, 'vendor') INTO v_seller_username FROM public.profiles WHERE id = NEW.seller_id;

  IF TG_OP = 'INSERT' AND NEW.moderation_status = 'pending' THEN
    FOR v_admin IN
      SELECT DISTINCT ur.user_id
      FROM public.user_roles ur
      WHERE ur.role IN ('admin', 'super_admin')
        AND ur.user_id <> NEW.seller_id
    LOOP
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, listing_id, actor_id
      ) VALUES (
        v_admin.user_id,
        'listing_moderated',
        'New Vendor Product Awaiting Approval',
        '@' || v_seller_username || ' submitted "' || NEW.title || '".',
        '/admin/marketplace',
        NEW.id,
        NEW.seller_id
      );
    END LOOP;
  ELSIF TG_OP = 'UPDATE'
    AND OLD.moderation_status IS DISTINCT FROM NEW.moderation_status
    AND NEW.moderated_by IS DISTINCT FROM NEW.seller_id
  THEN
    INSERT INTO public.user_notifications (
      user_id, type, title, body, link_path, listing_id, actor_id
    ) VALUES (
      NEW.seller_id,
      'listing_moderated',
      CASE
        WHEN NEW.moderation_status = 'approved' THEN 'Your Product Is Now Live!'
        ELSE 'Product Moderation: ' || upper(NEW.moderation_status)
      END,
      '"' || NEW.title || '"' || COALESCE(' — ' || NEW.moderation_note, ''),
      '/dashboard/vendors',
      NEW.id,
      NEW.moderated_by
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_listing_moderation ON public.marketplace_listings;
CREATE TRIGGER trg_notify_listing_moderation
  AFTER INSERT OR UPDATE OF moderation_status ON public.marketplace_listings
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_notify_listing_moderation();

-- D. Notify Admins & Buyers on Official Money Pack Orders (if money_pack_orders exists)
CREATE OR REPLACE FUNCTION public.handle_notify_money_pack_order()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_admin RECORD;
BEGIN
  IF TG_OP = 'INSERT' THEN
    FOR v_admin IN
      SELECT DISTINCT ur.user_id
      FROM public.user_roles ur
      WHERE ur.role IN ('admin', 'super_admin')
    LOOP
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, actor_id
      ) VALUES (
        v_admin.user_id,
        'money_pack',
        'New Money Pack Order (' || NEW.order_code || ')',
        NEW.pack_label || ' x' || NEW.quantity::TEXT || ' for @' || NEW.lagos_life_username,
        '/admin/marketplace',
        NEW.buyer_id
      );
    END LOOP;
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'payment_submitted' THEN
      FOR v_admin IN
        SELECT DISTINCT ur.user_id
        FROM public.user_roles ur
        WHERE ur.role IN ('admin', 'super_admin')
      LOOP
        INSERT INTO public.user_notifications (
          user_id, type, title, body, link_path, actor_id
        ) VALUES (
          v_admin.user_id,
          'money_pack',
          'Payment Submitted (' || NEW.order_code || ')',
          '@' || NEW.lagos_life_username || ' marked payment sent for ' || NEW.pack_label || '.',
          '/admin/marketplace',
          NEW.buyer_id
        );
      END LOOP;
    ELSIF NEW.status IN ('completed', 'rejected') THEN
      INSERT INTO public.user_notifications (
        user_id, type, title, body, link_path, actor_id
      ) VALUES (
        NEW.buyer_id,
        'money_pack',
        CASE
          WHEN NEW.status = 'completed' THEN 'Money Pack Delivered (' || NEW.order_code || ')'
          ELSE 'Money Pack Update (' || NEW.order_code || ')'
        END,
        NEW.pack_label || ' → @' || NEW.lagos_life_username || COALESCE(' (' || NEW.admin_note || ')', ''),
        '/dashboard/marketplace',
        NEW.approved_by
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'money_pack_orders'
  ) THEN
    DROP TRIGGER IF EXISTS trg_notify_money_pack_order ON public.money_pack_orders;
    CREATE TRIGGER trg_notify_money_pack_order
      AFTER INSERT OR UPDATE OF status ON public.money_pack_orders
      FOR EACH ROW
      EXECUTE FUNCTION public.handle_notify_money_pack_order();
  END IF;
END;
$$;

-- ============================================================================
-- 6. NOTIFICATION & UNREAD CHAT SUMMARY RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_notifications(
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  id UUID,
  type TEXT,
  title TEXT,
  body TEXT,
  link_path TEXT,
  order_id UUID,
  listing_id UUID,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    n.id,
    n.type,
    n.title,
    n.body,
    n.link_path,
    n.order_id,
    n.listing_id,
    n.read_at,
    n.created_at
  FROM public.user_notifications n
  WHERE n.user_id = v_uid
  ORDER BY n.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_unread_counts()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_unread_notifications INTEGER := 0;
  v_unread_purchase_chats INTEGER := 0;
  v_unread_sales_chats INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'unread_notifications', 0,
      'unread_order_chats', 0,
      'unread_purchase_chats', 0,
      'unread_sales_chats', 0
    );
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO v_unread_notifications
  FROM public.user_notifications n
  WHERE n.user_id = v_uid
    AND n.read_at IS NULL;

  SELECT COUNT(*)::INTEGER
  INTO v_unread_purchase_chats
  FROM public.marketplace_order_messages m
  LEFT JOIN public.marketplace_order_chat_reads r
    ON r.order_id = m.order_id AND r.user_id = v_uid
  WHERE m.buyer_id = v_uid
    AND m.sender_id <> v_uid
    AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at);

  SELECT COUNT(*)::INTEGER
  INTO v_unread_sales_chats
  FROM public.marketplace_order_messages m
  LEFT JOIN public.marketplace_order_chat_reads r
    ON r.order_id = m.order_id AND r.user_id = v_uid
  WHERE m.seller_id = v_uid
    AND m.sender_id <> v_uid
    AND (r.last_read_at IS NULL OR m.created_at > r.last_read_at);

  RETURN jsonb_build_object(
    'unread_notifications', v_unread_notifications,
    'unread_order_chats', v_unread_purchase_chats + v_unread_sales_chats,
    'unread_purchase_chats', v_unread_purchase_chats,
    'unread_sales_chats', v_unread_sales_chats
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_order_chat_summaries()
RETURNS TABLE (
  order_id UUID,
  unread_count BIGINT,
  total_messages BIGINT,
  last_message_body TEXT,
  last_message_sender TEXT,
  last_message_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  v_is_admin := public.is_active_admin(v_uid);

  RETURN QUERY
  SELECT
    o.id AS order_id,
    (
      SELECT COUNT(*)
      FROM public.marketplace_order_messages m2
      LEFT JOIN public.marketplace_order_chat_reads r
        ON r.order_id = o.id AND r.user_id = v_uid
      WHERE m2.order_id = o.id
        AND m2.sender_id <> v_uid
        AND (r.last_read_at IS NULL OR m2.created_at > r.last_read_at)
    ) AS unread_count,
    (
      SELECT COUNT(*)
      FROM public.marketplace_order_messages m3
      WHERE m3.order_id = o.id
    ) AS total_messages,
    lm.body AS last_message_body,
    COALESCE(lp.username, 'member')::TEXT AS last_message_sender,
    lm.created_at AS last_message_at
  FROM public.marketplace_orders o
  LEFT JOIN LATERAL (
    SELECT m.body, m.sender_id, m.created_at
    FROM public.marketplace_order_messages m
    WHERE m.order_id = o.id
    ORDER BY m.created_at DESC
    LIMIT 1
  ) lm ON true
  LEFT JOIN public.profiles lp ON lp.id = lm.sender_id
  WHERE v_is_admin OR o.buyer_id = v_uid OR o.seller_id = v_uid;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notification_read(
  p_notification_id UUID DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  IF p_notification_id IS NULL THEN
    UPDATE public.user_notifications
    SET read_at = now()
    WHERE user_id = v_uid
      AND read_at IS NULL;
  ELSE
    UPDATE public.user_notifications
    SET read_at = now()
    WHERE id = p_notification_id
      AND user_id = v_uid
      AND read_at IS NULL;
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_order_chat_read(
  p_order_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR p_order_id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.marketplace_order_chat_reads (order_id, user_id, last_read_at)
  VALUES (p_order_id, v_uid, now())
  ON CONFLICT (order_id, user_id)
  DO UPDATE SET last_read_at = EXCLUDED.last_read_at;

  UPDATE public.user_notifications
  SET read_at = now()
  WHERE user_id = v_uid
    AND order_id = p_order_id
    AND read_at IS NULL;

  RETURN true;
END;
$$;

-- ============================================================================
-- 7. ENSURE ADMIN PARTICIPANTS CAN PLACE & FULFIL MARKETPLACE ORDERS SEAMLESSLY
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_marketplace_order(
  p_listing_id UUID,
  p_requested_game_currency_amount BIGINT DEFAULT NULL,
  p_recipient_lagos_life_username TEXT DEFAULT NULL,
  p_buyer_note TEXT DEFAULT NULL
)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_buyer_id UUID := auth.uid();
  v_listing public.marketplace_listings;
  v_recipient TEXT;
  v_requested_qty BIGINT;
  v_committed_qty BIGINT := 0;
  v_available_qty BIGINT;
  v_agreed_price NUMERIC(18, 2);
  v_created public.marketplace_orders;
BEGIN
  IF v_buyer_id IS NULL OR (
    NOT public.is_approved_member(v_buyer_id)
    AND NOT public.is_active_admin(v_buyer_id)
  ) THEN
    RAISE EXCEPTION 'Only approved VATAR members may submit purchase requests.';
  END IF;

  SELECT * INTO v_listing
  FROM public.marketplace_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF v_listing.id IS NULL THEN
    RAISE EXCEPTION 'Listing not found.';
  END IF;

  IF v_listing.moderation_status <> 'approved' OR v_listing.status <> 'available' THEN
    RAISE EXCEPTION 'This listing is not currently available for purchase requests.';
  END IF;

  IF v_listing.seller_id = v_buyer_id THEN
    RAISE EXCEPTION 'You cannot submit a purchase request on your own listing.';
  END IF;

  v_recipient := NULLIF(trim(COALESCE(p_recipient_lagos_life_username, '')), '');

  IF v_listing.category = 'lagos_life_funds' THEN
    IF v_recipient IS NULL THEN
      RAISE EXCEPTION 'Recipient Lagos Life username is required for game-currency orders.';
    END IF;

    IF v_listing.game_currency_amount IS NULL OR v_listing.game_currency_amount <= 0 THEN
      RAISE EXCEPTION 'This game-funds listing has invalid inventory configured.';
    END IF;

    v_requested_qty := COALESCE(p_requested_game_currency_amount, v_listing.game_currency_amount);
    IF v_requested_qty IS NULL OR v_requested_qty <= 0 THEN
      RAISE EXCEPTION 'A positive game-currency quantity is required for Lagos Life funds orders.';
    END IF;

    SELECT COALESCE(SUM(COALESCE(o.requested_game_currency_amount, 0)), 0)::BIGINT
    INTO v_committed_qty
    FROM public.marketplace_orders o
    WHERE o.listing_id = v_listing.id
      AND o.status IN (
        'requested',
        'accepted',
        'in_progress',
        'seller_marked_sent',
        'disputed',
        'buyer_confirmed'
      );

    v_available_qty := v_listing.game_currency_amount - v_committed_qty;

    IF v_available_qty <= 0 THEN
      RAISE EXCEPTION 'This listing has no remaining game-currency inventory available.';
    END IF;

    IF v_requested_qty > v_available_qty THEN
      RAISE EXCEPTION 'Requested quantity (%) exceeds remaining available inventory (%).',
        v_requested_qty, v_available_qty;
    END IF;

    IF v_requested_qty = v_listing.game_currency_amount THEN
      v_agreed_price := v_listing.price_amount;
    ELSE
      v_agreed_price := ROUND(
        (v_listing.price_amount * v_requested_qty::NUMERIC)
          / v_listing.game_currency_amount::NUMERIC,
        2
      );
      IF v_agreed_price <= 0 THEN
        RAISE EXCEPTION 'Requested quantity is too small to produce a valid order price.';
      END IF;
    END IF;
  ELSE
    IF p_requested_game_currency_amount IS NOT NULL AND p_requested_game_currency_amount <= 0 THEN
      RAISE EXCEPTION 'Requested quantity must be positive when provided.';
    END IF;
    v_requested_qty := COALESCE(p_requested_game_currency_amount, v_listing.game_currency_amount);
    v_agreed_price := v_listing.price_amount;
  END IF;

  INSERT INTO public.marketplace_orders (
    listing_id,
    buyer_id,
    seller_id,
    requested_game_currency_amount,
    agreed_price_amount,
    agreed_price_currency,
    recipient_lagos_life_username,
    fulfillment_mode,
    status,
    buyer_note
  )
  VALUES (
    v_listing.id,
    v_buyer_id,
    v_listing.seller_id,
    v_requested_qty,
    v_agreed_price,
    v_listing.price_currency,
    v_recipient,
    'manual',
    'requested',
    NULLIF(trim(COALESCE(p_buyer_note, '')), '')
  )
  RETURNING * INTO v_created;

  INSERT INTO public.marketplace_order_events (
    order_id, actor_id, event_type, event_description
  ) VALUES (
    v_created.id,
    v_buyer_id,
    'order.requested',
    'Buyer submitted a manual fulfilment purchase request (' || v_agreed_price::TEXT || ' ' || v_listing.price_currency || ').'
  );

  RETURN v_created;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_marketplace_order(
  p_order_id UUID,
  p_next_status TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS public.marketplace_orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_order public.marketplace_orders;
  v_updated public.marketplace_orders;
  v_is_buyer BOOLEAN;
  v_is_seller BOOLEAN;
  v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
  v_desc TEXT;
BEGIN
  IF v_actor_id IS NULL OR (
    NOT public.is_approved_member(v_actor_id)
    AND NOT public.is_active_admin(v_actor_id)
  ) THEN
    RAISE EXCEPTION 'Approved membership required.';
  END IF;

  SELECT * INTO v_order
  FROM public.marketplace_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF v_order.id IS NULL THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  v_is_buyer := (v_order.buyer_id = v_actor_id);
  v_is_seller := (v_order.seller_id = v_actor_id);

  IF NOT v_is_buyer AND NOT v_is_seller THEN
    RAISE EXCEPTION 'Unauthorized: you are not a participant in this order.';
  END IF;

  IF v_order.status = 'disputed' THEN
    RAISE EXCEPTION 'This order is under dispute and cannot change status until resolved by an administrator.';
  END IF;

  IF v_order.status IN ('buyer_confirmed', 'cancelled', 'rejected') THEN
    RAISE EXCEPTION 'This order is already finalized (%).', v_order.status;
  END IF;

  IF p_next_status = 'cancelled' THEN
    IF NOT v_is_buyer OR v_order.status NOT IN ('requested', 'accepted') THEN
      RAISE EXCEPTION 'Only the buyer may cancel an order before fulfilment begins.';
    END IF;
    v_desc := COALESCE('Buyer cancelled the order: ' || v_clean_note, 'Buyer cancelled the order.');
  ELSIF p_next_status = 'accepted' THEN
    IF NOT v_is_seller OR v_order.status <> 'requested' THEN
      RAISE EXCEPTION 'Only the seller may accept a requested order.';
    END IF;
    v_desc := COALESCE('Seller accepted the request: ' || v_clean_note, 'Seller accepted the purchase request.');
  ELSIF p_next_status = 'rejected' THEN
    IF NOT v_is_seller OR v_order.status <> 'requested' THEN
      RAISE EXCEPTION 'Only the seller may reject a requested order.';
    END IF;
    v_desc := COALESCE('Seller rejected the request: ' || v_clean_note, 'Seller rejected the purchase request.');
  ELSIF p_next_status = 'in_progress' THEN
    IF NOT v_is_seller OR v_order.status <> 'accepted' THEN
      RAISE EXCEPTION 'Only the seller may mark an accepted order as in progress.';
    END IF;
    v_desc := COALESCE('Seller marked fulfilment in progress: ' || v_clean_note, 'Seller began manual fulfilment.');
  ELSIF p_next_status = 'seller_marked_sent' THEN
    IF NOT v_is_seller OR v_order.status NOT IN ('accepted', 'in_progress') THEN
      RAISE EXCEPTION 'Only the seller may mark an accepted or in-progress order as sent.';
    END IF;
    v_desc := COALESCE('Seller marked delivery as sent: ' || v_clean_note, 'Seller marked manual delivery as sent (awaiting buyer confirmation).');
  ELSIF p_next_status = 'buyer_confirmed' THEN
    IF NOT v_is_buyer OR v_order.status <> 'seller_marked_sent' THEN
      RAISE EXCEPTION 'Only the buyer may confirm receipt after the seller marks the order as sent.';
    END IF;
    v_desc := COALESCE('Buyer confirmed receipt: ' || v_clean_note, 'Buyer confirmed receipt of the order.');
  ELSE
    RAISE EXCEPTION 'Invalid or unsupported order transition to: %', p_next_status;
  END IF;

  UPDATE public.marketplace_orders
  SET
    status = p_next_status,
    seller_note = CASE WHEN v_is_seller AND v_clean_note IS NOT NULL THEN v_clean_note ELSE seller_note END,
    buyer_note = CASE WHEN v_is_buyer AND v_clean_note IS NOT NULL THEN v_clean_note ELSE buyer_note END,
    seller_marked_sent_at = CASE WHEN p_next_status = 'seller_marked_sent' THEN now() ELSE seller_marked_sent_at END,
    buyer_confirmed_at = CASE WHEN p_next_status = 'buyer_confirmed' THEN now() ELSE buyer_confirmed_at END
  WHERE id = p_order_id
  RETURNING * INTO v_updated;

  INSERT INTO public.marketplace_order_events (
    order_id, actor_id, event_type, event_description
  ) VALUES (
    v_updated.id,
    v_actor_id,
    'order.' || p_next_status,
    v_desc
  );

  RETURN v_updated;
END;
$$;

-- ============================================================================
-- 8. FUNCTION GRANTS
-- ============================================================================
REVOKE ALL ON FUNCTION public.create_marketplace_order(UUID, BIGINT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_marketplace_order(UUID, BIGINT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.transition_marketplace_order(UUID, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_marketplace_order(UUID, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_order_chat_messages(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_order_chat_messages(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.send_order_chat_message(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_order_chat_message(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_marketplace_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_marketplace_orders() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_notifications(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_notifications(INTEGER) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_unread_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_unread_counts() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_order_chat_summaries() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_order_chat_summaries() TO authenticated;

REVOKE ALL ON FUNCTION public.mark_notification_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_notification_read(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.mark_order_chat_read(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_order_chat_read(UUID) TO authenticated;

-- ============================================================================
-- 9. ADMIN REVIEW CURATION, FEATURED PINNING & DISPLAY COUNT CONTROLS
-- ============================================================================
ALTER TABLE public.site_reviews
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hidden_by_admin BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS site_reviews_featured_visible_idx
  ON public.site_reviews (is_visible, is_featured DESC, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.site_review_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  display_mode TEXT NOT NULL DEFAULT 'all_visible' CHECK (
    display_mode IN ('all_visible', 'featured_only')
  ),
  max_display_count INTEGER NOT NULL DEFAULT 6 CHECK (
    max_display_count BETWEEN 1 AND 24
  ),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.site_review_settings (id, display_mode, max_display_count)
VALUES (1, 'all_visible', 6)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.site_review_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.site_review_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.site_review_settings TO anon, authenticated;

DROP POLICY IF EXISTS "site_review_settings_select_all" ON public.site_review_settings;
CREATE POLICY "site_review_settings_select_all"
  ON public.site_review_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Public feed respects Admin's display_mode ('featured_only' vs 'all_visible') and max_display_count
DROP FUNCTION IF EXISTS public.get_public_reviews(INTEGER);
CREATE OR REPLACE FUNCTION public.get_public_reviews(p_limit INTEGER DEFAULT 24)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  username TEXT,
  full_name TEXT,
  vip_tier TEXT,
  rating INTEGER,
  comment TEXT,
  is_featured BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  total_visible_count INTEGER,
  overall_avg_rating NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mode TEXT := 'all_visible';
  v_max_count INTEGER := 6;
  v_featured_count INTEGER := 0;
  v_total_visible INTEGER := 0;
  v_avg NUMERIC := 5.0;
  v_effective_limit INTEGER;
BEGIN
  SELECT s.display_mode, s.max_display_count
  INTO v_mode, v_max_count
  FROM public.site_review_settings s
  WHERE s.id = 1;

  v_mode := COALESCE(v_mode, 'all_visible');
  v_max_count := COALESCE(v_max_count, 6);
  v_effective_limit := LEAST(
    GREATEST(1, v_max_count),
    GREATEST(1, COALESCE(p_limit, 24))
  );

  SELECT
    COUNT(*)::INTEGER,
    COALESCE(ROUND(AVG(r.rating)::NUMERIC, 2), 5.0),
    COUNT(*) FILTER (WHERE r.is_featured = true)::INTEGER
  INTO v_total_visible, v_avg, v_featured_count
  FROM public.site_reviews r
  WHERE r.is_visible = true;

  RETURN QUERY
  SELECT
    r.id,
    r.user_id,
    COALESCE(p.username, 'member')::TEXT AS username,
    COALESCE(p.full_name, 'VATAR Member')::TEXT AS full_name,
    CASE WHEN v.expires_at > now() THEN v.tier ELSE NULL END AS vip_tier,
    r.rating,
    r.comment,
    r.is_featured,
    r.created_at,
    r.updated_at,
    v_total_visible AS total_visible_count,
    v_avg AS overall_avg_rating
  FROM public.site_reviews r
  LEFT JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.vip_memberships v ON v.user_id = r.user_id
  WHERE r.is_visible = true
    AND (
      v_mode <> 'featured_only'
      OR v_featured_count = 0
      OR r.is_featured = true
    )
  ORDER BY r.is_featured DESC, r.updated_at DESC
  LIMIT v_effective_limit;
END;
$$;

-- Upgrade submit_site_review so admin-hidden reviews stay hidden until admin approves,
-- and notify active admins when a new review is posted
CREATE OR REPLACE FUNCTION public.submit_site_review(
  p_rating INTEGER,
  p_comment TEXT
)
RETURNS public.site_reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := trim(COALESCE(p_comment, ''));
  v_review public.site_reviews;
  v_username TEXT;
  v_admin RECORD;
BEGIN
  IF v_uid IS NULL OR (
    NOT public.is_approved_member(v_uid)
    AND NOT public.is_active_admin(v_uid)
  ) THEN
    RAISE EXCEPTION 'Sign in as an approved member to leave a verified review.';
  END IF;

  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Rating must be between 1 and 5 stars.';
  END IF;

  IF char_length(v_clean) < 5 OR char_length(v_clean) > 400 THEN
    RAISE EXCEPTION 'Review must be between 5 and 400 characters.';
  END IF;

  INSERT INTO public.site_reviews (user_id, rating, comment, is_visible)
  VALUES (v_uid, p_rating, v_clean, true)
  ON CONFLICT (user_id) DO UPDATE SET
    rating = EXCLUDED.rating,
    comment = EXCLUDED.comment,
    is_visible = CASE
      WHEN public.site_reviews.hidden_by_admin THEN false
      ELSE true
    END
  RETURNING * INTO v_review;

  SELECT COALESCE(username, 'member') INTO v_username FROM public.profiles WHERE id = v_uid;

  FOR v_admin IN
    SELECT DISTINCT ur.user_id
    FROM public.user_roles ur
    WHERE ur.role IN ('admin', 'super_admin')
      AND ur.user_id <> v_uid
  LOOP
    INSERT INTO public.user_notifications (
      user_id, type, title, body, link_path, actor_id
    ) VALUES (
      v_admin.user_id,
      'system',
      'Member Review (' || p_rating::TEXT || '/5 ★) from @' || v_username,
      '"' || left(v_clean, 140) || '"',
      '/admin/reviews',
      v_uid
    );
  END LOOP;

  RETURN v_review;
END;
$$;

-- Admin RPC: List ALL reviews (visible + hidden, featured + unfeatured)
CREATE OR REPLACE FUNCTION public.admin_get_all_reviews()
RETURNS TABLE (
  id UUID,
  user_id UUID,
  username TEXT,
  full_name TEXT,
  vip_tier TEXT,
  rating INTEGER,
  comment TEXT,
  is_visible BOOLEAN,
  is_featured BOOLEAN,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.user_id,
    COALESCE(p.username, 'member')::TEXT AS username,
    COALESCE(p.full_name, 'VATAR Member')::TEXT AS full_name,
    CASE WHEN v.expires_at > now() THEN v.tier ELSE NULL END AS vip_tier,
    r.rating,
    r.comment,
    r.is_visible,
    r.is_featured,
    r.created_at,
    r.updated_at
  FROM public.site_reviews r
  LEFT JOIN public.profiles p ON p.id = r.user_id
  LEFT JOIN public.vip_memberships v ON v.user_id = r.user_id
  ORDER BY r.is_featured DESC, r.updated_at DESC;
END;
$$;

-- Admin RPC: Moderate a review (Choose/Feature or Show/Hide)
CREATE OR REPLACE FUNCTION public.admin_moderate_review(
  p_review_id UUID,
  p_is_visible BOOLEAN DEFAULT NULL,
  p_is_featured BOOLEAN DEFAULT NULL
)
RETURNS public.site_reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_updated public.site_reviews;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  UPDATE public.site_reviews
  SET
    is_visible = COALESCE(p_is_visible, is_visible),
    hidden_by_admin = CASE
      WHEN p_is_visible IS NULL THEN hidden_by_admin
      ELSE (NOT p_is_visible)
    END,
    is_featured = COALESCE(p_is_featured, is_featured)
  WHERE id = p_review_id
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RAISE EXCEPTION 'Review not found.';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, target_user_id, metadata)
  VALUES (
    v_uid,
    'site_review.moderated',
    'site_review',
    v_updated.id,
    v_updated.user_id,
    jsonb_build_object(
      'is_visible', v_updated.is_visible,
      'is_featured', v_updated.is_featured
    )
  );

  RETURN v_updated;
END;
$$;

-- Admin RPC: Delete a review permanently
CREATE OR REPLACE FUNCTION public.admin_delete_review(
  p_review_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_existing public.site_reviews;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  DELETE FROM public.site_reviews
  WHERE id = p_review_id
  RETURNING * INTO v_existing;

  IF v_existing.id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, target_user_id, metadata)
  VALUES (
    v_uid,
    'site_review.deleted',
    'site_review',
    v_existing.id,
    v_existing.user_id,
    jsonb_build_object('rating', v_existing.rating)
  );

  RETURN true;
END;
$$;

-- Admin RPC: Update global review display settings (Featured Only vs All + Max Display Count e.g. 3)
CREATE OR REPLACE FUNCTION public.admin_update_review_settings(
  p_display_mode TEXT,
  p_max_display_count INTEGER
)
RETURNS public.site_review_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_mode TEXT := lower(trim(COALESCE(p_display_mode, 'all_visible')));
  v_count INTEGER := LEAST(GREATEST(COALESCE(p_max_display_count, 3), 1), 24);
  v_settings public.site_review_settings;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_admin(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized: active administrator role required.';
  END IF;

  IF v_mode NOT IN ('all_visible', 'featured_only') THEN
    RAISE EXCEPTION 'Invalid display mode: %', p_display_mode;
  END IF;

  INSERT INTO public.site_review_settings (id, display_mode, max_display_count, updated_by, updated_at)
  VALUES (1, v_mode, v_count, v_uid, now())
  ON CONFLICT (id) DO UPDATE SET
    display_mode = EXCLUDED.display_mode,
    max_display_count = EXCLUDED.max_display_count,
    updated_by = v_uid,
    updated_at = now()
  RETURNING * INTO v_settings;

  RETURN v_settings;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_reviews(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_reviews(INTEGER) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_site_review(INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_site_review(INTEGER, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_all_reviews() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_all_reviews() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_moderate_review(UUID, BOOLEAN, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_moderate_review(UUID, BOOLEAN, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_delete_review(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_review(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_review_settings(TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_review_settings(TEXT, INTEGER) TO authenticated;
