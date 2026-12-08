import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Crown,
  KeyRound,
  Loader2,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Settings,
  Square,
  Trash2,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  TransferReceiptModal,
  type TransferReceiptData,
} from '@/components/shared/TransferReceiptModal';
import { Button } from '@/components/ui/Button';
import {
  adminReviewVipUpgrade,
  adminUpdateMoneyPackOrder,
  adminUpdateMoneyPackSettings,
  fetchAdminMoneyPackOrders,
  fetchAdminVipRequests,
  fetchMoneyPackSettings,
  HALF_TRILLION_RATE_NGN,
  LIVE_RATE_NGN_PER_TRILLION,
  MONEY_PACK_STATUS_LABELS,
  type AdminMoneyPackOrderView,
  type AdminVipRequestView,
} from '@/features/marketplace/services/moneyPackService';
import {
  dispatchOrderAcrossSenders,
  loadDispatchMode,
  loadStoredSenders,
  planPipelineSplit,
  refreshAllLiveSenders,
  removeStoredSender,
  saveDispatchMode,
  saveStoredSenders,
  updateStoredSenderPin,
  upsertStoredSender,
  type LiveSenderAccount,
  type PipelineDispatchItem,
  type SenderDispatchMode,
} from '@/features/marketplace/services/multiSenderService';
import {
  dismissTreasuryJobIds,
  formatJobReceiptReference,
  formatJobRecipient,
  formatNaira,
  getJobDescription,
  importLagosLifeCookie,
  loadDismissedJobIds,
  loginLagosLife,
  parseNairaAmount,
  resendLagosLife2FA,
  stopTransferJob,
  submitTransferTwoStep,
  verifyLagosLife2FA,
  type TreasuryJob,
} from '@/features/treasury/services/treasuryService';

const ADMIN_DESC_PRESETS = [
  'Official Currency Order',
  'Competition Winner Prize',
  'VIP Monthly Bonus',
  'Giveaway',
  'Refund',
] as const;

const ADMIN_AMOUNT_CHIPS = ['50B', '100B', '500B', '1T', '5T', '10T'] as const;
import { AdminExchangeControlPanel } from '@/features/exchange/components/AdminExchangeControlPanel';
import { supabase } from '@/lib/supabase/client';
import type {
  MoneyPackOrderStatus,
  MoneyPackSettingsRecord,
} from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';

