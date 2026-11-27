/**
 * Registered jeepney operators and record search (administrators only).
 *
 * A cooperative, a vehicle operator, a driver and the cooperative chairman are SEPARATE records.
 * Operators have no RideDar login; they exist so the responsible party for a unit can be found
 * quickly when a complaint, incident or violation is reported.
 */
import { useState, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Building2, BusFront, Pencil, Plus, Search, ShieldAlert, UserRound } from 'lucide-react';
import type { VehicleOperator } from '../../types';
import { BackLink, Button, Card, EmptyState, Field, Pill, SelectField } from '../../components/ui';
import { useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { currentAuthorizedDriver } from '../../services/rules';
import { searchRecords } from '../../lib/records';
import { formatDate } from '../../lib/time';
import { isOpenTrip } from '../../lib/trips';
import { AdminSection, Filters, TableWrap } from './AdminLayout';
import { OperatorFormModal } from './AdminAssignments';

/* ------------------------------------------------------------------ */
/* Operators list                                                       */
/* ------------------------------------------------------------------ */

export function AdminOperatorsPage() {
  const db = useDb();
  const [query, setQuery] = useState('');
  const [coopFilter, setCoopFilter] = useState('');
  const [editing, setEditing] = useState<{ op: VehicleOperator | null } | null>(null);
  const q = query.trim().toLowerCase();
  const rows = db.operators.filter((o) => (!coopFilter || o.cooperativeId === coopFilter) && (!q || `${o.fullName} ${o.registrationRef} ${o.id}`.toLowerCase().includes(q)));
  const unlinked = db.vehicles.filter((v) => !v.operatorId);

  return (
    <AdminSection
      title="Registered jeepney operators"
      description="The registered operator/owner (or authorised operator) of each unit. Separate from cooperatives, drivers and chairmen; operators have no login."
      actions={
        <Button size="sm" onClick={() => setEditing({ op: null })}>
          <Plus className="size-4" aria-hidden /> Record operator
        </Button>
      }
    >
      {unlinked.length > 0 && (
        <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="units-without-operator">
          <strong>{unlinked.length} unit{unlinked.length === 1 ? '' : 's'} without a recorded operator:</strong>{' '}
          {unlinked.map((v, i) => (
            <span key={v.id}>
              {i > 0 && ', '}
              <Link to={`/admin/jeepneys/${encodeURIComponent(v.id)}`} className="font-bold underline">
                {v.id}
              </Link>
            </span>
          ))}
        </p>
      )}
      <Filters>
        <Field label="Search operators" placeholder="Name or record reference" value={query} onChange={(e) => setQuery(e.target.value)} />
        <SelectField label="Cooperative" value={coopFilter} onChange={(e) => setCoopFilter(e.target.value)}>
          <option value="">All cooperatives</option>
          {db.cooperatives.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </Filters>
      {rows.length === 0 ? (
        <EmptyState icon={<Building2 className="size-6" />} title={db.operators.length ? 'No operators match these filters' : 'No operators recorded yet'}>
          {db.operators.length ? null : 'Record operators here, or while registering a jeepney.'}
        </EmptyState>
      ) : (
        <TableWrap label="Operators">
          <thead>
            <tr>
              <th scope="col">Operator</th>
              <th scope="col">Record reference</th>
              <th scope="col">Cooperative</th>
              <th scope="col">Units</th>
              <th scope="col">Authorised contact</th>
              <th scope="col">Status</th>
              <th scope="col" className="text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody data-testid="operators-table">
            {rows.map((o) => {
              const units = db.vehicles.filter((v) => v.operatorId === o.id);
              return (
                <tr key={o.id}>
                  <td>
                    <Link to={`/admin/operators/${encodeURIComponent(o.id)}`} className="font-semibold text-brand hover:underline">
                      {o.fullName}
                    </Link>
                    <span className="block text-xs text-muted">{o.id}</span>
                  </td>
                  <td>{o.registrationRef || <span className="text-muted">—</span>}</td>
                  <td>{db.cooperatives.find((c) => c.id === o.cooperativeId)?.name}</td>
                  <td className="whitespace-nowrap">
                    {units.length ? (
                      units.map((u, i) => (
                        <span key={u.id}>
                          {i > 0 && ', '}
                          <Link to={`/admin/jeepneys/${encodeURIComponent(u.id)}`} className="font-bold hover:underline">
                            {u.id}
                          </Link>
                        </span>
                      ))
                    ) : (
                      <span className="text-muted">None</span>
                    )}
                  </td>
                  <td>{o.contactNumber || o.email || <span className="text-muted">Not recorded</span>}</td>
                  <td>
                    <Pill tone={o.status === 'active' ? 'green' : 'gray'}>{o.status === 'active' ? 'Active' : 'Inactive'}</Pill>
                  </td>
                  <td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ op: o })}>
                      Edit
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      {editing && <OperatorFormModal initial={editing.op} onClose={() => setEditing(null)} />}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */
/* Operator record                                                      */
/* ------------------------------------------------------------------ */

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

export function AdminOperatorRecordPage() {
  const { operatorId = '' } = useParams();
  const db = useDb();
  const now = useNow(30_000);
  const [editing, setEditing] = useState(false);
  const op = db.operators.find((o) => o.id === operatorId);
  if (!op) {
    return (
      <>
        <BackLink to="/admin/operators">All operators</BackLink>
        <EmptyState icon={<Building2 className="size-6" />} title={`No operator with ID “${operatorId}”`} />
      </>
    );
  }
  const units = db.vehicles.filter((v) => v.operatorId === op.id);
  const unitIds = new Set(units.map((u) => u.id));
  const violations = db.violations.filter((v) => v.vehicleId && unitIds.has(v.vehicleId)).sort((a, b) => b.date.localeCompare(a.date));
  const trips = db.trips.filter((t) => unitIds.has(t.vehicleId) && t.lifecycle === 'completed');

  return (
    <>
      <BackLink to="/admin/operators">All operators</BackLink>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
        <div className="flex items-center gap-4">
          <span className="flex size-14 items-center justify-center rounded-2xl bg-brand text-accent" aria-hidden>
            <Building2 className="size-7" />
          </span>
          <div>
            <h2 className="text-xl font-extrabold" data-testid="operator-record-title">
              {op.fullName}
            </h2>
            <p className="text-sm text-muted">
              Registered operator {op.id} · {db.cooperatives.find((c) => c.id === op.cooperativeId)?.name}
            </p>
            <Pill tone={op.status === 'active' ? 'green' : 'gray'} className="mt-2">
              {op.status === 'active' ? 'Active record' : 'Inactive record'}
            </Pill>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden /> Edit operator
        </Button>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="!p-5">
          <h3 className="mb-4 text-base font-extrabold">Operator details</h3>
          <Facts
            items={[
              ['Operator / owner', op.fullName],
              ['Operator record reference', op.registrationRef || '—'],
              ['Authorised contact number', op.contactNumber || 'Not recorded'],
              ['E-mail', op.email || 'Not recorded'],
              ['Cooperative association', db.cooperatives.find((c) => c.id === op.cooperativeId)?.name ?? '—'],
              ['Recorded', formatDate(op.createdAt)],
            ]}
          />
          {op.note && <p className="mt-4 text-sm text-ink-2">{op.note}</p>}
          <p className="mt-4 text-xs text-muted">Private record: never shown to commuters or drivers. The operator has no RideDar account.</p>
        </Card>
        <Card className="!p-5">
          <h3 className="mb-4 text-base font-extrabold">Accountability summary</h3>
          <dl className="grid grid-cols-3 gap-3">
            {[
              ['Units', units.length],
              ['Completed trips', trips.length],
              ['Violations', violations.length],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-xl bg-paper px-3 py-3">
                <dt className="text-xs font-semibold text-muted">{k}</dt>
                <dd className="mt-0.5 text-xl font-extrabold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <AdminSection title="Jeepneys and their drivers">
        {units.length === 0 ? (
          <EmptyState title="No units linked to this operator" />
        ) : (
          <TableWrap label="Units of this operator">
            <thead>
              <tr>
                <th scope="col">Unit</th>
                <th scope="col">Route</th>
                <th scope="col">Primary driver</th>
                <th scope="col">Current authorised driver</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody data-testid="operator-units">
              {units.map((u) => {
                const primary = db.drivers.find((d) => d.vehicleId === u.id);
                const cur = currentAuthorizedDriver(db, u.id, now);
                const trip = db.trips.find((t) => t.vehicleId === u.id && isOpenTrip(t));
                return (
                  <tr key={u.id}>
                    <td className="whitespace-nowrap">
                      <Link to={`/admin/jeepneys/${encodeURIComponent(u.id)}`} className="font-extrabold text-brand hover:underline">
                        {u.id}
                      </Link>
                      <span className="block text-xs text-muted">{u.plateNumber}</span>
                    </td>
                    <td>{db.routes.find((r) => r.id === u.routeId)?.name}</td>
                    <td>{primary ? <Link to={`/admin/drivers/${encodeURIComponent(primary.id)}`} className="hover:underline">{primary.fullName}</Link> : <span className="text-muted">None</span>}</td>
                    <td>
                      {cur.driver ? (
                        <Link to={`/admin/drivers/${encodeURIComponent(cur.driver.id)}`} className="font-semibold hover:underline">
                          {cur.driver.fullName}
                        </Link>
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                      {cur.kind === 'substitute' && <Pill tone="purple" className="ml-1.5 !px-2 !py-0.5 !text-[11px]">Substitute</Pill>}
                    </td>
                    <td>{trip ? <Pill tone="blue">On a trip · {trip.direction}</Pill> : <Pill tone={u.status === 'active' ? 'green' : 'gray'}>{u.status}</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </AdminSection>

      <AdminSection title="Violations involving this operator’s units">
        {violations.length === 0 ? (
          <EmptyState icon={<ShieldAlert className="size-6" />} title="No violation records" />
        ) : (
          <Card className="!p-0">
            <ul className="divide-y divide-slate-100">
              {violations.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span>
                    <strong>{v.type}</strong> · {v.date} · {v.vehicleId}
                    {v.driverId && <> · {db.drivers.find((d) => d.id === v.driverId)?.fullName ?? v.driverId}</>}
                    <span className="block text-xs text-muted">{v.description}</span>
                  </span>
                  <Pill tone={v.status === 'resolved' ? 'green' : v.status === 'under_review' ? 'orange' : 'red'}>{v.status === 'under_review' ? 'Under review' : v.status === 'resolved' ? 'Resolved' : 'Open'}</Pill>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </AdminSection>
      {editing && <OperatorFormModal initial={op} onClose={() => setEditing(false)} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Record search                                                        */
/* ------------------------------------------------------------------ */

function ResultCard({ to, icon, title, subtitle, links }: { to: string; icon: ReactNode; title: string; subtitle: string; links: [string, ReactNode][] }) {
  return (
    <li className="rounded-2xl border border-line bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
      <Link to={to} className="flex items-start gap-3 rounded-lg hover:underline">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-light text-brand" aria-hidden>
          {icon}
        </span>
        <span className="min-w-0">
          <strong className="block text-base text-brand">{title}</strong>
          <span className="block text-xs text-muted">{subtitle}</span>
        </span>
      </Link>
      <dl className="mt-3 grid gap-x-5 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {links.map(([k, v]) => (
          <div key={k} className="flex min-w-0 gap-1.5">
            <dt className="shrink-0 text-muted">{k}:</dt>
            <dd className="min-w-0 font-semibold break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

export function AdminSearchPage() {
  const db = useDb();
  const now = useNow(30_000);
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const res = searchRecords(db, query);
  const total = res.drivers.length + res.vehicles.length + res.operators.length + res.cooperatives.length;
  const coopName = (id: string | null | undefined) => db.cooperatives.find((c) => c.id === id)?.name ?? '—';
  const opName = (id: string | null | undefined) => (id ? (db.operators.find((o) => o.id === id)?.fullName ?? '—') : 'Not recorded');
  const vLink = (id: string | null | undefined) =>
    id ? (
      <Link to={`/admin/jeepneys/${encodeURIComponent(id)}`} className="text-brand hover:underline">
        {id}
      </Link>
    ) : (
      'None'
    );
  const dLink = (d: { id: string; fullName: string } | undefined) =>
    d ? (
      <Link to={`/admin/drivers/${encodeURIComponent(d.id)}`} className="text-brand hover:underline">
        {d.fullName}
      </Link>
    ) : (
      'None'
    );

  return (
    <AdminSection title="Search records" description="Find the linked driver, jeepney, operator and cooperative when a complaint, incident or violation is reported.">
      <form role="search" className="mb-5 max-w-xl" onSubmit={(e) => e.preventDefault()}>
        <Field
          label="Driver name, plate number, unit number, operator or cooperative"
          type="search"
          placeholder="e.g. DEMO-014, J-021, Dalangin, San Fernando"
          value={query}
          onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
          hint="Spaces, dashes and capital letters are ignored."
          autoFocus
        />
      </form>
      {query.trim().length < 2 ? (
        <EmptyState icon={<Search className="size-6" />} title="Type at least 2 characters to search" />
      ) : total === 0 ? (
        <EmptyState icon={<Search className="size-6" />} title={`No records match “${query}”`}>
          Check the spelling, or search by plate or unit number.
        </EmptyState>
      ) : (
        <div className="space-y-6" data-testid="search-results">
          <p className="text-sm text-muted" role="status">
            {total} result{total === 1 ? '' : 's'} for “{query}”
          </p>
          {res.vehicles.length > 0 && (
            <section aria-label="Jeepneys">
              <h3 className="mb-2 text-sm font-extrabold">Jeepneys ({res.vehicles.length})</h3>
              <ul className="grid gap-3 lg:grid-cols-2">
                {res.vehicles.map((v) => {
                  const primary = db.drivers.find((d) => d.vehicleId === v.id);
                  const cur = currentAuthorizedDriver(db, v.id, now);
                  return (
                    <ResultCard
                      key={v.id}
                      to={`/admin/jeepneys/${encodeURIComponent(v.id)}`}
                      icon={<BusFront className="size-5" />}
                      title={`${v.id} · ${v.plateNumber}`}
                      subtitle={db.routes.find((r) => r.id === v.routeId)?.name ?? ''}
                      links={[
                        ['Cooperative', coopName(v.cooperativeId)],
                        ['Operator', v.operatorId ? <Link to={`/admin/operators/${encodeURIComponent(v.operatorId)}`} className="text-brand hover:underline">{opName(v.operatorId)}</Link> : 'Not recorded'],
                        ['Primary driver', dLink(primary)],
                        ['Current driver', <>{dLink(cur.driver)}{cur.kind === 'substitute' ? ' (substitute)' : ''}</>],
                        ['Trips recorded', db.trips.filter((t) => t.vehicleId === v.id && t.lifecycle === 'completed').length],
                        ['Violations', db.violations.filter((x) => x.vehicleId === v.id).length],
                      ]}
                    />
                  );
                })}
              </ul>
            </section>
          )}
          {res.drivers.length > 0 && (
            <section aria-label="Drivers">
              <h3 className="mb-2 text-sm font-extrabold">Drivers ({res.drivers.length})</h3>
              <ul className="grid gap-3 lg:grid-cols-2">
                {res.drivers.map((d) => {
                  const v = db.vehicles.find((x) => x.id === d.vehicleId);
                  const sub = db.driverAuthorizations.find((a) => a.substituteDriverId === d.id && a.revokedAt === null && a.startsAt <= now && a.endsAt > now);
                  return (
                    <ResultCard
                      key={d.id}
                      to={`/admin/drivers/${encodeURIComponent(d.id)}`}
                      icon={<UserRound className="size-5" />}
                      title={d.fullName}
                      subtitle={`Driver ID ${d.id}`}
                      links={[
                        ['Primary jeepney', v ? <>{vLink(v.id)} · {v.plateNumber}</> : 'None'],
                        ['Cooperative', coopName(v?.cooperativeId ?? d.cooperativeId)],
                        ['Operator', opName(v?.operatorId)],
                        ['Now authorised for', sub ? <>{vLink(sub.vehicleId)} (substitute)</> : v ? vLink(v.id) : 'None'],
                        ['Trips recorded', db.trips.filter((t) => t.driverId === d.id && t.lifecycle === 'completed').length],
                        ['Violations', db.violations.filter((x) => x.driverId === d.id).length],
                      ]}
                    />
                  );
                })}
              </ul>
            </section>
          )}
          {res.operators.length > 0 && (
            <section aria-label="Operators">
              <h3 className="mb-2 text-sm font-extrabold">Operators ({res.operators.length})</h3>
              <ul className="grid gap-3 lg:grid-cols-2">
                {res.operators.map((o) => {
                  const units = db.vehicles.filter((v) => v.operatorId === o.id);
                  return (
                    <ResultCard
                      key={o.id}
                      to={`/admin/operators/${encodeURIComponent(o.id)}`}
                      icon={<Building2 className="size-5" />}
                      title={o.fullName}
                      subtitle={`Registered operator ${o.id}${o.registrationRef ? ` · Ref. ${o.registrationRef}` : ''}`}
                      links={[
                        ['Cooperative', coopName(o.cooperativeId)],
                        ['Units', units.length ? <>{units.map((u, i) => <span key={u.id}>{i > 0 && ', '}{vLink(u.id)}</span>)}</> : 'None'],
                        ['Current drivers', units.map((u) => currentAuthorizedDriver(db, u.id, now).driver?.fullName).filter(Boolean).join(', ') || 'None'],
                        ['Violations', db.violations.filter((x) => x.vehicleId && units.some((u) => u.id === x.vehicleId)).length],
                      ]}
                    />
                  );
                })}
              </ul>
            </section>
          )}
          {res.cooperatives.length > 0 && (
            <section aria-label="Cooperatives">
              <h3 className="mb-2 text-sm font-extrabold">Cooperatives ({res.cooperatives.length})</h3>
              <ul className="grid gap-3 lg:grid-cols-2">
                {res.cooperatives.map((c) => {
                  const units = db.vehicles.filter((v) => v.cooperativeId === c.id);
                  return (
                    <ResultCard
                      key={c.id}
                      to={`/admin/jeepneys`}
                      icon={<Building2 className="size-5" />}
                      title={c.name}
                      subtitle={`${db.routes.find((r) => r.id === c.routeId)?.name ?? ''} · Chairman: ${c.chairmanName ?? 'not yet recorded'}`}
                      links={[
                        ['Units', units.length ? <>{units.map((u, i) => <span key={u.id}>{i > 0 && ', '}{vLink(u.id)}</span>)}</> : 'None'],
                        ['Operators', db.operators.filter((o) => o.cooperativeId === c.id).length],
                        ['Drivers', db.drivers.filter((d) => d.cooperativeId === c.id).length],
                      ]}
                    />
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </AdminSection>
  );
}
