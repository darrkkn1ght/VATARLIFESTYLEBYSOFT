import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import {
  adminConfigureFlutterwaveVault,
  adminMoveMarketRates,
  adminProcessCurrencySellOrder,
  adminProcessWalletWithdrawal,
  fetchAdminExchangeQueues,
  fetchLiveMarketOverview,
  type AdminSellOrderView,
  type AdminWithdrawalView,
  type LiveMarketOverview,
} from '@/features/exchange/services/exchangeService';
import { DEFAULT_FLUTTERWAVE_PUBLIC_KEY } from '@/features/payments/services/flutterwaveService';
import { cn } from '@/lib/utilities/cn';
import { ROUTES } from '@/routes/paths';

interface AdminExchangeControlPanelProps {
  onRatesChanged?: () => void;
}

export function AdminExchangeControlPanel({
  onRatesChanged,
}: AdminExchangeControlPanelProps) {
  const [market, setMarket] = useState<LiveMarketOverview | null>(null);
  const [sellOrders, setSellOrders] = useState<AdminSellOrderView[]>([]);
  const [withdrawals, setWithdrawals] = useState<AdminWithdrawalView[]>([]);
  const [vaultStatus, setVaultStatus] = useState<{
    has_secret_key: boolean;
    secret_key_masked: string;
    has_webhook_hash: boolean;
  }>({
    has_secret_key: false,
    secret_key_masked: '',
    has_webhook_hash: false,
  });

  // Market-Maker form state
  const [buy1TInput, setBuy1TInput] = useState('1950');
  const [buy500BInput, setBuy500BInput] = useState('1000');
  const [sell1TInput, setSell1TInput] = useState('1450');
  const [collectorInput, setCollectorInput] = useState('BigBroda_Soft');
  const [dailyCapInput, setDailyCapInput] = useState('100');
  const [sellEnabled, setSellEnabled] = useState(true);
  const [marketNote, setMarketNote] = useState('');
  const [broadcastTick, setBroadcastTick] = useState(true);
  const [savingMarket, setSavingMarket] = useState(false);

  // Flutterwave Vault form state
  const [showVault, setShowVault] = useState(false);
  const [flwPublicKey, setFlwPublicKey] = useState(DEFAULT_FLUTTERWAVE_PUBLIC_KEY);
  const [flwSecretKey, setFlwSecretKey] = useState('');
  const [flwEncryptionKey, setFlwEncryptionKey] = useState('');
  const [flwWebhookHash, setFlwWebhookHash] = useState('');
  const [flwEnabled, setFlwEnabled] = useState(true);
  const [passFee, setPassFee] = useState(true);
  const [savingVault, setSavingVault] = useState(false);

  // Action states
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadExchangeData = useCallback(async (syncInputs = false) => {
    const [overview, queues] = await Promise.all([
      fetchLiveMarketOverview(),
      fetchAdminExchangeQueues(),
    ]);
    setMarket(overview);
    setSellOrders(queues.sellOrders);
    setWithdrawals(queues.withdrawals);
    setVaultStatus(queues.vaultStatus);

    if (syncInputs) {
      setBuy1TInput(String(overview.buyRate1T));
      setBuy500BInput(String(overview.buyRate500B));
      setSell1TInput(String(overview.sellRate1T));
      setCollectorInput(overview.collectorUsername);
      setDailyCapInput(String(overview.dailySellLimitT));
      setSellEnabled(overview.sellEnabled);
      setFlwPublicKey(overview.flutterwavePublicKey || DEFAULT_FLUTTERWAVE_PUBLIC_KEY);
      setFlwEnabled(overview.flutterwaveEnabled);
      setPassFee(overview.passGatewayFee);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadExchangeData(true);
  }, [loadExchangeData]);

  const handleQuickMove = async (deltaNgn: number, label: string) => {
    const currentBuy = Number(buy1TInput) || market?.buyRate1T || 1950;
    const currentSell = Number(sell1TInput) || market?.sellRate1T || 1450;
    const nextBuy = Math.max(500, currentBuy + deltaNgn);
    const nextSell = Math.max(300, Math.min(nextBuy - 100, currentSell + deltaNgn));
    const next500B = Math.max(300, Math.round((nextBuy / 2 + 25) / 50) * 50);

    setSavingMarket(true);
    setBanner(null);
    const res = await adminMoveMarketRates({
      buyRate1T: nextBuy,
      buyRate500B: next500B,
      sellRate1T: nextSell,
      sellEnabled,
      dailySellLimitTrillions: Number(dailyCapInput) || 100,
      collectorUsername: collectorInput.trim().replace(/^@/, ''),
      note: marketNote.trim() || label,
      broadcast: broadcastTick,
    });
    setSavingMarket(false);

    if (res.error) {
      setBanner({ type: 'error', text: res.error });
      return;
    }

    setBuy1TInput(String(nextBuy));
    setBuy500BInput(String(next500B));
    setSell1TInput(String(nextSell));
    setMarketNote('');
    setBanner({
      type: 'success',
      text: `Live chart moved! Buy 1T = ₦${nextBuy.toLocaleString()} • Sell-Back 1T = ₦${nextSell.toLocaleString()} (${broadcastTick ? 'Members alerted' : 'Silent tick'}).`,
    });
    await loadExchangeData(false);
    onRatesChanged?.();
  };

  const handleSaveMarketDesk = async (e: FormEvent) => {
    e.preventDefault();
    const parsedBuy = Math.max(200, Math.round(Number(buy1TInput) || 1950));
    const parsed500B = Math.max(100, Math.round(Number(buy500BInput) || 1000));
    const parsedSell = Math.max(100, Math.round(Number(sell1TInput) || 1450));

    setSavingMarket(true);
    setBanner(null);
    const res = await adminMoveMarketRates({
      buyRate1T: parsedBuy,
      buyRate500B: parsed500B,
      sellRate1T: parsedSell,
      sellEnabled,
      dailySellLimitTrillions: Math.max(0, Number(dailyCapInput) || 100),
      collectorUsername: collectorInput.trim().replace(/^@/, '') || 'BigBroda_Soft',
      note: marketNote.trim() || 'Official desk rate update',
      broadcast: broadcastTick,
    });
    setSavingMarket(false);

    if (res.error) {
      setBanner({ type: 'error', text: res.error });
      return;
    }

    setMarketNote('');
    setBanner({
      type: 'success',
      text: `Trading desk updated! Buy 1T = ₦${parsedBuy.toLocaleString()} • 500B = ₦${parsed500B.toLocaleString()} • Sell 1T = ₦${parsedSell.toLocaleString()}.`,
    });
    await loadExchangeData(false);
    onRatesChanged?.();
  };

  const handleSaveVault = async (e: FormEvent) => {
    e.preventDefault();
    setSavingVault(true);
    setBanner(null);
    const res = await adminConfigureFlutterwaveVault({
      publicKey: flwPublicKey,
      secretKey: flwSecretKey || undefined,
      encryptionKey: flwEncryptionKey || undefined,
      webhookHash: flwWebhookHash || undefined,
      passGatewayFee: passFee,
      flutterwaveEnabled: flwEnabled,
    });
    setSavingVault(false);

    if (!res.ok) {
      setBanner({ type: 'error', text: res.error || 'Could not update Flutterwave vault.' });
      return;
    }

    setFlwSecretKey('');
    setFlwEncryptionKey('');
    setFlwWebhookHash('');
    setBanner({
      type: 'success',
      text: 'Flutterwave Live Gateway settings saved securely to server vault.',
    });
    await loadExchangeData(false);
    onRatesChanged?.();
  };

  const handleSellDecision = async (
    order: AdminSellOrderView,
    decision: 'approve' | 'reject',
  ) => {
    setBusyId(order.id);
    setBanner(null);
    const res = await adminProcessCurrencySellOrder({
      sellOrderId: order.id,
      decision,
    });
    setBusyId(null);

    if (res.error) {
      setBanner({ type: 'error', text: res.error });
      return;
    }

    setBanner({
      type: 'success',
      text:
        decision === 'approve'
          ? order.payout_destination === 'wallet'
            ? `Credited ₦${order.payout_amount_ngn.toLocaleString()} to @${order.seller_username}'s VATAR Trading Wallet!`
            : `Marked ${order.order_code} (₦${order.payout_amount_ngn.toLocaleString()}) bank payout completed for @${order.seller_username}.`
          : `Rejected sell order ${order.order_code}.`,
    });
    await loadExchangeData(false);
  };

  const handleWithdrawalDecision = async (
    w: AdminWithdrawalView,
    decision: 'paid' | 'reject',
  ) => {
    setBusyId(w.id);
    setBanner(null);
    const res = await adminProcessWalletWithdrawal({
      withdrawalId: w.id,
      decision,
    });
    setBusyId(null);

    if (res.error) {
      setBanner({ type: 'error', text: res.error });
      return;
    }

    setBanner({
      type: 'success',
      text:
        decision === 'paid'
          ? `Confirmed ₦${w.amount_ngn.toLocaleString()} bank withdrawal paid to @${w.member_username}.`
          : `Rejected withdrawal ${w.request_code} and refunded ₦${w.amount_ngn.toLocaleString()} back to @${w.member_username}'s wallet.`,
    });
    await loadExchangeData(false);
  };

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const pendingSellOrders = sellOrders.filter((s) => s.status === 'pending_verification');
  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'pending');
  const spreadPerTrillion = Math.max(
    0,
    (Number(buy1TInput) || 1950) - (Number(sell1TInput) || 1450),
  );

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={cn(
            'border px-4 py-3 text-sm',
            banner.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/35 text-rose-200',
          )}
        >
          {banner.text}
        </div>
      )}

      {/* 1. LIVE 1T/NGN MARKET-MAKER DESK + FLUTTERWAVE GATEWAY VAULT */}
      <section className="border border-brand-gold/40 bg-brand-charcoal/65 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="heading-eyebrow flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-brand-gold" />
              Live 1T / NGN Market-Maker &amp; Flutterwave Gateway
            </p>
            <h3 className="heading-section mt-1 text-xl text-brand-white">
              Move Live Chart Price Anytime &bull; Spread Profit:{' '}
              <span className="text-emerald-300">
                +₦{spreadPerTrillion.toLocaleString()}/T
              </span>
            </h3>
            <p className="mt-1 font-body text-xs text-brand-muted">
              Every price change plots a real-time candle/tick on the public{' '}
              <Link
                to={ROUTES.exchange}
                className="text-brand-gold underline underline-offset-4 hover:text-brand-cream"
              >
                Live Trading Chart (/exchange)
              </Link>{' '}
              and optionally alerts active traders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowVault((v) => !v)}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 font-heading text-[0.65rem] tracking-[0.16em] uppercase transition-colors',
                vaultStatus.has_secret_key
                  ? 'border-emerald-500/45 bg-emerald-950/30 text-emerald-300'
                  : 'border-amber-500/55 bg-amber-950/35 text-amber-200',
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {vaultStatus.has_secret_key
                ? `Flutterwave Live (${vaultStatus.secret_key_masked || 'Vault Active'})`
                : 'Configure Flutterwave Secret Vault'}
            </button>
            <Button
              variant="ghost"
              size="sm"
              disabled={loading}
              onClick={() => void loadExchangeData(true)}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Sync Desk
            </Button>
          </div>
        </div>

        {/* Collapsible Server-Only Flutterwave Key Vault */}
        {showVault && (
          <form
            onSubmit={handleSaveVault}
            className="mt-5 space-y-4 border border-brand-gold/45 bg-brand-black/90 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-heading text-xs tracking-[0.16em] text-brand-gold uppercase">
                <KeyRound className="mr-1.5 inline h-3.5 w-3.5" />
                Flutterwave Server-Only Key Vault (Never Exposed to Browser or Git)
              </p>
              {vaultStatus.has_secret_key && (
                <span className="border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[0.68rem] text-emerald-300">
                  Stored: {vaultStatus.secret_key_masked}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
                  Live Public Key (FLWPUBK-...)
                </label>
                <input
                  type="text"
                  required
                  value={flwPublicKey}
                  onChange={(e) => setFlwPublicKey(e.target.value)}
                  placeholder="FLWPUBK-..."
                  className="mt-1 w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
                  Live Secret Key (FLWSECK-... • Write-Only)
                </label>
                <input
                  type="password"
                  value={flwSecretKey}
                  onChange={(e) => setFlwSecretKey(e.target.value)}
                  placeholder={
                    vaultStatus.has_secret_key
                      ? 'Leave blank to keep existing live secret key'
                      : 'Paste FLWSECK-... live secret key'
                  }
                  className="mt-1 w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
                  Encryption Key (Optional • Write-Only)
                </label>
                <input
                  type="password"
                  value={flwEncryptionKey}
                  onChange={(e) => setFlwEncryptionKey(e.target.value)}
                  placeholder="Leave blank if unchanged"
                  className="mt-1 w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
                  Webhook Secret Hash (Optional)
                </label>
                <input
                  type="password"
                  value={flwWebhookHash}
                  onChange={(e) => setFlwWebhookHash(e.target.value)}
                  placeholder="Matches Flutterwave Dashboard Webhook Secret Hash"
                  className="mt-1 w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex cursor-pointer items-center gap-2 font-body text-xs text-brand-cream">
                  <input
                    type="checkbox"
                    checked={flwEnabled}
                    onChange={(e) => setFlwEnabled(e.target.checked)}
                    className="h-4 w-4 accent-brand-gold"
                  />
                  Enable Instant Flutterwave Checkout
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 font-body text-xs text-brand-cream">
                  <input
                    type="checkbox"
                    checked={passFee}
                    onChange={(e) => setPassFee(e.target.checked)}
                    className="h-4 w-4 accent-brand-gold"
                  />
                  Pass 1.4% Gateway Fee to Buyer (Soft receives 100%)
                </label>
              </div>

              <Button type="submit" variant="primary" size="sm" disabled={savingVault}>
                {savingVault ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                Save Vault Keys
              </Button>
            </div>
          </form>
        )}

        {/* 1-Tap Quick Market-Maker Buttons */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-y hairline-border py-3.5">
          <span className="mr-1 font-heading text-[0.64rem] tracking-[0.18em] text-brand-muted uppercase">
            1-Tap Chart Move:
          </span>
          <button
            type="button"
            disabled={savingMarket}
            onClick={() => void handleQuickMove(-100, 'Flash Dip (-₦100)')}
            className="inline-flex cursor-pointer items-center gap-1 border border-rose-500/45 bg-rose-950/30 px-3 py-1.5 font-mono text-xs text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
          >
            <ArrowDownRight className="h-3.5 w-3.5" />
            Flash Dip -₦100
          </button>
          <button
            type="button"
            disabled={savingMarket}
            onClick={() => void handleQuickMove(-50, 'Pullback (-₦50)')}
            className="inline-flex cursor-pointer items-center gap-1 border border-rose-500/35 bg-brand-black px-3 py-1.5 font-mono text-xs text-rose-200 transition-colors hover:border-rose-400 disabled:opacity-50"
          >
            -₦50
          </button>
          <button
            type="button"
            disabled={savingMarket}
            onClick={() => void handleQuickMove(50, 'Demand Push (+₦50)')}
            className="inline-flex cursor-pointer items-center gap-1 border border-emerald-500/35 bg-brand-black px-3 py-1.5 font-mono text-xs text-emerald-200 transition-colors hover:border-emerald-400 disabled:opacity-50"
          >
            +₦50
          </button>
          <button
            type="button"
            disabled={savingMarket}
            onClick={() => void handleQuickMove(100, 'Market Pump (+₦100)')}
            className="inline-flex cursor-pointer items-center gap-1 border border-emerald-500/50 bg-emerald-950/35 px-3 py-1.5 font-mono text-xs text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            Pump +₦100
          </button>

          <label className="ml-auto inline-flex cursor-pointer items-center gap-2 font-body text-xs text-brand-cream">
            <input
              type="checkbox"
              checked={broadcastTick}
              onChange={(e) => setBroadcastTick(e.target.checked)}
              className="h-3.5 w-3.5 accent-brand-gold"
            />
            <Megaphone className="h-3.5 w-3.5 text-brand-gold" />
            Notify Members on Bell
          </label>
        </div>

        {/* Custom Buy / Sell Spread & Buyback Controls */}
        <form
          onSubmit={handleSaveMarketDesk}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
        >
          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-gold uppercase">
              Buy 1T Price (₦)
            </label>
            <input
              type="number"
              min={200}
              step={10}
              required
              value={buy1TInput}
              onChange={(e) => setBuy1TInput(e.target.value)}
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
              500B Min Pack (₦)
            </label>
            <input
              type="number"
              min={100}
              step={10}
              required
              value={buy500BInput}
              onChange={(e) => setBuy500BInput(e.target.value)}
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-emerald-300 uppercase">
              We Buy Back 1T At (₦)
            </label>
            <input
              type="number"
              min={100}
              step={10}
              required
              value={sell1TInput}
              onChange={(e) => setSell1TInput(e.target.value)}
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
              Collector @Username
            </label>
            <input
              type="text"
              required
              value={collectorInput}
              onChange={(e) => setCollectorInput(e.target.value)}
              placeholder="BigBroda_Soft"
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
              Daily Buyback Cap (T)
            </label>
            <input
              type="number"
              min={0}
              step={5}
              required
              value={dailyCapInput}
              onChange={(e) => setDailyCapInput(e.target.value)}
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-heading text-[0.62rem] tracking-[0.16em] text-brand-cream uppercase">
              Chart Note (Optional)
            </label>
            <input
              type="text"
              maxLength={80}
              value={marketNote}
              onChange={(e) => setMarketNote(e.target.value)}
              placeholder="e.g. Weekend dip live!"
              className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 sm:col-span-2 lg:col-span-6">
            <label className="inline-flex cursor-pointer items-center gap-2 font-body text-xs text-brand-cream">
              <input
                type="checkbox"
                checked={sellEnabled}
                onChange={(e) => setSellEnabled(e.target.checked)}
                className="h-4 w-4 accent-brand-gold"
              />
              Accept Player Currency Sell-Backs (Remaining Today:{' '}
              <strong className="text-brand-gold">
                {market?.remainingSellLimitT ?? 100}T
              </strong>{' '}
              of {market?.dailySellLimitT ?? 100}T)
            </label>

            <Button type="submit" variant="primary" size="sm" disabled={savingMarket}>
              {savingMarket ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Activity className="h-3.5 w-3.5" />
              )}
              Publish Live Chart Price
            </Button>
          </div>
        </form>
      </section>

      {/* 2. INCOMING CURRENCY SELL-BACK ORDERS & WALLET BANK WITHDRAWALS */}
      {(pendingSellOrders.length > 0 || pendingWithdrawals.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Sell-Back Verification Queue */}
          <section className="border border-emerald-500/35 bg-brand-charcoal/55 p-5">
            <p className="heading-eyebrow flex items-center gap-1.5 text-emerald-300">
              <Wallet className="h-3.5 w-3.5" />
              Incoming Currency Sell-Backs ({pendingSellOrders.length})
            </p>
            <h4 className="heading-section mt-1 text-lg text-brand-white">
              Verify In-Game Receipt &amp; Credit Seller
            </h4>

            {pendingSellOrders.length === 0 ? (
              <p className="mt-3 font-body text-xs text-brand-muted">
                No pending sell-back orders right now.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {pendingSellOrders.map((s) => (
                  <article
                    key={s.id}
                    className="border hairline-border bg-brand-black/80 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs text-brand-gold">
                        {s.order_code}
                      </span>
                      <span className="border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 font-heading text-[0.6rem] tracking-[0.14em] text-brand-gold uppercase">
                        {s.payout_destination === 'wallet'
                          ? 'Credit VATAR Wallet'
                          : 'Direct Bank Payout'}
                      </span>
                    </div>

                    <p className="mt-1.5 font-heading text-base font-semibold text-brand-white">
                      {s.trillions}T &rarr; Pay ₦{s.payout_amount_ngn.toLocaleString()}
                    </p>
                    <p className="mt-0.5 font-body text-xs text-brand-cream">
                      Seller: <strong>@{s.seller_username}</strong> &bull; Sent from
                      LagosLife:{' '}
                      <strong className="text-brand-gold">
                        @{s.sender_lagos_life_username}
                      </strong>
                    </p>
                    {s.transfer_receipt_ref && (
                      <p className="mt-1 font-mono text-[0.7rem] text-emerald-300">
                        Transfer Ref: {s.transfer_receipt_ref}
                      </p>
                    )}

                    {s.payout_destination === 'bank' && (
                      <div className="mt-2 flex items-center justify-between gap-2 border hairline-border bg-brand-charcoal/70 px-2.5 py-1.5 text-xs text-brand-cream">
                        <span>
                          {s.bank_name} &bull; <strong>{s.account_number}</strong> ({s.account_name})
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyText(s.id, s.account_number)}
                          className="cursor-pointer text-brand-gold hover:text-brand-white"
                        >
                          {copiedId === s.id ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === s.id}
                        onClick={() => void handleSellDecision(s, 'approve')}
                      >
                        {busyId === s.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {s.payout_destination === 'wallet'
                          ? `Credit ₦${s.payout_amount_ngn.toLocaleString()} Wallet`
                          : 'Confirm Bank Paid'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === s.id}
                        onClick={() => void handleSellDecision(s, 'reject')}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Wallet Bank Withdrawal Queue */}
          <section className="border border-brand-gold/40 bg-brand-charcoal/55 p-5">
            <p className="heading-eyebrow flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-brand-gold" />
              Wallet Bank Withdrawals ({pendingWithdrawals.length})
            </p>
            <h4 className="heading-section mt-1 text-lg text-brand-white">
              Payout Trader Wallet Cashouts
            </h4>

            {pendingWithdrawals.length === 0 ? (
              <p className="mt-3 font-body text-xs text-brand-muted">
                No pending wallet withdrawals right now.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {pendingWithdrawals.map((w) => (
                  <article
                    key={w.id}
                    className="border hairline-border bg-brand-black/80 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-brand-gold">
                        {w.request_code}
                      </span>
                      <span className="font-body text-xs text-brand-muted">
                        @{w.member_username}
                      </span>
                    </div>

                    <p className="mt-1 font-heading text-lg font-semibold text-brand-white">
                      ₦{w.amount_ngn.toLocaleString()}
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2 border hairline-border bg-brand-charcoal/70 px-2.5 py-1.5 text-xs text-brand-cream">
                      <span>
                        {w.bank_name} &bull; <strong>{w.account_number}</strong> ({w.account_name})
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyText(w.id, w.account_number)}
                        className="cursor-pointer text-brand-gold hover:text-brand-white"
                      >
                        {copiedId === w.id ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === w.id}
                        onClick={() => void handleWithdrawalDecision(w, 'paid')}
                      >
                        {busyId === w.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Mark Bank Transfer Sent
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === w.id}
                        onClick={() => void handleWithdrawalDecision(w, 'reject')}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject &amp; Refund Wallet
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
