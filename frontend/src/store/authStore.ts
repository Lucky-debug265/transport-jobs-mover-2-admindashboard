import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../services/api';

interface User {
  id: string;
  email: string;
  full_name: string;
  surname?: string;
  // Admins get 'admin' when hydrated from adminLogin so downstream code
  // (support chat, disputes) can gate behaviour off `user.user_type`.
  user_type: 'user' | 'driver' | 'admin';
  is_verified: boolean;
  verification_status: string;
  verification_docs_uploaded?: boolean;
  decline_reason?: string | null;
  country: string;
  province: string;
  currency: string;
  currency_symbol: string;
  profile_photo?: string;
  vehicle_photo?: string;
  rating?: number;
  vehicle_type?: string;
  bus_seats?: string;
  role?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: any) => Promise<any>;
  adminLogin: (email: string, password: string) => Promise<any>;
  setSession: (token: string, user: User) => Promise<void>;
  logout: () => Promise<void>;
  loadUser: () => Promise<void>;
  updateUser: (data: Partial<User>) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isLoading: true,
  isAuthenticated: false,

  login: async (email: string, password: string) => {
    const response = await api.post('/auth/login', { email, password });
    const { token, user } = response.data;
    await get().setSession(token, user);
  },

  setSession: async (token: string, user: User) => {
    await AsyncStorage.setItem('token', token);
    await AsyncStorage.setItem('user', JSON.stringify(user));
    set({ user, token, isAuthenticated: true });
  },

  register: async (data: any) => {
    // Backend now returns either:
    //   {requires_email_verification: true, email}   ← new flow
    //   {token, user}                                ← legacy/admin flow
    // We surface the response so the caller can branch accordingly. We only
    // hydrate the auth store if a token actually came back.
    const response = await api.post('/auth/register', data);
    const { token, user } = response.data || {};
    if (token && user) {
      await AsyncStorage.setItem('token', token);
      await AsyncStorage.setItem('user', JSON.stringify(user));
      set({ user, token, isAuthenticated: true });
    }
    return response.data;
  },

  adminLogin: async (email: string, password: string) => {
    const response = await api.post('/auth/admin/login', { email, password });
    // Post-expiry short-circuit: backend refuses to hand out a full session
    // token if the admin's password is >90d old and returns a scoped
    // `password_change_token` instead. Surface the raw payload so the login
    // screen can route to the change-password screen.
    if (response.data?.must_change_password) {
      return response.data;
    }
    const { token, admin, password_expires_in_days } = response.data;
    await AsyncStorage.setItem('adminToken', token);
    await AsyncStorage.setItem('admin', JSON.stringify(admin));
    // Also hydrate the auth store so downstream screens (support chat,
    // disputes) can gate behaviour on `user.user_type === 'admin'`. Without
    // this, admins previously appeared as an unauthenticated 'user' to any
    // component reading useAuthStore.
    const adminUser = {
      id: admin.id,
      email: admin.email,
      full_name: admin.full_name || admin.email.split('@')[0] || 'Admin',
      user_type: 'admin' as const,
      is_verified: true,
      verification_status: 'verified',
      country: 'ZA',
      province: '',
      currency: 'ZAR',
      currency_symbol: 'R',
      role: admin.role,
    };
    set({ user: adminUser as any, token, isAuthenticated: true });
    return admin;
  },

  logout: async () => {
    await AsyncStorage.multiRemove(['token', 'user', 'adminToken', 'admin']);
    set({ user: null, token: null, isAuthenticated: false });
  },

  loadUser: async () => {
    try {
      const token = await AsyncStorage.getItem('token');
      const userStr = await AsyncStorage.getItem('user');
      const adminToken = await AsyncStorage.getItem('adminToken');
      const adminStr = await AsyncStorage.getItem('admin');
      if (token && userStr) {
        const user = JSON.parse(userStr);
        set({ user, token, isAuthenticated: true, isLoading: false });
      } else if (adminToken && adminStr) {
        // Rehydrate an admin session so useAuthStore().user is populated
        // for the admin as well (fixes support-chat auth for admin).
        const admin = JSON.parse(adminStr);
        const adminUser = {
          id: admin.id,
          email: admin.email,
          full_name: admin.full_name || admin.email.split('@')[0] || 'Admin',
          user_type: 'admin' as const,
          is_verified: true,
          verification_status: 'verified',
          country: 'ZA',
          province: '',
          currency: 'ZAR',
          currency_symbol: 'R',
          role: admin.role,
        };
        set({ user: adminUser as any, token: adminToken, isAuthenticated: true, isLoading: false });
      } else {
        set({ isLoading: false });
      }
    } catch (error) {
      set({ isLoading: false });
    }
  },

  updateUser: (data: Partial<User>) => {
    const currentUser = get().user;
    if (currentUser) {
      const updatedUser = { ...currentUser, ...data };
      set({ user: updatedUser });
      AsyncStorage.setItem('user', JSON.stringify(updatedUser));
    }
  },
}));
