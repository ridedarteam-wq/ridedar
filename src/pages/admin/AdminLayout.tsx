import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Bell, Building2, BusFront, ChevronRight, FileBarChart, History, LayoutDashboard, Lock, LogOut, Menu, Radio, Route as RouteIcon, Search, Settings, ShieldAlert, UserRound, X } from 'lucide-react';
import { RequireRole } from '../../components/layout/guards';
import { ConnectionBanner } from '../../components/layout/MobileShell';
import { LoginForm } from '../../components/auth/LoginForm';
import { Logo, Pill, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useCurrentUser, useDb, useStore } from '../../store/useStore';

/**
 * The sidebar sections of the Figma Admin Panel, grouped for scanning, plus Operators and Search
 * records (accountability records added for the LCC Terminal's complaint/incident follow-up).
 */
export const ADMIN_NAV = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { to: '/admin/jeepneys', label: 'Jeepneys', icon: BusFront, group: 'Operations' },
  { to: '/admin/active-trips', label: 'Active Trips', icon: Radio, group: 'Operations' },
  { to: '/admin/routes', label: 'Routes', icon: RouteIcon, group: 'Operations' },
  { to: '/admin/drivers', label: 'Drivers', icon: UserRound, group: 'Operations' },
  { to: '/admin/operators', label: 'Operators', icon: Building2, group: 'Operations' },
  { to: '/admin/trip-history', label: 'Trip History', icon: History, group: 'Records' },
  { to: '/admin/violations', label: 'Violations', icon: ShieldAlert, group: 'Records' },
  { to: '/admin/reports', label: 'Reports', icon: FileBarChart, group: 'Records' },
  { to: '/admin/search', label: 'Search Records', icon: Search, group: 'Records' },
  { to: '/admin/notifications', label: 'Notifications', icon: Bell, group: 'System' },
  { to: '/admin/settings', label: 'Settings', icon: Settings, group: 'System' },
] as const;

