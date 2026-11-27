import { useCallback, useEffect, useRef, useState } from 'react';
import type { GPSLocation } from '../types';

export type GeoStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported';

export const GEO_MESSAGES: Record<Exclude<GeoStatus, 'idle' | 'requesting' | 'granted'>, string> = {
  denied: 'Location permission was denied. Enable location access for this site in your browser settings, then try again.',
  unavailable: 'Your device could not determine its location. Check that location services are on.',
  timeout: 'Getting your location took too long. Move to an open area and try again.',
  insecure: 'Location requires a secure connection (HTTPS or localhost).',
  unsupported: 'This browser does not support location services.',
};

function toLocation(p: GeolocationPosition): GPSLocation {
  return {
    coordinates: [p.coords.longitude, p.coords.latitude],
    accuracy: p.coords.accuracy,
    timestamp: p.timestamp || Date.now(),
    source: 'device',
  };
}

function preflight(): GeoStatus | null {
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'insecure';
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return 'unsupported';
  return null;
}

function errorStatus(err: GeolocationPositionError): GeoStatus {
  if (err.code === err.PERMISSION_DENIED) return 'denied';
  if (err.code === err.TIMEOUT) return 'timeout';
  return 'unavailable';
}

/** One-shot location request. Only call `request()` from a user action (explicit permission). */
export function useCurrentPosition() {
  const [status, setStatus] = useState<GeoStatus>('idle');
  const [location, setLocation] = useState<GPSLocation | null>(null);

  const request = useCallback((): Promise<GPSLocation | null> => {
    const pre = preflight();
    if (pre) {
      setStatus(pre);
      return Promise.resolve(null);
    }
    setStatus('requesting');
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const loc = toLocation(p);
          setLocation(loc);
          setStatus('granted');
          resolve(loc);
        },
        (err) => {
          setStatus(errorStatus(err));
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
      );
    });
  }, []);

  return { status, location, request, setLocation, setStatus };
}

/** Continuous watch while `enabled` (driver device GPS). Cleans up on unmount / disable. */
export function useWatchPosition(enabled: boolean, onLocation: (loc: GPSLocation) => void) {
  const [status, setStatus] = useState<GeoStatus>('idle');
  const cb = useRef(onLocation);
  cb.current = onLocation;

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }
    const pre = preflight();
    if (pre) {
      setStatus(pre);
      return;
    }
    setStatus('requesting');
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setStatus('granted');
        cb.current(toLocation(p));
      },
      (err) => setStatus(errorStatus(err)),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [enabled]);

  return status;
}
