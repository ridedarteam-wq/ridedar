/**
 * Interactive Mapbox GL JS map.
 *
 * - Exactly one map instance per mounted component; removed on unmount (safe under StrictMode).
 * - mapbox-gl is lazy-loaded so non-map screens stay light.
 * - Markers are DOM markers keyed by id and updated in place (no flicker / duplicate markers).
 * - All coordinates are [longitude, latitude].
 * - Popup content is built with textContent (no HTML injection).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MapboxMap, Marker, Popup } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Crosshair, Loader2, MapPinOff, WifiOff } from 'lucide-react';
import type { LngLat } from '../../types';
import { cx } from '../ui';

export const NAGA_CENTER: LngLat = [123.155, 13.585];
const TOKEN = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim() ?? '';
const STYLE = (import.meta.env.VITE_MAPBOX_STYLE as string | undefined)?.trim() || 'mapbox://styles/mapbox/streets-v12';

export const hasMapboxToken = () => TOKEN.length > 0;

export type MarkerKind = 'jeepney' | 'waiting' | 'me' | 'terminal' | 'stop';

export interface MapMarkerSpec {
  id: string;
  kind: MarkerKind;
  coordinates: LngLat;
  /** Short text rendered inside the marker (unit number, waiting count…). */
  label?: string;
  title: string;
  lines?: string[];
  variant?: 'self' | 'selected' | 'stale';
  onClick?: () => void;
}

export interface MapLineSpec {
  id: string;
  coordinates: LngLat[];
  color: string;
  /** Unverified (demonstration) lines are drawn dashed. */
  verified: boolean;
}

export interface MapFocusRequest {
  markerId: string;
  nonce: number;
}

interface Props {
  markers: MapMarkerSpec[];
  lines?: MapLineSpec[];
  /** Marker to keep centred (driver / selected jeepney). Panning the map pauses follow mode. */
  followId?: string;
  /** Changing this value re-fits the camera to all lines and markers. */
  fitKey?: string;
  focus?: MapFocusRequest | null;
  className?: string;
  ariaLabel: string;
}

const JEEP_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/><path d="M3 11h18"/><path d="M8 18v2"/><path d="M16 18v2"/></svg>';

function renderMarkerContent(el: HTMLElement, spec: MapMarkerSpec) {
  el.className = cx('rd-marker', `rd-marker-${spec.kind}`, spec.variant && `is-${spec.variant}`);
  el.setAttribute('aria-label', spec.title);
  el.title = spec.title;
  if (spec.kind === 'jeepney') {
    el.innerHTML = JEEP_SVG; // static, trusted markup
    if (spec.label) {
      const s = document.createElement('span');
      s.textContent = spec.label;
      el.appendChild(s);
    }
  } else if (spec.kind === 'waiting') {
    // Mapbox owns the marker element's `transform`, so the rotated pin shape lives on a child.
    el.textContent = '';
    const pin = document.createElement('span');
    pin.className = 'rd-pin';
    const s = document.createElement('span');
    s.textContent = spec.label ?? '1';
    pin.appendChild(s);
    el.appendChild(pin);
  } else if (spec.kind === 'terminal') {
    el.textContent = spec.label ?? 'LCC';
  } else {
    el.textContent = '';
  }
}

function popupContent(spec: MapMarkerSpec): HTMLElement {
  const root = document.createElement('div');
  const t = document.createElement('div');
  t.className = 'rd-popup-title';
  t.textContent = spec.title;
  root.appendChild(t);
  for (const line of spec.lines ?? []) {
    const l = document.createElement('div');
    l.className = 'rd-popup-line';
    l.textContent = line;
    root.appendChild(l);
  }
  return root;
}

const sig = (s: MapMarkerSpec) => [s.kind, s.label, s.title, s.variant, ...(s.lines ?? [])].join('|');

interface Entry {
  marker: Marker;
  popup: Popup;
  el: HTMLButtonElement;
  spec: MapMarkerSpec;
  sig: string;
}

type Status = 'loading' | 'ready' | 'error';

export function MapView(props: Props) {
  if (!TOKEN) return <MapTokenMissing {...props} />;
  return <MapboxCanvas {...props} />;
}

