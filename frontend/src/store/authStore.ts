import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, clearApiCache } from '../services/api';
import { IDLE_TIMEOUT_MS } from '../config';

interface AdminUser {
  id: string;
  email: string;
  full_name: string;
  user_type: 'admin';
  is_verified: boolean;
  verification_status: string;
  country: string;
  province: string;
  currency: string;
  currency_symbol: string;
  role?: string;
}

interface AuthState {
  user: AdminUser | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  adminLogin: (email: string, password: string) => Promise<any>;
  setAdminSession: (token: string, admin: any) => Promise<void>;
  logout: () => Promise<void>;
  loadUser: () => Promise<void>;
  touch: () => void;
  isIdleExpired: () => Promise<boolean>;
}

const LAST_ACTIVE_KEY = 'adminLastActive';
let lastActive = 0;

export const toAdminUser = (admin: any): AdminUser => ({
  id: admin.id,
  email: admin.email,
  full_name: admin.full_name || admin.email?.split('@')[0] || 'Admin',
  user_type: 'admin',
  is_verified: true,
  verification_status: 'verified',
  country: 'ZA',
  province: '',
  currency: 'ZAR',
  currency_symbol: 'R',
  role: admin.role,
});

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isLoading: true,
  isAuthenticated: false,

  setAdminSession: async (token: string, admin: any) => {
    lastActive = Date.now();
    await AsyncStorage.multiSet([
      ['adminToken', token],
      ['admin', JSON.stringify(admin)],
      [LAST_ACTIVE_KEY, String(lastActive)],
    ]);
    set({ user: toAdminUser(admin), token, isAuthenticated: true });
  },

  adminLogin: async (email: string, password: string) => {
    const response = await api.post('/auth/admin/login', { email, password });
    // Expired password (>90 days): backend returns a scoped change token
    // instead of a session — the login screen routes to the change screen.
    if (response.data?.must_change_password) {
      return response.data;
    }
    const { token, admin } = response.data;
    await get().setAdminSession(token, admin);
    return admin;
  },

  logout: async () => {
    lastActive = 0;
    clearApiCache();
    await AsyncStorage.multiRemove(['adminToken', 'admin', LAST_ACTIVE_KEY]);
    set({ user: null, token: null, isAuthenticated: false });
  },

  loadUser: async () => {
    try {
      const [[, token], [, adminStr], [, last]] = await AsyncStorage.multiGet([
        'adminToken',
        'admin',
        LAST_ACTIVE_KEY,
      ]);
      lastActive = Number(last) || 0;
      if (token && adminStr && Date.now() - lastActive < IDLE_TIMEOUT_MS) {
        set({ user: toAdminUser(JSON.parse(adminStr)), token, isAuthenticated: true, isLoading: false });
        get().touch();
      } else {
        if (token) await get().logout();
        set({ isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },

  // Record admin activity; persisted at most every 15s.
  touch: () => {
    if (!get().isAuthenticated) return;
    const now = Date.now();
    if (now - lastActive < 15000) return;
    lastActive = now;
    AsyncStorage.setItem(LAST_ACTIVE_KEY, String(now));
  },

  isIdleExpired: async () => {
    if (!get().isAuthenticated) return false;
    const stored = Number(await AsyncStorage.getItem(LAST_ACTIVE_KEY)) || 0;
    return Date.now() - stored >= IDLE_TIMEOUT_MS;
  },
}));
