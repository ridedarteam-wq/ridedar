/**
 * Commuter History: every waiting signal the commuter sent, with the jeepney trip it was linked to.
 * The waiting signal (ended by the commuter) and the trip (ended by the driver) are shown as two
 * separate statuses. RideDar does not record whether the commuter boarded.
 */
import { Link } from 'react-router-dom';
import { ArrowRight, History as HistoryIcon, Info } from 'lucide-react';
import { BlueHeader, PageBody } from '../../components/layout/MobileShell';
import { Card, EmptyState, LinkButton, Pill } from '../../components/ui';
import { useCurrentUser, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { commuterHistory, tripStatusLabel, waitingStatusLabel, type HistoryItem } from '../../lib/history';
import { formatTime } from '../../lib/time';
import { directionKindLabel, directionShortLabel } from '../../lib/trips';

const longDate = (t: number) => new Date(t).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-0.5 text-[13px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="text-right font-semibold text-ink">{children}</dd>
    </div>
  );
}

export function HistoryCard({ item, now }: { item: HistoryItem; now: number }) {
  const { signal, trip, vehicle, driver, route } = item;
  const ws = waitingStatusLabel(signal, now);
  const ts = tripStatusLabel(trip);
  const isActive = ws.label === 'Active';
  return (
    <li>
      <Card className={isActive ? 'border-brand/40' : ''} data-testid={`history-${signal.id}`}>
        <div className="mb-1 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-lg leading-tight font-extrabold text-ink">
              {signal.vehicleId}
              {vehicle?.plateNumber && <span className="ml-1.5 text-sm font-semibold text-muted">{vehicle.plateNumber}</span>}
            </p>
            <p className="text-[13px] font-semibold text-ink-2">
              {route ? directionShortLabel(route, signal.direction) : signal.routeId} · {directionKindLabel(signal.direction)}
            </p>
          </div>
          <span className="shrink-0 text-xs text-muted">{longDate(signal.createdAt)}</span>
        </div>
        <dl className="mt-2 border-t border-line pt-2">
          <Row label="Driver">{driver?.fullName ?? 'Not available'}</Row>
          <Row label="Cooperative">{item.cooperativeName}</Row>
          <Row label="Waiting signal">
            <span data-testid="history-signal-status">
              <Pill tone={ws.tone} pulse={isActive}>
                {ws.label}
              </Pill>
            </span>
          </Row>
          <Row label="Signal sent">{formatTime(signal.createdAt)}</Row>
          {signal.closedAt && <Row label="Signal ended">{formatTime(signal.closedAt)}</Row>}
          <Row label="Jeepney trip">
            <span data-testid="history-trip-status">
              <Pill tone={ts.tone}>{ts.label}</Pill>
            </span>
          </Row>
          <Row label="Trip started">{trip?.startedAt ? formatTime(trip.startedAt) : 'Not started'}</Row>
          <Row label="Trip ended">{trip?.endedAt && trip.lifecycle !== 'available' && trip.lifecycle !== 'in_transit' ? formatTime(trip.endedAt) : trip && (trip.lifecycle === 'in_transit' || trip.lifecycle === 'available') ? 'Still running' : '—'}</Row>
        </dl>
        {isActive && (
          <Link to={`/app/tracking/${signal.tripId}`} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand hover:underline">
            Open active waiting request <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
      </Card>
    </li>
  );
}

export function CommuterHistoryPage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const now = useNow(10_000);
  const items = commuterHistory(db, user.id);
  return (
    <>
      <BlueHeader eyebrow="Your activity" title="History" back="/app/profile" />
      <PageBody>
        <p className="mb-3 flex gap-2 rounded-xl border border-line bg-white px-3.5 py-3 text-xs leading-snug text-ink-2">
          <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
          <span>
            Each record shows your <strong>waiting signal</strong> (ended by you with Done Waiting, or when it expired) and the <strong>jeepney trip</strong> it was sent to (ended by the driver). RideDar does not record whether you boarded.
          </span>
        </p>
        {items.length === 0 ? (
          <EmptyState icon={<HistoryIcon className="size-6" />} title="No history yet" action={<LinkButton to="/app/routes">Choose a route</LinkButton>}>
            Waiting signals you send appear here, together with the jeepney’s trip.
          </EmptyState>
        ) : (
          <ul className="space-y-3" data-testid="commuter-history">
            {items.map((it) => (
              <HistoryCard key={it.signal.id} item={it} now={now} />
            ))}
          </ul>
        )}
      </PageBody>
    </>
  );
}
