import { ArrowLeft, BookOpen, Check, CheckCircle2, CloudDownload, ExternalLink, FolderPlus, Heart, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Cover } from '../components/Cover';
import { IconButton, PrimaryButton, ProgressBar, secondaryBtn, Sheet } from '../components/ui';
import { attachLocalFile, removeOffline, saveOffline } from '../lib/files';
import { inLibrary, isEpub, libraryDirect, libraryFileUrl, libraryReaderUrl } from '../lib/library';
import { formatSize, languageName, pct } from '../lib/util';
import { nav, useRoute } from '../nav';
import { statusOf, useStore } from '../store';
import { CollectionNameSheet } from './Library';

export function BookDetails({ id }: { id: string }) {
  const route = useRoute();
  const book = useStore((s) => s.byId.get(id));
  const st = useStore((s) => s.states[id]);
  const offline = useStore((s) => s.offlineIds.has(id));
  const account = useStore((s) => s.account);
  const online = useStore((s) => s.online);
  const collections = useStore((s) => s.collections);
  const [expanded, setExpanded] = useState(false);
  const [dl, setDl] = useState<number | null>(null);
  const [direct, setDirect] = useState(false);
  const viaLibrary = !!book && inLibrary(book);
  useEffect(() => {
    if (viaLibrary) libraryDirect().then(setDirect);
  }, [viaLibrary]);
  const fileRef = useRef<HTMLInputElement>(null);
  const { patchState, toggleFavorite, showToast } = useStore.getState();

  if (!book)
    return (
      <div className="fixed inset-0 z-40 grid place-items-center bg-bg">
        <div className="text-center text-muted">
          <p>Knyga nerasta.</p>
          <button type="button" className="mt-3 underline" onClick={nav.back}>
            Grįžti
          </button>
        </div>
      </div>
    );

  const status = statusOf(st);
  const canFetch = online && ((book.source === 'graph' && !!account) || (viaLibrary && direct && isEpub(book)));
  const canRead = offline || canFetch || (viaLibrary && online);
  const readHint = canRead
    ? ''
    : viaLibrary
      ? 'Knyga neišsaugota įrenginyje, o interneto ryšio nėra.'
    : book.source === 'catalog'
      ? 'Knyga įtraukta iš katalogo. Atverkite ją „OneDrive“ arba pridėkite iš ten atsisiųstą failą – tada ją galėsite skaityti čia.'
      : !online
        ? 'Knyga dar neatsisiųsta, o interneto ryšio nėra.'
        : 'Prisijunkite prie „Microsoft“ paskyros (Nustatymai), kad knyga būtų atsiųsta iš „OneDrive“.';

  const details: Array<[string, string | undefined]> = [
    ['Kalba', languageName(book.language)],
    ['Leidėjas', book.publisher],
    ['Metai', book.year],
    ['Žanras', book.genre || book.subjects?.join(', ')],
    ['Dydis', formatSize(book.size)],
    ['Aplankas', book.path || undefined],
    ['Failas', book.fileName],
  ];

  const download = async () => {
    try {
      setDl(0);
      await saveOffline(book, setDl);
      showToast('Knyga išsaugota skaitymui neprisijungus');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setDl(null);
    }
  };

  return (
    <div className="anim-fade fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-bg">
      <div className="pt-safe sticky top-0 z-10 bg-bg/90 backdrop-blur-lg">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-2">
          <IconButton label="Atgal" onClick={nav.back}>
            <ArrowLeft size={22} strokeWidth={1.8} />
          </IconButton>
          <div className="flex">
            <IconButton label="Kolekcijos" onClick={() => nav.openOverlay('collections')}>
              <FolderPlus size={21} strokeWidth={1.7} />
            </IconButton>
            <IconButton label={st?.favorite ? 'Pašalinti iš mėgstamų' : 'Pridėti prie mėgstamų'} active={!!st?.favorite} onClick={() => toggleFavorite(id)}>
              <Heart size={22} strokeWidth={1.7} fill={st?.favorite ? 'currentColor' : 'none'} />
            </IconButton>
          </div>
        </div>
      </div>

      <div className="anim-rise pb-safe mx-auto max-w-3xl px-6 sm:flex sm:gap-10 sm:pt-4">
        <div className="mx-auto w-[52vw] max-w-[230px] shrink-0 pt-2 sm:mx-0 sm:w-[230px]">
          <Cover book={book} eager />
        </div>

        <div className="min-w-0 flex-1 pb-12">
          <h1 className="mt-7 text-center font-serif text-[1.7rem] leading-tight font-semibold tracking-tight sm:mt-2 sm:text-left">{book.title}</h1>
          <p className="mt-1.5 text-center text-[15px] text-muted sm:text-left">{book.author || 'Autorius nenurodytas'}</p>

          {status !== 'unread' && (
            <div className="mx-auto mt-5 max-w-xs sm:mx-0">
              <ProgressBar value={status === 'finished' ? 1 : st?.progress || 0} />
              <p className="mt-2 text-center text-xs text-muted sm:text-left">{status === 'finished' ? 'Perskaityta' : `Perskaityta ${pct(st?.progress)}`}</p>
            </div>
          )}

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <PrimaryButton className="sm:flex-1" disabled={!canRead} onClick={() => nav.openReader(id)}>
              <BookOpen size={18} /> {status === 'reading' ? 'Tęsti skaitymą' : 'Skaityti'}
            </PrimaryButton>
            {book.webUrl ? (
              <a href={book.webUrl} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} sm:flex-1`}>
                <ExternalLink size={17} /> Atverti OneDrive
              </a>
            ) : viaLibrary ? (
              <a href={libraryReaderUrl(book)} target="_blank" rel="noopener noreferrer" className={`${secondaryBtn} sm:flex-1`}>
                <ExternalLink size={17} /> Atverti bibliotekoje
              </a>
            ) : (
              <button type="button" disabled className={`${secondaryBtn} sm:flex-1`} title="Šiam failui „Microsoft“ nepateikė nuorodos">
                <ExternalLink size={17} /> Atverti OneDrive
              </button>
            )}
          </div>
          {readHint && <p className="mt-3 text-center text-[13px] leading-relaxed text-muted sm:text-left">{readHint}</p>}

          <div className="mt-5 flex flex-wrap justify-center gap-x-5 gap-y-2 text-[13px] text-muted sm:justify-start">
            {offline ? (
              <button type="button" className="flex items-center gap-1.5" onClick={() => removeOffline(id).then(() => showToast('Vietinė kopija pašalinta'))}>
                <CheckCircle2 size={15} className="text-gold" /> Išsaugota įrenginyje · <Trash2 size={13} /> pašalinti
              </button>
            ) : canFetch ? (
              <button type="button" className="flex items-center gap-1.5" onClick={download} disabled={dl !== null}>
                <CloudDownload size={15} /> {dl !== null ? `Siunčiama… ${Math.round(dl * 100)} %` : 'Išsaugoti skaitymui neprisijungus'}
              </button>
            ) : (
              <>
                {viaLibrary && online && (
                  <a href={libraryFileUrl(book)} className="flex items-center gap-1.5">
                    <CloudDownload size={15} /> Atsisiųsti failą
                  </a>
                )}
                {isEpub(book) && (
                  <button type="button" className="flex items-center gap-1.5" onClick={() => fileRef.current?.click()}>
                    <Upload size={15} /> Pridėti atsisiųstą failą
                  </button>
                )}
              </>
            )}
            {status === 'finished' ? (
              <button type="button" className="flex items-center gap-1.5" onClick={() => patchState(id, { finishedAt: undefined, progress: 0, cfi: undefined, lastOpenedAt: undefined })}>
                <RotateCcw size={14} /> Žymėti neskaityta
              </button>
            ) : (
              <button type="button" className="flex items-center gap-1.5" onClick={() => patchState(id, { finishedAt: Date.now(), progress: 1 })}>
                <Check size={15} /> Žymėti perskaityta
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".epub,application/epub+zip"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                await attachLocalFile(book, f);
                showToast('Failas pridėtas – knygą galima skaityti');
              } catch (err) {
                showToast(`Nepavyko perskaityti failo: ${(err as Error).message}`);
              }
            }}
          />

          {book.description && (
            <section className="mt-9">
              <h2 className="mb-2 text-[11px] font-medium tracking-[0.18em] text-gold uppercase">Aprašymas</h2>
              <p className={`font-serif text-[15.5px] leading-[1.7] whitespace-pre-line ${expanded ? '' : 'clamp-5'}`}>{book.description}</p>
              {book.description.length > 280 && (
                <button type="button" className="mt-2 text-[13px] font-medium text-accent dark:text-gold" onClick={() => setExpanded(!expanded)}>
                  {expanded ? 'Rodyti mažiau' : 'Skaityti daugiau'}
                </button>
              )}
            </section>
          )}

          <section className="mt-9">
            <h2 className="mb-1 text-[11px] font-medium tracking-[0.18em] text-gold uppercase">Apie knygą</h2>
            <dl>
              {details
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex gap-4 border-b border-line/70 py-3 text-[14px]">
                    <dt className="w-24 shrink-0 text-muted">{k}</dt>
                    <dd className="min-w-0 flex-1 break-words">{v}</dd>
                  </div>
                ))}
            </dl>
            {book.meta === 'pending' && <p className="mt-3 text-xs text-muted">Aprašas ir viršelis bus nuskaityti iš EPUB failo fone.</p>}
            {book.meta === 'error' && <p className="mt-3 text-xs text-muted">Nepavyko nuskaityti EPUB metaduomenų – rodomas failo pavadinimas.</p>}
          </section>
        </div>
      </div>

      {route.overlay === 'collections' && (
        <Sheet title="Kolekcijos">
          <div className="px-2 pb-4">
            {collections.map((c) => {
              const on = c.bookIds.includes(id);
              return (
                <button key={c.id} type="button" onClick={() => useStore.getState().toggleInCollection(c.id, id)} className="flex w-full items-center justify-between rounded-xl px-4 py-3.5 text-left text-[15px] active:bg-raised">
                  {c.name}
                  <span className={`grid h-6 w-6 place-items-center rounded-full border ${on ? 'border-accent bg-accent text-onaccent' : 'border-line'}`}>{on && <Check size={14} />}</span>
                </button>
              );
            })}
            {!collections.length && <p className="px-4 py-3 text-sm text-muted">Kolekcijų dar nėra.</p>}
            <button type="button" onClick={() => nav.swapOverlay('newCollection')} className="flex w-full items-center gap-2 rounded-xl px-4 py-3.5 text-[15px] font-medium text-accent dark:text-gold">
              <FolderPlus size={18} /> Nauja kolekcija
            </button>
          </div>
        </Sheet>
      )}
      {route.overlay === 'newCollection' && (
        <CollectionNameSheet
          onDone={(colId) => {
            useStore.getState().toggleInCollection(colId, id);
            nav.swapOverlay('collections');
          }}
        />
      )}
    </div>
  );
}