function MapboxCanvas({ markers, lines = [], followId, fitKey, focus, className, ariaLabel }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapboxMap | null>(null);
  const glRef = useRef<typeof import('mapbox-gl').default | null>(null);
  const entries = useRef(new Map<string, Entry>());
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [online, setOnline] = useState(() => navigator.onLine);
  const [following, setFollowing] = useState(true);
  const [retry, setRetry] = useState(0);
  const hasDemoLine = lines.some((l) => !l.verified);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Create / destroy the map.
  useEffect(() => {
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    const markerStore = entries.current;
    setStatus('loading');
    (async () => {
      let gl: typeof import('mapbox-gl').default;
      try {
        gl = (await import('mapbox-gl')).default;
      } catch {
        if (!cancelled) {
          setError('The map library could not be loaded. Check your internet connection.');
          setStatus('error');
        }
        return;
      }
      if (cancelled || !containerRef.current) return;
      glRef.current = gl;
      let map: MapboxMap;
      try {
        map = new gl.Map({
          container: containerRef.current,
          accessToken: TOKEN,
          style: STYLE,
          center: NAGA_CENTER,
          zoom: 11,
          attributionControl: true,
        });
      } catch (e) {
        console.error('[RideDar] Map init failed', e);
        setError('This device or browser cannot display the interactive map (WebGL unavailable).');
        setStatus('error');
        return;
      }
      mapRef.current = map;
      map.addControl(new gl.NavigationControl({ showCompass: true }), 'top-right');
      map.addControl(new gl.ScaleControl({ unit: 'metric' }), 'bottom-right');
      map.on('dragstart', () => setFollowing(false));
      map.on('error', (ev) => {
        const status = (ev.error as { status?: number } | undefined)?.status;
        console.warn('[RideDar] Mapbox error', ev.error);
        if (status === 401 || status === 403) {
          setError('Mapbox rejected the access token. Check VITE_MAPBOX_ACCESS_TOKEN in .env.local.');
          setStatus('error');
        }
      });
      map.on('load', () => {
        if (cancelled) return;
        map.addSource('rd-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({ id: 'rd-lines-casing', type: 'line', source: 'rd-lines', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.9 } });
        map.addLayer({ id: 'rd-lines-verified', type: 'line', source: 'rd-lines', filter: ['==', ['get', 'verified'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
        map.addLayer({ id: 'rd-lines-demo', type: 'line', source: 'rd-lines', filter: ['==', ['get', 'verified'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-dasharray': [1.5, 1.2] } });
        setStatus('ready');
      });
      ro = new ResizeObserver(() => map.resize());
      ro.observe(containerRef.current);
    })();
    return () => {
      cancelled = true;
      ro?.disconnect();
      markerStore.forEach((e) => e.marker.remove());
      markerStore.clear();
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [retry]);

  // Route lines.
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map) return;
    const src = map.getSource('rd-lines') as import('mapbox-gl').GeoJSONSource | undefined;
    src?.setData({
      type: 'FeatureCollection',
      features: lines.map((l) => ({ type: 'Feature', properties: { id: l.id, color: l.color, verified: l.verified }, geometry: { type: 'LineString', coordinates: l.coordinates } })),
    });
  }, [lines, status]);

  // Markers (diffed by id).
  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;
    const store = entries.current;
    const seen = new Set<string>();
    for (const spec of markers) {
      seen.add(spec.id);
      const existing = store.get(spec.id);
      const s = sig(spec);
      if (existing) {
        existing.marker.setLngLat(spec.coordinates);
        existing.spec = spec;
        if (existing.sig !== s) {
          renderMarkerContent(existing.el, spec);
          existing.popup.setDOMContent(popupContent(spec));
          existing.sig = s;
        }
        continue;
      }
      const el = document.createElement('button');
      el.type = 'button';
      renderMarkerContent(el, spec);
      const popup = new gl.Popup({ offset: 20, closeButton: true, maxWidth: '260px' }).setDOMContent(popupContent(spec));
      const marker = new gl.Marker({ element: el, anchor: spec.kind === 'waiting' ? 'bottom' : 'center' }).setLngLat(spec.coordinates).setPopup(popup).addTo(map);
      const entry: Entry = { marker, popup, el, spec, sig: s };
      el.addEventListener('click', () => entry.spec.onClick?.());
      store.set(spec.id, entry);
    }
    for (const [id, e] of store) {
      if (!seen.has(id)) {
        e.marker.remove();
        store.delete(id);
      }
    }
  }, [markers, status]);

  // Fit camera to content when fitKey changes.
  const fitTargets = useMemo(() => [...lines.flatMap((l) => l.coordinates), ...markers.filter((m) => m.kind !== 'stop').map((m) => m.coordinates)], [lines, markers]);
  const fitRef = useRef(fitTargets);
  fitRef.current = fitTargets;
  useEffect(() => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (status !== 'ready' || !map || !gl) return;
    fitAll(map, gl, fitRef.current);
  }, [fitKey, status]);

  // Follow mode.
  const followed = followId ? markers.find((m) => m.id === followId) : undefined;
  const fLng = followed?.coordinates[0];
  const fLat = followed?.coordinates[1];
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map || !following || fLng == null || fLat == null) return;
    map.easeTo({ center: [fLng, fLat], duration: 800 });
  }, [fLng, fLat, following, status]);

  // External focus (e.g. driver taps a notification).
  useEffect(() => {
    const map = mapRef.current;
    if (status !== 'ready' || !map || !focus) return;
    const e = entries.current.get(focus.markerId);
    if (!e) return;
    setFollowing(false);
    map.flyTo({ center: e.marker.getLngLat(), zoom: Math.max(map.getZoom(), 14), duration: 900 });
    if (!e.popup.isOpen()) e.marker.togglePopup();
  }, [focus, status]);

  const recenter = () => {
    const map = mapRef.current;
    const gl = glRef.current;
    if (!map || !gl) return;
    if (followed) {
      setFollowing(true);
      map.easeTo({ center: followed.coordinates, zoom: Math.max(map.getZoom(), 13.5), duration: 700 });
    } else fitAll(map, gl, fitRef.current);
  };

  return (
    <div className={cx('relative overflow-hidden rounded-2xl border border-slate-300 bg-slate-100', className)}>
      {/* mapbox-gl.css forces `position: relative` on the container, so size it explicitly. */}
      <div ref={containerRef} className="absolute inset-0 h-full w-full" style={{ position: 'absolute' }} role="region" aria-label={ariaLabel} />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-slate-100/80 text-sm font-semibold text-muted">
          <Loader2 className="size-5 animate-spin text-brand" aria-hidden /> Loading map…
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50 p-5 text-center">
          <MapPinOff className="size-8 text-red-500" aria-hidden />
          <p className="text-sm font-bold text-ink">Map unavailable</p>
          <p className="max-w-xs text-xs text-muted">{error}</p>
          <button type="button" className="mt-1 rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {!online && (
        <div className="absolute inset-x-2 top-2 z-10 flex items-center gap-2 rounded-lg bg-gray-900/90 px-3 py-2 text-xs font-semibold text-white">
          <WifiOff className="size-4 shrink-0" aria-hidden /> You are offline. Map tiles may not load; positions shown are the last known.
        </div>
      )}
      {status === 'ready' && (
        <button
          type="button"
          onClick={recenter}
          className={cx('absolute right-2.5 bottom-9 z-10 flex size-10 items-center justify-center rounded-xl bg-white shadow-md', following && followed ? 'text-brand' : 'text-ink')}
          aria-label={followed ? 'Recenter and follow vehicle' : 'Recenter map'}
          title={followed ? 'Recenter and follow' : 'Recenter'}
        >
          <Crosshair className="size-5" />
        </button>
      )}
      {hasDemoLine && status === 'ready' && (
        <div className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[70%] rounded-md bg-white/90 px-2 py-1 text-[10px] font-semibold text-ink-2 shadow">
          Dashed line = demonstration route, not a verified jeepney alignment
        </div>
      )}
    </div>
  );
}

