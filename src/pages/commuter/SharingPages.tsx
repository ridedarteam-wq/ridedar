import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, ExternalLink, Link2, LocateFixed, Share2, StopCircle } from 'lucide-react';
import type { DbView, GPSLocation, ShareFields, TripShare } from '../../types';
import { BlueHeader, PageBody } from '../../components/layout/MobileShell';
import { Button, Card, EmptyState, Field, LinkButton, Notice, Pill, SectionCaption, SelectField, Toggle } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { DirectionStrip } from '../../components/commuter/parts';
import { useConfig, useCurrentUser, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { tripView } from '../../hooks/useTripView';
import { GEO_MESSAGES, useCurrentPosition } from '../../hooks/useGeolocation';
import { api } from '../../services/api';
import { demoCommuterLocation } from '../../data/demoLocation';
import { serverNow } from '../../lib/clock';
import { formatTime, timeAgo, timeUntil } from '../../lib/time';
import { directionShortLabel, isOpenTrip } from '../../lib/trips';

export const shareUrl = (token: string) => `${window.location.origin}/share/${token}`;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function ShareActions({ share, db }: { share: TripShare; db: DbView }) {
  const toast = useToast();
  const config = useConfig();
  const geo = useCurrentPosition();
  const [stopping, setStopping] = useState(false);
  const url = shareUrl(share.token);
  const trip = db.trips.find((t) => t.id === share.tripId);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const opened = db.shareAccessLog.filter((a) => a.shareId === share.id).length;

  const refreshLocation = async (demo: boolean) => {
    const loc: GPSLocation | null = demo ? demoCommuterLocation(db, share.tripId, serverNow()) : await geo.request();
    if (!loc) {
      if (!demo && geo.status !== 'granted') toast('Location not available. Check permission settings.', 'error');
      return;
    }
    const res = await api.commuter.updateShareLocation(share.id, loc);
    toast(res.ok ? 'Shared location updated.' : res.error, res.ok ? 'success' : 'error');
  };

  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center gap-2 rounded-[10px] border border-line bg-slate-50 px-3 py-2">
        <Link2 className="size-4 shrink-0 text-muted" aria-hidden />
        <input readOnly value={url} className="min-w-0 flex-1 bg-transparent text-xs text-ink-2 outline-none" aria-label="Private sharing link" onFocus={(e) => e.target.select()} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" variant="secondary" onClick={async () => toast((await copyText(url)) ? 'Link copied.' : 'Copy failed — select the link and copy it manually.', 'info')}>
          <Copy className="size-4" aria-hidden /> Copy link
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!canNativeShare}
          title={canNativeShare ? undefined : 'Device sharing is not supported in this browser'}
          onClick={() => navigator.share({ title: 'RideDar trip', text: `Follow my jeepney trip ${trip?.vehicleId ?? ''} on RideDar`, url }).catch(() => {})}
        >
          <Share2 className="size-4" aria-hidden /> Share…
        </Button>
        <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center justify-center gap-2 rounded-[9px] border border-line bg-white px-3 text-[13px] font-bold text-ink hover:border-gray-400">
          <ExternalLink className="size-4" aria-hidden /> Preview
        </a>
        <Button
          size="sm"
          variant="danger"
          loading={stopping}
          onClick={async () => {
            setStopping(true);
            const res = await api.commuter.stopShare(share.id);
            setStopping(false);
            toast(res.ok ? 'Sharing stopped. The link no longer works.' : res.error, res.ok ? 'success' : 'error');
          }}
        >
          <StopCircle className="size-4" aria-hidden /> Stop sharing
        </Button>
      </div>
      {share.fields.myLocation && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>My location: {share.commuterLocation ? `updated ${timeAgo(share.commuterLocation.timestamp, Date.now())}` : 'not set'}</span>
          <button type="button" className="font-bold text-brand hover:underline" onClick={() => refreshLocation(false)}>
            Update
          </button>
          {config.evaluationMode && (
            <button type="button" className="font-bold text-brand hover:underline" onClick={() => refreshLocation(true)}>
              Use simulated location
            </button>
          )}
        </div>
      )}
      <p className="text-[11px] text-muted">
        Opened {opened} time{opened === 1 ? '' : 's'}
        {canNativeShare ? '' : ' · Device sharing is not available in this browser'} · Works on any phone or computer with the link.
      </p>
    </div>
  );
}

