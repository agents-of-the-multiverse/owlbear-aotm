/**
 * What every page of the extension starts with: Owlbear ready, the config, the sign-in, AOTM's
 * API, and Owlbear's theme as CSS variables.
 */
import OBR, { type Theme } from '@owlbear-rodeo/sdk';
import { Aotm } from './aotm';
import { Auth } from './auth';
import { config, type Config } from './config';
import { h, mount } from './ui';

export interface App {
  cfg: Config;
  auth: Auth;
  aotm: Aotm;
  role: 'GM' | 'PLAYER';
  playerId: string;
}

export function applyTheme(t: Theme): void {
  const s = document.documentElement.style;
  s.setProperty('--bg', t.background.paper);
  s.setProperty('--bg2', t.background.default);
  s.setProperty('--text', t.text.primary);
  s.setProperty('--text2', t.text.secondary);
  s.setProperty('--primary', t.primary.main);
  s.setProperty('--primary-text', t.primary.contrastText);
  document.documentElement.dataset.mode = t.mode === 'LIGHT' ? 'light' : 'dark';
}

/** Owlbear ready (or an explanation in `root` when this page was opened outside Owlbear). */
export function ready(root?: HTMLElement | null): Promise<boolean> {
  if (!OBR.isAvailable) {
    if (root) mount(root, h('p', { class: 'muted' }, 'This page is part of the AOTM extension for Owlbear Rodeo: add the extension to a room to use it.'));
    return Promise.resolve(false);
  }
  return new Promise((resolve) => OBR.onReady(() => resolve(true)));
}

export async function boot(root?: HTMLElement | null): Promise<App | null> {
  if (!(await ready(root))) return null;
  const cfg = await config();
  const auth = new Auth(cfg);
  const aotm = new Aotm(cfg.api, auth);
  try {
    applyTheme(await OBR.theme.getTheme());
    OBR.theme.onChange(applyTheme);
  } catch { /* the default colours */ }
  const [role, playerId] = await Promise.all([OBR.player.getRole(), OBR.player.getId()]);
  return { cfg, auth, aotm, role, playerId };
}

/** The address of a page of this site (for Owlbear's popovers and modals). */
export const pageUrl = (path: string) => new URL(path, document.baseURI).toString();
