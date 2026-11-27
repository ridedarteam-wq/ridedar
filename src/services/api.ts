/**
 * RideDar API client. Every call goes to the RideDar server (server/app.ts); the server enforces
 * authentication, role permissions and every business rule. Successful calls return the caller's
 * fresh role-scoped data (`snapshot`), which the store applies immediately.
 */
import type { AuditEntry, DocumentStatus, DriverDocument, GPSLocation, GpsSource, LngLat, Portal, PublicConfig, Result, RouteDirection, SafeUser, ShareFields, Snapshot, SystemSettings, Vehicle, Violation } from '../types';

export type ApiResult<T> = Result<T> & { snapshot?: Snapshot; status?: number };

export const NETWORK_ERROR = 'Can’t reach the RideDar server. Check your internet connection and try again.';

interface Hooks {
  snapshot: (portal: Portal, snapshot: Snapshot) => void;
  unauthenticated: (portal: Portal) => void;
  network: (ok: boolean) => void;
}
let hooks: Hooks = { snapshot: () => {}, unauthenticated: () => {}, network: () => {} };
export function setApiHooks(h: Hooks) {
  hooks = h;
}

const portalOf = (path: string) => (path.match(/^\/api\/(commuter|driver|admin)\//)?.[1] as Portal | undefined) ?? null;

export async function request<T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-ridedar-client': 'web' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    hooks.network(false);
    return { ok: false, error: NETWORK_ERROR, code: 'network' };
  }
  hooks.network(true);
  let json: ApiResult<T>;
  try {
    json = (await res.json()) as ApiResult<T>;
  } catch {
    return { ok: false, error: 'The server sent an unexpected response. Please try again.', code: 'server', status: res.status };
  }
  const portal = portalOf(path);
  if (portal && res.status === 401 && !json.ok && json.code === 'unauthenticated') hooks.unauthenticated(portal);
  if (portal && json.ok && json.snapshot) hooks.snapshot(portal, json.snapshot);
  return { ...json, status: res.status };
}

const get = <T>(p: string) => request<T>('GET', p);
const post = <T>(p: string, b: unknown = {}) => request<T>('POST', p, b);

export interface DriverDetailsInput {
  fullName: string;
  licenseNumber: string;
  contactNumber: string;
  email?: string;
  licenseExpiry?: string;
  restrictionCodes?: string;
}

export interface OperatorFields {
  fullName: string;
  registrationRef: string;
  contactNumber: string;
  email: string;
  note: string;
}

export interface VehicleRecordFields {
  recordType: string;
  reference: string;
  expiresOn: string;
  status: DocumentStatus;
  note: string;
}

export interface RegisterVehicleExtra {
  newOperator?: OperatorFields | null;
  primaryDriverId?: string;
  assignmentEffectiveDate?: string;
  records?: VehicleRecordFields[];
}

export interface RouteOverview {
  id: string;
  name: string;
  municipality: string;
  color: string;
  cooperativeName: string;
  outboundActive: number;
  inboundActive: number;
}

export interface SharedTrip {
  share: { contactLabel: string; fields: ShareFields; commuterLocation: GPSLocation | null; createdAt: number; expiresAt: number };
  view: Snapshot;
}

type Fix = { coordinates: LngLat; accuracy: number };
const fixOf = (l: GPSLocation): Fix => ({ coordinates: l.coordinates, accuracy: l.accuracy });

