export const MONEYSENDER_API_BASE = (
  import.meta.env.VITE_MONEYSENDER_API_URL || 'https://moneysender.onrender.com'
).replace(/\/+$/, '');

export const TREASURY_TOKEN_STORAGE_KEY = 'vatar_treasury_client_token';
const JOB_DESCRIPTIONS_STORAGE_KEY = 'vatar_transfer_job_descriptions_v1';
const JOB_RECIPIENTS_STORAGE_KEY = 'vatar_transfer_job_recipients_v1';
const DISMISSED_JOBS_STORAGE_KEY = 'vatar_dismissed_treasury_jobs_v1';

const RAW_HEX_ID_REGEX = /^@?[0-9a-f]{16,36}$/i;

export function saveJobRecipientLabel(
  jobId: string | undefined,
  recipientHandle: string | undefined,
): void {
  const cleanId = jobId?.trim();
  const cleanHandle = recipientHandle?.trim().replace(/^@/, '');
  if (!cleanId || !cleanHandle || RAW_HEX_ID_REGEX.test(cleanHandle)) return;
  try {
    const raw = localStorage.getItem(JOB_RECIPIENTS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[cleanId] = cleanHandle;
    const keys = Object.keys(map);
    if (keys.length > 300) {
      for (const oldKey of keys.slice(0, keys.length - 300)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(JOB_RECIPIENTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getJobRecipientLabel(jobId: string | undefined): string | null {
  if (!jobId) return null;
  try {
    const raw = localStorage.getItem(JOB_RECIPIENTS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[jobId] || null;
  } catch {
    return null;
  }
}

/**
 * Resolves a human-readable recipient display string (e.g. `@Sergey_Brin` or `ELite (@Sergey_Brin)`)
 * instead of raw 20-char LagosLife internal hex IDs like `d1134fdc8aa2474ea5da`.
 */
export function formatJobRecipient(
  job: Pick<TreasuryJob, 'id' | 'target' | 'targetLabel' | 'note'>,
  orderUsernameByCode?: Record<string, string>,
): string {
  const rawLabel = (job.targetLabel || '').trim();
  if (rawLabel && !RAW_HEX_ID_REGEX.test(rawLabel)) {
    return rawLabel.startsWith('@') ? rawLabel : `@${rawLabel}`;
  }

  const savedHandle = getJobRecipientLabel(job.id);
  if (savedHandle) {
    return `@${savedHandle.replace(/^@/, '')}`;
  }

  if (orderUsernameByCode) {
    const noteText = `${job.note || ''} ${getJobDescription(job) || ''}`;
    const codeMatch = /\b(VTR-[A-Z0-9]{4,10})\b/i.exec(noteText);
    if (codeMatch) {
      const matchedUser = orderUsernameByCode[codeMatch[1].toUpperCase()];
      if (matchedUser) {
        return `@${matchedUser.replace(/^@/, '')}`;
      }
    }
  }

  const rawTarget = (job.target || '').trim().replace(/^@/, '');
  if (!rawTarget) return '@recipient';
  if (RAW_HEX_ID_REGEX.test(rawTarget)) {
    return `Player (${rawTarget.slice(0, 6)}…)`;
  }
  return `@${rawTarget}`;
}

export function formatJobReceiptReference(
  job: Pick<TreasuryJob, 'id' | 'receiptId'>,
): string {
  if (job.receiptId && job.receiptId.trim()) {
    return job.receiptId.trim().toUpperCase();
  }
  const clean = (job.id || '')
    .replace(/^(client_tx_|tx_|job_|spray_|batch_)/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();
  return `TRS-${(clean.slice(-6) || 'RECEIPT')}`;
}

export function loadDismissedJobIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_JOBS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

export function dismissTreasuryJobIds(jobIds: string[]): Set<string> {
  const existing = loadDismissedJobIds();
  for (const id of jobIds) {
    if (id && id.trim()) {
      existing.add(id.trim());
    }
  }
  const trimmed = Array.from(existing).slice(-500);
  try {
    localStorage.setItem(DISMISSED_JOBS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return new Set(trimmed);
}

export function saveJobDescription(jobId: string | undefined, description: string | undefined): void {
  const cleanId = jobId?.trim();
  const cleanDesc = description?.trim();
  if (!cleanId || !cleanDesc) return;
  try {
    const raw = localStorage.getItem(JOB_DESCRIPTIONS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[cleanId] = cleanDesc;
    const keys = Object.keys(map);
    if (keys.length > 250) {
      for (const oldKey of keys.slice(0, keys.length - 250)) {
        delete map[oldKey];
      }
    }
    localStorage.setItem(JOB_DESCRIPTIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getJobDescription(job: Pick<TreasuryJob, 'id' | 'note'>): string | null {
  if (job.note && job.note.trim()) return job.note.trim();
  if (!job.id) return null;
  try {
    const raw = localStorage.getItem(JOB_DESCRIPTIONS_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[job.id] || null;
  } catch {
    return null;
  }
}

export interface TreasuryAccount {
  uid?: string;
  user: string;
  name: string;
  money: number;
}

export interface TreasuryJob {
  id: string;
  receiptId?: string;
  type: 'single' | 'batch' | 'BATCH' | 'spray' | 'SPRAY';
  sender?: string;
  target?: string;
  targetLabel?: string;
  note?: string | null;
  total: number;
  remaining: number;
  chunkSize?: number;
  totalTxs?: number;
  txCount?: number;
  status: 'RUNNING' | 'SCHEDULED' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | string;
  scheduledTimestamp?: number | null;
  needsTwoStep?: boolean;
  twoStepType?: 'pin' | '2fa' | string;
  logs?: string[];
}

export interface TreasuryLoginResult {
  token?: string;
  account?: TreasuryAccount;
  twoFactor?: boolean;
  twoFactorRequired?: boolean;
  challenge?: string;
  method?: string;
  to?: string;
  error?: string;
}

export function parseNairaAmount(raw: string | number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.floor(raw) : 0;
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[₦,\s]/g, '');
  if (!cleaned) return 0;
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmbtq]?)$/);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const mult: Record<string, number> = {
    '': 1,
    k: 1e3,
    m: 1e6,
    b: 1e9,
    t: 1e12,
    q: 1e15,
  };
  return Math.floor(num * (mult[match[2]] ?? 1));
}

export function formatNaira(val: number | string | null | undefined): string {
  const n = Number(val || 0);
  if (!Number.isFinite(n)) return '₦0';
  if (n >= 1e15) return `₦${(n / 1e15).toFixed(2).replace(/\.00$/, '')}Q`;
  if (n >= 1e12) return `₦${(n / 1e12).toFixed(2).replace(/\.00$/, '')}T`;
  if (n >= 1e9) return `₦${(n / 1e9).toFixed(2).replace(/\.00$/, '')}B`;
  if (n >= 1e6) return `₦${(n / 1e6).toFixed(2).replace(/\.00$/, '')}M`;
  return `₦${Math.floor(n).toLocaleString()}`;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers['x-client-token'] = token;
  }
  const res = await fetch(`${MONEYSENDER_API_BASE}${path}`, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

export function loginLagosLife(username: string, password: string) {
  return requestJson<TreasuryLoginResult>('/api/client/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function verifyLagosLife2FA(challenge: string, code: string) {
  return requestJson<TreasuryLoginResult>('/api/client/2fa', {
    method: 'POST',
    body: JSON.stringify({ challenge, code }),
  });
}

export function resendLagosLife2FA(challenge: string) {
  return requestJson<{ ok?: boolean }>('/api/client/2fa/resend', {
    method: 'POST',
    body: JSON.stringify({ challenge }),
  });
}

export function importLagosLifeCookie(cookie: string) {
  return requestJson<TreasuryLoginResult>('/api/client/import-cookie', {
    method: 'POST',
    body: JSON.stringify({ cookie }),
  });
}

export function fetchTreasuryStatus(token: string) {
  return requestJson<{ account: TreasuryAccount; jobs: TreasuryJob[] }>(
    '/api/client/status',
    { method: 'GET' },
    token,
  );
}

export function logoutTreasury(token: string) {
  return requestJson<{ ok?: boolean }>('/api/client/logout', { method: 'POST' }, token);
}

export async function sendSingleTransfer(
  token: string,
  payload: {
    to: string;
    amount: number;
    note?: string;
    scheduledAt?: string;
    pin?: string;
    twoStepCode?: string;
  },
) {
  const res = await requestJson<{ success?: boolean; job?: TreasuryJob }>(
    '/api/client/send',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
  if (res.ok && res.data.job?.id && payload.to) {
    saveJobRecipientLabel(res.data.job.id, payload.to);
  }
  return res;
}

export function sendBatchTransfer(
  token: string,
  payload: {
    recipients: string[];
    amountPerUser: number;
    note?: string;
    scheduledAt?: string;
    pin?: string;
    twoStepCode?: string;
  },
) {
  return requestJson<{ success?: boolean; job?: TreasuryJob }>(
    '/api/client/batch',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function startScheduledTransferNow(token: string, jobId: string) {
  return requestJson<{ success?: boolean }>(
    '/api/client/start-now',
    {
      method: 'POST',
      body: JSON.stringify({ jobId }),
    },
    token,
  );
}

export function submitTransferTwoStep(
  token: string,
  jobId: string,
  code: string,
  twoStepType?: 'pin' | '2fa' | string,
) {
  const isPin = twoStepType === 'pin';
  const payload = isPin
    ? { jobId, pin: code }
    : { jobId, twoStepCode: code, code };
  return requestJson<{ success?: boolean; job?: TreasuryJob }>(
    '/api/client/resume',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function stopTransferJob(token: string, jobId: string) {
  return requestJson<{ success?: boolean }>(
    '/api/client/stop',
    {
      method: 'POST',
      body: JSON.stringify({ jobId }),
    },
    token,
  );
}

export interface LivePartyEvent {
  code?: string;
  title: string;
  isLiveNow?: boolean;
  minsUntil?: number;
  partyKind: 'house' | 'venue';
  place?: string;
  placeLabel?: string;
  placeEmoji?: string;
  host?: { username?: string };
  cohost?: { username?: string };
}

export interface ScannedPartyGuest {
  id: string;
  username: string;
}

export function detectLivePartyEvents(token: string) {
  return requestJson<{
    events?: LivePartyEvent[];
    activeHomes?: { username: string }[];
    partyHost?: string;
    venue?: string;
  }>('/api/client/detect-party', { method: 'GET' }, token);
}

export function scanPartyGuests(
  token: string,
  payload: {
    partyKind: 'house' | 'venue';
    hostOrVenue: string;
    target?: string;
    eventCode?: string | null;
  },
) {
  return requestJson<{
    guests?: ScannedPartyGuest[];
    hostLabel?: string;
    roomAccess?: number;
  }>(
    '/api/client/spray/scan-guests',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}

export function startPartySpray(
  token: string,
  payload: {
    partyKind: 'house' | 'venue';
    hostOrVenue: string;
    target?: string;
    targets?: ScannedPartyGuest[];
    pastedUsernames?: string[];
    skipIfNotInParty?: boolean;
    bulkMode?: 'rotate' | 'sequential';
    stackAmount: number;
    stackId: string;
    count: number;
    delayMs: number;
    pin?: string;
    eventCode?: string | null;
  },
) {
  return requestJson<{
    success?: boolean;
    job?: TreasuryJob;
    queued?: unknown[];
    skipped?: unknown[];
  }>(
    '/api/client/spray',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    token,
  );
}
