import { useMemo, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { RouteVariant } from '../../types';
import { Button, Card, CheckboxField, Field, FormActions, FormGrid, FormSection, Modal, Notice, Pill } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { MapView } from '../../components/map/MapView';
import { routeLine, stopMarkers } from '../../components/map/builders';
import { useDb } from '../../store/useStore';
import { parseDepartureList } from '../../services/rules';
import { api } from '../../services/api';
import { lineLengthKm } from '../../lib/geo';
import { directionShortLabel, openTripsFor } from '../../lib/trips';
import { AdminSection } from './AdminLayout';

interface VariantForm {
  routeId: string;
  id: string;
  name: string;
  isRural: boolean;
  note: string;
  operatingDays: string;
  outbound: string;
  inbound: string;
}

export function AdminRoutesPage() {
  const db = useDb();
  const toast = useToast();
  const [form, setForm] = useState<VariantForm | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  /** Functional update: never applies a keystroke to a stale copy of the form. */
  const patch = (p: Partial<VariantForm>) => setForm((cur) => (cur ? { ...cur, ...p } : cur));
  const markers = useMemo(() => db.routes.flatMap(stopMarkers).filter((m, i, arr) => arr.findIndex((x) => x.id === m.id) === i), [db.routes]);
  const lines = useMemo(() => db.routes.map(routeLine), [db.routes]);

  const openEdit = (routeId: string, v?: RouteVariant) => {
    setError('');
    setForm(
      v
        ? { routeId, id: v.id, name: v.name, isRural: v.isRural, note: v.note, operatingDays: v.operatingDays, outbound: v.departures.outbound.join(', '), inbound: v.departures.inbound.join(', ') }
        : { routeId, id: '', name: '', isRural: true, note: '', operatingDays: '', outbound: '', inbound: '' },
    );
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const out = parseDepartureList(form.outbound);
    const inb = parseDepartureList(form.inbound);
    if (!out.ok) return setError(`Outbound: ${out.error}`);
    if (!inb.ok) return setError(`Inbound: ${inb.error}`);
    if (!form.name.trim()) return setError('Enter a service name.');
    setSaving(true);
    const res = await api.admin.saveVariant(form.routeId, { id: form.id, name: form.name, isRural: form.isRural, note: form.note, operatingDays: form.operatingDays, outbound: form.outbound, inbound: form.inbound });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast('Route service saved.', 'success');
    setForm(null);
  };

  return (
    <>
      <MapView className="mb-5 h-80" markers={markers} lines={lines} fitKey="all-routes" ariaLabel="All four RideDar corridors" />
      <Notice className="mb-5">The four corridors are separate routes that each connect one municipality with LCC Transport Terminal. Route lines are schematic demonstration geometry until verified GeoJSON is supplied.</Notice>
      <div className="grid gap-5 xl:grid-cols-2">
        {db.routes.map((r) => {
          const coop = db.cooperatives.find((c) => c.id === r.cooperativeId);
          return (
            <Card key={r.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 text-base font-extrabold">
                    <span className="size-3 rounded-full" style={{ background: r.color }} aria-hidden /> {r.name}
                  </p>
                  <p className="text-xs text-muted">{coop?.name}</p>
                </div>
                <Pill tone={r.geometry.verified ? 'green' : 'orange'}>{r.geometry.verified ? 'Verified alignment' : 'Schematic line'}</Pill>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-[13px]">
                {(['outbound', 'inbound'] as const).map((d) => (
                  <div key={d} className="rounded-lg bg-slate-50 px-3 py-2">
                    <p className="text-[11px] font-extrabold text-muted uppercase">{d}</p>
                    <p className="font-semibold">{directionShortLabel(r, d)}</p>
                    <p className="text-xs text-muted">{openTripsFor(db, r.id, d).length} active now</p>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">
                Stops (approx.): {r.stops.map((s) => s.name).join(' → ')} · schematic length {lineLengthKm(r.geometry.coordinates).toFixed(1)} km · typical {r.typicalDurationMin} min (estimate)
              </p>
              <AdminSection
                title="Services & departure schedules"
                actions={
                  <Button size="sm" variant="secondary" onClick={() => openEdit(r.id)}>
                    <Plus className="size-4" aria-hidden /> Add variant
                  </Button>
                }
              >
                <ul className="divide-y divide-slate-100 rounded-xl border border-line">
                  {r.variants.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <p className="font-bold">
                          {v.name} {v.isRural && <Pill tone="orange" className="ml-1 !text-[10px]">Rural</Pill>}
                        </p>
                        <p className="text-xs text-muted">Days: {v.operatingDays || 'Not recorded'}</p>
                        <p className="text-xs text-muted">Outbound: {v.departures.outbound.join(', ') || 'To be confirmed'} · Inbound: {v.departures.inbound.join(', ') || 'To be confirmed'}</p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => openEdit(r.id, v)}>
                        Edit
                      </Button>
                    </li>
                  ))}
                </ul>
              </AdminSection>
            </Card>
          );
        })}
      </div>

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        size="lg"
        title={form?.id ? 'Edit route service' : 'Add route variant'}
        description={form ? db.routes.find((r) => r.id === form.routeId)?.name : undefined}
      >
        {form && (
          <form onSubmit={save} noValidate>
            {error && (
              <Notice tone="error" className="mb-4">
                {error}
              </Notice>
            )}
            <FormSection title="Service">
              <Field label="Service name" value={form.name} onChange={(e) => patch({ name: e.target.value })} placeholder="e.g. Tukad (Rural Service)" />
              <CheckboxField label="Rural / limited service" description="Shown to commuters as a rural service with limited trips." checked={form.isRural} onChange={(v) => patch({ isRural: v })} />
              <FormGrid>
                <Field label="Operating days" optional value={form.operatingDays} onChange={(e) => patch({ operatingDays: e.target.value })} placeholder="e.g. Daily or Mon, Wed, Fri" />
                <Field label="Note" optional value={form.note} onChange={(e) => patch({ note: e.target.value })} placeholder="e.g. Depends on road conditions" />
              </FormGrid>
            </FormSection>
            <FormSection title="Confirmed departures" description="Only enter times confirmed by the cooperative. Leave blank to show “Schedule to be confirmed”.">
              <FormGrid>
                <Field label="Outbound (from LCC)" optional value={form.outbound} onChange={(e) => patch({ outbound: e.target.value })} placeholder="e.g. 6:30 AM, 1:00 PM" hint="Separate times with commas." />
                <Field label="Inbound (to LCC)" optional value={form.inbound} onChange={(e) => patch({ inbound: e.target.value })} placeholder="e.g. 5:00 AM" hint="Separate times with commas." />
              </FormGrid>
            </FormSection>
            <FormActions>
              <Button variant="outline" size="sm" onClick={() => setForm(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={saving}>
                Save
              </Button>
            </FormActions>
          </form>
        )}
      </Modal>
    </>
  );
}
