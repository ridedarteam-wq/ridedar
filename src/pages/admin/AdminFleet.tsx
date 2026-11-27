import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import type { Vehicle } from '../../types';
import { Button, EmptyState, Field, FormActions, FormGrid, FormSection, KeyValue, Modal, Notice, Pill, SelectField, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useDb } from '../../store/useStore';
import { activeAuthorizationForDriver, currentAuthorizedDriver, driverOpenTrip } from '../../services/rules';
import { api, type OperatorFields, type VehicleRecordFields } from '../../services/api';
import { formatDate, formatDateTime } from '../../lib/time';
import { useNow } from '../../hooks/useNow';
import { EMPTY_OPERATOR, phToday, RecordStatusSelect, RecordTypeField } from './AdminAssignments';
import { isOpenTrip } from '../../lib/trips';
import { AdminSection, Filters, TableWrap } from './AdminLayout';

/* ------------------------------------------------------------------ */
/* Shared admin dialogs (used by list pages and record pages)           */
/* ------------------------------------------------------------------ */

const EMPTY_VEHICLE: Vehicle = { id: '', plateNumber: '', cooperativeId: '', routeId: 'san-fernando', variantId: 'sf-main', status: 'active', operatorId: null };

type OperatorMode = 'existing' | 'new' | 'none';
type RecordRow = VehicleRecordFields & { key: string };
const newRecordRow = (): RecordRow => ({ key: Math.random().toString(36).slice(2), recordType: '', reference: '', expiresOn: '', status: 'pending', note: '' });

/**
 * Register / edit a jeepney with its accountability links: cooperative (from the route), registered
 * operator, primary driver and supporting records. Registration is saved in ONE server transaction.
 *
 * Mount it only while open so its form state starts fresh each time. Every field updates the form
 * functionally and nothing is re-mounted while typing, so live data refreshes never move focus.
 */
