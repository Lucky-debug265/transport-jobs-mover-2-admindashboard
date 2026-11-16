import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config';

export const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// ── GET cache ────────────────────────────────────────────────────────────
// The live backend is remote, so identical GETs are de-duplicated while in
// flight and served from memory for CACHE_TTL_MS. Any successful write
// (POST/PUT/PATCH/DELETE) clears the cache so screens never show stale data
// after an admin action. Pull-to-refresh / polling call clearApiCache /
// invalidateApi to force a fresh fetch.
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { t: number; res: any }>();
const inflight = new Map<string, Promise<any>>();

export const clearApiCache = () => cache.clear();
export const invalidateApi = (prefix: string) => {
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
};

const rawGet = api.get.bind(api);
api.get = ((url: string, config?: any) => {
  const key = url + JSON.stringify(config?.params || {});
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_TTL_MS) return Promise.resolve(hit.res);
  const pending = inflight.get(key);
  if (pending) return pending;
  const p = rawGet(url, config)
    .then((res) => {
      cache.set(key, { t: Date.now(), res });
      return res;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}) as typeof api.get;

// Admin-only app: every request carries the admin session token.
api.interceptors.request.use(async (config) => {
  const adminToken = await AsyncStorage.getItem('adminToken');
  if (adminToken) {
    config.headers.Authorization = `Bearer ${adminToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    if (response.config.method && response.config.method !== 'get') clearApiCache();
    return response;
  },
  (error) => {
    const status = error.response?.status;
    if (!(status === 401 && error.config?.url?.includes('/auth/'))) {
      console.warn('[API]', status || '', error.config?.url || '', error.response?.data?.detail || error.message);
    }
    throw error;
  }
);

// Data APIs
export const dataAPI = {
  getCountries: () => api.get('/countries'),
};

// Admin APIs
export const adminAPI = {
  getDashboard: () => api.get('/admin/dashboard'),
  getUsers: (params?: any) => api.get('/admin/users', { params }),
  getVerifiedDrivers: (params?: any) => api.get('/admin/drivers/verified', { params }),
  getPendingDrivers: () => api.get('/admin/drivers/pending'),
  getDriverDetails: (id: string) => api.get(`/admin/drivers/${id}/details`),
  getBlockedDrivers: () => api.get('/admin/drivers/blocked'),
  approveDriver: (id: string) => api.post(`/admin/drivers/${id}/approve`),
  declineDriver: (id: string, reason?: string) =>
    api.post(`/admin/drivers/${id}/decline`, { reason }),
  blockDriver: (id: string) => api.post(`/admin/drivers/${id}/block`),
  unblockDriver: (id: string) => api.post(`/admin/drivers/${id}/unblock`),
  removeDriver: (id: string) => api.delete(`/admin/drivers/${id}`),
  getWithdrawals: () => api.get('/admin/withdrawals'),
  approveWithdrawal: (id: string) => api.post(`/admin/withdrawals/${id}/approve`),
  getRefunds: () => api.get('/admin/refunds'),
  processRefund: (id: string) => api.post(`/admin/refunds/${id}/process`),
  getAcceptedQuotes: () => api.get('/admin/accepted-quotes'),
  getLateReports: () => api.get('/admin/late-reports'),
  getLateOffenders: () => api.get('/admin/late-report-offenders'),
  blockDriverLate: (id: string) => api.post(`/admin/drivers/${id}/block-late`),
  getLateBlockedDrivers: () => api.get('/admin/late-blocked-drivers'),
  getSuggestions: () => api.get('/admin/suggestions'),
  respondSuggestion: (id: string, response: string) => api.post(`/admin/suggestions/${id}/respond`, null, { params: { response } }),
  getRevenue: () => api.get('/admin/revenue'),
  getJobsStarted: () => api.get('/admin/jobs-started'),
  getInProgress: () => api.get('/admin/in-progress'),
  toggleCheckbox: (jobId: string, checkbox: 'pickup' | 'complete', value: boolean) =>
    api.post(`/admin/jobs/${jobId}/toggle-checkbox`, { checkbox, value }),
  getAuditLogs: (entity_id?: string) => api.get('/admin/audit-logs', { params: { entity_id } }),
  getDisputes: (status?: 'open' | 'resolved') => api.get('/admin/disputes', { params: { status } }),
  resolveDispute: (id: string, resolution_notes: string) =>
    api.post(`/admin/disputes/${id}/resolve`, { resolution_notes }),
  getSupportChats: (status?: 'active' | 'resolved') =>
    api.get('/admin/support/chats', { params: { status } }),
  getAdmins: () => api.get('/admin/admins'),
  createAdmin: (data: any) => api.post('/admin/admins', data),
  updateAdmin: (id: string, role: string) => api.put(`/admin/admins/${id}`, null, { params: { role } }),
  deleteAdmin: (id: string) => api.delete(`/admin/admins/${id}`),
  // Quick job search + details
  searchJobs: (q: string) => api.get('/admin/jobs/search', { params: { q } }),
  getJob: (id: string) => api.get(`/admin/jobs/${id}`),
  // Wallet management
  searchWallets: (q: string) => api.get('/admin/wallets/search', { params: { q } }),
  getWallet: (type: 'user' | 'driver', id: string) => api.get(`/admin/wallets/${type}/${id}`),
  adjustWallet: (
    type: 'user' | 'driver',
    id: string,
    data: { direction: 'credit' | 'debit'; amount: number; reason: string; note?: string },
  ) => api.post(`/admin/wallets/${type}/${id}/adjust`, data),
  getWalletAdjustments: () => api.get('/admin/wallets/adjustments'),
};

// Geocoding + live tracking
export const locationAPI = {
  geocode: (address: string) => api.get('/geocode', { params: { address } }),
  getDriverLocation: (jobId: string) => api.get(`/jobs/${jobId}/driver-location`),
};

// Support chat (admin side)
export const supportAPI = {
  getChat: (chatId: string) => api.get(`/support/chats/${chatId}`),
  sendMessage: (chatId: string, content: string, photos: string[] = []) =>
    api.post(`/support/chats/${chatId}/messages`, { content, photos }),
  resolveChat: (chatId: string) => api.post(`/support/chats/${chatId}/resolve`),
};