export const api = {
  public: {
    config: () => get<PublicConfig>('/api/public/config'),
    overview: () => get<RouteOverview[]>('/api/public/overview'),
    share: (token: string) => get<SharedTrip>(`/api/public/share/${encodeURIComponent(token)}`),
  },

  auth: {
    login: (portal: Portal, login: string, password: string) => post<{ user: SafeUser }>(`/api/${portal}/auth/login`, { login, password }),
    register: (input: { fullName: string; email: string; phone: string; password: string }) => post<{ user: SafeUser }>('/api/commuter/auth/register', input),
    logout: (portal: Portal) => post<null>(`/api/${portal}/auth/logout`),
    /** Always succeeds when the server is reachable; `user` is null when signed out. */
    status: (portal: Portal) => get<{ user: SafeUser | null }>(`/api/${portal}/auth/status`),
    state: (portal: Portal) => get<null>(`/api/${portal}/state`),
    changePassword: (portal: Portal, currentPassword: string, newPassword: string) => post<null>(`/api/${portal}/auth/password`, { currentPassword, newPassword }),
  },

  commuter: {
    updateProfile: (fullName: string, phone: string) => request<null>('PATCH', '/api/commuter/profile', { fullName, phone }),
    /** `replaceSignalId`: the commuter confirmed replacing their current active signal with this one. */
    sendWaiting: (tripId: string, loc: GPSLocation, replaceSignalId?: string) =>
      post<{ id: string; tripId: string }>('/api/commuter/waiting', { tripId, ...fixOf(loc), source: loc.source, replaceSignalId: replaceSignalId ?? '' }),
    /** "Done Waiting": completes the commuter's own waiting signal; never affects the trip. */
    doneWaiting: (id: string) => post<{ id: string; status: string }>(`/api/commuter/waiting/${id}/done`),
    createShare: (input: { tripId: string; contactLabel: string; fields: ShareFields; commuterLocation: GPSLocation | null; durationMin: number }) =>
      post<{ id: string; token: string }>('/api/commuter/shares', {
        ...input,
        commuterLocation: input.commuterLocation ? fixOf(input.commuterLocation) : null,
        locationSource: input.commuterLocation?.source ?? 'device',
      }),
    stopShare: (id: string) => post<{ id: string }>(`/api/commuter/shares/${id}/stop`),
    updateShareLocation: (id: string, loc: GPSLocation) => post<null>(`/api/commuter/shares/${id}/location`, { ...fixOf(loc), source: loc.source }),
    markRead: (ids: string[]) => post<number>('/api/commuter/notifications/read', { ids }),
  },

  driver: {
    setDuty: (status: 'on_duty' | 'off_duty') => post<null>('/api/driver/duty', { status }),
    createTrip: (direction: RouteDirection, start: boolean, gpsMode: GpsSource, firstFix: GPSLocation | null) =>
      post<{ id: string; lifecycle: string; startedAt: number | null }>('/api/driver/trips', { direction, start, gpsMode, firstFix: firstFix ? fixOf(firstFix) : null }),
    startTrip: (tripId: string, gpsMode: GpsSource, firstFix: GPSLocation | null) =>
      post<{ id: string; lifecycle: string; startedAt: number | null }>(`/api/driver/trips/${tripId}/start`, { gpsMode, firstFix: firstFix ? fixOf(firstFix) : null }),
    cancelTrip: (tripId: string) => post<{ id: string }>(`/api/driver/trips/${tripId}/cancel`),
    endTrip: (tripId: string) => post<{ id: string; endedAt: number; closedSignals: number }>(`/api/driver/trips/${tripId}/end`),
    sendLocation: (tripId: string, loc: GPSLocation) => post<null>(`/api/driver/trips/${tripId}/location`, fixOf(loc)),
    setGpsMode: (tripId: string, mode: GpsSource | null) => post<null>(`/api/driver/trips/${tripId}/gps-mode`, { mode }),
    markRead: (ids: string[]) => post<number>('/api/driver/notifications/read', { ids }),
  },

  admin: {
    createDriver: (input: DriverDetailsInput & { id: string; cooperativeId: string; vehicleId: string | null; temporaryPassword: string }) => post<{ id: string }>('/api/admin/drivers', input),
    /** Omit `vehicleId` to keep the current jeepney assignment. */
    updateDriver: (id: string, patch: DriverDetailsInput & { vehicleId?: string | null; newPassword?: string }) => request<{ id: string }>('PATCH', `/api/admin/drivers/${id}`, patch),
    uploadDocument: (driverId: string, input: { typeId: string; fileName: string; mimeType: DriverDocument['mimeType']; dataBase64: string; expiresOn: string }) =>
      post<{ id: string }>(`/api/admin/drivers/${encodeURIComponent(driverId)}/documents`, input),
    reviewDocument: (docId: string, patch: { status: DocumentStatus; expiresOn: string; note: string }) => request<null>('PATCH', `/api/admin/documents/${docId}`, patch),
    deleteDocument: (docId: string) => request<null>('DELETE', `/api/admin/documents/${docId}`),
    /** Authenticated (admin cookie) URL for viewing a private document. */
    documentFileUrl: (docId: string, download = false) => `/api/admin/documents/${docId}/file${download ? '?download=1' : ''}`,
    saveDocumentType: (input: { id: string; name: string; required: boolean; hasExpiry: boolean; active: boolean }) => request<null>('PUT', '/api/admin/document-types', input),
    setDriverStatus: (id: string, status: 'active' | 'deactivated') => post<{ id: string }>(`/api/admin/drivers/${id}/status`, { status }),
    /** Registers a unit with its operator, primary driver and supporting records in one transaction. */
    createVehicle: (v: Vehicle, extra: RegisterVehicleExtra = {}) => post<{ id: string }>('/api/admin/vehicles', { ...v, ...extra }),
    /** Pass `primaryDriverId` only to change the primary driver (null removes it). */
    updateVehicle: (v: Vehicle, extra: { primaryDriverId?: string | null; assignmentEffectiveDate?: string } = {}) =>
      request<{ id: string }>('PUT', `/api/admin/vehicles/${encodeURIComponent(v.id)}`, { ...v, ...extra }),
    createOperator: (input: OperatorFields & { cooperativeId: string }) => post<{ id: string }>('/api/admin/operators', input),
    updateOperator: (id: string, input: OperatorFields & { cooperativeId: string; status: 'active' | 'inactive' }) => request<{ id: string }>('PUT', `/api/admin/operators/${encodeURIComponent(id)}`, input),
    authorizeSubstitute: (input: { vehicleId: string; substituteDriverId: string; reason: string; startsAt: number; endsAt: number }) => post<{ id: string }>('/api/admin/authorizations', input),
    revokeSubstitute: (id: string) => post<{ id: string }>(`/api/admin/authorizations/${encodeURIComponent(id)}/revoke`),
    addVehicleRecord: (vehicleId: string, input: VehicleRecordFields & { fileName?: string; mimeType?: DriverDocument['mimeType']; dataBase64?: string }) =>
      post<{ id: string }>(`/api/admin/vehicles/${encodeURIComponent(vehicleId)}/records`, input),
    updateVehicleRecord: (id: string, input: VehicleRecordFields) => request<null>('PATCH', `/api/admin/vehicle-records/${encodeURIComponent(id)}`, input),
    deleteVehicleRecord: (id: string) => request<null>('DELETE', `/api/admin/vehicle-records/${encodeURIComponent(id)}`),
    vehicleRecordFileUrl: (id: string, download = false) => `/api/admin/vehicle-records/${encodeURIComponent(id)}/file${download ? '?download=1' : ''}`,
    saveVariant: (routeId: string, v: { id: string; name: string; isRural: boolean; note: string; operatingDays: string; outbound: string; inbound: string }) =>
      request<null>('PUT', `/api/admin/routes/${routeId}/variants`, v),
    saveViolation: (v: Violation) => post<null>('/api/admin/violations', v),
    saveCooperative: (id: string, input: { name: string; chairmanName: string; contactNumber: string }) => request<null>('PATCH', `/api/admin/cooperatives/${id}`, input),
    saveSettings: (patch: Partial<SystemSettings>) => request<null>('PUT', '/api/admin/settings', patch),
    markRead: (ids: string[]) => post<number>('/api/admin/notifications/read', { ids }),
    audit: (limit = 200) => get<AuditEntry[]>(`/api/admin/audit?limit=${limit}`),
    refreshSampleTrips: () => post<{ created: number }>('/api/admin/evaluation/refresh-sample-trips'),
  },
};
