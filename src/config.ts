// Runtime configuration. Nothing here is secret: an SPA client ID is a public identifier,
// and no client secret, token or sharing credential is ever stored in source code.

// The shared folder address is private and is never part of the source: it is entered once
// in Nustatymai and kept only in this browser's local storage.
export const DEFAULT_TENANT = (import.meta.env.VITE_MSAL_TENANT as string | undefined) || '';
const ENV_CLIENT_ID = (import.meta.env.VITE_MSAL_CLIENT_ID as string | undefined) || '';

/** Least-privilege delegated scope that can read files shared from another user's drive. */
export const GRAPH_SCOPES = ['Files.Read.All'];
export const GRAPH = 'https://graph.microsoft.com/v1.0';

export const USER_VOCATIVE = 'Andriau';

export interface OneDriveConfig {
  clientId: string;
  tenant: string;
  folderUrl: string;
  /** Optional original recipient-specific invitation link (…/:f:/g/personal/…). */
  shareLink: string;
  /** Optional private library server (https origin), e.g. on a Tailscale network. */
  libraryUrl: string;
}

const KEY = 'lentyna.onedrive';

export function loadConfig(): OneDriveConfig {
  let saved: Partial<OneDriveConfig> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    /* ignore */
  }
  return {
    clientId: (saved.clientId || ENV_CLIENT_ID).trim(),
    tenant: (saved.tenant || DEFAULT_TENANT).trim(),
    folderUrl: (saved.folderUrl || '').trim(),
    shareLink: (saved.shareLink || '').trim(),
    libraryUrl: (saved.libraryUrl || '').trim(),
  };
}

/**
 * Sign-in authority for guest access: the tenant that owns the folder. When not set
 * explicitly it is derived from the SharePoint host (contoso-my.sharepoint.com →
 * contoso.onmicrosoft.com).
 */
export function effectiveTenant(cfg: OneDriveConfig = loadConfig()): string {
  if (cfg.tenant) return cfg.tenant;
  for (const raw of [cfg.folderUrl, cfg.shareLink]) {
    try {
      const m = new URL(raw).host.match(/^([a-z0-9-]+?)(?:-my)?\.sharepoint\.com$/i);
      if (m) return `${m[1].toLowerCase()}.onmicrosoft.com`;
    } catch {
      /* not a URL */
    }
  }
  return 'organizations';
}

export function saveConfig(cfg: OneDriveConfig) {
  localStorage.setItem(KEY, JSON.stringify(cfg));
}

export interface ParsedFolder {
  host: string;
  /** e.g. /personal/vardas_pavarde_example_com */
  sitePath: string;
  /** Path inside the default document library, e.g. "epub". */
  folderPath: string;
  /** Plain, direct URL of the folder. */
  directUrl: string;
  serverRelative: string;
}

/** Understands both "onedrive.aspx?id=/personal/…/Documents/…" and plain folder URLs. */
export function parseFolderUrl(raw: string): ParsedFolder | null {
  try {
    const u = new URL(raw);
    let rel = u.searchParams.get('id') || '';
    if (!rel) {
      const p = decodeURIComponent(u.pathname);
      if (/\/Documents(\/|$)/i.test(p) && !p.includes('/_layouts/')) rel = p;
    }
    if (!rel) return null;
    const m = rel.match(/^(\/(?:personal|sites|teams)\/[^/]+)\/([^/]+)(?:\/(.*))?$/i);
    if (!m) return null;
    const enc = rel.split('/').map(encodeURIComponent).join('/');
    return {
      host: u.host,
      sitePath: m[1],
      folderPath: (m[3] || '').replace(/\/+$/, ''),
      directUrl: `${u.origin}${enc}`,
      serverRelative: rel,
    };
  } catch {
    return null;
  }
}

export function redirectUri(): string {
  const u = new URL('.', window.location.href);
  u.hash = '';
  u.search = '';
  return u.toString();
}
