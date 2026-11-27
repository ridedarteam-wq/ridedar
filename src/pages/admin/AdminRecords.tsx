import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCheck, FlaskConical, Plus, RefreshCw } from 'lucide-react';
import type { AdminNotificationType, AuditEntry, Cooperative, DocumentType, SystemSettings, Violation } from '../../types';
import { Button, Card, CheckboxField, EmptyState, Field, FormActions, FormGrid, FormSection, Modal, Notice, Pill, SelectField, Spinner, TextAreaField, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { hasMapboxToken } from '../../components/map/MapView';
import { useConfig, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { api } from '../../services/api';
import { dayKey, formatDateTime, timeAgo } from '../../lib/time';
import { AdminSection, Filters, TableWrap } from './AdminLayout';

/* ------------------------------------------------------------------ */
/* Violations                                                           */
/* ------------------------------------------------------------------ */

const STATUS_TONE = { open: 'red', under_review: 'orange', resolved: 'green' } as const;
const STATUS_LABEL = { open: 'Open', under_review: 'Under review', resolved: 'Resolved' } as const;

export const emptyViolation = (p: Partial<Violation> = {}): Violation => ({ id: '', date: dayKey(Date.now()), driverId: null, vehicleId: null, type: '', description: '', status: 'open', recordedAt: 0, ...p });

/** Record or edit a violation (used by Violations, Driver Profile and Jeepney Record pages). */
export function ViolationFormModal({ initial, onClose }: { initial: Violation; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [edit, setEdit] = useState<Violation>(() => ({ ...initial }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  /** Functional update: never applies a keystroke to a stale copy of the form. */
  const patch = (p: Partial<Violation> | ((cur: Violation) => Partial<Violation>)) => setEdit((cur) => ({ ...cur, ...(typeof p === 'function' ? p(cur) : p) }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.saveViolation(edit);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Violation record saved.', 'success');
    onClose();
  };

  return (
    <Modal
        open
        onClose={onClose}
        size="lg"
        title={edit?.id ? `Edit ${edit.id}` : 'Record violation'}
        description="Link the record to a driver, a jeepney, or both."
      >
        {(
          <form onSubmit={save} noValidate>
            {error && (
              <Notice tone="error" className="mb-4">
                {error}
              </Notice>
            )}
            <FormSection title="Who and when">
              <FormGrid>
                <SelectField
                  label="Driver"
                  value={edit.driverId ?? ''}
                  hint="Selecting a driver fills in their jeepney."
                  onChange={(e) => {
                    const id = e.target.value;
                    const d = db.drivers.find((x) => x.id === id);
                    patch((cur) => ({ driverId: id || null, vehicleId: cur.vehicleId ?? d?.vehicleId ?? null }));
                  }}
                >
                  <option value="">— None —</option>
                  {db.drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} · {d.fullName}
                    </option>
                  ))}
                </SelectField>
                <SelectField label="Jeepney" value={edit.vehicleId ?? ''} onChange={(e) => patch({ vehicleId: e.target.value || null })}>
                  <option value="">— None —</option>
                  {db.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.id}
                    </option>
                  ))}
                </SelectField>
                <Field label="Date" type="date" value={edit.date} max={dayKey(Date.now())} onChange={(e) => patch({ date: e.target.value })} />
                <SelectField label="Status" value={edit.status} onChange={(e) => patch({ status: e.target.value as Violation['status'] })}>
                  <option value="open">Open</option>
                  <option value="under_review">Under review</option>
                  <option value="resolved">Resolved</option>
                </SelectField>
              </FormGrid>
            </FormSection>
            <FormSection title="Details">
              <Field label="Violation type" value={edit.type} onChange={(e) => patch({ type: e.target.value })} placeholder="e.g. Route deviation" />
              <TextAreaField label="Supporting information" optional value={edit.description} onChange={(v) => patch({ description: v })} placeholder="What happened, where, and who reported it." />
            </FormSection>
            <FormActions>
              <Button variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={saving}>
                Save
              </Button>
            </FormActions>
          </form>
        )}
      </Modal>
  );
}

