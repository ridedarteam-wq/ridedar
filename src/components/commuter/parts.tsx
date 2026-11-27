import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, ChevronRight, MapPin, Navigation } from 'lucide-react';
import type { DbView, Route, RouteDirection, Trip } from '../../types';
import { areaLabelFor } from '../../lib/geo';
import { formatTime, timeAgo } from '../../lib/time';
import { directionShortLabel, openTripsFor } from '../../lib/trips';
import { tripView } from '../../hooks/useTripView';
import { Card, DirectionPill, GpsBadge, LinkButton, Pill, TripStatusPill } from '../ui';

/** Lists the four corridors (never merged into one continuous route). */
export function RouteList({ db }: { db: DbView }) {
  return (
    <ul className="space-y-3">
      {db.routes.map((r) => {
        const out = openTripsFor(db, r.id, 'outbound').length;
        const inb = openTripsFor(db, r.id, 'inbound').length;
        const coop = db.cooperatives.find((c) => c.id === r.cooperativeId);
        return (
          <li key={r.id}>
            <Link to={`/app/routes/${r.id}`} className="flex items-center gap-3 rounded-[14px] border border-line bg-white p-4 shadow-[0_1px_4px_rgba(0,0,0,0.04)] hover:border-[#afccec]">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: r.color }}>
                <MapPin className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-[15px] text-ink">{r.name}</strong>
                <span className="block truncate text-xs text-muted">{coop?.name}</span>
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  <Pill tone={out ? 'blue' : 'gray'} className="!text-[11px]">
                    {out} outbound active
                  </Pill>
                  <Pill tone={inb ? 'purple' : 'gray'} className="!text-[11px]">
                    {inb} inbound active
                  </Pill>
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-gray-400" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Persistent strip showing the selected route and direction on every subsequent screen. */
export function DirectionStrip({ route, direction }: { route: Route; direction: RouteDirection }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-black/15 px-3 py-2 text-[13px] font-semibold">
      <DirectionPill direction={direction} />
      <span className="flex items-center gap-1.5">
        {direction === 'outbound' ? 'Naga City' : route.municipality}
        <ArrowRight className="size-3.5" aria-hidden />
        {direction === 'outbound' ? route.municipality : 'Naga City'}
      </span>
    </div>
  );
}

/** Schedule information without invented times. */
export function ScheduleInfo({ route, direction }: { route: Route; direction: RouteDirection }) {
  return (
    <div className="space-y-2">
      {route.variants.map((v) => {
        const times = v.departures[direction];
        return (
          <Card key={v.id} className="!p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">{v.name}</strong>
              <Pill tone={v.isRural ? 'orange' : 'blue'} className="!text-[10px]">
                {v.isRural ? 'Rural service' : 'Main route'}
              </Pill>
            </div>
            {v.note && <p className="mt-1 text-xs text-muted">{v.note}</p>}
            <div className="mt-2 flex items-start gap-2 text-xs text-ink-2">
              <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-brand" aria-hidden />
              <span>
                <span className="font-semibold">Operating days:</span> {v.operatingDays || 'Not recorded'}
                <br />
                <span className="font-semibold">{direction === 'outbound' ? 'Departures from LCC' : `Departures from ${route.municipality}`}:</span>{' '}
                {times.length ? times.join(', ') : <em>Schedule to be confirmed by the cooperative</em>}
              </span>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

/** Active jeepney card for Route Availability. */
export function JeepneyCard({ db, trip, now }: { db: DbView; trip: Trip; now: number }) {
  const v = tripView(db, trip.id, now);
  if (!v) return null;
  const stale = v.freshness === 'stale' || v.freshness === 'unavailable';
  return (
    <Card className="!p-4" data-testid={`jeepney-card-${trip.vehicleId}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[19px] leading-tight font-extrabold text-ink">
            {trip.vehicleId}
            {v.vehicle?.plateNumber && <span className="ml-2 align-middle text-sm font-bold text-muted">· {v.vehicle.plateNumber}</span>}
          </p>
          <p className="text-xs text-muted">
            {v.route.name}
            {v.variant?.isRural ? ` · ${v.variant.name}` : ''}
          </p>
        </div>
        <TripStatusPill status={v.status} direction={trip.direction} />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <DirectionPill direction={trip.direction} />
        <Pill tone="gray">{directionShortLabel(v.route, trip.direction)}</Pill>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
        <div className="min-w-0">
          <dt className="text-xs text-muted">Driver</dt>
          <dd className="truncate font-semibold" data-testid="jeepney-card-driver">
            {v.driver?.fullName ?? 'Not available'}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs text-muted">Cooperative</dt>
          <dd className="truncate font-semibold">{v.cooperative?.name ?? '—'}</dd>
        </div>
      </dl>
      <dl className="mt-3 space-y-1.5 rounded-[10px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-[13px]">
        <div className="flex items-start justify-between gap-2">
          <dt className="text-muted">{stale ? 'Last known position' : 'Latest GPS position'}</dt>
          <dd className="text-right font-semibold">{v.location ? areaLabelFor(v.location.coordinates, v.route.stops) : 'No GPS data yet'}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted">Last GPS update</dt>
          <dd>
            <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.location?.source === 'simulated'} />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted">Estimated arrival</dt>
          <dd className="font-semibold">
            {v.eta ? `~${v.eta.minutes} min (${formatTime(now + v.eta.minutes * 60_000)})` : trip.lifecycle === 'available' ? 'Not yet departed' : 'Unavailable'}
          </dd>
        </div>
      </dl>
      {v.freshness === 'unavailable' && v.location && (
        <p className="mt-2 text-xs font-semibold text-red-700">Location is {timeAgo(v.location.timestamp, now)} old and may no longer be accurate.</p>
      )}
      <LinkButton to={`/app/track/${trip.id}`} block size="sm" className="mt-3 !min-h-11 !text-sm">
        <Navigation className="size-4" aria-hidden /> Track Trip
      </LinkButton>
    </Card>
  );
}