export function JeepneyFormModal({ initial, onClose }: { initial: Vehicle | null; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const isNew = !initial;
  const [now] = useState(() => Date.now());
  const currentPrimary = initial ? db.drivers.find((d) => d.vehicleId === initial.id) : undefined;
  const [form, setForm] = useState(() => ({
    v: initial ? { ...initial, operatorId: initial.operatorId ?? null } : { ...EMPTY_VEHICLE },
    operatorMode: (initial ? (initial.operatorId ? 'existing' : 'none') : 'existing') as OperatorMode,
    newOperator: { ...EMPTY_OPERATOR },
    primaryDriverId: currentPrimary?.id ?? '',
    effectiveDate: phToday(),
    records: [] as RecordRow[],
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);
  const { v } = form;
  const route = db.routes.find((r) => r.id === v.routeId);
  const coop = db.cooperatives.find((c) => c.id === route?.cooperativeId);

  /** Functional updates: a keystroke is never applied to a stale copy of the form. */
  const patchV = (p: Partial<Vehicle>) => setForm((cur) => ({ ...cur, v: { ...cur.v, ...p } }));
  const patch = (p: Partial<typeof form>) => setForm((cur) => ({ ...cur, ...p }));
  const patchOp = (k: keyof OperatorFields, val: string) => setForm((cur) => ({ ...cur, newOperator: { ...cur.newOperator, [k]: val } }));
  const patchRecord = (key: string, p: Partial<VehicleRecordFields>) => setForm((cur) => ({ ...cur, records: cur.records.map((r) => (r.key === key ? { ...r, ...p } : r)) }));
  const clearError = (k: string) => setErrors((cur) => (cur[k] ? { ...cur, [k]: '' } : cur));

  // Operators of THIS route's cooperative (plus the currently linked one, even if inactive).
  const operators = db.operators.filter((o) => o.cooperativeId === route?.cooperativeId && (o.status === 'active' || o.id === initial?.operatorId));
  const selectedOperator = v.operatorId ? db.operators.find((o) => o.id === v.operatorId) : undefined;
  const operatorMismatch = !!selectedOperator && selectedOperator.cooperativeId !== route?.cooperativeId;
  // Primary-driver choices: active drivers without a primary jeepney, plus the current one.
  const driverChoices = db.drivers.filter((d) => (d.id === currentPrimary?.id || !d.vehicleId) && db.users.find((u) => u.id === d.userId)?.accountStatus === 'active');
  const authorized = initial ? currentAuthorizedDriver(db, initial.id, now) : null;
  const driverChanged = form.primaryDriverId !== (currentPrimary?.id ?? '');
  const primaryOnTrip = !!currentPrimary && driverChanged && !!driverOpenTrip(db, currentPrimary.id);
  const existingRecords = initial ? db.vehicleRecords.filter((r) => r.vehicleId === initial.id).length : 0;

  const validate = () => {
    const errs: Record<string, string> = {};
    if (isNew && !/^J-\d{3,}$/i.test(v.id.trim())) errs.id = 'Enter the unit number as J- followed by digits, e.g. J-025.';
    if (!v.plateNumber.trim()) errs.plateNumber = 'Enter the plate number.';
    if (form.operatorMode === 'existing' && !v.operatorId) errs.operatorId = 'Select the registered operator, or choose “Add a new operator”.';
    if (operatorMismatch) errs.operatorId = 'This operator belongs to another cooperative. Choose an operator of this route’s cooperative.';
    if (form.operatorMode === 'new' && form.newOperator.fullName.trim().length < 2) errs.opName = 'Enter the operator’s full name.';
    form.records.forEach((r) => {
      if ((r.reference || r.expiresOn) && r.recordType.trim().length < 2) errs[`rec-${r.key}`] = 'Enter the record type.';
    });
    return errs;
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setError('Please correct the highlighted fields.');
      topRef.current?.scrollIntoView({ block: 'nearest' });
      return;
    }
    setError('');
    setSaving(true);
    const vehicle: Vehicle = { ...v, operatorId: form.operatorMode === 'existing' ? v.operatorId : null };
    const res = isNew
      ? await api.admin.createVehicle(vehicle, {
          newOperator: form.operatorMode === 'new' ? form.newOperator : null,
          primaryDriverId: form.primaryDriverId || undefined,
          assignmentEffectiveDate: form.primaryDriverId ? form.effectiveDate : undefined,
          records: form.records.filter((r) => r.recordType.trim()).map(({ key: _k, ...r }) => (void _k, r)),
        })
      : await api.admin.updateVehicle(vehicle, driverChanged ? { primaryDriverId: form.primaryDriverId || null, assignmentEffectiveDate: form.effectiveDate } : {});
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      topRef.current?.scrollIntoView({ block: 'nearest' });
      return;
    }
    toast(`Jeepney ${res.value.id} ${isNew ? 'registered' : 'updated'}.`, 'success');
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={isNew ? 'Register jeepney' : `Edit ${v.id}`}
      description={isNew ? 'Record the unit with its cooperative, registered operator and assigned driver.' : 'Update the unit, its registered operator or its primary driver.'}
    >
      <form onSubmit={save} noValidate>
        <div ref={topRef}>
          {error && (
            <Notice tone="error" className="mb-4">
              {error}
            </Notice>
          )}
        </div>

        <FormSection title="Vehicle information">
          <FormGrid>
            <Field
              label="Unit number"
              placeholder="J-025"
              autoCapitalize="characters"
              value={v.id}
              disabled={!isNew}
              error={errors.id}
              hint={isNew ? 'Format: J- followed by digits.' : 'Unit numbers cannot be changed.'}
              onChange={(e) => (patchV({ id: e.target.value }), clearError('id'))}
            />
            <Field label="Plate number" placeholder="ABC-1234" autoCapitalize="characters" value={v.plateNumber} error={errors.plateNumber} onChange={(e) => (patchV({ plateNumber: e.target.value }), clearError('plateNumber'))} />
            <SelectField
              label="Route"
              value={v.routeId}
              onChange={(e) => {
                const r = db.routes.find((x) => x.id === e.target.value)!;
                const keepOperator = selectedOperator?.cooperativeId === r.cooperativeId;
                patchV({ routeId: r.id, variantId: r.variants[0]?.id ?? '', operatorId: keepOperator ? v.operatorId : null });
              }}
            >
              {db.routes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </SelectField>
            <SelectField label="Service / variant" value={v.variantId} onChange={(e) => patchV({ variantId: e.target.value })}>
              {route?.variants.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </SelectField>
            <Field label="Cooperative" value={coop?.name ?? '—'} readOnly disabled hint="Set automatically from the route." />
            <SelectField label="Vehicle status" value={v.status} onChange={(e) => patchV({ status: e.target.value as Vehicle['status'] })}>
              <option value="active">Active</option>
              <option value="maintenance">Maintenance</option>
              <option value="inactive">Inactive</option>
            </SelectField>
          </FormGrid>
        </FormSection>

        <FormSection title="Registered operator" description={`The unit’s registered operator/owner or authorised operator, associated with ${coop?.name ?? 'the route’s cooperative'}. Not the chairman, and not necessarily the driver.`}>
          <div className="mb-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Registered operator">
            {(
              [
                ['existing', 'Select a recorded operator'],
                ...(isNew ? ([['new', 'Add a new operator']] as const) : []),
                ['none', 'Not yet recorded'],
              ] as [OperatorMode, string][]
            ).map(([mode, label]) => (
              <label key={mode} className={cx('flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold', form.operatorMode === mode ? 'border-brand bg-brand-subtle text-brand' : 'border-line bg-white text-ink-2')}>
                <input type="radio" name="operator-mode" className="size-4 accent-brand" checked={form.operatorMode === mode} onChange={() => (patch({ operatorMode: mode }), clearError('operatorId'), clearError('opName'))} />
                {label}
              </label>
            ))}
          </div>
          {form.operatorMode === 'existing' && (
            <FormGrid>
              <SelectField label="Operator / owner" value={v.operatorId ?? ''} error={errors.operatorId} onChange={(e) => (patchV({ operatorId: e.target.value || null }), clearError('operatorId'))} hint={operators.length ? undefined : 'No operator recorded for this cooperative yet. Choose “Add a new operator”.'}>
                <option value="">— Select operator —</option>
                {operators.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.fullName}
                    {o.registrationRef ? ` · ${o.registrationRef}` : ''}
                    {o.status === 'inactive' ? ' (inactive)' : ''}
                  </option>
                ))}
              </SelectField>
              {selectedOperator && (
                <dl className="mb-4 self-end rounded-xl bg-paper px-4 py-3 text-sm">
                  <dt className="text-xs font-semibold text-muted">Operator record</dt>
                  <dd className="font-semibold">
                    {selectedOperator.id}
                    {selectedOperator.registrationRef ? ` · Ref. ${selectedOperator.registrationRef}` : ''}
                  </dd>
                  <dd className="text-xs text-muted">Contact: {selectedOperator.contactNumber || 'not recorded'}</dd>
                </dl>
              )}
            </FormGrid>
          )}
          {form.operatorMode === 'new' && (
            <FormGrid>
              <Field label="Operator / owner full name" value={form.newOperator.fullName} error={errors.opName} autoComplete="off" onChange={(e) => (patchOp('fullName', e.target.value), clearError('opName'))} />
              <Field label="Operator record or registration reference" optional value={form.newOperator.registrationRef} onChange={(e) => patchOp('registrationRef', e.target.value)} />
              <Field label="Authorised contact number" optional type="tel" inputMode="tel" value={form.newOperator.contactNumber} onChange={(e) => patchOp('contactNumber', e.target.value)} hint="Private: administrators only." />
              <Field label="E-mail" optional type="email" autoComplete="off" value={form.newOperator.email} onChange={(e) => patchOp('email', e.target.value)} />
              <Field label="Cooperative association" value={coop?.name ?? '—'} readOnly disabled hint="Follows the selected route." />
            </FormGrid>
          )}
          {form.operatorMode === 'none' && <p className="mb-4 text-sm text-muted">The operator will show as “not recorded” until it is added. It can be added later from this unit’s record.</p>}
        </FormSection>

        <FormSection title="Assigned driver" description="The primary driver is the unit’s regular driver. Temporary substitutes are authorised separately (with a reason and period) from the jeepney record.">
          <FormGrid>
            <SelectField label="Primary driver" optional value={form.primaryDriverId} onChange={(e) => patch({ primaryDriverId: e.target.value })} hint="Drivers who already have a primary jeepney are not listed.">
              <option value="">— No primary driver yet —</option>
              {driverChoices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} · {d.id}
                </option>
              ))}
            </SelectField>
            <Field
              label="Assignment effective date"
              type="date"
              value={form.effectiveDate}
              max={phToday()}
              disabled={!form.primaryDriverId || (!isNew && !driverChanged)}
              hint={!isNew && !driverChanged ? 'Changes only when the primary driver changes.' : 'Today or earlier.'}
              onChange={(e) => patch({ effectiveDate: e.target.value })}
            />
          </FormGrid>
          <dl className="mb-4 grid gap-x-6 gap-y-2 rounded-xl bg-paper px-4 py-3 text-sm sm:grid-cols-2" data-testid="jeepney-form-authorized">
            <div>
              <dt className="text-xs font-semibold text-muted">Current authorised driver</dt>
              <dd className="font-semibold">
                {authorized?.kind === 'substitute' && authorized.driver
                  ? `${authorized.driver.fullName} (substitute until ${formatDateTime(authorized.authorization!.endsAt)})`
                  : form.primaryDriverId
                    ? (db.drivers.find((d) => d.id === form.primaryDriverId)?.fullName ?? form.primaryDriverId)
                    : 'None'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted">Assignment type</dt>
              <dd className="font-semibold">{authorized?.kind === 'substitute' ? 'Temporary substitute' : form.primaryDriverId ? 'Primary (regular driver)' : '—'}</dd>
            </div>
          </dl>
          {primaryOnTrip && <Notice tone="warn" className="mb-4">{currentPrimary!.fullName} is on an active trip. The primary driver can only change after it ends.</Notice>}
        </FormSection>

        <FormSection title="Supporting records" description="Optional. Record only what the terminal actually keeps on file; RideDar does not treat any document as mandatory.">
          {isNew ? (
            <>
              {form.records.map((r, i) => (
                <div key={r.key} className="mb-3 rounded-xl border border-line p-3 pb-0" role="group" aria-label={`Supporting record ${i + 1}`}>
                  <FormGrid>
                    <RecordTypeField value={r.recordType} error={errors[`rec-${r.key}`]} onChange={(val) => (patchRecord(r.key, { recordType: val }), clearError(`rec-${r.key}`))} />
                    <Field label="Reference / document no." optional value={r.reference} onChange={(e) => patchRecord(r.key, { reference: e.target.value })} />
                    <Field label="Expiration date" optional type="date" value={r.expiresOn} onChange={(e) => patchRecord(r.key, { expiresOn: e.target.value })} />
                    <RecordStatusSelect value={r.status} onChange={(val) => patchRecord(r.key, { status: val })} />
                  </FormGrid>
                  <div className="-mt-2 mb-3 flex justify-end">
                    <Button size="sm" variant="ghost" onClick={() => patch({ records: form.records.filter((x) => x.key !== r.key) })}>
                      <Trash2 className="size-4" aria-hidden /> Remove record {i + 1}
                    </Button>
                  </div>
                </div>
              ))}
              {form.records.length < 10 && (
                <Button size="sm" variant="secondary" onClick={() => patch({ records: [...form.records, newRecordRow()] })}>
                  <Plus className="size-4" aria-hidden /> Add a supporting record
                </Button>
              )}
              <p className="mt-2 mb-4 text-xs text-muted">Scanned copies can be attached from the jeepney record after registration.</p>
            </>
          ) : (
            <p className="mb-4 text-sm text-ink-2">
              {existingRecords} record{existingRecords === 1 ? '' : 's'} on file. Add, verify or attach files in the <strong>Supporting records</strong> section of {v.id}’s record.
            </p>
          )}
        </FormSection>

        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving} disabled={primaryOnTrip}>
            {isNew ? 'Register jeepney' : 'Save changes'}
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Shows newly issued sign-in details exactly once. */
export function IssuedCredentialsModal({ issued, onClose }: { issued: { id: string; password: string; isNew: boolean } | null; onClose: () => void }) {
  const toast = useToast();
  return (
    <Modal open={!!issued} onClose={onClose} title={issued?.isNew ? 'Driver account created' : 'Temporary password reset'}>
      {issued && (
        <>
          <p className="mb-3 flex gap-2 text-sm text-ink-2">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> Give these sign-in details to the driver privately. This password is shown only now.
          </p>
          <div className="rounded-xl border border-line bg-slate-50 px-4 py-2">
            <KeyValue label="Sign-in page">/driver/login</KeyValue>
            <KeyValue label="Driver ID">
              <span className="font-mono">{issued.id}</span>
            </KeyValue>
            <KeyValue label="Temporary password">
              <span className="font-mono">{issued.password}</span>
            </KeyValue>
          </div>
          <p className="mt-3 text-xs text-muted">The driver must choose a new password the first time they sign in.</p>
          <FormActions>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(`RideDar driver sign-in (${window.location.origin}/driver/login)\nDriver ID: ${issued.id}\nTemporary password: ${issued.password}`);
                  toast('Sign-in details copied.', 'info');
                } catch {
                  toast('Copy failed. Write the details down instead.', 'error');
                }
              }}
            >
              <Copy className="size-4" aria-hidden /> Copy details
            </Button>
            <Button size="sm" onClick={onClose}>
              Done
            </Button>
          </FormActions>
        </>
      )}
    </Modal>
  );
}

