import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Clock, EyeOff, ShieldCheck } from 'lucide-react';
import { MobileShell, PageBody } from '../components/layout/MobileShell';
import { Card, GpsBadge, KeyValue, Logo, Notice, Spinner, TripStatusPill } from '../components/ui';
import { MapView, type MapMarkerSpec } from '../components/map/MapView';
import { jeepneyMarker, routeLine, stopMarkers } from '../components/map/builders';
import { useNow } from '../hooks/useNow';
import { tripView } from '../hooks/useTripView';
import { api, type SharedTrip } from '../services/api';
import { setServerTime } from '../lib/clock';
import { formatTime, timeAgo, timeUntil } from '../lib/time';
import { directionShortLabel } from '../lib/trips';

/**
 * Trusted Contact view: read-only, no account, works on any device that has the link.
 * Shows ONLY the fields the commuter chose. Never shows driver identity, other commuters'
 * locations, or administrative records.
 */
export function SharedTripPage() {
  const { token = '' } = useParams();
  const now = useNow(3000);
  const [data, setData] = useState<SharedTrip | null>(null);
  const [error, setError] = useState<{ message: string; final: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      const res = await api.public.share(token);
      if (!alive) return;
      if (res.ok) {
        setServerTime(res.value.view.serverTime);
        setData(res.value);
        setError(null);
      } else {
        const final = res.code !== 'network' && res.code !== 'rate_limited';
        setError({ message: res.error, final });
        if (final) setData(null);
      }
      if (alive && (res.ok || res.code === 'network' || res.code === 'rate_limited')) timer = window.setTimeout(load, 5000);
    };
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [token]);

  const share = data?.share;
  const v = data ? tripView(data.view, data.view.trips[0]?.id, now) : null;

  const markers = useMemo<MapMarkerSpec[]>(() => {
    if (!share || !v || !data) return [];
    const list: MapMarkerSpec[] = [...stopMarkers(v.route)];
    if (share.fields.vehicleLocation) {
      const j = jeepneyMarker(data.view, v.trip, now);
      if (j) list.push(j);
    }
    if (share.fields.myLocation && share.commuterLocation) {
      list.push({ id: 'commuter', kind: 'me', coordinates: share.commuterLocation.coordinates, title: 'Commuter’s shared location', lines: [`Updated ${timeAgo(share.commuterLocation.timestamp, now)}`] });
    }
    return list;
  }, [data, share, v, now]);
  const lines = useMemo(() => (v ? [routeLine(v.route)] : []), [v?.route]);

  return (
    <MobileShell>
      <header className="flex items-center gap-3 bg-brand px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 text-white">
        <Logo size={40} />
        <div>
          <p className="text-xs text-white">RideDar · Trip Companion</p>
          <h1 className="text-lg font-extrabold">Shared jeepney trip</h1>
        </div>
      </header>
      <PageBody>
        {!data && !error ? (
          <Spinner label="Opening shared trip…" />
        ) : !share || !v ? (
          <div className="mt-6 text-center">
            <EyeOff className="mx-auto size-10 text-muted" aria-hidden />
            <p className="mt-3 text-lg font-extrabold">{error?.message ?? 'Trip not found'}</p>
            <p className="mt-1 text-sm text-muted">Ask the commuter to send you a new link if you still need to follow their trip.</p>
          </div>
        ) : (
          <>
            {error && !error.final && (
              <Notice tone="warn" className="mb-3">
                {error.message} Showing the last information received.
              </Notice>
            )}
            <Notice tone="info" className="mb-3">
              <span className="flex gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  A RideDar commuter shared this trip{share.contactLabel ? ` with ${share.contactLabel}` : ''}. Read-only · expires {timeUntil(share.expiresAt, now)} ({formatTime(share.expiresAt)}).
                </span>
              </span>
            </Notice>
            {(share.fields.vehicleLocation || share.fields.myLocation) && (
              <MapView className="mb-3 h-64" markers={markers} lines={lines} followId={share.fields.vehicleLocation ? `jeep-${v.trip.id}` : undefined} fitKey={v.trip.id} ariaLabel="Shared trip map" />
            )}
            {share.fields.tripDetails && (
              <Card className="mb-3">
                <KeyValue label="Jeepney">{v.trip.vehicleId}</KeyValue>
                <KeyValue label="Plate number">{v.vehicle?.plateNumber || '—'}</KeyValue>
                <KeyValue label="Driver">{v.driver?.fullName ?? '—'}</KeyValue>
                <KeyValue label="Cooperative">{v.cooperative?.name ?? '—'}</KeyValue>
                <KeyValue label="Route">{v.route.name}</KeyValue>
                <KeyValue label="Direction">{directionShortLabel(v.route, v.trip.direction)}</KeyValue>
                <KeyValue label="Status">
                  <TripStatusPill status={v.status} direction={v.trip.direction} />
                </KeyValue>
              </Card>
            )}
            {share.fields.vehicleLocation && (
              <Card className="mb-3">
                <KeyValue label="Jeepney location updated">
                  <GpsBadge freshness={v.freshness} timestamp={v.location?.timestamp ?? null} now={now} simulated={v.location?.source === 'simulated'} />
                </KeyValue>
              </Card>
            )}
            {share.fields.eta && (
              <Card className="mb-3">
                <KeyValue label="Estimated arrival">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden />
                    {v.eta ? `~${v.eta.minutes} min (${formatTime(now + v.eta.minutes * 60_000)})` : 'Not available right now'}
                  </span>
                </KeyValue>
              </Card>
            )}
            {share.fields.myLocation && !share.commuterLocation && <p className="text-xs text-muted">The commuter has not shared a location update yet.</p>}
            <p className="mt-4 text-xs text-muted">Positions marked “Simulated GPS” are generated for system evaluation and are not real vehicle tracking.</p>
          </>
        )}
      </PageBody>
    </MobileShell>
  );
}
