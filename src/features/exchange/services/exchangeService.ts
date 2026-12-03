import { supabase } from '@/lib/supabase/client';
import type {
  CurrencyRateTickRecord,
  CurrencySellOrderRecord,
  MoneyPackOrderRecord,
  MoneyPackSettingsRecord,
  TradingWalletDepositRecord,
  TradingWalletLedgerRecord,
  TradingWalletRecord,
  WalletWithdrawalRequestRecord,
} from '@/lib/supabase/database.types';
import { DEFAULT_FLUTTERWAVE_PUBLIC_KEY } from '@/features/payments/services/flutterwaveService';

export interface LiveMarketOverview {
  buyRate1T: number;
  buyRate500B: number;
  sellRate1T: number;
  isEnabled: boolean;
  sellEnabled: boolean;
  dailySellLimitT: number;
  remainingSellLimitT: number;
  collectorUsername: string;
  flutterwavePublicKey: string;
  flutterwaveEnabled: boolean;
  passGatewayFee: boolean;
  autoDisburseEnabled: boolean;
  open24h: number;
  high24h: number;
  low24h: number;
}

export async function fetchLiveMarketOverview(): Promise<LiveMarketOverview> {
  const fallback: LiveMarketOverview = {
    buyRate1T: 1950,
    buyRate500B: 1000,
    sellRate1T: 1450,
    isEnabled: true,
    sellEnabled: true,
    dailySellLimitT: 100,
    remainingSellLimitT: 100,
    collectorUsername: 'BigBroda_Soft',
    flutterwavePublicKey: DEFAULT_FLUTTERWAVE_PUBLIC_KEY,
    flutterwaveEnabled: true,
    passGatewayFee: true,
    autoDisburseEnabled: true,
    open24h: 1950,
    high24h: 1950,
    low24h: 1950,
  };

  if (!supabase) return fallback;
  const { data, error } = await supabase.rpc('get_public_money_pack_rates');
  if (error || !data) return fallback;

  return {
    buyRate1T: Number(data.rate_per_trillion_ngn ?? 1950),
    buyRate500B: Number(data.half_trillion_rate_ngn ?? 1000),
    sellRate1T: Number(data.sell_rate_per_trillion_ngn ?? 1450),
    isEnabled: Boolean(data.is_enabled ?? true),
    sellEnabled: Boolean(data.sell_enabled ?? true),
    dailySellLimitT: Number(data.daily_sell_limit_trillions ?? 100),
    remainingSellLimitT: Number(data.remaining_sell_limit_trillions ?? 100),
    collectorUsername: String(data.collector_lagos_life_username || 'BigBroda_Soft'),
    flutterwavePublicKey:
      String(data.flutterwave_public_key || '').trim() || DEFAULT_FLUTTERWAVE_PUBLIC_KEY,
    flutterwaveEnabled: Boolean(data.flutterwave_enabled ?? true),
    passGatewayFee: Boolean(data.pass_gateway_fee ?? true),
    autoDisburseEnabled: Boolean(data.auto_disburse_enabled ?? true),
    open24h: Number(data.open_24h ?? data.rate_per_trillion_ngn ?? 1950),
    high24h: Number(data.high_24h ?? data.rate_per_trillion_ngn ?? 1950),
    low24h: Number(data.low_24h ?? data.rate_per_trillion_ngn ?? 1950),
  };
}

export async function fetchRateHistory(limit = 120): Promise<CurrencyRateTickRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('currency_rate_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return [...data].reverse();
}

