/**
 * The sign-in window's return page (auth.ts windowSignIn): hands the code to the extension's
 * page that opened the window, on this same origin only, and closes.
 */
import { CALLBACK_MESSAGE } from './auth';

const q = new URLSearchParams(location.search);
const msg = { type: CALLBACK_MESSAGE, state: q.get('state'), code: q.get('code'), error: q.get('error_description') || q.get('error') };
const out = document.getElementById('app')!;
try {
  if (!window.opener) throw new Error('no opener');
  window.opener.postMessage(msg, location.origin);
  out.textContent = 'Signed in. You can close this window.';
  setTimeout(() => window.close(), 300);
} catch {
  out.textContent = 'This window lost the page that opened it. Close it and sign in with a code instead.';
}
