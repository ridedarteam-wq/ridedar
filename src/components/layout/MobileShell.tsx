import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ArrowLeft, BatteryFull, Signal, WifiOff, Wifi } from 'lucide-react';
import { cx } from '../ui';
import { useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';

/**
 * App shell for the commuter and driver interfaces.
 *
 * - On a real phone (narrow or short screens) the app fills the viewport and respects the
 *   notch / home-indicator safe areas. No fake device frame.
 * - On a laptop or desktop (the `device:` variant, see index.css) the same app is shown inside a
 *   realistic phone frame, centred, with its own scroll area so the bottom navigation stays put.
 *   The frame uses `transform` so fixed-position dialogs stay inside the phone.
 */
export function MobileShell({ children, nav, dock }: { children: ReactNode; nav?: ReactNode; dock?: ReactNode }) {
  return (
    <div className="min-h-dvh bg-paper device:flex device:items-center device:justify-center device:bg-[linear-gradient(160deg,#eef2f9_0%,#dfe6f1_100%)] device:p-6">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[520px] flex-col bg-paper device:h-[min(884px,calc(100dvh-48px))] device:min-h-0 device:w-[402px] device:max-w-none device:[transform:translateZ(0)] device:overflow-hidden device:rounded-[48px] device:border-[11px] device:border-[#0f172a] device:shadow-[0_0_0_2px_#334155,0_30px_80px_-20px_rgba(15,23,42,0.55),0_12px_28px_-12px_rgba(15,23,42,0.35)]">
        <DeviceStatusBar />
        <ConnectionBanner />
        <div className="flex flex-1 flex-col device:min-h-0 device:overflow-y-auto device:overscroll-contain" data-scroll-root>
          {children}
        </div>
        {/* Persistent status (e.g. the active "I'm Waiting" bar) docked directly above the bottom
            navigation; both stay pinned to the bottom of the screen. */}
        {dock || nav ? (
          <div className="sticky bottom-0 z-20 shrink-0 bg-gradient-to-t from-paper via-paper/95 to-transparent">
            {dock}
            {nav}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Decorative phone status bar, shown only in the desktop phone preview. */
function DeviceStatusBar() {
  const now = useNow(30_000);
  const time = new Date(now).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', hour12: false });
  return (
    <div className="relative hidden h-9 shrink-0 items-center justify-between bg-brand px-7 text-[13px] font-semibold text-white device:flex" aria-hidden>
      <span>{time}</span>
      <span className="absolute top-1.5 left-1/2 h-[22px] w-[92px] -translate-x-1/2 rounded-full bg-[#0f172a]" />
      <span className="flex items-center gap-1.5">
        <Signal className="size-3.5" />
        <Wifi className="size-3.5" />
        <BatteryFull className="size-4" />
      </span>
    </div>
  );
}

/** Visible system status when the live connection to the server is lost. */
export function ConnectionBanner({ className }: { className?: string }) {
  const connection = useStore((s) => s.connection);
  const status = useStore((s) => s.status);
  if (status !== 'ready' || (connection !== 'reconnecting' && connection !== 'offline')) return null;
  return (
    <div role="status" className={cx('z-40 flex items-center gap-2 bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900', className)} data-testid="connection-banner">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      {connection === 'offline' ? 'You are offline.' : 'Connection lost. Reconnecting…'} Showing the last information received.
    </div>
  );
}

export function BlueHeader({ eyebrow, title, back, right, children }: { eyebrow?: string; title: string; back?: string | (() => void); right?: ReactNode; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <header className="bg-brand px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5 text-white">
      <div className="flex items-start gap-3">
        {back && (
          <button
            type="button"
            onClick={() => (typeof back === 'string' ? navigate(back) : back())}
            className="-ml-1.5 flex size-11 shrink-0 items-center justify-center rounded-xl hover:bg-white/15"
            aria-label="Go back"
          >
            <ArrowLeft className="size-5" />
          </button>
        )}
        <div className="min-w-0 flex-1 pt-0.5">
          {eyebrow && <p className="mb-1 text-xs font-medium text-white">{eyebrow}</p>}
          <h1 className="text-[22px] leading-tight font-extrabold tracking-tight break-words">{title}</h1>
        </div>
        {right && <div className="shrink-0">{right}</div>}
      </div>
      {children}
    </header>
  );
}

export interface BottomNavItem {
  to: string;
  label: string;
  icon: ReactNode;
  badge?: number;
  end?: boolean;
}

export function BottomNav({ items }: { items: BottomNavItem[] }) {
  return (
    <nav className="sticky bottom-0 z-20 flex shrink-0 items-stretch justify-around border-t border-line bg-white px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] device:pb-3" aria-label="Main navigation">
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end}
          className={({ isActive }) =>
            cx('relative flex min-h-12 min-w-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-semibold transition-colors', isActive ? 'text-brand' : 'text-muted hover:text-ink')
          }
        >
          {({ isActive }) => (
            <>
              <span className={cx('relative flex h-7 w-12 items-center justify-center rounded-full transition-colors', isActive && 'bg-brand-light')}>
                {it.icon}
                {!!it.badge && (
                  <span className="absolute -top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-extrabold text-white" aria-label={`${it.badge} new`}>
                    {it.badge > 9 ? '9+' : it.badge}
                  </span>
                )}
              </span>
              {it.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cx('flex flex-1 flex-col px-5 pt-4 pb-6', className)}>{children}</main>;
}
