import { useSyncExternalStore } from 'react';

// Tiny history-backed router. Every screen, sheet and the reader is a history entry, so the
// Android back button/gesture behaves like in a native app. The URL itself never changes,
// which keeps the Microsoft redirect URI stable.

export type Tab = 'home' | 'library' | 'search' | 'favorites' | 'settings';
export type Route =
  | { name: 'tab'; tab: Tab; overlay?: string }
  | { name: 'book'; id: string; overlay?: string }
  | { name: 'reader'; id: string; overlay?: string };

const HOME: Route = { name: 'tab', tab: 'home' };
let current: Route = HOME;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function initNav() {
  history.replaceState({ route: HOME }, '');
  current = HOME;
  window.addEventListener('popstate', (e) => {
    current = (e.state?.route as Route) || HOME;
    emit();
  });
}

function push(route: Route) {
  history.pushState({ route }, '');
  current = route;
  emit();
}
function replace(route: Route) {
  history.replaceState({ route }, '');
  current = route;
  emit();
}

export const nav = {
  get route() {
    return current;
  },
  back: () => history.back(),
  openBook: (id: string) => push({ name: 'book', id }),
  openReader: (id: string) => push({ name: 'reader', id }),
  openOverlay: (overlay: string) => push({ ...current, overlay }),
  /** Swap one overlay for another without growing the back stack. */
  swapOverlay: (overlay: string) => (current.overlay ? replace({ ...current, overlay }) : push({ ...current, overlay })),
  closeOverlay: () => {
    if (current.overlay) history.back();
  },
  goTab(tab: Tab) {
    if (current.name !== 'tab') return push({ name: 'tab', tab });
    if (current.tab === tab) return window.scrollTo({ top: 0, behavior: 'smooth' });
    if (current.tab === 'home') push({ name: 'tab', tab });
    else if (tab === 'home') history.back();
    else replace({ name: 'tab', tab });
  },
};

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
