import { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button, Card, EmptyState, Field, SelectField } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useDb } from '../../store/useStore';
import { computeLegTotals, toCsv } from '../../lib/reports';
import { dayKey, formatDuration, formatTime, HOUR } from '../../lib/time';
import { directionShortLabel } from '../../lib/trips';
import { AdminSection, Filters, Metric, TableWrap } from './AdminLayout';

/** Validated categorical pair (blue / amber) — passes CVD + normal-vision separation checks. */
const OUTBOUND_COLOR = '#0069D9';
const INBOUND_COLOR = '#D97706';

export function AdminReportsPage() {
  const db = useDb();
  const toast = useToast();
  const today = dayKey(Date.now());
  const [f, setF] = useState({ from: dayKey(Date.now() - 6 * 24 * HOUR), to: today, routeId: '', direction: '', driverId: '', vehicleId: '', cooperativeId: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    // Read the value now: the updater may run after a live data refresh re-rendered the control.
    const v = e.target.value;
    setF((x) => ({ ...x, [k]: v }));
  };

  const rows = useMemo(
    () =>
      db.trips
        .filter((t) => t.lifecycle === 'completed' && t.startedAt && t.endedAt)
        .filter((t) => dayKey(t.endedAt!) >= f.from && dayKey(t.endedAt!) <= f.to)
        .filter((t) => !f.routeId || t.routeId === f.routeId)
        .filter((t) => !f.direction || t.direction === f.direction)
        .filter((t) => !f.driverId || t.driverId === f.driverId)
        .filter((t) => !f.vehicleId || t.vehicleId === f.vehicleId)
        .filter((t) => !f.cooperativeId || db.routes.find((r) => r.id === t.routeId)?.cooperativeId === f.cooperativeId)
        .sort((a, b) => a.endedAt! - b.endedAt!),
    [db, f],
  );
  const totals = computeLegTotals(rows);
  const avg = rows.length ? rows.reduce((s, t) => s + (t.endedAt! - t.startedAt!), 0) / rows.length : 0;

  const perDay = useMemo(() => {
    const days: string[] = [];
    for (let d = new Date(`${f.from}T12:00:00`); dayKey(d.getTime()) <= f.to && days.length < 62; d.setDate(d.getDate() + 1)) days.push(dayKey(d.getTime()));
    return days.map((d) => ({
      day: d.slice(5),
      Outbound: rows.filter((t) => dayKey(t.endedAt!) === d && t.direction === 'outbound').length,
      Inbound: rows.filter((t) => dayKey(t.endedAt!) === d && t.direction === 'inbound').length,
    }));
  }, [rows, f.from, f.to]);

  const exportCsv = () => {
    const pairs = new Map<string, number>();
    totals.roundPairs.forEach(([a, b], i) => (pairs.set(a, i + 1), pairs.set(b, i + 1)));
    const csv = toCsv([
      ['Trip ID', 'Date', 'Jeepney', 'Driver ID', 'Driver', 'Cooperative', 'Route', 'Direction', 'Departed', 'Arrived', 'Duration (min)', 'Round #'],
      ...rows.map((t) => {
        const r = db.routes.find((x) => x.id === t.routeId)!;
        return [
          t.id,
          dayKey(t.endedAt!),
          t.vehicleId,
          t.driverId,
          db.drivers.find((d) => d.id === t.driverId)?.fullName ?? '',
          db.cooperatives.find((c) => c.id === r.cooperativeId)?.name ?? '',
          r.name,
          directionShortLabel(r, t.direction),
          new Date(t.startedAt!).toISOString(),
          new Date(t.endedAt!).toISOString(),
          Math.round((t.endedAt! - t.startedAt!) / 60000),
          pairs.get(t.id) ?? '',
        ];
      }),
    ]);
    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ridedar-trips_${f.from}_to_${f.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} trips to CSV.`, 'success');
  };

  return (
    <>
      <Filters
        actions={
          <>
            <Button size="sm" onClick={exportCsv} disabled={rows.length === 0}>
              <Download className="size-4" aria-hidden /> Export CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()} title="Print or save as PDF">
              <Printer className="size-4" aria-hidden /> Print<span className="sr-only"> or save as PDF</span>
            </Button>
          </>
        }
      >
        <Field label="From" type="date" value={f.from} max={f.to} onChange={set('from')} />
        <Field label="To" type="date" value={f.to} min={f.from} onChange={set('to')} />
        <SelectField label="Route" value={f.routeId} onChange={set('routeId')}>
          <option value="">All</option>
          {db.routes.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </SelectField>
        <SelectField label="Direction" value={f.direction} onChange={set('direction')}>
          <option value="">Both</option>
          <option value="outbound">Outbound</option>
          <option value="inbound">Inbound</option>
        </SelectField>
        <SelectField label="Driver" value={f.driverId} onChange={set('driverId')}>
          <option value="">All</option>
          {db.drivers.map((d) => (
            <option key={d.id} value={d.id}>{d.id} · {d.fullName}</option>
          ))}
        </SelectField>
        <SelectField label="Jeepney" value={f.vehicleId} onChange={set('vehicleId')}>
          <option value="">All</option>
          {db.vehicles.map((v) => (
            <option key={v.id} value={v.id}>{v.id}</option>
          ))}
        </SelectField>
        <SelectField label="Cooperative" value={f.cooperativeId} onChange={set('cooperativeId')}>
          <option value="">All</option>
          {db.cooperatives.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </SelectField>
      </Filters>
      <div className="mb-6 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-5">
        <Metric value={totals.legs} label="Completed trip legs" />
        <Metric value={totals.rounds} label="Full rounds (matched)" />
        <Metric value={rows.filter((t) => t.direction === 'outbound').length} label="Departures from LCC" />
        <Metric value={rows.filter((t) => t.direction === 'inbound').length} label="Arrivals at LCC" />
        <Metric value={rows.length ? formatDuration(avg) : '—'} label="Average trip duration" />
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No completed trips match these filters" />
      ) : (
        <>
          <AdminSection title="Completed legs per day, by direction">
            <Card className="h-72 !p-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={perDay} margin={{ top: 12, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#eef0f3" />
                  <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6b7280' }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,105,217,0.06)' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12, color: '#4b5563' }} />
                  <Bar dataKey="Outbound" stackId="d" fill={OUTBOUND_COLOR} stroke="#fff" strokeWidth={2} maxBarSize={40} />
                  <Bar dataKey="Inbound" stackId="d" fill={INBOUND_COLOR} stroke="#fff" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </AdminSection>
          <AdminSection title="Cooperative report" description="Completed legs, matched full rounds and actual LCC arrivals for the selected period and filters.">
            <TableWrap label="Cooperative report">
              <thead>
                <tr>
                  <th>Cooperative</th>
                  <th>Chairman</th>
                  <th>Route</th>
                  <th>Jeepneys</th>
                  <th>Drivers</th>
                  <th>Completed legs</th>
                  <th>Full rounds</th>
                  <th>LCC arrivals</th>
                </tr>
              </thead>
              <tbody data-testid="cooperative-report">
                {db.cooperatives
                  .filter((c) => !f.cooperativeId || c.id === f.cooperativeId)
                  .map((c) => {
                    const coopRows = rows.filter((t) => db.routes.find((r) => r.id === t.routeId)?.cooperativeId === c.id);
                    const t = computeLegTotals(coopRows);
                    return (
                      <tr key={c.id}>
                        <td className="font-semibold">{c.name}</td>
                        <td>{c.chairmanName ?? <span className="text-muted italic">Not yet recorded</span>}</td>
                        <td>{db.routes.find((r) => r.id === c.routeId)?.name}</td>
                        <td>{db.vehicles.filter((v) => v.cooperativeId === c.id).length}</td>
                        <td>{db.drivers.filter((d) => d.cooperativeId === c.id).length}</td>
                        <td className="font-bold">{t.legs}</td>
                        <td className="font-bold">{t.rounds}</td>
                        <td>{coopRows.filter((x) => x.direction === 'inbound').length}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </TableWrap>
          </AdminSection>
          <AdminSection title={`Trips (${rows.length})`}>
            <TableWrap label="Report rows">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Jeepney</th>
                  <th>Driver</th>
                  <th>Cooperative</th>
                  <th>Route · direction</th>
                  <th>Departed</th>
                  <th>Arrived</th>
                  <th>Duration</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((t) => {
                  const r = db.routes.find((x) => x.id === t.routeId)!;
                  return (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap">{dayKey(t.endedAt!)}</td>
                      <td className="font-bold text-brand">{t.vehicleId}</td>
                      <td>{db.drivers.find((d) => d.id === t.driverId)?.fullName}</td>
                      <td>{db.cooperatives.find((c) => c.id === r.cooperativeId)?.name}</td>
                      <td>{directionShortLabel(r, t.direction)}</td>
                      <td>{formatTime(t.startedAt!)}</td>
                      <td>{formatTime(t.endedAt!)}</td>
                      <td>{formatDuration(t.endedAt! - t.startedAt!)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </AdminSection>
        </>
      )}
    </>
  );
}
