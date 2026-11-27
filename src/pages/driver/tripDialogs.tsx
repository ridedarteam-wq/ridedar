import { useState } from 'react';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import type { GPSLocation, GpsSource, Route, RouteDirection, Trip } from '../../types';
import { Button, KeyValue, Modal, Notice } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useCurrentDriver } from '../../store/useStore';
import { GEO_MESSAGES, useCurrentPosition } from '../../hooks/useGeolocation';
import { api } from '../../services/api';
import { formatDuration, formatTime } from '../../lib/time';
import { destinationName, directionKindLabel, originName } from '../../lib/trips';

/** Start Trip Confirmation. Works for an already-activated trip or activates + starts in one step. */
export function StartTripDialog({
  open,
  onClose,
  route,
  vehicleId,
  direction,
  gpsMode,
  existingTrip,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  route: Route;
  vehicleId: string;
  direction: RouteDirection;
  gpsMode: GpsSource;
  existingTrip?: Trip;
  onStarted?: () => void;
}) {
  const driver = useCurrentDriver();
  const toast = useToast();
  const geo = useCurrentPosition();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!driver) return;
    setError('');
    setBusy(true);
    let firstFix: GPSLocation | null = null;
    if (gpsMode === 'device') {
      firstFix = await geo.request();
      if (!firstFix) {
        setBusy(false);
        setError(`${geo.status !== 'idle' && geo.status !== 'requesting' && geo.status !== 'granted' ? GEO_MESSAGES[geo.status] : 'Location unavailable.'} Allow location access for RideDar and try again.`);
        return;
      }
    }
    const res = existingTrip ? await api.driver.startTrip(existingTrip.id, gpsMode, firstFix) : await api.driver.createTrip(direction, true, gpsMode, firstFix);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    toast(`Trip started at ${formatTime(res.value.startedAt ?? Date.now())} · In Transit`, 'success');
    onStarted?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Start this trip?"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Not yet
          </Button>
          <Button size="sm" onClick={confirm} loading={busy} data-testid="confirm-start-trip">
            Confirm Start Trip
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[15px] font-extrabold">
        {originName(route, direction)} <ArrowRight className="size-4" aria-hidden /> {destinationName(route, direction)}
      </div>
      <KeyValue label="Jeepney">{vehicleId}</KeyValue>
      <KeyValue label="Route">{route.name}</KeyValue>
      <KeyValue label="Direction">{directionKindLabel(direction)}</KeyValue>
      <KeyValue label="Location updates">{gpsMode === 'device' ? 'This phone’s GPS' : 'Simulated GPS (evaluation)'}</KeyValue>
      <KeyValue label="Start time recorded">Now ({formatTime(Date.now())})</KeyValue>
      <p className="mt-3 text-xs text-muted">Your status becomes In Transit and commuters following this route can see your jeepney’s position.</p>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </Modal>
  );
}

/** End Trip Confirmation */
export function EndTripDialog({ open, onClose, trip, route, waitingCount, onEnded }: { open: boolean; onClose: () => void; trip: Trip; route: Route; waitingCount: number; onEnded?: () => void }) {
  const toast = useToast();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const res = await api.driver.endTrip(trip.id);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    toast(`Trip completed and saved. ${res.value.closedSignals ? `${res.value.closedSignals} waiting signal(s) closed.` : ''}`, 'success');
    onEnded?.();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="End this trip?"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Keep driving
          </Button>
          <Button variant="danger" size="sm" onClick={confirm} loading={busy} data-testid="confirm-end-trip">
            Confirm End Trip
          </Button>
        </>
      }
    >
      <KeyValue label="Jeepney">{trip.vehicleId}</KeyValue>
      <KeyValue label="Trip">
        {originName(route, trip.direction)} → {destinationName(route, trip.direction)}
      </KeyValue>
      <KeyValue label="Started">{trip.startedAt ? formatTime(trip.startedAt) : '—'}</KeyValue>
      <KeyValue label="Duration so far">{trip.startedAt ? formatDuration(Date.now() - trip.startedAt) : '—'}</KeyValue>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-ink-2">
        <li>The completion time is recorded and the trip is saved to your history.</li>
        <li>Location sharing for this trip stops.</li>
        <li>
          {waitingCount > 0 ? <strong>{waitingCount} active waiting signal(s)</strong> : 'Any waiting signals'} for this trip will be closed.
        </li>
        {trip.direction === 'inbound' && <li>Your arrival at LCC Terminal is reported to the administrator.</li>}
      </ul>
      <Notice tone="warn" className="mt-3">
        <span className="flex gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> Only end the trip when you are safely stopped.
        </span>
      </Notice>
      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </Modal>
  );
}
