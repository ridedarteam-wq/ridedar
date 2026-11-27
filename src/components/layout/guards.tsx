import { useEffect, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { CloudOff } from 'lucide-react';
import type { Role } from '../../types';
import { useStore } from '../../store/useStore';
import { Button, Spinner } from '../ui';

export const LOGIN_PATH: Record<Role, string> = {
  commuter: '/login',
  driver: '/driver/login',
  admin: '/admin/login',
};

export const HOME_PATH: Record<Role, string> = {
  commuter: '/app/home',
  driver: '/driver/dashboard',
  admin: '/admin/dashboard',
};

/** Every page of a role's area starts with this prefix. */
export const AREA_PREFIX: Record<Role, string> = {
  commuter: '/app/',
  driver: '/driver/',
  admin: '/admin/',
};

/** Where each role lands after logging out. */
export const SIGNED_OUT_PATH: Record<Role, string> = {
  commuter: '/',
  driver: '/driver/login',
  admin: '/admin/login',
};

/**
 * Renders children only once the SERVER has confirmed an active session for `role`.
 * This guard only decides what to display: every API call is authorised again on the server.
 */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const portal = useStore((s) => s.portal);
  const status = useStore((s) => s.status);
  const user = useStore((s) => s.user);
  const loadError = useStore((s) => s.loadError);
  const enterPortal = useStore((s) => s.enterPortal);
  const location = useLocation();

  useEffect(() => enterPortal(role), [role, enterPortal]);

  if (portal === role && status === 'signed_out') {
    return <Navigate to={LOGIN_PATH[role]} replace state={{ from: location.pathname + location.search }} />;
  }
  if (portal === role && status === 'error') {
    return (
      <div className="flex min-h-[60dvh] flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <CloudOff className="size-10 text-muted" aria-hidden />
        <p className="text-lg font-extrabold">Can’t connect to RideDar</p>
        <p className="max-w-xs text-sm text-muted">{loadError}</p>
        <Button onClick={() => window.location.reload()}>Try again</Button>
      </div>
    );
  }
  if (portal !== role || status !== 'ready' || !user || user.role !== role) {
    return (
      <div className="flex min-h-[60dvh] flex-1 items-center justify-center">
        <Spinner label="Loading your account…" />
      </div>
    );
  }
  return <>{children}</>;
}
