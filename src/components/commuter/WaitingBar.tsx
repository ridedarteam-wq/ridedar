/**
 * Persistent minimized "I'm Waiting" bar (commuter app).
 *
 * The commuter's active waiting signal lives on the SERVER and reaches this tab through the shared
 * store (role-scoped snapshot + WebSocket refresh), so it survives navigation, Back, reloads and
 * other devices. This bar is mounted once in the commuter layout, above the bottom navigation, and
 * is shown on every commuter page except the waiting details screen itself.
 *
 * - Active signal  → "Waiting for J-014 · San Fernando · Outbound · Signal Active — Tap to View".
 * - Signal closed by the system (trip ended / expired) → a short-lived, dismissible notice so the
 *   commuter learns WHY it disappeared instead of the bar silently vanishing.
 * - Cancelled by the commuter → the bar simply goes away (they did it themselves).
 */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BusFront, ChevronRight, Info, X } from 'lucide-react';
import type { WaitingSignal } from '../../types';
import { useCurrentUser, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { activeSignalForCommuter } from '../../services/rules';
import { timeUntil } from '../../lib/time';
import { directionKindLabel } from '../../lib/trips';

/** How long a system-closed signal stays visible as an "ended" notice. */
const ENDED_NOTICE_MS = 3 * 60_000;
const DISMISSED_KEY = 'rd-waiting-dismissed';

function dismissedIds(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(DISMISSED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

/** The commuter's active waiting signal and, if none, a recently system-closed one. */
export function useWaitingStatus(now: number): { active: WaitingSignal | undefined; ended: WaitingSignal | undefined } {
  const db = useDb();
  const user = useCurrentUser();
  if (!user) return { active: undefined, ended: undefined };
  const active = activeSignalForCommuter(db, user.id, now);
  if (active) return { active, ended: undefined };
  const ended = db.waitingSignals
    .filter((w) => w.commuterId === user.id && (w.status === 'closed' || w.status === 'expired' || (w.status === 'active' && w.expiresAt <= now)))
    .filter((w) => now - (w.closedAt ?? w.expiresAt) < ENDED_NOTICE_MS)
    .sort((a, b) => (b.closedAt ?? b.expiresAt) - (a.closedAt ?? a.expiresAt))[0];
  return { active: undefined, ended };
}

export function WaitingBar() {
  const db = useDb();
  const now = useNow(5000);
  const { pathname } = useLocation();
  const { active, ended } = useWaitingStatus(now);
  const [dismissed, setDismissed] = useState<string[]>(dismissedIds);
  useEffect(() => {
    try {
      sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed.slice(-20)));
    } catch {
      /* storage unavailable: dismissal lasts for this page view only */
    }
  }, [dismissed]);

  const signal = active ?? (ended && !dismissed.includes(ended.id) ? ended : undefined);
  if (!signal) return null;
  // The full waiting details screen (and the confirm step) already show everything.
  if (pathname === `/app/tracking/${signal.tripId}` || pathname === `/app/track/${signal.tripId}/wait`) return null;

  const route = db.routes.find((r) => r.id === signal.routeId);
  const place = `${route?.municipality ?? signal.routeId} · ${directionKindLabel(signal.direction)}`;

  if (active) {
    return (
      <section aria-label="Active waiting request" className="px-3 pt-2 pb-1.5" data-testid="waiting-bar">
        <Link
          to={`/app/tracking/${active.tripId}`}
          className="group flex min-h-16 items-center gap-3 rounded-2xl bg-brand px-3.5 py-2.5 text-white shadow-[0_8px_20px_-6px_rgba(0,105,217,0.65)] outline-offset-2 transition-colors hover:bg-brand-hover focus-visible:outline-3 focus-visible:outline-accent"
        >
          <span className="relative flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-brand-dark" aria-hidden>
            <BusFront className="size-6" />
            <span className="absolute -top-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-white">
              <span className="pulse-dot" />
            </span>
          </span>
          {/* The visible text IS the link's accessible name (WCAG 2.5.3 Label in Name); the
              separators are read as pauses and a hidden suffix says what activating it does. */}
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[15px] leading-tight font-extrabold">Waiting for {active.vehicleId}</strong>
            <span className="block truncate text-xs text-white">
              <span className="sr-only">, </span>
              {place}
            </span>
            <span className="mt-0.5 block truncate text-xs font-bold">
              <span className="sr-only">. </span>Signal Active — Tap to View <span className="font-medium text-white">· expires {timeUntil(active.expiresAt, now)}</span>
              <span className="sr-only">. Opens your waiting details.</span>
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      </section>
    );
  }

  const reason = signal.status === 'expired' || signal.status === 'active' ? 'It expired.' : `${signal.closedReason ?? 'It was closed'}.`;
  return (
    <section aria-label="Waiting request ended" className="px-3 pt-2 pb-1.5" data-testid="waiting-bar-ended">
      <div role="status" className="flex items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-2.5 shadow-[0_6px_18px_-8px_rgba(15,23,42,0.35)]">
        <Info className="size-5 shrink-0 text-muted" aria-hidden />
        <Link to={`/app/tracking/${signal.tripId}`} className="min-w-0 flex-1 rounded-md text-sm hover:underline">
          <strong className="block text-ink">Waiting signal for {signal.vehicleId} ended</strong>
          <span className="block text-xs text-ink-2">
            {place} · {reason}
          </span>
        </Link>
        <button type="button" className="flex size-10 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-gray-100 hover:text-ink" aria-label="Dismiss" onClick={() => setDismissed((d) => [...d, signal.id])}>
          <X className="size-4" />
        </button>
      </div>
    </section>
  );
}