export function subscribeToRateHistory(onNewTick: () => void): () => void {
  const client = supabase;
  if (!client) return () => {};
  const channel = client
    .channel(`vatar:rate-history:${Math.random().toString(36).slice(2, 7)}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'currency_rate_history' },
      () => onNewTick(),
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

export async function fetchMyTradingWallet(): Promise<{
  wallet: TradingWalletRecord;
  ledger: TradingWalletLedgerRecord[];
}> {
  const emptyWallet: TradingWalletRecord = {
    user_id: '',
    balance_ngn: 0,
    total_bought_trillions: 0,
    total_sold_trillions: 0,
    updated_at: new Date().toISOString(),
  };
  if (!supabase) return { wallet: emptyWallet, ledger: [] };

  const [wRes, lRes] = await Promise.all([
    supabase.from('trading_wallets').select('*').maybeSingle(),
    supabase
      .from('trading_wallet_ledger')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  return {
    wallet: wRes.data
      ? {
          ...wRes.data,
          balance_ngn: Number(wRes.data.balance_ngn ?? 0),
          total_bought_trillions: Number(wRes.data.total_bought_trillions ?? 0),
          total_sold_trillions: Number(wRes.data.total_sold_trillions ?? 0),
        }
      : emptyWallet,
    ledger: (lRes.data ?? []).map((row) => ({
      ...row,
      amount_ngn: Number(row.amount_ngn),
    })),
  };
}

export async function createWalletDepositIntent(
  amountNgn: number,
): Promise<{ deposit: TradingWalletDepositRecord | null; error: string | null }> {
  if (!supabase) return { deposit: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('create_wallet_deposit_intent', {
    p_amount_ngn: Math.round(amountNgn),
  });
  if (error) return { deposit: null, error: error.message };
  return { deposit: data, error: null };
}

export async function buyCurrencyWithWallet(params: {
  trillions: number;
  lagosLifeUsername: string;
}): Promise<{ order: MoneyPackOrderRecord | null; error: string | null }> {
  if (!supabase) return { order: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('buy_currency_with_wallet', {
    p_trillions: params.trillions,
    p_lagos_life_username: params.lagosLifeUsername.trim().replace(/^@/, ''),
  });
  if (error) return { order: null, error: error.message };
  return { order: data, error: null };
}

export async function submitCurrencySellOrder(params: {
  trillions: number;
  senderLagosLifeUsername: string;
  transferJobId?: string | null;
  transferReceiptRef?: string | null;
  payoutDestination: 'wallet' | 'bank';
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
}): Promise<{ sellOrder: CurrencySellOrderRecord | null; error: string | null }> {
  if (!supabase) return { sellOrder: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('submit_currency_sell_order', {
    p_trillions: params.trillions,
    p_sender_lagos_life_username: params.senderLagosLifeUsername.trim().replace(/^@/, ''),
    p_transfer_job_id: params.transferJobId ?? null,
    p_transfer_receipt_ref: params.transferReceiptRef ?? null,
    p_payout_destination: params.payoutDestination,
    p_bank_name: params.bankName?.trim() || '',
    p_account_number: params.accountNumber?.trim() || '',
    p_account_name: params.accountName?.trim() || '',
  });
  if (error) return { sellOrder: null, error: error.message };
  return { sellOrder: data, error: null };
}

export async function fetchMySellOrdersAndWithdrawals(): Promise<{
  sellOrders: CurrencySellOrderRecord[];
  withdrawals: WalletWithdrawalRequestRecord[];
}> {
  if (!supabase) return { sellOrders: [], withdrawals: [] };
  const [sRes, wRes] = await Promise.all([
    supabase
      .from('currency_sell_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(25),
    supabase
      .from('wallet_withdrawal_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  return {
    sellOrders: (sRes.data ?? []).map((r) => ({ ...r, trillions: Number(r.trillions) })),
    withdrawals: wRes.data ?? [],
  };
}

export async function requestWalletWithdrawal(params: {
  amountNgn: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
}): Promise<{ withdrawal: WalletWithdrawalRequestRecord | null; error: string | null }> {
  if (!supabase) return { withdrawal: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('request_wallet_withdrawal', {
    p_amount_ngn: Math.round(params.amountNgn),
    p_bank_name: params.bankName.trim(),
    p_account_number: params.accountNumber.trim(),
    p_account_name: params.accountName.trim(),
  });
  if (error) return { withdrawal: null, error: error.message };
  return { withdrawal: data, error: null };
}

export interface AdminSellOrderView extends CurrencySellOrderRecord {
  seller_username: string;
  seller_full_name: string;
}

export interface AdminWithdrawalView extends WalletWithdrawalRequestRecord {
  member_username: string;
  member_full_name: string;
}

export async function fetchAdminExchangeQueues(): Promise<{
  sellOrders: AdminSellOrderView[];
  withdrawals: AdminWithdrawalView[];
  vaultStatus: {
    has_secret_key: boolean;
    secret_key_masked: string;
    has_webhook_hash: boolean;
  };
}> {
  const emptyVault = {
    has_secret_key: false,
    secret_key_masked: '',
    has_webhook_hash: false,
  };
  if (!supabase) return { sellOrders: [], withdrawals: [], vaultStatus: emptyVault };

  const [sRes, wRes, vRes] = await Promise.all([
    supabase
      .from('currency_sell_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(60),
    supabase
      .from('wallet_withdrawal_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(60),
    supabase.rpc('admin_get_gateway_vault_status'),
  ]);

  const rawSells = sRes.data ?? [];
  const rawWithdrawals = wRes.data ?? [];
  const userIds = Array.from(
    new Set([
      ...rawSells.map((s) => s.seller_id),
      ...rawWithdrawals.map((w) => w.user_id),
    ]),
  );

  const profileMap = new Map<string, { username: string; full_name: string }>();
  if (userIds.length > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, username, full_name')
      .in('id', userIds);
    for (const p of profs ?? []) {
      profileMap.set(p.id, { username: p.username, full_name: p.full_name });
    }
  }

  return {
    sellOrders: rawSells.map((s) => ({
      ...s,
      trillions: Number(s.trillions),
      seller_username: profileMap.get(s.seller_id)?.username ?? 'member',
      seller_full_name: profileMap.get(s.seller_id)?.full_name ?? 'VATAR Member',
    })),
    withdrawals: rawWithdrawals.map((w) => ({
      ...w,
      member_username: profileMap.get(w.user_id)?.username ?? 'member',
      member_full_name: profileMap.get(w.user_id)?.full_name ?? 'VATAR Member',
    })),
    vaultStatus: vRes.data ?? emptyVault,
  };
}

export async function adminConfigureFlutterwaveVault(params: {
  publicKey: string;
  secretKey?: string;
  encryptionKey?: string;
  webhookHash?: string;
  passGatewayFee: boolean;
  flutterwaveEnabled: boolean;
}): Promise<{ ok: boolean; hasSecretKey: boolean; error: string | null }> {
  if (!supabase) return { ok: false, hasSecretKey: false, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_configure_flutterwave_vault', {
    p_public_key: params.publicKey.trim(),
    p_secret_key: params.secretKey?.trim() || null,
    p_encryption_key: params.encryptionKey?.trim() || null,
    p_webhook_hash: params.webhookHash?.trim() || null,
    p_pass_gateway_fee: params.passGatewayFee,
    p_flutterwave_enabled: params.flutterwaveEnabled,
  });
  if (error) return { ok: false, hasSecretKey: false, error: error.message };
  return { ok: true, hasSecretKey: Boolean(data?.has_secret_key), error: null };
}

export async function adminMoveMarketRates(params: {
  buyRate1T: number;
  buyRate500B?: number;
  sellRate1T: number;
  sellEnabled?: boolean;
  dailySellLimitTrillions?: number;
  collectorUsername?: string;
  autoDisburseEnabled?: boolean;
  note?: string;
  broadcast?: boolean;
}): Promise<{ settings: MoneyPackSettingsRecord | null; error: string | null }> {
  if (!supabase) return { settings: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_move_market_rates', {
    p_buy_rate_1t: Math.round(params.buyRate1T),
    p_buy_rate_500b:
      typeof params.buyRate500B === 'number' ? Math.round(params.buyRate500B) : null,
    p_sell_rate_1t: Math.round(params.sellRate1T),
    p_sell_enabled: params.sellEnabled ?? null,
    p_daily_sell_limit_trillions: params.dailySellLimitTrillions ?? null,
    p_collector_username: params.collectorUsername ?? null,
    p_auto_disburse_enabled: params.autoDisburseEnabled ?? null,
    p_note: params.note?.trim() || '',
    p_broadcast: Boolean(params.broadcast),
  });
  if (error) return { settings: null, error: error.message };
  return { settings: data, error: null };
}

export async function adminProcessCurrencySellOrder(params: {
  sellOrderId: string;
  decision: 'approve' | 'reject';
  adminNote?: string;
}): Promise<{ order: CurrencySellOrderRecord | null; error: string | null }> {
  if (!supabase) return { order: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_process_currency_sell_order', {
    p_sell_order_id: params.sellOrderId,
    p_decision: params.decision,
    p_admin_note: params.adminNote?.trim() || null,
  });
  if (error) return { order: null, error: error.message };
  return { order: data, error: null };
}

export async function adminProcessWalletWithdrawal(params: {
  withdrawalId: string;
  decision: 'paid' | 'reject';
  adminNote?: string;
}): Promise<{ withdrawal: WalletWithdrawalRequestRecord | null; error: string | null }> {
  if (!supabase) return { withdrawal: null, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('admin_process_wallet_withdrawal', {
    p_withdrawal_id: params.withdrawalId,
    p_decision: params.decision,
    p_admin_note: params.adminNote?.trim() || null,
  });
  if (error) return { withdrawal: null, error: error.message };
  return { withdrawal: data, error: null };
}
