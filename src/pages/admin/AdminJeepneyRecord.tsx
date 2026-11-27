/**
 * Jeepney record (administrators only): unit, plate, route/cooperative, the currently assigned
 * driver (from the assignment relationship), assignment history, current trip, trips and violations.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Building2, BusFront, FileCheck2, History, Pencil, Plus, Radio, Route as RouteIcon, ShieldAlert, UserCheck, UserRound } from 'lucide-react';
import { BackLink, Button, EmptyState, GpsBadge, Pill, TripStatusPill } from '../../components/ui';
import { useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { tripView } from '../../hooks/useTripView';
import { tripStats } from '../../lib/records';
import { currentAuthorizedDriver } from '../../services/rules';
import { AuthorizationHistory, OperatorFormModal, SubstituteModal, VehicleRecordsTable } from './AdminAssignments';
import { formatDate, formatDuration, formatTime } from '../../lib/time';
import { directionShortLabel, isOpenTrip } from '../../lib/trips';
import { JeepneyFormModal } from './AdminFleet';
import { emptyViolation, ViolationFormModal } from './AdminRecords';
import { TableWrap } from './AdminLayout';

function Panel({ title, icon, actions, children }: { title: string; icon: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-light text-brand" aria-hidden>
            {icon}
          </span>
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-semibold text-muted">{k}</dt>
          <dd className="mt-0.5 text-sm font-semibold break-words text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminJeepneyRecordPage() {
  const { vehicleId = '' } = useParams();
  const db = useDb();
  const now = useNow(5000);
  const [editing, setEditing] = useState(false);
  const [violation, setViolation] = useState<ReturnType<typeof emptyViolation> | null>(null);
  const [substitute, setSubstitute] = useState(false);
  const [editOperator, setEditOperator] = useState(false);
  const vehicle = db.vehicles.find((v) => v.id === vehicleId);
  const trips = useMemo(() => db.trips.filter((t) => t.vehicleId === vehicleId), [db.trips, vehicleId]);
  const stats = useMemo(() => tripStats(trips), [trips]);

  if (!vehicle) {
    return (
      <>
        <BackLink to="/admin/jeepneys">All jeepneys</BackLink>
        <EmptyState icon={<BusFront className="size-6" />} title={`No jeepney with unit number “${vehicleId}”`} />
      </>
    );
  }

  const route = db.routes.find((r) => r.id === vehicle.routeId);
  const variant = route?.variants.find((v) => v.id === vehicle.variantId);
  const coop = db.cooperatives.find((c) => c.id === vehicle.cooperativeId);
  const driver = db.drivers.find((d) => d.vehicleId === vehicle.id);
  const authorized = currentAuthorizedDriver(db, vehicle.id, now);
  const operator = vehicle.operatorId ? db.operators.find((o) => o.id === vehicle.operatorId) : undefined;
  const authorizations = db.driverAuthorizations.filter((a) => a.vehicleId === vehicle.id);
  const history = db.vehicleAssignments.filter((a) => a.vehicleId === vehicle.id).sort((a, b) => b.startedAt - a.startedAt);
  const current = history.find((a) => a.endedAt === null);
  const open = trips.find(isOpenTrip);
  const live = open ? tripView(db, open.id, now) : null;
  const violations = db.violations.filter((v) => v.vehicleId === vehicle.id).sort((a, b) => b.date.localeCompare(a.date));
  const roundOf = new Map<string, number>();
  stats.roundPairs.forEach(([a, b], i) => (roundOf.set(a, i + 1), roundOf.set(b, i + 1)));

  return (
    <>
      <BackLink to="/admin/jeepneys">All jeepneys</BackLink>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
        <div className="flex items-center gap-4">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-brand text-accent" aria-hidden>
            <BusFront className="size-7" />
          </span>
          <div>
            <h2 className="text-xl font-extrabold" data-testid="jeepney-record-title">
              {vehicle.id} · {vehicle.plateNumber}
            </h2>
            <p className="text-sm text-muted">
              {route?.name} · {coop?.name}
            </p>
            <p className="text-sm text-muted" data-testid="jeepney-record-links">
              Operator: <strong className="text-ink">{operator?.fullName ?? 'not recorded'}</strong> · Current driver:{' '}
              <strong className="text-ink">{authorized.driver?.fullName ?? 'none'}</strong>
              {authorized.kind === 'substitute' ? ' (substitute)' : ''}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone={vehicle.status === 'active' ? 'green' : vehicle.status === 'maintenance' ? 'orange' : 'gray'}>{vehicle.status}</Pill>
              {live && <TripStatusPill status={live.status} direction={live.trip.direction} />}
            </div>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden /> Edit jeepney
        </Button>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Vehicle details" icon={<BusFront className="size-4" />}>
          <Facts
            items={[
              ['Unit number', vehicle.id],
              ['Plate number', vehicle.plateNumber],
              ['Cooperative', coop?.name ?? '—'],
              [
                'Registered operator',
                operator ? (
                  <Link key="o" to={`/admin/operators/${encodeURIComponent(operator.id)}`} className="text-brand hover:underline" data-testid="jeepney-operator">
                    {operator.fullName}
                  </Link>
                ) : (
                  <span key="o" className="font-normal text-muted italic">
                    Not recorded
                  </span>
                ),
              ],
              ['Route', route?.name ?? '—'],
              ['Service', variant?.name ?? '—'],
              ['Status', vehicle.status],
            ]}
          />
        </Panel>

        <Panel
          title="Assigned driver"
          icon={<UserRound className="size-4" />}
          actions={
            <Button size="sm" variant="secondary" onClick={() => setSubstitute(true)}>
              <UserCheck className="size-4" aria-hidden /> Authorise substitute
            </Button>
          }
        >
          {authorized.kind === 'substitute' && authorized.driver && (
            <div className="mb-4 rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900" data-testid="jeepney-current-substitute">
              <strong>Current authorised driver: {authorized.driver.fullName}</strong> ({authorized.driver.id}) — temporary substitute until {formatDate(authorized.authorization!.endsAt)}{' '}
              {formatTime(authorized.authorization!.endsAt)}. Reason: {authorized.authorization!.reason}
            </div>
          )}
          {driver ? (
            <Facts
              items={[
                [
                  'Primary driver',
                  <Link key="d" to={`/admin/drivers/${encodeURIComponent(driver.id)}`} className="text-brand hover:underline" data-testid="jeepney-assigned-driver">
                    {driver.fullName}
                  </Link>,
                ],
                ['Driver ID', driver.id],
                ['Assigned since', current ? formatDate(current.startedAt) : '—'],
                ['Current authorised driver', authorized.kind === 'substitute' ? `${authorized.driver?.fullName ?? '—'} (substitute)` : `${driver.fullName} (primary)`],
                ['Duty', driver.dutyStatus === 'on_duty' ? 'On duty' : 'Off duty'],
              ]}
            />
          ) : (
            <EmptyState title="No driver assigned">Assign this unit from a driver’s record (Drivers → select a driver → Change jeepney).</EmptyState>
          )}
          {history.some((a) => a.endedAt !== null) && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-muted uppercase">
                <History className="size-3.5" aria-hidden /> Previous drivers
              </p>
              <ul className="space-y-1 text-sm">
                {history
                  .filter((a) => a.endedAt !== null)
                  .map((a) => (
                    <li key={a.id} className="flex justify-between gap-3">
                      <Link to={`/admin/drivers/${encodeURIComponent(a.driverId)}`} className="font-semibold hover:underline">
                        {db.drivers.find((d) => d.id === a.driverId)?.fullName ?? a.driverId}
                      </Link>
                      <span className="text-muted">
                        {formatDate(a.startedAt)} – {formatDate(a.endedAt!)}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-5 grid gap-5">
        <Panel
          title="Registered operator"
          icon={<Building2 className="size-4" />}
          actions={
            operator ? (
              <Button size="sm" variant="secondary" onClick={() => setEditOperator(true)}>
                <Pencil className="size-4" aria-hidden /> Edit operator
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                <Plus className="size-4" aria-hidden /> Link operator
              </Button>
            )
          }
        >
          {operator ? (
            <Facts
              items={[
                ['Operator / owner', operator.fullName],
                ['Operator record reference', operator.registrationRef || '—'],
                ['Authorised contact', operator.contactNumber || operator.email || 'Not recorded'],
                ['Cooperative association', db.cooperatives.find((c) => c.id === operator.cooperativeId)?.name ?? '—'],
                ['Other units of this operator', db.vehicles.filter((x) => x.operatorId === operator.id && x.id !== vehicle.id).map((x) => x.id).join(', ') || 'None'],
                ['Record status', operator.status === 'active' ? 'Active' : 'Inactive'],
              ]}
            />
          ) : (
            <EmptyState title="Operator not recorded">Link the registered operator so the responsible party can be identified when an issue is reported.</EmptyState>
          )}
        </Panel>
        <Panel title="Substitute driver authorisations" icon={<UserCheck className="size-4" />}>
          <AuthorizationHistory items={authorizations} now={now} />
        </Panel>
      </div>

      <div className="mt-5">
        <Panel title="Supporting records" icon={<FileCheck2 className="size-4" />}>
          <VehicleRecordsTable vehicleId={vehicle.id} now={now} />
        </Panel>
      </div>

      <div className="mt-5">
        <Panel title="Current trip" icon={<Radio className="size-4" />}>
          {live ? (
            <Facts
              items={[
                ['Direction', directionShortLabel(live.route, live.trip.direction)],
                ['Status', <TripStatusPill key="s" status={live.status} direction={live.trip.direction} />],
                ['Started', live.trip.startedAt ? formatTime(live.trip.startedAt) : 'Not departed'],
                ['Last GPS update', <GpsBadge key="g" freshness={live.freshness} timestamp={live.location?.timestamp ?? null} now={now} simulated={live.location?.source === 'simulated'} />],
              ]}
            />
          ) : (
            <p className="text-sm text-muted">No active trip.</p>
          )}
        </Panel>
      </div>

      <div className="mt-5">
        <Panel title="Recorded trips" icon={<RouteIcon className="size-4" />}>
          <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Completed trip legs', stats.legs],
              ['Completed full rounds', stats.rounds],
              ['Total recorded trips', stats.total],
              ['Last trip', stats.lastActive ? formatDate(stats.lastActive) : '—'],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-xl bg-paper px-3 py-3">
                <dt className="text-xs font-semibold text-muted">{k}</dt>
                <dd className="mt-0.5 text-xl font-extrabold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {stats.recent.length === 0 ? (
            <EmptyState title="No trips recorded for this unit yet" />
          ) : (
            <TableWrap label="Trips of this jeepney">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Driver</th>
                  <th>Route · direction</th>
                  <th>Departed</th>
                  <th>Arrived</th>
                  <th>Duration</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent.map((t) => {
                  const r = db.routes.find((x) => x.id === t.routeId);
                  return (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap">{formatDate(t.startedAt ?? t.activatedAt)}</td>
                      <td>
                        {db.drivers.find((d) => d.id === t.driverId)?.fullName ?? t.driverId}
                        {t.assignmentType === 'substitute' && <span className="block text-[11px] font-semibold text-violet-700">Substitute</span>}
                      </td>
                      <td>{r ? directionShortLabel(r, t.direction) : t.routeId}</td>
                      <td>{t.startedAt ? formatTime(t.startedAt) : '—'}</td>
                      <td>{t.endedAt && t.lifecycle === 'completed' ? formatTime(t.endedAt) : '—'}</td>
                      <td>{t.startedAt && t.endedAt ? formatDuration(t.endedAt - t.startedAt) : '—'}</td>
                      <td>
                        {t.lifecycle === 'completed' ? (
                          roundOf.has(t.id) ? <Pill tone="green">Round {roundOf.get(t.id)}</Pill> : <Pill tone="gray">Leg only</Pill>
                        ) : (
                          <Pill tone="blue">{t.lifecycle === 'in_transit' ? 'In transit' : 'Activated'}</Pill>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Panel>
      </div>

      <div className="mt-5">
        <Panel
          title="Violations"
          icon={<ShieldAlert className="size-4" />}
          actions={
            <Button size="sm" variant="secondary" onClick={() => setViolation(emptyViolation({ vehicleId: vehicle.id, driverId: open?.driverId ?? authorized.driver?.id ?? driver?.id ?? null }))}>
              <Plus className="size-4" aria-hidden /> Record violation
            </Button>
          }
        >
          {violations.length === 0 ? (
            <EmptyState title="No violation records for this jeepney" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {violations.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>
                    <strong>{v.type}</strong> · {v.date}
                    <span className="block text-xs text-muted">{v.description}</span>
                  </span>
                  <Pill tone={v.status === 'resolved' ? 'green' : v.status === 'under_review' ? 'orange' : 'red'}>{v.status === 'under_review' ? 'Under review' : v.status === 'resolved' ? 'Resolved' : 'Open'}</Pill>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {editing && <JeepneyFormModal initial={vehicle} onClose={() => setEditing(false)} />}
      {substitute && <SubstituteModal vehicleId={vehicle.id} onClose={() => setSubstitute(false)} />}
      {editOperator && operator && <OperatorFormModal initial={operator} onClose={() => setEditOperator(false)} />}
      {violation && <ViolationFormModal initial={violation} onClose={() => setViolation(null)} />}
    </>
  );
}
