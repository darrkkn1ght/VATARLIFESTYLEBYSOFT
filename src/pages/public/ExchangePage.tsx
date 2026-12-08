import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Landmark,
  LineChart,
  Loader2,
  ShieldCheck,
  Sliders,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { CurrencyPriceChart } from '@/features/exchange/components/CurrencyPriceChart';
import {
  adminMoveMarketRates,
  buyCurrencyWithWallet,
  createWalletDepositIntent,
  fetchLiveMarketOverview,
  fetchMySellOrdersAndWithdrawals,
  fetchMyTradingWallet,
  fetchRateHistory,
  requestWalletWithdrawal,
  submitCurrencySellOrder,
  subscribeToRateHistory,
  type LiveMarketOverview,
} from '@/features/exchange/services/exchangeService';
import {
  calculateTrillionQuoteNgn,
  createTrillionQuoteOrder,
  fetchMyVipMembership,
  formatTrillionLabel,
  MAX_ORDER_TRILLIONS,
  MIN_ORDER_TRILLIONS,
  normalizeTrillions,
  TRILLION_PRESETS,
} from '@/features/marketplace/services/moneyPackService';
import {
  calculateGatewayPayableNgn,
  openFlutterwaveInlineCheckout,
} from '@/features/payments/services/flutterwaveService';
import {
  fetchTreasuryStatus,
  formatJobReceiptReference,
  formatNaira,
  loginLagosLife,
  resendLagosLife2FA,
  sendSingleTransfer,
  TREASURY_TOKEN_STORAGE_KEY,
  verifyLagosLife2FA,
  type TreasuryAccount,
} from '@/features/treasury/services/treasuryService';
import type {
  CurrencyRateTickRecord,
  CurrencySellOrderRecord,
  TradingWalletLedgerRecord,
  VipMembershipRecord,
  WalletWithdrawalRequestRecord,
} from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';
import { ROUTES } from '@/routes/paths';

const DEPOSIT_PRESETS = [2000, 5000, 10000, 25000, 50000, 100000] as const;

