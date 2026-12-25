import {
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from '@azure/msal-browser';
import { effectiveTenant, GRAPH_SCOPES, loadConfig, redirectUri } from '../config';

// Authorization-code flow with PKCE for a public SPA client: no client secret exists.
// Tokens stay in the browser's MSAL cache; the app never sends them anywhere except Microsoft.

let pca: PublicClientApplication | null = null;
let pcaKey = '';

export class AuthError extends Error {
  constructor(public code: 'not-configured' | 'signed-out' | 'interaction' | 'failed', message: string) {
    super(message);
  }
}

// Development-only hook so automated tests can exercise sync without a Microsoft tenant.
const devToken = () => (import.meta.env.DEV ? localStorage.getItem('lentyna.devToken') : null);

async function client(): Promise<PublicClientApplication> {
  const cfg = loadConfig();
  if (!cfg.clientId) throw new AuthError('not-configured', 'Nenurodytas „Microsoft“ programos (kliento) ID.');
  const tenant = effectiveTenant(cfg);
  const key = `${cfg.clientId}|${tenant}`;
  if (pca && pcaKey === key) return pca;
  const app = new PublicClientApplication({
    auth: {
      clientId: cfg.clientId,
      authority: `https://login.microsoftonline.com/${tenant}`,
      redirectUri: redirectUri(),
      postLogoutRedirectUri: redirectUri(),
      navigateToLoginRequestUrl: false,
    },
    cache: { cacheLocation: 'localStorage' },
  });
  await app.initialize();
  pca = app;
  pcaKey = key;
  return app;
}

function pickAccount(app: PublicClientApplication): AccountInfo | null {
  return app.getActiveAccount() || app.getAllAccounts()[0] || null;
}

/** Must run once at start-up: completes a redirect sign-in if one is in progress. */
export async function initAuth(): Promise<AccountInfo | null> {
  if (devToken()) return { username: 'testas@example.com', name: 'Testas' } as AccountInfo;
  if (!loadConfig().clientId) return null;
  const app = await client();
  const res = await app.handleRedirectPromise();
  if (res?.account) app.setActiveAccount(res.account);
  const acc = pickAccount(app);
  if (acc) app.setActiveAccount(acc);
  return acc;
}

export async function signIn(): Promise<void> {
  const app = await client();
  await app.loginRedirect({ scopes: GRAPH_SCOPES, prompt: 'select_account' });
}

export async function signOut(): Promise<void> {
  if (!loadConfig().clientId) return;
  const app = await client();
  const account = pickAccount(app);
  await app.logoutRedirect({ account: account || undefined });
}

export async function getToken(interactive = false): Promise<string> {
  const dt = devToken();
  if (dt) return dt;
  const app = await client();
  const account = pickAccount(app);
  if (!account) throw new AuthError('signed-out', 'Neprisijungta prie „Microsoft“ paskyros.');
  try {
    const r = await app.acquireTokenSilent({ scopes: GRAPH_SCOPES, account });
    return r.accessToken;
  } catch (e) {
    if (e instanceof InteractionRequiredAuthError) {
      if (interactive) {
        await app.acquireTokenRedirect({ scopes: GRAPH_SCOPES, account });
      }
      throw new AuthError('interaction', 'Reikia iš naujo prisijungti prie „Microsoft“ paskyros.');
    }
    throw new AuthError('failed', (e as Error).message || 'Nepavyko gauti prieigos rakto.');
  }
}

/** Translates common Microsoft sign-in failures into actionable Lithuanian messages. */
export function explainAuthError(e: unknown): string {
  const msg = String((e as Error)?.message || e);
  if (/AADSTS65001|AADSTS90094|consent|admin approval/i.test(msg))
    return 'Organizacija neleidžia svečiui pačiam suteikti programai leidimo („Need admin approval“). Paprašykite aplanko savininko organizacijos administratoriaus patvirtinti programą arba naudokite katalogo importą.';
  if (/AADSTS50020|AADSTS90072|does not exist in tenant/i.test(msg))
    return 'Ši paskyra nėra aplanko savininko organizacijos svečias. Tikėtina, kad aplankas bendrintas vienkartiniu kodu – tuomet „Microsoft Graph“ prieiga negalima; naudokite katalogo importą.';
  if (/AADSTS700016|AADSTS500011|unauthorized_client/i.test(msg))
    return 'Programos (kliento) ID nerastas arba programa neregistruota kaip „multitenant“. Patikrinkite registraciją „Microsoft Entra“.';
  if (/AADSTS50011|redirect/i.test(msg))
    return `Neteisingas nukreipimo adresas. „Microsoft Entra“ registracijoje (SPA) pridėkite: ${redirectUri()}`;
  return msg;
}