function fitAll(map: MapboxMap, gl: typeof import('mapbox-gl').default, points: LngLat[]) {
  if (points.length === 0) return;
  if (points.length === 1) {
    map.easeTo({ center: points[0], zoom: 14, duration: 0 });
    return;
  }
  const b = new gl.LngLatBounds(points[0], points[0]);
  for (const p of points) b.extend(p);
  map.fitBounds(b, { padding: 48, maxZoom: 15, duration: 0 });
}

/** Shown instead of a blank map when VITE_MAPBOX_ACCESS_TOKEN is missing. */
function MapTokenMissing({ markers, className }: Props) {
  const items = markers.filter((m) => m.kind !== 'stop');
  return (
    <div className={cx('flex flex-col overflow-hidden rounded-2xl border border-amber-300 bg-amber-50', className)} role="region" aria-label="Map setup required">
      <div className="p-4">
        <p className="flex items-center gap-2 text-sm font-extrabold text-amber-900">
          <MapPinOff className="size-4" aria-hidden /> Mapbox token not configured
        </p>
        <p className="mt-1 text-xs leading-relaxed text-amber-900/90">
          Copy <code className="rounded bg-white px-1">.env.example</code> to <code className="rounded bg-white px-1">.env.local</code>, set <code className="rounded bg-white px-1">VITE_MAPBOX_ACCESS_TOKEN</code> to your public token (pk.…), then restart <code className="rounded bg-white px-1">npm run dev</code>.
        </p>
      </div>
      {items.length > 0 && (
        <ul tabIndex={0} className="min-h-0 flex-1 overflow-y-auto border-t border-amber-200 bg-white/70 px-4 py-2 text-xs" aria-label="Map items (text view)">
          {items.map((m) => (
            <li key={m.id} className="py-1">
              <button type="button" className="text-left font-semibold text-ink hover:underline disabled:no-underline" onClick={m.onClick} disabled={!m.onClick}>
                {m.title}
              </button>
              <span className="text-muted">
                {' '}
                · {m.coordinates[1].toFixed(4)}, {m.coordinates[0].toFixed(4)}
                {m.lines?.length ? ` · ${m.lines[0]}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
