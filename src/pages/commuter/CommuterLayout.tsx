import { Outlet } from 'react-router-dom';
import { Bell, Home, Route as RouteIcon, UserRound } from 'lucide-react';
import { BottomNav, MobileShell } from '../../components/layout/MobileShell';
import { RequireRole } from '../../components/layout/guards';
import { WaitingBar } from '../../components/commuter/WaitingBar';
import { useCurrentUser, useDb } from '../../store/useStore';

export function CommuterLayout() {
  const db = useDb();
  const user = useCurrentUser();
  const unread = user ? db.userNotifications.filter((n) => n.userId === user.id && !n.read).length : 0;
  return (
    <RequireRole role="commuter">
      <MobileShell
        dock={<WaitingBar />}
        nav={
          <BottomNav
            items={[
              { to: '/app/home', label: 'Home', icon: <Home className="size-5" />, end: true },
              { to: '/app/routes', label: 'Routes', icon: <RouteIcon className="size-5" /> },
              { to: '/app/notifications', label: 'Updates', icon: <Bell className="size-5" />, badge: unread },
              { to: '/app/profile', label: 'Profile', icon: <UserRound className="size-5" /> },
            ]}
          />
        }
      >
        <Outlet />
      </MobileShell>
    </RequireRole>
  );
}
