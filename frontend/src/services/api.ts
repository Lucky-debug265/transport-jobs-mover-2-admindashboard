import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(async (config) => {
  const token = await AsyncStorage.getItem('token');
  const adminToken = await AsyncStorage.getItem('adminToken');
  // Admin sessions must reach BOTH `/admin/*` endpoints AND cross-role
  // endpoints like the shared support chat (`/support/*`) where an admin is
  // a legitimate party. Previously we only routed the admin token to URLs
  // containing '/admin', which meant admin replies on support tickets went
  // out unauthenticated → 401.
  const useAdminToken =
    adminToken &&
    (config.url?.includes('/admin') || config.url?.includes('/support'));
  if (useAdminToken) {
    config.headers.Authorization = `Bearer ${adminToken}`;
  } else if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Only log unexpected errors. 401s on first-load / public endpoints are noise.
    const status = error.response?.status;
    const isExpected401 =
      status === 401 &&
      (error.config?.url?.includes('/auth/') ||
        error.config?.url?.includes('/jobs/review-pending') ||
        error.config?.url?.includes('/user/wallet') ||
        error.config?.url?.includes('/user/notifications'));
    if (!isExpected401) {
      console.warn('[API]', status || '', error.config?.url || '', error.response?.data?.detail || error.message);
    }
    throw error;
  }
);

// Auth APIs
export const authAPI = {
  login: (email: string, password: string) => api.post('/auth/login', { email, password }),
  register: (data: any) => api.post('/auth/register', data),
  adminLogin: (email: string, password: string) => api.post('/auth/admin/login', { email, password }),
  forgotPassword: (email: string) => api.post('/auth/forgot-password', { email }),
  resetPassword: (email: string, code: string, new_password: string) => api.post('/auth/reset-password', { email, code, new_password }),
  verifyEmail: (email: string, code: string) => api.post('/auth/verify-email', { email, code }),
  resendVerification: (email: string) => api.post('/auth/resend-verification', { email }),
  // Revoke every outstanding 90-day session for the current user/driver by
  // bumping their `token_version` server-side. The caller's own token also
  // stops working — frontend should clear local storage immediately after.
  logoutEverywhere: () => api.post('/auth/logout-everywhere'),
  // Google sign-in: exchange the one-time session_id from the Google redirect.
  googleSession: (session_id: string, user_type?: string | null) =>
    api.post('/auth/session', { session_id, user_type: user_type || null }),
  googleComplete: (data: any) => api.post('/auth/google/complete', data),
};

// User APIs
export const userAPI = {
  getProfile: () => api.get('/user/profile'),
  updateProfile: (data: any) => api.put('/user/profile', data),
  getWallet: () => api.get('/user/wallet'),
  getNotifications: () => api.get('/user/notifications'),
  markNotificationsRead: (ids: string[]) => api.post('/user/notifications/mark-read', ids),
  clearNotifications: () => api.post('/user/notifications/clear'),
};

// Driver APIs
export const driverAPI = {
  getVerificationStatus: () => api.get('/driver/verification'),
  submitVerification: (data: any) => api.post('/driver/verify', data),
  registerFleet: (data: any) => api.post('/driver/fleet', data),
  updateBankDetails: (data: any) => api.put('/driver/bank-details', data),
  getAvailableJobs: () => api.get('/driver/available-jobs'),
  getMyJobs: () => api.get('/driver/my-jobs'),
  getHistory: () => api.get('/driver/history'),
  requestWithdrawal: (amount: number) => api.post('/driver/withdrawal', { amount }),
  getTransactions: () => api.get('/driver/transactions'),
  getLateReports: () => api.get('/driver/late-reports'),
  acknowledgeLateReport: (reportId: string) => api.post(`/driver/late-reports/${reportId}/acknowledge`),
};

