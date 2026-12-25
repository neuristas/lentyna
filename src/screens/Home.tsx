import { ChevronRight, CloudOff, Search } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { BookStrip, VirtualBooks } from '../components/BookViews';
import { SyncChip } from '../components/Chrome';
import { Cover } from '../components/Cover';
import { EmptyState, PrimaryButton, ProgressBar } from '../components/ui';
import { USER_VOCATIVE } from '../config';
import { sortBooks } from '../lib/select';
import { booksCount, pct } from '../lib/util';
import { nav } from '../nav';
import { statusOf, useStore } from '../store';

function Section({ title, count, action, children }: { title: string; count?: number; action?: () => void; children: ReactNode }) {
  return (
    <section className="mt-9">
      <div className="mb-4 flex items-baseline justify-between">
        <h2 className="font-serif text-[1.35rem] font-semibold tracking-tight">{title}</h2>
        {action ? (
          <button type="button" onClick={action} className="flex items-center gap-0.5 text-[13px] text-muted">
            {count !== undefined ? booksCount(count) : 'Visos'} <ChevronRight size={15} />
          </button>
        ) : (
          count !== undefined && <span className="text-[13px] text-muted">{booksCount(count)}</span>
        )}
      </div>
      {children}
    </section>
  );
}

export function Home() {
  const books = useStore((s) => s.books);
  const states = useStore((s) => s.states);
  const sort = useStore((s) => s.prefs.sort);

  const { reading, recent, favorites, all } = useMemo(() => {
    const reading = books
      .filter((b) => statusOf(states[b.id]) === 'reading')
      .sort((a, b) => (states[b.id]?.lastOpenedAt || 0) - (states[a.id]?.lastOpenedAt || 0))
      .slice(0, 12);
    return {
      reading,
      recent: sortBooks(books, 'added', states).slice(0, 18),
      favorites: books.filter((b) => states[b.id]?.favorite).slice(0, 18),
      all: sortBooks(books, sort, states),
    };
  }, [books, states, sort]);

  return (
    <div className="pb-nav px-5 lg:px-10">
      <header className="pt-safe">
        <div className="flex items-center justify-between gap-3 pt-6">
          <p className="text-[11px] font-medium tracking-[0.22em] text-gold uppercase">Lentyna</p>
          <SyncChip />
        </div>
        <h1 className="mt-3 font-serif text-[2.15rem] leading-[1.1] font-semibold tracking-tight">Labas, {USER_VOCATIVE}</h1>
        <button
          type="button"
          onClick={() => nav.goTab('search')}
          className="mt-6 flex h-12 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-left text-[15px] text-muted shadow-[0_1px_0_rgb(0_0_0/0.02)]"
        >
          <Search size={18} />
          Ieškoti knygos ar autoriaus
        </button>
      </header>

      {books.length === 0 ? (
        <EmptyState icon={<CloudOff size={26} />} title="Lentyna dar tuščia">
          <p>Prijunkite bendrinamą „OneDrive“ aplanką – knygos, viršeliai ir aprašai atsiras čia automatiškai.</p>
          <PrimaryButton className="mx-auto mt-6" onClick={() => nav.goTab('settings')}>
            Prijungti „OneDrive“
          </PrimaryButton>
        </EmptyState>
      ) : (
        <>
          {reading.length > 0 && (
            <Section title="Tęsti skaitymą">
              <div className="no-scrollbar -mx-5 flex snap-x scroll-px-5 gap-4 overflow-x-auto px-5 pb-2 lg:-mx-10 lg:scroll-px-10 lg:px-10">
                {reading.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => nav.openReader(b.id)}
                    className="book-tap flex w-[82vw] max-w-[340px] shrink-0 snap-start items-center gap-4 rounded-2xl border border-line bg-surface p-3.5 text-left"
                  >
                    <Cover book={b} className="w-[72px] shrink-0" eager />
                    <div className="min-w-0 flex-1">
                      <div className="clamp-2 font-serif text-[16px] leading-snug font-semibold">{b.title}</div>
                      <div className="mt-0.5 truncate text-[13px] text-muted">{b.author}</div>
                      <ProgressBar value={states[b.id]?.progress || 0} className="mt-3" />
                      <div className="mt-1.5 text-xs text-muted">Perskaityta {pct(states[b.id]?.progress)}</div>
                    </div>
                  </button>
                ))}
              </div>
            </Section>
          )}

          <Section title="Neseniai pridėtos" action={() => { useStore.getState().setPrefs({ sort: 'added' }); nav.goTab('library'); }}>
            <BookStrip books={recent} />
          </Section>

          {favorites.length > 0 && (
            <Section title="Mėgstamos" action={() => nav.goTab('favorites')}>
              <BookStrip books={favorites} />
            </Section>
          )}

          <Section title="Visa biblioteka" count={books.length}>
            <VirtualBooks books={all} />
          </Section>
        </>
      )}
    </div>
  );
}
