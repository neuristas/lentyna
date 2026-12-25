import { Heart, Search as SearchIcon, X } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { VirtualBooks } from '../components/BookViews';
import { EmptyState, ScreenHeader } from '../components/ui';
import { searchBooks, sortBooks } from '../lib/select';
import { booksCount } from '../lib/util';
import { useStore } from '../store';

export function Search() {
  const books = useStore((s) => s.books);
  const haystack = useStore((s) => s.haystack);
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const results = useMemo(() => searchBooks(books, haystack, dq), [books, haystack, dq]);

  return (
    <div className="pb-nav">
      <ScreenHeader title="Paieška" />
      <div className="sticky top-0 z-10 bg-bg/95 px-5 pt-1 pb-3 backdrop-blur lg:px-10">
        <label className="flex h-12 items-center gap-3 rounded-2xl border border-line bg-surface px-4 focus-within:border-gold">
          <SearchIcon size={18} className="shrink-0 text-muted" />
          <input
            autoFocus
            type="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Pavadinimas arba autorius"
            aria-label="Paieška bibliotekoje"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {q && (
            <button type="button" aria-label="Išvalyti" onClick={() => setQ('')} className="grid h-8 w-8 place-items-center rounded-full text-muted">
              <X size={17} />
            </button>
          )}
        </label>
      </div>
      <div className="px-5 lg:px-10">
        {!dq.trim() ? (
          <EmptyState icon={<SearchIcon size={24} />} title="Ko ieškosime?">
            Paieška vyksta akimirksniu jūsų įrenginyje – tarp {booksCount(books.length)}.
          </EmptyState>
        ) : results.length ? (
          <>
            <p className="pb-2 text-[13px] text-muted">Rasta: {booksCount(results.length)}</p>
            <VirtualBooks books={results} view="list" />
          </>
        ) : (
          <EmptyState icon={<SearchIcon size={24} />} title="Nieko nerasta">
            Pabandykite kitą žodį arba tik dalį pavadinimo.
          </EmptyState>
        )}
      </div>
    </div>
  );
}

export function Favorites() {
  const books = useStore((s) => s.books);
  const states = useStore((s) => s.states);
  const view = useStore((s) => s.prefs.view);
  const favs = useMemo(() => sortBooks(books.filter((b) => states[b.id]?.favorite), 'title', states), [books, states]);
  return (
    <div className="pb-nav">
      <ScreenHeader title="Mėgstamos" right={favs.length ? <span className="pb-1.5 text-[13px] text-muted">{booksCount(favs.length)}</span> : null} />
      <div className="px-5 pt-2 lg:px-10">
        {favs.length ? (
          <VirtualBooks books={favs} view={view} />
        ) : (
          <EmptyState icon={<Heart size={24} />} title="Mėgstamų knygų dar nėra">
            Knygos puslapyje bakstelėkite širdelę – ji atsiras čia.
          </EmptyState>
        )}
      </div>
    </div>
  );
}
