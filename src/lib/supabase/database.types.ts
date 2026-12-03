export type MembershipStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type AppRole = 'admin' | 'super_admin' | 'moderator';

export type CompetitionStatus =
  | 'draft'
  | 'published'
  | 'registration_open'
  | 'registration_closed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type CompetitionRegistrationStatus =
  | 'registered'
  | 'withdrawn'
  | 'disqualified'
  | 'removed';

export type MarketplaceCategoryCode =
  | 'lagos_life_funds'
  | 'digital_goods'
  | 'digital_services'
  | 'cars_vehicles'
  | 'fashion_clothing'
  | 'gadgets_electronics'
  | 'real_estate'
  | 'community_products';

export type MarketplaceListingStatus = 'available' | 'unavailable' | 'sold';

export type MarketplaceModerationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'removed';

export type MarketplaceOrderStatus =
  | 'requested'
  | 'accepted'
  | 'in_progress'
  | 'seller_marked_sent'
  | 'buyer_confirmed'
  | 'cancelled'
  | 'disputed'
  | 'rejected';

export type MarketplaceFulfillmentMode = 'manual' | 'official_api';

export type MarketplaceDisputeReason =
  | 'currency_not_received'
  | 'incorrect_amount'
  | 'incorrect_recipient'
  | 'seller_unresponsive'
  | 'other';

export type MarketplaceDisputeStatus =
  | 'open'
  | 'under_review'
  | 'resolved'
  | 'dismissed';

export type AnnouncementCategory =
  | 'general'
  | 'competitions'
  | 'marketplace'
  | 'important';

export type AnnouncementPriority = 'low' | 'normal' | 'high' | 'urgent';

export type AnnouncementStatus = 'draft' | 'published' | 'archived';

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ProfileRecord = {
  id: string;
  username: string;
  full_name: string;
  lagos_life_username: string;
  avatar_url: string | null;
  bio: string | null;
  created_at: string;
  updated_at: string;
};

export type MembershipRecord = {
  id: string;
  user_id: string;
  status: MembershipStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
  updated_at: string;
};

export type UserRoleRecord = {
  id: string;
  user_id: string;
  role: AppRole;
  granted_by: string | null;
  created_at: string;
};

export type AuditLogRecord = {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  target_user_id: string | null;
  metadata: Json;
  created_at: string;
};

