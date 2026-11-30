import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { BellRing, Loader2, MessageSquare, Send, ShieldAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { markOrderChatRead } from '@/features/notifications/services/notificationService';
import {
  fetchOrderChatMessages,
  sendOrderChatMessage,
  subscribeToOrderChat,
} from '@/features/vendors/services/vendorService';
import type { OrderChatMessageRow } from '@/lib/supabase/database.types';
import { cn } from '@/lib/utilities/cn';

export interface OrderChatContext {
  orderId: string;
  orderTitle: string;
  counterpartyLabel: string;
  agreedPriceLabel: string;
}

interface OrderChatModalProps {
  chat: OrderChatContext | null;
  onClose: () => void;
}

export function OrderChatModal({ chat, onClose }: OrderChatModalProps) {
  const { user, profile, isAdmin } = useAuth();
  const [messages, setMessages] = useState<OrderChatMessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(0);

  const loadMessages = useCallback(
    async (markRead = false) => {
      if (!chat) return;
      const res = await fetchOrderChatMessages(chat.orderId);
      if (res.error) {
        setError(res.error);
      } else {
        setMessages(res.messages);
        if (markRead || res.messages.length > prevCountRef.current) {
          void markOrderChatRead(chat.orderId);
        }
        prevCountRef.current = res.messages.length;
      }
      setLoading(false);
    },
    [chat],
  );

  useEffect(() => {
    const win = window as unknown as { __vatarActiveChatOrderId?: string | null };
    if (!chat) {
      win.__vatarActiveChatOrderId = null;
      prevCountRef.current = 0;
      return;
    }

    win.__vatarActiveChatOrderId = chat.orderId;
    setLoading(true);
    setError(null);
    void loadMessages(true);

    const unsubscribe = subscribeToOrderChat(chat.orderId, () => {
      void loadMessages(true);
    });

    // Reliable 3.5s fallback sync while modal is open so mobile Safari / in-app WebViews
    // always receive incoming messages even if WebSockets pause
    const pollTimer = window.setInterval(() => {
      void loadMessages(false);
    }, 3500);

    return () => {
      win.__vatarActiveChatOrderId = null;
      unsubscribe();
      window.clearInterval(pollTimer);
    };
  }, [chat, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  if (!chat) return null;

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const cleanText = draft.trim();
    if (!cleanText || sending) return;

    setSending(true);
    setError(null);
    const res = await sendOrderChatMessage(chat.orderId, cleanText);
    setSending(false);

    if (res.error || !res.message) {
      setError(
        res.error ||
          'Could not send message. Make sure database migration 0015 has been executed in Supabase.',
      );
      return;
    }

    const appended: OrderChatMessageRow = {
      ...res.message,
      sender_username: profile?.username || (isAdmin ? 'admin' : 'you'),
    };

    setDraft('');
    setMessages((prev) =>
      prev.some((m) => m.id === appended.id) ? prev : [...prev, appended],
    );
    prevCountRef.current += 1;
    void loadMessages(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="In-Site Order Chat"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[82vh] max-h-[640px] w-full max-w-lg flex-col border border-brand-gold/55 bg-brand-charcoal shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b hairline-border bg-brand-black px-5 py-4">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-heading text-[0.65rem] tracking-[0.2em] text-brand-gold uppercase">
              <MessageSquare className="h-3.5 w-3.5" />
              Live Order Chat &bull; {chat.counterpartyLabel}
              <span className="ml-1 inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                LIVE
              </span>
            </p>
            <h3 className="mt-1 truncate font-heading text-base text-brand-white">
              {chat.orderTitle} ({chat.agreedPriceLabel})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-1 text-brand-muted hover:text-brand-white"
            aria-label="Close chat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Delivery & Safety Strip */}
        <div className="space-y-1 border-b hairline-border bg-brand-black/60 px-4 py-2 text-[11px] text-brand-muted">
          <div className="flex items-center gap-2 text-brand-cream/90">
            <BellRing className="h-3.5 w-3.5 shrink-0 text-brand-gold" />
            <span>
              Every message notifies {chat.counterpartyLabel} instantly via the Bell icon &amp;{' '}
              <strong className="text-brand-gold">My Orders</strong> inbox.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-brand-gold/80" />
            <span>
              Never share passwords, PINs, or 2FA codes. Visible to VATAR Admins if disputed.
            </span>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-brand-muted">
              <Loader2 className="h-4 w-4 animate-spin text-brand-gold" />
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center text-xs text-brand-muted">
              No messages yet. Type below to message {chat.counterpartyLabel} — they get a live
              alert immediately!
            </div>
          ) : (
            messages.map((m) => {
              const isMine = m.sender_id === user?.id;
              const isAdminMsg = m.sender_role === 'admin';
              return (
                <div
                  key={m.id}
                  className={cn(
                    'flex max-w-[85%] flex-col',
                    isMine ? 'ml-auto items-end' : 'mr-auto items-start',
                  )}
                >
                  <div className="mb-1 flex items-center gap-1.5 text-[10px] text-brand-muted">
                    <span className="font-semibold text-brand-cream">
                      @{m.sender_username}
                    </span>
                    <span className="uppercase text-brand-gold">({m.sender_role})</span>
                    <span>
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div
                    className={cn(
                      'border px-3.5 py-2.5 text-xs leading-relaxed break-words',
                      isAdminMsg
                        ? 'border-amber-400/60 bg-amber-950/40 text-amber-100'
                        : isMine
                          ? 'border-brand-gold/60 bg-brand-gold/15 text-brand-white'
                          : 'hairline-border bg-brand-black text-brand-cream',
                    )}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="border-t border-rose-500/40 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => void handleSend(e)}
          className="flex items-center gap-2 border-t hairline-border bg-brand-black p-3"
        >
          <input
            type="text"
            maxLength={1000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${chat.counterpartyLabel}...`}
            className="flex-1 border hairline-border bg-brand-charcoal px-3.5 py-2 text-xs text-brand-white placeholder:text-brand-muted/60 focus:border-brand-gold focus:outline-none"
          />
          <Button type="submit" variant="primary" size="sm" disabled={sending || !draft.trim()}>
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            Send
          </Button>
        </form>
      </div>
    </div>
  );
}
