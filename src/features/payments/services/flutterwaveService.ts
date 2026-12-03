import { supabase } from '@/lib/supabase/client';

export const DEFAULT_FLUTTERWAVE_PUBLIC_KEY =
  import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY ||
  'FLWPUBK-5ffeabe42dcfaf007294095142cb164f-X';

interface FlutterwaveCallbackPayload {
  status?: string;
  transaction_id?: number | string;
  tx_ref?: string;
}

interface FlutterwaveCheckoutOptions {
  public_key: string;
  tx_ref: string;
  amount: number;
  currency: 'NGN';
  payment_options: string;
  customer: {
    email: string;
    name: string;
  };
  customizations: {
    title: string;
    description: string;
  };
  callback: (response: FlutterwaveCallbackPayload) => void;
  onclose: () => void;
}

interface FlutterwaveModalHandle {
  close?: () => void;
}

declare global {
  interface Window {
    FlutterwaveCheckout?: (options: FlutterwaveCheckoutOptions) => FlutterwaveModalHandle;
  }
}

let scriptPromise: Promise<boolean> | null = null;

export function loadFlutterwaveScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (typeof window.FlutterwaveCheckout === 'function') {
    return Promise.resolve(true);
  }
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.flutterwave.com/v3.js"]',
    );
    if (existing) {
      existing.addEventListener('load', () =>
        resolve(typeof window.FlutterwaveCheckout === 'function'),
      );
      existing.addEventListener('error', () => {
        scriptPromise = null;
        resolve(false);
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.flutterwave.com/v3.js';
    script.async = true;
    script.onload = () => resolve(typeof window.FlutterwaveCheckout === 'function');
    script.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export function calculateGatewayPayableNgn(
  baseAmountNgn: number,
  passGatewayFee = true,
): { payableNgn: number; feeNgn: number } {
  const cleanBase = Math.max(0, Math.round(baseAmountNgn));
  if (!passGatewayFee || cleanBase <= 0) {
    return { payableNgn: cleanBase, feeNgn: 0 };
  }
  const payableNgn = Math.ceil(cleanBase / (1 - 0.014));
  return {
    payableNgn,
    feeNgn: Math.max(0, payableNgn - cleanBase),
  };
}

export async function openFlutterwaveInlineCheckout(params: {
  publicKey?: string | null;
  txRef: string;
  amountNgn: number;
  customerEmail: string;
  customerName: string;
  title: string;
  description: string;
  onVerified: (result: {
    txRef: string;
    transactionId: string;
    queuePosition?: number;
  }) => void;
  onClosedWithoutPay?: () => void;
  onError: (message: string) => void;
}): Promise<void> {
  const ready = await loadFlutterwaveScript();
  if (!ready || typeof window.FlutterwaveCheckout !== 'function') {
    params.onError(
      'Could not load Flutterwave secure checkout. Check your internet connection and try again.',
    );
    return;
  }

  const pubKey = (params.publicKey || DEFAULT_FLUTTERWAVE_PUBLIC_KEY).trim();
  if (!pubKey) {
    params.onError('Flutterwave Public Key is not configured.');
    return;
  }

  let completed = false;
  let modalHandle: FlutterwaveModalHandle | undefined;

  modalHandle = window.FlutterwaveCheckout({
    public_key: pubKey,
    tx_ref: params.txRef,
    amount: Math.round(params.amountNgn),
    currency: 'NGN',
    payment_options: 'banktransfer,card,ussd,account,opay',
    customer: {
      email: params.customerEmail || 'member@vatarlifestyle.com',
      name: params.customerName || 'VATAR Member',
    },
    customizations: {
      title: params.title,
      description: params.description,
    },
    callback: (response) => {
      const txId = String(response?.transaction_id ?? '');
      const status = String(response?.status ?? '').toLowerCase();
      if (!txId || (status && status !== 'successful' && status !== 'completed')) {
        params.onError(
          `Payment was not completed (${response?.status ?? 'cancelled'}).`,
        );
        return;
      }
      completed = true;
      try {
        modalHandle?.close?.();
      } catch {
        // Ignore modal close error
      }
      void verifyFlutterwavePaymentServerSide(params.txRef, txId).then((res) => {
        if (res.error) {
          params.onError(res.error);
        } else {
          params.onVerified({
            txRef: params.txRef,
            transactionId: txId,
            queuePosition: res.queuePosition,
          });
        }
      });
    },
    onclose: () => {
      if (!completed) {
        params.onClosedWithoutPay?.();
      }
    },
  });
}

export async function verifyFlutterwavePaymentServerSide(
  txRef: string,
  transactionId: string,
): Promise<{ ok: boolean; queuePosition?: number; error: string | null }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await supabase.rpc('verify_flutterwave_payment', {
    p_tx_ref: txRef,
    p_transaction_id: transactionId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  const resultObj = (data ?? {}) as { queue_position?: number };
  return {
    ok: true,
    queuePosition:
      typeof resultObj.queue_position === 'number'
        ? resultObj.queue_position
        : undefined,
    error: null,
  };
}