export type CompetitionRecord = {
  id: string;
  title: string;
  slug: string;
  description: string;
  competition_type: string;
  banner_image_url: string | null;
  registration_start: string | null;
  registration_end: string | null;
  competition_start: string | null;
  competition_end: string | null;
  participant_limit: number | null;
  status: CompetitionStatus;
  rules: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CompetitionRegistrationRecord = {
  id: string;
  competition_id: string;
  user_id: string;
  status: CompetitionRegistrationStatus;
  status_reason: string | null;
  reviewed_by: string | null;
  registered_at: string;
  updated_at: string;
};

export type CompetitionResultRecord = {
  id: string;
  competition_id: string;
  user_id: string;
  placement: number;
  points_awarded: number;
  result_note: string | null;
  is_published: boolean;
  recorded_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CompetitionParticipantCountRow = {
  competition_id: string;
  registered_count: number;
};

export type PublishedCompetitionResultRow = {
  result_id: string;
  user_id: string;
  username: string;
  placement: number;
  points_awarded: number;
  result_note: string | null;
};

export type LeaderboardRankRow = {
  rank_position: number;
  user_id: string;
  username: string;
  total_points: number;
  competitions_played: number;
  wins: number;
  podiums: number;
  best_placement: number;
};

export type MarketplaceListingRecord = {
  id: string;
  seller_id: string;
  category: MarketplaceCategoryCode;
  title: string;
  description: string;
  price_amount: number;
  price_currency: string;
  game_currency_amount: number | null;
  seller_contact_note: string | null;
  location?: string;
  image_urls?: string[];
  status: MarketplaceListingStatus;
  moderation_status: MarketplaceModerationStatus;
  moderation_note: string | null;
  moderated_by: string | null;
  moderated_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MarketplaceListingWithSellerRow = {
  id: string;
  seller_id: string;
  seller_username: string;
  category: MarketplaceCategoryCode;
  title: string;
  description: string;
  price_amount: number;
  price_currency: string;
  game_currency_amount: number | null;
  seller_contact_note: string | null;
  location?: string;
  image_urls?: string[];
  status: MarketplaceListingStatus;
  moderation_status: MarketplaceModerationStatus;
  moderation_note: string | null;
  created_at: string;
  updated_at: string;
  likes_count?: number;
  comments_count?: number;
  viewer_has_liked?: boolean;
  viewer_has_favorited?: boolean;
  vendor_store_name?: string | null;
  vendor_store_slug?: string | null;
  vendor_is_verified?: boolean;
};

export type MarketplaceListingCommentRecord = {
  id: string;
  listing_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

export type MarketplaceListingCommentRow = MarketplaceListingCommentRecord & {
  username: string;
  full_name: string;
};

export type MarketplaceOrderRecord = {
  id: string;
  listing_id: string;
  buyer_id: string;
  seller_id: string;
  requested_game_currency_amount: number | null;
  agreed_price_amount: number;
  agreed_price_currency: string;
  recipient_lagos_life_username: string | null;
  fulfillment_mode: MarketplaceFulfillmentMode;
  status: MarketplaceOrderStatus;
  buyer_note: string | null;
  seller_note: string | null;
  seller_marked_sent_at: string | null;
  buyer_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MyMarketplaceOrderRow = {
  id: string;
  listing_id: string;
  listing_title: string;
  listing_category: MarketplaceCategoryCode;
  buyer_id: string;
  buyer_username: string;
  seller_id: string;
  seller_username: string;
  requested_game_currency_amount: number | null;
  agreed_price_amount: number;
  agreed_price_currency: string;
  recipient_lagos_life_username: string | null;
  fulfillment_mode: MarketplaceFulfillmentMode;
  status: MarketplaceOrderStatus;
  buyer_note: string | null;
  seller_note: string | null;
  seller_marked_sent_at: string | null;
  buyer_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MarketplaceDisputeRecord = {
  id: string;
  order_id: string;
  opened_by: string;
  reason: MarketplaceDisputeReason;
  description: string;
  status: MarketplaceDisputeStatus;
  admin_resolution_note: string | null;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
};

export type MarketplaceOrderEventRecord = {
  id: string;
  order_id: string;
  actor_id: string | null;
  event_type: string;
  event_description: string;
  created_at: string;
};

export type AnnouncementRecord = {
  id: string;
  title: string;
  slug: string;
  content: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  is_pinned: boolean;
  status: AnnouncementStatus;
  published_at: string | null;
  author_id: string | null;
  created_at: string;
  updated_at: string;
};

export type AnnouncementReadRecord = {
  id: string;
  announcement_id: string;
  user_id: string;
  read_at: string;
};

export type MemberAnnouncementRow = {
  id: string;
  title: string;
  slug: string;
  content: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  is_pinned: boolean;
  published_at: string | null;
  author_username: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
};

export type MoneyPackCode =
  | '100B'
  | '200B'
  | '300B'
  | '400B'
  | '500B'
  | '600B'
  | '700B'
  | '800B'
  | '900B'
  | '1T';

export type MoneyPackOrderStatus =
  | 'awaiting_payment'
  | 'payment_submitted'
  | 'paid_queued'
  | 'sending'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export type MoneyPackSettingsRecord = {
  id: number;
  bank_name: string;
  account_number: string;
  account_name: string;
  whatsapp_number: string;
  telegram_url: string;
  is_enabled: boolean;
  rate_per_trillion_ngn?: number;
  half_trillion_rate_ngn?: number;
  sell_rate_per_trillion_ngn?: number;
  sell_enabled?: boolean;
  daily_sell_limit_trillions?: number;
  collector_lagos_life_username?: string;
  flutterwave_public_key?: string;
  flutterwave_enabled?: boolean;
  pass_gateway_fee?: boolean;
  auto_disburse_enabled?: boolean;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
};

export type VipTierCode = 'gold' | 'platinum' | 'diamond' | 'elite';

export type VipUpgradeStatus =
  | 'awaiting_payment'
  | 'payment_submitted'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type VipMembershipRecord = {
  user_id: string;
  tier: VipTierCode;
  discount_percent: number;
  monthly_price_ngn: number;
  started_at: string;
  expires_at: string;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
};

export type VipUpgradeRequestRecord = {
  id: string;
  request_code: string;
  user_id: string;
  tier: VipTierCode;
  discount_percent: number;
  price_ngn: number;
  payable_total_ngn?: number | null;
  gateway_tx_ref?: string | null;
  flutterwave_tx_id?: string | null;
  status: VipUpgradeStatus;
  payment_submitted_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
};

export type MoneyPackOrderRecord = {
  id: string;
  order_code: string;
  buyer_id: string;
  lagos_life_username: string;
  pack_code: MoneyPackCode;
  pack_label: string;
  quantity: number;
  in_game_amount: number;
  unit_price_ngn: number;
  total_price_ngn: number;
  gateway_fee_ngn?: number;
  payable_total_ngn?: number | null;
  gateway_tx_ref?: string | null;
  flutterwave_tx_id?: string | null;
  payment_method?: 'flutterwave' | 'wallet' | 'manual_bank';
  payment_verified?: boolean;
  paid_at?: string | null;
  delivered_in_game_amount?: number;
  discount_percent?: number;
  vip_tier?: string | null;
  status: MoneyPackOrderStatus;
  buyer_note: string | null;
  admin_note: string | null;
  payment_submitted_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CurrencyRateTickRecord = {
  id: string;
  buy_rate_1t: number;
  buy_rate_500b: number;
  sell_rate_1t: number;
  note: string;
  changed_by: string | null;
  created_at: string;
};

export type TradingWalletRecord = {
  user_id: string;
  balance_ngn: number;
  total_bought_trillions: number;
  total_sold_trillions: number;
  updated_at: string;
};

export type TradingWalletLedgerRecord = {
  id: string;
  user_id: string;
  direction: 'credit' | 'debit';
  amount_ngn: number;
  category: 'deposit' | 'buy_currency' | 'sell_currency' | 'withdrawal' | 'withdrawal_refund';
  reference: string;
  description: string;
  created_at: string;
};

export type TradingWalletDepositRecord = {
  id: string;
  tx_ref: string;
  user_id: string;
  credit_amount_ngn: number;
  payable_total_ngn: number;
  status: 'pending' | 'completed' | 'cancelled';
  flutterwave_tx_id: string | null;
  completed_at: string | null;
  created_at: string;
};

export type CurrencySellOrderRecord = {
  id: string;
  order_code: string;
  seller_id: string;
  trillions: number;
  in_game_amount: number;
  rate_per_trillion_ngn: number;
  payout_amount_ngn: number;
  sender_lagos_life_username: string;
  collector_lagos_life_username: string;
  transfer_job_id: string | null;
  transfer_receipt_ref: string | null;
  payout_destination: 'wallet' | 'bank';
  bank_name: string;
  account_number: string;
  account_name: string;
  status: 'pending_verification' | 'credited_wallet' | 'paid_bank' | 'rejected';
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type WalletWithdrawalRequestRecord = {
  id: string;
  request_code: string;
  user_id: string;
  amount_ngn: number;
  bank_name: string;
  account_number: string;
  account_name: string;
  status: 'pending' | 'paid' | 'rejected';
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PublicReviewRow = {
  id: string;
  user_id: string;
  username: string;
  full_name: string;
  vip_tier: string | null;
  rating: number;
  comment: string;
  is_featured?: boolean;
  created_at: string;
  updated_at: string;
  total_visible_count?: number;
  overall_avg_rating?: number;
};

export type SiteReviewRecord = {
  id: string;
  user_id: string;
  rating: number;
  comment: string;
  is_visible: boolean;
  is_featured?: boolean;
  hidden_by_admin?: boolean;
  created_at: string;
  updated_at: string;
};

export type AdminReviewRow = {
  id: string;
  user_id: string;
  username: string;
  full_name: string;
  vip_tier: string | null;
  rating: number;
  comment: string;
  is_visible: boolean;
  is_featured: boolean;
  created_at: string;
  updated_at: string;
};

export type SiteReviewDisplayMode = 'all_visible' | 'featured_only';

export type SiteReviewSettingsRecord = {
  id: number;
  display_mode: SiteReviewDisplayMode;
  max_display_count: number;
  updated_by: string | null;
  updated_at: string;
};

export type VendorStoreStatus = 'pending' | 'approved' | 'suspended';

export type VendorStoreRecord = {
  id: string;
  owner_id: string;
  slug: string;
  store_name: string;
  tagline: string;
  description: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  store_location?: string;
  status: VendorStoreStatus;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
};

export type VendorStoreDirectoryRow = VendorStoreRecord & {
  owner_username: string;
  owner_full_name: string;
  owner_lagos_life: string;
  active_listings_count: number;
  completed_sales_count: number;
};

export type OrderChatMessageRecord = {
  id: string;
  order_id: string;
  sender_id: string;
  buyer_id?: string | null;
  seller_id?: string | null;
  sender_role: 'buyer' | 'seller' | 'admin';
  body: string;
  created_at: string;
};

export type OrderChatMessageRow = OrderChatMessageRecord & {
  sender_username: string;
};

export type UserNotificationType =
  | 'chat_message'
  | 'order_placed'
  | 'order_status'
  | 'listing_moderated'
  | 'listing_comment'
  | 'money_pack'
  | 'system';

export type UserNotificationRow = {
  id: string;
  type: UserNotificationType;
  title: string;
  body: string;
  link_path: string;
  order_id: string | null;
  listing_id: string | null;
  read_at: string | null;
  created_at: string;
};

export type UnreadCountsSummary = {
  unread_notifications: number;
  unread_order_chats: number;
  unread_purchase_chats: number;
  unread_sales_chats: number;
};

export type OrderChatSummaryRow = {
  order_id: string;
  unread_count: number;
  total_messages: number;
  last_message_body: string | null;
  last_message_sender: string;
  last_message_at: string | null;
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRecord;
        Insert: {
          id: string;
          username: string;
          full_name: string;
          lagos_life_username: string;
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          username?: string;
          full_name?: string;
          lagos_life_username?: string;
          avatar_url?: string | null;
          bio?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      memberships: {
        Row: MembershipRecord;
        Insert: {
          id?: string;
          user_id: string;
          status?: MembershipStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          review_note?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: MembershipStatus;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          review_note?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: UserRoleRecord;
        Insert: {
          id?: string;
          user_id: string;
          role: AppRole;
          granted_by?: string | null;
          created_at?: string;
        };
        Update: {
          role?: AppRole;
          granted_by?: string | null;
        };
        Relationships: [];
      };
      audit_logs: {
        Row: AuditLogRecord;
        Insert: {
          id?: string;
          actor_id?: string | null;
          action: string;
          entity_type: string;
          entity_id?: string | null;
          target_user_id?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          action?: never;
        };
        Relationships: [];
      };
      competitions: {
        Row: CompetitionRecord;
        Insert: {
          id?: string;
          title: string;
          slug: string;
          description: string;
          competition_type?: string;
          banner_image_url?: string | null;
          registration_start?: string | null;
          registration_end?: string | null;
          competition_start?: string | null;
          competition_end?: string | null;
          participant_limit?: number | null;
          status?: CompetitionStatus;
          rules?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          slug?: string;
          description?: string;
          competition_type?: string;
          banner_image_url?: string | null;
          registration_start?: string | null;
          registration_end?: string | null;
          competition_start?: string | null;
          competition_end?: string | null;
          participant_limit?: number | null;
          status?: CompetitionStatus;
          rules?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      competition_registrations: {
        Row: CompetitionRegistrationRecord;
        Insert: {
          id?: string;
          competition_id: string;
          user_id: string;
          status?: CompetitionRegistrationStatus;
          status_reason?: string | null;
          reviewed_by?: string | null;
          registered_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: CompetitionRegistrationStatus;
          status_reason?: string | null;
          reviewed_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      competition_results: {
        Row: CompetitionResultRecord;
        Insert: {
          id?: string;
          competition_id: string;
          user_id: string;
          placement: number;
          points_awarded?: number;
          result_note?: string | null;
          is_published?: boolean;
          recorded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          placement?: number;
          points_awarded?: number;
          result_note?: string | null;
          is_published?: boolean;
          recorded_by?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      marketplace_listings: {
        Row: MarketplaceListingRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      marketplace_orders: {
        Row: MarketplaceOrderRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      marketplace_disputes: {
        Row: MarketplaceDisputeRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      marketplace_order_events: {
        Row: MarketplaceOrderEventRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      announcements: {
        Row: AnnouncementRecord;
        Insert: {
          id?: string;
          title: string;
          slug: string;
          content: string;
          category?: AnnouncementCategory;
          priority?: AnnouncementPriority;
          is_pinned?: boolean;
          status?: AnnouncementStatus;
          published_at?: string | null;
          author_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          slug?: string;
          content?: string;
          category?: AnnouncementCategory;
          priority?: AnnouncementPriority;
          is_pinned?: boolean;
          status?: AnnouncementStatus;
          published_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      announcement_reads: {
        Row: AnnouncementReadRecord;
        Insert: {
          id?: string;
          announcement_id: string;
          user_id: string;
          read_at?: string;
        };
        Update: never;
        Relationships: [];
      };
      money_pack_settings: {
        Row: MoneyPackSettingsRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      money_pack_orders: {
        Row: MoneyPackOrderRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      vip_memberships: {
        Row: VipMembershipRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      vip_upgrade_requests: {
        Row: VipUpgradeRequestRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      vendor_stores: {
        Row: VendorStoreRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      marketplace_order_messages: {
        Row: OrderChatMessageRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      site_review_settings: {
        Row: SiteReviewSettingsRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      currency_rate_history: {
        Row: CurrencyRateTickRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      trading_wallets: {
        Row: TradingWalletRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      trading_wallet_ledger: {
        Row: TradingWalletLedgerRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      trading_wallet_deposits: {
        Row: TradingWalletDepositRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      currency_sell_orders: {
        Row: CurrencySellOrderRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
      wallet_withdrawal_requests: {
        Row: WalletWithdrawalRequestRecord;
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      has_role: {
        Args: { p_user_id: string; p_requested_role: string };
        Returns: boolean;
      };
      is_admin: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      is_super_admin: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      is_approved_member: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      is_active_admin: {
        Args: { p_user_id: string };
        Returns: boolean;
      };
      review_membership: {
        Args: {
          p_target_user_id: string;
          p_new_status: MembershipStatus;
          p_review_note?: string | null;
          p_actor_id?: string | null;
        };
        Returns: MembershipRecord;
      };
      register_for_competition: {
        Args: { p_competition_id: string };
        Returns: CompetitionRegistrationRecord;
      };
      admin_manage_registration: {
        Args: {
          p_registration_id: string;
          p_new_status: CompetitionRegistrationStatus;
          p_reason?: string | null;
        };
        Returns: CompetitionRegistrationRecord;
      };
      admin_upsert_competition_result: {
        Args: {
          p_competition_id: string;
          p_user_id: string;
          p_placement: number;
          p_points_awarded: number;
          p_result_note?: string | null;
          p_is_published?: boolean;
        };
        Returns: CompetitionResultRecord;
      };
      admin_publish_competition_results: {
        Args: {
          p_competition_id: string;
          p_publish?: boolean;
        };
        Returns: number;
      };
      get_competition_participant_counts: {
        Args: Record<string, never>;
        Returns: CompetitionParticipantCountRow[];
      };
      get_competition_published_results: {
        Args: { p_competition_id: string };
        Returns: PublishedCompetitionResultRow[];
      };
      get_leaderboard: {
        Args: { p_competition_id?: string | null };
        Returns: LeaderboardRankRow[];
      };
      get_marketplace_listings: {
        Args: { p_category?: string | null };
        Returns: MarketplaceListingWithSellerRow[];
      };
      create_marketplace_listing: {
        Args: {
          p_category: MarketplaceCategoryCode;
          p_title: string;
          p_description: string;
          p_price_amount: number;
          p_price_currency?: string;
          p_game_currency_amount?: number | null;
          p_seller_contact_note?: string | null;
          p_location?: string;
          p_image_urls?: string[];
        };
        Returns: MarketplaceListingRecord;
      };
      update_own_marketplace_listing: {
        Args: {
          p_listing_id: string;
          p_title: string;
          p_description: string;
          p_price_amount: number;
          p_price_currency?: string;
          p_game_currency_amount?: number | null;
          p_seller_contact_note?: string | null;
          p_status?: MarketplaceListingStatus;
          p_location?: string;
          p_image_urls?: string[];
        };
        Returns: MarketplaceListingRecord;
      };
      toggle_marketplace_listing_like: {
        Args: { p_listing_id: string };
        Returns: { liked: boolean; likes_count: number };
      };
      toggle_marketplace_listing_favorite: {
        Args: { p_listing_id: string };
        Returns: { favorited: boolean };
      };
      get_marketplace_listing_comments: {
        Args: { p_listing_id: string };
        Returns: MarketplaceListingCommentRow[];
      };
      add_marketplace_listing_comment: {
        Args: { p_listing_id: string; p_body: string };
        Returns: MarketplaceListingCommentRecord;
      };
      delete_marketplace_listing_comment: {
        Args: { p_comment_id: string };
        Returns: boolean;
      };
      admin_moderate_listing: {
        Args: {
          p_listing_id: string;
          p_moderation_status: MarketplaceModerationStatus;
          p_moderation_note?: string | null;
        };
        Returns: MarketplaceListingRecord;
      };
      create_marketplace_order: {
        Args: {
          p_listing_id: string;
          p_requested_game_currency_amount?: number | null;
          p_recipient_lagos_life_username?: string | null;
          p_buyer_note?: string | null;
        };
        Returns: MarketplaceOrderRecord;
      };
      transition_marketplace_order: {
        Args: {
          p_order_id: string;
          p_next_status: MarketplaceOrderStatus;
          p_note?: string | null;
        };
        Returns: MarketplaceOrderRecord;
      };
      open_marketplace_dispute: {
        Args: {
          p_order_id: string;
          p_reason: MarketplaceDisputeReason;
          p_description: string;
        };
        Returns: MarketplaceDisputeRecord;
      };
      admin_resolve_dispute: {
        Args: {
          p_dispute_id: string;
          p_dispute_status: 'resolved' | 'dismissed';
          p_resolution_note: string;
          p_target_order_status: 'buyer_confirmed' | 'cancelled' | 'rejected' | 'in_progress';
        };
        Returns: MarketplaceDisputeRecord;
      };
      get_my_marketplace_orders: {
        Args: Record<string, never>;
        Returns: MyMarketplaceOrderRow[];
      };
      get_member_announcements: {
        Args: { p_category?: string | null };
        Returns: MemberAnnouncementRow[];
      };
      mark_announcement_read: {
        Args: { p_announcement_id: string };
        Returns: boolean;
      };
      get_unread_announcements_count: {
        Args: Record<string, never>;
        Returns: number;
      };
      create_money_pack_order: {
        Args: {
          p_pack_code: MoneyPackCode;
          p_quantity?: number;
          p_lagos_life_username?: string | null;
          p_buyer_note?: string | null;
        };
        Returns: MoneyPackOrderRecord;
      };
      mark_money_pack_payment_submitted: {
        Args: { p_order_id: string };
        Returns: MoneyPackOrderRecord;
      };
      cancel_money_pack_order: {
        Args: { p_order_id: string };
        Returns: MoneyPackOrderRecord;
      };
      admin_update_money_pack_order: {
        Args: {
          p_order_id: string;
          p_new_status: 'paid_queued' | 'sending' | 'completed' | 'rejected';
          p_admin_note?: string | null;
          p_delivered_amount?: number | null;
        };
        Returns: MoneyPackOrderRecord;
      };
      admin_update_money_pack_settings: {
        Args: {
          p_bank_name: string;
          p_account_number: string;
          p_account_name: string;
          p_whatsapp_number: string;
          p_telegram_url?: string;
          p_is_enabled?: boolean;
          p_rate_per_trillion_ngn?: number | null;
          p_half_trillion_rate_ngn?: number | null;
        };
        Returns: MoneyPackSettingsRecord;
      };
      get_public_money_pack_rates: {
        Args: Record<string, never>;
        Returns: {
          rate_per_trillion_ngn: number;
          half_trillion_rate_ngn: number;
          sell_rate_per_trillion_ngn?: number;
          is_enabled: boolean;
          sell_enabled?: boolean;
          daily_sell_limit_trillions?: number;
          remaining_sell_limit_trillions?: number;
          collector_lagos_life_username?: string;
          flutterwave_public_key?: string;
          flutterwave_enabled?: boolean;
          pass_gateway_fee?: boolean;
          auto_disburse_enabled?: boolean;
          open_24h?: number;
          high_24h?: number;
          low_24h?: number;
        };
      };
      admin_configure_flutterwave_vault: {
        Args: {
          p_public_key: string;
          p_secret_key?: string | null;
          p_encryption_key?: string | null;
          p_webhook_hash?: string | null;
          p_pass_gateway_fee?: boolean;
          p_flutterwave_enabled?: boolean;
        };
        Returns: { ok: boolean; has_secret_key: boolean };
      };
      admin_get_gateway_vault_status: {
        Args: Record<string, never>;
        Returns: {
          has_secret_key: boolean;
          secret_key_masked: string;
          has_webhook_hash: boolean;
        };
      };
      verify_flutterwave_payment: {
        Args: { p_tx_ref: string; p_transaction_id: string };
        Returns: Record<string, unknown>;
      };
      get_money_pack_queue_positions: {
        Args: Record<string, never>;
        Returns: { order_id: string; queue_position: number; status: string }[];
      };
      create_wallet_deposit_intent: {
        Args: { p_amount_ngn: number };
        Returns: TradingWalletDepositRecord;
      };
      buy_currency_with_wallet: {
        Args: { p_trillions: number; p_lagos_life_username: string };
        Returns: MoneyPackOrderRecord;
      };
      submit_currency_sell_order: {
        Args: {
          p_trillions: number;
          p_sender_lagos_life_username: string;
          p_transfer_job_id?: string | null;
          p_transfer_receipt_ref?: string | null;
          p_payout_destination?: 'wallet' | 'bank';
          p_bank_name?: string;
          p_account_number?: string;
          p_account_name?: string;
        };
        Returns: CurrencySellOrderRecord;
      };
      admin_process_currency_sell_order: {
        Args: {
          p_sell_order_id: string;
          p_decision: 'approve' | 'reject';
          p_admin_note?: string | null;
        };
        Returns: CurrencySellOrderRecord;
      };
      request_wallet_withdrawal: {
        Args: {
          p_amount_ngn: number;
          p_bank_name: string;
          p_account_number: string;
          p_account_name: string;
        };
        Returns: WalletWithdrawalRequestRecord;
      };
      admin_process_wallet_withdrawal: {
        Args: {
          p_withdrawal_id: string;
          p_decision: 'paid' | 'reject';
          p_admin_note?: string | null;
        };
        Returns: WalletWithdrawalRequestRecord;
      };
      admin_move_market_rates: {
        Args: {
          p_buy_rate_1t: number;
          p_buy_rate_500b?: number | null;
          p_sell_rate_1t?: number | null;
          p_sell_enabled?: boolean | null;
          p_daily_sell_limit_trillions?: number | null;
          p_collector_username?: string | null;
          p_auto_disburse_enabled?: boolean | null;
          p_note?: string;
          p_broadcast?: boolean;
        };
        Returns: MoneyPackSettingsRecord;
      };
      get_pending_money_pack_count: {
        Args: Record<string, never>;
        Returns: number;
      };
      create_trillion_quote_order: {
        Args: {
          p_trillions: number;
          p_lagos_life_username: string;
          p_buyer_note?: string | null;
        };
        Returns: MoneyPackOrderRecord;
      };
      request_vip_upgrade: {
        Args: { p_tier: VipTierCode };
        Returns: VipUpgradeRequestRecord;
      };
      mark_vip_payment_submitted: {
        Args: { p_request_id: string };
        Returns: VipUpgradeRequestRecord;
      };
      admin_review_vip_upgrade: {
        Args: {
          p_request_id: string;
          p_decision: 'approved' | 'rejected';
          p_admin_note?: string | null;
        };
        Returns: VipUpgradeRequestRecord;
      };
      get_public_reviews: {
        Args: { p_limit?: number };
        Returns: PublicReviewRow[];
      };
      submit_site_review: {
        Args: { p_rating: number; p_comment: string };
        Returns: SiteReviewRecord;
      };
      admin_get_all_reviews: {
        Args: Record<string, never>;
        Returns: AdminReviewRow[];
      };
      admin_moderate_review: {
        Args: {
          p_review_id: string;
          p_is_visible?: boolean | null;
          p_is_featured?: boolean | null;
        };
        Returns: SiteReviewRecord;
      };
      admin_delete_review: {
        Args: { p_review_id: string };
        Returns: boolean;
      };
      admin_update_review_settings: {
        Args: {
          p_display_mode: SiteReviewDisplayMode;
          p_max_display_count: number;
        };
        Returns: SiteReviewSettingsRecord;
      };
      log_treasury_activity: {
        Args: {
          p_mode: string;
          p_target: string;
          p_amount_label: string;
          p_detail?: string | null;
        };
        Returns: undefined;
      };
      upsert_my_vendor_store: {
        Args: {
          p_store_name: string;
          p_slug?: string | null;
          p_tagline?: string;
          p_description?: string;
          p_bank_name?: string;
          p_account_number?: string;
          p_account_name?: string;
          p_store_location?: string;
        };
        Returns: VendorStoreRecord;
      };
      get_vendor_stores: {
        Args: Record<string, never>;
        Returns: VendorStoreDirectoryRow[];
      };
      admin_moderate_vendor_store: {
        Args: {
          p_store_id: string;
          p_status: VendorStoreStatus;
          p_is_verified?: boolean | null;
        };
        Returns: VendorStoreRecord;
      };
      get_order_chat_messages: {
        Args: { p_order_id: string };
        Returns: OrderChatMessageRow[];
      };
      send_order_chat_message: {
        Args: { p_order_id: string; p_body: string };
        Returns: OrderChatMessageRecord;
      };
      get_my_notifications: {
        Args: { p_limit?: number };
        Returns: UserNotificationRow[];
      };
      get_my_unread_counts: {
        Args: Record<string, never>;
        Returns: UnreadCountsSummary;
      };
      get_my_order_chat_summaries: {
        Args: Record<string, never>;
        Returns: OrderChatSummaryRow[];
      };
      mark_notification_read: {
        Args: { p_notification_id?: string | null };
        Returns: boolean;
      };
      mark_order_chat_read: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
