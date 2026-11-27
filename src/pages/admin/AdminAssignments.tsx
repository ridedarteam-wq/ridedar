/**
 * Shared administrator building blocks for accountability records:
 * - registered jeepney operators (separate records; no login accounts),
 * - temporary substitute-driver authorisations (with history),
 * - jeepney supporting records (registration etc.; none assumed mandatory).
 *
 * Every form is mounted only while open and updates its state functionally, so live data refreshes
 * (WebSocket) never reset a field or move the keyboard focus while the administrator is typing.
 */
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, Pencil, Plus, Trash2, UserCheck } from 'lucide-react';
import type { DocumentStatus, DriverAuthorization, DriverDocument, VehicleOperator, VehicleRecord } from '../../types';
import { Button, EmptyState, Field, FormActions, FormGrid, FormSection, Modal, Notice, Pill, SelectField, TextAreaField } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useCurrentUser, useDb } from '../../store/useStore';
import { api, type OperatorFields, type VehicleRecordFields } from '../../services/api';
import { authorizationStatus, driverOpenTrip } from '../../services/rules';
import { DOC_STATUS, fileToBase64, formatBytes, licenseStatus } from '../../lib/records';
import { formatDate, formatDateTime } from '../../lib/time';
import { TableWrap } from './AdminLayout';

/** Today in Philippine time, YYYY-MM-DD. */
export const phToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

/** Local "datetime-local" value (YYYY-MM-DDTHH:mm) for a timestamp. */
const toLocalInput = (t: number) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Examples only, to speed up typing. RideDar does not treat any of them as mandatory. */
export const RECORD_TYPE_EXAMPLES = ['Certificate of Registration (CR)', 'Official Receipt (OR)', 'Franchise / CPC', 'Insurance policy', 'Cooperative membership record'];

/* ------------------------------------------------------------------ */
/* Operators                                                            */
/* ------------------------------------------------------------------ */

export const EMPTY_OPERATOR: OperatorFields = { fullName: '', registrationRef: '', contactNumber: '', email: '', note: '' };

