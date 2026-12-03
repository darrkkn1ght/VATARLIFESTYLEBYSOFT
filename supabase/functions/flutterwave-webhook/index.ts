// Supabase Edge Function: flutterwave-webhook
// Receives async Flutterwave webhook notifications (Bank Transfers, USSD, Cards),
// verifies `verif-hash`, and invokes `public.verify_flutterwave_payment(p_tx_ref, p_transaction_id)`
// using the Supabase service_role client.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ ok: true, service: 'vatar-flutterwave-webhook' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const expectedHash = Deno.env.get('FLW_WEBHOOK_HASH') ?? '';
  const signature = req.headers.get('verif-hash') ?? '';

  if (expectedHash && signature !== expectedHash) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const payload = await req.json();
    const data = payload?.data ?? payload;
    const status = String(data?.status ?? '').toLowerCase();
    const txRef = String(data?.tx_ref ?? data?.txRef ?? '');
    const txId = String(data?.id ?? '');

    if (status !== 'successful' || !txRef || !txId) {
      return new Response(JSON.stringify({ received: true, ignored: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceKey);

    const { data: result, error } = await supabase.rpc('verify_flutterwave_payment', {
      p_tx_ref: txRef,
      p_transaction_id: txId,
    });

    if (error) {
      return new Response(JSON.stringify({ ok: false, error: error.message }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ ok: true, result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'Server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }
});