export function AdminViolationsPage() {
  const db = useDb();
  const [edit, setEdit] = useState<Violation | null>(null);
  const [status, setStatus] = useState('');
  const rows = db.violations.filter((v) => !status || v.status === status).sort((a, b) => b.date.localeCompare(a.date));

  return (
    <AdminSection
      title="Violation records"
      description="Dated records linked to a driver and/or jeepney."
      actions={
        <Button size="sm" onClick={() => setEdit(emptyViolation())}>
          <Plus className="size-4" aria-hidden /> Record violation
        </Button>
      }
    >
      <Filters>
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>
          <option value="open">Open</option>
          <option value="under_review">Under review</option>
          <option value="resolved">Resolved</option>
        </SelectField>
      </Filters>
      {rows.length === 0 ? (
        <EmptyState title={status ? 'No violation records with this status' : 'No violation records yet'}>Use “Record violation” to add a dated record linked to a driver or jeepney.</EmptyState>
      ) : (
        <TableWrap label="Violations">
          <thead>
            <tr>
              <th>Date</th>
              <th>Driver</th>
              <th>Jeepney</th>
              <th>Type</th>
              <th>Details</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((v) => (
              <tr key={v.id}>
                <td className="whitespace-nowrap">{v.date}</td>
                <td>{v.driverId ? `${db.drivers.find((d) => d.id === v.driverId)?.fullName ?? ''} (${v.driverId})` : '—'}</td>
                <td className="font-bold text-brand">{v.vehicleId ?? '—'}</td>
                <td className="font-semibold">{v.type}</td>
                <td className="max-w-xs text-ink-2">{v.description}</td>
                <td>
                  <Pill tone={STATUS_TONE[v.status]}>{STATUS_LABEL[v.status]}</Pill>
                </td>
                <td className="text-right">
                  <Button size="sm" variant="secondary" onClick={() => setEdit({ ...v })}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      {edit && <ViolationFormModal initial={edit} onClose={() => setEdit(null)} />}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */
/* Notifications                                                        */
/* ------------------------------------------------------------------ */

const TYPE_LABEL: Record<AdminNotificationType, string> = {
  departure: 'Departures',
  arrival: 'LCC arrivals',
  status_change: 'Trip status',
  gps_warning: 'GPS warnings',
  account: 'Accounts',
};
const TYPE_TONE = { departure: 'blue', arrival: 'green', status_change: 'purple', gps_warning: 'red', account: 'gray' } as const;

export function AdminNotificationsPage() {
  const db = useDb();
  const now = useNow(15000);
  const [type, setType] = useState<AdminNotificationType | ''>('');
  const rows = db.adminNotifications.filter((n) => !type || n.type === type).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <AdminSection
      title="System notifications"
      description="Departure events, LCC arrivals, unusual trip status changes and GPS connectivity warnings."
      actions={
        <Button size="sm" variant="secondary" disabled={!rows.some((r) => !r.read)} onClick={() => void api.admin.markRead(rows.filter((r) => !r.read).map((r) => r.id))}>
          <CheckCheck className="size-4" aria-hidden /> Mark shown as read
        </Button>
      }
    >
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by type">
        {(['', 'departure', 'arrival', 'status_change', 'gps_warning', 'account'] as const).map((t) => (
          <button key={t || 'all'} type="button" onClick={() => setType(t)} aria-pressed={type === t} className={cx('rounded-full border px-3 py-1.5 text-xs font-bold', type === t ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink-2 hover:border-brand/40')}>
            {t ? TYPE_LABEL[t] : 'All'}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No notifications in this category">Trip departures, LCC arrivals and GPS warnings appear here as they happen.</EmptyState>
      ) : (
        <Card className="!p-0">
          <ul className="divide-y divide-slate-100">
            {rows.map((n) => (
              <li key={n.id} className={cx('flex flex-wrap items-start justify-between gap-3 px-4 py-3', !n.read && 'bg-brand-subtle')}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={TYPE_TONE[n.type]} className="!text-[10px]">
                      {TYPE_LABEL[n.type]}
                    </Pill>
                    <strong className="text-sm">{n.title}</strong>
                  </div>
                  <p className="mt-1 text-[13px] text-ink-2">{n.message}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateTime(n.createdAt)} · {timeAgo(n.createdAt, now)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {n.tripId && (n.type === 'arrival' ? (
                    <Link className="text-xs font-bold text-brand hover:underline" to="/admin/dashboard">View arrivals</Link>
                  ) : (
                    <Link className="text-xs font-bold text-brand hover:underline" to="/admin/active-trips">Active trips</Link>
                  ))}
                  {!n.read && (
                    <button type="button" className="text-xs font-bold text-muted hover:text-ink" onClick={() => void api.admin.markRead([n.id])}>
                      Mark read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */
/* Settings                                                             */
/* ------------------------------------------------------------------ */

const SETTING_FIELDS: { key: keyof SystemSettings; label: string; unit: string }[] = [
  { key: 'waitingSignalTtlMin', label: 'Waiting signal expires after', unit: 'minutes' },
  { key: 'waitingRateLimitSec', label: 'Minimum time between waiting signals (per commuter)', unit: 'seconds' },
  { key: 'maxLocationAccuracyM', label: 'Required commuter location accuracy', unit: 'metres' },
  { key: 'maxDistanceFromRouteKm', label: 'Max distance from route for waiting signals', unit: 'km' },
  { key: 'staleGpsAfterSec', label: 'Mark vehicle location stale after', unit: 'seconds' },
  { key: 'gpsUnavailableAfterSec', label: 'Mark GPS unavailable after', unit: 'seconds' },
  { key: 'shareLinkTtlMin', label: 'Maximum Trip Companion link lifetime', unit: 'minutes' },
  { key: 'approachingWithinKm', label: '“Approaching” when within', unit: 'km of destination' },
];

export function AdminSettingsPage() {
  const db = useDb();
  const config = useConfig();
  const toast = useToast();
  const [coop, setCoop] = useState<Cooperative | null>(null);
  const [coopError, setCoopError] = useState('');
  const [settings, setSettings] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(db.settings).map(([k, v]) => [k, String(v)])));
  const [settingsError, setSettingsError] = useState('');
  const [busy, setBusy] = useState<'' | 'coop' | 'settings' | 'refresh'>('');
  const [confirmRefresh, setConfirmRefresh] = useState(false);

  const saveCoop = async (e: FormEvent) => {
    e.preventDefault();
    if (!coop) return;
    setBusy('coop');
    const res = await api.admin.saveCooperative(coop.id, { name: coop.name, chairmanName: coop.chairmanName ?? '', contactNumber: coop.contactNumber ?? '' });
    setBusy('');
    if (!res.ok) return setCoopError(res.error);
    toast('Cooperative record saved.', 'success');
    setCoop(null);
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    const patch = Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, Number(v)])) as unknown as SystemSettings;
    setBusy('settings');
    const res = await api.admin.saveSettings(patch);
    setBusy('');
    if (!res.ok) return setSettingsError(res.error);
    setSettingsError('');
    toast('System preferences saved.', 'success');
  };

  const refreshSamples = async () => {
    setBusy('refresh');
    const res = await api.admin.refreshSampleTrips();
    setBusy('');
    setConfirmRefresh(false);
    toast(res.ok ? `${res.value.created} sample trips restarted with simulated GPS.` : res.error, res.ok ? 'success' : 'error');
  };

  return (
    <>
      <AdminSection title="Cooperatives" description="The four cooperatives operating at LCC Transport Terminal. Chairman details stay blank until officially provided.">
        <TableWrap label="Cooperatives">
          <thead>
            <tr>
              <th>Cooperative</th>
              <th>Route</th>
              <th>Chairman</th>
              <th>Contact</th>
              <th>Jeepneys</th>
              <th>Drivers</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {db.cooperatives.map((c) => (
              <tr key={c.id}>
                <td className="font-semibold">{c.name}</td>
                <td>{db.routes.find((r) => r.id === c.routeId)?.name}</td>
                <td>{c.chairmanName ?? <span className="text-muted italic">Not yet recorded</span>}</td>
                <td>{c.contactNumber ?? <span className="text-muted italic">Not yet recorded</span>}</td>
                <td>{db.vehicles.filter((v) => v.cooperativeId === c.id).length}</td>
                <td>{db.drivers.filter((d) => d.cooperativeId === c.id).length}</td>
                <td className="text-right">
                  <Button size="sm" variant="secondary" onClick={() => { setCoopError(''); setCoop({ ...c }); }}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </AdminSection>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <AdminSection title="System preferences" description="Limits applied by the server to every waiting signal, GPS status and sharing link.">
          <Card>
            <form onSubmit={saveSettings} noValidate>
              <FormGrid className="items-end">
                {SETTING_FIELDS.map((f) => (
                  <Field key={f.key} label={`${f.label} (${f.unit})`} type="number" min={0} step="any" value={settings[f.key]} onChange={(e) => { const v = e.target.value; setSettings((s) => ({ ...s, [f.key]: v })); }} />
                ))}
              </FormGrid>
              {settingsError && (
                <Notice tone="error" className="mb-3">
                  {settingsError}
                </Notice>
              )}
              <Button type="submit" size="sm" loading={busy === 'settings'}>
                Save preferences
              </Button>
            </form>
          </Card>
        </AdminSection>
        <AdminSection title="Configuration status">
          <Card className="space-y-3 text-[13px]">
            <div className="flex items-center justify-between gap-2">
              <span>Data storage</span>
              <Pill tone="green">Server database (SQLite)</Pill>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Mapbox access token</span>
              <Pill tone={hasMapboxToken() ? 'green' : 'orange'}>{hasMapboxToken() ? 'Configured' : 'Missing'}</Pill>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Route geometry</span>
              <Pill tone="orange">{db.routes.filter((r) => r.geometry.verified).length}/4 verified</Pill>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>Evaluation mode</span>
              <Pill tone={config.evaluationMode ? 'orange' : 'gray'}>{config.evaluationMode ? 'On' : 'Off'}</Pill>
            </div>
          </Card>
          {config.evaluationMode && (
            <Card className="mt-3 border-dashed border-amber-300 bg-amber-50/60">
              <p className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
                <FlaskConical className="size-4" aria-hidden /> Evaluation tools
              </p>
              <p className="mt-1 text-xs text-amber-900">
                Visible only while the server runs with RIDEDAR_EVALUATION_MODE on. Sample jeepneys use clearly labelled simulated GPS. Turn it off for real operation.
              </p>
              <Button size="sm" variant="outline" className="mt-3" onClick={() => setConfirmRefresh(true)}>
                <RefreshCw className="size-4" aria-hidden /> Restart sample trips
              </Button>
            </Card>
          )}
        </AdminSection>
      </div>

      <DocumentTypesSection />

      <AuditLog />

      <Modal open={!!coop} onClose={() => setCoop(null)} title="Edit cooperative" description="Leave the chairman blank until the cooperative officially provides it.">
        {coop && (
          <form onSubmit={saveCoop} noValidate>
            {coopError && (
              <Notice tone="error" className="mb-4">
                {coopError}
              </Notice>
            )}
            <Field label="Official name" value={coop.name} onChange={(e) => { const v = e.target.value; setCoop((c) => c && { ...c, name: v }); }} />
            <Field label="Chairman" optional value={coop.chairmanName ?? ''} onChange={(e) => { const v = e.target.value; setCoop((c) => c && { ...c, chairmanName: v }); }} />
            <Field label="Contact number" optional type="tel" inputMode="tel" value={coop.contactNumber ?? ''} onChange={(e) => { const v = e.target.value; setCoop((c) => c && { ...c, contactNumber: v }); }} />
            <FormActions>
              <Button variant="outline" size="sm" onClick={() => setCoop(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={busy === 'coop'}>
                Save
              </Button>
            </FormActions>
          </form>
        )}
      </Modal>
      <Modal
        open={confirmRefresh}
        onClose={() => setConfirmRefresh(false)}
        title="Restart sample trips?"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmRefresh(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={refreshSamples} loading={busy === 'refresh'}>
              Restart sample trips
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Open trips of the sample jeepneys (J-014, J-016, J-021, J-023, J-017) are closed as cancelled and restarted from now. Accounts and completed trip history are not changed.</p>
      </Modal>
    </>
  );
}

/** Which driver documents the terminal keeps, and which are required (set by verified policy). */
function DocumentTypesSection() {
  const db = useDb();
  const [edit, setEdit] = useState<DocumentType | null>(null);
  return (
    <AdminSection
      title="Driver document types"
      description="Mark a document as required only when the terminal’s or cooperatives’ verified policy requires it. Driver profiles show a checklist from this list."
      actions={
        <Button size="sm" variant="secondary" onClick={() => setEdit({ id: '', name: '', required: false, hasExpiry: false, active: true })}>
          <Plus className="size-4" aria-hidden /> Add document type
        </Button>
      }
    >
      <TableWrap label="Driver document types">
        <thead>
          <tr>
            <th>Document</th>
            <th>Requirement</th>
            <th>Expiration date</th>
            <th>Status</th>
            <th>On file</th>
            <th className="text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {db.documentTypes.map((t) => (
            <tr key={t.id}>
              <td className="font-semibold">{t.name}</td>
              <td>{t.required ? <Pill tone="red">Required</Pill> : <Pill tone="gray">Optional</Pill>}</td>
              <td>{t.hasExpiry ? 'Recorded' : 'Not needed'}</td>
              <td>{t.active ? <Pill tone="green">In use</Pill> : <Pill tone="gray">Inactive</Pill>}</td>
              <td>{db.driverDocuments.filter((d) => d.typeId === t.id).length}</td>
              <td className="text-right">
                <Button size="sm" variant="secondary" onClick={() => setEdit({ ...t })}>
                  Edit
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </TableWrap>
      {edit && <DocumentTypeModal initial={edit} onClose={() => setEdit(null)} />}
    </AdminSection>
  );
}

function DocumentTypeModal({ initial, onClose }: { initial: DocumentType; onClose: () => void }) {
  const toast = useToast();
  const [t, setT] = useState<DocumentType>(() => ({ ...initial }));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.admin.saveDocumentType(t);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Document type saved.', 'success');
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={initial.id ? 'Edit document type' : 'Add document type'}>
      <form onSubmit={save} noValidate>
        {error && (
          <Notice tone="error" className="mb-4">
            {error}
          </Notice>
        )}
        <Field label="Document name" value={t.name} onChange={(e) => { const v = e.target.value; setT((c) => ({ ...c, name: v })); }} placeholder="e.g. Driver’s license" />
        <CheckboxField label="Required by verified policy" description="Profiles flag drivers who do not have this document on file." checked={t.required} onChange={(v) => setT((c) => ({ ...c, required: v }))} />
        <CheckboxField label="Has an expiration date" description="An expiration date must be entered when uploading." checked={t.hasExpiry} onChange={(v) => setT((c) => ({ ...c, hasExpiry: v }))} />
        <CheckboxField label="In use" description="Inactive types are kept for existing files but cannot be chosen for new uploads." checked={t.active} onChange={(v) => setT((c) => ({ ...c, active: v }))} />
        <FormActions>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving}>
            Save
          </Button>
        </FormActions>
      </form>
    </Modal>
  );
}

/** Administrator accountability: who did what, and when. */
function AuditLog() {
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const res = await api.admin.audit(100);
    if (res.ok) {
      setRows(res.value);
      setError('');
    } else setError(res.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminSection
      title="Audit log"
      description="Sign-ins, failed staff sign-ins, account changes and other administrator actions (most recent 100)."
      actions={
        <Button size="sm" variant="secondary" onClick={load}>
          <RefreshCw className="size-4" aria-hidden /> Refresh
        </Button>
      }
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState title="No recorded actions yet" />
      ) : (
        <TableWrap label="Audit log">
          <thead>
            <tr>
              <th>When</th>
              <th>Account</th>
              <th>Action</th>
              <th>Target</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody data-testid="audit-log">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{formatDateTime(r.at)}</td>
                <td className="font-semibold">{r.actorLogin}</td>
                <td>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{r.action}</code>
                </td>
                <td>{r.target ?? '—'}</td>
                <td className="max-w-sm text-ink-2">{r.details || '—'}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </AdminSection>
  );
}
