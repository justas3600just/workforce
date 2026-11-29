// Supabase Edge Function: siunčia Web Push pranešimą, kai į `notifications` lentelę įrašoma nauja eilutė.
// Paleidžiama per Database Webhook (INSERT on public.notifications).
// Reikalingi secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PUSH_WEBHOOK_SECRET
// (SUPABASE_URL ir SUPABASE_SERVICE_ROLE_KEY Supabase suteikia automatiškai).
import webpush from 'npm:web-push@3.6.7';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SECRET = Deno.env.get('PUSH_WEBHOOK_SECRET') ?? '';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });

function safeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const given = req.headers.get('x-webhook-secret') ?? '';
  if (!SECRET || !safeEqual(given, SECRET)) return new Response('Unauthorized', { status: 401 });

  const payload = await req.json().catch(() => null);
  const n = payload?.record;
  if (payload?.type !== 'INSERT' || payload?.table !== 'notifications' || !n?.user_id) {
    return new Response(JSON.stringify({ skipped: true }), { status: 200 });
  }

  const [subsRes, unreadRes] = await Promise.all([
    rest(`push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq.${n.user_id}`),
    rest(`notifications?select=id&user_id=eq.${n.user_id}&read_at=is.null&limit=99`),
  ]);
  const subs: { id: string; endpoint: string; p256dh: string; auth: string }[] = await subsRes.json();
  const unread = ((await unreadRes.json()) as unknown[]).length;

  const body = JSON.stringify({
    title: n.title, body: n.body, url: n.url, kind: n.kind, tag: n.kind, unread,
  });

  let sent = 0;
  const gone: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
        TTL: 60 * 60 * 24, urgency: n.kind === 'attendance_changed' ? 'high' : 'normal',
      });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.id); // prenumerata nebegalioja
      else console.error('push klaida', code, (e as Error).message);
    }
  }));
  if (gone.length) await rest(`push_subscriptions?id=in.(${gone.join(',')})`, { method: 'DELETE' });

  return new Response(JSON.stringify({ sent, removed: gone.length }), { headers: { 'Content-Type': 'application/json' } });
});
