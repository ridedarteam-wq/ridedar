import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bell, BusFront, CheckCircle2, CircleAlert, IdCard, KeyRound, LogOut, Map as MapIcon, Navigation, Play, Satellite, Square, Users, XCircle } from 'lucide-react';
import type { GpsSource, RouteDirection, Trip } from '../../types';
import { BlueHeader, MobileShell, PageBody } from '../../components/layout/MobileShell';
import { ChangePasswordForm, LoginForm } from '../../components/auth/LoginForm';
import { Button, Card, EmptyState, GpsBadge, KeyValue, LinkButton, Modal, Notice, Pill, SectionCaption, SelectField, Toggle, TripStatusPill, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { MapView, type MapFocusRequest, type MapMarkerSpec } from '../../components/map/MapView';
import { jeepneyMarker, routeLine, stopMarkers, waitingClusters } from '../../components/map/builders';
import { useConfig, useCurrentDriver, useCurrentUser, useDb, useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { tripView } from '../../hooks/useTripView';
import { activeSignalsForTrip, driverOpenTrip, effectiveAssignment } from '../../services/rules';
import { api } from '../../services/api';
import { driverDailyTotals, computeLegTotals } from '../../lib/reports';
import { formatDistance, haversineKm } from '../../lib/geo';
import { dayKey, formatDate, formatDateTime, formatDuration, formatTime, timeAgo } from '../../lib/time';
import { destinationName, directionKindLabel, directionShortLabel, originName } from '../../lib/trips';
import { EndTripDialog, StartTripDialog } from './tripDialogs';
import { NotificationList } from '../commuter/AccountPages';
import { licenseStatus, notRecorded } from '../../lib/records';

/** Staff (driver) sign-in (Figma 1:2571). Not linked from the public site; no public sign-up. */
export function DriverLoginPage() {
  return (
    <MobileShell>
      <BlueHeader eyebrow="RideDar Staff" title="Driver Sign In" />
      <PageBody>
        <p className="mb-5 text-sm text-ink-2">Use the Driver ID and password issued by the LCC Terminal Administrator.</p>
        <LoginForm
          role="driver"
          idLabel="Driver ID"
          idPlaceholder="e.g. DRV-014"
          footer={
            <>
              <Card className="mt-5 bg-slate-50 text-center">
                <strong className="block text-xs text-ink">No public registration</strong>
                <p className="mt-1 text-xs text-muted">Driver accounts are created only by the LCC Terminal Administrator. Forgot your password? Ask the administrator to issue a new temporary password.</p>
              </Card>
              <p className="mt-4 text-center text-xs text-muted">
                LCC Terminal Administrator?{' '}
                <Link to="/admin/login" className="font-bold text-brand hover:underline">
                  Administrator sign in
                </Link>
              </p>
            </>
          }
        />
      </PageBody>
    </MobileShell>
  );
}

/**
 * The driver's CURRENT authorised jeepney: a temporary substitute authorisation takes priority over
 * their primary jeepney, and a primary jeepney authorised to a substitute is not available to them.
 * The server applies the same rule (rules.ts → effectiveAssignment) when a trip is started.
 */
function useDriverContext() {
  const db = useDb();
  const driver = useCurrentDriver();
  const now = useNow(15_000);
  const trip = driver ? driverOpenTrip(db, driver.id) : undefined;
  const assignment = driver ? effectiveAssignment(db, driver.id, now) : null;
  // An open trip keeps its own jeepney even if the authorisation period ends meanwhile.
  const vehicleId = trip?.vehicleId ?? assignment?.vehicleId ?? null;
  const vehicle = vehicleId ? db.vehicles.find((v) => v.id === vehicleId) : undefined;
  const primaryVehicle = driver?.vehicleId ? db.vehicles.find((v) => v.id === driver.vehicleId) : undefined;
  const route = vehicle ? db.routes.find((r) => r.id === vehicle.routeId) : undefined;
  const coop = db.cooperatives.find((c) => c.id === (vehicle?.cooperativeId ?? driver?.cooperativeId));
  const variant = route?.variants.find((v) => v.id === vehicle?.variantId);
  return { db, driver, vehicle, primaryVehicle, route, coop, variant, trip, assignment };
}

/** Explains a substitute assignment, or why the primary jeepney is unavailable. */
function AssignmentNotice({ assignment }: { assignment: ReturnType<typeof useDriverContext>['assignment'] }) {
  if (assignment?.kind === 'substitute' && assignment.authorization) {
    const a = assignment.authorization;
    return (
      <Notice tone="info" className="mb-3" title={`Substitute assignment: ${a.vehicleId}`}>
        <span data-testid="driver-substitute-notice">
          The LCC Terminal Administrator authorised you to drive {a.vehicleId} until {formatDateTime(a.endsAt)}. Reason: {a.reason}
        </span>
      </Notice>
    );
  }
  if (assignment?.delegatedTo) {
    const a = assignment.delegatedTo;
    return (
      <Notice tone="warn" className="mb-3" title={`${a.vehicleId} is assigned to a substitute driver`}>
        <span data-testid="driver-delegated-notice">
          Until {formatDateTime(a.endsAt)} another driver is authorised to drive your jeepney, so you can’t start trips on it. Contact the LCC Terminal Administrator if this is wrong.
        </span>
      </Notice>
    );
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                            */
/* ------------------------------------------------------------------ */

export function DriverDashboardPage() {
  const { db, driver, vehicle, route, coop, variant, trip, assignment } = useDriverContext();
  const user = useCurrentUser();
  const config = useConfig();
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow(3000);
  const [startOpen, setStartOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  if (!driver || !user) return null;
  const v = trip ? tripView(db, trip.id, now) : null;
  const waiting = trip ? activeSignalsForTrip(db, trip.id, now).length : 0;
  const totals = driverDailyTotals(db, driver.id, dayKey(now));
  const unread = db.userNotifications.filter((n) => n.userId === user.id && !n.read).length;

  const toggleDuty = async (on: boolean) => {
    const res = await api.driver.setDuty(on ? 'on_duty' : 'off_duty');
    if (!res.ok) toast(res.error, 'error');
  };

  return (
    <>
      <BlueHeader
        eyebrow="Driver Console"
        title={driver.fullName}
        right={
          <Link to="/driver/notifications" className="relative flex size-10 items-center justify-center rounded-xl hover:bg-white/15" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
            <Bell className="size-5" />
            {unread > 0 && <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-extrabold">{unread}</span>}
          </Link>
        }
      >
        <p className="mt-1 text-xs text-white">
          Driver ID <strong>{driver.id}</strong> · Unit <strong>{vehicle?.id ?? 'Unassigned'}</strong>
        </p>
      </BlueHeader>
      <PageBody>
        <SectionCaption className="!mt-0">Assignment</SectionCaption>
        <AssignmentNotice assignment={assignment} />
        {!vehicle || !route ? (
          !assignment?.delegatedTo && (
            <Notice tone="warn" title="No jeepney assigned">
              Contact the LCC Terminal Administrator to assign a jeepney and route before starting trips.
            </Notice>
          )
        ) : (
          <Card>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xl font-extrabold">{vehicle.id}</p>
                <p className="text-xs text-muted">{coop?.name}</p>
                {assignment?.kind === 'substitute' && <Pill tone="purple" className="mt-1">Substitute driver</Pill>}
              </div>
              {v ? <TripStatusPill status={v.status} direction={v.trip.direction} /> : <Pill tone="gray">No active trip</Pill>}
            </div>
            <div className="mt-2">
              <KeyValue label="Route">{route.name}</KeyValue>
              <KeyValue label="Service">{variant?.name ?? '—'}</KeyValue>
              <KeyValue label="Plate number">{vehicle.plateNumber}</KeyValue>
              <KeyValue label="Vehicle status">
                <Pill tone={vehicle.status === 'active' ? 'green' : 'orange'}>{vehicle.status}</Pill>
              </KeyValue>
            </div>
          </Card>
        )}

        <Card className="mt-3 !py-1">
          <Toggle label={driver.dutyStatus === 'on_duty' ? 'On duty' : 'Off duty'} description="You can’t go off duty during an active trip." checked={driver.dutyStatus === 'on_duty'} onChange={toggleDuty} />
          <div className="flex items-center justify-between gap-2 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Satellite className="size-4 text-brand" aria-hidden /> GPS status
            </span>
            {v ? (
              <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.trip.gpsMode === 'simulated'} />
            ) : (
              <Pill tone="gray">Not sharing (no active trip)</Pill>
            )}
          </div>
        </Card>

        {v && route && vehicle ? (
          <Card className="mt-3 border-brand/30">
            <p className="text-[11px] font-extrabold tracking-wider text-muted uppercase">Current trip · {directionKindLabel(v.trip.direction)}</p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[17px] font-extrabold">
              {originName(route, v.trip.direction)} <ArrowRight className="size-4" aria-hidden /> {destinationName(route, v.trip.direction)}
            </p>
            <div className="mt-2 flex items-center gap-2 text-sm">
              <Users className="size-4 text-amber-600" aria-hidden />
              <strong>{waiting}</strong> commuter{waiting === 1 ? '' : 's'} waiting on this trip
            </div>
            <div className="mt-3 grid gap-2">
              <LinkButton to="/driver/trip" variant="secondary" block>
                <MapIcon className="size-4" aria-hidden /> Open live map
              </LinkButton>
              {v.trip.lifecycle === 'available' ? (
                <Button variant="accent" block onClick={() => setStartOpen(true)}>
                  <Play className="size-4" aria-hidden /> Start Trip
                </Button>
              ) : (
                <Button variant="danger" block onClick={() => setEndOpen(true)}>
                  <Square className="size-4" aria-hidden /> End Trip
                </Button>
              )}
            </div>
            {v.trip.lifecycle === 'available' && (
              <StartTripDialog open={startOpen} onClose={() => setStartOpen(false)} route={route} vehicleId={vehicle.id} direction={v.trip.direction} gpsMode={config.evaluationMode ? 'simulated' : 'device'} existingTrip={v.trip} onStarted={() => { setStartOpen(false); navigate('/driver/trip'); }} />
            )}
            {v.trip.lifecycle === 'in_transit' && <EndTripDialog open={endOpen} onClose={() => setEndOpen(false)} trip={v.trip} route={route} waitingCount={waiting} onEnded={() => setEndOpen(false)} />}
          </Card>
        ) : (
          vehicle &&
          route && (
            <LinkButton to="/driver/trip/start" variant="accent" block className="mt-4">
              <Play className="size-5" aria-hidden /> Start Trip
            </LinkButton>
          )
        )}

        <SectionCaption>Today</SectionCaption>
        <div className="grid grid-cols-2 gap-3">
          <Card className="text-center">
            <strong className="block text-3xl font-extrabold text-brand" data-testid="today-legs">{totals.legs}</strong>
            <span className="text-xs font-semibold text-muted">Completed trip legs</span>
          </Card>
          <Card className="text-center">
            <strong className="block text-3xl font-extrabold text-brand" data-testid="today-rounds">{totals.rounds}</strong>
            <span className="text-xs font-semibold text-muted">Full round trips</span>
          </Card>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <LinkButton to="/driver/history" variant="outline" size="sm">
            View Trip History
          </LinkButton>
          <LinkButton to="/driver/summary" variant="outline" size="sm">
            Daily Summary
          </LinkButton>
        </div>
      </PageBody>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Trip Activation                                                      */
/* ------------------------------------------------------------------ */

export function TripActivationPage() {
  const { db, driver, vehicle, route, trip, assignment } = useDriverContext();
  const user = useCurrentUser();
  const config = useConfig();
  const navigate = useNavigate();
  const toast = useToast();
  const [direction, setDirection] = useState<RouteDirection | null>(null);
  const [gpsMode, setGpsMode] = useState<GpsSource>(config.evaluationMode ? 'simulated' : 'device');
  const [activating, setActivating] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  if (!driver) return null;

  const checks = [
    { ok: user?.accountStatus === 'active', label: 'Driver account active' },
    {
      ok: !!vehicle,
      label: vehicle
        ? `${assignment?.kind === 'substitute' ? 'Authorised jeepney (substitute)' : 'Assigned jeepney'}: ${vehicle.id}`
        : assignment?.delegatedTo
          ? `Your jeepney ${assignment.delegatedTo.vehicleId} is assigned to a substitute driver`
          : 'No jeepney assigned',
    },
    { ok: !!route, label: route ? `Assigned route: ${route.name}` : 'No route assigned' },
    { ok: vehicle?.status === 'active', label: vehicle ? `Vehicle status: ${vehicle.status}` : 'Vehicle status unknown' },
    { ok: !trip && !db.trips.some((t) => t.vehicleId === vehicle?.id && (t.lifecycle === 'available' || t.lifecycle === 'in_transit')), label: trip ? `Active trip already open (${trip.id})` : 'No conflicting active trip' },
  ];
  const ready = checks.every((c) => c.ok);

  const activateOnly = async () => {
    if (!direction) return;
    setActivating(true);
    const res = await api.driver.createTrip(direction, false, gpsMode, null);
    setActivating(false);
    if (!res.ok) return toast(res.error, 'error');
    toast(`Trip activated: ${directionKindLabel(direction)}. Commuters see you as available.`, 'success');
    navigate('/driver/dashboard');
  };

  return (
    <>
      <BlueHeader eyebrow="Start Trip" title="Trip Activation" back="/driver/dashboard" />
      <PageBody>
        <AssignmentNotice assignment={assignment} />
        <SectionCaption className="!mt-0">Pre-trip checks</SectionCaption>
        <Card className="mb-3">
          <ul className="space-y-1.5">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2 text-sm">
                {c.ok ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden /> : <XCircle className="size-4 text-red-600" aria-hidden />}
                <span className={c.ok ? '' : 'font-semibold text-red-700'}>{c.label}</span>
              </li>
            ))}
          </ul>
        </Card>
        {!ready || !route || !vehicle ? (
          <Notice tone="error" title="You can’t start a trip yet">
            {trip ? (
              <Link className="font-bold underline" to="/driver/trip">
                Go to your active trip
              </Link>
            ) : (
              'Ask the LCC Terminal Administrator to fix your assignment.'
            )}
          </Notice>
        ) : (
          <>
            <SectionCaption>Confirm travel direction</SectionCaption>
            <div className="grid gap-2.5" role="radiogroup" aria-label="Travel direction">
              {(['outbound', 'inbound'] as RouteDirection[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={direction === d}
                  onClick={() => setDirection(d)}
                  data-testid={`driver-direction-${d}`}
                  className={cx('rounded-2xl border-2 bg-white p-4 text-left transition', direction === d ? 'border-brand ring-3 ring-brand/15' : 'border-line hover:border-brand/40')}
                >
                  <span className="text-[11px] font-extrabold tracking-wider text-brand uppercase">{directionKindLabel(d)}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-base font-extrabold">
                    {originName(route, d)} <ArrowRight className="size-4" aria-hidden /> {destinationName(route, d)}
                  </span>
                </button>
              ))}
            </div>
            <SelectField label="Location updates" className="mt-4" value={gpsMode} onChange={(e) => setGpsMode(e.target.value as GpsSource)}>
              <option value="device">This phone’s GPS (asks for permission)</option>
              {config.evaluationMode && <option value="simulated">Simulated GPS (evaluation: moves along the route line)</option>}
            </SelectField>
            <Button variant="accent" block disabled={!direction} onClick={() => setConfirmOpen(true)} data-testid="open-start-confirm">
              <Play className="size-5" aria-hidden /> Start Trip
            </Button>
            <Button variant="outline" block className="mt-2.5" disabled={!direction} loading={activating} onClick={activateOnly}>
              Activate only (wait at origin, not departed)
            </Button>
            <p className="mt-2 text-xs text-muted">No dispatcher approval or queue position is required.</p>
            {direction && (
              <StartTripDialog open={confirmOpen} onClose={() => setConfirmOpen(false)} route={route} vehicleId={vehicle.id} direction={direction} gpsMode={gpsMode} onStarted={() => navigate('/driver/trip')} />
            )}
          </>
        )}
      </PageBody>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Expanded GPS Map                                                     */
/* ------------------------------------------------------------------ */

export function DriverMapPage() {
  const { db, driver, route, trip } = useDriverContext();
  const config = useConfig();
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow(2000);
  const [params, setParams] = useSearchParams();
  const [endOpen, setEndOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const v = trip ? tripView(db, trip.id, now) : null;
  const signals = trip ? activeSignalsForTrip(db, trip.id, now) : [];
  const vehicleLoc = v?.freshness === 'live' ? v.location?.coordinates : undefined;

  const clusters = useMemo(
    () => waitingClusters(signals, now, (c) => (vehicleLoc ? `≈ ${formatDistance(haversineKm(vehicleLoc, c))} from you (straight line)` : null)),
    [signals.map((s) => s.id).join(','), Math.floor(now / 5000), vehicleLoc?.[0], vehicleLoc?.[1]],
  );
  const markers = useMemo<MapMarkerSpec[]>(() => {
    if (!v) return [];
    const list: MapMarkerSpec[] = [...stopMarkers(v.route), ...clusters.map((c) => c.marker)];
    const j = jeepneyMarker(db, v.trip, now, { variant: 'self' });
    if (j) list.push({ ...j, title: `Your jeepney ${v.trip.vehicleId}` });
    return list;
  }, [db, v, now, clusters]);
  const lines = useMemo(() => (route ? [routeLine(route)] : []), [route]);
  const focusId = params.get('focus');
  const focus = useMemo<MapFocusRequest | null>(() => {
    const c = focusId ? clusters.find((x) => x.ids.includes(focusId)) : undefined;
    return c ? { markerId: c.marker.id, nonce: Date.now() } : null;
  }, [focusId, clusters.length]);

  if (!driver) return null;
  if (!v || !route) {
    return (
      <>
        <BlueHeader eyebrow="Expanded GPS Map" title="No active trip" back="/driver/dashboard" />
        <PageBody>
          <EmptyState icon={<BusFront className="size-6" />} title="Start a trip to share your location" action={<LinkButton to="/driver/trip/start">Start Trip</LinkButton>}>
            Waiting commuters for your trip will appear here.
          </EmptyState>
        </PageBody>
      </>
    );
  }

  const switchGps = async (mode: GpsSource | null) => {
    const res = await api.driver.setGpsMode(v.trip.id, mode);
    if (!res.ok) toast(res.error, 'error');
  };

  return (
    <>
      <header className="flex items-center gap-3 bg-brand px-4 py-3 text-white">
        <button type="button" onClick={() => navigate('/driver/dashboard')} className="flex size-9 items-center justify-center rounded-xl hover:bg-white/15" aria-label="Back to dashboard">
          <ArrowLeft className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-white">
            {v.trip.vehicleId} · {directionKindLabel(v.trip.direction)}
          </p>
          <h1 className="truncate text-base font-extrabold">{directionShortLabel(route, v.trip.direction)}</h1>
        </div>
        <Pill tone={signals.length ? 'orange' : 'gray'} className="!text-sm">
          <Users className="size-4" aria-hidden /> <span data-testid="driver-waiting-count">{signals.length}</span> waiting
        </Pill>
      </header>
      <PageBody className="!pt-3">
        <MapView
          className="mb-3 h-[52dvh] min-h-80"
          markers={markers}
          lines={lines}
          followId={`jeep-${v.trip.id}`}
          fitKey={v.trip.id}
          focus={focus}
          ariaLabel="Driver live map with waiting commuters"
        />
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <TripStatusPill status={v.status} direction={v.trip.direction} />
          <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.trip.gpsMode === 'simulated'} />
        </div>
        <Notice tone="warn" className="mb-3">
          <span className="flex gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> Use the app only when safely stopped.
          </span>
        </Notice>

        <SectionCaption className="!mt-1">Waiting commuters on this trip</SectionCaption>
        {signals.length === 0 ? (
          <p className="mb-3 text-sm text-muted">No active waiting signals for this trip.</p>
        ) : (
          <Card className="mb-3 !p-0">
            <ul className="divide-y divide-slate-100" data-testid="driver-waiting-list">
              {clusters.map((c) => {
                const items = signals.filter((s) => c.ids.includes(s.id));
                const newest = Math.max(...items.map((s) => s.createdAt));
                return (
                  <li key={c.marker.id}>
                    <button type="button" className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-slate-50" onClick={() => setParams({ focus: c.ids[0] }, { replace: true })}>
                      <span>
                        <strong className="block text-sm">{items[0].areaLabel}</strong>
                        {items.some((s) => s.locationSource === 'simulated') && <span className="mb-0.5 block text-[11px] font-semibold text-amber-700">Includes simulated location (evaluation)</span>}
                        <span className="text-xs text-muted">
                          Sent {formatTime(newest)} ({timeAgo(newest, now)})
                          {vehicleLoc ? ` · ≈ ${formatDistance(haversineKm(vehicleLoc, c.marker.coordinates))} away` : ' · distance unavailable (GPS not current)'}
                        </span>
                      </span>
                      <Pill tone="orange">
                        {items.length} waiting
                      </Pill>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}

        {v.trip.lifecycle === 'available' ? (
          <Button variant="accent" block onClick={() => setStartOpen(true)}>
            <Play className="size-5" aria-hidden /> Start Trip
          </Button>
        ) : (
          <Button variant="danger" block onClick={() => setEndOpen(true)} data-testid="open-end-trip">
            <Square className="size-5" aria-hidden /> End Trip
          </Button>
        )}
        {v.trip.lifecycle === 'available' && (
          <Button
            variant="outline"
            block
            className="mt-2.5"
            onClick={async () => {
              const res = await api.driver.cancelTrip(v.trip.id);
              toast(res.ok ? 'Trip activation cancelled.' : res.error, res.ok ? 'info' : 'error');
            }}
          >
            Cancel activation
          </Button>
        )}

        <details className="mt-4 rounded-xl border border-line bg-white px-4 py-3 text-sm">
          <summary className="cursor-pointer font-bold">Location source</summary>
          <p className="mt-2 text-xs text-muted">Current: {v.trip.gpsMode === 'device' ? 'This phone’s GPS' : v.trip.gpsMode === 'simulated' ? 'Simulated GPS (evaluation)' : 'No updates (GPS paused)'}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => switchGps('device')} disabled={v.trip.gpsMode === 'device'}>
              <Navigation className="size-4" aria-hidden /> Use device GPS
            </Button>
            {config.evaluationMode && (
              <Button size="sm" variant="outline" onClick={() => switchGps('simulated')} disabled={v.trip.gpsMode === 'simulated'}>
                Simulated
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => switchGps(null)} disabled={v.trip.gpsMode === null}>
              Pause updates
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-muted">Pausing updates makes your position go stale, then “GPS Unavailable” for commuters and the admin.</p>
        </details>
      </PageBody>
      {v.trip.lifecycle === 'in_transit' && (
        <EndTripDialog open={endOpen} onClose={() => setEndOpen(false)} trip={v.trip} route={route} waitingCount={signals.length} onEnded={() => navigate('/driver/summary')} />
      )}
      {v.trip.lifecycle === 'available' && (
        <StartTripDialog open={startOpen} onClose={() => setStartOpen(false)} route={route} vehicleId={v.trip.vehicleId} direction={v.trip.direction} gpsMode={config.evaluationMode ? 'simulated' : 'device'} existingTrip={v.trip} onStarted={() => setStartOpen(false)} />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* History & Daily Summary                                              */
/* ------------------------------------------------------------------ */

function useDriverCompleted() {
  const db = useDb();
  const driver = useCurrentDriver();
  return { db, driver, trips: driver ? db.trips.filter((t) => t.driverId === driver.id && t.lifecycle === 'completed' && t.endedAt).sort((a, b) => b.endedAt! - a.endedAt!) : [] };
}

function TripRow({ trip, roundLabel }: { trip: Trip; roundLabel?: string }) {
  const db = useDb();
  const route = db.routes.find((r) => r.id === trip.routeId);
  return (
    <li className="px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-sm">{route ? directionShortLabel(route, trip.direction) : trip.routeId}</strong>
        {roundLabel ? <Pill tone="green">{roundLabel}</Pill> : <Pill tone="gray">Unpaired leg</Pill>}
      </div>
      <p className="mt-0.5 text-xs text-muted">
        {trip.vehicleId} · {formatTime(trip.startedAt!)} → {formatTime(trip.endedAt!)} · {formatDuration(trip.endedAt! - trip.startedAt!)} · {trip.id}
      </p>
    </li>
  );
}

function roundLabels(trips: Trip[]) {
  const totals = computeLegTotals(trips);
  const map = new Map<string, string>();
  totals.roundPairs.forEach(([a, b], i) => {
    map.set(a, `Round ${i + 1}`);
    map.set(b, `Round ${i + 1}`);
  });
  return { totals, map };
}

export function DriverHistoryPage() {
  const { trips } = useDriverCompleted();
  const days = [...new Set(trips.map((t) => dayKey(t.endedAt!)))];
  const [day, setDay] = useState(days[0] ?? '');
  const selected = trips.filter((t) => dayKey(t.endedAt!) === day);
  const { totals, map } = roundLabels(selected);
  return (
    <>
      <BlueHeader eyebrow="Driver" title="Trip History" back="/driver/dashboard" />
      <PageBody>
        {days.length === 0 ? (
          <EmptyState title="No completed trips yet">Completed trips appear here after you end them.</EmptyState>
        ) : (
          <>
            <SelectField label="Date" value={day} onChange={(e) => setDay(e.target.value)}>
              {days.map((d) => (
                <option key={d} value={d}>
                  {formatDate(new Date(`${d}T12:00:00`).getTime())}
                </option>
              ))}
            </SelectField>
            <p className="mb-2 text-sm">
              <strong>{totals.legs}</strong> legs · <strong>{totals.rounds}</strong> full rounds
            </p>
            <Card className="!p-0">
              <ul className="divide-y divide-slate-100" data-testid="driver-history-list">
                {selected.map((t) => (
                  <TripRow key={t.id} trip={t} roundLabel={map.get(t.id)} />
                ))}
              </ul>
            </Card>
          </>
        )}
      </PageBody>
    </>
  );
}

export function DailySummaryPage() {
  const { trips } = useDriverCompleted();
  const now = useNow(30000);
  const [day, setDay] = useState(dayKey(now));
  const selected = trips.filter((t) => dayKey(t.endedAt!) === day);
  const { totals, map } = roundLabels(selected);
  const out = selected.filter((t) => t.direction === 'outbound').length;
  const inb = selected.length - out;
  const driving = selected.reduce((s, t) => s + (t.endedAt! - t.startedAt!), 0);
  return (
    <>
      <BlueHeader eyebrow="Driver" title="Daily Trip Summary" back="/driver/dashboard" />
      <PageBody>
        <label className="mb-3 flex flex-col gap-1.5 text-[11px] font-bold tracking-[0.6px] text-muted uppercase">
          Date
          <input type="date" value={day} max={dayKey(now)} onChange={(e) => setDay(e.target.value || dayKey(now))} className="rounded-[10px] border border-line bg-white px-3 py-2.5 text-[15px] font-normal tracking-normal text-ink normal-case" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Card className="text-center">
            <strong className="block text-3xl font-extrabold text-brand">{totals.legs}</strong>
            <span className="text-xs font-semibold text-muted">Trip legs</span>
          </Card>
          <Card className="text-center">
            <strong className="block text-3xl font-extrabold text-brand">{totals.rounds}</strong>
            <span className="text-xs font-semibold text-muted">Full round trips</span>
          </Card>
          <Card className="text-center">
            <strong className="block text-xl font-extrabold">{out} / {inb}</strong>
            <span className="text-xs font-semibold text-muted">Outbound / Inbound legs</span>
          </Card>
          <Card className="text-center">
            <strong className="block text-xl font-extrabold">{formatDuration(driving)}</strong>
            <span className="text-xs font-semibold text-muted">Time on trips</span>
          </Card>
        </div>
        <Notice className="mt-3">
          <strong>Trip leg</strong> = one completed one-way journey. <strong>Full round</strong> = a completed leg followed by a completed return leg (opposite direction, same jeepney and route). Rounds are matched pairs, not legs ÷ 2.
        </Notice>
        <SectionCaption>Trips</SectionCaption>
        {selected.length === 0 ? (
          <p className="text-sm text-muted">No completed trips on this date.</p>
        ) : (
          <Card className="!p-0">
            <ul className="divide-y divide-slate-100">
              {[...selected].reverse().map((t) => (
                <TripRow key={t.id} trip={t} roundLabel={map.get(t.id)} />
              ))}
            </ul>
          </Card>
        )}
      </PageBody>
    </>
  );
}

export function DriverNotificationsPage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const navigate = useNavigate();
  const items = db.userNotifications.filter((n) => n.userId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <BlueHeader eyebrow="Driver" title="Notifications" back="/driver/dashboard" />
      <PageBody>
        <NotificationList
          items={items}
          onOpen={(n) => {
            if (!n.read) void api.driver.markRead([n.id]);
            if (n.kind === 'waiting_signal' && n.waitingSignalId) navigate(`/driver/trip?focus=${n.waitingSignalId}`);
          }}
        />
      </PageBody>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Driver's own profile                                                 */
/* ------------------------------------------------------------------ */

export function DriverOwnProfilePage() {
  const { db, driver, vehicle, primaryVehicle, route, coop, assignment } = useDriverContext();
  const user = useCurrentUser();
  const signOut = useStore((s) => s.signOut);
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow(60_000);
  const [changing, setChanging] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  if (!driver || !user) return null;
  const since = db.vehicleAssignments.find((a) => a.driverId === driver.id && a.endedAt === null)?.startedAt;
  const lic = licenseStatus(driver.licenseExpiry, now);
  return (
    <>
      <BlueHeader eyebrow="Driver" title="My Profile" />
      <PageBody>
        <Card className="mb-3 text-center">
          <div className="mx-auto mb-2 flex size-16 items-center justify-center rounded-full bg-brand-light text-brand">
            <IdCard className="size-7" aria-hidden />
          </div>
          <p className="text-lg font-extrabold">{driver.fullName}</p>
          <p className="text-[13px] text-muted">Driver ID {driver.id}</p>
        </Card>
        <SectionCaption>Assignment</SectionCaption>
        <Card className="mb-3">
          <KeyValue label="Primary jeepney">{primaryVehicle ? `${primaryVehicle.id} · ${primaryVehicle.plateNumber}` : 'Not assigned'}</KeyValue>
          <KeyValue label="Assigned since">{since ? formatDate(since) : '—'}</KeyValue>
          <KeyValue label="Currently authorised to drive">
            {vehicle ? `${vehicle.id}${assignment?.kind === 'substitute' ? ' (substitute)' : ''}` : assignment?.delegatedTo ? 'None (your jeepney is with a substitute)' : 'None'}
          </KeyValue>
          <KeyValue label="Cooperative">{coop?.name ?? '—'}</KeyValue>
          <KeyValue label="Route">{route?.name ?? '—'}</KeyValue>
        </Card>
        <AssignmentNotice assignment={assignment} />
        <SectionCaption>Records on file</SectionCaption>
        <Card className="mb-3">
          <KeyValue label="Contact number">{notRecorded(driver.contactNumber) ?? 'Not recorded'}</KeyValue>
          <KeyValue label="License number">{notRecorded(driver.licenseNumber) ?? 'Not recorded'}</KeyValue>
          <KeyValue label="License">
            <Pill tone={lic.tone}>{lic.label}</Pill>
          </KeyValue>
          <p className="mt-2 text-xs text-muted">To correct these records, contact the LCC Terminal Administrator.</p>
        </Card>
        <SectionCaption>Account</SectionCaption>
        <div className="grid gap-2.5">
          <Button variant="secondary" block onClick={() => setChanging(true)}>
            <KeyRound className="size-4" aria-hidden /> Change password
          </Button>
          <LinkButton to="/driver/summary" variant="outline" block>
            Daily trip summary
          </LinkButton>
          <Button variant="outline" block className="!text-red-700" onClick={() => setConfirmLogout(true)}>
            <LogOut className="size-4" aria-hidden /> Log out
          </Button>
        </div>
      </PageBody>
      <Modal open={changing} onClose={() => setChanging(false)} title="Change password">
        <ChangePasswordForm role="driver" onDone={() => setChanging(false)} />
      </Modal>
      <Modal
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        title="Log out?"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmLogout(false)}>
              Stay logged in
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={async () => {
                await signOut('driver');
                toast('Driver logged out.', 'info');
                navigate('/driver/login', { replace: true });
              }}
            >
              Log out
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">{driverOpenTrip(db, driver.id) ? 'Your trip stays active. Log back in to end it.' : 'You can log back in at any time.'}</p>
      </Modal>
    </>
  );
}
