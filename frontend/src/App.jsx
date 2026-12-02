import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth.jsx';
import PublicLayout from './layouts/PublicLayout.jsx';
import AdminLayout from './layouts/AdminLayout.jsx';
import HomePage from './pages/public/HomePage.jsx';
import BusListPage from './pages/public/BusListPage.jsx';
import BusDetailPage from './pages/public/BusDetailPage.jsx';
import RoutesPage from './pages/public/RoutesPage.jsx';
import SearchPage from './pages/public/SearchPage.jsx';
import RouteDetailPage from './pages/public/RouteDetailPage.jsx';
import AboutPage from './pages/public/AboutPage.jsx';
import PublicFeaturePage from './pages/public/PublicFeaturePage.jsx';
import TransitNetworkMap from './pages/public/TransitNetworkMap.jsx';
import TransitArrivalsPage from './pages/public/TransitArrivalsPage.jsx';
import RouteToolsPage from './features/route-tools/RouteToolsPage.jsx';
import PublicHeatmapPage from './features/crowd-heatmap/PublicHeatmapPage.jsx';
import LoginPage from './pages/admin/LoginPage.jsx';
import SignupPage from './pages/admin/SignupPage.jsx';
import DashboardPage from './pages/admin/DashboardPage.jsx';
import BusManagementPage from './pages/admin/BusManagementPage.jsx';
import RouteManagementPage from './pages/admin/RouteManagementPage.jsx';
import AssignmentManagementPage from './pages/admin/AssignmentManagementPage.jsx';
import StopManagementPage from './pages/admin/StopManagementPage.jsx';
import SensorManagementPage from './pages/admin/SensorManagementPage.jsx';
import EventsPage from './pages/admin/EventsPage.jsx';
import AlertsPage from './pages/admin/AlertsPage.jsx';
import AnalyticsPage from './pages/admin/AnalyticsPage.jsx';
import { AdminLivePage, RouteMappingPage, IntegrityPage, HeatmapsPage, PredictionsPage, AllocationPage, UploadPage } from './pages/admin/AdminFeaturePages.jsx';
import ProtectedRoute from './components/common/ProtectedRoute.jsx';

function App() {
  return (
    <AuthProvider>
      <Routes>
        {/* Public Routes */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/buses" element={<BusListPage />} />
          <Route path="/live" element={<BusListPage />} />
          <Route path="/buses/:busId" element={<BusDetailPage />} />
          <Route path="/bus/:busId" element={<BusDetailPage />} />
          <Route path="/routes" element={<RoutesPage />} />
          <Route path="/routes/:routeId" element={<RouteDetailPage />} />
          <Route path="/route/:routeId" element={<RouteDetailPage />} />
          <Route path="/map" element={<TransitNetworkMap />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/arrivals" element={<TransitArrivalsPage />} />
          <Route path="/tracking" element={<PublicFeaturePage />} />
          <Route path="/stops/crowd" element={<PublicFeaturePage />} />
          <Route path="/recommend/boarding" element={<RouteToolsPage />} />
          <Route path="/recommend/route" element={<RouteToolsPage />} />
          <Route path="/compare" element={<RouteToolsPage />} />
          <Route path="/heatmap" element={<PublicHeatmapPage />} />
          <Route path="/help" element={<AboutPage />} />
          <Route path="/live-map" element={<PublicFeaturePage />} />
          <Route path="/predictions" element={<PublicFeaturePage />} />
          <Route path="/about" element={<AboutPage />} />
        </Route>

        {/* Admin Login */}
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/admin/signup" element={<SignupPage />} />

        {/* Protected Admin Routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin" element={<DashboardPage />} />
            <Route path="/admin/buses" element={<BusManagementPage />} />
            <Route path="/admin/routes" element={<RouteManagementPage />} />
            <Route path="/admin/assignments" element={<AssignmentManagementPage />} />
            <Route path="/admin/stops" element={<StopManagementPage />} />
            <Route path="/admin/sensors" element={<SensorManagementPage />} />
            <Route path="/admin/events" element={<EventsPage />} />
            <Route path="/admin/alerts" element={<AlertsPage />} />
            <Route path="/admin/analytics" element={<AnalyticsPage />} />
            <Route path="/admin/live" element={<AdminLivePage />} />
            <Route path="/admin/counts" element={<EventsPage />} />
            <Route path="/admin/upload" element={<UploadPage />} />
            <Route path="/admin/predictions" element={<PredictionsPage />} />
            <Route path="/admin/heatmaps" element={<HeatmapsPage />} />
            <Route path="/admin/allocation" element={<AllocationPage />} />
            <Route path="/admin/integrity" element={<IntegrityPage />} />
            <Route path="/admin/route-mapping" element={<RouteMappingPage />} />
            <Route path="/admin/compare" element={<RouteToolsPage />} />
            <Route path="/admin/planner" element={<RouteToolsPage />} />
            <Route path="/admin/boarding" element={<RouteToolsPage />} />
            <Route path="/admin/timetables" element={<TransitArrivalsPage adminMode />} />
          </Route>
        </Route>

        {/* Fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}

export default App;
