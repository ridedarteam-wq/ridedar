import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCopy, HandMetal, Info, LocateFixed, MapPin, Share2, ShieldCheck, Signal } from 'lucide-react';
import type { DbView, GPSLocation, WaitingSignal } from '../../types';
import { BlueHeader, PageBody } from '../../components/layout/MobileShell';
import { Button, Card, EmptyState, GpsBadge, KeyValue, LinkButton, Modal, Notice, Pill, TripStatusPill } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { DirectionStrip } from '../../components/commuter/parts';
import { MapView, type MapMarkerSpec } from '../../components/map/MapView';
import { jeepneyMarker, routeLine, stopMarkers } from '../../components/map/builders';
import { useConfig, useCurrentUser, useDb } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { tripView, type TripView } from '../../hooks/useTripView';
import { GEO_MESSAGES, useCurrentPosition } from '../../hooks/useGeolocation';
import { activeSignalForCommuter, checkWaitingEligibility } from '../../services/rules';
import { api } from '../../services/api';
import { demoCommuterLocation } from '../../data/demoLocation';
import { formatDistance } from '../../lib/geo';
import { serverNow } from '../../lib/clock';
import { formatTime, timeAgo, timeUntil } from '../../lib/time';
import { destinationName, directionShortLabel, isOpenTrip } from '../../lib/trips';
import { tripStatusLabel, waitingStatusLabel } from '../../lib/history';

export const WAITING_DISCLAIMER =
  '“I’m Waiting” only lets the driver of this jeepney know that a commuter is waiting along the route. It is not a reservation and does not guarantee pickup.';

function latestSignal(db: DbView, commuterId: string, tripId: string): WaitingSignal | undefined {
  return db.waitingSignals.filter((w) => w.commuterId === commuterId && w.tripId === tripId).sort((a, b) => b.createdAt - a.createdAt)[0];
}

function useTripMarkers(db: DbView, v: TripView | null, now: number, me: { coords: GPSLocation['coordinates']; title: string } | null) {
  return useMemo<MapMarkerSpec[]>(() => {
    if (!v) return [];
    const list: MapMarkerSpec[] = [...stopMarkers(v.route)];
    const j = jeepneyMarker(db, v.trip, now, { variant: 'selected' });
    if (j) list.push(j);
    if (me) list.push({ id: 'me', kind: 'me', coordinates: me.coords, title: me.title });
    return list;
  }, [db, v, now, me]);
}

/** Plain-text trip identification the commuter can keep (e.g. in an emergency). Public details only. */
export function tripDetailsText(v: TripView, now: number): string {
  return [
    'RideDar trip details',
    `Trip ID: ${v.trip.id}`,
    `Jeepney: ${v.trip.vehicleId}`,
    `Plate number: ${v.vehicle?.plateNumber || '—'}`,
    `Driver: ${v.driver?.fullName ?? 'Not available'}`,
    `Cooperative: ${v.cooperative?.name ?? '—'}`,
    `Route: ${v.route.name}`,
    `Direction: ${directionShortLabel(v.route, v.trip.direction)}`,
    `Copied: ${new Date(now).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}`,
  ].join('\n');
}

function CopyTripDetails({ v, now }: { v: TripView; now: number }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-brand hover:bg-brand-subtle"
      onClick={async () => {
        const text = tripDetailsText(v, now);
        try {
          await navigator.clipboard.writeText(text);
          toast('Trip details copied.', 'success');
        } catch {
          toast('Copy failed. Take a screenshot of these details instead.', 'error');
        }
      }}
    >
      <ClipboardCopy className="size-4" aria-hidden /> Copy trip details
    </button>
  );
}

function TripNotFound() {
  return (
    <>
      <BlueHeader title="Trip not found" back="/app/routes" />
      <PageBody>
        <EmptyState title="This trip is not available" action={<LinkButton to="/app/routes">Choose a route</LinkButton>}>
          The trip may have ended or the link may be out of date.
        </EmptyState>
      </PageBody>
    </>
  );
}

