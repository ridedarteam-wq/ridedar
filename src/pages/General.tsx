import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, ArrowRight, BellRing, BusFront, Clock, EyeOff, HandMetal, Link2, MapPin, Navigation, Route as RouteIcon, ShieldCheck } from 'lucide-react';
import { LinkButton, Logo, cx } from '../components/ui';
import { api, type RouteOverview } from '../services/api';
import type { SafeUser } from '../types';

/**
 * Public landing page, written for commuters. Staff sign-in pages (/staff/login, /admin/login) are
 * deliberately not linked here; hiding them is not security, the server enforces roles.
 */
export function LandingPage() {
  const [routes, setRoutes] = useState<RouteOverview[] | null>(null);
  const [routesError, setRoutesError] = useState(false);
  const [me, setMe] = useState<SafeUser | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await api.public.overview();
      if (!alive) return;
      if (r.ok) {
        setRoutes(r.value);
        setRoutesError(false);
      } else setRoutesError(true);
    };
    void load();
    const id = window.setInterval(load, 30_000);
    void api.auth.status('commuter').then((r) => alive && r.ok && setMe(r.value.user));
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const totalActive = routes?.reduce((s, r) => s + r.outboundActive + r.inboundActive, 0);

  return (
    <div className="min-h-dvh bg-paper text-ink">
      {/* Top bar */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5" aria-label="RideDar home">
            <Logo size={36} />
            <span className="text-xl font-extrabold tracking-tight text-brand">RideDar</span>
          </Link>
          <nav className="flex items-center gap-1.5 sm:gap-2" aria-label="Account">
            {me ? (
              <LinkButton to="/app/home" size="sm">
                Open RideDar <ArrowRight className="size-4" aria-hidden />
              </LinkButton>
            ) : (
              <>
                <LinkButton to="/login" size="sm" variant="ghost">
                  Log In
                </LinkButton>
                <LinkButton to="/register" size="sm">
                  Get Started
                </LinkButton>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-brand text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_15%,rgba(255,230,0,0.18),transparent_45%),radial-gradient(circle_at_10%_90%,rgba(255,255,255,0.10),transparent_40%)]" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-xs font-semibold text-white/95 ring-1 ring-white/20">
              <MapPin className="size-3.5 text-accent" aria-hidden /> LCC Transport Terminal · Naga City
            </p>
            <h1 className="mt-5 text-5xl font-extrabold tracking-tight sm:text-6xl">RideDar</h1>
            <p className="mt-2 text-2xl font-bold text-accent sm:text-3xl">Your journey, made easier.</p>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-white sm:text-lg">
              Stay informed about jeepney availability, monitor active trips, and find transportation information for routes served by LCC Transport Terminal, Naga City.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {me ? (
                <LinkButton to="/app/home" variant="accent" className="sm:min-w-48">
                  Continue as {me.fullName.split(' ')[0]} <ArrowRight className="size-5" aria-hidden />
                </LinkButton>
              ) : (
                <>
                  <LinkButton to="/register" variant="accent" className="sm:min-w-44">
                    Get Started <ArrowRight className="size-5" aria-hidden />
                  </LinkButton>
                  <LinkButton to="/login" variant="outline" className="border-white/70 !bg-transparent !text-white hover:!bg-white/10 sm:min-w-36">
                    Log In
                  </LinkButton>
                </>
              )}
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-white">
              <ShieldCheck className="size-4 shrink-0" aria-hidden /> Free for commuters. Your location is shared only when you choose.
            </p>
          </div>
          <HeroPreview routes={routes} totalActive={totalActive} />
        </div>
      </section>

      {/* Corridors */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" aria-labelledby="routes-heading">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="routes-heading" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Four routes from LCC Terminal
            </h2>
            <p className="mt-1 text-ink-2">Each route runs separately between its municipality and Naga City.</p>
          </div>
          {routes && (
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-2" aria-live="polite">
              <span className="pulse-dot" aria-hidden /> {totalActive} jeepney{totalActive === 1 ? '' : 's'} active now
            </p>
          )}
        </div>
        {routesError && !routes ? (
          <p className="rounded-xl border border-line bg-white p-5 text-sm text-muted">Live route status is unavailable right now. Please try again shortly.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(routes ?? PLACEHOLDER).map((r) => (
              <li key={r.id} className="flex flex-col rounded-2xl border border-line bg-white p-5 shadow-[0_1px_4px_rgba(0,0,0,0.04)]">
                <span className="flex size-11 items-center justify-center rounded-xl text-white" style={{ background: r.color }} aria-hidden>
                  <RouteIcon className="size-5" />
                </span>
                <h3 className="mt-4 text-lg font-extrabold">{r.municipality}</h3>
                <p className="flex items-center gap-1.5 text-sm text-ink-2">
                  Naga City <ArrowLeftRight className="size-3.5" aria-label="to and from" /> {r.municipality}
                </p>
                <p className="mt-1 text-xs text-muted">{r.cooperativeName}</p>
                <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-brand-subtle px-2 py-2">
                    <strong className={cx('block text-lg', routes ? 'text-brand' : 'text-transparent')}>{r.outboundActive}</strong>
                    <span className="text-ink-2">Outbound</span>
                  </div>
                  <div className="rounded-lg bg-brand-subtle px-2 py-2">
                    <strong className={cx('block text-lg', routes ? 'text-brand' : 'text-transparent')}>{r.inboundActive}</strong>
                    <span className="text-ink-2">Inbound</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* How it works */}
      <section className="border-y border-line bg-white" aria-labelledby="how-heading">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="how-heading" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            How RideDar works
          </h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl bg-paper p-5">
                <span className="flex size-10 items-center justify-center rounded-full bg-brand text-sm font-extrabold text-white" aria-hidden>
                  {i + 1}
                </span>
                <h3 className="mt-4 flex items-center gap-2 font-extrabold">
                  <s.icon className="size-4 text-brand" aria-hidden /> {s.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Privacy */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading" className="text-2xl font-extrabold tracking-tight sm:text-3xl">
          Your privacy comes first
        </h2>
        <ul className="mt-6 grid gap-4 md:grid-cols-3">
          {PRIVACY.map((p) => (
            <li key={p.title} className="flex gap-3 rounded-2xl border border-line bg-white p-5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-light text-brand">
                <p.icon className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="font-extrabold">{p.title}</h3>
                <p className="mt-1 text-sm text-ink-2">{p.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* CTA */}
      {!me && (
        <section className="mx-auto max-w-6xl px-4 pb-14 sm:px-6">
          <div className="flex flex-col items-start justify-between gap-5 rounded-3xl bg-brand px-6 py-8 text-white sm:flex-row sm:items-center sm:px-10">
            <div>
              <h2 className="text-2xl font-extrabold">Ready to ride?</h2>
              <p className="mt-1 text-white">Create a free commuter account in under a minute.</p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <LinkButton to="/register" variant="accent">
                Get Started
              </LinkButton>
              <LinkButton to="/login" variant="outline" className="border-white/70 !bg-transparent !text-white hover:!bg-white/10">
                Log In
              </LinkButton>
            </div>
          </div>
        </section>
      )}

      <footer className="border-t border-line bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="flex items-center gap-2">
            <Logo size={28} />
            <span>
              <strong className="text-ink">RideDar</strong> · Jeepney trip monitoring and commuter information for LCC Transport Terminal, Naga City
            </span>
          </span>
          <span>© {new Date().getFullYear()} RideDar</span>
        </div>
      </footer>
    </div>
  );
}

const PLACEHOLDER: RouteOverview[] = [
  { id: 'p1', name: '', municipality: 'San Fernando', color: '#0069D9', cooperativeName: '', outboundActive: 0, inboundActive: 0 },
  { id: 'p2', name: '', municipality: 'Minalabac', color: '#7C3AED', cooperativeName: '', outboundActive: 0, inboundActive: 0 },
  { id: 'p3', name: '', municipality: 'Pamplona', color: '#059669', cooperativeName: '', outboundActive: 0, inboundActive: 0 },
  { id: 'p4', name: '', municipality: 'Pasacao', color: '#D97706', cooperativeName: '', outboundActive: 0, inboundActive: 0 },
];

const STEPS = [
  { icon: RouteIcon, title: 'Choose your route', body: 'Pick one of the four routes served from LCC Transport Terminal.' },
  { icon: ArrowLeftRight, title: 'Pick a direction', body: 'Outbound leaves LCC for the municipality. Inbound heads back to Naga City.' },
  { icon: Navigation, title: 'Track a jeepney', body: 'See active jeepneys, when their location was last updated, and an ETA when it is reliable.' },
  { icon: HandMetal, title: 'Tap “I’m Waiting”', body: 'The driver of that jeepney sees your waiting pin. It is not a reservation and does not guarantee pickup.' },
];

const PRIVACY = [
  { icon: EyeOff, title: 'Location only when you choose', body: 'RideDar asks for your location only when you tap “I’m Waiting” or share a trip.' },
  { icon: BellRing, title: 'Only that jeepney’s driver', body: 'Your waiting pin goes to the driver of the jeepney you selected, never to other drivers. Your name is not shown.' },
  { icon: Link2, title: 'Sharing that expires', body: 'Trip Companion links are read-only, expire automatically and can be stopped at any time.' },
];

/** Live mini-preview of jeepney activity (desktop only). */
function HeroPreview({ routes, totalActive }: { routes: RouteOverview[] | null; totalActive: number | undefined }) {
  return (
    <div className="hidden justify-center lg:flex" aria-hidden>
      <div className="w-[300px] rounded-[40px] border-[9px] border-[#0f172a] bg-paper shadow-[0_30px_60px_-20px_rgba(0,0,0,0.5)]">
        <div className="rounded-t-[30px] bg-brand px-5 pt-6 pb-4 text-white">
          <p className="text-[11px] text-white">LCC Transport Terminal</p>
          <p className="text-lg font-extrabold">Active jeepneys</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-white">
            <span className="pulse-dot" /> {totalActive ?? '–'} on the road now
          </p>
        </div>
        <ul className="space-y-2.5 p-4 text-ink">
          {(routes ?? PLACEHOLDER).map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl border border-line bg-white p-3">
              <span className="flex size-9 items-center justify-center rounded-lg text-white" style={{ background: r.color }}>
                <BusFront className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <strong className="block text-sm">{r.municipality}</strong>
                <span className="text-[11px] text-muted">
                  {r.outboundActive} outbound · {r.inboundActive} inbound
                </span>
              </span>
              <Clock className="size-4 text-muted" />
            </li>
          ))}
        </ul>
        <div className="px-4 pb-6">
          <div className="flex items-center justify-center gap-2 rounded-xl bg-accent py-3 text-sm font-extrabold text-brand">
            <HandMetal className="size-4" /> I’m Waiting
          </div>
        </div>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-paper p-8 text-center">
      <Logo size={64} />
      <h1 className="mt-5 text-2xl font-extrabold">Page not found</h1>
      <p className="mt-2 text-sm text-muted">The page you opened does not exist or has moved.</p>
      <LinkButton to="/" className="mt-6">
        Go to RideDar home
      </LinkButton>
    </div>
  );
}
