import { AlertCircle, Check, Cloud, CloudOff, Heart, House, LibraryBig, RefreshCw, Search, Settings } from 'lucide-react';
import { libraryOrigin } from '../lib/library';
import { loadConfig } from '../config';
import { syncLibrary } from '../lib/sync';
import { formatAgo } from '../lib/util';
import { nav, type Tab } from '../nav';
import { useStore } from '../store';

const TABS: Array<{ tab: Tab; label: string; Icon: typeof House }> = [
  { tab: 'home', label: 'Pradžia', Icon: House },
  { tab: 'library', label: 'Biblioteka', Icon: LibraryBig },
  { tab: 'search', label: 'Paieška', Icon: Search },
  { tab: 'favorites', label: 'Mėgstamos', Icon: Heart },
  { tab: 'settings', label: 'Nustatymai', Icon: Settings },
];

export function BottomNav({ active }: { active: Tab }) {
  return (
    <nav
      aria-label="Pagrindinė navigacija"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/92 backdrop-blur-xl lg:inset-y-0 lg:right-auto lg:w-24 lg:border-t-0 lg:border-r lg:pb-0"
    >
      <div className="mx-auto flex h-16 max-w-xl items-stretch justify-around lg:h-full lg:flex-col lg:justify-center lg:gap-2">
        {TABS.map(({ tab, label, Icon }) => {
          const on = tab === active;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => nav.goTab(tab)}
              aria-current={on ? 'page' : undefined}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 transition-colors lg:flex-none lg:py-3 ${on ? 'text-accent dark:text-gold' : 'text-muted'}`}
            >
              <span className={`grid h-7 w-14 place-items-center rounded-full transition-colors ${on ? 'bg-accent/10 dark:bg-gold/12' : ''}`}>
                <Icon size={21} strokeWidth={on ? 2 : 1.6} />
              </span>
              <span className={`text-[10.5px] leading-none tracking-wide ${on ? 'font-semibold' : 'font-medium'}`}>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function SyncChip() {
  const sync = useStore((s) => s.sync);
  const account = useStore((s) => s.account);
  const online = useStore((s) => s.online);
  const hasBooks = useStore((s) => s.books.length > 0);
  const viaLibrary = useStore((s) => s.books.some((b) => b.libId !== undefined)) && !!libraryOrigin();
  const configured = !!loadConfig().clientId;

  let icon = <Cloud size={14} />;
  let text = '';
  let action: () => void = () => nav.goTab('settings');
  let tone = 'text-muted';

  if (!online) {
    icon = <CloudOff size={14} />;
    text = 'Neprisijungus';
  } else if (sync.phase === 'syncing') {
    icon = <RefreshCw size={14} className="anim-spin" />;
    text = sync.scanned ? `Sinchronizuojama · ${sync.scanned}` : 'Sinchronizuojama…';
  } else if (sync.phase === 'error') {
    icon = <AlertCircle size={14} />;
    text = 'Sinchronizavimo klaida';
    tone = 'text-danger';
  } else if (!account && viaLibrary) {
    icon = <Check size={14} className="text-gold" />;
    text = 'Biblioteka prijungta';
  } else if (!account) {
    text = configured || hasBooks ? 'Neprisijungta' : 'OneDrive neprijungtas';
  } else if (sync.metaRunning) {
    icon = <RefreshCw size={14} className="anim-spin" />;
    text = `Ruošiami viršeliai · ${sync.metaPending}`;
    action = () => {};
  } else {
    icon = <Check size={14} className="text-gold" />;
    text = `OneDrive · ${formatAgo(sync.lastSyncAt)}`;
    action = () => void syncLibrary();
  }
  return (
    <button type="button" onClick={action} className={`flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs ${tone}`} aria-live="polite">
      {icon}
      <span className="whitespace-nowrap">{text}</span>
    </button>
  );
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-6" role="status">
      <div className="anim-rise rounded-full bg-ink px-5 py-2.5 text-sm text-bg shadow-xl">{toast}</div>
    </div>
  );
}