// Job APIs
export const jobAPI = {
  create: (data: any) => api.post('/jobs', data),
  getAll: (status?: string) => api.get('/jobs', { params: { status } }),
  getOne: (id: string) => api.get(`/jobs/${id}`),
  update: (id: string, data: any) => api.put(`/jobs/${id}`, data),
  delete: (id: string) => api.delete(`/jobs/${id}`),
  complete: (id: string) => api.post(`/jobs/${id}/complete`),
  reportLate: (id: string) => api.post(`/jobs/${id}/report-late`),
  lateActionRefund: (id: string) => api.post(`/jobs/${id}/late-action/refund`),
  lateActionReopen: (id: string) => api.post(`/jobs/${id}/late-action/reopen`),
  rate: (id: string, data: any) => api.post(`/jobs/${id}/rate`, data),
  getHistory: () => api.get('/jobs/history/user'),
  driverCancel: (id: string) => api.post(`/driver/jobs/${id}/cancel`),
  driverStart: (id: string, pickup_photos: string[], lat?: number, lng?: number) =>
    api.post(`/driver/jobs/${id}/start`, { pickup_photos, lat, lng }),
  driverArrived: (id: string, lat?: number, lng?: number, dropoffPhotos?: string[]) =>
    api.post(`/driver/jobs/${id}/arrived`, { lat, lng, dropoff_photos: dropoffPhotos }),
  // Disputes (Phase 3)
  openDispute: (job_id: string, description: string, photos: string[] = []) =>
    api.post(`/jobs/${job_id}/disputes`, { description, photos }),
  getJobDisputes: (job_id: string) => api.get(`/jobs/${job_id}/disputes`),
  getReviewPending: () => api.get('/jobs/review-pending'),
  markReviewPrompted: (id: string) => api.post(`/jobs/${id}/review-prompted`),
  checkReviewPrompt: () => api.get('/review-prompt-check'),
  markAppRated: () => api.post('/mark-app-rated'),
};

// Quote APIs
export const quoteAPI = {
  create: (data: any) => api.post('/quotes', data),
  update: (id: string, data: any) => api.put(`/quotes/${id}`, data),
  accept: (id: string) => api.post(`/quotes/${id}/accept`),
};

// Payment APIs
export const paymentAPI = {
  initialize: (jobId: string) => api.post('/payment/initialize', null, { params: { job_id: jobId } }),
  verify: (reference: string) => api.get(`/payment/verify/${reference}`),
  payWithWallet: (jobId: string) => api.post('/payment/wallet', null, { params: { job_id: jobId } }),
};

// Chat APIs
export const chatAPI = {
  send: (jobId: string, message: string) => api.post('/chat/send', { job_id: jobId, message }),
  getMessages: (jobId: string) => api.get(`/chat/${jobId}`),
};

// Refund APIs
export const refundAPI = {
  request: (jobId: string, reason: string) => api.post('/refunds/request', { job_id: jobId, reason }),
  walletRequest: (data: any) => api.post('/refunds/wallet-request', data),
  getAll: () => api.get('/refunds'),
};

// Suggestion APIs
export const suggestionAPI = {
  create: (message: string, type: string) => api.post('/suggestions', { message, suggestion_type: type }),
};

// Data APIs
export const dataAPI = {
  getCountries: () => api.get('/countries'),
  getProvinces: (country: string) => api.get(`/countries/${country}/provinces`),
  getCurrency: (country: string) => api.get(`/countries/${country}/currency`),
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
  // Disputes (Phase 3)
  getDisputes: (status?: 'open' | 'resolved') => api.get('/admin/disputes', { params: { status } }),
  resolveDispute: (id: string, resolution_notes: string) =>
    api.post(`/admin/disputes/${id}/resolve`, { resolution_notes }),
  // Support chat (admin)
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

// Support Chat (Phase 4) - shared user/driver/admin
export const supportAPI = {
  myChats: (status?: 'active' | 'resolved') =>
    api.get('/support/my-chats', { params: { status } }),
  startChat: (subject?: string, initial_message?: string) =>
    api.post('/support/chats', { subject, initial_message }),
  getChat: (chatId: string) => api.get(`/support/chats/${chatId}`),
  sendMessage: (chatId: string, content: string, photos: string[] = []) =>
    api.post(`/support/chats/${chatId}/messages`, { content, photos }),
  resolveChat: (chatId: string) => api.post(`/support/chats/${chatId}/resolve`),
  unreadCount: () => api.get('/support/unread-count'),
};
