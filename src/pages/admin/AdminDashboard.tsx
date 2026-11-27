import { Link } from 'react-router-dom';
import { BusFront, CheckCircle2, ChartColumn, MapPin, Navigation, Radio, Repeat, UserRound, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, EmptyState, GpsBadge, Pill } from '../../components/ui';
import { useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { computeLegTotals, ETA_UNAVAILABLE_TEXT, incomingToLcc, lccArrivals, returnTripLabel, type IncomingJeepney, type LccArrival } from '../../lib/reports';
import { dayKey, formatTime, timeAgo } from '../../lib/time';
import { directionShortLabel, isOpenTrip } from '../../lib/trips';
import { AdminSection, Metric, TableWrap } from './AdminLayout';

const minutesText = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

function DriverCell({ id, name, substitute }: { id: string; name: string; substitute: boolean }) {
  return (
    <>
      <Link to={`/admin/drivers/${encodeURIComponent(id)}`} className="font-semibold hover:underline">
        {name}
      </Link>
      {substitute && (
        <Pill tone="purple" className="mt-1 !px-2 !py-0.5 !text-[11px]">
          Substitute
        </Pill>
      )}
    </>
  );
}

/**
 * ACTUAL arrivals at LCC Terminal (past events). An arrival is recorded when the driver confirms
 * End Trip on an inbound leg. "Arrived N min ago" is elapsed time since that record, never an estimate.
 */
export function ArrivalsTable({ arrivals, now }: { arrivals: LccArrival[]; now: number }) {
  if (arrivals.length === 0) return <EmptyState icon={<MapPin className="size-6" />} title="No recorded arrivals at LCC Terminal in this period" />;
  return (
    <TableWrap label="Recently arrived jeepneys at LCC Terminal">
      <thead>
        <tr>
          <th scope="col">Jeepney</th>
          <th scope="col">Trip driver</th>
          <th scope="col">Cooperative</th>
          <th scope="col">Actual arrival (recorded)</th>
          <th scope="col">Since arrival</th>
          <th scope="col">Last recorded update</th>
          <th scope="col">Next departure</th>
        </tr>
      </thead>
      <tbody data-testid="lcc-arrivals">
        {arrivals.map((a) => (
          <tr key={a.tripId}>
            <td className="whitespace-nowrap">
              <Link to={`/admin/jeepneys/${encodeURIComponent(a.vehicleId)}`} className="font-extrabold text-brand hover:underline">
                {a.vehicleId}
              </Link>
              <span className="block text-xs text-muted">{a.plateNumber}</span>
            </td>
            <td>
              <DriverCell id={a.driverId} name={a.driverName} substitute={a.assignmentType === 'substitute'} />
            </td>
            <td>
              {a.cooperativeName}
              <span className="block text-xs text-muted">From {a.previousOrigin}</span>
            </td>
            <td className="font-semibold whitespace-nowrap">{formatTime(a.actualArrivalAt)}</td>
            <td className="whitespace-nowrap" data-testid={`arrived-ago-${a.vehicleId}`}>
              <strong>Arrived {minutesText(a.minutesSinceArrival)} ago</strong>
            </td>
            <td className="whitespace-nowrap text-muted">{a.lastGpsAt ? timeAgo(a.lastGpsAt, now) : '—'}</td>
            <td>
              <Pill tone={a.returnTrip.kind === 'not_confirmed' ? 'gray' : a.returnTrip.kind === 'departed' ? 'blue' : 'green'}>
                {a.returnTrip.kind === 'not_confirmed' ? 'Next departure not confirmed' : returnTripLabel(a.returnTrip)}
                {a.returnTrip.kind === 'departed' ? ` ${formatTime(a.returnTrip.departedAt)}` : ''}
              </Pill>
            </td>
          </tr>
        ))}
      </tbody>
    </TableWrap>
  );
}

const INCOMING_STATUS: Record<string, { tone: 'green' | 'orange' | 'blue' | 'gray' | 'red' | 'purple'; label: string }> = {
  available: { tone: 'gray', label: 'Waiting at origin' },
  in_transit: { tone: 'blue', label: 'In Transit' },
  approaching: { tone: 'orange', label: 'Approaching' },
  arrived: { tone: 'purple', label: 'At LCC' },
  gps_unavailable: { tone: 'red', label: 'GPS Unavailable' },
};

/**
 * Jeepneys travelling TO LCC Terminal right now (future, ESTIMATED arrivals). Text, not a map: the
 * terminal staff's question is "is a jeepney coming, and when?". No time is shown without a live fix.
 */
export function IncomingJeepneysTable({ rows, now }: { rows: IncomingJeepney[]; now: number }) {
  if (rows.length === 0) {
    return (
      <EmptyState icon={<BusFront className="size-6" />} title="No jeepneys are heading to LCC Terminal right now">
        Inbound trips appear here as soon as a driver activates or starts one.
      </EmptyState>
    );
  }
  return (
    <TableWrap label="Incoming jeepneys to LCC Terminal">
      <thead>
        <tr>
          <th scope="col">Jeepney</th>
          <th scope="col">Current driver</th>
          <th scope="col">Cooperative · operator</th>
          <th scope="col">Origin · direction</th>
          <th scope="col">Trip status</th>
          <th scope="col">ETA to LCC</th>
          <th scope="col">Latest GPS update</th>
        </tr>
      </thead>
      <tbody data-testid="incoming-lcc">
        {rows.map((r) => {
          const st = r.status === 'in_transit' && r.freshness === 'stale' ? { tone: 'orange' as const, label: 'In Transit (GPS delayed)' } : (INCOMING_STATUS[r.status] ?? { tone: 'gray' as const, label: r.status });
          return (
            <tr key={r.tripId} data-testid={`incoming-${r.vehicleId}`}>
              <td className="whitespace-nowrap">
                <Link to={`/admin/jeepneys/${encodeURIComponent(r.vehicleId)}`} className="text-base font-extrabold text-brand hover:underline">
                  {r.vehicleId}
                </Link>
                <span className="block text-xs text-muted">{r.plateNumber}</span>
              </td>
              <td>
                <DriverCell id={r.driverId} name={r.driverName} substitute={r.assignmentType === 'substitute'} />
              </td>
              <td>
                {r.cooperativeName}
                <span className="block text-xs text-muted">Operator: {r.operatorName ?? 'not recorded'}</span>
              </td>
              <td>
                <strong>{r.originMunicipality}</strong>
                <span className="block text-xs text-muted">Inbound → LCC Terminal</span>
              </td>
              <td>
                <Pill tone={st.tone} pulse={r.status === 'approaching'}>
                  {st.label}
                </Pill>
              </td>
              <td className="whitespace-nowrap" data-testid={`eta-${r.vehicleId}`}>
                {r.eta.kind === 'estimate' ? (
                  <>
                    <strong className="text-base text-ink">Arriving in {r.eta.minutes} min</strong>
                    <span className="block text-xs text-muted">≈ {formatTime(now + r.eta.minutes * 60_000)} · estimate</span>
                  </>
                ) : (
                  <>
                    <strong className="text-muted">ETA unavailable</strong>
                    <span className="block text-xs text-muted">{ETA_UNAVAILABLE_TEXT[r.eta.reason]}</span>
                  </>
                )}
              </td>
              <td>
                <GpsBadge freshness={r.freshness} timestamp={r.lastGpsAt} now={now} simulated={r.simulated} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </TableWrap>
  );
}

/** One-line answer for "is anything coming?" above the table. */
function IncomingSummary({ rows }: { rows: IncomingJeepney[] }) {
  const next = rows.find((r) => r.eta.kind === 'estimate');
  const withoutEta = rows.filter((r) => r.eta.kind === 'unavailable' && r.eta.reason !== 'not_departed' && r.eta.reason !== 'at_terminal').length;
  return (
    <p className="mb-3 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-2" role="status" data-testid="incoming-summary">
      <strong className="text-ink">
        {rows.length} jeepney{rows.length === 1 ? '' : 's'} heading to LCC
      </strong>
      {next && next.eta.kind === 'estimate' ? (
        <>
          {' '}
          · next estimated: <strong className="text-ink">{next.vehicleId}</strong> from {next.originMunicipality} in about {next.eta.minutes} min
        </>
      ) : rows.length ? (
        ' · no reliable arrival estimate right now'
      ) : null}
      {withoutEta > 0 && <> · {withoutEta} without a current GPS fix</>}
    </p>
  );
}

export function IncomingSection({ now }: { now: number }) {
  const db = useDb();
  const rows = incomingToLcc(db, now);
  return (
    <AdminSection
      title="Incoming Jeepneys to LCC Terminal"
      description="Active inbound trips. ETAs are estimates from the latest live GPS fix and the route’s typical speed; they are shown as “ETA unavailable” when the location is stale or lost."
    >
      <IncomingSummary rows={rows} />
      <IncomingJeepneysTable rows={rows} now={now} />
    </AdminSection>
  );
}

export function AdminDashboardPage() {
  const db = useDb();
  const now = useNow(10000);
  const today = dayKey(now);
  const open = db.trips.filter(isOpenTrip);
  const inTransit = db.trips.filter((t) => t.lifecycle === 'in_transit');
  const completedToday = db.trips.filter((t) => t.lifecycle === 'completed' && t.endedAt && dayKey(t.endedAt) === today);
  const arrivals = lccArrivals(db, now, 6 * 60);
  const recentCompleted = db.trips.filter((t) => t.lifecycle === 'completed' && t.endedAt).sort((a, b) => b.endedAt! - a.endedAt!).slice(0, 6);
  const important = db.adminNotifications.filter((n) => !n.read).slice(0, 5);

  const perRoute = db.routes.map((r) => ({ name: r.municipality, legs: completedToday.filter((t) => t.routeId === r.id).length }));
  const todayTotals = computeLegTotals(completedToday);
  const ic = 'size-5';

  return (
    <>
      {/* The terminal's main question first: which jeepneys are coming to LCC, and which just arrived. */}
      <IncomingSection now={now} />

      <AdminSection
        title="Recently arrived at LCC Terminal"
        description="Actual arrivals, recorded when the driver ends an inbound trip at LCC (last 6 hours). “Arrived N min ago” is elapsed time, not an estimate. A next departure is shown only after the driver actually starts one."
        actions={<Link className="text-sm font-bold text-brand hover:underline" to="/admin/active-trips">All active trips →</Link>}
      >
        <ArrivalsTable arrivals={arrivals} now={now} />
      </AdminSection>

      <div className="mb-7 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <Metric icon={<UserRound className={ic} />} value={db.drivers.length} label="Registered drivers" />
        <Metric icon={<BusFront className={ic} />} value={db.vehicles.length} label="Registered jeepneys" />
        <Metric icon={<Radio className={ic} />} value={open.length} label="Active jeepneys" hint="Trip activated or in transit" />
        <Metric icon={<Navigation className={ic} />} value={inTransit.length} label="Trips in progress" />
        <Metric icon={<CheckCircle2 className={ic} />} value={completedToday.length} label="Completed legs today" />
        <Metric icon={<Repeat className={ic} />} value={todayTotals.rounds} label="Full rounds today" hint="Matched outbound + return legs" />
        <Metric icon={<MapPin className={ic} />} value={arrivals.filter((a) => dayKey(a.actualArrivalAt) === today).length} label="LCC arrivals today" accent />
        <Metric icon={<Users className={ic} />} value={db.commuterCount ?? 0} label="Registered commuters" />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <AdminSection title="Cooperative summaries" description="Today’s activity for each cooperative.">
          <div className="grid gap-3 sm:grid-cols-2">
            {db.cooperatives.map((c) => {
              const route = db.routes.find((r) => r.id === c.routeId);
              const trips = db.trips.filter((t) => db.routes.find((r) => r.id === t.routeId)?.cooperativeId === c.id);
              const done = trips.filter((t) => t.lifecycle === 'completed' && t.endedAt && dayKey(t.endedAt) === today);
              const totals = computeLegTotals(done);
              return (
                <Card key={c.id} className="!p-4">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: route?.color }} aria-hidden />
                    <div className="min-w-0">
                      <p className="text-sm leading-snug font-extrabold">{c.name}</p>
                      <p className="text-xs text-muted">
                        {route?.name} · Chairman: {c.chairmanName ?? 'not yet recorded'}
                      </p>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-4 gap-1.5 text-center">
                    {[
                      ['Active', trips.filter(isOpenTrip).length],
                      ['Legs', totals.legs],
                      ['Rounds', totals.rounds],
                      ['Units', db.vehicles.filter((v) => v.cooperativeId === c.id).length],
                    ].map(([k, v]) => (
                      <div key={k} className="rounded-lg bg-paper px-1 py-1.5">
                        <dd className="text-base font-extrabold text-ink tabular-nums">{v}</dd>
                        <dt className="text-[11px] text-muted">{k}</dt>
                      </div>
                    ))}
                  </dl>
                </Card>
              );
            })}
          </div>
        </AdminSection>

        <AdminSection title="Completed trip legs today, by route">
          {completedToday.length === 0 ? (
            <EmptyState icon={<ChartColumn className="size-6" />} title="No completed trip legs yet today">
              The chart appears after drivers end their first trips today.
            </EmptyState>
          ) : (
          <Card className="h-64 !p-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={perRoute} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#eef0f3" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(0,105,217,0.06)' }} formatter={(v) => [v, 'Completed legs']} />
                <Bar dataKey="legs" fill="#0069D9" radius={[4, 4, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
          )}
        </AdminSection>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <AdminSection title="Recent completed trips" actions={<Link className="text-sm font-bold text-brand hover:underline" to="/admin/trip-history">All history →</Link>}>
          {recentCompleted.length === 0 ? (
            <EmptyState title="No completed trips yet" />
          ) : (
          <Card className="!p-0">
            <ul className="divide-y divide-slate-100">
              {recentCompleted.map((t) => {
                const r = db.routes.find((x) => x.id === t.routeId)!;
                return (
                  <li key={t.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span>
                      <strong>{t.vehicleId}</strong> · {directionShortLabel(r, t.direction)}
                    </span>
                    <span className="text-xs text-muted">{timeAgo(t.endedAt!, now)}</span>
                  </li>
                );
              })}
            </ul>
          </Card>
          )}
        </AdminSection>
        <AdminSection title="Important notifications" actions={<Link className="text-sm font-bold text-brand hover:underline" to="/admin/notifications">All notifications →</Link>}>
          {important.length === 0 ? (
            <EmptyState title="All caught up" />
          ) : (
            <Card className="!p-0">
              <ul className="divide-y divide-slate-100">
                {important.map((n) => (
                  <li key={n.id} className="px-4 py-3 text-sm">
                    <strong>{n.title}</strong>
                    <span className="block text-xs text-muted">
                      {n.message} · {timeAgo(n.createdAt, now)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </AdminSection>
      </div>
    </>
  );
}