export function ExchangePage() {
  const { user, profile, isAuthenticated, isApprovedMember, isAdmin } = useAuth();

  const [market, setMarket] = useState<LiveMarketOverview | null>(null);
  const [ticks, setTicks] = useState<CurrencyRateTickRecord[]>([]);
  const [vip, setVip] = useState<VipMembershipRecord | null>(null);
  const [walletBalance, setWalletBalance] = useState(0);
  const [ledger, setLedger] = useState<TradingWalletLedgerRecord[]>([]);
  const [sellOrders, setSellOrders] = useState<CurrencySellOrderRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WalletWithdrawalRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'buy' | 'sell' | 'wallet'>('buy');
  const tradePanelRef = useRef<HTMLDivElement | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Buy state
  const [buyTInput, setBuyTInput] = useState('1');
  const [buyRecipient, setBuyRecipient] = useState(profile?.lagos_life_username ?? '');

  // Sell state (uses connected LagosLife session to send directly to Collector)
  const [sellTInput, setSellTInput] = useState('1');
  const [payoutDest, setPayoutDest] = useState<'wallet' | 'bank'>('wallet');
  const [sellPin, setSellPin] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');

  // Connected LagosLife session for verified Sell transfer
  const [llToken, setLlToken] = useState<string | null>(() =>
    localStorage.getItem(TREASURY_TOKEN_STORAGE_KEY),
  );
  const [llAccount, setLlAccount] = useState<TreasuryAccount | null>(null);
  const [llUserInput, setLlUserInput] = useState('');
  const [llPassInput, setLlPassInput] = useState('');
  const [connectingLl, setConnectingLl] = useState(false);
  const [llTwoFactor, setLlTwoFactor] = useState<{
    challenge: string;
    method?: string;
    to?: string;
    hint?: string;
  } | null>(null);
  const [llTwoFactorCode, setLlTwoFactorCode] = useState('');

  // Wallet Top-Up & Withdrawal state
  const [depositAmount, setDepositAmount] = useState('5000');
  const [withdrawAmount, setWithdrawAmount] = useState('');

  // Admin Quick Market-Maker Bar
  const [adminBuy1T, setAdminBuy1T] = useState('1950');
  const [adminBuy500B, setAdminBuy500B] = useState('1000');
  const [adminSell1T, setAdminSell1T] = useState('1450');
  const [adminNote, setAdminNote] = useState('');
  const [adminBroadcast, setAdminBroadcast] = useState(true);

  useEffect(() => {
    if (profile?.lagos_life_username && !buyRecipient) {
      setBuyRecipient(profile.lagos_life_username);
    }
  }, [buyRecipient, profile?.lagos_life_username]);

  const loadExchangeData = useCallback(async () => {
    const [mRes, tRes] = await Promise.all([
      fetchLiveMarketOverview(),
      fetchRateHistory(120),
    ]);
    setMarket(mRes);
    setTicks(tRes);
    setAdminBuy1T(String(mRes.buyRate1T));
    setAdminBuy500B(String(mRes.buyRate500B));
    setAdminSell1T(String(mRes.sellRate1T));

    if (isAuthenticated) {
      const [wRes, vipRes, swRes] = await Promise.all([
        fetchMyTradingWallet(),
        fetchMyVipMembership(),
        fetchMySellOrdersAndWithdrawals(),
      ]);
      setWalletBalance(wRes.wallet.balance_ngn);
      setLedger(wRes.ledger);
      if (!vipRes.error) setVip(vipRes.vip);
      setSellOrders(swRes.sellOrders);
      setWithdrawals(swRes.withdrawals);
    }
    setLoading(false);
  }, [isAuthenticated]);

  useEffect(() => {
    void loadExchangeData();
    const unsub = subscribeToRateHistory(() => {
      void loadExchangeData();
    });
    // Fallback 15s live market sync so chart always moves automatically even if Realtime sleeps
    const poll = window.setInterval(() => {
      void Promise.all([fetchLiveMarketOverview(), fetchRateHistory(120)]).then(
        ([mRes, tRes]) => {
          setMarket(mRes);
          setTicks(tRes);
        },
      );
    }, 15_000);
    return () => {
      window.clearInterval(poll);
      unsub();
    };
  }, [loadExchangeData]);

  useEffect(() => {
    if (!llToken) {
      setLlAccount(null);
      return;
    }
    void fetchTreasuryStatus(llToken).then((res) => {
      if (res.ok && res.data.account) {
        setLlAccount(res.data.account);
      } else {
        setLlAccount(null);
      }
    });
  }, [llToken]);

  const buyRate1T = market?.buyRate1T ?? 1950;
  const buyRate500B = market?.buyRate500B ?? 1000;
  const sellRate1T = market?.sellRate1T ?? 1450;
  const passFee = market?.passGatewayFee ?? true;
  const parsedBuyT = normalizeTrillions(buyTInput);
  const parsedSellT = normalizeTrillions(sellTInput);

  const buyQuote = calculateTrillionQuoteNgn(parsedBuyT, vip?.discount_percent ?? 0, {
    perTrillionNgn: buyRate1T,
    halfTrillionNgn: buyRate500B,
  });
  const buyGateway = calculateGatewayPayableNgn(buyQuote.finalPrice, passFee);
  const sellPayoutNgn = Math.round(parsedSellT * sellRate1T);

  const canTrade = isApprovedMember || isAdmin;

  // Admin 1-Tap Market Move
  const handleAdminMoveMarket = async (
    nextBuy1T: number,
    nextSell1T: number,
    quickNote?: string,
  ) => {
    setError(null);
    setFeedback(null);
    if (nextSell1T >= nextBuy1T) {
      setError(
        `Sell-Back rate (₦${nextSell1T}) must stay below Buy rate (₦${nextBuy1T}) to protect your profit spread.`,
      );
      return;
    }
    setBusy(true);
    const next500B =
      nextBuy1T === Number(adminBuy1T)
        ? Number(adminBuy500B) || Math.round(nextBuy1T * 0.52)
        : Math.round(nextBuy1T * 0.52);

    const res = await adminMoveMarketRates({
      buyRate1T: nextBuy1T,
      buyRate500B: next500B,
      sellRate1T: nextSell1T,
      note: quickNote ?? adminNote,
      broadcast: adminBroadcast,
    });
    setBusy(false);

    if (res.error) {
      setError(res.error);
      return;
    }
    setAdminNote('');
    setFeedback(
      `Market updated live! Buy 1T = ₦${nextBuy1T.toLocaleString()} • Sell-Back 1T = ₦${nextSell1T.toLocaleString()} (Spread: ₦${(
        nextBuy1T - nextSell1T
      ).toLocaleString()}/T).`,
    );
    await loadExchangeData();
  };

  const handleBuyViaFlutterwave = async () => {
    const cleanHandle = buyRecipient.trim().replace(/^@/, '');
    if (cleanHandle.length < 2) {
      setError('Enter your LagosLife username to receive currency.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);

    const res = await createTrillionQuoteOrder({
      trillions: parsedBuyT,
      lagosLifeUsername: cleanHandle,
    });
    setBusy(false);

    if (res.error || !res.order) {
      setError(res.error || 'Could not create buy order.');
      return;
    }

    const txRef =
      res.order.gateway_tx_ref ||
      `MPK-${res.order.order_code}-${res.order.id.slice(0, 6).toUpperCase()}`;
    const charge = res.order.payable_total_ngn || buyGateway.payableNgn;

    await openFlutterwaveInlineCheckout({
      publicKey: market?.flutterwavePublicKey,
      txRef,
      amountNgn: charge,
      customerEmail: user?.email || 'trader@vatarlifestyle.com',
      customerName: profile?.full_name || profile?.username || 'VATAR Trader',
      title: 'VATAR Currency Exchange',
      description: `Buy ${formatTrillionLabel(parsedBuyT)} for @${cleanHandle}`,
      onVerified: ({ queuePosition }) => {
        setFeedback(
          `Bought ${formatTrillionLabel(parsedBuyT)}! Payment verified — Order ${
            res.order!.order_code
          } is in Auto-Queue${queuePosition ? ` (#${queuePosition})` : ''}.`,
        );
        void loadExchangeData();
      },
      onError: (msg) => setError(msg),
    });
  };

  const handleBuyViaWallet = async () => {
    const cleanHandle = buyRecipient.trim().replace(/^@/, '');
    if (cleanHandle.length < 2) {
      setError('Enter your LagosLife username to receive currency.');
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);

    const res = await buyCurrencyWithWallet({
      trillions: parsedBuyT,
      lagosLifeUsername: cleanHandle,
    });
    setBusy(false);

    if (res.error || !res.order) {
      setError(res.error || 'Wallet purchase failed.');
      return;
    }

    setFeedback(
      `Instant 0-Fee Fill! Bought ${res.order.pack_label} for ₦${res.order.total_price_ngn.toLocaleString()} from your Wallet (${res.order.order_code} queued for delivery).`,
    );
    await loadExchangeData();
  };

  const handleConnectLagosLife = async (e: FormEvent) => {
    e.preventDefault();
    setConnectingLl(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await loginLagosLife(llUserInput.trim().replace(/^@/, ''), llPassInput);
      if (res.data.twoFactorRequired && res.data.challenge) {
        setLlTwoFactor({
          challenge: res.data.challenge,
          method: res.data.method,
          to: res.data.to,
          hint: res.data.error,
        });
        setLlTwoFactorCode('');
      } else if (!res.ok || !res.data.token || !res.data.account) {
        setError(res.data.error || 'Could not connect LagosLife account.');
      } else {
        localStorage.setItem(TREASURY_TOKEN_STORAGE_KEY, res.data.token);
        setLlToken(res.data.token);
        setLlAccount(res.data.account);
        setLlPassInput('');
        setLlTwoFactor(null);
      }
    } catch {
      setError('Could not reach LagosLife transfer engine.');
    }
    setConnectingLl(false);
  };

  const handleVerifyLagosLife2FA = async (e: FormEvent) => {
    e.preventDefault();
    if (!llTwoFactor || !llTwoFactorCode.trim()) return;
    setConnectingLl(true);
    setError(null);
    try {
      const res = await verifyLagosLife2FA(llTwoFactor.challenge, llTwoFactorCode.trim());
      if (!res.ok || !res.data.token || !res.data.account) {
        setError(res.data.error || 'Invalid 2FA code. Please check and try again.');
      } else {
        localStorage.setItem(TREASURY_TOKEN_STORAGE_KEY, res.data.token);
        setLlToken(res.data.token);
        setLlAccount(res.data.account);
        setLlPassInput('');
        setLlTwoFactor(null);
        setLlTwoFactorCode('');
      }
    } catch {
      setError('Could not verify 2FA code. Please try again.');
    }
    setConnectingLl(false);
  };

  const handleExecuteSellOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!llToken || !llAccount) {
      setError('Connect your LagosLife account above first so the currency transfers directly.');
      return;
    }

    const inGameNeeded = Math.round(parsedSellT * 1_000_000_000_000);
    if (llAccount.money < inGameNeeded) {
      setError(
        `Your connected account @${llAccount.user} has ${formatNaira(
          llAccount.money,
        )}, which is less than ${formatTrillionLabel(parsedSellT)}.`,
      );
      return;
    }

    if (
      payoutDest === 'bank' &&
      (bankName.trim().length < 2 ||
        accountNumber.trim().length < 10 ||
        accountName.trim().length < 2)
    ) {
      setError('Enter your Bank Name, 10-digit Account Number, and Account Name.');
      return;
    }

    const collector = market?.collectorUsername || 'BigBroda_Soft';
    setBusy(true);
    setError(null);
    setFeedback(null);

    try {
      // 1. Dispatch in-game currency directly to Soft's Collector Account
      const sendRes = await sendSingleTransfer(llToken, {
        to: collector,
        amount: inGameNeeded,
        note: `VATAR Exchange Sell (${formatTrillionLabel(parsedSellT)})`,
        pin: sellPin.trim() || undefined,
      });

      if (!sendRes.ok || sendRes.data.success === false) {
        setBusy(false);
        setError(sendRes.data.error || 'Could not initiate LagosLife transfer to collector.');
        return;
      }

      const job = sendRes.data.job;
      const receiptRef = job ? formatJobReceiptReference(job) : null;

      // 2. Record Sell Order in Supabase for settlement into Wallet or Bank
      const orderRes = await submitCurrencySellOrder({
        trillions: parsedSellT,
        senderLagosLifeUsername: llAccount.user,
        transferJobId: job?.id ?? null,
        transferReceiptRef: receiptRef,
        payoutDestination: payoutDest,
        bankName,
        accountNumber,
        accountName,
      });

      setBusy(false);
      if (orderRes.error || !orderRes.sellOrder) {
        setError(orderRes.error || 'Transfer started, please contact support with receipt.');
        return;
      }

      setFeedback(
        `Sell Order ${orderRes.sellOrder.order_code} submitted! Sending ${formatTrillionLabel(
          parsedSellT,
        )} to @${collector} — ₦${sellPayoutNgn.toLocaleString()} will settle to your ${
          payoutDest === 'wallet' ? 'VATAR Trading Wallet' : 'Bank Account'
        } as soon as delivery completes.`,
      );
      await loadExchangeData();
    } catch {
      setBusy(false);
      setError('Network interrupted while submitting sell order.');
    }
  };

  const handleTopUpWallet = async () => {
    const amt = Math.round(Number(depositAmount) || 0);
    if (amt < 500) {
      setError('Minimum wallet top-up is ₦500.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await createWalletDepositIntent(amt);
    setBusy(false);

    if (res.error || !res.deposit) {
      setError(res.error || 'Could not start wallet top-up.');
      return;
    }

    await openFlutterwaveInlineCheckout({
      publicKey: market?.flutterwavePublicKey,
      txRef: res.deposit.tx_ref,
      amountNgn: res.deposit.payable_total_ngn,
      customerEmail: user?.email || 'trader@vatarlifestyle.com',
      customerName: profile?.full_name || profile?.username || 'VATAR Trader',
      title: 'VATAR Trading Wallet Top-Up',
      description: `Credit ₦${amt.toLocaleString()} into VATAR Trading Wallet`,
      onVerified: () => {
        setFeedback(`+₦${amt.toLocaleString()} credited to your VATAR Trading Wallet!`);
        void loadExchangeData();
      },
      onError: (msg) => setError(msg),
    });
  };

  const handleWithdrawWallet = async (e: FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(withdrawAmount) || 0);
    if (amt < 500 || amt > walletBalance) {
      setError('Enter a valid withdrawal amount (min ₦500, up to your wallet balance).');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await requestWalletWithdrawal({
      amountNgn: amt,
      bankName,
      accountNumber,
      accountName,
    });
    setBusy(false);

    if (res.error || !res.withdrawal) {
      setError(res.error || 'Could not request withdrawal.');
      return;
    }
    setWithdrawAmount('');
    setFeedback(
      `Withdrawal ${res.withdrawal.request_code} (₦${amt.toLocaleString()}) submitted to Payout Queue!`,
    );
    await loadExchangeData();
  };

  return (
    <div className="bg-brand-black">
      <section className="border-b hairline-border bg-brand-obsidian">
        <PageContainer className="py-6 sm:py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="heading-eyebrow flex items-center gap-1.5">
                <LineChart className="h-3.5 w-3.5 text-brand-gold" />
                Live LagosLife Currency Exchange
              </p>
              <h1 className="heading-display mt-1 text-2xl text-brand-white sm:text-4xl">
                LLN / NGN Trading Desk
              </h1>
            </div>

            {isAuthenticated && (
              <div className="flex items-center gap-3 border border-brand-gold/45 bg-brand-charcoal px-4 py-2.5">
                <Wallet className="h-4 w-4 text-brand-gold" />
                <div>
                  <span className="block text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                    Trading Wallet
                  </span>
                  <span className="font-heading text-base font-bold text-brand-white">
                    ₦{walletBalance.toLocaleString()}
                  </span>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setActiveTab('wallet');
                    window.setTimeout(() => {
                      tradePanelRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }, 50);
                  }}
                >
                  Top Up
                </Button>
              </div>
            )}
          </div>
        </PageContainer>
      </section>

      <PageContainer className="space-y-6 py-6 sm:py-8">
        {feedback && (
          <div className="flex items-center justify-between gap-3 border border-emerald-500/45 bg-emerald-950/35 px-4 py-3 text-xs text-emerald-200">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              {feedback}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="cursor-pointer text-brand-muted hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2.5 border border-rose-500/45 bg-rose-950/35 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* ADMIN 1-TAP MARKET MAKER CONTROLS (Visible only to Soft / Admins) */}
        {isAdmin && (
          <section className="space-y-4 border-2 border-brand-gold/70 bg-brand-charcoal/90 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 font-heading text-xs font-semibold tracking-[0.18em] text-brand-gold uppercase">
                  <Sliders className="h-3.5 w-3.5" />
                  Owner Live Market-Maker Desk (Move Price &amp; Chart Instantly)
                </p>
                <p className="mt-0.5 text-xs text-brand-muted">
                  Current Spread Profit:{' '}
                  <strong className="text-emerald-300">
                    +₦{(buyRate1T - sellRate1T).toLocaleString()} per 1T
                  </strong>{' '}
                  flipped between sellers and buyers.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleAdminMoveMarket(
                      buyRate1T + 100,
                      sellRate1T + 80,
                      'High Demand Rally (+₦100)',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 border border-emerald-500/60 bg-emerald-600 px-3 py-1.5 font-heading text-[11px] font-bold tracking-[0.12em] text-white uppercase hover:bg-emerald-500"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  Pump +₦100
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleAdminMoveMarket(
                      buyRate1T + 50,
                      sellRate1T + 40,
                      'Market Tick Up (+₦50)',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 border border-emerald-500/40 bg-emerald-950/60 px-3 py-1.5 font-heading text-[11px] font-semibold text-emerald-300 uppercase hover:border-emerald-400"
                >
                  +₦50
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleAdminMoveMarket(
                      Math.max(300, buyRate1T - 50),
                      Math.max(200, sellRate1T - 40),
                      'Pullback (-₦50)',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 border border-rose-500/40 bg-rose-950/60 px-3 py-1.5 font-heading text-[11px] font-semibold text-rose-300 uppercase hover:border-rose-400"
                >
                  -₦50
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void handleAdminMoveMarket(
                      Math.max(300, buyRate1T - 100),
                      Math.max(200, sellRate1T - 80),
                      'Flash Dip Sale (-₦100)',
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1 border border-amber-400/70 bg-amber-600 px-3 py-1.5 font-heading text-[11px] font-bold tracking-[0.12em] text-black uppercase hover:bg-amber-500"
                >
                  <Flame className="h-3.5 w-3.5" />
                  Flash Dip -₦100
                </button>
              </div>
            </div>

            <div className="grid gap-3 border-t hairline-border pt-4 sm:grid-cols-5">
              <div>
                <label className="block text-[10px] font-semibold text-brand-gold uppercase">
                  Buy 1T Price (₦)
                </label>
                <input
                  type="number"
                  value={adminBuy1T}
                  onChange={(e) => setAdminBuy1T(e.target.value)}
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-xs text-brand-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-brand-cream uppercase">
                  Buy 500B Price (₦)
                </label>
                <input
                  type="number"
                  value={adminBuy500B}
                  onChange={(e) => setAdminBuy500B(e.target.value)}
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-xs text-brand-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-emerald-300 uppercase">
                  Sell-Back 1T Price (₦)
                </label>
                <input
                  type="number"
                  value={adminSell1T}
                  onChange={(e) => setAdminSell1T(e.target.value)}
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-xs text-brand-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-brand-muted uppercase">
                  Chart Note (Optional)
                </label>
                <input
                  type="text"
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="e.g. Weekend Rush!"
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 text-xs text-brand-white"
                />
              </div>
              <div className="flex flex-col justify-end gap-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-brand-cream">
                  <input
                    type="checkbox"
                    checked={adminBroadcast}
                    onChange={(e) => setAdminBroadcast(e.target.checked)}
                    className="accent-brand-gold"
                  />
                  Alert all members
                </label>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void handleAdminMoveMarket(
                      Number(adminBuy1T) || buyRate1T,
                      Number(adminSell1T) || sellRate1T,
                    )
                  }
                >
                  Publish New Price
                </Button>
              </div>
            </div>
          </section>
        )}

        {/* MAIN GRID: LEFT = LIVE CHART | RIGHT = BUY / SELL / WALLET TERMINAL */}
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            {loading ? (
              <div className="flex h-72 items-center justify-center border hairline-border bg-brand-charcoal/50 text-xs text-brand-muted">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-brand-gold" />
                Loading live market chart...
              </div>
            ) : (
              <CurrencyPriceChart
                ticks={ticks}
                currentBuyRate={buyRate1T}
                currentSellRate={sellRate1T}
                open24h={market?.open24h ?? buyRate1T}
                high24h={market?.high24h ?? buyRate1T}
                low24h={market?.low24h ?? buyRate1T}
              />
            )}

            {/* Market Depth / Rules Strip */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="border hairline-border bg-brand-charcoal/60 p-4">
                <span className="text-[10px] tracking-[0.16em] text-brand-muted uppercase">
                  Buy 1T Rate
                </span>
                <p className="mt-1 font-heading text-xl font-bold text-emerald-300">
                  ₦{buyRate1T.toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-brand-muted">
                  500B Min = ₦{buyRate500B.toLocaleString()}
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/60 p-4">
                <span className="text-[10px] tracking-[0.16em] text-brand-muted uppercase">
                  Sell-Back 1T Rate
                </span>
                <p className="mt-1 font-heading text-xl font-bold text-brand-gold">
                  ₦{sellRate1T.toLocaleString()}
                </p>
                <p className="mt-0.5 text-[11px] text-brand-muted">
                  {market?.sellEnabled
                    ? `${market.remainingSellLimitT}T buyback cap left today`
                    : 'Buybacks paused'}
                </p>
              </div>
              <div className="border hairline-border bg-brand-charcoal/60 p-4">
                <span className="text-[10px] tracking-[0.16em] text-brand-muted uppercase">
                  Settlement Speed
                </span>
                <p className="mt-1 font-heading text-xl font-bold text-brand-white">
                  Instant Queue
                </p>
                <p className="mt-0.5 text-[11px] text-brand-muted">
                  Flutterwave &amp; 0-Fee Wallet
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT: TRADING TERMINAL */}
          <div
            ref={tradePanelRef}
            className="scroll-mt-24 border border-brand-gold/45 bg-brand-charcoal/85 p-5 sm:p-6 lg:col-span-5"
          >
            <div className="grid grid-cols-3 border hairline-border bg-brand-black p-1">
              <button
                type="button"
                onClick={() => setActiveTab('buy')}
                className={cn(
                  'cursor-pointer py-2 font-heading text-xs tracking-[0.14em] uppercase transition-colors',
                  activeTab === 'buy'
                    ? 'bg-emerald-500 font-bold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
              >
                Buy 1T
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('sell')}
                className={cn(
                  'cursor-pointer py-2 font-heading text-xs tracking-[0.14em] uppercase transition-colors',
                  activeTab === 'sell'
                    ? 'bg-brand-gold font-bold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
              >
                Sell 1T
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('wallet')}
                className={cn(
                  'cursor-pointer py-2 font-heading text-xs tracking-[0.14em] uppercase transition-colors',
                  activeTab === 'wallet'
                    ? 'bg-brand-white font-bold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
              >
                Wallet
              </button>
            </div>

            {!isAuthenticated ? (
              <div className="mt-6 space-y-4 py-6 text-center">
                <ShieldCheck className="mx-auto h-8 w-8 text-brand-gold" />
                <h3 className="font-heading text-lg text-brand-white">
                  Sign In to Trade Live Rates
                </h3>
                <p className="text-xs text-brand-muted">
                  Buy dips instantly with Flutterwave, hold Naira in your Trading Wallet, and
                  sell LagosLife trillions back when the market rallies.
                </p>
                <div className="flex justify-center gap-3">
                  <Button to={ROUTES.login} variant="primary" size="md">
                    Sign In
                  </Button>
                  <Button to={ROUTES.register} variant="secondary" size="md">
                    Create Account
                  </Button>
                </div>
              </div>
            ) : !canTrade ? (
              <div className="mt-6 py-6 text-center text-xs text-brand-muted">
                Approved membership is required to execute live trades.
              </div>
            ) : activeTab === 'buy' ? (
              /* TAB 1: BUY CURRENCY */
              <div className="mt-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-brand-cream">Amount to Buy (Trillions)</span>
                    <span className="font-mono text-emerald-300">
                      ₦{buyRate1T.toLocaleString()} / 1T
                    </span>
                  </div>
                  <input
                    type="number"
                    min={MIN_ORDER_TRILLIONS}
                    max={MAX_ORDER_TRILLIONS}
                    step={0.5}
                    value={buyTInput}
                    onChange={(e) => setBuyTInput(e.target.value)}
                    className="mt-1.5 w-full border hairline-border bg-brand-black px-3.5 py-2.5 font-heading text-xl font-bold text-brand-white focus:border-brand-gold focus:outline-none"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {TRILLION_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setBuyTInput(String(p))}
                        className={cn(
                          'cursor-pointer border px-2.5 py-1 font-mono text-[11px]',
                          parsedBuyT === p
                            ? 'border-emerald-400 bg-emerald-500 font-bold text-black'
                            : 'hairline-border bg-brand-black text-brand-cream',
                        )}
                      >
                        {p === 0.5 ? '500B' : `${p}T`}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-brand-cream">
                    Recipient LagosLife Username
                  </label>
                  <input
                    type="text"
                    value={buyRecipient}
                    onChange={(e) => setBuyRecipient(e.target.value)}
                    placeholder="@username"
                    className="mt-1.5 w-full border hairline-border bg-brand-black px-3.5 py-2.5 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
                  />
                </div>

                <div className="space-y-1 border hairline-border bg-brand-black p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-brand-muted">You Receive</span>
                    <strong className="font-mono text-emerald-300">
                      {formatTrillionLabel(parsedBuyT)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-brand-muted">Trade Value</span>
                    <strong className="font-mono text-brand-white">
                      ₦{buyQuote.finalPrice.toLocaleString()}
                    </strong>
                  </div>
                  {passFee && (
                    <div className="flex justify-between text-[11px] text-brand-muted">
                      <span>Card/Bank Gateway Fee (0% via Wallet)</span>
                      <span>+₦{buyGateway.feeNgn.toLocaleString()}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <Button
                    variant="primary"
                    size="md"
                    className="w-full"
                    disabled={busy}
                    onClick={() => void handleBuyViaWallet()}
                  >
                    <Wallet className="h-4 w-4" />
                    Buy Instantly with Wallet (₦{buyQuote.finalPrice.toLocaleString()} • 0 Fee)
                  </Button>

                  <Button
                    variant="secondary"
                    size="md"
                    className="w-full"
                    disabled={busy}
                    onClick={() => void handleBuyViaFlutterwave()}
                  >
                    <Zap className="h-4 w-4 text-brand-gold" />
                    Pay Direct via Flutterwave (₦{buyGateway.payableNgn.toLocaleString()})
                  </Button>
                </div>
              </div>
            ) : activeTab === 'sell' ? (
              /* TAB 2: SELL CURRENCY BACK FOR NAIRA */
              <div className="mt-5 space-y-4">
                {!market?.sellEnabled ? (
                  <div className="border hairline-border bg-brand-black p-4 text-xs text-brand-muted">
                    Sell-backs are temporarily paused by the market desk. Watch the chart for
                    the next buyback window!
                  </div>
                ) : !llAccount ? (
                  llTwoFactor ? (
                    <form
                      onSubmit={(e) => void handleVerifyLagosLife2FA(e)}
                      className="space-y-3 border border-brand-gold/50 bg-brand-black p-4"
                    >
                      <p className="font-heading text-xs font-semibold text-brand-gold uppercase">
                        Step 1B: Enter 6-Digit 2FA Code
                      </p>
                      <p className="text-[11px] text-brand-cream">
                        {llTwoFactor.hint ||
                          (llTwoFactor.method === 'email'
                            ? `Enter the 6-digit code sent to ${llTwoFactor.to || 'your email'}.`
                            : 'Type the 6-digit code from your authenticator app.')}
                      </p>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        required
                        maxLength={10}
                        value={llTwoFactorCode}
                        onChange={(e) => setLlTwoFactorCode(e.target.value)}
                        placeholder="Enter 6-digit 2FA code"
                        className="w-full border hairline-border bg-brand-charcoal px-3 py-2.5 text-center font-mono text-sm tracking-[0.25em] text-brand-white focus:border-brand-gold focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="submit"
                          variant="primary"
                          size="sm"
                          className="flex-1"
                          disabled={connectingLl}
                        >
                          {connectingLl ? 'Verifying...' : 'Verify & Connect'}
                        </Button>
                        {llTwoFactor.method === 'email' && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              void resendLagosLife2FA(llTwoFactor.challenge);
                              setFeedback('2FA code resent to your email.');
                            }}
                          >
                            Resend
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setLlTwoFactor(null);
                            setLlTwoFactorCode('');
                          }}
                        >
                          Back
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleConnectLagosLife(e)} className="space-y-3 border hairline-border bg-brand-black p-4">
                      <p className="font-heading text-xs font-semibold text-brand-gold uppercase">
                        Step 1: Connect Account to Send Currency
                      </p>
                      <p className="text-[11px] text-brand-muted">
                        Connect your LagosLife credentials so the site verifies your transfer to{' '}
                        <strong className="text-brand-cream">
                          @{market.collectorUsername}
                        </strong>{' '}
                        automatically.
                      </p>
                      <input
                        type="text"
                        required
                        value={llUserInput}
                        onChange={(e) => setLlUserInput(e.target.value)}
                        placeholder="LagosLife @username"
                        className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                      />
                      <input
                        type="password"
                        required
                        value={llPassInput}
                        onChange={(e) => setLlPassInput(e.target.value)}
                        placeholder="Password"
                        className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                      />
                      <Button type="submit" variant="primary" size="sm" className="w-full" disabled={connectingLl}>
                        {connectingLl ? 'Connecting...' : 'Connect & Authenticate'}
                      </Button>
                    </form>
                  )
                ) : (
                  <form onSubmit={(e) => void handleExecuteSellOrder(e)} className="space-y-3.5">
                    <div className="flex items-center justify-between border border-emerald-500/35 bg-brand-black px-3 py-2 text-xs">
                      <span className="text-brand-cream">
                        Sending from <strong>@{llAccount.user}</strong>
                      </span>
                      <span className="font-mono text-brand-gold">
                        {formatNaira(llAccount.money)}
                      </span>
                    </div>

                    <div>
                      <div className="flex justify-between text-xs">
                        <span className="text-brand-cream">Amount to Sell (Trillions)</span>
                        <span className="font-mono text-brand-gold">
                          ₦{sellRate1T.toLocaleString()} / 1T
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0.5}
                        max={market.remainingSellLimitT || 100}
                        step={0.5}
                        value={sellTInput}
                        onChange={(e) => setSellTInput(e.target.value)}
                        className="mt-1 w-full border hairline-border bg-brand-black px-3.5 py-2 font-heading text-xl font-bold text-brand-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-brand-cream">
                        4-Digit Transfer PIN (If enabled on @{llAccount.user})
                      </label>
                      <input
                        type="password"
                        maxLength={8}
                        value={sellPin}
                        onChange={(e) => setSellPin(e.target.value)}
                        placeholder="Optional PIN"
                        className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-xs text-brand-white"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPayoutDest('wallet')}
                        className={cn(
                          'cursor-pointer border p-2.5 text-left text-xs',
                          payoutDest === 'wallet'
                            ? 'border-brand-gold bg-brand-gold/15 text-brand-white'
                            : 'hairline-border bg-brand-black text-brand-muted',
                        )}
                      >
                        <strong className="block text-brand-gold">Credit VATAR Wallet</strong>
                        <span className="text-[10px]">Fastest — trade next dip at 0% fee</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayoutDest('bank')}
                        className={cn(
                          'cursor-pointer border p-2.5 text-left text-xs',
                          payoutDest === 'bank'
                            ? 'border-brand-gold bg-brand-gold/15 text-brand-white'
                            : 'hairline-border bg-brand-black text-brand-muted',
                        )}
                      >
                        <strong className="block text-brand-cream">Direct Bank Cashout</strong>
                        <span className="text-[10px]">Paid straight to your bank</span>
                      </button>
                    </div>

                    {payoutDest === 'bank' && (
                      <div className="space-y-2 border hairline-border bg-brand-black p-3">
                        <input
                          type="text"
                          required
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="Bank Name (e.g. OPay, Moniepoint, GTBank)"
                          className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                        />
                        <input
                          type="text"
                          required
                          maxLength={10}
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="10-Digit Account Number"
                          className="w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white"
                        />
                        <input
                          type="text"
                          required
                          value={accountName}
                          onChange={(e) => setAccountName(e.target.value)}
                          placeholder="Account Holder Name"
                          className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between border border-brand-gold/40 bg-brand-black p-3 text-xs">
                      <span className="text-brand-muted">You Receive</span>
                      <strong className="font-heading text-lg text-brand-gold">
                        ₦{sellPayoutNgn.toLocaleString()}
                      </strong>
                    </div>

                    <Button type="submit" variant="primary" size="md" className="w-full" disabled={busy}>
                      {busy
                        ? 'Transferring to Collector...'
                        : `Sell ${formatTrillionLabel(parsedSellT)} for ₦${sellPayoutNgn.toLocaleString()}`}
                    </Button>
                  </form>
                )}
              </div>
            ) : (
              /* TAB 3: NAIRA TRADING WALLET (TOP UP & BANK WITHDRAWAL) */
              <div className="mt-5 space-y-5">
                <div className="border border-brand-gold/40 bg-brand-black p-4">
                  <p className="text-[10px] tracking-[0.16em] text-brand-muted uppercase">
                    Available Trading Balance
                  </p>
                  <p className="mt-1 font-heading text-3xl font-bold text-brand-gold">
                    ₦{walletBalance.toLocaleString()}
                  </p>

                  <div className="mt-4 space-y-2.5 border-t hairline-border pt-3.5">
                    <label className="block text-xs text-brand-cream">
                      Instant Top-Up via Flutterwave (₦)
                    </label>
                    <input
                      type="number"
                      min={500}
                      value={depositAmount}
                      onChange={(e) => setDepositAmount(e.target.value)}
                      className="w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-sm text-brand-white"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {DEPOSIT_PRESETS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setDepositAmount(String(amt))}
                          className="cursor-pointer border hairline-border bg-brand-charcoal px-2 py-0.5 font-mono text-[11px] text-brand-cream hover:border-brand-gold"
                        >
                          ₦{(amt / 1000).toFixed(0)}k
                        </button>
                      ))}
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void handleTopUpWallet()}
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Fund Wallet Now
                    </Button>
                  </div>
                </div>

                {/* Withdraw to Bank */}
                <form
                  onSubmit={(e) => void handleWithdrawWallet(e)}
                  className="space-y-2.5 border hairline-border bg-brand-black p-4"
                >
                  <p className="flex items-center gap-1.5 font-heading text-xs font-semibold text-brand-cream uppercase">
                    <Landmark className="h-3.5 w-3.5 text-brand-gold" />
                    Withdraw Profits to Bank
                  </p>
                  <input
                    type="number"
                    min={500}
                    required
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder="Amount in Naira (min ₦500)"
                    className="w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white"
                  />
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="Bank Name (OPay, GTB, Access...)"
                    className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                  />
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="10-Digit Account Number"
                    className="w-full border hairline-border bg-brand-charcoal px-3 py-2 font-mono text-xs text-brand-white"
                  />
                  <input
                    type="text"
                    required
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Account Holder Name"
                    className="w-full border hairline-border bg-brand-charcoal px-3 py-2 text-xs text-brand-white"
                  />
                  <Button type="submit" variant="secondary" size="sm" className="w-full" disabled={busy}>
                    Request Bank Payout
                  </Button>
                </form>
              </div>
            )}
          </div>
        </div>

        {/* RECENT TRADES, SELLS & WALLET LEDGER */}
        {isAuthenticated && (ledger.length > 0 || sellOrders.length > 0 || withdrawals.length > 0) && (
          <section className="grid gap-6 lg:grid-cols-2">
            <div className="border hairline-border bg-brand-charcoal/55 p-5">
              <h3 className="font-heading text-xs font-semibold tracking-[0.18em] text-brand-gold uppercase">
                Wallet Activity
              </h3>
              {ledger.length === 0 ? (
                <p className="mt-3 text-xs text-brand-muted">No wallet transactions yet.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {ledger.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between border hairline-border bg-brand-black/65 px-3.5 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        {item.direction === 'credit' ? (
                          <ArrowDownRight className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5 text-rose-400" />
                        )}
                        <div>
                          <p className="text-brand-cream">{item.description || item.category}</p>
                          <p className="font-mono text-[10px] text-brand-muted">{item.reference}</p>
                        </div>
                      </div>
                      <span
                        className={cn(
                          'font-mono font-semibold',
                          item.direction === 'credit' ? 'text-emerald-300' : 'text-rose-300',
                        )}
                      >
                        {item.direction === 'credit' ? '+' : '-'}₦
                        {item.amount_ngn.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border hairline-border bg-brand-charcoal/55 p-5">
              <h3 className="font-heading text-xs font-semibold tracking-[0.18em] text-brand-gold uppercase">
                Your Sell Orders &amp; Bank Cashouts
              </h3>
              {sellOrders.length === 0 && withdrawals.length === 0 ? (
                <p className="mt-3 text-xs text-brand-muted">No sell-backs or cashouts yet.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {sellOrders.slice(0, 5).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between border hairline-border bg-brand-black/65 px-3.5 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono text-brand-gold">{s.order_code}</span>{' '}
                        <span className="text-brand-white">
                          Sold {s.trillions}T &rarr; ₦{s.payout_amount_ngn.toLocaleString()}
                        </span>
                      </div>
                      <span className="border hairline-border px-2 py-0.5 font-heading text-[10px] text-brand-cream uppercase">
                        {s.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  ))}
                  {withdrawals.slice(0, 5).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between border hairline-border bg-brand-black/65 px-3.5 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono text-brand-gold">{w.request_code}</span>{' '}
                        <span className="text-brand-white">
                          Withdraw ₦{w.amount_ngn.toLocaleString()} ({w.bank_name})
                        </span>
                      </div>
                      <span className="border hairline-border px-2 py-0.5 font-heading text-[10px] text-brand-cream uppercase">
                        {w.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </PageContainer>
    </div>
  );
}