/** Create / edit a registered operator. */
export function OperatorFormModal({ initial, defaultCooperativeId, onClose, onSaved }: { initial: VehicleOperator | null; defaultCooperativeId?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const db = useDb();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    fullName: initial?.fullName ?? '',
    registrationRef: initial?.registrationRef ?? '',
    contactNumber: initial?.contactNumber ?? '',
    email: initial?.email ?? '',
    note: initial?.note ?? '',
    cooperativeId: initial?.cooperativeId ?? defaultCooperativeId ?? db.cooperatives[0]?.id ?? '',
    status: initial?.status ?? ('active' as VehicleOperator['status']),
  }));
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((cur) => ({ ...cur, [k]: v }));
  const units = initial ? db.vehicles.filter((v) => v.operatorId === initial.id) : [];

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.fullName.trim().length < 2) {
      setNameError('Enter the operator’s full name (or registered business name).');
      return;
    }
    setSaving(true);
    const res = initial ? await api.admin.updateOperator(initial.id, f) : await api.admin.createOperator(f);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast(`Operator ${res.value.id} ${initial ? 'updated' : 'recorded'}.`, 'success');
    onSaved?.(res.value.id);
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" title={initial ? `Edit operator ${initial.id}` : 'Record a jeepney operator'} description="The registered operator/owner of one or more units. A separate record from the cooperative, the drivers and the chairman; operators do not get a RideDar login.">
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <FormSection title="Registered operator">
          <FormGrid>
            <Field label="Operator / owner full name" value={f.fullName} error={nameError} onChange={(e) => (set('fullName', e.target.value), setNameError(''))} autoComplete="off" />
            <Field label="Operator record / registration reference" optional value={f.registrationRef} onChange={(e) => set('registrationRef', e.target.value)} hint="As written in the terminal’s or cooperative’s records, if any." />
            <Field label="Authorised contact number" optional type="tel" inputMode="tel" value={f.contactNumber} onChange={(e) => set('contactNumber', e.target.value)} hint="Private: visible to administrators only." />
            <Field label="E-mail" optional type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="off" />
          </FormGrid>
        </FormSection>
        <FormSection title="Cooperative association">
          <FormGrid>
            <SelectField label="Cooperative" value={f.cooperativeId} onChange={(e) => set('cooperativeId', e.target.value)} hint={units.length ? `Linked units: ${units.map((u) => u.id).join(', ')}` : undefined}>
              {db.cooperatives.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            {initial && (
              <SelectField label="Record status" value={f.status} onChange={(e) => set('status', e.target.value)} hint="Inactive operators can’t be linked to more units.">
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </SelectField>
            )}
          </FormGrid>
          <TextAreaField label="Note" optional rows={2} value={f.note} onChange={(v) => set('note', v)} />
        </FormSection>
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            {initial ? 'Save operator' : 'Record operator'}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Substitute drivers                                                   */
/* ------------------------------------------------------------------ */

const AUTH_STATUS: Record<ReturnType<typeof authorizationStatus>, { tone: 'green' | 'blue' | 'gray' | 'red'; label: string }> = {
  active: { tone: 'green', label: 'Active now' },
  scheduled: { tone: 'blue', label: 'Scheduled' },
  ended: { tone: 'gray', label: 'Ended' },
  revoked: { tone: 'red', label: 'Ended early' },
};

export function AuthorizationStatusPill({ a, now }: { a: DriverAuthorization; now: number }) {
  const s = AUTH_STATUS[authorizationStatus(a, now)];
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

/**
 * Authorise a registered driver to temporarily operate a jeepney instead of its primary driver.
 * The substitute signs in with their OWN account; history keeps who drove each trip.
 */
export function SubstituteModal({ vehicleId: presetVehicle, substituteDriverId: presetDriver, onClose }: { vehicleId?: string; substituteDriverId?: string; onClose: () => void }) {
  const db = useDb();
  const me = useCurrentUser();
  const toast = useToast();
  const [now] = useState(() => Date.now());
  const [f, setF] = useState(() => ({
    vehicleId: presetVehicle ?? '',
    substituteDriverId: presetDriver ?? '',
    reason: '',
    startsAt: toLocalInput(now),
    // Default: until the end of today (a driver unavailable "today"); at least 1 hour.
    endsAt: toLocalInput(Math.max(new Date(now).setHours(23, 59, 0, 0), now + 3600_000)),
  }));
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const set = (k: keyof typeof f, v: string) => {
    setF((cur) => ({ ...cur, [k]: v }));
    setFieldErrors((cur) => (cur[k] ? { ...cur, [k]: '' } : cur));
  };
  const vehicle = db.vehicles.find((v) => v.id === f.vehicleId);
  const primary = vehicle ? db.drivers.find((d) => d.vehicleId === vehicle.id) : undefined;
  const operator = vehicle?.operatorId ? db.operators.find((o) => o.id === vehicle.operatorId) : undefined;
  const coop = vehicle ? db.cooperatives.find((c) => c.id === vehicle.cooperativeId) : undefined;
  const activeUser = (userId: string) => db.users.find((u) => u.id === userId)?.accountStatus === 'active';
  const candidates = db.drivers.filter((d) => d.id !== primary?.id && activeUser(d.userId));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!f.vehicleId) errs.vehicleId = 'Select the jeepney.';
    if (!f.substituteDriverId) errs.substituteDriverId = 'Select the substitute driver.';
    if (f.reason.trim().length < 3) errs.reason = 'Enter the replacement reason.';
    const startsAt = new Date(f.startsAt).getTime();
    const endsAt = new Date(f.endsAt).getTime();
    if (!Number.isFinite(startsAt)) errs.startsAt = 'Enter when the authorisation starts.';
    if (!Number.isFinite(endsAt)) errs.endsAt = 'Enter when it ends.';
    else if (endsAt <= startsAt) errs.endsAt = 'The end must be after the start.';
    setFieldErrors(errs);
    if (Object.values(errs).some(Boolean)) return;
    setSaving(true);
    const res = await api.admin.authorizeSubstitute({ vehicleId: f.vehicleId, substituteDriverId: f.substituteDriverId, reason: f.reason, startsAt, endsAt });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      errorRef.current?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const sub = db.drivers.find((d) => d.id === f.substituteDriverId);
    toast(`${sub?.fullName ?? f.substituteDriverId} is authorised to drive ${f.vehicleId}.`, 'success');
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" title="Authorise a substitute driver" description="For when the primary driver is unavailable. The substitute uses their own driver account; the primary driver cannot start trips on this unit during the period.">
      <form onSubmit={save} noValidate>
        <div ref={errorRef}>
          {error && (
            <Notice tone="error" className="mb-4">
              {error}
            </Notice>
          )}
        </div>
        <FormSection title="Jeepney and drivers">
          <FormGrid>
            <SelectField label="Jeepney" value={f.vehicleId} disabled={!!presetVehicle} error={fieldErrors.vehicleId} onChange={(e) => set('vehicleId', e.target.value)}>
              <option value="">— Select jeepney —</option>
              {db.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id} · {v.plateNumber}
                </option>
              ))}
            </SelectField>
            <SelectField label="Substitute driver" value={f.substituteDriverId} disabled={!!presetDriver} error={fieldErrors.substituteDriverId} onChange={(e) => set('substituteDriverId', e.target.value)} hint="Registered, active driver accounts only.">
              <option value="">— Select driver —</option>
              {candidates.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} · {d.id}
                  {d.vehicleId ? ` (primary of ${d.vehicleId})` : ' (no primary jeepney)'}
                  {driverOpenTrip(db, d.id) ? ' · on a trip now' : ''}
                </option>
              ))}
            </SelectField>
          </FormGrid>
          {vehicle && (
            <dl className="mb-4 grid gap-x-6 gap-y-2 rounded-xl bg-paper px-4 py-3 text-sm sm:grid-cols-3" data-testid="substitute-links">
              <div>
                <dt className="text-xs font-semibold text-muted">Primary driver</dt>
                <dd className="font-semibold">{primary ? `${primary.fullName} (${primary.id})` : 'None assigned'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted">Cooperative</dt>
                <dd className="font-semibold">{coop?.name ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted">Registered operator</dt>
                <dd className="font-semibold">{operator?.fullName ?? 'Not recorded'}</dd>
              </div>
            </dl>
          )}
        </FormSection>
        <FormSection title="Authorisation period and reason">
          <FormGrid>
            <Field label="Starts" type="datetime-local" value={f.startsAt} error={fieldErrors.startsAt} onChange={(e) => set('startsAt', e.target.value)} />
            <Field label="Ends" type="datetime-local" value={f.endsAt} error={fieldErrors.endsAt} onChange={(e) => set('endsAt', e.target.value)} hint="At most 31 days. It can be ended early." />
          </FormGrid>
          <Field label="Replacement reason" value={f.reason} error={fieldErrors.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. Primary driver on sick leave" />
          <p className="text-xs text-muted">Recorded with your administrator account ({me?.login ?? 'administrator'}) and kept in the assignment history.</p>
        </FormSection>
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            <UserCheck className="size-4" aria-hidden /> Authorise substitute
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** History table of substitute authorisations (for a jeepney or a driver), with "End now". */
export function AuthorizationHistory({ items, now }: { items: DriverAuthorization[]; now: number }) {
  const db = useDb();
  const toast = useToast();
  const [ending, setEnding] = useState<DriverAuthorization | null>(null);
  const [busy, setBusy] = useState(false);
  const name = (id: string | null) => (id ? (db.drivers.find((d) => d.id === id)?.fullName ?? id) : '—');
  if (!items.length) return <p className="text-sm text-muted">No substitute authorisations recorded.</p>;
  const sorted = [...items].sort((a, b) => b.startsAt - a.startsAt);
  return (
    <>
      <TableWrap label="Substitute driver authorisations">
        <thead>
          <tr>
            <th scope="col">Jeepney</th>
            <th scope="col">Primary driver</th>
            <th scope="col">Temporary driver</th>
            <th scope="col">Period</th>
            <th scope="col">Reason</th>
            <th scope="col">Authorised by</th>
            <th scope="col">Status</th>
            <th scope="col" className="text-right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody data-testid="authorization-history">
          {sorted.map((a) => {
            const st = authorizationStatus(a, now);
            return (
              <tr key={a.id}>
                <td className="font-bold whitespace-nowrap">
                  <Link to={`/admin/jeepneys/${encodeURIComponent(a.vehicleId)}`} className="text-brand hover:underline">
                    {a.vehicleId}
                  </Link>
                </td>
                <td>{a.primaryDriverId ? <Link to={`/admin/drivers/${encodeURIComponent(a.primaryDriverId)}`} className="hover:underline">{name(a.primaryDriverId)}</Link> : '—'}</td>
                <td>
                  <Link to={`/admin/drivers/${encodeURIComponent(a.substituteDriverId)}`} className="font-semibold hover:underline">
                    {name(a.substituteDriverId)}
                  </Link>
                </td>
                <td className="text-xs whitespace-nowrap">
                  {formatDateTime(a.startsAt)}
                  <span className="block text-muted">to {formatDateTime(a.revokedAt ?? a.endsAt)}</span>
                </td>
                <td className="max-w-[220px]">{a.reason}</td>
                <td className="text-xs">
                  {a.authorizedBy}
                  {a.revokedBy && <span className="block text-muted">ended by {a.revokedBy}</span>}
                </td>
                <td>
                  <AuthorizationStatusPill a={a} now={now} />
                </td>
                <td className="text-right whitespace-nowrap">
                  {(st === 'active' || st === 'scheduled') && (
                    <Button size="sm" variant="outline" onClick={() => setEnding(a)}>
                      {st === 'active' ? 'End now' : 'Cancel'}
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </TableWrap>
      <Modal
        open={!!ending}
        onClose={() => setEnding(null)}
        title={`End ${name(ending?.substituteDriverId ?? null)}’s authorisation?`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEnding(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busy}
              onClick={async () => {
                if (!ending) return;
                setBusy(true);
                const res = await api.admin.revokeSubstitute(ending.id);
                setBusy(false);
                setEnding(null);
                toast(res.ok ? `Authorisation for ${ending.vehicleId} ended. The primary driver can start trips again.` : res.error, res.ok ? 'success' : 'error');
              }}
            >
              End authorisation
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">{ending?.vehicleId} returns to its primary driver. The record stays in the history.</p>
      </Modal>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Jeepney supporting records                                           */
/* ------------------------------------------------------------------ */

const STATUS_OPTIONS: { value: DocumentStatus; label: string }[] = [
  { value: 'pending', label: 'Pending verification' },
  { value: 'verified', label: 'Verified' },
  { value: 'rejected', label: 'Rejected' },
];

export function RecordStatusSelect({ value, onChange, label = 'Verification status' }: { value: DocumentStatus; onChange: (v: DocumentStatus) => void; label?: string }) {
  return (
    <SelectField label={label} value={value} onChange={(e) => onChange(e.target.value as DocumentStatus)}>
      {STATUS_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectField>
  );
}

export function RecordTypeField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <>
      <Field label="Record type" list="rd-record-types" value={value} error={error} onChange={(e) => onChange(e.target.value)} placeholder="Name as written on the document" />
      <datalist id="rd-record-types">
        {RECORD_TYPE_EXAMPLES.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </>
  );
}

function VehicleRecordModal({ vehicleId, initial, onClose }: { vehicleId: string; initial: VehicleRecord | null; onClose: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<VehicleRecordFields>(() => ({
    recordType: initial?.recordType ?? '',
    reference: initial?.reference ?? '',
    expiresOn: initial?.expiresOn ?? '',
    status: initial?.status ?? 'pending',
    note: initial?.note ?? '',
  }));
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [typeError, setTypeError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof VehicleRecordFields>(k: K, v: VehicleRecordFields[K]) => setF((cur) => ({ ...cur, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.recordType.trim().length < 2) return setTypeError('Enter the record type.');
    if (file && file.size > 5 * 1024 * 1024) return setError('The file must be smaller than 5 MB.');
    setSaving(true);
    const res = initial
      ? await api.admin.updateVehicleRecord(initial.id, f)
      : await api.admin.addVehicleRecord(vehicleId, file ? { ...f, fileName: file.name, mimeType: file.type as DriverDocument['mimeType'], dataBase64: await fileToBase64(file) } : f);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast(initial ? 'Record updated.' : 'Supporting record added.', 'success');
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" title={initial ? 'Edit supporting record' : `Add a supporting record for ${vehicleId}`} description="Record only what the terminal actually keeps on file. RideDar does not treat any document as mandatory.">
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <FormGrid>
          <RecordTypeField value={f.recordType} error={typeError} onChange={(v) => (set('recordType', v), setTypeError(''))} />
          <Field label="Reference / document no." optional value={f.reference} onChange={(e) => set('reference', e.target.value)} />
          <Field label="Expiration date" optional type="date" value={f.expiresOn} onChange={(e) => set('expiresOn', e.target.value)} />
          <RecordStatusSelect value={f.status} onChange={(v) => set('status', v)} />
        </FormGrid>
        {!initial && (
          <Field
            label="Scanned copy"
            optional
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            className="[&_input]:h-auto [&_input]:py-2.5"
            hint="PDF, PNG or JPEG, up to 5 MB. Stored privately; only administrators can open it."
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        )}
        <TextAreaField label="Note" optional rows={2} value={f.note} onChange={(v) => set('note', v)} />
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            {initial ? 'Save record' : 'Add record'}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Supporting records of one jeepney with add / edit / view / delete. */
export function VehicleRecordsTable({ vehicleId, now }: { vehicleId: string; now: number }) {
  const db = useDb();
  const toast = useToast();
  const [editing, setEditing] = useState<{ rec: VehicleRecord | null } | null>(null);
  const [deleting, setDeleting] = useState<VehicleRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const records = db.vehicleRecords.filter((r) => r.vehicleId === vehicleId).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button size="sm" variant="secondary" onClick={() => setEditing({ rec: null })}>
          <Plus className="size-4" aria-hidden /> Add record
        </Button>
      </div>
      {records.length === 0 ? (
        <EmptyState title="No supporting records on file">Add the vehicle registration or other records the terminal keeps for this unit.</EmptyState>
      ) : (
        <TableWrap label="Supporting records">
          <thead>
            <tr>
              <th scope="col">Record</th>
              <th scope="col">Reference</th>
              <th scope="col">Expiration</th>
              <th scope="col">Verification</th>
              <th scope="col">File</th>
              <th scope="col" className="text-right">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody data-testid="vehicle-records">
            {records.map((r) => {
              const exp = r.expiresOn ? licenseStatus(r.expiresOn, now) : null;
              return (
                <tr key={r.id}>
                  <td className="font-semibold">
                    {r.recordType}
                    <span className="block text-xs font-normal text-muted">Added {formatDate(r.createdAt)}</span>
                  </td>
                  <td>{r.reference || <span className="text-muted">—</span>}</td>
                  <td className="whitespace-nowrap">{r.expiresOn ? <>{r.expiresOn} {exp && <Pill tone={exp.tone}>{exp.label}</Pill>}</> : <span className="text-muted">None recorded</span>}</td>
                  <td>
                    <Pill tone={DOC_STATUS[r.status].tone}>{DOC_STATUS[r.status].label}</Pill>
                  </td>
                  <td className="whitespace-nowrap">
                    {r.fileName ? (
                      <span className="inline-flex items-center gap-1">
                        <a href={api.admin.vehicleRecordFileUrl(r.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
                          <Eye className="size-4" aria-hidden /> View
                        </a>
                        <a href={api.admin.vehicleRecordFileUrl(r.id, true)} className="ml-2 inline-flex items-center text-muted hover:text-ink" aria-label={`Download ${r.fileName}`}>
                          <Download className="size-4" aria-hidden />
                        </a>
                        <span className="ml-1 text-xs text-muted">{r.sizeBytes ? formatBytes(r.sizeBytes) : ''}</span>
                      </span>
                    ) : (
                      <span className="text-muted">No file</span>
                    )}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="secondary" className="mr-1.5" onClick={() => setEditing({ rec: r })} aria-label={`Edit ${r.recordType}`}>
                      <Pencil className="size-4" aria-hidden />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleting(r)} aria-label={`Delete ${r.recordType}`}>
                      <Trash2 className="size-4 text-red-700" aria-hidden />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      {editing && <VehicleRecordModal vehicleId={vehicleId} initial={editing.rec} onClose={() => setEditing(null)} />}
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.recordType}”?`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setDeleting(null)}>
              Keep record
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busy}
              onClick={async () => {
                if (!deleting) return;
                setBusy(true);
                const res = await api.admin.deleteVehicleRecord(deleting.id);
                setBusy(false);
                setDeleting(null);
                toast(res.ok ? 'Record deleted.' : res.error, res.ok ? 'success' : 'error');
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">The record{deleting?.fileName ? ' and its stored file' : ''} will be removed. The deletion is kept in the audit log.</p>
      </Modal>
    </>
  );
}
