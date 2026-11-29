/**
 * Centralised React Query hooks for every admin data-fetch.
 *
 * Rules:
 *  - DEFAULT_STALE = 3 min  → cached data shown instantly on return visits
 *  - gcTime = 10 min        → kept in memory even after all subscribers unmount
 *  - retry = 1              → one automatic retry on network failure
 *  - refetchOnWindowFocus = false (set globally in QueryClient in _layout.tsx)
 *
 * Usage:
 *   const { data: withdrawals = [], isLoading, isFetching, refetch } = useWithdrawals();
 *   const qc = useQueryClient();
 *   qc.invalidateQueries({ queryKey: ['admin', 'withdrawals'] });  // after a mutation
 */
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { adminAPI } from '../services/api';

export { useQueryClient };

const DEFAULT_STALE = 3 * 60 * 1000; // 3 minutes

// ── Dashboard ────────────────────────────────────────────────────────────────
export const useDashboard = () =>
  useQuery({
    queryKey: ['admin', 'dashboard'],
    queryFn: () => adminAPI.getDashboard().then((r) => r.data),
    staleTime: 2 * 60 * 1000,
  });

// ── Withdrawals ──────────────────────────────────────────────────────────────
export const useWithdrawals = () =>
  useQuery({
    queryKey: ['admin', 'withdrawals'],
    queryFn: () => adminAPI.getWithdrawals().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Pending drivers ──────────────────────────────────────────────────────────
export const usePendingDrivers = () =>
  useQuery({
    queryKey: ['admin', 'pending-drivers'],
    queryFn: () => adminAPI.getPendingDrivers().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Admin users (with optional server-side filters) ──────────────────────────
export const useAdminUsers = (params?: {
  country?: string;
  province?: string;
  search?: string;
}) =>
  useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: () => adminAPI.getUsers(params).then((r) => r.data),
    staleTime: DEFAULT_STALE,
    placeholderData: keepPreviousData,
  });

// ── Accepted quotes ──────────────────────────────────────────────────────────
export const useAcceptedQuotes = () =>
  useQuery({
    queryKey: ['admin', 'accepted-quotes'],
    queryFn: () => adminAPI.getAcceptedQuotes().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── In-progress jobs (live – auto-refresh every 30 s) ────────────────────────
export const useInProgress = () =>
  useQuery({
    queryKey: ['admin', 'in-progress'],
    queryFn: () => adminAPI.getInProgress().then((r) => r.data),
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

// ── Disputes ─────────────────────────────────────────────────────────────────
export const useOpenDisputes = () =>
  useQuery({
    queryKey: ['admin', 'disputes', 'open'],
    queryFn: () => adminAPI.getDisputes('open').then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

export const useResolvedDisputes = () =>
  useQuery({
    queryKey: ['admin', 'disputes', 'resolved'],
    queryFn: () => adminAPI.getDisputes('resolved').then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Support chats ─────────────────────────────────────────────────────────────
export const useActiveChats = () =>
  useQuery({
    queryKey: ['admin', 'chats', 'active'],
    queryFn: () => adminAPI.getSupportChats('active').then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

export const useResolvedChats = () =>
  useQuery({
    queryKey: ['admin', 'chats', 'resolved'],
    queryFn: () => adminAPI.getSupportChats('resolved').then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Suggestions ──────────────────────────────────────────────────────────────
export const useSuggestions = () =>
  useQuery({
    queryKey: ['admin', 'suggestions'],
    queryFn: () => adminAPI.getSuggestions().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Verified drivers (with optional server-side filters) ─────────────────────
export const useVerifiedDrivers = (params?: { vehicle_type?: string; search?: string }) =>
  useQuery({
    queryKey: ['admin', 'verified-drivers', params],
    queryFn: () => adminAPI.getVerifiedDrivers(params).then((r) => r.data),
    staleTime: DEFAULT_STALE,
    placeholderData: keepPreviousData,
  });

// ── Revenue (5-min cache – rarely changes) ────────────────────────────────────
export const useRevenue = () =>
  useQuery({
    queryKey: ['admin', 'revenue'],
    queryFn: () => adminAPI.getRevenue().then((r) => r.data),
    staleTime: 5 * 60 * 1000,
  });

// ── Blocked drivers ──────────────────────────────────────────────────────────
export const useBlockedDrivers = () =>
  useQuery({
    queryKey: ['admin', 'blocked-drivers'],
    queryFn: () => adminAPI.getBlockedDrivers().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Late report offenders ─────────────────────────────────────────────────────
export const useLateOffenders = () =>
  useQuery({
    queryKey: ['admin', 'late-offenders'],
    queryFn: () => adminAPI.getLateOffenders().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Late-blocked drivers ─────────────────────────────────────────────────────
export const useLateBlockedDrivers = () =>
  useQuery({
    queryKey: ['admin', 'late-blocked-drivers'],
    queryFn: () => adminAPI.getLateBlockedDrivers().then((r) => r.data),
    staleTime: DEFAULT_STALE,
  });

// ── Wallet adjustments ───────────────────────────────────────────────────────
export const useWalletAdjustments = () =>
  useQuery({
    queryKey: ['admin', 'wallet-adjustments'],
    queryFn: () => adminAPI.getWalletAdjustments().then((r) => r.data),
    staleTime: 60_000,
  });
