import { statusOf } from '../store';
import type { Book, BookState, FilterKey, SortKey } from '../types';
import { compareLt, norm } from './util';

type States = Record<string, BookState>;

const lastName = (a: string) => {
  const first = a.split(',')[0].trim();
  const parts = first.split(/\s+/);
  return `${parts[parts.length - 1]} ${first}`;
};

export function sortBooks(books: Book[], sort: SortKey, states: States): Book[] {
  const arr = books.slice();
  switch (sort) {
    case 'title':
      return arr.sort((a, b) => compareLt(a.title, b.title));
    case 'author':
      return arr.sort((a, b) => {
        if (!a.author !== !b.author) return a.author ? -1 : 1;
        return compareLt(lastName(a.author), lastName(b.author)) || compareLt(a.title, b.title);
      });
    case 'added':
      return arr.sort((a, b) => b.addedAt - a.addedAt || compareLt(a.title, b.title));
    case 'opened':
      return arr.sort((a, b) => (states[b.id]?.lastOpenedAt || 0) - (states[a.id]?.lastOpenedAt || 0) || compareLt(a.title, b.title));
  }
}

export function filterBooks(books: Book[], filter: FilterKey, states: States): Book[] {
  if (filter === 'all') return books;
  if (filter === 'favorites') return books.filter((b) => states[b.id]?.favorite);
  return books.filter((b) => statusOf(states[b.id]) === filter);
}

export function searchBooks(books: Book[], haystack: Map<string, string>, query: string): Book[] {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored: Array<[number, Book]> = [];
  for (const b of books) {
    const h = haystack.get(b.id) || '';
    if (!terms.every((t) => h.includes(t))) continue;
    const t = norm(b.title);
    scored.push([t.startsWith(terms[0]) ? 0 : t.includes(terms[0]) ? 1 : 2, b]);
  }
  return scored.sort((a, b) => a[0] - b[0] || compareLt(a[1].title, b[1].title)).map((x) => x[1]);
}