/** Administrator sign-in: a desktop page, separate from the public commuter site. */
export function AdminLoginPage() {
  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[1fr_minmax(440px,0.85fr)]">
      <aside className="relative hidden overflow-hidden bg-brand p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_80%_10%,rgba(255,230,0,0.2),transparent_40%)]" aria-hidden />
        <div className="relative flex items-center gap-3">
          <Logo size={48} />
          <div>
            <p className="text-2xl font-extrabold">RideDar</p>
            <p className="text-sm text-white">LCC Terminal Administration</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-extrabold">
            Monitor every trip from <span className="text-accent">LCC Transport Terminal</span>.
          </h2>
          <ul className="mt-6 space-y-3 text-white">
            {['Live active trips and actual LCC arrivals', 'Driver accounts, jeepneys and route services', 'Trip history, violations and reports'].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="size-2 rounded-full bg-accent" aria-hidden /> {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white">Authorised LCC Terminal personnel only.</p>
      </aside>
      <main className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo size={44} />
            <div>
              <p className="text-xl font-extrabold text-brand">RideDar</p>
              <p className="text-xs font-semibold text-muted">LCC Terminal Administration</p>
            </div>
          </div>
          <h1 className="text-2xl font-extrabold text-ink">Administrator sign in</h1>
          <p className="mt-1 mb-6 text-sm text-ink-2">Use the administrator account provisioned for the LCC Transport Terminal.</p>
          <LoginForm role="admin" idLabel="Username" idPlaceholder="Administrator username" />
          <p className="mt-6 flex items-start gap-2 rounded-xl border border-line bg-white p-3 text-xs text-muted">
            <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Sign-in attempts are recorded. Repeated failures temporarily lock the account.
          </p>
          <p className="mt-4 text-center text-xs text-muted">
            Are you a driver?{' '}
            <Link to="/driver/login" className="font-bold text-brand hover:underline">
              Driver sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const db = useDb();
  const user = useCurrentUser();
  const signOut = useStore((s) => s.signOut);
  const navigate = useNavigate();
  const toast = useToast();
  const unread = db.adminNotifications.filter((n) => !n.read).length;
  const groups = [...new Set(ADMIN_NAV.map((n) => n.group))];
  return (
    <div className="flex h-full flex-col border-r border-line bg-white">
      <div className="flex items-center gap-3 border-b border-line px-5 py-5">
        <Logo size={40} />
        <div className="min-w-0">
          <strong className="block text-lg leading-tight font-extrabold text-brand">RideDar</strong>
          <small className="block text-xs font-semibold text-muted">LCC Terminal Administration</small>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Administrator">
        {groups.map((g) => (
          <div key={g} className="mb-3">
            <p className="px-3 pb-1.5 text-[11px] font-bold tracking-wider text-muted uppercase">{g}</p>
            {ADMIN_NAV.filter((n) => n.group === g).map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                
                onClick={onNavigate}
                className={({ isActive }) =>
                  cx(
                    'relative mb-0.5 flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-brand text-white shadow-[0_6px_14px_-6px_rgba(0,105,217,0.6)] before:absolute before:top-2.5 before:bottom-2.5 before:left-1 before:w-1 before:rounded-full before:bg-accent'
                      : 'text-ink-2 hover:bg-brand-subtle hover:text-brand',
                  )
                }
              >
                <Icon className="size-[18px] shrink-0" aria-hidden />
                <span className="flex-1">{label}</span>
                {label === 'Notifications' && unread > 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-ink" aria-label={`${unread} unread`}>
                    {unread}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-3 rounded-xl bg-paper px-3 py-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-extrabold text-white" aria-hidden>
            {(user?.fullName ?? 'A').split(' ').map((p) => p[0]).slice(0, 2).join('')}
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[13px]">{user?.fullName}</strong>
            <span className="block truncate text-[11px] text-muted">@{user?.login} · Administrator</span>
          </span>
          <button
            type="button"
            className="flex size-9 items-center justify-center rounded-lg text-red-700 hover:bg-red-50"
            aria-label="Log out"
            title="Log out"
            onClick={async () => {
              await signOut('admin');
              toast('Administrator logged out.', 'info');
              navigate('/admin/login', { replace: true });
            }}
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Quick record lookup from any admin page (plate, unit, driver, operator or cooperative). */
function HeaderSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  return (
    <form
      role="search"
      aria-label="Search records"
      className="hidden md:block"
      onSubmit={(e) => {
        e.preventDefault();
        if (q.trim()) navigate(`/admin/search?q=${encodeURIComponent(q.trim())}`);
      }}
    >
      <label className="relative block">
        <span className="sr-only">Search plate, unit, driver, operator or cooperative</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search plate, unit, driver, operator…"
          className="h-10 w-64 rounded-xl border border-line bg-paper pr-3 pl-9 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-3 focus:ring-brand/15 lg:w-72"
          data-testid="header-search"
        />
      </label>
    </form>
  );
}

function LiveIndicator() {
  const connection = useStore((s) => s.connection);
  return connection === 'live' ? (
    <Pill tone="green" pulse>
      Live
    </Pill>
  ) : connection === 'connecting' ? (
    <Pill tone="gray">Connecting…</Pill>
  ) : (
    <Pill tone="orange">{connection === 'offline' ? 'Offline' : 'Reconnecting…'}</Pill>
  );
}

export function AdminLayout() {
  const location = useLocation();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [location.pathname]);
  const current = [...ADMIN_NAV].reverse().find((n) => location.pathname === n.to || location.pathname.startsWith(`${n.to}/`)) ?? ADMIN_NAV[0];

  return (
    <RequireRole role="admin">
      <div className="grid min-h-dvh bg-paper lg:grid-cols-[264px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh lg:block">
          <Sidebar />
        </aside>
        {drawer && (
          <div className="fixed inset-0 z-[1300] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} />
            <div className="absolute inset-y-0 left-0 w-[272px] max-w-[85vw]">
              <Sidebar onNavigate={() => setDrawer(false)} />
              <button type="button" className="absolute top-3 -right-12 flex size-10 items-center justify-center rounded-lg bg-white text-ink" onClick={() => setDrawer(false)} aria-label="Close navigation">
                <X className="size-5" />
              </button>
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-col">
          <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
            <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-7">
              <div className="flex min-w-0 items-center gap-2">
                <button type="button" className="flex size-11 items-center justify-center rounded-lg hover:bg-gray-100 lg:hidden" onClick={() => setDrawer(true)} aria-label="Open navigation">
                  <Menu className="size-5" />
                </button>
                <div className="min-w-0">
                  <p className="hidden items-center gap-1 text-xs font-semibold text-muted sm:flex">
                    Administration <ChevronRight className="size-3" aria-hidden /> {current.group}
                  </p>
                  <h1 className="truncate text-lg leading-tight font-extrabold">{current.label}</h1>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <HeaderSearch />
                <span className="hidden text-xs text-muted xl:inline">{new Date().toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric' })}</span>
                <LiveIndicator />
              </div>
            </div>
            <ConnectionBanner />
          </header>
          <main className="min-w-0 flex-1 p-4 sm:p-7">
            <Outlet />
          </main>
        </div>
      </div>
    </RequireRole>
  );
}

/* ------------------------------------------------------------------ */
/* Shared admin building blocks                                         */
/* ------------------------------------------------------------------ */

export function AdminSection({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-7">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-ink">{title}</h2>
          {description && <p className="text-[13px] text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Metric({ value, label, hint, icon, accent }: { value: ReactNode; label: string; hint?: string; icon?: ReactNode; accent?: boolean }) {
  return (
    <div className={cx('flex items-start gap-3 rounded-2xl border bg-white p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)]', accent ? 'border-accent ring-1 ring-accent/60' : 'border-line')}>
      {icon && <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-light text-brand">{icon}</span>}
      <div className="min-w-0">
        <span className="block text-xs leading-snug font-semibold text-muted">{label}</span>
        <strong className="mt-0.5 block text-[26px] leading-tight font-extrabold text-ink tabular-nums">{value}</strong>
        {hint && <span className="block text-[11px] text-muted">{hint}</span>}
      </div>
    </div>
  );
}

/** Horizontally scrollable table container (the page itself never overflows). */
export function TableWrap({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-[0_1px_3px_rgba(16,24,40,0.05)]" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full min-w-[720px] border-collapse text-left text-[13px] [&_tbody_tr]:border-b [&_tbody_tr]:border-slate-100 [&_tbody_tr:hover]:bg-slate-50/60 [&_tbody_tr:last-child]:border-0 [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_th]:text-xs [&_th]:font-bold [&_th]:whitespace-nowrap [&_th]:text-muted [&_thead_tr]:border-b [&_thead_tr]:border-line [&_thead_tr]:bg-slate-50">
        {children}
      </table>
    </div>
  );
}

/** Filter bar: an even grid of controls, with optional actions aligned to the last row. */
export function Filters({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 grid grid-cols-1 items-end gap-x-3 rounded-2xl border border-line bg-white px-4 pt-4 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6" role="group" aria-label="Filters">
      {children}
      {actions && <div className="col-span-full mb-4 flex flex-wrap items-center justify-end gap-2 lg:col-span-1 lg:flex-nowrap [&>*]:h-[50px]">{actions}</div>}
    </div>
  );
}
