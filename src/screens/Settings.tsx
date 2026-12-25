import { ChevronDown, Copy, Download, FileUp, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import exportScript from '../../tools/export-catalog.js?raw';
import libraryScript from '../../tools/export-library.js?raw';
import coversScript from '../../tools/export-covers.js?raw';
import { clearCoverCache } from '../components/Cover';
import { PrimaryButton, ScreenHeader, secondaryBtn } from '../components/ui';
import { effectiveTenant, loadConfig, redirectUri, saveConfig } from '../config';
import { explainAuthError, signIn, signOut } from '../lib/auth';
import { importCatalog } from '../lib/catalog';
import { clearBookFiles, wipeEverything } from '../lib/db';
import { libraryDirect, libraryOrigin, syncFromLibrary } from '../lib/library';
import { runMetadataQueue, syncLibrary } from '../lib/sync';
import { booksCount, formatAgo, formatSize } from '../lib/util';
import { installPrompt } from '../main';
import { useStore } from '../store';
import type { ThemePref } from '../types';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-7">
      <h2 className="mb-2.5 px-1 text-[11px] font-medium tracking-[0.18em] text-gold uppercase">{title}</h2>
      <div className="rounded-3xl border border-line bg-surface p-5">{children}</div>
    </section>
  );
}

function Field({ label, value, onChange, placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string }) {
  return (
    <label className="mt-4 block first:mt-0">
      <span className="text-[13px] font-medium">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className="mt-1.5 h-11 w-full rounded-xl border border-line bg-bg px-3.5 text-[14px] outline-none focus:border-gold"
      />
      {hint && <span className="mt-1 block text-xs leading-relaxed text-muted">{hint}</span>}
    </label>
  );
}

