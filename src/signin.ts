/**
 * The sign-in panel (auth.ts): a code to confirm on any device, a sign-in window as a fallback,
 * and on test stacks a name.
 */
import { AuthError, type Auth } from './auth';
import { h, mount } from './ui';

export function signInPanel(root: HTMLElement, auth: Auth, onDone: () => void): void {
  let abort: AbortController | null = null;
  const status = h('p', { class: 'status', role: 'status' });

  const failed = (e: unknown) => {
    const err = e as AuthError;
    if (err?.code === 'cancelled') { start(); return; }
    start(err?.message || String(e));
  };

  const start = (error = '') => {
    abort?.abort();
    abort = null;
    if (auth.dev) {
      const input = h('input', { type: 'text', placeholder: 'tester', 'aria-label': 'Test user name', autocomplete: 'off' });
      mount(root,
        h('p', null, 'Test stack: no real sign-in. Who are you?'),
        h('form', { class: 'row', onsubmit: (ev: Event) => { ev.preventDefault(); try { auth.devSignIn(input.value); onDone(); } catch (x) { start((x as Error).message); } } },
          input, h('button', { type: 'submit', class: 'primary' }, 'Sign in')),
        error ? h('p', { class: 'error' }, error) : null);
      return;
    }
    mount(root,
      h('p', null, 'Sign in with your AOTM account to link tokens to your characters and roll from their cards.'),
      h('button', { class: 'primary wide', onclick: device }, 'Sign in with a code'),
      h('p', { class: 'small muted' }, 'You confirm a short code on AOTM\'s sign-in page, in a new tab or on your phone.'),
      h('button', { class: 'link', onclick: () => { status.textContent = 'Waiting for the sign-in window…'; auth.windowSignIn().then(onDone, failed); } }, 'Or use a sign-in window'),
      status,
      error ? h('p', { class: 'error' }, error) : null);
  };

  const device = () => {
    abort = new AbortController();
    mount(root, h('p', { class: 'muted' }, 'Asking for a code…'));
    auth.deviceSignIn(({ code, url, urlComplete }) => {
      const copy = h('button', { class: 'small', onclick: () => { void navigator.clipboard?.writeText(urlComplete).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copy it from the box'; }); } }, 'Copy link');
      mount(root,
        h('p', null, 'Open this page, sign in, and confirm the code:'),
        h('p', null, h('a', { href: urlComplete, target: '_blank', rel: 'noopener noreferrer' }, url)),
        h('div', { class: 'code', 'aria-label': 'Your code' }, code),
        h('div', { class: 'row' }, copy, h('button', { class: 'small', onclick: () => { abort?.abort(); start(); } }, 'Cancel')),
        h('input', { class: 'mono', readonly: true, value: urlComplete, 'aria-label': 'Sign-in link', onfocus: (e: Event) => (e.target as HTMLInputElement).select() }),
        h('p', { class: 'small muted' }, 'This panel signs you in by itself once the code is confirmed.'));
    }, abort.signal).then(onDone, failed);
  };

  start();
}
