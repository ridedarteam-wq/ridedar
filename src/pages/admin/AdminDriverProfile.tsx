/**
 * Complete driver record (administrators only): personal details, licence, assigned jeepney,
 * private documents, trip records, violations and account management on ONE organised page.
 */
import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BusFront, Download, Eye, FileText, IdCard, KeyRound, Pencil, Plus, Route as RouteIcon, ShieldAlert, Trash2, Upload, UserCheck, UserRound, UserCog } from 'lucide-react';
import type { DocumentStatus, Driver, DriverDocument } from '../../types';
import { BackLink, Button, EmptyState, Field, FormActions, FormGrid, FormSection, Modal, Notice, Pill, SelectField, TextAreaField, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { api } from '../../services/api';
import { driverOpenTrip, effectiveAssignment } from '../../services/rules';
import { AuthorizationHistory, SubstituteModal } from './AdminAssignments';
import { DOC_STATUS, documentExpiry, fileToBase64, formatBytes, initials, licenseStatus, notRecorded, tripStats } from '../../lib/records';
import { formatDate, formatDateTime, formatDuration, formatTime } from '../../lib/time';
import { directionShortLabel } from '../../lib/trips';
import { IssuedCredentialsModal, useDriverStatusToggle } from './AdminFleet';
import { emptyViolation, ViolationFormModal } from './AdminRecords';
import { TableWrap } from './AdminLayout';

const SECTIONS = [
  { id: 'personal', label: 'Personal' },
  { id: 'license', label: 'License' },
  { id: 'jeepney', label: 'Jeepney' },
  { id: 'substitutes', label: 'Substitutes' },
  { id: 'documents', label: 'Documents' },
  { id: 'trips', label: 'Trips' },
  { id: 'violations', label: 'Violations' },
  { id: 'account', label: 'Account' },
];

function Section({ id, title, icon, actions, children, className }: { id: string; title: string; icon: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cx('scroll-mt-24 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]', className)}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-base font-extrabold text-ink">
          <span className="flex size-8 items-center justify-center rounded-lg bg-brand-light text-brand" aria-hidden>
            {icon}
          </span>
          {title}
        </h2>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Label / value pairs in an aligned two-column grid. */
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

const Missing = () => <span className="font-normal text-muted italic">Not recorded</span>;
const show = (v: string | null | undefined) => notRecorded(v) ?? <Missing />;

function makeTempPassword() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const chars = [...bytes].map((b, i) => (i % 4 === 3 ? digits[b % digits.length] : letters[b % letters.length]));
  return chars.join('');
}

export function AdminDriverProfilePage() {
  const { driverId = '' } = useParams();
  const db = useDb();
  const now = useNow(60_000);
  const status = useDriverStatusToggle();
  const [dialog, setDialog] = useState<null | 'details' | 'jeepney' | 'password' | 'upload' | 'substitute'>(null);
  const [issued, setIssued] = useState<{ id: string; password: string; isNew: boolean } | null>(null);
  const [reviewDoc, setReviewDoc] = useState<DriverDocument | null>(null);
  const [deleteDoc, setDeleteDoc] = useState<DriverDocument | null>(null);
  const [violation, setViolation] = useState<ReturnType<typeof emptyViolation> | null>(null);

  const driver = db.drivers.find((d) => d.id === driverId);
  const trips = useMemo(() => db.trips.filter((t) => t.driverId === driverId), [db.trips, driverId]);
  const stats = useMemo(() => tripStats(trips), [trips]);

  if (!driver) {
    return (
      <>
        <BackLink to="/admin/drivers">All drivers</BackLink>
        <EmptyState icon={<UserRound className="size-6" />} title={`No driver with ID “${driverId}”`}>
          The account may have been removed, or the link is mistyped.
        </EmptyState>
      </>
    );
  }

  const user = db.users.find((u) => u.id === driver.userId);
  const active = user?.accountStatus === 'active';
  const vehicle = db.vehicles.find((v) => v.id === driver.vehicleId);
  const route = db.routes.find((r) => r.id === (vehicle?.routeId ?? driver.routeId));
  const coop = db.cooperatives.find((c) => c.id === driver.cooperativeId);
  const variant = route?.variants.find((v) => v.id === vehicle?.variantId);
  const assignments = db.vehicleAssignments.filter((a) => a.driverId === driver.id).sort((a, b) => b.startedAt - a.startedAt);
  const current = assignments.find((a) => a.endedAt === null);
  const openTrip = driverOpenTrip(db, driver.id);
  const operator = vehicle?.operatorId ? db.operators.find((o) => o.id === vehicle.operatorId) : undefined;
  const assignment = effectiveAssignment(db, driver.id, now);
  const authVehicle = assignment.kind === 'substitute' ? db.vehicles.find((v) => v.id === assignment.vehicleId) : undefined;
  const authOperator = authVehicle?.operatorId ? db.operators.find((o) => o.id === authVehicle.operatorId) : undefined;
  const authorizations = db.driverAuthorizations.filter((a) => a.substituteDriverId === driver.id || a.primaryDriverId === driver.id);
  const delegatedName = assignment.delegatedTo ? (db.drivers.find((d) => d.id === assignment.delegatedTo!.substituteDriverId)?.fullName ?? assignment.delegatedTo.substituteDriverId) : '';
  const assignmentStatus =
    assignment.kind === 'substitute'
      ? { tone: 'purple' as const, label: `Substitute driver of ${assignment.vehicleId}` }
      : assignment.delegatedTo
        ? { tone: 'orange' as const, label: `${driver.vehicleId} temporarily with ${delegatedName}` }
        : vehicle
          ? { tone: 'green' as const, label: `Primary driver of ${vehicle.id}` }
          : { tone: 'gray' as const, label: 'No jeepney assigned' };
  const lic = licenseStatus(driver.licenseExpiry, now);
  const docs = db.driverDocuments.filter((d) => d.driverId === driver.id).sort((a, b) => b.uploadedAt - a.uploadedAt);
  const types = db.documentTypes;
  const violations = db.violations.filter((v) => v.driverId === driver.id).sort((a, b) => b.date.localeCompare(a.date));
  const roundOf = new Map<string, number>();
  stats.roundPairs.forEach(([a, b], i) => (roundOf.set(a, i + 1), roundOf.set(b, i + 1)));

  return (
    <>
      <BackLink to="/admin/drivers">All drivers</BackLink>

      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-line bg-white p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)]">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand text-lg font-extrabold text-white" aria-hidden>
            {initials(driver.fullName)}
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-extrabold text-ink" data-testid="driver-profile-name">
              {driver.fullName}
            </h2>
            <p className="text-sm text-muted">
              Driver ID <strong className="text-ink">{driver.id}</strong> · {coop?.name ?? 'No cooperative'}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone={active ? 'green' : 'red'}>{active ? 'Account active' : 'Deactivated'}</Pill>
              <Pill tone={openTrip ? 'blue' : driver.dutyStatus === 'on_duty' ? 'green' : 'gray'}>{openTrip ? 'On trip' : driver.dutyStatus === 'on_duty' ? 'On duty' : 'Off duty'}</Pill>
              <Pill tone={lic.tone}>License: {lic.label}</Pill>
              <Pill tone={assignmentStatus.tone}>{assignmentStatus.label}</Pill>
              {user?.mustChangePassword && <Pill tone="orange">Temporary password not yet changed</Pill>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDialog('details')}>
            <Pencil className="size-4" aria-hidden /> Edit information
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('jeepney')}>
            <BusFront className="size-4" aria-hidden /> Change jeepney
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialog('substitute')}>
            <UserCheck className="size-4" aria-hidden /> Authorise as substitute
          </Button>
        </div>
      </div>

      {/* Section navigation (recognition rather than recall) */}
      <nav aria-label="Driver record sections" className="sticky top-16 z-10 -mx-1 mb-5 flex gap-1.5 overflow-x-auto bg-paper/95 px-1 py-2 backdrop-blur">
        {SECTIONS.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="shrink-0 rounded-full border border-line bg-white px-3.5 py-2 text-xs font-bold text-ink-2 hover:border-brand/40 hover:text-brand">
            {s.label}
          </a>
        ))}
      </nav>

      <div className="grid gap-5 xl:grid-cols-2">
        {/* A. Personal information */}
        <Section id="personal" title="Personal information" icon={<UserRound className="size-4" />}>
          <Facts
            items={[
              ['Full name', driver.fullName],
              ['Driver ID', driver.id],
              ['Contact number', show(driver.contactNumber)],
              ['E-mail', show(driver.email)],
              ['Account status', <Pill key="s" tone={active ? 'green' : 'red'}>{active ? 'Active' : 'Deactivated'}</Pill>],
              ['Registered', formatDate(driver.createdAt)],
              ['Last sign-in', user?.lastLoginAt ? formatDateTime(user.lastLoginAt) : <Missing key="m" />],
            ]}
          />
        </Section>

        {/* B. Driver license */}
        <Section id="license" title="Driver license" icon={<IdCard className="size-4" />}>
          <Facts
            items={[
              ['License number', show(driver.licenseNumber)],
              ['Expiration date', driver.licenseExpiry ? formatDate(new Date(`${driver.licenseExpiry}T12:00:00`).getTime()) : <Missing key="m" />],
              ['License status', <Pill key="l" tone={lic.tone}>{lic.label}</Pill>],
              ['Restriction codes', show(driver.restrictionCodes)],
            ]}
          />
          <p className="mt-4 text-xs text-muted">Status is calculated from the recorded expiration date. Verify against the physical license or the uploaded copy below.</p>
        </Section>

        {/* C. Assigned jeepney */}
        <Section
          id="jeepney"
          title="Assigned jeepney"
          icon={<BusFront className="size-4" />}
          actions={
            <Button size="sm" variant="outline" onClick={() => setDialog('jeepney')}>
              {vehicle ? 'Change' : 'Assign'} jeepney
            </Button>
          }
        >
          {vehicle ? (
            <Facts
              items={[
                [
                  'Jeepney unit',
                  <Link key="v" to={`/admin/jeepneys/${encodeURIComponent(vehicle.id)}`} className="text-brand hover:underline">
                    {vehicle.id}
                  </Link>,
                ],
                ['Plate number', vehicle.plateNumber],
                ['Vehicle status', <Pill key="vs" tone={vehicle.status === 'active' ? 'green' : vehicle.status === 'maintenance' ? 'orange' : 'gray'}>{vehicle.status}</Pill>],
                ['Assigned cooperative', db.cooperatives.find((c) => c.id === vehicle.cooperativeId)?.name ?? '—'],
                [
                  'Associated vehicle operator',
                  operator ? (
                    <Link key="op" to={`/admin/operators/${encodeURIComponent(operator.id)}`} className="text-brand hover:underline" data-testid="driver-operator">
                      {operator.fullName}
                    </Link>
                  ) : (
                    <Missing key="op" />
                  ),
                ],
                ['Route', `${route?.name ?? '—'}${variant ? ` · ${variant.name}` : ''}`],
                ['Assigned since', current ? formatDate(current.startedAt) : <Missing key="m" />],
              ]}
            />
          ) : (
            <Notice tone="warn">No primary jeepney assigned.{assignment.kind === 'substitute' ? '' : ' The driver cannot start trips until one is assigned or a substitute authorisation is made.'}</Notice>
          )}
          <div className="mt-4 rounded-xl bg-paper px-4 py-3 text-sm" data-testid="driver-current-assignment">
            <p className="text-xs font-semibold text-muted">Current assignment status</p>
            <p className="mt-0.5 font-semibold">
              <Pill tone={assignmentStatus.tone}>{assignmentStatus.label}</Pill>
            </p>
            {assignment.kind === 'substitute' && authVehicle && (
              <p className="mt-1.5 text-ink-2">
                Authorised to drive{' '}
                <Link to={`/admin/jeepneys/${encodeURIComponent(authVehicle.id)}`} className="font-bold text-brand hover:underline">
                  {authVehicle.id}
                </Link>{' '}
                ({authVehicle.plateNumber}) until {formatDateTime(assignment.authorization!.endsAt)} · {db.cooperatives.find((c) => c.id === authVehicle.cooperativeId)?.name} · Operator: {authOperator?.fullName ?? 'not recorded'}.
              </p>
            )}
            {assignment.delegatedTo && (
              <p className="mt-1.5 text-ink-2">
                {delegatedName} is authorised to drive {driver.vehicleId} until {formatDateTime(assignment.delegatedTo.endsAt)}. This driver cannot start trips on it meanwhile.
              </p>
            )}
          </div>
          {assignments.filter((a) => a.endedAt !== null).length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-xs font-bold text-muted uppercase">Previous assignments</p>
              <ul className="space-y-1 text-sm">
                {assignments
                  .filter((a) => a.endedAt !== null)
                  .map((a) => (
                    <li key={a.id} className="flex justify-between gap-3">
                      <span className="font-semibold">{a.vehicleId}</span>
                      <span className="text-muted">
                        {formatDate(a.startedAt)} – {formatDate(a.endedAt!)}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Section>

        {/* C2. Substitute authorisations (as substitute, or for this driver's own jeepney) */}
        <Section
          id="substitutes"
          title="Substitute assignments"
          icon={<UserCheck className="size-4" />}
          className="xl:col-span-2"
          actions={
            <Button size="sm" variant="secondary" onClick={() => setDialog('substitute')}>
              <Plus className="size-4" aria-hidden /> Authorise as substitute
            </Button>
          }
        >
          <AuthorizationHistory items={authorizations} now={now} />
        </Section>

        {/* G. Account management */}
        <Section id="account" title="Account management" icon={<UserCog className="size-4" />}>
          <ul className="divide-y divide-slate-100">
            {[
              { title: 'Edit driver information', body: 'Name, contact details and license information.', action: <Button size="sm" variant="secondary" onClick={() => setDialog('details')}>Edit</Button> },
              { title: 'Assign or change jeepney', body: 'The route and cooperative follow the assigned jeepney.', action: <Button size="sm" variant="secondary" onClick={() => setDialog('jeepney')}>Change</Button> },
              {
                title: 'Change route assignment',
                body: vehicle ? `Assign a jeepney on another route, or change ${vehicle.id}’s route in its record.` : 'Assign a jeepney on the required route.',
                action: vehicle ? (
                  <Link to={`/admin/jeepneys/${encodeURIComponent(vehicle.id)}`} className="inline-flex min-h-9 items-center rounded-[9px] bg-brand-light px-3.5 text-[13px] font-bold text-brand hover:bg-[#d8e8fa]">
                    Open {vehicle.id}
                  </Link>
                ) : null,
              },
              { title: 'Reset credentials', body: 'Issue a new temporary password. The driver is signed out and must choose a new password.', action: <Button size="sm" variant="secondary" onClick={() => setDialog('password')}><KeyRound className="size-4" aria-hidden /> Reset</Button> },
              {
                title: active ? 'Deactivate account' : 'Reactivate account',
                body: active ? 'Signs the driver out immediately and blocks sign-in and trips.' : 'Allows the driver to sign in again.',
                action: (
                  <Button size="sm" variant={active ? 'danger' : 'primary'} onClick={() => status.request(driver.id, driver.fullName, active)}>
                    {active ? 'Deactivate' : 'Activate'}
                  </Button>
                ),
              },
            ].map((row) => (
              <li key={row.title} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-bold">{row.title}</p>
                  <p className="text-xs text-muted">{row.body}</p>
                </div>
                <div className="shrink-0">{row.action}</div>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      {/* D. Documents */}
      <Section
        id="documents"
        className="mt-5"
        title="Required documents"
        icon={<FileText className="size-4" />}
        actions={
          <Button size="sm" onClick={() => setDialog('upload')}>
            <Upload className="size-4" aria-hidden /> Upload document
          </Button>
        }
      >
        <ul className="mb-4 flex flex-wrap gap-2" aria-label="Document checklist">
          {types
            .filter((t) => t.active)
            .map((t) => {
              const latest = docs.find((d) => d.typeId === t.id);
              const tone = latest ? DOC_STATUS[latest.status].tone : t.required ? 'red' : 'gray';
              return (
                <li key={t.id}>
                  <Pill tone={tone}>
                    {t.name}
                    {t.required ? ' (required)' : ''}: {latest ? DOC_STATUS[latest.status].label : 'Not on file'}
                  </Pill>
                </li>
              );
            })}
        </ul>
        {docs.length === 0 ? (
          <EmptyState icon={<FileText className="size-6" />} title="No documents on file">
            Upload scanned copies (PDF, PNG or JPEG, up to 5 MB). Files are private to administrators.
          </EmptyState>
        ) : (
          <TableWrap label="Driver documents">
            <thead>
              <tr>
                <th>Document type</th>
                <th>File</th>
                <th>Uploaded</th>
                <th>Expires</th>
                <th>Verification</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody data-testid="driver-documents">
              {docs.map((d) => {
                const exp = documentExpiry(d, now);
                return (
                  <tr key={d.id}>
                    <td className="font-semibold">{types.find((t) => t.id === d.typeId)?.name ?? 'Unknown type'}</td>
                    <td>
                      {d.fileName}
                      <span className="block text-xs text-muted">{formatBytes(d.sizeBytes)}</span>
                    </td>
                    <td className="whitespace-nowrap">
                      {formatDate(d.uploadedAt)}
                      <span className="block text-xs text-muted">by {d.uploadedBy}</span>
                    </td>
                    <td className="whitespace-nowrap">{d.expiresOn ? <Pill tone={exp!.tone}>{d.expiresOn}</Pill> : <span className="text-muted">—</span>}</td>
                    <td>
                      <Pill tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Pill>
                      {d.note && <span className="mt-1 block text-xs text-muted">{d.note}</span>}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <a href={api.admin.documentFileUrl(d.id)} target="_blank" rel="noreferrer" className="mr-1.5 inline-flex min-h-9 items-center gap-1 rounded-[9px] bg-brand-light px-3 text-[13px] font-bold text-brand hover:bg-[#d8e8fa]">
                        <Eye className="size-4" aria-hidden /> View<span className="sr-only"> {d.fileName}</span>
                      </a>
                      <a href={api.admin.documentFileUrl(d.id, true)} className="mr-1.5 inline-flex size-9 items-center justify-center rounded-[9px] border border-line text-ink hover:border-gray-400" aria-label={`Download ${d.fileName}`}>
                        <Download className="size-4" aria-hidden />
                      </a>
                      <Button size="sm" variant="outline" className="mr-1.5" onClick={() => setReviewDoc(d)}>
                        Review
                      </Button>
                      <Button size="sm" variant="ghost" className="!text-red-700" onClick={() => setDeleteDoc(d)} aria-label={`Delete ${d.fileName}`}>
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
        <p className="mt-3 text-xs text-muted">
          Which documents are required is set in <Link to="/admin/settings" className="font-bold text-brand hover:underline">Settings → Driver document types</Link>, following the terminal’s verified policy.
        </p>
      </Section>

      {/* E. Trip records */}
      <Section id="trips" className="mt-5" title="Trip records" icon={<RouteIcon className="size-4" />}>
        <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['Completed trip legs', stats.legs],
            ['Completed full rounds', stats.rounds],
            ['Total recorded trips', stats.total],
            ['Last active', stats.lastActive ? formatDate(stats.lastActive) : '—'],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-xl bg-paper px-3 py-3">
              <dt className="text-xs font-semibold text-muted">{k}</dt>
              <dd className="mt-0.5 text-xl font-extrabold text-ink tabular-nums" data-testid={`driver-stat-${String(k).toLowerCase().replace(/\s+/g, '-')}`}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
        {stats.recent.length === 0 ? (
          <EmptyState title="No trips recorded yet" />
        ) : (
          <TableWrap label="Recent trips">
            <thead>
              <tr>
                <th>Date</th>
                <th>Jeepney</th>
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
                    <td className="font-bold">{t.vehicleId}{t.assignmentType === 'substitute' && <span className="block text-[11px] font-semibold text-violet-700">As substitute</span>}</td>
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
      </Section>

      {/* F. Violations */}
      <Section
        id="violations"
        className="mt-5"
        title="Violations"
        icon={<ShieldAlert className="size-4" />}
        actions={
          <Button size="sm" variant="secondary" onClick={() => setViolation(emptyViolation({ driverId: driver.id, vehicleId: driver.vehicleId }))}>
            <Plus className="size-4" aria-hidden /> Record violation
          </Button>
        }
      >
        {violations.length === 0 ? (
          <EmptyState title="No violation records for this driver" />
        ) : (
          <TableWrap label="Driver violations">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Description</th>
                <th>Related vehicle</th>
                <th>Resolution</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {violations.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap">{v.date}</td>
                  <td className="font-semibold">{v.type}</td>
                  <td className="max-w-sm text-ink-2">{v.description || '—'}</td>
                  <td>{v.vehicleId ?? '—'}</td>
                  <td>
                    <Pill tone={v.status === 'resolved' ? 'green' : v.status === 'under_review' ? 'orange' : 'red'}>{v.status === 'under_review' ? 'Under review' : v.status === 'resolved' ? 'Resolved' : 'Open'}</Pill>
                  </td>
                  <td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => setViolation({ ...v })}>
                      Edit
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Section>

      {dialog === 'details' && <DriverDetailsModal driver={driver} onClose={() => setDialog(null)} />}
      {dialog === 'jeepney' && <ChangeJeepneyModal driver={driver} onClose={() => setDialog(null)} />}
      {dialog === 'password' && (
        <ResetPasswordModal
          driver={driver}
          onClose={() => setDialog(null)}
          onIssued={(password) => {
            setDialog(null);
            setIssued({ id: driver.id, password, isNew: false });
          }}
        />
      )}
      {dialog === 'upload' && <UploadDocumentModal driver={driver} onClose={() => setDialog(null)} />}
      {dialog === 'substitute' && <SubstituteModal substituteDriverId={driver.id} onClose={() => setDialog(null)} />}
      {reviewDoc && <ReviewDocumentModal doc={reviewDoc} onClose={() => setReviewDoc(null)} />}
      {deleteDoc && <DeleteDocumentModal doc={deleteDoc} onClose={() => setDeleteDoc(null)} />}
      {violation && <ViolationFormModal initial={violation} onClose={() => setViolation(null)} />}
      <IssuedCredentialsModal issued={issued} onClose={() => setIssued(null)} />
      {status.dialog}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Dialogs (each mounts only while open, so its form starts fresh)      */
/* ------------------------------------------------------------------ */

function DriverDetailsModal({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({
    fullName: driver.fullName,
    contactNumber: notRecorded(driver.contactNumber) ?? '',
    email: driver.email ?? '',
    licenseNumber: notRecorded(driver.licenseNumber) ?? '',
    licenseExpiry: driver.licenseExpiry ?? '',
    restrictionCodes: driver.restrictionCodes ?? '',
  }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    const v = e.target.value;
    setF((cur) => ({ ...cur, [k]: v }));
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.updateDriver(driver.id, f); // no vehicleId: assignment unchanged
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Driver information saved.', 'success');
    onClose();
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Edit driver information" description={`${driver.fullName} · ${driver.id}`}>
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <FormSection title="Personal information">
          <FormGrid>
            <Field label="Full name" value={f.fullName} onChange={set('fullName')} autoComplete="off" />
            <Field label="Contact number" optional type="tel" inputMode="tel" placeholder="09171234567" value={f.contactNumber} onChange={set('contactNumber')} />
            <Field label="E-mail" optional type="email" value={f.email} onChange={set('email')} autoComplete="off" />
          </FormGrid>
        </FormSection>
        <FormSection title="Driver license">
          <FormGrid>
            <Field label="License number" optional value={f.licenseNumber} onChange={set('licenseNumber')} />
            <Field label="License expiration" optional type="date" value={f.licenseExpiry} onChange={set('licenseExpiry')} />
            <Field label="Restriction codes" optional value={f.restrictionCodes} onChange={set('restrictionCodes')} placeholder="As printed on the license" hint="Only if recorded on the license." />
          </FormGrid>
        </FormSection>
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Save changes
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function ChangeJeepneyModal({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [vehicleId, setVehicleId] = useState(driver.vehicleId ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const taken = new Set(db.drivers.filter((d) => d.id !== driver.id).map((d) => d.vehicleId));
  const selected = db.vehicles.find((v) => v.id === vehicleId);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.updateDriver(driver.id, {
      fullName: driver.fullName,
      licenseNumber: notRecorded(driver.licenseNumber) ?? '',
      contactNumber: notRecorded(driver.contactNumber) ?? '',
      vehicleId: vehicleId || null,
    });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast(vehicleId ? `${driver.fullName} is now assigned to ${vehicleId}.` : `${driver.fullName} no longer has a jeepney assigned.`, 'success');
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Assign jeepney" description="The previous assignment is kept in the history with its end date.">
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <SelectField label="Jeepney" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} hint="Jeepneys already assigned to another driver are not listed.">
          <option value="">— Not assigned —</option>
          {db.vehicles
            .filter((v) => !taken.has(v.id))
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.id} · {v.plateNumber} · {db.routes.find((r) => r.id === v.routeId)?.name}
                {v.status !== 'active' ? ` (${v.status})` : ''}
              </option>
            ))}
        </SelectField>
        {selected && (
          <Notice className="mb-2">
            Route and cooperative will follow {selected.id}: {db.routes.find((r) => r.id === selected.routeId)?.name} · {db.cooperatives.find((c) => c.id === selected.cooperativeId)?.name}.
          </Notice>
        )}
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving} disabled={vehicleId === (driver.vehicleId ?? '')}>
            Save assignment
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ driver, onClose, onIssued }: { driver: Driver; onClose: () => void; onIssued: (password: string) => void }) {
  const [password, setPassword] = useState(() => makeTempPassword());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.updateDriver(driver.id, {
      fullName: driver.fullName,
      licenseNumber: notRecorded(driver.licenseNumber) ?? '',
      contactNumber: notRecorded(driver.contactNumber) ?? '',
      newPassword: password,
    });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    onIssued(password);
  };
  return (
    <Modal open onClose={onClose} title="Reset credentials" description={`${driver.fullName} · ${driver.id}`}>
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <Notice tone="warn" className="mb-4">
          The driver is signed out on every device and must choose a new password at the next sign-in. This action is recorded in the audit log.
        </Notice>
        <Field
          label="Temporary password"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint="Generated automatically. You can replace it (8+ characters with a letter and a number)."
        />
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Reset password
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

const ACCEPT: Record<string, 'application/pdf' | 'image/png' | 'image/jpeg'> = { 'application/pdf': 'application/pdf', 'image/png': 'image/png', 'image/jpeg': 'image/jpeg' };

function UploadDocumentModal({ driver, onClose }: { driver: Driver; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const types = db.documentTypes.filter((t) => t.active);
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const type = types.find((t) => t.id === typeId);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return setError('Choose a file to upload.');
    const mime = ACCEPT[file.type];
    if (!mime) return setError('Upload a PDF, PNG or JPEG file.');
    if (file.size > 5 * 1024 * 1024) return setError('The file must be smaller than 5 MB.');
    if (type?.hasExpiry && !expiresOn) return setError(`Enter the expiration date for the ${type.name}.`);
    setSaving(true);
    const res = await api.admin.uploadDocument(driver.id, { typeId, fileName: file.name, mimeType: mime, dataBase64: await fileToBase64(file), expiresOn });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Document uploaded. It is marked “Pending review” until verified.', 'success');
    onClose();
  };

  return (
    <Modal open onClose={onClose} title="Upload driver document" description="PDF, PNG or JPEG, up to 5 MB. Only administrators can open uploaded files.">
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        {types.length === 0 ? (
          <Notice tone="warn">No active document types. Add one in Settings first.</Notice>
        ) : (
          <>
            <SelectField label="Document type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.required ? ' (required)' : ''}
                </option>
              ))}
            </SelectField>
            <Field label="Expiration date" optional={!type?.hasExpiry} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} hint={type?.hasExpiry ? 'Required for this document type.' : undefined} />
            <div className="mb-4 flex flex-col gap-1.5">
              <label htmlFor="doc-file" className="text-[11px] font-bold tracking-[0.6px] text-muted uppercase">
                File
              </label>
              <input
                id="doc-file"
                ref={fileRef}
                type="file"
                accept="application/pdf,image/png,image/jpeg"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-[10px] border border-line bg-white px-3 py-3 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-light file:px-3 file:py-1.5 file:font-bold file:text-brand"
              />
              {file && (
                <p className="text-xs text-muted">
                  {file.name} · {formatBytes(file.size)}
                </p>
              )}
            </div>
          </>
        )}
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving} disabled={types.length === 0}>
            <Upload className="size-4" aria-hidden /> Upload
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function ReviewDocumentModal({ doc, onClose }: { doc: DriverDocument; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<{ status: DocumentStatus; expiresOn: string; note: string }>(() => ({ status: doc.status, expiresOn: doc.expiresOn ?? '', note: doc.note }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.reviewDocument(doc.id, f);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Document review saved.', 'success');
    onClose();
  };
  return (
    <Modal open onClose={onClose} title="Review document" description={doc.fileName}>
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <a href={api.admin.documentFileUrl(doc.id)} target="_blank" rel="noreferrer" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold text-brand hover:underline">
          <Eye className="size-4" aria-hidden /> Open the file in a new tab
        </a>
        <FormGrid>
          <SelectField label="Verification status" value={f.status} onChange={(e) => { const v = e.target.value as DocumentStatus; setF((c) => ({ ...c, status: v })); }}>
            <option value="pending">Pending review</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
          </SelectField>
          <Field label="Expiration date" optional type="date" value={f.expiresOn} onChange={(e) => { const v = e.target.value; setF((c) => ({ ...c, expiresOn: v })); }} />
        </FormGrid>
        <TextAreaField label="Note" optional value={f.note} onChange={(v) => setF((c) => ({ ...c, note: v }))} placeholder="e.g. Checked against the original license." />
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Save review
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

function DeleteDocumentModal({ doc, onClose }: { doc: DriverDocument; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      title="Delete this document?"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Keep document
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const res = await api.admin.deleteDocument(doc.id);
              setBusy(false);
              toast(res.ok ? 'Document deleted.' : res.error, res.ok ? 'success' : 'error');
              if (res.ok) onClose();
            }}
          >
            Delete permanently
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-2">
        <strong>{doc.fileName}</strong> will be removed from the server. This cannot be undone and is recorded in the audit log.
      </p>
    </Modal>
  );
}
