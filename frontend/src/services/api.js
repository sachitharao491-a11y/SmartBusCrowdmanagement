/**
 * API service layer — all backend communication goes through here.
 * Uses environment variable for backend URL.
 */

// In Vite development, use the same-origin proxy to avoid browser CORS issues.
// Production builds can continue using VITE_API_URL for the deployed API host.
const API_BASE = import.meta.env.DEV ? '' : (import.meta.env.VITE_API_URL || 'http://localhost:8000');

class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request(path, options = {}) {
  const url = `${API_BASE}${path}`;
  const headers = { 'Content-Type': 'application/json', ...options.headers };

  const token = localStorage.getItem('admin_token');
  if (token && !options.skipAuth) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const response = await fetch(url, { ...options, headers, cache: options.cache || 'no-store' });

    const method = (options.method || 'GET').toUpperCase();
    if (response.ok && method !== 'GET' && path.startsWith('/api/v1/admin/buses')) {
      window.dispatchEvent(new Event('smartbus:buses-updated'));
      try {
        localStorage.setItem('smartbus:buses-updated', String(Date.now()));
      } catch {
        // Same-window refresh still works if browser storage is unavailable.
      }
    }

    if (response.status === 204) return null;

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const detail = data?.detail;
      const message = typeof detail === 'string'
        ? detail
        : Array.isArray(detail)
          ? detail.map((item) => item?.msg || JSON.stringify(item)).join('; ')
          : detail && typeof detail === 'object'
            ? detail.message || JSON.stringify(detail)
            : `Request failed with status ${response.status}`;
      throw new ApiError(
        message,
        response.status,
        data
      );
    }

    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(err.message || 'Network error', 0, null);
  }
}

// ─── Public API ───────────────────────────────────────────────

