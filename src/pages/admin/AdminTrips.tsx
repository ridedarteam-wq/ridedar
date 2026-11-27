import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio } from 'lucide-react';
import { DirectionPill, EmptyState, Field, GpsBadge, Pill, SelectField, TripStatusPill } from '../../components/ui';
import { useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { tripView } from '../../hooks/useTripView';
import { activeSignalsForTrip } from '../../services/rules';
import { computeLegTotals } from '../../lib/reports';
import { dayKey, formatDate, formatDuration, formatTime } from '../../lib/time';
import { destinationName, directionShortLabel, isOpenTrip } from '../../lib/trips';
import { AdminSection, Filters, Metric, TableWrap } from './AdminLayout';
import { IncomingSection } from './AdminDashboard';

export function AdminActiveTripsPage() {
  const db = useDb();
  const now = useNow(3000);
  const [routeId, setRouteId] = useState('');
  const [direction, setDirection] = useState('');
  const trips = db.trips.filter((t) => isOpenTrip(t) && (!routeId || t.routeId === routeId) && (!direction || t.direction === direction));
  const views = trips.map((t) => tripView(db, t.id, now)!).filter(Boolean);

  return (
    <>
      <div className="mb-6 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <Metric value={views.filter((v) => v.trip.direction === 'outbound').length} label="Outbound active" />
        <Metric value={views.filter((v) => v.trip.direction === 'inbound').length} label="Inbound active" />
        <Metric value={views.filter((v) => v.trip.lifecycle === 'available').length} label="Activated, not departed" />
        <Metric value={views.filter((v) => v.status === 'gps_unavailable').length} label="GPS unavailable" />
      </div>
      <Filters>
        <SelectField label="Route" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">All routes</option>
          {db.routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Direction" value={direction} onChange={(e) => setDirection(e.target.value)}>
          <option value="">Both directions</option>
          <option value="outbound">Outbound (from LCC)</option>
          <option value="inbound">Inbound (to LCC)</option>
        </SelectField>
      </Filters>
      {/* Arrival-focused, text-based monitoring for terminal staff (replaces the large map). */}
      <IncomingSection now={now} />
      <AdminSection title="All active trips" description="Both directions, filtered above. Waiting-commuter locations are only shown to the assigned driver; admins see counts only.">
        {views.length === 0 ? (
          <EmptyState icon={<Radio className="size-6" />} title="No active trips match these filters" />
        ) : (
          <TableWrap label="Active trips">
            <thead>
              <tr>
                <th>Jeepney</th>
                <th>Driver</th>
                <th>Route</th>
                <th>Direction</th>
                <th>Status</th>
                <th>Started</th>
                <th>Last GPS update</th>
                <th>Estimated arrival</th>
                <th>Waiting</th>
              </tr>
            </thead>
            <tbody data-testid="admin-active-trips">
              {views.map((v) => (
                <tr key={v.trip.id}>
                  <td className="whitespace-nowrap">
                    <Link to={`/admin/jeepneys/${encodeURIComponent(v.trip.vehicleId)}`} className="font-extrabold text-brand hover:underline">
                      {v.trip.vehicleId}
                    </Link>
                    <span className="block text-xs text-muted">{v.vehicle?.plateNumber}</span>
                  </td>
                  <td>
                    {v.driver ? (
                      <Link to={`/admin/drivers/${encodeURIComponent(v.driver.id)}`} className="hover:underline">
                        {v.driver.fullName}
                      </Link>
                    ) : (
                      v.trip.driverId
                    )}
                    {v.trip.assignmentType === 'substitute' && <Pill tone="purple" className="mt-1 !px-2 !py-0.5 !text-[11px]">Substitute</Pill>}
                  </td>
                  <td>{v.route.name}</td>
                  <td>
                    <DirectionPill direction={v.trip.direction} />
                    <span className="mt-1 block text-xs text-muted">{directionShortLabel(v.route, v.trip.direction)}</span>
                  </td>
                  <td>
                    <TripStatusPill status={v.status} direction={v.trip.direction} />
                  </td>
                  <td>{v.trip.startedAt ? formatTime(v.trip.startedAt) : 'Not departed'}</td>
                  <td>
                    <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.location?.source === 'simulated'} />
                  </td>
                  <td>{v.eta ? `${formatTime(now + v.eta.minutes * 60_000)} at ${destinationName(v.route, v.trip.direction).split(',')[0]} (est.)` : '—'}</td>
                  <td>{activeSignalsForTrip(db, v.trip.id, now).length}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </AdminSection>
    </>
  );
}

export function AdminTripHistoryPage() {
  const db = useDb();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [routeId, setRouteId] = useState('');
  const [direction, setDirection] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const rows = db.trips
    .filter((t) => t.lifecycle === 'completed' && t.endedAt && t.startedAt)
    .filter((t) => (!from || dayKey(t.endedAt!) >= from) && (!to || dayKey(t.endedAt!) <= to))
    .filter((t) => (!routeId || t.routeId === routeId) && (!direction || t.direction === direction) && (!vehicleId || t.vehicleId === vehicleId))
    .sort((a, b) => b.endedAt! - a.endedAt!);
  const totals = computeLegTotals(rows);
  const roundOf = new Map<string, number>();
  totals.roundPairs.forEach(([a, b], i) => {
    roundOf.set(a, i + 1);
    roundOf.set(b, i + 1);
  });

  return (
    <>
      <Filters>
        <Field label="From" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        <Field label="To" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        <SelectField label="Route" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
          <option value="">All routes</option>
          {db.routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Direction" value={direction} onChange={(e) => setDirection(e.target.value)}>
          <option value="">Both</option>
          <option value="outbound">Outbound</option>
          <option value="inbound">Inbound</option>
        </SelectField>
        <SelectField label="Jeepney" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
          <option value="">All jeepneys</option>
          {db.vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.id}
            </option>
          ))}
        </SelectField>
      </Filters>
      <div className="mb-6 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        <Metric value={totals.legs} label="Completed legs" />
        <Metric value={totals.rounds} label="Full rounds (matched)" />
        <Metric value={rows.filter((r) => r.direction === 'outbound').length} label="Departures from LCC" />
        <Metric value={rows.filter((r) => r.direction === 'inbound').length} label="Arrivals at LCC" />
      </div>
      <AdminSection title="Recorded trips">
        <TableWrap label="Trip history">
          <thead>
            <tr>
              <th>Trip</th>
              <th>Date</th>
              <th>Jeepney</th>
              <th>Driver</th>
              <th>Route · direction</th>
              <th>Departed</th>
              <th>Arrived</th>
              <th>Duration</th>
              <th>Round</th>
            </tr>
          </thead>
          <tbody data-testid="admin-trip-history">
            {rows.map((t) => {
              const r = db.routes.find((x) => x.id === t.routeId)!;
              return (
                <tr key={t.id}>
                  <td className="font-mono text-xs">{t.id}</td>
                  <td>{formatDate(t.endedAt!)}</td>
                  <td className="font-extrabold text-brand">{t.vehicleId}</td>
                  <td>{db.drivers.find((d) => d.id === t.driverId)?.fullName}</td>
                  <td>{directionShortLabel(r, t.direction)}</td>
                  <td>{formatTime(t.startedAt!)}</td>
                  <td>{formatTime(t.endedAt!)}</td>
                  <td>{formatDuration(t.endedAt! - t.startedAt!)}</td>
                  <td>{roundOf.has(t.id) ? <Pill tone="green">Round {roundOf.get(t.id)}</Pill> : <Pill tone="gray">Leg only</Pill>}</td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      </AdminSection>
    </>
  );
}
