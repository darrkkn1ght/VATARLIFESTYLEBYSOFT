import { supabase } from '@/lib/supabase/client';
import type {
  OrderChatSummaryRow,
  UnreadCountsSummary,
  UserNotificationRow,
} from '@/lib/supabase/database.types';

const DEFAULT_COUNTS: UnreadCountsSummary = {
  unread_notifications: 0,
  unread_order_chats: 0,
  unread_purchase_chats: 0,
  unread_sales_chats: 0,
};

export function emitNotificationsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vatar:notifications-updated'));
  }
}

/**
 * Plays a gentle luxury two-note chime using Web Audio API when a live chat or order arrives.
 * Silently no-ops if browser autoplay policy hasn't unlocked audio yet.
 */
export function playNotificationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.06, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(587.33, 0, 0.14); // D5
    playTone(880.0, 0.11, 0.22); // A5

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio context restrictions
  }
}

export async function fetchMyNotifications(limit = 25): Promise<{
  notifications: UserNotificationRow[];
  error: string | null;
}> {
  if (!supabase) return { notifications: [], error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('get_my_notifications', { p_limit: limit });
  if (error) return { notifications: [], error: error.message };
  return {
    notifications: Array.isArray(data) ? data : [],
    error: null,
  };
}

export async function fetchMyUnreadCounts(): Promise<{
  counts: UnreadCountsSummary;
  error: string | null;
}> {
  if (!supabase) return { counts: DEFAULT_COUNTS, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('get_my_unread_counts');
  if (error || !data) {
    return { counts: DEFAULT_COUNTS, error: error?.message ?? null };
  }
  return {
    counts: {
      unread_notifications: Number(data.unread_notifications ?? 0),
      unread_order_chats: Number(data.unread_order_chats ?? 0),
      unread_purchase_chats: Number(data.unread_purchase_chats ?? 0),
      unread_sales_chats: Number(data.unread_sales_chats ?? 0),
    },
    error: null,
  };
}

export async function fetchMyOrderChatSummaries(): Promise<{
  summaries: Record<string, OrderChatSummaryRow>;
  error: string | null;
}> {
  if (!supabase) return { summaries: {}, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('get_my_order_chat_summaries');
  if (error) return { summaries: {}, error: error.message };

  const map: Record<string, OrderChatSummaryRow> = {};
  for (const row of data ?? []) {
    map[row.order_id] = {
      ...row,
      unread_count: Number(row.unread_count ?? 0),
      total_messages: Number(row.total_messages ?? 0),
    };
  }
  return { summaries: map, error: null };
}

export async function markNotificationRead(notificationId?: string | null): Promise<void> {
  if (!supabase) return;
  await supabase.rpc('mark_notification_read', {
    p_notification_id: notificationId ?? null,
  });
  emitNotificationsUpdated();
}

export async function markOrderChatRead(orderId: string): Promise<void> {
  if (!supabase || !orderId) return;
  await supabase.rpc('mark_order_chat_read', {
    p_order_id: orderId,
  });
  emitNotificationsUpdated();
}

/**
 * Subscribes to live `user_notifications` INSERT rows for the signed-in user.
 */
export function subscribeToUserNotifications(
  userId: string,
  onInsert: (notification: UserNotificationRow) => void,
): () => void {
  const client = supabase;
  if (!client || !userId) return () => {};

  const channelName = `vatar:user-notifications:${userId}:${Math.random().toString(36).slice(2, 7)}`;
  const channel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'user_notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const raw = payload.new as Partial<UserNotificationRow> | undefined;
        if (raw && raw.id && raw.title) {
          onInsert({
            id: String(raw.id),
            type: (raw.type as UserNotificationRow['type']) ?? 'system',
            title: String(raw.title),
            body: String(raw.body ?? ''),
            link_path: String(raw.link_path ?? '/dashboard'),
            order_id: raw.order_id ? String(raw.order_id) : null,
            listing_id: raw.listing_id ? String(raw.listing_id) : null,
            read_at: raw.read_at ? String(raw.read_at) : null,
            created_at: String(raw.created_at ?? new Date().toISOString()),
          });
        }
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
