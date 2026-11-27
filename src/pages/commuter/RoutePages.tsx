import { useMemo } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, BusFront, Clock, Share2 } from 'lucide-react';
import type { RouteDirection } from '../../types';
import { BlueHeader, PageBody } from '../../components/layout/MobileShell';
import { Card, EmptyState, LinkButton, Notice, SectionCaption, cx } from '../../components/ui';
import { DirectionStrip, JeepneyCard, RouteList, ScheduleInfo } from '../../components/commuter/parts';
import { MapView, type MapMarkerSpec } from '../../components/map/MapView';
import { jeepneyMarker, routeLine, stopMarkers } from '../../components/map/builders';
import { useCurrentUser, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { directionShortLabel, openTripsFor } from '../../lib/trips';

/** Commuter Dashboard (Figma 1:3271) */
export function CommuterHomePage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const now = useNow(5000);
  const myShares = db.shares.filter((s) => s.commuterId === user.id && s.status === 'active' && s.expiresAt > now);
  return (
    <>
      <BlueHeader eyebrow="LCC Transport Terminal · Naga City" title={`Hi, ${user.fullName.split(' ')[0]}!`} />
      <PageBody>
        <section className="mb-5 rounded-[18px] bg-gradient-to-br from-brand to-[#0050a5] p-5 text-white shadow-[0_8px_22px_rgba(0,105,217,0.3)]">
          <h2 className="text-lg font-bold">Where are you going?</h2>
          <p className="mt-1 mb-3.5 text-[13px] text-white">Pick a route, then choose Outbound (from Naga) or Inbound (to Naga) to see active jeepneys.</p>
          <LinkButton to="/app/routes" variant="accent" block>
            Select Route <ArrowRight className="size-4" aria-hidden />
          </LinkButton>
        </section>

        {/* An active waiting signal is shown by the persistent bar above the navigation. */}
        {myShares.length > 0 && (
          <Link to="/app/sharing" className="mb-3 flex items-center gap-3 rounded-[14px] border border-brand/25 bg-brand-subtle p-4">
            <Share2 className="size-6 shrink-0 text-brand" aria-hidden />
            <span className="flex-1 text-sm">
              <strong className="block">Trip Companion is sharing</strong>
              <span className="text-xs text-brand-dark">
                {myShares.length} active link{myShares.length > 1 ? 's' : ''} · Manage sharing
              </span>
            </span>
            <ArrowRight className="size-4 text-brand" aria-hidden />
          </Link>
        )}

        <SectionCaption>Routes from LCC Terminal</SectionCaption>
        <RouteList db={db} />
        <Link to="/app/sharing" className="mt-4 text-center text-sm font-bold text-brand hover:underline">
          Manage Trip Companion sharing
        </Link>
      </PageBody>
    </>
  );
}

/** View Route — list of the four corridors. */
export function CommuterRoutesPage() {
  const db = useDb();
  return (
    <>
      <BlueHeader eyebrow="Step 1 of 3" title="Select Route" back="/app/home" />
      <PageBody>
        <p className="mb-3 text-[13px] text-ink-2">Each corridor runs separately between its municipality and LCC Transport Terminal, Naga City.</p>
        <RouteList db={db} />
      </PageBody>
    </>
  );
}