function Disclosure({ title, children, open: initial = false }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="mt-4 border-t border-line pt-3">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between py-1 text-left text-[14px] font-medium">
        {title}
        <ChevronDown size={18} className={`text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="anim-fade pt-2 text-[13.5px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

const THEMES: Array<[ThemePref, string]> = [
  ['system', 'Sistemos'],
  ['light', 'Šviesi'],
  ['dark', 'Tamsi'],
];

export function Settings() {
  const account = useStore((s) => s.account);
  const sync = useStore((s) => s.sync);
  const books = useStore((s) => s.books);
  const prefs = useStore((s) => s.prefs);
  const offlineCount = useStore((s) => s.offlineIds.size);
  const { setPrefs, showToast } = useStore.getState();
  const [cfg, setCfg] = useState(loadConfig);
  const [busy, setBusy] = useState(false);
  const [usage, setUsage] = useState<number | null>(null);
  const [canInstall, setCanInstall] = useState(!!installPrompt.event);
  const importRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(cfg) !== JSON.stringify(loadConfig());
  const graphCount = books.filter((b) => b.source === 'graph').length;
  const catalogCount = books.length - graphCount;
  const errorCount = books.filter((b) => b.meta === 'error').length;

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ?? null));
    const on = () => setCanInstall(!!installPrompt.event);
    window.addEventListener('lentyna-install', on);
    return () => window.removeEventListener('lentyna-install', on);
  }, [offlineCount, books.length]);

  const linked = books.filter((b) => b.libId !== undefined).length;
  const doLibrary = async () => {
    saveConfig(cfg);
    setCfg(loadConfig());
    if (!cfg.libraryUrl) return showToast('Bibliotekos serveris atjungtas');
    if (!libraryOrigin()) return showToast('Adresas turi prasidėti https://');
    setBusy(true);
    try {
      if (await libraryDirect()) {
        const r = await syncFromLibrary();
        showToast(`Susieta ${r.matched}, pridėta ${r.added}`);
      } else showToast('Adresas išsaugotas. Serveris tiesiogiai Lentynos neįleidžia – sąrašą importuokite iš failo.');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doSignIn = async () => {
    if (dirty) saveConfig(cfg);
    setBusy(true);
    try {
      await signIn();
    } catch (e) {
      showToast(explainAuthError(e));
      setBusy(false);
    }
  };

  return (
    <div className="pb-nav">
      <ScreenHeader title="Nustatymai" />
      <div className="mx-auto max-w-2xl px-5 lg:mx-0 lg:px-10">
        <Card title="Bibliotekos serveris">
          <p className="text-[14px] leading-relaxed text-muted">
            Privatus serveris su tomis pačiomis knygomis (pvz., „Tailscale“ tinkle). Per jį knygas galima skaityti be „Microsoft“ paskyros. Šiame įrenginyje turi būti įjungta „Tailscale“.
          </p>
          {linked > 0 && <p className="mt-2 text-[13px] text-muted">Susieta su serveriu: {booksCount(linked)}.</p>}
          <div className="mt-4">
            <Field label="Serverio adresas" value={cfg.libraryUrl} onChange={(v) => setCfg({ ...cfg, libraryUrl: v.trim() })} placeholder="https://…ts.net" hint="Saugomas tik šiame įrenginyje." />
          </div>
          <PrimaryButton className="mt-4 w-full" disabled={busy} onClick={doLibrary}>
            <RefreshCw size={17} className={busy ? 'anim-spin' : ''} /> Išsaugoti ir sinchronizuoti
          </PrimaryButton>
          <Disclosure title="Jei serveris neįleidžia tiesiogiai">
            <p>
              Kad knygos atsivertų pačios Lentynos skaityklėje, veiktų pastabos ir skaitymas be interneto, serverio savininkas turi prie <code className="text-ink">/api/</code> atsakymų pridėti antraštę:
            </p>
            <code className="mt-2 block rounded-lg bg-bg p-2 text-[12px] break-all text-ink">Access-Control-Allow-Origin: {window.location.origin}</code>
            <p className="mt-2">Kol jos nėra, knygos atveriamos serverio skaityklėje Lentynos lange, o sąrašas įkeliamas iš failo: serverio puslapyje paleiskite scenarijų ir gautą failą importuokite žemiau.</p>
            <button type="button" className={`${secondaryBtn} mt-3 w-full`} onClick={() => navigator.clipboard.writeText(libraryScript).then(() => showToast('Scenarijus nukopijuotas'), () => showToast('Nepavyko nukopijuoti'))}>
              <Copy size={16} /> Kopijuoti serverio scenarijų
            </button>
          </Disclosure>
        </Card>

        <Card title="OneDrive biblioteka">
          {account ? (
            <>
              <p className="text-[15px] font-medium">{account.name || account.username}</p>
              <p className="text-[13px] text-muted">{account.username}</p>
              <p className="mt-3 text-[13px] text-muted">
                {booksCount(graphCount)} iš „OneDrive“ · sinchronizuota {formatAgo(sync.lastSyncAt)}
                {sync.metaRunning && ` · ruošiami viršeliai (${sync.metaPending})`}
              </p>
              {sync.phase === 'error' && <p className="mt-3 rounded-xl bg-danger/10 p-3 text-[13px] leading-relaxed text-danger">{sync.message}</p>}
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <PrimaryButton className="sm:flex-1" disabled={sync.phase === 'syncing'} onClick={() => syncLibrary({ force: true })}>
                  <RefreshCw size={17} className={sync.phase === 'syncing' ? 'anim-spin' : ''} />
                  {sync.phase === 'syncing' ? `Sinchronizuojama… ${sync.scanned || ''}` : 'Sinchronizuoti dabar'}
                </PrimaryButton>
                <button type="button" className={`${secondaryBtn} sm:flex-1`} onClick={() => confirm('Atsijungti nuo „Microsoft“ paskyros? Vietinė biblioteka liks įrenginyje.') && signOut()}>
                  <LogOut size={17} /> Atsijungti
                </button>
              </div>
              {errorCount > 0 && (
                <button type="button" className="mt-3 text-[13px] text-muted underline" onClick={() => runMetadataQueue(true)}>
                  Pakartoti metaduomenų skaitymą ({errorCount})
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-[14px] leading-relaxed text-muted">
                Lentyna knygas skaito tiesiai iš bendrinamo „OneDrive“ aplanko per „Microsoft Graph“ (tik skaitymo teisė <code className="text-ink">Files.Read.All</code>). Failai „OneDrive“ niekada nekeičiami.
              </p>
              {sync.phase === 'error' && <p className="mt-3 rounded-xl bg-danger/10 p-3 text-[13px] leading-relaxed text-danger">{sync.message}</p>}
              <PrimaryButton className="mt-4 w-full" disabled={!cfg.clientId || !(cfg.folderUrl || cfg.shareLink) || busy} onClick={doSignIn}>
                <LogIn size={17} /> Prisijungti su „Microsoft“
              </PrimaryButton>
              {(!cfg.clientId || !(cfg.folderUrl || cfg.shareLink)) && <p className="mt-2 text-center text-xs text-muted">Pirmiausia žemiau įrašykite programos (kliento) ID ir bendrinamo aplanko adresą.</p>}
            </>
          )}

          <Disclosure title="Ryšio nustatymai" open={!account && (!cfg.clientId || !cfg.folderUrl)}>
            <Field label="Programos (kliento) ID" value={cfg.clientId} onChange={(v) => setCfg({ ...cfg, clientId: v.trim() })} placeholder="00000000-0000-0000-0000-000000000000" hint="Viešas identifikatorius iš „Microsoft Entra“ programos registracijos. Tai nėra slaptažodis." />
            <Field label="Bendrinamo aplanko adresas" value={cfg.folderUrl} onChange={(v) => setCfg({ ...cfg, folderUrl: v.trim() })} placeholder="https://…-my.sharepoint.com/personal/…" hint="Nukopijuokite adresą iš naršyklės, kai atvertas bendrinamas „OneDrive“ aplankas. Jis saugomas tik šiame įrenginyje." />
            <Field label="Aplanko savininko organizacija (nebūtina)" value={cfg.tenant} onChange={(v) => setCfg({ ...cfg, tenant: v.trim() })} placeholder={effectiveTenant({ ...cfg, tenant: '' })} hint="Palikus tuščią, nustatoma pagal aplanko adresą. Svečio prisijungimas vyksta aplanko savininko organizacijoje." />
            <Field label="Kvietimo nuoroda (nebūtina)" value={cfg.shareLink} onChange={(v) => setCfg({ ...cfg, shareLink: v.trim() })} placeholder="https://…sharepoint.com/:f:/g/personal/…" hint="Pradinė jums atsiųsta bendrinimo nuoroda iš kvietimo laiško – padeda, jei aplanko nepavyksta rasti pagal adresą." />
            {dirty && (
              <PrimaryButton
                className="mt-4 w-full"
                onClick={() => {
                  saveConfig(cfg);
                  setCfg(loadConfig());
                  showToast('Nustatymai išsaugoti');
                }}
              >
                Išsaugoti
              </PrimaryButton>
            )}
          </Disclosure>

          <Disclosure title="Kaip gauti programos ID (vienkartinė sąranka)">
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                Atverkite <span className="text-ink">entra.microsoft.com</span> → „App registrations“ → „New registration“.
              </li>
              <li>
                Pavadinimas – „Lentyna“. „Supported account types“ – <span className="text-ink">Accounts in any organizational directory (Multitenant)</span>.
              </li>
              <li>
                „Redirect URI“ – platforma <span className="text-ink">Single-page application (SPA)</span>, adresas:
                <code className="mt-1 block rounded-lg bg-bg p-2 text-[12px] break-all text-ink">{redirectUri()}</code>
              </li>
              <li>
                „API permissions“ → „Microsoft Graph“ → „Delegated“ → pridėkite <span className="text-ink">Files.Read.All</span>.
              </li>
              <li>Nukopijuokite „Application (client) ID“ ir įrašykite aukščiau. Jokio „client secret“ kurti nereikia.</li>
            </ol>
            <p className="mt-3">
              Jei prisijungiant rodoma „Need admin approval“ arba paskyra nerandama organizacijoje, aplanko savininko organizacija neleidžia svečiams naudoti programų. Tada naudokite katalogo importą žemiau – nuorodos „Atverti OneDrive“ veiks taip pat.
            </p>
          </Disclosure>
        </Card>

        <Card title="Katalogo importas (atsarginis būdas)">
          <p className="text-[14px] leading-relaxed text-muted">
            Jei „Microsoft Graph“ prieiga svečiui negalima: kompiuterio naršyklėje atverkite bendrinamą aplanką, konsolėje (F12) paleiskite eksporto scenarijų ir čia importuokite gautą failą. Kataloge – tikri failų pavadinimai ir tikslios „SharePoint“ pateiktos kiekvieno failo nuorodos. „Scenarijus su viršeliais“ užtrunka ilgiau, bet kartu paima viršelius, pavadinimus ir autorius iš pačių knygų.
          </p>
          {catalogCount > 0 && <p className="mt-2 text-[13px] text-muted">Iš katalogo įtraukta: {booksCount(catalogCount)}.</p>}
          <div className="mt-4 flex flex-col gap-3">
            <button type="button" className={`${secondaryBtn} w-full`} onClick={() => navigator.clipboard.writeText(exportScript).then(() => showToast('Scenarijus nukopijuotas'), () => showToast('Nepavyko nukopijuoti'))}>
              <Copy size={16} /> Kopijuoti scenarijų
            </button>
            <button type="button" className={`${secondaryBtn} w-full`} onClick={() => navigator.clipboard.writeText(coversScript).then(() => showToast('Scenarijus nukopijuotas'), () => showToast('Nepavyko nukopijuoti'))}>
              <Copy size={16} /> Scenarijus su viršeliais
            </button>
            <button type="button" className={`${secondaryBtn} w-full`} onClick={() => importRef.current?.click()}>
              <FileUp size={17} /> Importuoti katalogą
            </button>
          </div>
          <input
            ref={importRef}
            type="file"
            accept=".zip,.json,.csv,application/zip,application/json,text/csv"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const r = await importCatalog(f, (n, t) => showToast(`Įkeliami viršeliai: ${n} / ${t}`));
                clearCoverCache();
                showToast(`Pridėta ${r.added}, atnaujinta ${r.updated}${r.covers ? `, viršelių ${r.covers}` : ''}${r.rejected ? `, atmesta ${r.rejected}` : ''}`);
              } catch (err) {
                showToast(`Importas nepavyko: ${(err as Error).message}`);
              }
            }}
          />
        </Card>

        <Card title="Išvaizda">
          <div className="flex rounded-full bg-bg p-1">
            {THEMES.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={prefs.theme === k} onClick={() => setPrefs({ theme: k })} className={`h-10 flex-1 rounded-full text-sm transition-colors ${prefs.theme === k ? 'bg-accent font-medium text-onaccent' : 'text-muted'}`}>
                {label}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Saugykla ir privatumas">
          <label className="flex items-center justify-between gap-4">
            <span>
              <span className="block text-[15px]">Atverstas knygas laikyti įrenginyje</span>
              <span className="block text-[13px] text-muted">Jas galėsite skaityti be interneto.</span>
            </span>
            <input type="checkbox" checked={prefs.keepOffline} onChange={(e) => setPrefs({ keepOffline: e.target.checked })} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
          <p className="mt-4 text-[13px] text-muted">
            Įrenginyje: {booksCount(offlineCount)}
            {usage !== null && ` · užimta ${formatSize(usage)}`}
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              className={`${secondaryBtn} sm:flex-1`}
              onClick={async () => {
                if (!confirm('Pašalinti visas įrenginyje išsaugotas knygas? Skaitymo vieta ir žymės išliks.')) return;
                await clearBookFiles();
                useStore.getState().setOfflineIds([]);
                showToast('Knygų talpykla išvalyta');
              }}
            >
              Išvalyti knygų talpyklą
            </button>
            <button
              type="button"
              className={`${secondaryBtn} sm:flex-1 !text-danger`}
              onClick={async () => {
                if (!confirm('Ištrinti VISUS vietinius duomenis: biblioteką, viršelius, skaitymo vietas, žymes, užrašus ir prisijungimą? „OneDrive“ failai nebus paliesti.')) return;
                clearCoverCache();
                await wipeEverything();
                localStorage.clear();
                sessionStorage.clear();
                location.reload();
              }}
            >
              Ištrinti visus duomenis
            </button>
          </div>
          <p className="mt-4 text-[13px] leading-relaxed text-muted">
            Visi duomenys laikomi tik šiame įrenginyje. Knygos ir prisijungimo raktai nesiunčiami jokioms trečiosioms šalims – programa bendrauja tik su „Microsoft“.
          </p>
        </Card>

        {canInstall && (
          <Card title="Programėlė">
            <PrimaryButton
              className="w-full"
              onClick={async () => {
                await installPrompt.event?.prompt();
                installPrompt.event = null;
                setCanInstall(false);
              }}
            >
              <Download size={17} /> Įdiegti „Lentyną“ į pradžios ekraną
            </PrimaryButton>
          </Card>
        )}

        <p className="mt-8 pb-4 text-center text-xs text-muted">Lentyna {__APP_VERSION__} · asmeninė biblioteka</p>
      </div>
    </div>
  );
}