/** Trip Companion (Figma 1:48) */
export function TripCompanionPage() {
  const { tripId } = useParams();
  const db = useDb();
  const config = useConfig();
  const user = useCurrentUser()!;
  const toast = useToast();
  const now = useNow(5000);
  const geo = useCurrentPosition();
  const [creating, setCreating] = useState(false);
  const [fields, setFields] = useState<ShareFields>({ tripDetails: true, vehicleLocation: true, myLocation: false, eta: true });
  const [contact, setContact] = useState('');
  const [duration, setDuration] = useState(60);
  const [myLoc, setMyLoc] = useState<GPSLocation | null>(null);
  const [error, setError] = useState('');
  const v = tripView(db, tripId, now);
  if (!v) {
    return (
      <>
        <BlueHeader title="Trip Companion" back="/app/home" />
        <PageBody>
          <EmptyState title="Trip not found" />
        </PageBody>
      </>
    );
  }
  const shares = db.shares.filter((s) => s.commuterId === user.id && s.tripId === v.trip.id && s.status === 'active' && s.expiresAt > now);
  const durations = [15, 30, 60, 120].filter((d) => d <= db.settings.shareLinkTtlMin);

  const toggleMyLoc = async (on: boolean) => {
    setFields((f) => ({ ...f, myLocation: on }));
    if (on && !myLoc) {
      const l = await geo.request();
      if (l) setMyLoc(l);
    }
  };

  const generate = async () => {
    setError('');
    setCreating(true);
    const res = await api.commuter.createShare({ tripId: v.trip.id, contactLabel: contact, fields, commuterLocation: fields.myLocation ? myLoc : null, durationMin: duration });
    setCreating(false);
    if (!res.ok) setError(res.error);
    else toast('Private sharing link created.', 'success');
  };

  const geoError = geo.status !== 'idle' && geo.status !== 'requesting' && geo.status !== 'granted' ? GEO_MESSAGES[geo.status] : '';

  return (
    <>
      <BlueHeader eyebrow={`Trip ${v.trip.vehicleId}`} title="Trip Companion" back={`/app/track/${v.trip.id}`}>
        <DirectionStrip route={v.route} direction={v.trip.direction} />
      </BlueHeader>
      <PageBody>
        <p className="mb-3 text-[13px] text-ink-2">Let a trusted contact follow this trip through a private, read-only link. They don’t need a RideDar account.</p>

        {shares.map((s) => (
          <Card key={s.id} className="mb-3 border-brand/30">
            <div className="flex items-center justify-between gap-2">
              <p className="font-extrabold">Sharing with {s.contactLabel}</p>
              <Pill tone="green" pulse>
                Active
              </Pill>
            </div>
            <p className="text-xs text-muted">Expires {timeUntil(s.expiresAt, now)} ({formatTime(s.expiresAt)})</p>
            <ShareActions share={s} db={db} />
          </Card>
        ))}

        {!isOpenTrip(v.trip) ? (
          <Notice tone="warn">This trip has ended, so it can’t be shared.</Notice>
        ) : (
          <Card>
            <SectionCaption className="!mt-0">Select what to share</SectionCaption>
            <Toggle label="Trip details" description="Jeepney number, plate, driver name, route, direction and status" checked={fields.tripDetails} onChange={(b) => setFields((f) => ({ ...f, tripDetails: b }))} />
            <Toggle label="Jeepney location" description="Latest reported position with its update time" checked={fields.vehicleLocation} onChange={(b) => setFields((f) => ({ ...f, vehicleLocation: b }))} />
            <Toggle label="Estimated arrival" description="Only shown when reliable" checked={fields.eta} onChange={(b) => setFields((f) => ({ ...f, eta: b }))} />
            <Toggle label="My current location" description="Requires location permission" checked={fields.myLocation} onChange={toggleMyLoc} />
            {fields.myLocation && (
              <div className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs">
                {myLoc ? (
                  <span className="text-ink-2">
                    Location ready (±{Math.round(myLoc.accuracy)} m{myLoc.source === 'simulated' ? ', simulated for evaluation' : ''}).
                  </span>
                ) : (
                  <>
                    {geoError && <p className="mb-1 font-semibold text-red-700">{geoError}</p>}
                    <div className="flex flex-wrap gap-3">
                      <button type="button" className="inline-flex items-center gap-1 font-bold text-brand" onClick={() => toggleMyLoc(true)}>
                        <LocateFixed className="size-3.5" aria-hidden /> Allow location
                      </button>
                      {config.evaluationMode && (
                        <button type="button" className="font-bold text-brand" onClick={() => setMyLoc(demoCommuterLocation(db, v.trip.id, serverNow()))}>
                          Use simulated location
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="mt-4">
              <Field label="Contact label (optional)" placeholder="e.g. Mama, Kuya" maxLength={40} value={contact} onChange={(e) => setContact(e.target.value)} hint="Only you see this label." />
              <SelectField label="Link expires after" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                {durations.map((d) => (
                  <option key={d} value={d}>
                    {d < 60 ? `${d} minutes` : `${d / 60} hour${d > 60 ? 's' : ''}`}
                  </option>
                ))}
              </SelectField>
            </div>
            {error && (
              <Notice tone="error" className="mb-3">
                {error}
              </Notice>
            )}
            <Button block onClick={generate} loading={creating}>
              <Link2 className="size-4" aria-hidden /> Generate private link
            </Button>
            <p className="mt-2 text-[11px] text-muted">Links also stop automatically when the trip ends. Driver details, other commuters and admin records are never shared.</p>
          </Card>
        )}
      </PageBody>
    </>
  );
}

/** Manage Sharing (Figma 1:129) */
export function ManageSharingPage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const now = useNow(5000);
  const mine = db.shares.filter((s) => s.commuterId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  const active = mine.filter((s) => s.status === 'active' && s.expiresAt > now);
  const past = mine.filter((s) => !(s.status === 'active' && s.expiresAt > now)).slice(0, 10);
  return (
    <>
      <BlueHeader eyebrow="Trip Companion" title="Manage Sharing" back="/app/home" />
      <PageBody>
        <SectionCaption className="!mt-0">Active sharing sessions</SectionCaption>
        {active.length === 0 ? (
          <EmptyState icon={<Share2 className="size-6" />} title="You’re not sharing any trip" action={<LinkButton to="/app/routes" size="sm">Find a jeepney to track</LinkButton>}>
            Open a trip and tap Trip Companion to create a private link.
          </EmptyState>
        ) : (
          active.map((s) => {
            const t = db.trips.find((x) => x.id === s.tripId);
            const r = t && db.routes.find((x) => x.id === t.routeId);
            return (
              <Card key={s.id} className="mb-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold">
                    {t?.vehicleId} · {s.contactLabel}
                  </p>
                  <Pill tone="green" pulse>
                    Active
                  </Pill>
                </div>
                <p className="text-xs text-muted">
                  {r && t ? directionShortLabel(r, t.direction) : ''} · expires {timeUntil(s.expiresAt, now)}
                </p>
                <p className="mt-1 text-xs text-ink-2">
                  Sharing:{' '}
                  {[s.fields.tripDetails && 'trip details', s.fields.vehicleLocation && 'jeepney location', s.fields.eta && 'ETA', s.fields.myLocation && 'my location'].filter(Boolean).join(', ')}
                </p>
                <ShareActions share={s} db={db} />
              </Card>
            );
          })
        )}
        {past.length > 0 && (
          <>
            <SectionCaption>Past links</SectionCaption>
            <Card className="!p-0">
              <ul className="divide-y divide-slate-100">
                {past.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                    <span>
                      {db.trips.find((x) => x.id === s.tripId)?.vehicleId} · {s.contactLabel}
                      <span className="block text-xs text-muted">Created {formatTime(s.createdAt)}</span>
                    </span>
                    <Pill tone="gray">{s.status === 'stopped' ? 'Stopped' : 'Expired'}</Pill>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
        <Link to="/app/profile" className="mt-5 text-center text-sm font-bold text-brand hover:underline">
          Back to profile
        </Link>
      </PageBody>
    </>
  );
}
