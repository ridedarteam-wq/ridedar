import { useRef } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { BellRing, History, Home, KeyRound, LogOut, Map as MapIcon, MapPin, UserRound } from 'lucide-react';
import { BlueHeader, BottomNav, MobileShell, PageBody } from '../../components/layout/MobileShell';
import { RequireRole } from '../../components/layout/guards';
import { ChangePasswordForm } from '../../components/auth/LoginForm';
import { Button, Notice } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useCurrentDriver, useCurrentUser, useDb, useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { useWatchPosition } from '../../hooks/useGeolocation';
import { activeSignalsForTrip, driverOpenTrip } from '../../services/rules';
import { api } from '../../services/api';
import { formatTime, timeAgo } from '../../lib/time';

/** Streams this device's GPS to the server for the driver's active trip (only when the driver chose device GPS). */
function DeviceGpsReporter() {
  const db = useDb();
  const driver = useCurrentDriver();
  const trip = driver ? driverOpenTrip(db, driver.id) : undefined;
  const lastWrite = useRef(0);
  useWatchPosition(trip?.gpsMode === 'device', (loc) => {
    if (!trip || Date.now() - lastWrite.current < 4000) return;
    lastWrite.current = Date.now();
    void api.driver.sendLocation(trip.id, loc);
  });
  return null;
}

/** "Commuter Waiting Nearby" alert: only for waiting signals on THIS driver's trip. */
function WaitingAlertBanner() {
  const db = useDb();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const now = useNow(5000);
  const pending = db.userNotifications
    .filter((n) => n.userId === user?.id && n.kind === 'waiting_signal' && !n.read)
    .filter((n) => db.waitingSignals.some((w) => w.id === n.waitingSignalId && w.status === 'active' && w.expiresAt > now))
    .sort((a, b) => b.createdAt - a.createdAt);
  const n = pending[0];
  if (!n) return null;
  const open = () => {
    void api.driver.markRead(pending.map((p) => p.id));
    navigate(`/driver/trip?focus=${n.waitingSignalId}`);
  };
  return (
    <div role="alert" className="sticky top-0 z-30 border-b border-amber-300 bg-accent px-4 py-3 text-ink shadow-md" data-testid="driver-waiting-alert">
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 size-6 shrink-0 text-brand motion-safe:animate-bounce" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-extrabold text-brand-dark">
            {n.title}
            {pending.length > 1 ? ` (+${pending.length - 1} more)` : ''}
          </p>
          <p className="text-[13px] leading-snug">{n.body}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-2">
            <MapPin className="size-3" aria-hidden /> Sent {formatTime(n.createdAt)} · {timeAgo(n.createdAt, now)}
          </p>
        </div>
      </div>
      <Button size="sm" className="mt-2 w-full !min-h-11" onClick={open} data-testid="driver-alert-view-map">
        <MapIcon className="size-4" aria-hidden /> View on Map
      </Button>
    </div>
  );
}

/** Temporary passwords issued by the administrator must be replaced before using the console. */
function ForcedPasswordChange() {
  const signOut = useStore((s) => s.signOut);
  const refresh = useStore((s) => s.refresh);
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <MobileShell>
      <BlueHeader eyebrow="RideDar Driver" title="Set your password" />
      <PageBody>
        <Notice tone="info" className="mb-4" title="One more step">
          <span className="flex gap-2">
            <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden /> You signed in with a temporary password from the LCC Terminal Administrator. Choose your own password to continue.
          </span>
        </Notice>
        <ChangePasswordForm role="driver" submitLabel="Save and continue" onDone={refresh} />
        <Button
          variant="ghost"
          block
          className="mt-4 !text-red-700"
          onClick={async () => {
            await signOut('driver');
            toast('Signed out.', 'info');
            navigate('/driver/login', { replace: true });
          }}
        >
          <LogOut className="size-4" aria-hidden /> Sign out
        </Button>
      </PageBody>
    </MobileShell>
  );
}

function DriverShell() {
  const db = useDb();
  const user = useCurrentUser();
  const driver = useCurrentDriver();
  const now = useNow(5000);
  if (user?.mustChangePassword) return <ForcedPasswordChange />;
  const trip = driver ? driverOpenTrip(db, driver.id) : undefined;
  const waiting = trip ? activeSignalsForTrip(db, trip.id, now).length : 0;
  return (
    <MobileShell
      nav={
        <BottomNav
          items={[
            { to: '/driver/dashboard', label: 'Home', icon: <Home className="size-5" />, end: true },
            { to: '/driver/trip', label: 'Trip', icon: <MapIcon className="size-5" />, badge: waiting },
            { to: '/driver/history', label: 'History', icon: <History className="size-5" /> },
            { to: '/driver/profile', label: 'Profile', icon: <UserRound className="size-5" /> },
          ]}
        />
      }
    >
      <WaitingAlertBanner />
      <DeviceGpsReporter />
      <Outlet />
    </MobileShell>
  );
}

export function DriverLayout() {
  return (
    <RequireRole role="driver">
      <DriverShell />
    </RequireRole>
  );
}
