export type BookSource = 'graph' | 'catalog';
export type MetaStatus = 'pending' | 'done' | 'error' | 'unavailable';

export interface Book {
  id: string;
  source: BookSource;
  driveId?: string;
  itemId?: string;
  fileName: string;
  /** Sub-folder path relative to the library root ('' for the root). */
  path: string;
  size: number;
  /** Exact URL of this individual file, as returned by Microsoft (never synthesised). */
  webUrl?: string;
  modifiedAt?: string;
  eTag?: string;
  /** When the book appeared in the library (OneDrive createdDateTime, else first seen). */
  addedAt: number;
  title: string;
  author: string;
  description?: string;
  language?: string;
  publisher?: string;
  year?: string;
  subjects?: string[];
  hasCover?: boolean;
  /** Number of the same book on the private library server. */
  libId?: number;
  libCover?: boolean;
  genre?: string;
  meta: MetaStatus;
}

export interface BookState {
  id: string;
  favorite?: boolean;
  progress?: number; // 0..1
  cfi?: string;
  lastOpenedAt?: number;
  finishedAt?: number;
}

export interface Annotation {
  id: string;
  bookId: string;
  type: 'bookmark' | 'highlight';
  cfi: string;
  text?: string;
  note?: string;
  label?: string;
  progress?: number;
  createdAt: number;
}

export interface Collection {
  id: string;
  name: string;
  bookIds: string[];
  createdAt: number;
}

export type ThemePref = 'system' | 'light' | 'dark';
export type SortKey = 'title' | 'author' | 'added' | 'opened';
export type FilterKey = 'all' | 'reading' | 'unread' | 'finished' | 'favorites';

export interface AppPrefs {
  theme: ThemePref;
  view: 'grid' | 'list';
  sort: SortKey;
  keepOffline: boolean;
}

export interface ReaderPrefs {
  theme: 'light' | 'sepia' | 'dark';
  fontSize: number; // percent
  lineHeight: number;
  margin: number; // px
  font: 'original' | 'literata' | 'serif' | 'sans';
  flow: 'paginated' | 'scrolled';
}

export interface SyncStatus {
  phase: 'idle' | 'syncing' | 'error';
  message?: string;
  lastSyncAt?: number;
  scanned?: number;
  newCount?: number;
  metaPending: number;
  metaRunning: boolean;
}

export interface DriveRoot {
  driveId: string;
  itemId: string;
  name: string;
  webUrl?: string;
  via: string;
}
