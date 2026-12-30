/**
 * Where AOTM lives: read once from this site's config.json (so a test rig or another
 * deployment changes it without a new build), with AOTM's production values as defaults.
 */
export interface Config {
  /** The OIDC issuer (Zitadel). */
  issuer: string;
  /** The OIDC client the extension signs in with (AOTM's own application by default). */
  clientId: string;
  /** AOTM's API base, ending in /api. */
  api: string;
  /** AOTM's web app (links to sheets). */
  web: string;
  /** Where the systems' rules.json live (`<templates>/<game>/rules.json`). */
  templates: string;
  /** Test stacks only: no sign-in; calls name the user in X-Dev-User (AOTM_AUTH_DISABLED). */
  auth: { disabled: boolean; devUser?: string };
}

export const DEFAULTS: Config = {
  issuer: 'https://auth.fantasymaps.org',
  clientId: '336784454796257311',
  api: 'https://aotm-api.fantasymaps.org/api',
  web: 'https://agents.ofthemultiverse.org',
  templates: 'https://agents.ofthemultiverse.org/assets/templates',
  auth: { disabled: false },
};

const trim = (s: unknown, d: string) => (typeof s === 'string' && /^https?:\/\//.test(s) ? s.replace(/\/+$/, '') : d);

/** A config from parsed JSON: only known keys, only http(s) addresses. */
export function parseConfig(j: any): Config {
  return {
    issuer: trim(j?.issuer, DEFAULTS.issuer),
    clientId: typeof j?.clientId === 'string' && /^[A-Za-z0-9._@-]{1,128}$/.test(j.clientId) ? j.clientId : DEFAULTS.clientId,
    api: trim(j?.api, DEFAULTS.api),
    web: trim(j?.web, DEFAULTS.web),
    templates: trim(j?.templates, DEFAULTS.templates),
    auth: {
      disabled: j?.auth?.disabled === true,
      ...(typeof j?.auth?.devUser === 'string' ? { devUser: j.auth.devUser } : {}),
    },
  };
}

let loading: Promise<Config> | null = null;

export function config(): Promise<Config> {
  if (!loading) {
    loading = fetch(new URL('config.json', document.baseURI).toString(), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then(parseConfig);
  }
  return loading;
}
