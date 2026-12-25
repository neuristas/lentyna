import { ArrowDownAZ, Check, FolderPlus, LayoutGrid, LibraryBig, List, Pencil, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { VirtualBooks } from '../components/BookViews';
import { Chip, EmptyState, IconButton, PrimaryButton, ScreenHeader, Sheet } from '../components/ui';
import { filterBooks, sortBooks } from '../lib/select';
import { booksCount } from '../lib/util';
import { nav, useRoute } from '../nav';
import { useStore } from '../store';
import type { FilterKey, SortKey } from '../types';

const FILTERS: Array<[FilterKey, string]> = [
  ['all', 'Visos'],
  ['reading', 'Skaitomos'],
  ['unread', 'Neskaitytos'],
  ['finished', 'Perskaitytos'],
  ['favorites', 'Mėgstamos'],
];
export const SORTS: Array<[SortKey, string]> = [
  ['title', 'Pagal pavadinimą (A–Ž)'],
  ['author', 'Pagal autorių'],
  ['added', 'Neseniai pridėtos'],
  ['opened', 'Neseniai skaitytos'],
];

export function CollectionNameSheet({ id, onDone }: { id?: string; onDone?: (colId: string) => void }) {
  const existing = useStore((s) => s.collections.find((c) => c.id === id));
  const [name, setName] = useState(existing?.name || '');
  const save = () => {
    const n = name.trim();
    if (!n) return;
    const col = useStore.getState().saveCollection({ ...existing, name: n });
    if (onDone) onDone(col.id);
    else nav.closeOverlay();
  };
  return (
    <Sheet title={existing ? 'Pervadinti kolekciją' : 'Nauja kolekcija'}>
      <div className="px-5 pt-1 pb-6">
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="Kolekcijos pavadinimas"
          maxLength={60}
          className="h-12 w-full rounded-2xl border border-line bg-bg px-4 text-[15px] outline-none focus:border-gold"
        />
        <PrimaryButton className="mt-4 w-full" onClick={save} disabled={!name.trim()}>
          Išsaugoti
        </PrimaryButton>
      </div>
    </Sheet>
  );
}

export function Library() {
  const route = useRoute();
  const books = useStore((s) => s.books);
  const states = useStore((s) => s.states);
  const prefs = useStore((s) => s.prefs);
  const collections = useStore((s) => s.collections);
  const setPrefs = useStore((s) => s.setPrefs);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [colId, setColId] = useState<string | null>(null);
  const col = collections.find((c) => c.id === colId) || null;

  const shown = useMemo(() => {
    let list = books;
    if (col) {
      const ids = new Set(col.bookIds);
      list = list.filter((b) => ids.has(b.id));
    }
    return sortBooks(filterBooks(list, filter, states), prefs.sort, states);
  }, [books, states, prefs.sort, filter, col]);

  return (
    <div className="pb-nav">
      <ScreenHeader
        title="Biblioteka"
        right={
          <div className="-mr-2 flex">
            <IconButton label="Rikiavimas" onClick={() => nav.openOverlay('sort')}>
              <ArrowDownAZ size={21} strokeWidth={1.7} />
            </IconButton>
            <IconButton label={prefs.view === 'grid' ? 'Rodyti sąrašu' : 'Rodyti tinkleliu'} onClick={() => setPrefs({ view: prefs.view === 'grid' ? 'list' : 'grid' })}>
              {prefs.view === 'grid' ? <List size={21} strokeWidth={1.7} /> : <LayoutGrid size={20} strokeWidth={1.7} />}
            </IconButton>
          </div>
        }
      />

      <div className="no-scrollbar flex gap-2 overflow-x-auto px-5 pb-1 lg:px-10">
        {FILTERS.map(([k, label]) => (
          <Chip key={k} active={filter === k} onClick={() => setFilter(k)}>
            {label}
          </Chip>
        ))}
      </div>

      <div className="no-scrollbar mt-2.5 flex items-center gap-2 overflow-x-auto px-5 pb-1 lg:px-10">
        <span className="shrink-0 text-[11px] font-medium tracking-[0.16em] text-muted uppercase">Kolekcijos</span>
        {collections.map((c) => (
          <Chip key={c.id} active={colId === c.id} onClick={() => setColId(colId === c.id ? null : c.id)}>
            {c.name} · {c.bookIds.length}
          </Chip>
        ))}
        <button type="button" onClick={() => nav.openOverlay('newCollection')} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-dashed border-line px-3.5 text-sm text-muted">
          <FolderPlus size={15} /> Nauja
        </button>
      </div>

      <div className="flex items-center justify-between px-5 pt-4 pb-3 text-[13px] text-muted lg:px-10">
        <span>
          {col ? `„${col.name}“ · ` : ''}
          {booksCount(shown.length)}
        </span>
        {col && (
          <span className="flex gap-4">
            <button type="button" className="flex items-center gap-1" onClick={() => nav.openOverlay('renameCollection')}>
              <Pencil size={13} /> Pervadinti
            </button>
            <button
              type="button"
              className="flex items-center gap-1 text-danger"
              onClick={() => {
                if (confirm(`Ištrinti kolekciją „${col.name}“? Knygos liks bibliotekoje.`)) {
                  useStore.getState().deleteCollection(col.id);
                  setColId(null);
                }
              }}
            >
              <Trash2 size={13} /> Ištrinti
            </button>
          </span>
        )}
      </div>

      <div className="px-5 lg:px-10">
        {shown.length ? (
          <VirtualBooks books={shown} view={prefs.view} />
        ) : (
          <EmptyState icon={<LibraryBig size={26} />} title={books.length ? 'Čia knygų nėra' : 'Biblioteka tuščia'}>
            {books.length
              ? col
                ? 'Į kolekciją knygas galite įtraukti knygos puslapyje.'
                : 'Pasirinkite kitą filtrą.'
              : 'Prijunkite „OneDrive“ skiltyje „Nustatymai“.'}
          </EmptyState>
        )}
      </div>

      {route.overlay === 'sort' && (
        <Sheet title="Rikiavimas">
          <div className="px-2 pb-4">
            {SORTS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setPrefs({ sort: k });
                  nav.closeOverlay();
                }}
                className="flex h-13 w-full items-center justify-between rounded-xl px-4 py-3.5 text-left text-[15px] active:bg-raised"
              >
                {label}
                {prefs.sort === k && <Check size={18} className="text-gold" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
      {route.overlay === 'newCollection' && <CollectionNameSheet />}
      {route.overlay === 'renameCollection' && col && <CollectionNameSheet id={col.id} />}
    </div>
  );
}
