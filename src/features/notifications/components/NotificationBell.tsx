import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  ClipboardList,
  Coins,
  MessageSquare,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  fetchMyNotifications,
  fetchMyUnreadCounts,
  markNotificationRead,
  playNotificationChime,
  subscribeToUserNotifications,
} from '@/features/notifications/services/notificationService';
import type { UserNotificationRow } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function NotificationTypeIcon({ type }: { type: UserNotificationRow['type'] }) {
  switch (type) {
    case 'chat_message':
      return <MessageSquare className="h-3.5 w-3.5 text-brand-gold" />;
    case 'order_placed':
    case 'order_status':
      return <ClipboardList className="h-3.5 w-3.5 text-emerald-400" />;
    case 'money_pack':
      return <Coins className="h-3.5 w-3.5 text-brand-gold" />;
    default:
      return <ShieldCheck className="h-3.5 w-3.5 text-brand-gold" />;
  }
}

export function NotificationBell() {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toastItem, setToastItem] = useState<UserNotificationRow | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showLiveToast = useCallback((item: UserNotificationRow) => {
    const activeChatOrderId = (
      window as unknown as { __vatarActiveChatOrderId?: string | null }
    ).__vatarActiveChatOrderId;
    if (
      item.type === 'chat_message' &&
      item.order_id &&
      activeChatOrderId === item.order_id
    ) {
      return;
    }
    setToastItem(item);
    playNotificationChime();
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastItem(null);
    }, 7500);
  }, []);

  const syncAll = useCallback(async () => {
    if (!user?.id) return;

    const [notifRes, countsRes] = await Promise.all([
      fetchMyNotifications(25),
      fetchMyUnreadCounts(),
    ]);

    if (!countsRes.error) {
      setUnreadCount(countsRes.counts.unread_notifications);
    }

    if (!notifRes.error) {
      const list = notifRes.notifications;
      if (initializedRef.current) {
        // Surface a toast if fallback polling discovers a brand-new unread notification
        // that Realtime WebSocket missed (e.g. mobile Safari / Telegram WebView)
        const newestUnread = list.find(
          (n) => !n.read_at && !seenIdsRef.current.has(n.id),
        );
        if (newestUnread) {
          showLiveToast(newestUnread);
        }
      }
      for (const n of list) {
        seenIdsRef.current.add(n.id);
      }
      initializedRef.current = true;
      setNotifications(list);
    }
  }, [showLiveToast, user?.id]);

  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setNotifications([]);
      setUnreadCount(0);
      setToastItem(null);
      seenIdsRef.current.clear();
      initializedRef.current = false;
      return;
    }

    void syncAll();

    const unsubscribe = subscribeToUserNotifications(user.id, (incoming) => {
      if (!seenIdsRef.current.has(incoming.id)) {
        seenIdsRef.current.add(incoming.id);
        setNotifications((prev) => [incoming, ...prev.filter((p) => p.id !== incoming.id)].slice(0, 25));
        setUnreadCount((c) => c + 1);
        showLiveToast(incoming);
        window.dispatchEvent(new CustomEvent('vatar:notifications-updated'));
      }
    });

    const handleManualSync = () => {
      void syncAll();
    };

    const pollInterval = window.setInterval(() => {
      void syncAll();
    }, 12_000);

    window.addEventListener('vatar:notifications-updated', handleManualSync);
    return () => {
      unsubscribe();
      window.clearInterval(pollInterval);
      window.removeEventListener('vatar:notifications-updated', handleManualSync);
    };
  }, [isAuthenticated, showLiveToast, syncAll, user?.id]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  if (!isAuthenticated || !user) return null;

  const handleOpenNotification = async (item: UserNotificationRow) => {
    setOpen(false);
    setToastItem(null);
    if (!item.read_at) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read_at: new Date().toISOString() } : n)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      void markNotificationRead(item.id);
    }
    navigate(item.link_path || '/dashboard/marketplace/orders');
  };

  const handleMarkAllRead = async () => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? nowIso })));
    setUnreadCount(0);
    await markNotificationRead(null);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : 'Notifications'
        }
        className={cn(
          'relative inline-flex h-9 w-9 cursor-pointer items-center justify-center border transition-colors',
          unreadCount > 0
            ? 'border-brand-gold/70 bg-brand-gold/10 text-brand-gold hover:bg-brand-gold/20'
            : 'hairline-border bg-brand-charcoal/80 text-brand-cream hover:border-brand-gold hover:text-brand-gold',
        )}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 inline-flex h-4 min-w-4 items-center justify-center bg-brand-gold px-1 font-heading text-[10px] font-bold text-brand-black shadow">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Notification Inbox */}
      {open && (
        <div className="fixed inset-x-3 top-20 z-50 border border-brand-gold/55 bg-brand-charcoal shadow-2xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96">
          <div className="flex items-center justify-between border-b hairline-border bg-brand-black px-4 py-3">
            <div>
              <p className="font-heading text-xs font-semibold tracking-[0.18em] text-brand-gold uppercase">
                Live Notifications
              </p>
              <p className="text-[11px] text-brand-muted">
                Order chats, sales &amp; delivery updates
              </p>
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllRead()}
                  className="inline-flex cursor-pointer items-center gap-1 border hairline-border bg-brand-charcoal px-2 py-1 font-heading text-[10px] tracking-[0.14em] text-brand-cream uppercase hover:border-brand-gold hover:text-brand-gold"
                >
                  <CheckCheck className="h-3 w-3" />
                  Mark Read
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="cursor-pointer p-1 text-brand-muted hover:text-brand-white"
                aria-label="Close notifications"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-96 divide-y divide-brand-cream/10 overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-brand-muted">
                No notifications yet. Whenever a buyer or vendor messages you or places an order,
                it appears right here instantly.
              </div>
            ) : (
              notifications.map((item) => {
                const isUnread = !item.read_at;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleOpenNotification(item)}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-brand-black/65',
                      isUnread ? 'bg-brand-gold/8' : 'bg-transparent',
                    )}
                  >
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border hairline-border bg-brand-black">
                      <NotificationTypeIcon type={item.type} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={cn(
                            'truncate font-heading text-xs',
                            isUnread ? 'font-semibold text-brand-white' : 'text-brand-cream/85',
                          )}
                        >
                          {item.title}
                        </p>
                        <span className="shrink-0 text-[10px] text-brand-muted">
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>
                      {item.body && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-brand-muted">
                          {item.body}
                        </p>
                      )}
                      <span className="mt-1 inline-block font-heading text-[10px] tracking-[0.14em] text-brand-gold uppercase">
                        {item.type === 'chat_message' ? 'Tap to Reply →' : 'Open →'}
                      </span>
                    </div>
                    {isUnread && (
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-gold" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Live Incoming Toast Banner (Chat Message / New Order) */}
      {toastItem && (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-4 z-50 w-[calc(100vw-2rem)] max-w-sm border border-brand-gold bg-brand-charcoal p-4 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-brand-gold/50 bg-brand-black">
              <NotificationTypeIcon type={toastItem.type} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-heading text-xs font-semibold tracking-[0.12em] text-brand-gold uppercase">
                {toastItem.title}
              </p>
              {toastItem.body && (
                <p className="mt-1 line-clamp-2 text-xs text-brand-cream">
                  {toastItem.body}
                </p>
              )}
              <div className="mt-2.5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleOpenNotification(toastItem)}
                  className="cursor-pointer bg-brand-gold px-3 py-1 font-heading text-[10px] font-semibold tracking-[0.16em] text-brand-black uppercase hover:bg-brand-cream"
                >
                  {toastItem.type === 'chat_message' ? 'Open Chat & Reply' : 'View Now'}
                </button>
                <button
                  type="button"
                  onClick={() => setToastItem(null)}
                  className="cursor-pointer font-heading text-[10px] tracking-[0.14em] text-brand-muted uppercase hover:text-brand-white"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setToastItem(null)}
              className="cursor-pointer text-brand-muted hover:text-brand-white"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
