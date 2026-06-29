import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../services/api';

interface User {
  id: string;
  email: string;
  full_name: string;
  surname?: string;
  user_type: 'user' | 'driver';
  is_verified: boolean;
  verification_status: string;
  verification_docs_uploaded?: boolean;
  decline_reason?: string | null;
  country: string;
  province: string;
  currency: string;
  currency_symbol: string;
  profile_photo?: string;
  rating?: number;
  vehicle_type?: string;
  bus_seats?: string;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: any) => Promise<void>;
  adminLogin: (email: string, password: string) => Promise<any>;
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
    const { token, admin } = response.data;
    await AsyncStorage.setItem('adminToken', token);
    await AsyncStorage.setItem('admin', JSON.stringify(admin));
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
      if (token && userStr) {
        const user = JSON.parse(userStr);
        set({ user, token, isAuthenticated: true, isLoading: false });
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
