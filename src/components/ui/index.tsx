import {
  Component,
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Loader2, X } from 'lucide-react';
import type { RouteDirection, TripDisplayStatus } from '../../types';
import { statusLabel, type GpsFreshness } from '../../lib/trips';
import { timeAgo } from '../../lib/time';

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Buttons                                                              */
/* ------------------------------------------------------------------ */

type Variant = 'primary' | 'accent' | 'secondary' | 'danger' | 'outline' | 'ghost';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-hover disabled:bg-brand/50',
  accent: 'bg-accent text-brand-dark font-extrabold shadow-[0_4px_14px_rgba(255,230,0,0.4)] hover:bg-accent-hover disabled:opacity-60',
  secondary: 'bg-brand-light text-brand hover:bg-[#d8e8fa] disabled:opacity-60',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-[0_4px_12px_rgba(239,68,68,0.3)] disabled:opacity-60',
  outline: 'border border-line bg-white text-ink hover:border-gray-400 disabled:opacity-60',
  ghost: 'text-brand hover:bg-brand-subtle disabled:opacity-60',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md';
  block?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', block, loading, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 font-bold transition-colors select-none',
        size === 'md' ? 'min-h-12 rounded-xl px-5 py-3 text-[15px]' : 'min-h-9 rounded-[9px] px-3.5 py-2 text-[13px]',
        block && 'w-full',
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function LinkButton({ to, variant = 'primary', size = 'md', block, className, children }: { to: string; variant?: Variant; size?: 'sm' | 'md'; block?: boolean; className?: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className={cx(
        'inline-flex items-center justify-center gap-2 font-bold transition-colors',
        size === 'md' ? 'min-h-12 rounded-xl px-5 py-3 text-[15px]' : 'min-h-9 rounded-[9px] px-3.5 py-2 text-[13px]',
        block && 'w-full',
        VARIANT[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="mb-3 inline-flex items-center gap-1.5 text-sm font-bold text-brand hover:underline">
      <ArrowLeft className="size-4" aria-hidden /> {children}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Surfaces                                                             */
/* ------------------------------------------------------------------ */

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-[14px] border border-line bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)]', className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionCaption({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cx('mt-4 mb-2.5 text-[11px] font-extrabold tracking-[0.8px] text-muted uppercase', className)}>{children}</h2>;
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1 text-[13px]">
      <span className="shrink-0 text-muted">{label}</span>
      <span className="text-right font-semibold text-ink">{children}</span>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-[14px] border border-dashed border-gray-300 bg-white px-6 py-8 text-center">
      {icon && <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-brand-light text-brand">{icon}</div>}
      <p className="font-bold text-ink">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, className }: { tone?: 'info' | 'warn' | 'error' | 'success'; title?: string; children: ReactNode; className?: string }) {
  const tones = {
    info: 'border-brand/20 bg-brand-subtle text-brand-dark',
    warn: 'border-amber-300 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  } as const;
  return (
    <div className={cx('rounded-xl border px-3.5 py-3 text-[13px] leading-snug', tones[tone], className)} role={tone === 'error' ? 'alert' : undefined}>
      {title && <p className="mb-0.5 font-bold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted" role="status">
      <Loader2 className="size-5 animate-spin text-brand" aria-hidden /> {label}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pills                                                                */
/* ------------------------------------------------------------------ */

type PillTone = 'green' | 'orange' | 'blue' | 'gray' | 'red' | 'purple';
const PILL: Record<PillTone, string> = {
  green: 'bg-[#e3f6eb] text-[#11613f]',
  orange: 'bg-[#fef3c7] text-[#b45309]',
  blue: 'bg-brand-light text-brand',
  gray: 'bg-gray-100 text-gray-600',
  red: 'bg-red-100 text-red-700',
  purple: 'bg-violet-100 text-violet-700',
};

export function Pill({ tone = 'blue', children, pulse, className }: { tone?: PillTone; children: ReactNode; pulse?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap', PILL[tone], className)}>
      {pulse && <span className="pulse-dot" aria-hidden />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<TripDisplayStatus, PillTone> = {
  available: 'green',
  in_transit: 'blue',
  approaching: 'orange',
  arrived: 'purple',
  completed: 'gray',
  gps_unavailable: 'red',
  cancelled: 'gray',
};

export function TripStatusPill({ status, direction }: { status: TripDisplayStatus; direction: RouteDirection }) {
  return (
    <Pill tone={STATUS_TONE[status]} pulse={status === 'in_transit' || status === 'approaching'}>
      {statusLabel(status, direction)}
    </Pill>
  );
}

export function DirectionPill({ direction }: { direction: RouteDirection }) {
  return (
    <Pill tone={direction === 'outbound' ? 'blue' : 'purple'}>
      {direction === 'outbound' ? <ArrowRight className="size-3" aria-hidden /> : <ArrowLeft className="size-3" aria-hidden />}
      {direction === 'outbound' ? 'Outbound' : 'Inbound'}
    </Pill>
  );
}

/** Location freshness: never let an old fix read as live. */
export function GpsBadge({ freshness, timestamp, now, simulated }: { freshness: GpsFreshness; timestamp: number | null; now: number; simulated?: boolean }) {
  if (freshness === 'none' || timestamp == null) return <Pill tone="red">No GPS data</Pill>;
  if (freshness === 'unavailable') return <Pill tone="red">GPS unavailable · last {timeAgo(timestamp, now)}</Pill>;
  if (freshness === 'stale') return <Pill tone="orange">Stale location · {timeAgo(timestamp, now)}</Pill>;
  return (
    <Pill tone="green" pulse>
      {simulated ? 'Simulated GPS' : 'Live GPS'} · {timeAgo(timestamp, now)}
    </Pill>
  );
}

/* ------------------------------------------------------------------ */
/* Form controls                                                        */
/* ------------------------------------------------------------------ */

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Error message shown under the field (red border, light-red background, icon). */
  error?: string;
  /** Positive confirmation shown under the field (green border, check icon). */
  success?: string;
  /**
   * Mark the field invalid WITHOUT its own message, e.g. when one shared message (referenced through
   * `describedBy`) explains a problem with several fields.
   */
  invalid?: boolean;
  /** Extra element IDs that describe this field (merged into aria-describedby). */
  describedBy?: string;
  /**
   * Announce changes of the error/success message politely (for live, as-you-type validation).
   * The message area then stays mounted so screen readers notice each change.
   */
  live?: boolean;
  hint?: string;
  /** Marks the field as optional in its label (required is the default, so it needs no marker). */
  optional?: boolean;
}

/** Shared input state classes. Error #DC2626 on #FEF2F2; success #16A34A (borders are non-text, ≥3:1). */
const INPUT_STATE = {
  neutral: 'border-line bg-white focus:border-brand focus:ring-brand/15',
  error: 'border-[#DC2626] bg-[#FEF2F2] focus:border-[#DC2626] focus:ring-[#DC2626]/25',
  success: 'border-[#16A34A] bg-white focus:border-[#16A34A] focus:ring-[#16A34A]/25',
} as const;

/** Helper text under a field. Text colours are darker than the borders so they pass 4.5:1. */
function FieldMessage({ id, tone, children }: { id: string; tone: 'error' | 'success'; children: ReactNode }) {
  return (
    <p id={id} className={cx('flex items-start gap-1.5 text-xs leading-snug font-semibold', tone === 'error' ? 'text-red-700' : 'text-green-800')}>
      {tone === 'error' ? <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-px size-3.5 shrink-0" aria-hidden />}
      <span>{children}</span>
    </p>
  );
}

function FieldLabel({ htmlFor, label, optional }: { htmlFor: string; label: string; optional?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="text-[11px] font-bold tracking-[0.6px] text-muted uppercase">
      {label}
      {optional && (
        <>
          {' '}
          <span className="font-semibold tracking-normal normal-case">(optional)</span>
        </>
      )}
    </label>
  );
}

export function Field({ label, error, success, invalid, describedBy, live, hint, optional, id, className, ...rest }: FieldProps) {
  const auto = useId();
  const fid = id ?? auto;
  const isInvalid = !!error || !!invalid;
  const state = isInvalid ? 'error' : success ? 'success' : 'neutral';
  const message = error ? (
    <FieldMessage id={`${fid}-err`} tone="error">
      {error}
    </FieldMessage>
  ) : success ? (
    <FieldMessage id={`${fid}-ok`} tone="success">
      {success}
    </FieldMessage>
  ) : null;
  const describedByIds = [error ? `${fid}-err` : success ? `${fid}-ok` : null, hint ? `${fid}-hint` : null, describedBy].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cx('mb-4 flex min-w-0 flex-col gap-1.5', className)}>
      <FieldLabel htmlFor={fid} label={label} optional={optional} />
      <input
        id={fid}
        aria-invalid={isInvalid}
        aria-describedby={describedByIds}
        className={cx(
          'h-[50px] w-full min-w-0 rounded-[10px] border px-3.5 text-[15px] outline-none transition focus:ring-3 disabled:bg-slate-50 disabled:text-muted',
          isInvalid && 'border-2',
          INPUT_STATE[state],
        )}
        {...rest}
      />
      {hint && (
        <p id={`${fid}-hint`} className="text-xs leading-snug text-muted">
          {hint}
        </p>
      )}
      {live ? (
        <div aria-live="polite" className="empty:hidden">
          {message}
        </div>
      ) : (
        message
      )}
    </div>
  );
}

/** Multi-line text input with the same label, spacing and focus style as Field. */
export function TextAreaField({ label, optional, hint, id, rows = 3, value, onChange, placeholder }: { label: string; optional?: boolean; hint?: string; id?: string; rows?: number; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className="mb-4 flex min-w-0 flex-col gap-1.5">
      <FieldLabel htmlFor={fid} label={label} optional={optional} />
      <textarea
        id={fid}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-describedby={hint ? `${fid}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="w-full resize-y rounded-[10px] border border-line bg-white px-3.5 py-3 text-[15px] outline-none transition focus:border-brand focus:ring-3 focus:ring-brand/15"
      />
      {hint && (
        <p id={`${fid}-hint`} className="text-xs leading-snug text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A labelled checkbox presented as a card, aligned with other form fields. */
export function CheckboxField({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="mb-4 flex items-start gap-3 rounded-[10px] border border-line bg-white px-3.5 py-3">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" aria-describedby={description ? `${id}-d` : undefined} />
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {description && (
          <p id={`${id}-d`} className="text-xs leading-snug text-muted">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}

/** Two equal columns on wider screens (one on phones); fields keep their own bottom spacing. */
export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('grid gap-x-4 sm:grid-cols-2', className)}>{children}</div>;
}

/** Groups related fields under a small heading; sections after the first get a divider. */
export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section role="group" aria-labelledby={id} className="min-w-0 border-t border-line pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <div className="mb-3">
        <h3 id={id} className="text-sm font-extrabold text-ink">
          {title}
        </h3>
        {description && <p className="mt-0.5 text-xs leading-snug text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * Action bar for forms inside a Modal: separated from the fields and pinned to the bottom of the
 * dialog's scroll area so Save/Cancel are always reachable. Primary action last (right).
 */
export function FormActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky -bottom-5 z-10 -mx-6 mt-2 -mb-5 flex flex-col-reverse gap-2 border-t border-line bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-end [&>button]:w-full sm:[&>button]:w-auto">
      {children}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, 'type'>) {
  const [show, setShow] = useState(false);
  const auto = useId();
  const fid = props.id ?? auto;
  return (
    <div className="relative">
      <Field {...props} id={fid} type={show ? 'text' : 'password'} className={cx(props.className, '[&_input]:pr-12')} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute top-[27px] right-1.5 flex size-10 items-center justify-center rounded-lg text-muted hover:text-ink"
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-controls={fid}
      >
        {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </div>
  );
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  children: ReactNode;
}

export function SelectField({ label, error, hint, optional, id, children, className, ...rest }: SelectProps) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div className={cx('mb-4 flex min-w-0 flex-col gap-1.5', className)}>
      <FieldLabel htmlFor={fid} label={label} optional={optional} />
      <select
        id={fid}
        aria-invalid={!!error}
        aria-describedby={[error ? `${fid}-err` : null, hint ? `${fid}-hint` : null].filter(Boolean).join(' ') || undefined}
        className={cx('h-[50px] w-full min-w-0 rounded-[10px] border px-3 text-[15px] outline-none transition focus:ring-3 disabled:bg-slate-50 disabled:text-muted', error ? `border-2 ${INPUT_STATE.error}` : INPUT_STATE.neutral)}
        {...rest}
      >
        {children}
      </select>
      {hint && (
        <p id={`${fid}-hint`} className="text-xs leading-snug text-muted">
          {hint}
        </p>
      )}
      {error && (
        <FieldMessage id={`${fid}-err`} tone="error">
          {error}
        </FieldMessage>
      )}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-3 last:border-0">
      <div>
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {description && <p className="text-xs text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-[42px] shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-brand' : 'bg-slate-300')}
      >
        <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-[18px]')} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                                */
/* ------------------------------------------------------------------ */

let openModals = 0;

const FOCUSABLE = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function Modal({ open, onClose, title, description, children, wide, size = wide ? 'xl' : 'md', footer }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; wide?: boolean; size?: 'md' | 'lg' | 'xl'; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Callers pass a new `onClose` arrow on every render. Keep the latest one in a ref so the effect
  // below depends ONLY on `open`: otherwise every re-render (each keystroke, each live update from
  // the server) re-ran it and moved focus back to the first field while the user was typing.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    openModals++;
    const prev = document.activeElement as HTMLElement | null;
    // Initial focus happens once, when the dialog opens.
    const first = ref.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([data-close])');
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      // Keep keyboard focus inside the dialog.
      if (e.key === 'Tab' && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
        if (!items.length) return;
        const firstEl = items[0];
        const lastEl = items[items.length - 1];
        if (e.shiftKey && document.activeElement === firstEl) {
          e.preventDefault();
          lastEl.focus();
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      openModals--;
      if (openModals === 0) document.body.style.overflow = '';
      if (prev?.isConnected) prev.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[1500] flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-5" onMouseDown={(e) => e.target === e.currentTarget && onCloseRef.current()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx('flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl', { md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-2xl' }[size])}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-6 pt-5 pb-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-extrabold text-ink">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button data-close type="button" onClick={onClose} className="-mr-2 flex size-9 items-center justify-center rounded-lg text-muted hover:bg-gray-100" aria-label="Close dialog">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Brand                                                                */
/* ------------------------------------------------------------------ */

export function Logo({ size = 72 }: { size?: number }) {
  return <img src="/ridedar-logo.jpg" width={size} height={size} alt="RideDar logo" className="rounded-[22%] shadow-[0_16px_36px_rgba(0,45,110,0.35)]" />;
}

/* ------------------------------------------------------------------ */
/* Error boundary                                                       */
/* ------------------------------------------------------------------ */

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error('[RideDar] Unhandled UI error', error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-paper p-6">
        <div className="max-w-md rounded-2xl border border-line bg-white p-6 text-center shadow">
          <h1 className="text-xl font-extrabold">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted">{this.state.error.message}</p>
          <div className="mt-5 flex justify-center gap-2">
            <Button onClick={() => window.location.reload()}>Reload</Button>
            <Button variant="outline" onClick={() => (window.location.href = '/')}>
              Go to start
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
