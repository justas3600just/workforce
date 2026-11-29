// PWA: service worker, atnaujinimai, diegimo kvietimas, push pranešimai, ženkliukas.
import { db, config } from './api.js';
import { toast, platform, isStandalone } from './ui.js';

let deferredPrompt = null;
const installListeners = new Set();
export const onInstallAvailability = (fn) => { installListeners.add(fn); fn(Boolean(deferredPrompt)); return () => installListeners.delete(fn); };
const emitInstall = () => installListeners.forEach((fn) => fn(Boolean(deferredPrompt)));

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // rodome savo mygtuką diegimo puslapyje
  deferredPrompt = e;
  emitInstall();
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  emitInstall();
  toast('WORKFORCE įdiegta. Ją rasite pradžios ekrane.');
});

export const canPromptInstall = () => Boolean(deferredPrompt);
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  emitInstall();
  return outcome; // 'accepted' | 'dismissed'
}

export async function registerSW(onNavigate) {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    let userRequestedUpdate = false;
    const offerUpdate = (worker) => {
      toast('Yra nauja programėlės versija.', {
        action: 'Atnaujinti', timeout: 0,
        onAction: () => { userRequestedUpdate = true; worker.postMessage({ type: 'SKIP_WAITING' }); },
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w);
      });
    });
    // Perkraunama tik vartotojui paspaudus „Atnaujinti“ (ne pirmo apsilankymo metu, kai SW perima puslapį)
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !userRequestedUpdate) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'NAVIGATE' && onNavigate) onNavigate(e.data.url);
      if (e.data?.type === 'PUSH_RESUBSCRIBE') resubscribeIfEnabled();
    });
    // Tikrinti atnaujinimus grįžus į programėlę (ilgai atidarytos PWA)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    return reg;
  } catch (e) {
    console.warn('SW registracija nepavyko', e);
    return null;
  }
}

// ---------- Push ----------
function b64ToUint8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
const ab2b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Push būsena: 'unconfigured' | 'unsupported' | 'needs-install' | 'denied' | 'default' | 'granted' */
export function pushSupport() {
  if (!config.VAPID_PUBLIC_KEY) return 'unconfigured';
  if (platform.iOS && !isStandalone()) return 'needs-install'; // iOS: tik įdiegtoje programėlėje (16.4+)
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function currentSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

export async function enablePush() {
  const state = pushSupport();
  if (state === 'unconfigured' || state === 'unsupported' || state === 'needs-install') return state;
  const perm = await Notification.requestPermission(); // tik po vartotojo paspaudimo
  if (perm !== 'granted') return perm;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(config.VAPID_PUBLIC_KEY) });
  }
  await saveSubscription(sub);
  return 'granted';
}

async function saveSubscription(sub) {
  const j = sub.toJSON();
  await db.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: j.keys?.p256dh || ab2b64(sub.getKey('p256dh')),
    p_auth: j.keys?.auth || ab2b64(sub.getKey('auth')),
    p_user_agent: navigator.userAgent,
  });
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return;
  try { await db.remove('push_subscriptions', `endpoint=eq.${encodeURIComponent(sub.endpoint)}`); } catch { /* jau pašalinta */ }
  await sub.unsubscribe();
}

/** Atsijungiant: įrenginys nebeturi gauti ankstesnio vartotojo pranešimų. */
export async function detachPushOnLogout() {
  try { await disablePush(); } catch { /* */ }
  setBadge(0);
}

export async function resubscribeIfEnabled() {
  try {
    if (pushSupport() !== 'granted') return;
    const sub = await currentSubscription();
    if (sub) await saveSubscription(sub);
  } catch { /* tyliai */ }
}

export function setBadge(n) {
  try {
    if (n > 0 && navigator.setAppBadge) navigator.setAppBadge(n);
    else if (navigator.clearAppBadge) navigator.clearAppBadge();
  } catch { /* nepalaikoma */ }
}