function EtaBlock({ v, now }: { v: TripView; now: number }) {
  const reason =
    v.trip.lifecycle === 'available' ? 'Jeepney has not departed yet' : v.trip.lifecycle === 'completed' ? 'Trip completed' : v.freshness !== 'live' ? 'GPS location is not current' : '';
  return (
    <section className="mb-3.5 rounded-[18px] border border-line bg-white p-5 shadow-[0_4px_16px_rgba(0,0,0,0.05)]">
      <p className="text-[11px] font-extrabold tracking-[0.8px] text-muted uppercase">Heading to</p>
      <p className="mt-1 mb-3.5 text-[24px] leading-tight font-extrabold text-ink">{destinationName(v.route, v.trip.direction)}</p>
      <div className="mb-3.5 h-px bg-line" />
      <div className="grid grid-cols-2 gap-4">
        <div>
          <strong className="block text-[32px] leading-none font-extrabold text-brand">
            {v.eta ? v.eta.minutes : '—'}
            {v.eta && <span className="ml-1 text-base font-semibold text-muted">min</span>}
          </strong>
          <small className="mt-1 block text-xs text-muted">{v.eta ? `Estimated arrival ${formatTime(now + v.eta.minutes * 60_000)}` : `ETA unavailable · ${reason}`}</small>
        </div>
        <div>
          <strong className="block text-[32px] leading-none font-extrabold text-brand">{v.eta ? formatDistance(v.eta.remainingKm).split(' ')[0] : '—'}
            {v.eta && <span className="ml-1 text-base font-semibold text-muted">{formatDistance(v.eta.remainingKm).split(' ')[1]}</span>}
          </strong>
          <small className="mt-1 block text-xs text-muted">Remaining (approx.)</small>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Track Trip                                                           */
/* ------------------------------------------------------------------ */

export function TrackTripPage() {
  const { tripId } = useParams();
  const db = useDb();
  const user = useCurrentUser()!;
  const now = useNow(2000);
  const v = tripView(db, tripId, now);
  const sig = v ? latestSignal(db, user.id, v.trip.id) : undefined;
  const active = sig && sig.status === 'active' && sig.expiresAt > now ? sig : undefined;
  const me = useMemo(() => (active ? { coords: active.coordinates, title: 'Your waiting location' } : null), [active]);
  const markers = useTripMarkers(db, v, now, me);
  const lines = useMemo(() => (v ? [routeLine(v.route)] : []), [v?.route]);
  if (!v) return <TripNotFound />;
  const open = isOpenTrip(v.trip);

  return (
    <>
      <BlueHeader eyebrow={`${v.route.name} · Track Trip`} title={`Jeepney ${v.trip.vehicleId}`} back={`/app/routes/${v.route.id}/${v.trip.direction}`}>
        <DirectionStrip route={v.route} direction={v.trip.direction} />
      </BlueHeader>
      <PageBody>
        <MapView className="mb-3.5 h-64" markers={markers} lines={lines} followId={`jeep-${v.trip.id}`} fitKey={v.trip.id} ariaLabel={`Live map for jeepney ${v.trip.vehicleId}`} />
        <EtaBlock v={v} now={now} />
        <Card className="mb-3.5" data-testid="jeepney-information">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-ink">Jeepney information</h2>
            <CopyTripDetails v={v} now={now} />
          </div>
          <KeyValue label="Jeepney ID">{v.trip.vehicleId}</KeyValue>
          <KeyValue label="Plate number">{v.vehicle?.plateNumber || '—'}</KeyValue>
          <KeyValue label="Driver">{v.driver?.fullName ?? 'Not available'}</KeyValue>
          <KeyValue label="Cooperative">{v.cooperative?.name ?? '—'}</KeyValue>
          <KeyValue label="Route">{v.route.name}{v.variant?.isRural ? ` · ${v.variant.name}` : ''}</KeyValue>
          <KeyValue label="Direction">{directionShortLabel(v.route, v.trip.direction)}</KeyValue>
          <KeyValue label="Trip status">
            <TripStatusPill status={v.status} direction={v.trip.direction} />
          </KeyValue>
          <KeyValue label="Last location update">
            <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.location?.source === 'simulated'} />
          </KeyValue>
          <p className="mt-2 text-[11px] text-muted">Keep these details for your safety. Driver contact and license details are private.</p>
        </Card>

        {!open ? (
          <Notice tone="warn" title="This trip is no longer active">
            Waiting signals can’t be sent to a completed trip. <Link className="font-bold underline" to={`/app/routes/${v.route.id}/${v.trip.direction}`}>See other active jeepneys</Link>
          </Notice>
        ) : active ? (
          <Notice tone="success" title={`You’re waiting for ${v.trip.vehicleId}`}>
            {active.areaLabel} · sent {formatTime(active.createdAt)} · expires {timeUntil(active.expiresAt, now)}
            <div className="mt-2">
              <LinkButton to={`/app/tracking/${v.trip.id}`} size="sm" variant="primary">
                Open live tracking
              </LinkButton>
            </div>
          </Notice>
        ) : null}
        {open && !active && (
          <LinkButton to={`/app/track/${v.trip.id}/wait`} variant="accent" block>
            <HandMetal className="size-5" aria-hidden /> I’m Waiting
          </LinkButton>
        )}
        {open && (
          <LinkButton to={`/app/track/${v.trip.id}/companion`} variant="secondary" block className="mt-2.5">
            <Share2 className="size-4" aria-hidden /> Trip Companion
          </LinkButton>
        )}
        <p className="mt-4 flex gap-2 text-xs text-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {WAITING_DISCLAIMER}
        </p>
      </PageBody>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm Location (I'm Waiting)                                       */
/* ------------------------------------------------------------------ */

export function ConfirmLocationPage() {
  const { tripId } = useParams();
  const db = useDb();
  const config = useConfig();
  const user = useCurrentUser()!;
  const navigate = useNavigate();
  const toast = useToast();
  const now = useNow(5000);
  const geo = useCurrentPosition();
  const [loc, setLoc] = useState<GPSLocation | null>(null);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const v = tripView(db, tripId, now);
  // RideDar keeps ONE active waiting request per commuter. One for another jeepney is never
  // cancelled silently: the commuter must confirm replacing it.
  const current = activeSignalForCommuter(db, user.id, now);
  const otherActive = current && current.tripId !== tripId ? current : undefined;
  const otherRoute = otherActive ? db.routes.find((r) => r.id === otherActive.routeId) : undefined;
  const me = useMemo(() => (loc ? { coords: loc.coordinates, title: loc.source === 'simulated' ? 'Your location (simulated for evaluation)' : 'Your location' } : null), [loc]);
  const markers = useTripMarkers(db, v, now, me);
  const lines = useMemo(() => (v ? [routeLine(v.route)] : []), [v?.route]);
  if (!v) return <TripNotFound />;

  const backTo = `/app/track/${v.trip.id}`;
  const elig = loc ? checkWaitingEligibility(db, v.trip.id, loc.coordinates, loc.accuracy, now) : null;
  const existing = latestSignal(db, user.id, v.trip.id);
  const hasActive = existing && existing.status === 'active' && existing.expiresAt > now;

  const requestLocation = async () => {
    setSubmitError('');
    const l = await geo.request();
    if (l) setLoc(l);
  };
  const useDemo = () => {
    setSubmitError('');
    const l = demoCommuterLocation(db, v.trip.id, serverNow());
    if (l) setLoc(l);
  };
  const confirm = async (replace?: WaitingSignal) => {
    if (!loc) return;
    if (otherActive && !replace) {
      setConfirmReplace(true);
      return;
    }
    setSubmitting(true);
    const res = await api.commuter.sendWaiting(v.trip.id, loc, replace?.id);
    setSubmitting(false);
    setConfirmReplace(false);
    if (!res.ok) {
      setSubmitError(res.error);
      return;
    }
    toast(replace ? `Signal for ${replace.vehicleId} cancelled. New waiting signal sent to the driver of ${v.trip.vehicleId}.` : `Waiting signal sent to the driver of ${v.trip.vehicleId}.`, 'success');
    navigate(`/app/tracking/${v.trip.id}`, { replace: true });
  };

  const geoError = geo.status !== 'idle' && geo.status !== 'requesting' && geo.status !== 'granted' ? GEO_MESSAGES[geo.status] : '';

  return (
    <>
      <BlueHeader eyebrow={`I’m Waiting · ${v.trip.vehicleId}`} title="Confirm Location" back={backTo}>
        <DirectionStrip route={v.route} direction={v.trip.direction} />
      </BlueHeader>
      <PageBody>
        <Card className="mb-3.5 flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-light text-brand">
            <Signal className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-extrabold">Selected jeepney: {v.trip.vehicleId}</p>
            <p className="text-xs text-muted">{v.route.name}</p>
          </div>
          <TripStatusPill status={v.status} direction={v.trip.direction} />
        </Card>

        {!isOpenTrip(v.trip) && <Notice tone="error">This trip is no longer active, so a waiting signal can’t be sent.</Notice>}
        {hasActive && (
          <Notice tone="warn" className="mb-3" title="You already have an active waiting signal for this jeepney">
            <Link className="font-bold underline" to={`/app/tracking/${v.trip.id}`}>
              View it on live tracking
            </Link>
          </Notice>
        )}
        {otherActive && (
          <Notice tone="warn" className="mb-3" title={`You are already waiting for ${otherActive.vehicleId}`}>
            <span data-testid="other-active-notice">
              {otherRoute?.municipality ?? otherActive.routeId} · {otherActive.direction === 'outbound' ? 'Outbound' : 'Inbound'} · expires {timeUntil(otherActive.expiresAt, now)}. RideDar sends one waiting signal at a time. You can
              continue here and replace it — you will be asked to confirm first.
            </span>
            <span className="mt-2 block">
              <Link className="font-bold underline" to={`/app/tracking/${otherActive.tripId}`}>
                View your current request
              </Link>
            </span>
          </Notice>
        )}

        {!loc ? (
          <>
            <Card className="mb-3.5">
              <p className="flex items-center gap-2 font-bold">
                <ShieldCheck className="size-5 text-brand" aria-hidden /> What will be shared
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-ink-2">
                <li>Your current location, shown as a waiting pin on <strong>{v.trip.vehicleId}’s driver map only</strong>.</li>
                <li>A coarse area name (e.g. “Near Milaor”) and the time you sent it.</li>
                <li>Your name, email and phone number are <strong>not</strong> shared.</li>
                <li>The signal expires after {db.settings.waitingSignalTtlMin} minutes or when the trip ends.</li>
              </ul>
            </Card>
            {geoError && (
              <Notice tone="error" className="mb-3" title="Location not available">
                {geoError}
              </Notice>
            )}
            <Button block onClick={requestLocation} loading={geo.status === 'requesting'} disabled={!isOpenTrip(v.trip) || !!hasActive}>
              <LocateFixed className="size-5" aria-hidden /> {geoError ? 'Try again' : 'Allow location & continue'}
            </Button>
            {config.evaluationMode && (
              <>
                <Button variant="outline" block className="mt-2.5" onClick={useDemo} disabled={!isOpenTrip(v.trip) || !!hasActive}>
                  Use simulated location (evaluation)
                </Button>
                <p className="mt-1.5 text-center text-xs text-muted">For testing away from the route. Marked as simulated to the driver.</p>
              </>
            )}
          </>
        ) : (
          <>
            <MapView className="mb-3 h-56" markers={markers} lines={lines} fitKey={`${v.trip.id}-${loc.timestamp}`} ariaLabel="Your location relative to the selected jeepney" />
            <Card className="mb-3">
              <KeyValue label="Your area">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 text-brand" aria-hidden />
                  {elig?.areaLabel}
                </span>
              </KeyValue>
              <KeyValue label="Location accuracy">±{Math.round(loc.accuracy)} m</KeyValue>
              <KeyValue label="Distance from route">{elig ? formatDistance(elig.distanceFromRouteKm) : '—'}</KeyValue>
              <KeyValue label="Source">{loc.source === 'simulated' ? <Pill tone="orange">Simulated (evaluation)</Pill> : <Pill tone="green">Device GPS · {timeAgo(loc.timestamp, now)}</Pill>}</KeyValue>
            </Card>
            {elig && !elig.eligible && (
              <Notice tone="error" className="mb-3" title="Can’t send a waiting signal from here">
                <ul className="list-disc pl-4">
                  {elig.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={requestLocation}>
                    Retry location
                  </Button>
                  {config.evaluationMode && (
                    <Button size="sm" variant="outline" onClick={useDemo}>
                      Use simulated location
                    </Button>
                  )}
                </div>
              </Notice>
            )}
            {submitError && (
              <Notice tone="error" className="mb-3">
                {submitError}
              </Notice>
            )}
            <Notice tone="warn" className="mb-3">
              {WAITING_DISCLAIMER}
            </Notice>
            <Button variant="accent" block onClick={() => confirm()} loading={submitting && !confirmReplace} disabled={!elig?.eligible || !!hasActive}>
              {otherActive ? `Replace and wait for ${v.trip.vehicleId}…` : `Confirm — I’m Waiting for ${v.trip.vehicleId}`}
            </Button>
            <Button variant="outline" block className="mt-2.5" onClick={() => navigate(backTo)}>
              Cancel
            </Button>
            <p className="mt-3 text-[11px] text-muted">Location permission reduces misuse but cannot guarantee a location is genuine.</p>
          </>
        )}
      </PageBody>
      <Modal
        open={confirmReplace && !!otherActive}
        onClose={() => setConfirmReplace(false)}
        title="Replace your waiting signal?"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmReplace(false)}>
              Keep waiting for {otherActive?.vehicleId}
            </Button>
            <Button variant="primary" size="sm" loading={submitting} onClick={() => otherActive && confirm(otherActive)}>
              Replace with {v.trip.vehicleId}
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">
          Your signal for <strong>{otherActive?.vehicleId}</strong> will be cancelled and its driver will no longer see your pin. A new signal will be sent to the driver of <strong>{v.trip.vehicleId}</strong>.
        </p>
        <p className="mt-2 text-xs text-muted">{WAITING_DISCLAIMER}</p>
      </Modal>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Tracking (after a waiting signal)                                    */
/* ------------------------------------------------------------------ */

export function TrackingPage() {
  const { tripId } = useParams();
  const db = useDb();
  const user = useCurrentUser()!;
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow(2000);
  const [confirmDone, setConfirmDone] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const v = tripView(db, tripId, now);
  const sig = v ? latestSignal(db, user.id, v.trip.id) : undefined;
  const active = sig && sig.status === 'active' && sig.expiresAt > now ? sig : undefined;
  const me = useMemo(() => (active ? { coords: active.coordinates, title: 'Your waiting location' } : null), [active]);
  const markers = useTripMarkers(db, v, now, me);
  const lines = useMemo(() => (v ? [routeLine(v.route)] : []), [v?.route]);
  if (!v) return <TripNotFound />;

  /** Ends ONLY the commuter's waiting signal. The jeepney's trip continues under its driver. */
  const doneWaiting = async () => {
    if (!active) return;
    setFinishing(true);
    const res = await api.commuter.doneWaiting(active.id);
    setFinishing(false);
    setConfirmDone(false);
    if (!res.ok) return toast(res.error, 'error');
    toast(`Waiting signal completed. ${v.trip.vehicleId}’s trip continues. You can find it in History.`, 'success');
    navigate(`/app/routes/${v.route.id}/${v.trip.direction}`);
  };
  const sigStatus = sig ? waitingStatusLabel(sig, now) : null;
  const tripStatus = tripStatusLabel(v.trip);

  return (
    <>
      <BlueHeader eyebrow={`${v.route.name} · Tracking`} title={`Tracking ${v.trip.vehicleId}`} back={`/app/track/${v.trip.id}`}>
        <DirectionStrip route={v.route} direction={v.trip.direction} />
      </BlueHeader>
      <PageBody>
        <MapView className="mb-3.5 h-[46dvh] min-h-72" markers={markers} lines={lines} followId={`jeep-${v.trip.id}`} fitKey={`${v.trip.id}-tracking`} ariaLabel={`Live tracking map for ${v.trip.vehicleId}`} />
        <Card className="mb-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-extrabold">{v.trip.vehicleId}</p>
            <TripStatusPill status={v.status} direction={v.trip.direction} />
          </div>
          <KeyValue label="Driver">{v.driver?.fullName ?? 'Not available'}</KeyValue>
          <KeyValue label="Jeepney trip (driver-controlled)">
            <span data-testid="tracking-trip-status">
              <Pill tone={tripStatus.tone}>{tripStatus.label}</Pill>
            </span>
          </KeyValue>
          <KeyValue label="Estimated arrival at destination">{v.eta ? `~${v.eta.minutes} min (${formatTime(now + v.eta.minutes * 60_000)})` : 'Unavailable'}</KeyValue>
          <KeyValue label="Last location update">
            <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.location?.source === 'simulated'} />
          </KeyValue>
        </Card>

        {active ? (
          <Card className="mb-3 border-amber-300 bg-amber-50" data-testid="waiting-active">
            <p className="flex items-center gap-2 font-extrabold text-amber-900">
              <Signal className="size-5" aria-hidden /> Waiting signal active
            </p>
            <p className="mt-1 text-[13px] text-amber-900">
              Visible only to the driver of {v.trip.vehicleId}. {active.areaLabel} · sent {formatTime(active.createdAt)} · expires {timeUntil(active.expiresAt, now)}.
            </p>
            <Button variant="primary" block className="mt-3" onClick={() => setConfirmDone(true)} data-testid="done-waiting">
              <CheckCircle2 className="size-5" aria-hidden /> Done Waiting
            </Button>
            <p className="mt-2 text-xs text-amber-900">Ends only your waiting signal. The jeepney’s trip continues.</p>
          </Card>
        ) : sig && sigStatus ? (
          <Notice tone="info" className="mb-3" title={`Waiting signal: ${sigStatus.label}`}>
            <span data-testid="tracking-signal-status">
              {sig.status === 'completed' ? `You finished waiting at ${formatTime(sig.closedAt ?? sig.expiresAt)}. ${isOpenTrip(v.trip) ? 'The jeepney’s trip continues.' : ''}` : `${sig.closedReason ?? 'No longer active'}${sig.closedAt ? ` · ${formatTime(sig.closedAt)}` : ''}.`}
            </span>{' '}
            <Link className="font-bold underline" to="/app/history">
              View History
            </Link>
          </Notice>
        ) : null}

        {isOpenTrip(v.trip) && !active && (
          <LinkButton to={`/app/track/${v.trip.id}/wait`} variant="accent" block className="mb-2.5">
            <HandMetal className="size-5" aria-hidden /> I’m Waiting
          </LinkButton>
        )}
        {isOpenTrip(v.trip) && (
          <LinkButton to={`/app/track/${v.trip.id}/companion`} variant="secondary" block>
            <Share2 className="size-4" aria-hidden /> Trip Companion
          </LinkButton>
        )}
        <p className="mt-4 text-xs text-muted">{WAITING_DISCLAIMER}</p>
      </PageBody>
      <Modal
        open={confirmDone}
        onClose={() => setConfirmDone(false)}
        title="Done waiting?"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmDone(false)}>
              Continue Waiting
            </Button>
            <Button variant="primary" size="sm" onClick={doneWaiting} loading={finishing}>
              Done Waiting
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Your waiting signal will be ended. The jeepney’s trip will continue.</p>
        <p className="mt-2 text-xs text-muted">Your pin is removed from {v.trip.vehicleId}’s driver map and the driver is told you are no longer waiting.</p>
      </Modal>
    </>
  );
}