function statusBadgeClass(status: MoneyPackOrderStatus): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'paid_queued':
      return 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200';
    case 'sending':
    case 'payment_submitted':
      return 'border-brand-gold/50 bg-brand-gold/15 text-brand-gold';
    case 'rejected':
    case 'cancelled':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    default:
      return 'border-brand-cream/25 bg-brand-black text-brand-cream';
  }
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminMoneyPacksPanel() {
  const [orders, setOrders] = useState<AdminMoneyPackOrderView[]>([]);
  const [vipRequests, setVipRequests] = useState<AdminVipRequestView[]>([]);
  const [busyVipId, setBusyVipId] = useState<string | null>(null);
  const [settings, setSettings] = useState<MoneyPackSettingsRecord | null>(null);
  const [senders, setSenders] = useState<LiveSenderAccount[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Add Sender modal/drawer state
  const [showAddSender, setShowAddSender] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'cookie'>('login');
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [cookieInput, setCookieInput] = useState('');
  const [defaultPin, setDefaultPin] = useState('');
  const [addingSender, setAddingSender] = useState(false);
  const [twoFactor, setTwoFactor] = useState<{
    challenge: string;
    method?: string;
    to?: string;
    hint?: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  // Order dispatch tracking + FIFO Auto-Disbursement
  const [dispatchMode, setDispatchMode] = useState<SenderDispatchMode>(() =>
    loadDispatchMode(),
  );
  const [autoDisburse, setAutoDisburse] = useState<boolean>(
    () => localStorage.getItem('vatar:auto-disburse') !== 'false',
  );
  const autoDispatchLockRef = useRef(false);
  const dispatchedOrderIdsRef = useRef<Set<string>>(new Set());
  const completingOrderIdsRef = useRef<Set<string>>(new Set());
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [confirmOrder, setConfirmOrder] = useState<AdminMoneyPackOrderView | null>(null);
  const [orderDescription, setOrderDescription] = useState('');
  const [stoppingJobId, setStoppingJobId] = useState<string | null>(null);
  const [reroutingJobId, setReroutingJobId] = useState<string | null>(null);
  const [showPipelineJobs, setShowPipelineJobs] = useState(false);

  // Per-sender saved PIN inline editor
  const [editingPinUser, setEditingPinUser] = useState<string | null>(null);
  const [editingPinValue, setEditingPinValue] = useState('');

  // Direct Admin Money Sender (with Description + Sender Choice)
  const [directTarget, setDirectTarget] = useState('');
  const [directAmount, setDirectAmount] = useState('');
  const [directDescription, setDirectDescription] = useState('');
  const [directSenderChoice, setDirectSenderChoice] = useState<string>('auto_single');
  const [sendingDirect, setSendingDirect] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<TransferReceiptData | null>(null);
  const [dispatchesByOrder, setDispatchesByOrder] = useState<
    Record<string, PipelineDispatchItem[]>
  >({});
  const [twoStepCodes, setTwoStepCodes] = useState<Record<string, string>>({});
  const [submittingCodeKey, setSubmittingCodeKey] = useState<string | null>(null);

  // Filter: active auto-queue vs unpaid checkouts vs all history
  const [filterMode, setFilterMode] = useState<'pending' | 'unpaid' | 'all'>('pending');

  // Collapsible Payout Settings
  const [showSettings, setShowSettings] = useState(false);
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [telegramUrl, setTelegramUrl] = useState('https://t.me/VatarLifeStyleBySoft');
  const [ratePerTrillion, setRatePerTrillion] = useState(
    String(LIVE_RATE_NGN_PER_TRILLION),
  );
  const [halfTrillionRate, setHalfTrillionRate] = useState(
    String(HALF_TRILLION_RATE_NGN),
  );
  const [isEnabled, setIsEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = useCallback(async (fullLoad: boolean) => {
    if (fullLoad) setLoading(true);
    else setRefreshing(true);

    const [ordersRes, settingsRes, liveSenders, vipRes] = await Promise.all([
      fetchAdminMoneyPackOrders(),
      fetchMoneyPackSettings(),
      refreshAllLiveSenders(),
      fetchAdminVipRequests(),
    ]);

    if (ordersRes.error) {
      setBanner({ type: 'error', text: ordersRes.error });
    } else {
      setOrders(ordersRes.orders);
    }

    if (!vipRes.error) {
      setVipRequests(vipRes.requests);
    }

    if (settingsRes.settings) {
      const s = settingsRes.settings;
      setSettings(s);
      setBankName(s.bank_name);
      setAccountNumber(s.account_number);
      setAccountName(s.account_name);
      setWhatsappNumber(s.whatsapp_number);
      setTelegramUrl(s.telegram_url || 'https://t.me/VatarLifeStyleBySoft');
      setRatePerTrillion(
        String(s.rate_per_trillion_ngn ?? LIVE_RATE_NGN_PER_TRILLION),
      );
      setHalfTrillionRate(
        String(s.half_trillion_rate_ngn ?? HALF_TRILLION_RATE_NGN),
      );
      setIsEnabled(s.is_enabled);
      if (typeof s.auto_disburse_enabled === 'boolean' && localStorage.getItem('vatar:auto-disburse') === null) {
        setAutoDisburse(s.auto_disburse_enabled);
      }
      // Auto-open settings once if bank details haven't been configured yet
      if (!s.account_number) {
        setShowSettings(true);
      }
    }

    setSenders(liveSenders);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadAll(true);
  }, [loadAll]);

  // Realtime listener + lightweight poll so verified Flutterwave / Wallet orders enter FIFO queue immediately
  useEffect(() => {
    const client = supabase;
    if (!client) return;

    const refreshOrdersQuietly = () => {
      void fetchAdminMoneyPackOrders().then((res) => {
        if (!res.error) setOrders(res.orders);
      });
    };

    const channel = client
      .channel('vatar:admin-money-pack-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'money_pack_orders' },
        () => refreshOrdersQuietly(),
      )
      .subscribe();

    const pollTimer = window.setInterval(refreshOrdersQuietly, 12_000);

    return () => {
      window.clearInterval(pollTimer);
      void client.removeChannel(channel);
    };
  }, []);

  const activeSenders = useMemo(
    () => senders.filter((s) => s.enabled && s.online),
    [senders],
  );
  const totalAvailableBalance = useMemo(
    () => activeSenders.reduce((sum, s) => sum + s.money, 0),
    [activeSenders],
  );

  const [dismissedJobIds, setDismissedJobIds] = useState<Set<string>>(() =>
    loadDismissedJobIds(),
  );
  const [clearingAllPaused, setClearingAllPaused] = useState(false);

  const orderUsernameByCode = useMemo(() => {
    const map: Record<string, string> = {};
    for (const o of orders) {
      if (o.order_code && o.lagos_life_username) {
        map[o.order_code.toUpperCase()] = o.lagos_life_username;
      }
    }
    return map;
  }, [orders]);

  // Flatten live pipeline jobs across all connected sender accounts (excluding cleared/dismissed)
  const allPipelineJobs = useMemo(
    () =>
      senders.flatMap((sender) =>
        (sender.jobs || [])
          .filter((job) => !dismissedJobIds.has(job.id))
          .map((job) => ({
            sender,
            job,
          })),
      ),
    [dismissedJobIds, senders],
  );

  const hasRunningPipelineJob = useMemo(
    () =>
      allPipelineJobs.some(({ job }) =>
        ['RUNNING', 'SCHEDULED'].includes(String(job.status || '').toUpperCase()),
      ),
    [allPipelineJobs],
  );

  const pausedIncompleteJobs = useMemo(
    () =>
      allPipelineJobs.filter(({ job }) => {
        const st = String(job.status || '').toUpperCase();
        return (
          ['PAUSED', 'WAITING_2FA', 'WAITING_PIN'].includes(st) &&
          Number(job.remaining || 0) > 0
        );
      }),
    [allPipelineJobs],
  );

  const hasActivePipelineJob = hasRunningPipelineJob || pausedIncompleteJobs.length > 0;

  // Auto-expand Live Pipeline Monitor whenever a transfer starts running
  useEffect(() => {
    if (hasRunningPipelineJob) {
      setShowPipelineJobs(true);
    }
  }, [hasRunningPipelineJob]);

  const sendersRef = useRef<LiveSenderAccount[]>(senders);
  useEffect(() => {
    sendersRef.current = senders;
  }, [senders]);

  // Silently poll sender jobs every 3s while running or paused
  useEffect(() => {
    if (!hasActivePipelineJob) return;
    let active = true;
    const timer = window.setInterval(() => {
      void refreshAllLiveSenders(sendersRef.current).then((live) => {
        if (active) setSenders(live);
      });
    }, 3_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasActivePipelineJob]);

  // 4-minute keep-alive ping while Admin tab is open so transfer engine stays warm
  useEffect(() => {
    if (senders.length === 0) return;
    let active = true;
    const timer = window.setInterval(() => {
      void refreshAllLiveSenders(sendersRef.current).then((live) => {
        if (active) setSenders(live);
      });
    }, 240_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [senders.length]);

  const handleChangeDispatchMode = (nextMode: SenderDispatchMode) => {
    saveDispatchMode(nextMode);
    setDispatchMode(nextMode);
  };

  const handleSaveSenderPin = (senderUser: string) => {
    updateStoredSenderPin(senderUser, editingPinValue);
    setSenders((prev) =>
      prev.map((s) =>
        s.user.toLowerCase() === senderUser.toLowerCase()
          ? { ...s, defaultPin: editingPinValue.trim() || undefined }
          : s,
      ),
    );
    setEditingPinUser(null);
    setEditingPinValue('');
    setBanner({
      type: 'success',
      text: editingPinValue.trim()
        ? `Saved default Transaction PIN for @${senderUser}.`
        : `Cleared saved PIN for @${senderUser}.`,
    });
  };

  const handleStopJob = async (sender: LiveSenderAccount, job: TreasuryJob) => {
    setStoppingJobId(job.id);
    const res = await stopTransferJob(sender.token, job.id);
    setStoppingJobId(null);
    if (res.ok) {
      setBanner({
        type: 'success',
        text: `Stopped transfer on @${sender.user} to ${formatJobRecipient(job, orderUsernameByCode)}.`,
      });
      const refreshed = await refreshAllLiveSenders();
      setSenders(refreshed);
    } else {
      setBanner({
        type: 'error',
        text: res.data.error || 'Could not stop transfer job.',
      });
    }
  };

  const handleClearSingleJob = async (sender: LiveSenderAccount, job: TreasuryJob) => {
    setStoppingJobId(job.id);
    const statusUpper = String(job.status || '').toUpperCase();
    if (['RUNNING', 'SCHEDULED', 'PAUSED', 'WAITING_2FA', 'WAITING_PIN'].includes(statusUpper)) {
      await stopTransferJob(sender.token, job.id).catch(() => {});
    }
    const updated = dismissTreasuryJobIds([job.id]);
    setDismissedJobIds(updated);
    setStoppingJobId(null);
    setBanner({
      type: 'success',
      text: `Cleared transfer leg (@${sender.user} → ${formatJobRecipient(job, orderUsernameByCode)}).`,
    });
  };

  const handleClearAllPausedJobs = async () => {
    if (pausedIncompleteJobs.length === 0) return;
    setClearingAllPaused(true);
    await Promise.allSettled(
      pausedIncompleteJobs.map(({ sender, job }) =>
        stopTransferJob(sender.token, job.id),
      ),
    );
    const ids = pausedIncompleteJobs.map(({ job }) => job.id);
    const updated = dismissTreasuryJobIds(ids);
    setDismissedJobIds(updated);
    setClearingAllPaused(false);
    setBanner({
      type: 'success',
      text: `Cleared all ${ids.length} paused transfer leg(s).`,
    });
  };

  const handleClearPipelineHistory = async (includeActive: boolean) => {
    const targets = includeActive
      ? allPipelineJobs
      : allPipelineJobs.filter(
          ({ job }) =>
            !['RUNNING', 'SCHEDULED'].includes(String(job.status || '').toUpperCase()),
        );
    if (targets.length === 0) return;
    await Promise.allSettled(
      targets
        .filter(({ job }) =>
          ['RUNNING', 'SCHEDULED', 'PAUSED', 'WAITING_2FA', 'WAITING_PIN'].includes(
            String(job.status || '').toUpperCase(),
          ),
        )
        .map(({ sender, job }) => stopTransferJob(sender.token, job.id)),
    );
    const updated = dismissTreasuryJobIds(targets.map(({ job }) => job.id));
    setDismissedJobIds(updated);
    setBanner({
      type: 'success',
      text: `Cleared ${targets.length} item(s) from the transfer list.`,
    });
  };

  const handleReroutePausedJob = async (
    pausedSender: LiveSenderAccount,
    job: TreasuryJob,
  ) => {
    const remainingAmt = Math.max(0, Number(job.remaining || 0));
    if (remainingAmt <= 0) return;

    const otherSenders = senders.filter(
      (s) =>
        s.enabled &&
        s.online &&
        s.money > 0 &&
        s.user.toLowerCase() !== pausedSender.user.toLowerCase(),
    );
    if (otherSenders.length === 0) {
      setBanner({
        type: 'error',
        text: `No other active sender account is online with balance to cover the remaining ${formatNaira(remainingAmt)}. Enter PIN/2FA for @${pausedSender.user} or connect another sender.`,
      });
      return;
    }

    const handleMatch = /@([A-Za-z0-9_.-]+)/.exec(job.targetLabel || '');
    const targetRecipient = handleMatch ? handleMatch[1] : job.target || '';
    if (!targetRecipient) {
      setBanner({ type: 'error', text: 'Could not determine recipient for re-route.' });
      return;
    }

    setReroutingJobId(job.id);
    await stopTransferJob(pausedSender.token, job.id).catch(() => {});

    const desc = getJobDescription(job) || 'Remaining balance delivery';
    const { results, shortfall } = await dispatchOrderAcrossSenders(
      otherSenders,
      targetRecipient,
      remainingAmt,
      undefined,
      desc,
      { mode: 'sequential' },
    );
    setReroutingJobId(null);

    if (shortfall > 0 || results.length === 0) {
      setBanner({
        type: 'error',
        text: `Other connected sender(s) need ${formatNaira(shortfall)} more to cover ${formatNaira(remainingAmt)}.`,
      });
    } else if (results.every((r) => r.ok)) {
      const viaLabel = results.map((r) => `@${r.senderUser}`).join(' + ');
      setShowPipelineJobs(true);
      setBanner({
        type: 'success',
        text: `Stopped paused leg on @${pausedSender.user} and re-routed remaining ${formatNaira(remainingAmt)} via ${viaLabel}!`,
      });
    } else {
      setBanner({
        type: 'error',
        text: results.map((r) => r.error).filter(Boolean).join('; '),
      });
    }

    const refreshed = await refreshAllLiveSenders();
    setSenders(refreshed);
  };

  const handleResumeLiveJobCode = async (sender: LiveSenderAccount, job: TreasuryJob) => {
    const key = `live:${sender.user}:${job.id}`;
    const code = (twoStepCodes[key] || '').trim();
    if (!code || submittingCodeKey === key) return;

    const statusUpper = String(job.status || '').toUpperCase();
    const effectiveType: 'pin' | '2fa' =
      job.twoStepType === 'pin' || statusUpper === 'WAITING_PIN' ? 'pin' : '2fa';

    setSubmittingCodeKey(key);
    const res = await submitTransferTwoStep(sender.token, job.id, code, effectiveType);
    setSubmittingCodeKey(null);

    if (res.ok) {
      if (effectiveType === 'pin') {
        updateStoredSenderPin(sender.user, code);
      }
      setTwoStepCodes((prev) => ({ ...prev, [key]: '' }));
      setBanner({
        type: 'success',
        text:
          effectiveType === 'pin'
            ? `PIN verified and saved for @${sender.user} — resuming remaining ${formatNaira(job.remaining)}!`
            : `2FA code verified for @${sender.user} — resuming remaining ${formatNaira(job.remaining)}!`,
      });
      const refreshed = await refreshAllLiveSenders(senders);
      setSenders(refreshed);
    } else {
      setBanner({ type: 'error', text: res.data.error || 'Invalid PIN/2FA code.' });
    }
  };

  const paidQueuedOrders = useMemo(
    () =>
      [...orders]
        .filter((o) => o.status === 'paid_queued')
        .sort(
          (a, b) =>
            new Date(a.paid_at || a.created_at).getTime() -
            new Date(b.paid_at || b.created_at).getTime(),
        ),
    [orders],
  );

  const queuePositionByOrderId = useMemo(() => {
    const map: Record<string, number> = {};
    paidQueuedOrders.forEach((o, idx) => {
      map[o.id] = idx + 1;
    });
    return map;
  }, [paidQueuedOrders]);

  const pendingOrders = useMemo(() => {
    const sendingList = orders.filter((o) => o.status === 'sending');
    const manualList = orders.filter((o) => o.status === 'payment_submitted');
    return [...sendingList, ...paidQueuedOrders, ...manualList];
  }, [orders, paidQueuedOrders]);

  const unpaidOrders = useMemo(
    () => orders.filter((o) => o.status === 'awaiting_payment'),
    [orders],
  );

  const nextQueuedOrder = paidQueuedOrders[0] ?? null;
  const waitingForInventory =
    Boolean(nextQueuedOrder) &&
    totalAvailableBalance < (nextQueuedOrder?.in_game_amount ?? 0);

  // Auto-poll sender balances every 10s when paid orders are waiting for inventory so
  // Auto-Disburse resumes automatically the moment Soft tops up his LagosLife account!
  useEffect(() => {
    if (!autoDisburse || paidQueuedOrders.length === 0 || hasActivePipelineJob) return;
    let active = true;
    const timer = window.setInterval(() => {
      void refreshAllLiveSenders().then((live) => {
        if (active) setSenders(live);
      });
    }, 10_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [autoDisburse, hasActivePipelineJob, paidQueuedOrders.length]);

  const handleToggleAutoDisburse = () => {
    setAutoDisburse((prev) => {
      const next = !prev;
      localStorage.setItem('vatar:auto-disburse', String(next));
      return next;
    });
  };

  const handleReviewVip = async (
    req: AdminVipRequestView,
    decision: 'approved' | 'rejected',
  ) => {
    setBusyVipId(req.id);
    const res = await adminReviewVipUpgrade({
      requestId: req.id,
      decision,
      adminNote:
        decision === 'approved'
          ? `Approved ${req.tier.toUpperCase()} VIP (${req.discount_percent}% off) for 30 days.`
          : 'Rejected by admin.',
    });
    setBusyVipId(null);
    if (res.error) {
      setBanner({ type: 'error', text: res.error });
    } else if (res.request) {
      setVipRequests((prev) =>
        prev.map((r) => (r.id === req.id ? { ...r, ...res.request! } : r)),
      );
      setBanner({
        type: 'success',
        text:
          decision === 'approved'
            ? `Activated ${req.tier.toUpperCase()} VIP (${req.discount_percent}% off) for @${req.member_username} for 30 days!`
            : `Rejected VIP request ${req.request_code}.`,
      });
    }
  };

  const pendingVipRequests = useMemo(
    () =>
      vipRequests.filter(
        (r) => r.status === 'awaiting_payment' || r.status === 'payment_submitted',
      ),
    [vipRequests],
  );

  const visibleOrders =
    filterMode === 'pending'
      ? pendingOrders
      : filterMode === 'unpaid'
        ? unpaidOrders
        : orders;

  const handleToggleSender = (senderUser: string) => {
    const stored = loadStoredSenders().map((s) =>
      s.user.toLowerCase() === senderUser.toLowerCase()
        ? { ...s, enabled: !s.enabled }
        : s,
    );
    saveStoredSenders(stored);
    setSenders((prev) =>
      prev.map((s) =>
        s.user.toLowerCase() === senderUser.toLowerCase()
          ? { ...s, enabled: !s.enabled }
          : s,
      ),
    );
  };

  const handleRemoveSender = async (senderUser: string) => {
    await removeStoredSender(senderUser);
    setSenders((prev) =>
      prev.filter((s) => s.user.toLowerCase() !== senderUser.toLowerCase()),
    );
    setBanner({ type: 'success', text: `Disconnected sender @${senderUser}.` });
  };

  const handleConnectSender = async (e: FormEvent) => {
    e.preventDefault();
    setAddingSender(true);
    setBanner(null);

    try {
      const cleanUser = loginUser.trim().replace(/^@/, '');
      const res =
        authTab === 'login'
          ? await loginLagosLife(cleanUser, loginPass)
          : await importLagosLifeCookie(cookieInput.trim());

      if ((res.data.twoFactorRequired || res.data.twoFactor) && res.data.challenge) {
        setTwoFactor({
          challenge: res.data.challenge,
          method: res.data.method,
          to: res.data.to,
          hint: res.data.error,
        });
        setTwoFactorCode('');
        setAddingSender(false);
        return;
      }

      if (!res.ok || !res.data.token || !res.data.account) {
        setBanner({
          type: 'error',
          text: res.data.error || 'Could not connect LagosLife sender account.',
        });
        setAddingSender(false);
        return;
      }

      upsertStoredSender(res.data.token, res.data.account, defaultPin);
      setLoginUser('');
      setLoginPass('');
      setCookieInput('');
      setDefaultPin('');
      setShowAddSender(false);
      setBanner({
        type: 'success',
        text: `Connected sender @${res.data.account.user} (${formatNaira(res.data.account.money)}).`,
      });
      const live = await refreshAllLiveSenders();
      setSenders(live);
    } catch {
      setBanner({ type: 'error', text: 'Could not reach LagosLife transfer hub.' });
    }
    setAddingSender(false);
  };

  const handleVerify2FA = async (e: FormEvent) => {
    e.preventDefault();
    if (!twoFactor) return;
    setAddingSender(true);
    const res = await verifyLagosLife2FA(twoFactor.challenge, twoFactorCode.trim());
    setAddingSender(false);

    if (!res.ok || !res.data.token || !res.data.account) {
      setBanner({ type: 'error', text: res.data.error || 'Invalid 2FA code.' });
      return;
    }

    upsertStoredSender(res.data.token, res.data.account, defaultPin);
    setTwoFactor(null);
    setTwoFactorCode('');
    setLoginUser('');
    setLoginPass('');
    setDefaultPin('');
    setShowAddSender(false);
    setBanner({
      type: 'success',
      text: `Connected sender @${res.data.account.user} (${formatNaira(res.data.account.money)}).`,
    });
    const live = await refreshAllLiveSenders();
    setSenders(live);
  };

  // Direct Admin Money Sender (send any amount + description across Multi-Pipeline Senders)
  const handleDirectAdminSend = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTarget = directTarget.trim().replace(/^@/, '');
    const amt = parseNairaAmount(directAmount);
    const cleanDesc = directDescription.trim();

    if (!cleanTarget || amt <= 0) {
      setBanner({
        type: 'error',
        text: 'Enter a recipient @username and a valid transfer amount (e.g. 100B, 1T).',
      });
      return;
    }
    if (!cleanDesc) {
      setBanner({
        type: 'error',
        text: 'Enter a transfer description so the recipient knows what the money is for.',
      });
      return;
    }

    const splitOptions =
      directSenderChoice === 'auto_split'
        ? ({ mode: 'parallel' } as const)
        : directSenderChoice === 'auto_single'
          ? ({ mode: 'sequential' } as const)
          : ({ mode: 'sequential', preferredSenderUser: directSenderChoice } as const);

    const candidatePool =
      directSenderChoice !== 'auto_split' && directSenderChoice !== 'auto_single'
        ? senders.filter(
            (s) => s.user.toLowerCase() === directSenderChoice.toLowerCase(),
          )
        : senders;

    const { allocations, shortfall } = planPipelineSplit(
      candidatePool,
      amt,
      splitOptions,
    );
    if (allocations.length === 0 || shortfall > 0) {
      setBanner({
        type: 'error',
        text:
          activeSenders.length === 0
            ? 'Connect at least 1 LagosLife sender account above first.'
            : `Selected sender account(s) need ${formatNaira(shortfall)} more to send ${formatNaira(amt)}.`,
      });
      return;
    }

    setSendingDirect(true);
    setBanner(null);
    const { results } = await dispatchOrderAcrossSenders(
      candidatePool,
      cleanTarget,
      amt,
      undefined,
      cleanDesc,
      splitOptions,
    );
    setSendingDirect(false);

    const allOk = results.length > 0 && results.every((r) => r.ok);
    if (allOk) {
      const planStr = results
        .map((r) => `@${r.senderUser} (${formatNaira(r.amount)})`)
        .join(' + ');
      setDirectTarget('');
      setDirectAmount('');
      setDirectDescription('');
      setShowPipelineJobs(true);
      setBanner({
        type: 'success',
        text: `Sending 100% of ${formatNaira(amt)} to @${cleanTarget} via ${planStr} — "${cleanDesc}"!`,
      });
    } else {
      const failedMsg = results
        .filter((r) => !r.ok)
        .map((r) => `@${r.senderUser}: ${r.error}`)
        .join('; ');
      setBanner({ type: 'error', text: `Transfer failed: ${failedMsg}` });
    }

    const refreshed = await refreshAllLiveSenders();
    setSenders(refreshed);
  };

  // ONE-CLICK (OR AUTO-FIFO): Approve + Dispatch across connected sender pipeline(s)
  const handleApproveAndSend = useCallback(
    async (order: AdminMoneyPackOrderView, options?: { isAuto?: boolean }) => {
      setBusyOrderId(order.id);
      if (!options?.isAuto) setBanner(null);
      const cleanOrderDesc = options?.isAuto
        ? `VATAR Auto-Delivery — ${order.order_code} (${order.pack_label})`
        : orderDescription.trim() ||
          `VATAR Official Currency — ${order.order_code} (${order.pack_label})`;

      const { allocations, shortfall } = planPipelineSplit(senders, order.in_game_amount, {
        mode: dispatchMode,
      });
      if (allocations.length === 0 || shortfall > 0) {
        setBusyOrderId(null);
        if (!options?.isAuto) {
          setBanner({
            type: 'error',
            text:
              activeSenders.length === 0
                ? 'Connect at least 1 LagosLife sender account above (or click Approve Only if sent manually).'
                : `Connected sender accounts need ${formatNaira(shortfall)} more to cover ${order.pack_label}.`,
          });
        }
        return;
      }

      // 1. Mark order as sending in Supabase
      const sendingRes = await adminUpdateMoneyPackOrder({
        orderId: order.id,
        nextStatus: 'sending',
        adminNote: `${options?.isAuto ? 'Auto-Queue' : 'Admin'} dispatched across ${allocations.length} sender account(s).`,
      });

      if (sendingRes.error) {
        setBusyOrderId(null);
        setBanner({ type: 'error', text: sendingRes.error });
        return;
      }

      // 2. Fire transfers across the selected mode (100% single account by default)
      const { results } = await dispatchOrderAcrossSenders(
        senders,
        order.lagos_life_username,
        order.in_game_amount,
        undefined,
        cleanOrderDesc,
        { mode: dispatchMode },
      );

      setDispatchesByOrder((prev) => ({ ...prev, [order.id]: results }));

      const allOk = results.length > 0 && results.every((r) => r.ok);
      const anyNeedsTwoStep = results.some((r) => r.job?.needsTwoStep);
      const allAlreadyCompleted =
        allOk &&
        results.every((r) => String(r.job?.status || '').toUpperCase() === 'COMPLETED');

      const pipelineSummary = results
        .map((r) => `@${r.senderUser} (${formatNaira(r.amount)})`)
        .join(' + ');

      if (allAlreadyCompleted && !anyNeedsTwoStep) {
        const doneRes = await adminUpdateMoneyPackOrder({
          orderId: order.id,
          nextStatus: 'completed',
          adminNote: `${cleanOrderDesc} • Sent via ${pipelineSummary}`,
        });
        if (doneRes.order) {
          setOrders((prev) =>
            prev.map((o) => (o.id === order.id ? { ...o, ...doneRes.order! } : o)),
          );
        }
        setBanner({
          type: 'success',
          text: `Order ${order.order_code} (${order.pack_label}) completed via ${results.length} pipeline(s)!`,
        });
      } else if (allOk) {
        await adminUpdateMoneyPackOrder({
          orderId: order.id,
          nextStatus: 'sending',
          adminNote: `${cleanOrderDesc} • Sending via ${pipelineSummary}`,
        });
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id
              ? {
                  ...o,
                  status: 'sending',
                  admin_note: `${cleanOrderDesc} • Sending via ${pipelineSummary}`,
                }
              : o,
          ),
        );
        setBanner({
          type: 'success',
          text: anyNeedsTwoStep
            ? `Transfer started for ${order.order_code} — enter PIN / 2FA in the Live Pipeline Monitor above.`
            : `${options?.isAuto ? 'Auto-Queue sending' : 'Sending'} ${order.pack_label} to @${order.lagos_life_username} — watch live % progress above.`,
        });
      } else {
        const failedMsg = results
          .filter((r) => !r.ok)
          .map((r) => `@${r.senderUser}: ${r.error}`)
          .join('; ');
        const anyLegStarted = results.some((r) => r.ok);
        if (!anyLegStarted && order.payment_verified) {
          // Revert back to paid_queued so a failed start NEVER leaves the order stuck in `sending`!
          const revertRes = await adminUpdateMoneyPackOrder({
            orderId: order.id,
            nextStatus: 'paid_queued',
            adminNote: `Send failed (${failedMsg || 'transfer engine error'}) — returned to queue.`,
          });
          if (revertRes.order) {
            setOrders((prev) =>
              prev.map((o) => (o.id === order.id ? { ...o, ...revertRes.order! } : o)),
            );
          }
        }
        setBanner({
          type: 'error',
          text: `Send failed for ${order.order_code}: ${failedMsg || 'Check sender connection/balance.'}`,
        });
      }

      setConfirmOrder(null);
      const refreshed = await refreshAllLiveSenders(sendersRef.current);
      setSenders(refreshed);
      setBusyOrderId(null);
    },
    [activeSenders.length, dispatchMode, orderDescription, senders],
  );

  // AUTO-COMPLETION WATCHER: When a `sending` order's live LagosLife job(s) hit 100% COMPLETED,
  // automatically flip the order to `completed` so the next queued order can start!
  useEffect(() => {
    const sendingOrders = orders.filter((o) => o.status === 'sending');
    if (sendingOrders.length === 0 || senders.length === 0) return;

    const allJobs = senders.flatMap((s) => s.jobs || []);
    for (const order of sendingOrders) {
      if (completingOrderIdsRef.current.has(order.id)) continue;
      const codeUpper = order.order_code.toUpperCase();
      const trackedIds = new Set(
        (dispatchesByOrder[order.id] ?? [])
          .map((d) => d.job?.id)
          .filter((id): id is string => Boolean(id)),
      );
      const matchedJobs = allJobs.filter(
        (j) =>
          trackedIds.has(j.id) ||
          (getJobDescription(j) || '').toUpperCase().includes(codeUpper),
      );
      if (matchedJobs.length === 0) continue;

      const everyJobCompleted = matchedJobs.every(
        (j) => String(j.status || '').toUpperCase() === 'COMPLETED',
      );
      if (!everyJobCompleted) continue;

      completingOrderIdsRef.current.add(order.id);
      void adminUpdateMoneyPackOrder({
        orderId: order.id,
        nextStatus: 'completed',
        adminNote: `${order.admin_note || 'Auto-disbursed'} • 100% Delivered`,
      }).then((res) => {
        if (res.order) {
          setOrders((prev) =>
            prev.map((o) => (o.id === order.id ? { ...o, ...res.order! } : o)),
          );
          setBanner({
            type: 'success',
            text: `${order.order_code} (${order.pack_label}) 100% delivered to @${order.lagos_life_username}!`,
          });
        } else {
          completingOrderIdsRef.current.delete(order.id);
        }
      });
    }
  }, [dispatchesByOrder, orders, senders]);

  // FIFO AUTO-DISPATCHER: Sends verified `paid_queued` orders one-by-one whenever sender pipeline is free
  useEffect(() => {
    if (
      !autoDisburse ||
      loading ||
      Boolean(busyOrderId) ||
      sendingDirect ||
      hasActivePipelineJob ||
      activeSenders.length === 0 ||
      orders.some((o) => o.status === 'sending') ||
      autoDispatchLockRef.current
    ) {
      return;
    }

    const nextOrder = paidQueuedOrders.find((o) => {
      if (dispatchedOrderIdsRef.current.has(o.id)) return false;
      const plan = planPipelineSplit(senders, o.in_game_amount, { mode: dispatchMode });
      return plan.allocations.length > 0 && plan.shortfall === 0;
    });

    if (!nextOrder) return;

    autoDispatchLockRef.current = true;
    dispatchedOrderIdsRef.current.add(nextOrder.id);

    void handleApproveAndSend(nextOrder, { isAuto: true }).finally(() => {
      window.setTimeout(() => {
        autoDispatchLockRef.current = false;
      }, 2500);
    });
  }, [
    activeSenders.length,
    autoDisburse,
    busyOrderId,
    dispatchMode,
    handleApproveAndSend,
    hasActivePipelineJob,
    loading,
    orders,
    paidQueuedOrders,
    senders,
    sendingDirect,
  ]);

  const handleResumeJobCode = async (
    orderId: string,
    dispatch: PipelineDispatchItem,
  ) => {
    const key = `${orderId}:${dispatch.senderUser}`;
    const code = (twoStepCodes[key] || '').trim();
    if (!code || !dispatch.job?.id) return;

    const res = await submitTransferTwoStep(dispatch.token, dispatch.job.id, code);
    if (res.ok) {
      setTwoStepCodes((prev) => ({ ...prev, [key]: '' }));
      setBanner({
        type: 'success',
        text: `Submitted code for @${dispatch.senderUser}.`,
      });
      const refreshed = await refreshAllLiveSenders();
      setSenders(refreshed);
    } else {
      setBanner({
        type: 'error',
        text: res.data.error || 'Could not submit PIN/2FA code.',
      });
    }
  };

  const handleManualStatus = async (
    order: AdminMoneyPackOrderView,
    nextStatus: 'completed' | 'rejected',
  ) => {
    setBusyOrderId(order.id);
    const res = await adminUpdateMoneyPackOrder({
      orderId: order.id,
      nextStatus,
      adminNote:
        nextStatus === 'completed'
          ? 'Approved and confirmed by admin.'
          : 'Rejected by admin.',
    });
    setBusyOrderId(null);
    if (res.error) {
      setBanner({ type: 'error', text: res.error });
    } else if (res.order) {
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, ...res.order! } : o)),
      );
      setBanner({
        type: 'success',
        text: `Order ${order.order_code} marked ${nextStatus}.`,
      });
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setBanner(null);

    const parsed1T = Number(ratePerTrillion) || LIVE_RATE_NGN_PER_TRILLION;
    const parsed500B = Number(halfTrillionRate) || HALF_TRILLION_RATE_NGN;

    const res = await adminUpdateMoneyPackSettings({
      bankName,
      accountNumber,
      accountName,
      whatsappNumber,
      telegramUrl,
      isEnabled,
      ratePerTrillionNgn: parsed1T,
      halfTrillionRateNgn: parsed500B,
    });

    setSavingSettings(false);
    if (res.error) {
      setBanner({ type: 'error', text: res.error });
    } else if (res.settings) {
      setSettings(res.settings);
      setShowSettings(false);
      setBanner({
        type: 'success',
        text: `Settings saved! Live rates: 1T = ₦${parsed1T.toLocaleString()} • 500B = ₦${parsed500B.toLocaleString()}.`,
      });
    }
  };

  if (loading) {
    return (
      <div className="border hairline-border bg-brand-charcoal/50 p-8 text-sm text-brand-muted">
        <Loader2 className="mr-2 inline h-4 w-4 animate-spin text-brand-gold" />
        Loading Money Pack Orders &amp; Sender Pipeline...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={cn(
            'flex items-center justify-between gap-3 border px-4 py-3 text-sm',
            banner.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200',
          )}
        >
          <span className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="cursor-pointer opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* LIVE 1T/NGN TRADING DESK, MARKET-MAKER & FLUTTERWAVE VAULT */}
      <AdminExchangeControlPanel onRatesChanged={() => void loadAll(false)} />

      {/* UNMISSABLE ALERT WHENEVER ANY TRANSFER LEG PAUSES MID-WAY */}
      {pausedIncompleteJobs.length > 0 && (
        <section className="space-y-3 border-2 border-amber-400/80 bg-amber-950/35 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <h3 className="font-heading text-xs font-semibold tracking-[0.16em] text-amber-300 uppercase">
                  Action Required — {pausedIncompleteJobs.length} Paused Transfer Leg(s) Found!
                </h3>
                <p className="mt-1 font-body text-xs text-brand-cream">
                  No money was cut or lost — the remaining amount below has{' '}
                  <strong>NOT been deducted</strong> from the paused sender account yet. Enter
                  PIN/2FA to finish sending, or click <strong>Clear All</strong> to dismiss old
                  paused transfers.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={clearingAllPaused}
              onClick={() => void handleClearAllPausedJobs()}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 border border-rose-400/80 bg-rose-600 px-3.5 py-2 font-heading text-[0.68rem] font-semibold tracking-[0.16em] text-white uppercase transition-colors hover:bg-rose-500 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearingAllPaused
                ? 'Clearing...'
                : `Clear All (${pausedIncompleteJobs.length})`}
            </button>
          </div>

          {pausedIncompleteJobs.map(({ sender, job }) => {
            const total = Number(job.total || 0);
            const remaining = Math.max(0, Number(job.remaining || 0));
            const sent = Math.max(0, total - remaining);
            const lastLog = (job.logs || [])[Math.max(0, (job.logs || []).length - 1)] || '';
            const codeKey = `live:${sender.user}:${job.id}`;
            const recipientDisp = formatJobRecipient(job, orderUsernameByCode);

            return (
              <div
                key={`paused:${sender.user}:${job.id}`}
                className="space-y-2.5 border border-amber-400/40 bg-brand-black/90 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-heading tracking-[0.12em] text-brand-white">
                      @{sender.user} &rarr; <span className="text-brand-gold">{recipientDisp}</span>
                    </span>
                    <p className="mt-0.5 text-brand-muted">
                      Delivered <strong className="text-emerald-300">{formatNaira(sent)}</strong> of{' '}
                      <strong className="text-brand-white">{formatNaira(total)}</strong> &bull;{' '}
                      <strong className="text-amber-300">
                        {formatNaira(remaining)} still waiting in @{sender.user}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeSenders.some(
                      (s) => s.user.toLowerCase() !== sender.user.toLowerCase(),
                    ) && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={reroutingJobId === job.id}
                        onClick={() => void handleReroutePausedJob(sender, job)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {reroutingJobId === job.id
                          ? 'Re-routing...'
                          : `Send Remaining ${formatNaira(remaining)} via Other Account`}
                      </Button>
                    )}
                    <button
                      type="button"
                      disabled={stoppingJobId === job.id}
                      onClick={() => void handleClearSingleJob(sender, job)}
                      className="inline-flex cursor-pointer items-center gap-1 border border-rose-500/60 bg-rose-950/60 px-2.5 py-1.5 font-heading text-[0.65rem] font-semibold tracking-[0.14em] text-rose-200 uppercase transition-colors hover:border-rose-400 hover:bg-rose-900/70 disabled:opacity-60"
                    >
                      <X className="h-3 w-3" />
                      {stoppingJobId === job.id ? 'Clearing...' : 'Clear Leg'}
                    </button>
                  </div>
                </div>

                {lastLog && (
                  <p className="font-mono text-[11px] text-amber-200/90">{lastLog}</p>
                )}

                {(job.needsTwoStep ||
                  ['WAITING_2FA', 'WAITING_PIN'].includes(
                    String(job.status || '').toUpperCase(),
                  )) && (
                  <div className="flex flex-wrap items-center gap-2 border-t hairline-border pt-2.5">
                    <KeyRound className="h-3.5 w-3.5 text-brand-gold" />
                    <span className="text-brand-cream">
                      Enter{' '}
                      {job.twoStepType === 'pin' ||
                      String(job.status || '').toUpperCase() === 'WAITING_PIN'
                        ? '4-digit PIN'
                        : '6-digit 2FA'}{' '}
                      for @{sender.user}:
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={twoStepCodes[codeKey] || ''}
                      onChange={(e) =>
                        setTwoStepCodes((prev) => ({ ...prev, [codeKey]: e.target.value }))
                      }
                      placeholder={
                        job.twoStepType === 'pin' ||
                        String(job.status || '').toUpperCase() === 'WAITING_PIN'
                          ? 'PIN (auto-saves)'
                          : '6-digit 2FA code'
                      }
                      className="border hairline-border bg-brand-charcoal px-2.5 py-1 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={submittingCodeKey === codeKey}
                      onClick={() => void handleResumeLiveJobCode(sender, job)}
                    >
                      {submittingCodeKey === codeKey
                        ? 'Verifying...'
                        : `Verify & Deliver Remaining ${formatNaira(remaining)}`}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* 1. MULTI-PIPELINE SENDER ACCOUNTS BAR */}
      <section className="border border-brand-gold/35 bg-brand-charcoal/70 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="heading-eyebrow flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-brand-gold" />
              Multi-Pipeline Senders (0% Fee &bull; 100% Full Delivery)
            </p>
            <p className="mt-1 font-body text-xs text-brand-muted">
              Default mode sends <strong>100% from 1 primary account</strong> so a 2nd account never pauses half the order.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border hairline-border bg-brand-black p-0.5">
              <button
                type="button"
                onClick={() => handleChangeDispatchMode('sequential')}
                className={cn(
                  'cursor-pointer px-2.5 py-1 font-heading text-[10px] tracking-[0.12em] uppercase',
                  dispatchMode === 'sequential'
                    ? 'bg-brand-gold font-semibold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
                title="Sends 100% from 1 account first (only uses a 2nd account if 1 account doesn't have enough balance)"
              >
                1 Account (100%)
              </button>
              <button
                type="button"
                onClick={() => handleChangeDispatchMode('parallel')}
                className={cn(
                  'cursor-pointer px-2.5 py-1 font-heading text-[10px] tracking-[0.12em] uppercase',
                  dispatchMode === 'parallel'
                    ? 'bg-brand-gold font-semibold text-brand-black'
                    : 'text-brand-muted hover:text-brand-white',
                )}
                title="Splits evenly across all active accounts (make sure every enabled account has its PIN saved!)"
              >
                Split All
              </button>
            </div>
            <span className="border hairline-border bg-brand-black px-3 py-1.5 font-heading text-xs tracking-[0.14em] text-brand-gold">
              {activeSenders.length} Active &bull; {formatNaira(totalAvailableBalance)} Ready
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={refreshing}
              onClick={() => void loadAll(false)}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
              Sync
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowAddSender((prev) => !prev)}
            >
              <Plus className="h-3.5 w-3.5" />
              Connect Account
            </Button>
          </div>
        </div>

        {/* Connected Accounts Pills */}
        {senders.length > 0 ? (
          <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {senders.map((sender) => (
              <div
                key={sender.user}
                className={cn(
                  'flex items-center justify-between gap-3 border px-3.5 py-2.5',
                  sender.enabled && sender.online
                    ? 'border-brand-gold/50 bg-brand-black/80'
                    : 'hairline-border bg-brand-black/40 opacity-70',
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        sender.online ? 'bg-emerald-400' : 'bg-rose-400',
                      )}
                    />
                    <span className="truncate font-heading text-xs tracking-[0.12em] text-brand-white">
                      @{sender.user}
                    </span>
                  </div>
                  <p className="mt-0.5 font-body text-xs text-brand-gold">
                    {sender.online ? formatNaira(sender.money) : 'Session expired'}
                    {sender.defaultPin ? (
                      <span className="ml-2 font-mono text-[10px] text-emerald-400">
                        • PIN Saved
                      </span>
                    ) : (
                      <span className="ml-2 font-mono text-[10px] text-amber-300">
                        • No PIN saved
                      </span>
                    )}
                  </p>
                  {editingPinUser === sender.user && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <input
                        type="password"
                        maxLength={8}
                        value={editingPinValue}
                        onChange={(e) => setEditingPinValue(e.target.value)}
                        placeholder="4-digit PIN"
                        className="w-24 border hairline-border bg-brand-charcoal px-2 py-1 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveSenderPin(sender.user)}
                        className="cursor-pointer border border-brand-gold bg-brand-gold px-2 py-1 font-heading text-[10px] font-semibold text-brand-black uppercase"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (editingPinUser === sender.user) {
                        setEditingPinUser(null);
                      } else {
                        setEditingPinUser(sender.user);
                        setEditingPinValue(sender.defaultPin || '');
                      }
                    }}
                    className="cursor-pointer border hairline-border px-2 py-1 font-heading text-[0.6rem] tracking-[0.12em] text-brand-cream uppercase hover:border-brand-gold hover:text-brand-gold"
                    title="Save default Transaction PIN for this account"
                  >
                    PIN
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSender(sender.user)}
                    className={cn(
                      'cursor-pointer border px-2 py-1 font-heading text-[0.6rem] tracking-[0.14em] uppercase',
                      sender.enabled
                        ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                        : 'hairline-border text-brand-muted',
                    )}
                  >
                    {sender.enabled ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRemoveSender(sender.user)}
                    className="cursor-pointer p-1 text-brand-muted hover:text-rose-400"
                    aria-label={`Remove ${sender.user}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 border hairline-border bg-brand-black/40 px-4 py-3 font-body text-xs text-brand-muted">
            <Wallet className="mr-1.5 inline h-3.5 w-3.5 text-brand-gold" />
            No sender accounts connected yet. Click <strong>Connect Account</strong> to enable 1-click approve &amp; send.
          </div>
        )}

        {/* Inline Add Sender Form */}
        {showAddSender && (
          <div className="mt-4 border-t hairline-border pt-4">
            {twoFactor ? (
              <form onSubmit={(e) => void handleVerify2FA(e)} className="flex flex-wrap items-end gap-3">
                <div className="min-w-[200px] flex-1">
                  <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-gold uppercase">
                    {twoFactor.hint || '2FA Verification Code'}{' '}
                    {twoFactor.to ? `(${twoFactor.to})` : ''}
                  </label>
                  <input
                    type="text"
                    required
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                    placeholder="Enter 2FA code"
                    className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" disabled={addingSender}>
                  {addingSender ? 'Verifying...' : 'Verify & Connect'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void resendLagosLife2FA(twoFactor.challenge)}
                >
                  Resend
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setTwoFactor(null)}
                >
                  Cancel
                </Button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleConnectSender(e)} className="space-y-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAuthTab('login')}
                    className={cn(
                      'cursor-pointer border px-3 py-1 font-heading text-[0.65rem] tracking-[0.16em] uppercase',
                      authTab === 'login'
                        ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                        : 'hairline-border text-brand-muted',
                    )}
                  >
                    LagosLife Login
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('cookie')}
                    className={cn(
                      'cursor-pointer border px-3 py-1 font-heading text-[0.65rem] tracking-[0.16em] uppercase',
                      authTab === 'cookie'
                        ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                        : 'hairline-border text-brand-muted',
                    )}
                  >
                    Import Cookie
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-4">
                  {authTab === 'login' ? (
                    <>
                      <input
                        type="text"
                        required
                        value={loginUser}
                        onChange={(e) => setLoginUser(e.target.value)}
                        placeholder="LagosLife Username"
                        className="border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
                      />
                      <input
                        type="password"
                        required
                        value={loginPass}
                        onChange={(e) => setLoginPass(e.target.value)}
                        placeholder="LagosLife Password"
                        className="border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
                      />
                    </>
                  ) : (
                    <input
                      type="text"
                      required
                      value={cookieInput}
                      onChange={(e) => setCookieInput(e.target.value)}
                      placeholder="Paste LagosLife session cookie"
                      className="border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none sm:col-span-2"
                    />
                  )}
                  <input
                    type="password"
                    value={defaultPin}
                    onChange={(e) => setDefaultPin(e.target.value)}
                    placeholder="Transfer PIN (optional)"
                    className="border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
                  />
                  <Button type="submit" variant="primary" size="sm" disabled={addingSender}>
                    {addingSender ? 'Connecting...' : 'Save Sender'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        )}
        {/* Direct Admin Money Sender with Description */}
        {activeSenders.length > 0 && (
          <form
            onSubmit={(e) => void handleDirectAdminSend(e)}
            className="mt-5 space-y-3 border-t hairline-border pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-heading text-xs font-semibold tracking-[0.16em] text-brand-gold uppercase">
                Direct Admin Money Sender (100% Full Delivery &bull; 0% Cut)
              </p>
              <select
                aria-label="Sender account selection"
                value={directSenderChoice}
                onChange={(e) => setDirectSenderChoice(e.target.value)}
                className="border hairline-border bg-brand-black px-2.5 py-1 font-mono text-xs text-brand-gold focus:border-brand-gold focus:outline-none"
              >
                <option value="auto_single">Send 100% From 1 Primary Account (Recommended)</option>
                {activeSenders.map((s) => (
                  <option key={s.user} value={s.user}>
                    Only @{s.user} ({formatNaira(s.money)})
                  </option>
                ))}
                {activeSenders.length > 1 && (
                  <option value="auto_split">
                    Split Across All {activeSenders.length} Active Accounts
                  </option>
                )}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <label className="block font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                  Recipient @Username
                </label>
                <input
                  type="text"
                  value={directTarget}
                  onChange={(e) => setDirectTarget(e.target.value)}
                  placeholder="@recipient"
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                  Amount (₦)
                </label>
                <input
                  type="text"
                  value={directAmount}
                  onChange={(e) => setDirectAmount(e.target.value)}
                  placeholder="e.g. 100B, 1T"
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 font-mono text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block font-heading text-[10px] tracking-[0.14em] text-brand-cream uppercase">
                  Description (What Is This Money For?)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={directDescription}
                  onChange={(e) => setDirectDescription(e.target.value)}
                  placeholder="e.g. Competition Winner Prize, VIP Bonus..."
                  className="mt-1 w-full border hairline-border bg-brand-black px-3 py-2 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                />
              </div>

              <div className="flex items-end sm:col-span-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={sendingDirect}
                  className="w-full"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingDirect ? 'Sending...' : 'Send Now'}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                  Amounts:
                </span>
                {ADMIN_AMOUNT_CHIPS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDirectAmount(amt)}
                    className={cn(
                      'cursor-pointer border px-2 py-0.5 font-mono text-[11px]',
                      directAmount.toUpperCase() === amt
                        ? 'border-brand-gold bg-brand-gold text-brand-black font-semibold'
                        : 'hairline-border bg-brand-black text-brand-cream hover:border-brand-gold',
                    )}
                  >
                    {amt}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase">
                  Quick Description:
                </span>
                {ADMIN_DESC_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDirectDescription(preset)}
                    className={cn(
                      'cursor-pointer border px-2 py-0.5 font-body text-[11px]',
                      directDescription === preset
                        ? 'border-brand-gold bg-brand-gold text-brand-black font-semibold'
                        : 'hairline-border bg-brand-black text-brand-cream hover:border-brand-gold',
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </form>
        )}
      </section>
      {allPipelineJobs.length > 0 && (
        <section className="border border-brand-gold/45 bg-brand-charcoal/70">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <button
              type="button"
              onClick={() => setShowPipelineJobs((prev) => !prev)}
              className="cursor-pointer text-left"
            >
              <p className="heading-eyebrow flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-brand-gold" />
                Live Pipeline Monitor &amp; Transfer History ({allPipelineJobs.length})
              </p>
              <p className="mt-0.5 font-body text-xs text-brand-muted">
                Track live % sent, stop active transfers, inspect errors, or clear history.
              </p>
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {hasActivePipelineJob && (
                <span className="inline-flex items-center gap-1.5 border border-brand-gold/50 bg-brand-gold/15 px-2.5 py-1 font-heading text-[0.65rem] tracking-[0.16em] text-brand-gold uppercase">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Live Updating
                </span>
              )}
              <button
                type="button"
                onClick={() => void handleClearPipelineHistory(false)}
                className="inline-flex cursor-pointer items-center gap-1 border hairline-border bg-brand-black px-2.5 py-1 font-heading text-[0.65rem] tracking-[0.14em] text-brand-cream uppercase hover:border-brand-gold hover:text-brand-gold"
              >
                <Trash2 className="h-3 w-3 text-brand-gold" />
                Clear Finished
              </button>
              <button
                type="button"
                onClick={() => void handleClearPipelineHistory(true)}
                className="inline-flex cursor-pointer items-center gap-1 border border-rose-500/50 bg-rose-950/50 px-2.5 py-1 font-heading text-[0.65rem] tracking-[0.14em] text-rose-200 uppercase hover:border-rose-400"
              >
                <Trash2 className="h-3 w-3" />
                Clear All
              </button>
              <button
                type="button"
                onClick={() => setShowPipelineJobs((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1 border hairline-border bg-brand-black px-2.5 py-1 font-heading text-[0.65rem] tracking-[0.14em] text-brand-cream uppercase"
              >
                {showPipelineJobs ? (
                  <>
                    Minimize
                    <ChevronUp className="h-3.5 w-3.5 text-brand-gold" />
                  </>
                ) : (
                  <>
                    Expand
                    <ChevronDown className="h-3.5 w-3.5 text-brand-gold" />
                  </>
                )}
              </button>
            </div>
          </div>

          {showPipelineJobs && (
            <div className="max-h-72 space-y-3 overflow-y-auto border-t hairline-border p-4 sm:p-5">
              {allPipelineJobs.slice(0, 20).map(({ sender, job }) => {
              const total = Number(job.total || 0);
              const remaining = Math.max(0, Number(job.remaining || 0));
              const sent = Math.max(0, total - remaining);
              const pct = total > 0 ? Math.min(100, Math.round((sent / total) * 100)) : 0;
              const statusUpper = String(job.status || 'UNKNOWN').toUpperCase();
              const isStoppable = [
                'RUNNING',
                'SCHEDULED',
                'PAUSED',
                'WAITING_2FA',
                'WAITING_PIN',
              ].includes(statusUpper);
              const needsCodeInput =
                Boolean(job.needsTwoStep) ||
                statusUpper === 'WAITING_2FA' ||
                statusUpper === 'WAITING_PIN';
              const recipientDisplay = formatJobRecipient(job, orderUsernameByCode);
              const recipientForReceipt = recipientDisplay.replace(/^@/, '');
              const recentLogs = (job.logs || []).slice(-2);
              const jobDesc = getJobDescription(job);
              const codeKey = `live:${sender.user}:${job.id}`;

              return (
                <div
                  key={`${sender.user}:${job.id}`}
                  className={cn(
                    'border p-4',
                    isStoppable
                      ? 'border-brand-gold/60 bg-brand-black/90'
                      : 'hairline-border bg-brand-black/60',
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-heading text-xs tracking-[0.14em] text-brand-cream">
                          @{sender.user} &rarr;{' '}
                          <span className="text-brand-gold">{recipientDisplay}</span>
                        </span>
                        <span
                          className={cn(
                            'border px-2 py-0.5 font-heading text-[0.6rem] tracking-[0.14em] uppercase',
                            statusUpper === 'COMPLETED'
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : isStoppable
                                ? 'border-brand-gold/50 bg-brand-gold/15 text-brand-gold'
                                : 'border-rose-500/40 bg-rose-500/15 text-rose-300',
                          )}
                        >
                          {statusUpper}
                        </span>
                      </div>
                      <p className="mt-1 font-body text-xs text-brand-muted">
                        Sent <strong className="text-brand-white">{formatNaira(sent)}</strong> of{' '}
                        <strong className="text-brand-white">{formatNaira(total)}</strong> ({pct}%)
                        {job.txCount ? ` • ${job.txCount}${job.totalTxs ? `/${job.totalTxs}` : ''} txs` : ''}
                      </p>
                      {jobDesc && (
                        <p className="mt-1 font-body text-xs text-brand-gold">
                          Description: <span className="text-brand-cream">{jobDesc}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isStoppable && (
                        <button
                          type="button"
                          disabled={stoppingJobId === job.id}
                          onClick={() => void handleStopJob(sender, job)}
                          className="inline-flex cursor-pointer items-center gap-1.5 border border-rose-500 bg-rose-600 px-3 py-1.5 font-heading text-[0.68rem] font-semibold tracking-[0.16em] text-white uppercase transition-colors hover:bg-rose-500 disabled:opacity-60"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          {stoppingJobId === job.id ? 'Stopping...' : 'Stop Transfer'}
                        </button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          setActiveReceipt({
                            title: 'VATAR Treasury Transfer Receipt',
                            reference: formatJobReceiptReference(job),
                            recipient: recipientForReceipt,
                            senders: [sender.user],
                            totalAmount: total,
                            sentAmount: sent,
                            status: statusUpper,
                            timestamp: new Date().toISOString(),
                            txCount: job.txCount ?? null,
                            note:
                              jobDesc ||
                              (recentLogs.length > 0 ? recentLogs[recentLogs.length - 1] : null),
                          })
                        }
                      >
                        <Receipt className="h-3.5 w-3.5 text-brand-gold" />
                        Receipt
                      </Button>
                      <button
                        type="button"
                        onClick={() => void handleClearSingleJob(sender, job)}
                        className="inline-flex cursor-pointer items-center gap-1 border hairline-border bg-brand-black px-2.5 py-1.5 font-heading text-[0.65rem] tracking-[0.14em] text-brand-muted uppercase hover:border-rose-400 hover:text-rose-300"
                        title="Remove from list"
                      >
                        <X className="h-3 w-3" />
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3 h-2 w-full overflow-hidden bg-brand-charcoal">
                    <div
                      className={cn(
                        'h-full transition-all duration-300',
                        statusUpper === 'COMPLETED'
                          ? 'bg-emerald-400'
                          : statusUpper === 'CANCELLED' || statusUpper === 'FAILED'
                            ? 'bg-rose-400'
                            : 'bg-brand-gold',
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {/* Live Logs / Errors */}
                  {recentLogs.length > 0 && (
                    <div className="mt-2.5 space-y-1 font-mono text-[11px]">
                      {recentLogs.map((line, idx) => {
                        const isErr = /err|fail|insufficient|wrong|stop|cancel/i.test(line);
                        return (
                          <p
                            key={idx}
                            className={isErr ? 'text-rose-300' : 'text-brand-muted'}
                          >
                            {line}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {/* Inline PIN / 2FA Resume (only if not already shown in top Action Required banner) */}
                  {needsCodeInput &&
                    !pausedIncompleteJobs.some((p) => p.job.id === job.id) && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t hairline-border pt-3 text-xs">
                      <KeyRound className="h-3.5 w-3.5 text-brand-gold" />
                      <span className="text-brand-cream">
                        Needs{' '}
                        {job.twoStepType ||
                          (statusUpper === 'WAITING_PIN' ? 'PIN' : '6-Digit 2FA Code')}
                        :
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={twoStepCodes[codeKey] || ''}
                        onChange={(e) =>
                          setTwoStepCodes((prev) => ({ ...prev, [codeKey]: e.target.value }))
                        }
                        placeholder={
                          statusUpper === 'WAITING_PIN' || job.twoStepType === 'pin'
                            ? 'Enter 4-digit PIN'
                            : 'Enter 6-digit 2FA code'
                        }
                        className="border hairline-border bg-brand-charcoal px-2.5 py-1 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={submittingCodeKey === codeKey}
                        onClick={() => void handleResumeLiveJobCode(sender, job)}
                      >
                        {submittingCodeKey === codeKey ? 'Verifying...' : 'Verify & Resume'}
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </section>
      )}

      {/* 2. INCOMING MONEY PACK ORDERS (1-CLICK APPROVE & SEND) */}
      <section className="border hairline-border bg-brand-charcoal/55 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="heading-eyebrow flex items-center gap-1.5">
              <Coins className="h-3.5 w-3.5 text-brand-gold" />
              Money Pack Orders
            </p>
            <h3 className="heading-section mt-1 text-xl text-brand-white">
              {pendingOrders.length > 0
                ? `${pendingOrders.length} Order(s) Ready for Action`
                : 'All Caught Up'}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleAutoDisburse}
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 border px-3 py-1.5 font-heading text-[0.66rem] font-semibold tracking-[0.16em] uppercase transition-colors',
                autoDisburse
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                  : 'border-amber-500/50 bg-amber-950/35 text-amber-200',
              )}
            >
              <Zap className="h-3.5 w-3.5" />
              Auto-Disburse Queue: {autoDisburse ? 'ON' : 'PAUSED'}
              {paidQueuedOrders.length > 0 && ` (${paidQueuedOrders.length})`}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('pending')}
              className={cn(
                'cursor-pointer border px-3 py-1.5 font-heading text-[0.68rem] tracking-[0.16em] uppercase',
                filterMode === 'pending'
                  ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                  : 'hairline-border text-brand-muted',
              )}
            >
              Paid &amp; Queue ({pendingOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unpaid')}
              className={cn(
                'cursor-pointer border px-3 py-1.5 font-heading text-[0.68rem] tracking-[0.16em] uppercase',
                filterMode === 'unpaid'
                  ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                  : 'hairline-border text-brand-muted',
              )}
            >
              Unpaid ({unpaidOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={cn(
                'cursor-pointer border px-3 py-1.5 font-heading text-[0.68rem] tracking-[0.16em] uppercase',
                filterMode === 'all'
                  ? 'border-brand-gold bg-brand-gold/15 text-brand-gold'
                  : 'hairline-border text-brand-muted',
              )}
            >
              All History ({orders.length})
            </button>
          </div>
        </div>

        {waitingForInventory && nextQueuedOrder && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-amber-400/65 bg-amber-950/35 px-4 py-3 text-xs text-amber-200">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>Inventory Low — Auto-Resume Standby:</strong> Next paid order{' '}
                <strong>{nextQueuedOrder.order_code}</strong> needs{' '}
                <strong>{nextQueuedOrder.pack_label}</strong>, available sender balance is{' '}
                <strong>{formatNaira(totalAvailableBalance)}</strong>. Top up your LagosLife
                sender account (or connect another sender) — Auto-Disburse checks every 10s and
                will resume automatically!
              </span>
            </span>
          </div>
        )}

        {visibleOrders.length === 0 ? (
          <p className="mt-5 font-body text-sm text-brand-muted">
            {filterMode === 'pending'
              ? 'No paid orders waiting right now. Verified Flutterwave & Wallet payments auto-queue and send automatically here.'
              : 'No money pack orders in this view.'}
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {visibleOrders.map((order) => {
              const isManualReceipt = order.status === 'payment_submitted';
              const isPaidQueued = order.status === 'paid_queued';
              const isSending = order.status === 'sending';
              const isUnpaid = order.status === 'awaiting_payment';
              const isActionable = isManualReceipt || isPaidQueued || isSending;
              const queuePos = queuePositionByOrderId[order.id];
              const dispatches = dispatchesByOrder[order.id] ?? [];
              const splitPreview = isActionable
                ? planPipelineSplit(senders, order.in_game_amount, { mode: dispatchMode })
                : null;

              return (
                <article
                  key={order.id}
                  className={cn(
                    'border p-4 transition-colors',
                    order.status === 'paid_queued'
                      ? 'border-emerald-400/65 bg-emerald-950/20'
                      : order.status === 'payment_submitted'
                        ? 'border-brand-gold/60 bg-brand-black/90'
                        : 'hairline-border bg-brand-black/60',
                  )}
                >
                  <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-heading text-xs tracking-[0.18em] text-brand-gold">
                          {order.order_code}
                        </span>
                        <span
                          className={cn(
                            'border px-2 py-0.5 font-heading text-[0.62rem] tracking-[0.14em] uppercase',
                            statusBadgeClass(order.status),
                          )}
                        >
                          {MONEY_PACK_STATUS_LABELS[order.status]}
                        </span>
                        {queuePos && (
                          <span className="border border-emerald-400/60 bg-emerald-500/20 px-2 py-0.5 font-mono text-[0.64rem] font-semibold text-emerald-200">
                            FIFO QUEUE #{queuePos}
                          </span>
                        )}
                        {order.payment_verified && (
                          <span className="border border-emerald-500/40 bg-emerald-950/40 px-2 py-0.5 font-heading text-[0.6rem] tracking-[0.14em] text-emerald-300 uppercase">
                            {order.payment_method === 'wallet'
                              ? 'Wallet Paid'
                              : 'Flutterwave Verified'}
                          </span>
                        )}
                        <span className="font-body text-xs text-brand-muted">
                          {formatTime(order.created_at)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                        <span className="font-heading text-lg font-semibold text-brand-white">
                          {order.pack_label} &mdash; ₦{order.total_price_ngn.toLocaleString()}
                        </span>
                        <span className="font-body text-sm text-brand-cream">
                          Send to:{' '}
                          <strong className="text-brand-gold">
                            {order.lagos_life_username}
                          </strong>
                        </span>
                        <span className="font-body text-xs text-brand-muted">
                          ({order.buyer_full_name} / @{order.buyer_username})
                        </span>
                      </div>

                      {splitPreview && splitPreview.allocations.length > 0 && splitPreview.shortfall === 0 && (
                        <p className="mt-1 font-body text-[0.72rem] text-brand-muted">
                          Pipeline plan:{' '}
                          {splitPreview.allocations
                            .map((a) => `@${a.sender.user} (${formatNaira(a.amount)})`)
                            .join(' + ')}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isUnpaid && (
                        <>
                          <span className="border hairline-border bg-brand-charcoal px-2.5 py-1.5 font-heading text-[0.62rem] tracking-[0.14em] text-brand-muted uppercase">
                            Not Paid Yet &mdash; No Action Needed
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleManualStatus(order, 'rejected')}
                          >
                            Dismiss
                          </Button>
                        </>
                      )}

                      {isPaidQueued && autoDisburse && (
                        <>
                          <span className="inline-flex items-center gap-1.5 border border-emerald-400/50 bg-emerald-500/15 px-3 py-1.5 font-heading text-[0.64rem] font-semibold tracking-[0.14em] text-emerald-200 uppercase">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Auto-Sending Next (Queue #{queuePos ?? 1})
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleApproveAndSend(order, { isAuto: true })}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Send Now
                          </Button>
                        </>
                      )}

                      {isSending && (
                        <>
                          <span className="inline-flex items-center gap-1.5 border border-brand-gold/50 bg-brand-gold/15 px-3 py-1.5 font-heading text-[0.64rem] font-semibold tracking-[0.14em] text-brand-gold uppercase">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Delivering Automatically...
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleApproveAndSend(order, { isAuto: true })}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Retry Send
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleManualStatus(order, 'completed')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Done
                          </Button>
                        </>
                      )}

                      {(isManualReceipt || (isPaidQueued && !autoDisburse)) && (
                        <>
                          {confirmOrder?.id === order.id ? (
                            <div className="w-full space-y-2 border border-brand-gold bg-brand-gold/10 p-3 sm:w-auto">
                              <p className="font-body text-xs text-brand-cream">
                                Send <strong>{order.pack_label}</strong> to{' '}
                                <strong className="text-brand-gold">
                                  @{order.lagos_life_username}
                                </strong>
                                :
                              </p>
                              <input
                                type="text"
                                maxLength={140}
                                value={orderDescription}
                                onChange={(e) => setOrderDescription(e.target.value)}
                                placeholder="Transfer description (what this money is for)"
                                className="w-full min-w-[240px] border hairline-border bg-brand-black px-2.5 py-1.5 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  variant="primary"
                                  size="sm"
                                  disabled={busyOrderId === order.id}
                                  onClick={() => void handleApproveAndSend(order)}
                                >
                                  {busyOrderId === order.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Send className="h-3.5 w-3.5" />
                                  )}
                                  Confirm Send
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setConfirmOrder(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={busyOrderId === order.id}
                              onClick={() => {
                                setConfirmOrder(order);
                                setOrderDescription(
                                  `VATAR Currency Order ${order.order_code} (${order.pack_label})`,
                                );
                              }}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {isPaidQueued ? 'Send Now' : 'Verify Receipt & Send'}
                            </Button>
                          )}

                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleManualStatus(order, 'completed')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Mark Done
                          </Button>

                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyOrderId === order.id}
                            onClick={() => void handleManualStatus(order, 'rejected')}
                          >
                            Reject
                          </Button>
                        </>
                      )}

                      {(order.status === 'completed' || order.status === 'sending') && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setActiveReceipt({
                              title: `Money Pack — ${order.pack_label}`,
                              reference: order.order_code,
                              recipient: order.lagos_life_username,
                              senders: activeSenders.map((s) => s.user),
                              totalAmount: order.in_game_amount,
                              sentAmount: order.in_game_amount,
                              status: MONEY_PACK_STATUS_LABELS[order.status],
                              timestamp: order.completed_at || order.approved_at || order.created_at,
                              priceNgn: order.total_price_ngn,
                              note: order.admin_note,
                            })
                          }
                        >
                          <Receipt className="h-3.5 w-3.5 text-brand-gold" />
                          Receipt
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Inline PIN / 2FA prompts if any pipeline job paused for code */}
                  {dispatches.some((d) => d.job?.needsTwoStep) && (
                    <div className="mt-3 space-y-2 border-t hairline-border pt-3">
                      {dispatches
                        .filter((d) => d.job?.needsTwoStep)
                        .map((d) => {
                          const key = `${order.id}:${d.senderUser}`;
                          return (
                            <div
                              key={key}
                              className="flex flex-wrap items-center gap-2 text-xs"
                            >
                              <KeyRound className="h-3.5 w-3.5 text-brand-gold" />
                              <span className="text-brand-cream">
                                @{d.senderUser} needs {d.job?.twoStepType || 'PIN/2FA'}:
                              </span>
                              <input
                                type="text"
                                value={twoStepCodes[key] || ''}
                                onChange={(e) =>
                                  setTwoStepCodes((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                placeholder="Enter PIN / 2FA"
                                className="border hairline-border bg-brand-charcoal px-2.5 py-1 text-xs text-brand-white focus:border-brand-gold focus:outline-none"
                              />
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => void handleResumeJobCode(order.id, d)}
                              >
                                Submit
                              </Button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 2B. VIP MEMBERSHIP UPGRADE REQUESTS */}
      {pendingVipRequests.length > 0 && (
        <section className="border border-brand-gold/55 bg-brand-charcoal/70 p-5">
          <div className="flex items-center gap-2">
            <Crown className="h-4 w-4 text-brand-gold" />
            <h3 className="font-heading text-sm font-semibold tracking-[0.16em] text-brand-gold uppercase">
              VIP Discount Tier Requests ({pendingVipRequests.length})
            </h3>
          </div>
          <div className="mt-3 space-y-2.5">
            {pendingVipRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-3 border hairline-border bg-brand-black/80 px-4 py-3 text-xs"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-heading tracking-[0.14em] text-brand-gold">
                      {req.request_code}
                    </span>
                    <span className="border border-brand-gold/40 bg-brand-gold/15 px-2 py-0.5 font-heading text-[10px] text-brand-gold uppercase">
                      {req.tier} ({req.discount_percent}% off)
                    </span>
                    <span className="font-semibold text-brand-white">
                      ₦{req.price_ngn.toLocaleString()}/mo
                    </span>
                  </div>
                  <p className="mt-1 text-brand-muted">
                    @{req.member_username} ({req.member_full_name}) &bull;{' '}
                    {req.status === 'payment_submitted' ? 'Receipt Sent' : 'Awaiting Payment'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busyVipId === req.id}
                    onClick={() => void handleReviewVip(req, 'approved')}
                  >
                    <Crown className="h-3.5 w-3.5" />
                    Approve 30-Day VIP
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busyVipId === req.id}
                    onClick={() => void handleReviewVip(req, 'rejected')}
                  >
                    Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. COLLAPSIBLE PAYOUT BANK & WHATSAPP SETTINGS */}
      <section className="border hairline-border bg-brand-charcoal/45">
        <button
          type="button"
          onClick={() => setShowSettings((prev) => !prev)}
          className="flex w-full cursor-pointer items-center justify-between px-5 py-4 text-left"
        >
          <span className="flex items-center gap-2 font-heading text-xs tracking-[0.18em] text-brand-cream uppercase">
            <Settings className="h-4 w-4 text-brand-gold" />
            Payout Bank, Currency Prices (1T / 500B) &amp; WhatsApp Settings
            {!settings?.account_number && (
              <span className="border border-brand-gold/50 bg-brand-gold/15 px-2 py-0.5 text-[0.6rem] text-brand-gold">
                Setup Needed
              </span>
            )}
          </span>
          {showSettings ? (
            <ChevronUp className="h-4 w-4 text-brand-muted" />
          ) : (
            <ChevronDown className="h-4 w-4 text-brand-muted" />
          )}
        </button>

        {showSettings && (
          <form
            onSubmit={(e) => void handleSaveSettings(e)}
            className="grid gap-4 border-t hairline-border p-5 sm:grid-cols-2"
          >
            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-gold uppercase">
                1T Price (₦ Naira)
              </label>
              <input
                type="number"
                min={100}
                required
                value={ratePerTrillion}
                onChange={(e) => setRatePerTrillion(e.target.value)}
                placeholder="1950"
                className="mt-1.5 w-full border border-brand-gold/45 bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-gold uppercase">
                500B Price (₦ Naira)
              </label>
              <input
                type="number"
                min={50}
                required
                value={halfTrillionRate}
                onChange={(e) => setHalfTrillionRate(e.target.value)}
                placeholder="1000"
                className="mt-1.5 w-full border border-brand-gold/45 bg-brand-black px-3 py-2 font-mono text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-cream uppercase">
                Bank Name
              </label>
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. OPay / PalmPay / GTBank"
                className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-cream uppercase">
                Account Number
              </label>
              <input
                type="text"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="10-digit account number"
                className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-cream uppercase">
                Account Name
              </label>
              <input
                type="text"
                required
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Account holder name"
                className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-cream uppercase">
                Owner WhatsApp Number (with country code)
              </label>
              <input
                type="text"
                required
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="e.g. 2348087521558"
                className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-heading text-[0.65rem] tracking-[0.18em] text-brand-cream uppercase">
                Telegram Channel Link
              </label>
              <input
                type="url"
                value={telegramUrl}
                onChange={(e) => setTelegramUrl(e.target.value)}
                placeholder="https://t.me/VatarLifeStyleBySoft"
                className="mt-1.5 w-full border hairline-border bg-brand-black px-3 py-2 text-sm text-brand-white focus:border-brand-gold focus:outline-none"
              />
            </div>

            <div className="flex items-end justify-between gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 font-body text-sm text-brand-cream">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                  className="h-4 w-4 accent-brand-gold"
                />
                Accepting Money Pack Orders
              </label>

              <Button type="submit" variant="primary" size="sm" disabled={savingSettings}>
                {savingSettings ? 'Saving...' : 'Save Settings'}
              </Button>
            </div>
          </form>
        )}
      </section>
      <TransferReceiptModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
      />
    </div>
  );
}