/** Choose Travel Direction */
export function RouteDirectionPage() {
  const { routeId } = useParams();
  const db = useDb();
  const navigate = useNavigate();
  const route = db.routes.find((r) => r.id === routeId);
  const markers = useMemo(() => (route ? stopMarkers(route) : []), [route]);
  const lines = useMemo(() => (route ? [routeLine(route)] : []), [route]);
  if (!route) return <Navigate to="/app/routes" replace />;

  const options: { dir: RouteDirection; title: string; from: string; to: string }[] = [
    { dir: 'outbound', title: 'Outbound', from: 'Naga City (LCC Terminal)', to: route.municipality },
    { dir: 'inbound', title: 'Inbound', from: route.municipality, to: 'Naga City (LCC Terminal)' },
  ];

  return (
    <>
      <BlueHeader eyebrow={`Step 2 of 3 · ${route.name}`} title="Choose Travel Direction" back="/app/routes" />
      <PageBody>
        <div className="grid gap-3" role="group" aria-label="Travel direction">
          {options.map((o) => {
            const count = openTripsFor(db, route.id, o.dir).length;
            return (
              <button
                key={o.dir}
                type="button"
                onClick={() => navigate(`/app/routes/${route.id}/${o.dir}`)}
                className={cx(
                  'rounded-2xl border-2 bg-white p-4 text-left transition hover:shadow-[0_8px_20px_rgba(0,105,217,0.12)]',
                  o.dir === 'outbound' ? 'border-brand/30 hover:border-brand' : 'border-violet-300 hover:border-violet-500',
                )}
                data-testid={`direction-${o.dir}`}
              >
                <span className={cx('text-[11px] font-extrabold tracking-wider uppercase', o.dir === 'outbound' ? 'text-brand' : 'text-violet-700')}>{o.title}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2 text-[17px] font-extrabold text-ink">
                  {o.dir === 'outbound' ? 'Naga City' : route.municipality}
                  <ArrowRight className="size-4" aria-hidden />
                  {o.dir === 'outbound' ? route.municipality : 'Naga City'}
                </span>
                <span className="mt-1 block text-xs text-muted">
                  From {o.from} to {o.to}
                </span>
                <span className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-ink-2">
                  <BusFront className="size-3.5" aria-hidden /> {count} active jeepney{count === 1 ? '' : 's'}
                </span>
              </button>
            );
          })}
        </div>
        <SectionCaption>Route map</SectionCaption>
        <MapView className="h-56" markers={markers} lines={lines} fitKey={route.id} ariaLabel={`Map of ${route.name}`} />
        <p className="mt-2 text-xs text-muted">{route.geometry.sourceNote}</p>
      </PageBody>
    </>
  );
}

/** Route Availability — active jeepneys for ONE route and ONE direction. */
export function RouteAvailabilityPage() {
  const { routeId, direction } = useParams();
  const db = useDb();
  const now = useNow(5000);
  const navigate = useNavigate();
  const route = db.routes.find((r) => r.id === routeId);
  const dir = direction === 'outbound' || direction === 'inbound' ? direction : null;
  const trips = route && dir ? openTripsFor(db, route.id, dir) : [];
  const tripKey = trips.map((t) => t.id).join(',');

  const markers = useMemo<MapMarkerSpec[]>(() => {
    if (!route) return [];
    const list: MapMarkerSpec[] = [...stopMarkers(route)];
    for (const t of trips) {
      const m = jeepneyMarker(db, t, now, { onClick: () => navigate(`/app/track/${t.id}`) });
      if (m) list.push(m);
    }
    return list;
  }, [db, now, route, tripKey]);
  const lines = useMemo(() => (route ? [routeLine(route)] : []), [route]);

  if (!route) return <Navigate to="/app/routes" replace />;
  if (!dir) return <Navigate to={`/app/routes/${route.id}`} replace />;

  return (
    <>
      <BlueHeader eyebrow={`Step 3 of 3 · ${route.name}`} title="Route Availability" back={`/app/routes/${route.id}`}>
        <DirectionStrip route={route} direction={dir} />
      </BlueHeader>
      <PageBody>
        <div className="mb-3 flex items-center justify-between gap-2">
          <SectionCaption className="!m-0">Active jeepneys · {directionShortLabel(route, dir)}</SectionCaption>
          <Link to={`/app/routes/${route.id}/${dir === 'outbound' ? 'inbound' : 'outbound'}`} className="shrink-0 text-xs font-bold text-brand hover:underline">
            Switch to {dir === 'outbound' ? 'Inbound' : 'Outbound'}
          </Link>
        </div>
        {trips.length === 0 ? (
          <EmptyState icon={<BusFront className="size-6" />} title="No active jeepneys right now">
            No {dir} jeepney on the {route.name} route has started a trip yet. Check the schedule below or try again later.
          </EmptyState>
        ) : (
          <>
            <MapView className="mb-3 h-52" markers={markers} lines={lines} fitKey={`${route.id}-${dir}`} ariaLabel={`Active ${dir} jeepneys on ${route.name}`} />
            <div className="space-y-3" data-testid="active-jeepney-list">
              {trips.map((t) => (
                <JeepneyCard key={t.id} db={db} trip={t} now={now} />
              ))}
            </div>
          </>
        )}
        <Notice className="mt-4">
          <span className="flex gap-2">
            <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
            Positions marked “Simulated GPS” are generated for system evaluation, not reported by a real vehicle. Stale or unavailable positions are always labelled.
          </span>
        </Notice>
        <SectionCaption>Schedule information</SectionCaption>
        <ScheduleInfo route={route} direction={dir} />
        <Card className="mt-3 !p-3 text-xs text-muted">Departure times appear only after the cooperative confirms them with the LCC Terminal Administrator.</Card>
      </PageBody>
    </>
  );
}
