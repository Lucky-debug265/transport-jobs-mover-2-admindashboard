import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config';

export const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Admin-only app: every request carries the admin session token.
api.interceptors.request.use(async (config) => {
  const adminToken = await AsyncStorage.getItem('adminToken');
  if (adminToken) {
    config.headers.Authorization = `Bearer ${adminToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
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
