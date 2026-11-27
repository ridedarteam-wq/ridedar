import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary, Spinner } from './components/ui';
import { ToastProvider } from './components/ui/toast';
import { LandingPage, NotFoundPage } from './pages/General';
import { SharedTripPage } from './pages/SharedTripPage';
import { CommuterLayout } from './pages/commuter/CommuterLayout';
import { CommuterLoginPage, CommuterRegisterPage } from './pages/commuter/CommuterAuth';
import { CommuterHomePage, CommuterRoutesPage, RouteAvailabilityPage, RouteDirectionPage } from './pages/commuter/RoutePages';
import { ConfirmLocationPage, TrackTripPage, TrackingPage } from './pages/commuter/TripPages';
import { ManageSharingPage, TripCompanionPage } from './pages/commuter/SharingPages';
import { CommuterNotificationsPage, CommuterProfilePage } from './pages/commuter/AccountPages';
import { CommuterHistoryPage } from './pages/commuter/HistoryPage';
import { DriverLayout } from './pages/driver/DriverLayout';
import { DailySummaryPage, DriverDashboardPage, DriverHistoryPage, DriverLoginPage, DriverMapPage, DriverNotificationsPage, DriverOwnProfilePage, TripActivationPage } from './pages/driver/DriverPages';
import { AdminLayout, AdminLoginPage } from './pages/admin/AdminLayout';

// Admin screens are code-split (they pull in charting code the mobile roles never need).
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboardPage })));
const AdminJeepneysPage = lazy(() => import('./pages/admin/AdminFleet').then((m) => ({ default: m.AdminJeepneysPage })));
const AdminDriversPage = lazy(() => import('./pages/admin/AdminFleet').then((m) => ({ default: m.AdminDriversPage })));
const AdminActiveTripsPage = lazy(() => import('./pages/admin/AdminTrips').then((m) => ({ default: m.AdminActiveTripsPage })));
const AdminTripHistoryPage = lazy(() => import('./pages/admin/AdminTrips').then((m) => ({ default: m.AdminTripHistoryPage })));
const AdminRoutesPage = lazy(() => import('./pages/admin/AdminRoutes').then((m) => ({ default: m.AdminRoutesPage })));
const AdminViolationsPage = lazy(() => import('./pages/admin/AdminRecords').then((m) => ({ default: m.AdminViolationsPage })));
const AdminNotificationsPage = lazy(() => import('./pages/admin/AdminRecords').then((m) => ({ default: m.AdminNotificationsPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminRecords').then((m) => ({ default: m.AdminSettingsPage })));
const AdminDriverProfilePage = lazy(() => import('./pages/admin/AdminDriverProfile').then((m) => ({ default: m.AdminDriverProfilePage })));
const AdminJeepneyRecordPage = lazy(() => import('./pages/admin/AdminJeepneyRecord').then((m) => ({ default: m.AdminJeepneyRecordPage })));
const AdminOperatorsPage = lazy(() => import('./pages/admin/AdminOperators').then((m) => ({ default: m.AdminOperatorsPage })));
const AdminOperatorRecordPage = lazy(() => import('./pages/admin/AdminOperators').then((m) => ({ default: m.AdminOperatorRecordPage })));
const AdminSearchPage = lazy(() => import('./pages/admin/AdminOperators').then((m) => ({ default: m.AdminSearchPage })));
const AdminReportsPage = lazy(() => import('./pages/admin/AdminReports').then((m) => ({ default: m.AdminReportsPage })));

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<Spinner />}>
            <Routes>
              {/* A. Commuter: public site + mobile app (/app/*) */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<CommuterLoginPage />} />
              <Route path="/register" element={<CommuterRegisterPage />} />
              <Route path="/share/:token" element={<SharedTripPage />} />
              <Route path="/app" element={<CommuterLayout />}>
                <Route index element={<Navigate to="home" replace />} />
                <Route path="home" element={<CommuterHomePage />} />
                <Route path="routes" element={<CommuterRoutesPage />} />
                <Route path="routes/:routeId" element={<RouteDirectionPage />} />
                <Route path="routes/:routeId/:direction" element={<RouteAvailabilityPage />} />
                <Route path="track/:tripId" element={<TrackTripPage />} />
                <Route path="track/:tripId/wait" element={<ConfirmLocationPage />} />
                <Route path="track/:tripId/companion" element={<TripCompanionPage />} />
                <Route path="tracking/:tripId" element={<TrackingPage />} />
                <Route path="sharing" element={<ManageSharingPage />} />
                <Route path="notifications" element={<CommuterNotificationsPage />} />
                <Route path="profile" element={<CommuterProfilePage />} />
                <Route path="history" element={<CommuterHistoryPage />} />
              </Route>

              {/* B. Driver: private mobile app. No public registration. */}
              <Route path="/driver/login" element={<DriverLoginPage />} />
              <Route path="/driver" element={<DriverLayout />}>
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<DriverDashboardPage />} />
                <Route path="trip" element={<DriverMapPage />} />
                <Route path="trip/start" element={<TripActivationPage />} />
                <Route path="history" element={<DriverHistoryPage />} />
                <Route path="summary" element={<DailySummaryPage />} />
                <Route path="notifications" element={<DriverNotificationsPage />} />
                <Route path="profile" element={<DriverOwnProfilePage />} />
              </Route>

              {/* C. Administrator: restricted web portal */}
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<AdminDashboardPage />} />
                <Route path="jeepneys" element={<AdminJeepneysPage />} />
                <Route path="jeepneys/:vehicleId" element={<AdminJeepneyRecordPage />} />
                <Route path="active-trips" element={<AdminActiveTripsPage />} />
                <Route path="routes" element={<AdminRoutesPage />} />
                <Route path="drivers" element={<AdminDriversPage />} />
                <Route path="drivers/:driverId" element={<AdminDriverProfilePage />} />
                <Route path="operators" element={<AdminOperatorsPage />} />
                <Route path="operators/:operatorId" element={<AdminOperatorRecordPage />} />
                <Route path="search" element={<AdminSearchPage />} />
                <Route path="trip-history" element={<AdminTripHistoryPage />} />
                <Route path="violations" element={<AdminViolationsPage />} />
                <Route path="reports" element={<AdminReportsPage />} />
                <Route path="notifications" element={<AdminNotificationsPage />} />
                <Route path="settings" element={<AdminSettingsPage />} />
              </Route>

              {/* Older addresses keep working. */}
              <Route path="/roles" element={<Navigate to="/" replace />} />
              <Route path="/commuter/login" element={<Navigate to="/login" replace />} />
              <Route path="/commuter/register" element={<Navigate to="/register" replace />} />
              <Route path="/commuter/*" element={<PrefixRedirect from="/commuter" to="/app" fallback="/app/home" />} />
              <Route path="/staff/*" element={<Navigate to="/driver/login" replace />} />
              <Route path="/staff" element={<Navigate to="/driver/login" replace />} />
              <Route path="/driver/register" element={<Navigate to="/driver/login" replace />} />
              <Route path="/driver/map" element={<PrefixRedirect from="/driver/map" to="/driver/trip" />} />
              <Route path="/driver/activate" element={<Navigate to="/driver/trip/start" replace />} />

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  );
}

/** Redirects an old path prefix to its new location, keeping the rest of the path and the query. */
function PrefixRedirect({ from, to, fallback }: { from: string; to: string; fallback?: string }) {
  const { pathname, search } = useLocation();
  const rest = pathname.slice(from.length);
  return <Navigate to={(rest && rest !== '/' ? `${to}${rest}` : (fallback ?? to)) + search} replace />;
}
