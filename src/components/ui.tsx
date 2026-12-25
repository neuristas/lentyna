import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { nav } from '../nav';

export function Sheet({ title, children, onClose = nav.closeOverlay, tall = false }: { title?: string; children: ReactNode; onClose?: () => void; tall?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="anim-fade absolute inset-0 bg-black/45" onClick={onClose} />
      <div
        className={`anim-sheet relative flex w-full max-w-xl flex-col rounded-t-3xl bg-surface text-ink shadow-2xl sm:rounded-3xl ${tall ? 'h-[86dvh]' : 'max-h-[86dvh]'}`}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" />
        {title && (
          <div className="flex shrink-0 items-center justify-between px-5 pt-3 pb-2">
            <h2 className="font-serif text-xl font-semibold">{title}</h2>
            <IconButton label="Uždaryti" onClick={onClose}>
              <X size={20} />
            </IconButton>
          </div>
        )}
        <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  );
}

export function IconButton({ label, children, onClick, className = '', active = false }: { label: string; children: ReactNode; onClick?: () => void; className?: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active || undefined}
      onClick={onClick}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-full transition-colors active:bg-raised ${active ? 'text-gold' : ''} ${className}`}
    >
      {children}
    </button>
  );
}

export function Chip({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-9 shrink-0 rounded-full border px-4 text-sm whitespace-nowrap transition-colors ${
        active ? 'border-accent bg-accent text-onaccent' : 'border-line bg-surface text-ink active:bg-raised'
      }`}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({ children, onClick, disabled, className = '' }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-medium text-onaccent transition active:scale-[0.98] disabled:opacity-45 ${className}`}
    >
      {children}
    </button>
  );
}

export const secondaryBtn =
  'flex h-12 items-center justify-center gap-2 rounded-full border border-line bg-surface px-6 text-[15px] font-medium text-ink transition active:scale-[0.98] active:bg-raised disabled:opacity-45';

export function ProgressBar({ value, className = '' }: { value: number; className?: string }) {
  return (
    <div className={`h-[3px] overflow-hidden rounded-full bg-line ${className}`} role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-gold transition-[width] duration-500" style={{ width: `${Math.max(2, value * 100)}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="anim-rise mx-auto flex max-w-sm flex-col items-center px-6 py-16 text-center">
      <div className="mb-5 grid h-16 w-16 place-items-center rounded-full bg-raised text-gold">{icon}</div>
      <h2 className="font-serif text-xl font-semibold">{title}</h2>
      {children && <div className="mt-2 text-[15px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

export function ScreenHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <header className="pt-safe">
      <div className="flex items-end justify-between px-5 pt-6 pb-3 lg:px-10">
        <h1 className="font-serif text-[2rem] leading-tight font-semibold tracking-tight">{title}</h1>
        {right}
      </div>
    </header>
  );
}
