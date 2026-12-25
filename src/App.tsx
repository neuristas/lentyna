import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BottomNav, Toast } from './components/Chrome';
import { inLibrary, isEpub, libraryDirect } from './lib/library';
import { useRoute, type Tab } from './nav';
import { BookDetails } from './screens/BookDetails';
import { Home } from './screens/Home';
import { Library } from './screens/Library';
import { Favorites, Search } from './screens/SearchFav';
import { Settings } from './screens/Settings';
import { useStore } from './store';

const Reader = lazy(() => import('./screens/Reader'));
const LibraryFrame = lazy(() => import('./screens/LibraryFrame'));

/** Own reader whenever the file is obtainable; otherwise the library server's reader. */
function ReaderGate({ id }: { id: string }) {
  const book = useStore((s) => s.byId.get(id));
  const [mode, setMode] = useState<'wait' | 'own' | 'frame'>('wait');
  useEffect(() => {
    let alive = true;
    const b = useStore.getState().byId.get(id);
    const own = !b || useStore.getState().offlineIds.has(id) || b.source === 'graph' || !inLibrary(b);
    if (own) setMode('own');
    else if (!isEpub(b)) setMode('frame');
    else libraryDirect().then((ok) => alive && setMode(ok ? 'own' : 'frame'));
    return () => {
      alive = false;
    };
  }, [id]);
  if (mode === 'wait') return <div className="fixed inset-0 z-50 bg-bg" />;
  return mode === 'frame' && book ? <LibraryFrame book={book} /> : <Reader id={id} />;
}

function useTheme() {
  const theme = useStore((s) => s.prefs.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#F7F3EA');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

export function App() {
  const route = useRoute();
  const ready = useStore((s) => s.ready);
  useTheme();

  // Tab screens stay mounted underneath book details and the reader, so returning to the
  // shelf keeps its exact scroll position.
  const lastTab = useRef<Tab>('home');
  if (route.name === 'tab') lastTab.current = route.tab;
  const tab = lastTab.current;
  const layered = route.name !== 'tab';

  useEffect(() => {
    document.documentElement.classList.toggle('locked', layered);
  }, [layered]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  if (!ready) return <div className="min-h-dvh bg-bg" />;

  return (
    <>
      <main className="min-h-dvh lg:pl-24" inert={layered || undefined}>
        <div className="mx-auto max-w-[1500px]">
          {tab === 'home' && <Home />}
          {tab === 'library' && <Library />}
          {tab === 'search' && <Search />}
          {tab === 'favorites' && <Favorites />}
          {tab === 'settings' && <Settings />}
        </div>
      </main>
      {!layered && <BottomNav active={tab} />}
      {route.name === 'book' && <BookDetails id={route.id} />}
      {route.name === 'reader' && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-bg" />}>
          <ReaderGate key={route.id} id={route.id} />
        </Suspense>
      )}
      <Toast />
    </>
  );
}
