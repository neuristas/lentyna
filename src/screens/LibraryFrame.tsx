import { ArrowLeft, ExternalLink } from 'lucide-react';
import { useEffect } from 'react';
import { IconButton } from '../components/ui';
import { libraryReaderUrl } from '../lib/library';
import { nav } from '../nav';
import { useStore } from '../store';
import type { Book } from '../types';

/** The library server's own reader, shown inside Lentyna. It keeps its own reading position. */
export default function LibraryFrame({ book }: { book: Book }) {
  const url = libraryReaderUrl(book);
  useEffect(() => {
    const { patchState, states } = useStore.getState();
    const st = states[book.id];
    // The exact page is known only to the server; a token value puts the book under „Skaitoma“.
    patchState(book.id, { lastOpenedAt: Date.now(), ...(st?.progress ? {} : { progress: 0.01 }) });
  }, [book.id]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-bg">
      <div className="pt-safe border-b border-line">
        <div className="flex h-12 items-center gap-1 px-1.5">
          <IconButton label="Atgal į Lentyną" onClick={nav.back}>
            <ArrowLeft size={21} strokeWidth={1.8} />
          </IconButton>
          <div className="min-w-0 flex-1 truncate text-[14px]">{book.title}</div>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Atverti atskirame lange" className="grid h-11 w-11 place-items-center text-muted">
            <ExternalLink size={18} />
          </a>
        </div>
      </div>
      <iframe src={url} title={book.title} className="min-h-0 w-full flex-1 border-0" allow="fullscreen" />
    </div>
  );
}