export const publicApi = {
  getBuses: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/buses?${qs}`, { skipAuth: true });
  },
  getBus: (busId) => request(`/api/v1/public/buses/${busId}`, { skipAuth: true }),
  getBusSensors: (busId) => request(`/api/v1/public/buses/${busId}/sensors`, { skipAuth: true }),
  getRoutes: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/routes?${qs}`, { skipAuth: true });
  },
  getRoute: (routeId) => request(`/api/v1/public/routes/${routeId}`, { skipAuth: true }),
  getTransitRoutes: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/transit/routes?${qs}`, { skipAuth: true });
  },
  getTransitStops: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/transit/stops?${qs}`, { skipAuth: true });
  },
  getJourneyOptions: (fromStopId, toStopId) => {
    const qs = new URLSearchParams({ from_stop_id: fromStopId, to_stop_id: toStopId }).toString();
    return request(`/api/v1/public/transit/journey-options?${qs}`, { skipAuth: true });
  },
  getNearbyTransitStops: (stopId, limit = 20) => request(
    `/api/v1/public/transit/stops/${encodeURIComponent(stopId)}/nearby?limit=${limit}`,
    { skipAuth: true }
  ),
  getTransitStopArrivals: (stopId, params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/transit/stops/${encodeURIComponent(stopId)}/arrivals?${qs}`, { skipAuth: true });
  },
  getTransitRoute: (routeId, params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/transit/routes/${encodeURIComponent(routeId)}?${qs}`, { skipAuth: true });
  },
  getTransitRouteShape: (routeId, shapeId) => request(
    `/api/v1/public/transit/routes/${encodeURIComponent(routeId)}/shapes/${encodeURIComponent(shapeId)}`,
    { skipAuth: true }
  ),
  getStops: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/public/stops?${qs}`, { skipAuth: true });
  },
  getStop: (stopId) => request(`/api/v1/public/stops/${stopId}`, { skipAuth: true }),
  getOccupancy: () => request('/api/v1/public/occupancy', { skipAuth: true }),
  getBusOccupancy: (busId) => request(`/api/v1/public/occupancy/${busId}`, { skipAuth: true }),
  getBusOccupancyHistory: (busId, limit = 100) =>
    request(`/api/v1/public/occupancy/${busId}/history?limit=${limit}`, { skipAuth: true }),
};

// ─── Auth API ─────────────────────────────────────────────────

export const authApi = {
  getSetupStatus: () => request('/api/v1/auth/setup-status', { skipAuth: true }),
  signup: (email, password, displayName) =>
    request('/api/v1/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, display_name: displayName }),
      skipAuth: true,
    }),
  login: (email, password) =>
    request('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuth: true,
    }),
  getMe: () => request('/api/v1/auth/me'),
};

// ─── Admin API ────────────────────────────────────────────────

export const adminApi = {
  // Buses
  getBuses: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/buses?${qs}`);
  },
  getBus: (id) => request(`/api/v1/admin/buses/${id}`),
  createBus: (data) => request('/api/v1/admin/buses', { method: 'POST', body: JSON.stringify(data) }),
  connectSensorToBus: (busId, data) => request(`/api/v1/admin/buses/${busId}/connect-sensor`, { method: 'POST', body: JSON.stringify(data) }),
  updateBus: (id, data) => request(`/api/v1/admin/buses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteBus: (id) => request(`/api/v1/admin/buses/${id}`, { method: 'DELETE' }),

  // Routes
  getRoutes: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/routes?${qs}`);
  },
  createRoute: (data) => request('/api/v1/admin/routes', { method: 'POST', body: JSON.stringify(data) }),
  updateRoute: (id, data) => request(`/api/v1/admin/routes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRoute: (id) => request(`/api/v1/admin/routes/${id}`, { method: 'DELETE' }),

  // Stops
  getStops: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/stops?${qs}`);
  },
  createStop: (data) => request('/api/v1/admin/stops', { method: 'POST', body: JSON.stringify(data) }),
  updateStop: (id, data) => request(`/api/v1/admin/stops/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteStop: (id) => request(`/api/v1/admin/stops/${id}`, { method: 'DELETE' }),

  // Stops assigned to a route (and therefore shared by buses on that route)
  getRouteStops: (routeId) => request(`/api/v1/admin/route-stops?route_id=${encodeURIComponent(routeId)}`),
  addRouteStop: (data) => request('/api/v1/admin/route-stops', { method: 'POST', body: JSON.stringify(data) }),
  deleteRouteStop: (id) => request(`/api/v1/admin/route-stops/${id}`, { method: 'DELETE' }),

  // Gateways
  getGateways: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/gateways?${qs}`);
  },
  createGateway: (data) => request('/api/v1/admin/gateways', { method: 'POST', body: JSON.stringify(data) }),
  updateGateway: (id, data) => request(`/api/v1/admin/gateways/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteGateway: (id) => request(`/api/v1/admin/gateways/${id}`, { method: 'DELETE' }),

  // Sensors
  getSensors: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/sensors?${qs}`);
  },
  createSensor: (data) => request('/api/v1/admin/sensors', { method: 'POST', body: JSON.stringify(data) }),
  updateSensor: (id, data) => request(`/api/v1/admin/sensors/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSensor: (id) => request(`/api/v1/admin/sensors/${id}`, { method: 'DELETE' }),

  // Assignments
  getAssignments: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/assignments?${qs}`);
  },
  createAssignment: (data) => request('/api/v1/admin/assignments', { method: 'POST', body: JSON.stringify(data) }),

  // Occupancy
  getEvents: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/occupancy/events?${qs}`);
  },
  getSnapshots: () => request('/api/v1/admin/occupancy/snapshots'),
  resetOccupancy: (busId, reason = 'Manual reset') =>
    request(`/api/v1/admin/occupancy/reset/${busId}?reason=${encodeURIComponent(reason)}`, { method: 'POST' }),
  getStopCounts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/occupancy/stop-counts?${qs}`);
  },
  recordStopCount: (data) => request('/api/v1/admin/occupancy/stop-counts', { method: 'POST', body: JSON.stringify(data) }),
  deleteStopCount: (id) => request(`/api/v1/admin/occupancy/stop-counts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Alerts
  getAlerts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/alerts?${qs}`);
  },
  acknowledgeAlert: (id, data) =>
    request(`/api/v1/admin/alerts/${id}/acknowledge`, { method: 'POST', body: JSON.stringify(data) }),

  // Analytics
  getOverview: () => request('/api/v1/admin/analytics/overview'),
  getEventAnalytics: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/analytics/events?${qs}`);
  },

  // Audit
  getAuditLogs: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/v1/admin/audit-logs?${qs}`);
  },
};

export { ApiError };
export default { publicApi, authApi, adminApi };