/** Deactivate (with confirmation) or reactivate a driver account. */
export function useDriverStatusToggle() {
  const toast = useToast();
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (id: string, deactivate: boolean) => {
    setBusy(true);
    const res = await api.admin.setDriverStatus(id, deactivate ? 'deactivated' : 'active');
    setBusy(false);
    setConfirm(null);
    toast(res.ok ? `Driver ${id} ${deactivate ? 'deactivated and signed out' : 'reactivated'}.` : res.error, res.ok ? 'success' : 'error');
  };
  const request = (id: string, name: string, currentlyActive: boolean) => (currentlyActive ? setConfirm({ id, name }) : void run(id, false));
  const dialog = (
    <Modal
      open={!!confirm}
      onClose={() => setConfirm(null)}
      title={`Deactivate ${confirm?.id}?`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={() => setConfirm(null)}>
            Keep active
          </Button>
          <Button variant="danger" size="sm" loading={busy} onClick={() => confirm && run(confirm.id, true)}>
            Deactivate account
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-2">{confirm?.name} will be signed out immediately and will not be able to sign in or start trips until the account is reactivated.</p>
    </Modal>
  );
  return { request, dialog };
}

/* ------------------------------------------------------------------ */
/* Jeepneys                                                             */
/* ------------------------------------------------------------------ */

export function AdminJeepneysPage() {
  const db = useDb();
  const now = useNow(30_000);
  const [routeFilter, setRouteFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState<{ v: Vehicle | null } | null>(null);

  const rows = db.vehicles.filter((v) => (!routeFilter || v.routeId === routeFilter) && (!statusFilter || v.status === statusFilter));

  return (
    <AdminSection
      title="Jeepney records"
      description="Select a unit number to open its full record: assigned driver, assignment history and trips."
      actions={
        <Button size="sm" onClick={() => setEditing({ v: null })}>
          <Plus className="size-4" aria-hidden /> Register jeepney
        </Button>
      }
    >
      <Filters>
        <SelectField label="Route" value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)}>
          <option value="">All routes</option>
          {db.routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="maintenance">Maintenance</option>
          <option value="inactive">Inactive</option>
        </SelectField>
      </Filters>
      {rows.length === 0 ? (
        <EmptyState title="No jeepneys match these filters" />
      ) : (
        <TableWrap label="Jeepneys">
          <thead>
            <tr>
              <th>Unit</th>
              <th>Plate</th>
              <th>Cooperative · operator</th>
              <th>Route / service</th>
              <th>Current authorised driver</th>
              <th>Status</th>
              <th>Current trip</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => {
              const r = db.routes.find((x) => x.id === v.routeId);
              const { driver, kind } = currentAuthorizedDriver(db, v.id, now);
              const primary = db.drivers.find((d) => d.vehicleId === v.id);
              const operator = v.operatorId ? db.operators.find((o) => o.id === v.operatorId) : undefined;
              const trip = db.trips.find((t) => t.vehicleId === v.id && isOpenTrip(t));
              return (
                <tr key={v.id}>
                  <td className="whitespace-nowrap">
                    <Link to={`/admin/jeepneys/${encodeURIComponent(v.id)}`} className="font-extrabold text-brand underline-offset-2 hover:underline">
                      {v.id}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{v.plateNumber}</td>
                  <td>
                    {db.cooperatives.find((c) => c.id === v.cooperativeId)?.name}
                    <span className="block text-xs text-muted">
                      Operator:{' '}
                      {operator ? (
                        <Link to={`/admin/operators/${encodeURIComponent(operator.id)}`} className="font-semibold text-ink-2 hover:underline">
                          {operator.fullName}
                        </Link>
                      ) : (
                        'not recorded'
                      )}
                    </span>
                  </td>
                  <td>
                    {r?.name}
                    <span className="block text-xs text-muted">{r?.variants.find((x) => x.id === v.variantId)?.name}</span>
                  </td>
                  <td>
                    {driver ? (
                      <Link to={`/admin/drivers/${encodeURIComponent(driver.id)}`} className="hover:underline">
                        {driver.fullName}
                        <span className="block text-xs whitespace-nowrap text-muted">{driver.id}</span>
                      </Link>
                    ) : (
                      <span className="text-muted">Unassigned</span>
                    )}
                    {kind === 'substitute' && (
                      <span className="mt-1 block text-xs text-muted">
                        <Pill tone="purple" className="!px-2 !py-0.5 !text-[11px]">Substitute</Pill> for {primary?.fullName ?? 'unassigned unit'}
                      </span>
                    )}
                  </td>
                  <td>
                    <Pill tone={v.status === 'active' ? 'green' : v.status === 'maintenance' ? 'orange' : 'gray'}>{v.status}</Pill>
                  </td>
                  <td>{trip ? <Pill tone="blue">{trip.lifecycle === 'available' ? 'Activated' : 'In transit'} · {trip.direction}</Pill> : '—'}</td>
                  <td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="secondary" onClick={() => setEditing({ v })}>
                      Edit
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      {editing && <JeepneyFormModal initial={editing.v} onClose={() => setEditing(null)} />}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */
/* Drivers                                                              */
/* ------------------------------------------------------------------ */

interface DriverForm {
  id: string;
  fullName: string;
  licenseNumber: string;
  licenseExpiry: string;
  contactNumber: string;
  email: string;
  vehicleId: string;
  cooperativeId: string;
  password: string;
}

export function AdminDriversPage() {
  const db = useDb();
  const now = useNow(30_000);
  const toast = useToast();
  const [modal, setModal] = useState<{ form: DriverForm; isNew: boolean } | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [issued, setIssued] = useState<{ id: string; password: string; isNew: boolean } | null>(null);
  const status = useDriverStatusToggle();

  const assignedVehicleIds = new Set(db.drivers.map((d) => d.vehicleId).filter(Boolean));
  const rows = db.drivers.filter((d) => !query || `${d.id} ${d.fullName} ${d.vehicleId}`.toLowerCase().includes(query.toLowerCase()));

  const openNew = () => {
    setError('');
    setModal({ isNew: true, form: { id: '', fullName: '', licenseNumber: '', licenseExpiry: '', contactNumber: '', email: '', vehicleId: '', cooperativeId: db.cooperatives[0].id, password: '' } });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!modal) return;
    const f = modal.form;
    setSaving(true);
    const details = { fullName: f.fullName, licenseNumber: f.licenseNumber, licenseExpiry: f.licenseExpiry, contactNumber: f.contactNumber, email: f.email };
    const res = modal.isNew
      ? await api.admin.createDriver({ id: f.id, ...details, cooperativeId: f.cooperativeId, vehicleId: f.vehicleId || null, temporaryPassword: f.password })
      : await api.admin.updateDriver(f.id, { ...details, vehicleId: f.vehicleId || null, newPassword: f.password || undefined });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    if (modal.isNew || f.password) setIssued({ id: res.value.id, password: f.password, isNew: modal.isNew });
    else toast(`Driver ${res.value.id} updated.`, 'success');
    setModal(null);
  };

  /** Functional update: never applies a keystroke to a stale copy of the form. */
  const set = (k: keyof DriverForm, val: string) => setModal((cur) => (cur ? { ...cur, form: { ...cur.form, [k]: val } } : cur));
  const selectedVehicle = modal?.form.vehicleId ? db.vehicles.find((v) => v.id === modal.form.vehicleId) : undefined;

  return (
    <AdminSection
      title="Driver accounts"
      description="Select a driver’s name to open their complete record. Only the LCC Terminal Administrator creates driver accounts."
      actions={
        <Button size="sm" onClick={openNew}>
          <Plus className="size-4" aria-hidden /> Create driver account
        </Button>
      }
    >
      <div className="mb-4 max-w-sm">
        <Field label="Search" placeholder="Driver ID, name or unit" value={query} onChange={(e) => setQuery(e.target.value)} className="!mb-0" />
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No drivers match your search" />
      ) : (
        <TableWrap label="Drivers">
          <thead>
            <tr>
              <th>Driver ID</th>
              <th>Name</th>
              <th>Cooperative</th>
              <th>Jeepney</th>
              <th>Route</th>
              <th>Duty</th>
              <th>Account</th>
              <th>Created</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const user = db.users.find((u) => u.id === d.userId);
              const active = user?.accountStatus === 'active';
              const pendingPassword = !!user?.mustChangePassword;
              const onTrip = !!driverOpenTrip(db, d.id);
              const vehicle = db.vehicles.find((v) => v.id === d.vehicleId);
              const sub = activeAuthorizationForDriver(db, d.id, now);
              return (
                <tr key={d.id}>
                  <td className="font-extrabold whitespace-nowrap">{d.id}</td>
                  <td>
                    <Link to={`/admin/drivers/${encodeURIComponent(d.id)}`} className="font-semibold text-brand underline-offset-2 hover:underline">
                      {d.fullName}
                    </Link>
                  </td>
                  <td>{db.cooperatives.find((c) => c.id === d.cooperativeId)?.name}</td>
                  <td className="whitespace-nowrap">
                    {vehicle ? (
                      <Link to={`/admin/jeepneys/${encodeURIComponent(vehicle.id)}`} className="font-bold text-brand hover:underline">
                        {vehicle.id}
                        <span className="block text-xs font-normal text-muted">{vehicle.plateNumber}</span>
                      </Link>
                    ) : (
                      '—'
                    )}
                    {sub && (
                      <span className="mt-1 block text-xs">
                        <Pill tone="purple" className="!px-2 !py-0.5 !text-[11px]">Substitute on {sub.vehicleId}</Pill>
                      </span>
                    )}
                  </td>
                  <td>{db.routes.find((r) => r.id === d.routeId)?.name ?? '—'}</td>
                  <td>
                    <Pill tone={onTrip ? 'blue' : d.dutyStatus === 'on_duty' ? 'green' : 'gray'}>{onTrip ? 'On trip' : d.dutyStatus === 'on_duty' ? 'On duty' : 'Off duty'}</Pill>
                  </td>
                  <td>
                    <Pill tone={active ? 'green' : 'red'}>{active ? 'Active' : 'Deactivated'}</Pill>
                    {active && pendingPassword && <span className="mt-1 block text-[11px] font-semibold text-amber-700">Temporary password not yet changed</span>}
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(d.createdAt)}</td>
                  <td className="text-right whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="mr-1.5"
                      onClick={() => {
                        setError('');
                        setModal({
                          isNew: false,
                          form: {
                            id: d.id,
                            fullName: d.fullName,
                            licenseNumber: d.licenseNumber === '—' ? '' : d.licenseNumber,
                            licenseExpiry: d.licenseExpiry ?? '',
                            contactNumber: d.contactNumber === '—' ? '' : d.contactNumber,
                            email: d.email ?? '',
                            vehicleId: d.vehicleId ?? '',
                            cooperativeId: d.cooperativeId,
                            password: '',
                          },
                        });
                      }}
                    >
                      Edit
                    </Button>
                    <Button size="sm" variant={active ? 'outline' : 'primary'} onClick={() => status.request(d.id, d.fullName, active)}>
                      {active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      )}

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        size="lg"
        title={modal?.isNew ? 'Create driver account' : `Edit driver ${modal?.form.id}`}
        description={modal?.isNew ? 'Drivers sign in at /driver/login with these details.' : 'Changes apply immediately.'}
      >
        {modal && (
          <form onSubmit={save} noValidate>
            {error && (
              <Notice tone="error" className="mb-4">
                {error}
              </Notice>
            )}
            <FormSection title="Driver details">
              <FormGrid>
                <Field
                  label="Driver ID"
                  placeholder="DRV-025"
                  autoCapitalize="characters"
                  value={modal.form.id}
                  disabled={!modal.isNew}
                  hint={modal.isNew ? 'Format: DRV- followed by digits.' : 'Driver IDs cannot be changed.'}
                  onChange={(e) => set('id', e.target.value)}
                />
                <Field label="Full name" autoComplete="off" value={modal.form.fullName} onChange={(e) => set('fullName', e.target.value)} />
                <Field label="Contact no." optional type="tel" inputMode="tel" placeholder="09171234567" value={modal.form.contactNumber} onChange={(e) => set('contactNumber', e.target.value)} />
                <Field label="E-mail" optional type="email" autoComplete="off" value={modal.form.email} onChange={(e) => set('email', e.target.value)} />
                <Field label="License no." optional value={modal.form.licenseNumber} onChange={(e) => set('licenseNumber', e.target.value)} />
                <Field label="License expiration" optional type="date" value={modal.form.licenseExpiry} onChange={(e) => set('licenseExpiry', e.target.value)} />
              </FormGrid>
            </FormSection>
            <FormSection title="Assignment">
              <FormGrid>
                <SelectField label="Assigned jeepney" value={modal.form.vehicleId} onChange={(e) => set('vehicleId', e.target.value)} hint="Only unassigned jeepneys are listed.">
                  <option value="">— Not assigned —</option>
                  {db.vehicles
                    .filter((v) => v.id === modal.form.vehicleId || !assignedVehicleIds.has(v.id))
                    .map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id} · {v.plateNumber} · {db.routes.find((r) => r.id === v.routeId)?.name}
                      </option>
                    ))}
                </SelectField>
                <SelectField
                  label="Cooperative"
                  value={selectedVehicle?.cooperativeId ?? modal.form.cooperativeId}
                  disabled={!!selectedVehicle || !modal.isNew}
                  hint={selectedVehicle ? 'Set by the assigned jeepney.' : !modal.isNew ? 'Follows the assigned jeepney.' : undefined}
                  onChange={(e) => set('cooperativeId', e.target.value)}
                >
                  {db.cooperatives.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
              </FormGrid>
            </FormSection>
            <FormSection title={modal.isNew ? 'Sign-in' : 'Password'}>
              <Field
                label={modal.isNew ? 'Temporary password' : 'Reset password'}
                optional={!modal.isNew}
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={modal.form.password}
                onChange={(e) => set('password', e.target.value)}
                hint={modal.isNew ? 'At least 8 characters with a letter and a number. The driver must change it at first sign-in.' : 'Leave blank to keep the current password. A reset signs the driver out and requires a new password at next sign-in.'}
              />
            </FormSection>
            <FormActions>
              <Button variant="outline" size="sm" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={saving}>
                {modal.isNew ? 'Create account' : 'Save changes'}
              </Button>
            </FormActions>
          </form>
        )}
      </Modal>

      <IssuedCredentialsModal issued={issued} onClose={() => setIssued(null)} />
      {status.dialog}
    </AdminSection>
  );
}
