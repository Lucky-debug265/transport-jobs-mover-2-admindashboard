import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  Dimensions,
  BackHandler,
  Platform,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Logo } from '../../src/components/Logo';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS } from '../../src/constants/theme';
import { adminAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';
import { useNavigationReset } from '../../src/hooks/useNavigationReset';

const { width } = Dimensions.get('window');

interface DashboardData {
  total_revenue: number;
  fleet_overview: {
    van: number;
    truck: number;
    bus: {
      mini_bus: number;
      midi_bus: number;
      coach: number;
      double_decker: number;
      high_capacity: number;
    };
    small_vehicle: number;
    bakkie: {
      small_bakkie: number;
      big_bakkie: number;
    };
  };
  total_drivers: number;
  total_users: number;
  total_jobs: number;
  pending_drivers: number;
}

const SIDEBAR_ITEMS = [
  { icon: 'home', label: 'Dashboard', route: '/(admin)/dashboard' },
  { icon: 'trending-up', label: 'Platform Revenue', route: '/(admin)/revenue' },
  { icon: 'credit-card', label: 'Wallet Management', route: '/(admin)/wallet' },
  { icon: 'play-circle', label: 'Jobs Started', route: '/(admin)/jobs-started' },
  { icon: 'activity', label: 'In Progress', route: '/(admin)/in-progress' },
  { icon: 'alert-triangle', label: 'Disputes', route: '/(admin)/disputes' },
  { icon: 'users', label: 'Total Users', route: '/(admin)/users' },
  { icon: 'check-circle', label: 'Verified Drivers', route: '/(admin)/verified-drivers' },
  { icon: 'clock', label: 'Pending Drivers', route: '/(admin)/pending-drivers' },
  { icon: 'slash', label: 'Blocked Drivers', route: '/(admin)/blocked-drivers' },
  { icon: 'dollar-sign', label: 'Withdrawal Requests', route: '/(admin)/withdrawals' },
  { icon: 'rotate-ccw', label: 'Refund Requests', route: '/(admin)/refunds' },
  { icon: 'file-text', label: 'Accepted Quotes', route: '/(admin)/accepted-quotes' },
  { icon: 'shield', label: 'Manage Admins', route: '/(admin)/manage-admins' },
  { icon: 'alert-triangle', label: 'Late Reports', route: '/(admin)/late-reports' },
  { icon: 'message-square', label: 'Suggestions', route: '/(admin)/suggestions' },
];

export default function AdminDashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { logout } = useAuthStore();
  const resetNav = useNavigationReset();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);

  // ── Quick Job Search ──────────────────────────────────────────────────
  const jobSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [jobQuery, setJobQuery] = useState('');
  const [jobSearching, setJobSearching] = useState(false);
  const [jobResults, setJobResults] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState<any | null>(null);
  const [jobDetail, setJobDetail] = useState<any | null>(null);
  const [jobDetailLoading, setJobDetailLoading] = useState(false);

  // ── Android back-button: prevent leaving dashboard to wrong-role screen ──
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
      return () => sub.remove();
    }, [])
  );

  const loadData = async () => {
    try {
      const response = await adminAPI.getDashboard();
      setData(response.data);
    } catch (error) {
      console.error('Error loading dashboard:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, []);

  const handleLogout = async () => {
    await logout();
    resetNav();
  };

  // ── Job search handlers ───────────────────────────────────────────────
  const doJobSearch = useCallback(async (q: string) => {
    if (q.trim().length < 2) { setJobResults([]); setJobSearching(false); return; }
    setJobSearching(true);
    try {
      const res = await adminAPI.searchJobs(q.trim());
      setJobResults(res.data ?? []);
    } catch {
      setJobResults([]);
    } finally {
      setJobSearching(false);
    }
  }, []);

  const onJobQueryChange = (text: string) => {
    setJobQuery(text);
    if (jobSearchTimer.current) clearTimeout(jobSearchTimer.current);
    if (text.trim().length < 2) { setJobResults([]); setJobSearching(false); return; }
    setJobSearching(true);
    jobSearchTimer.current = setTimeout(() => doJobSearch(text), 300);
  };

  const openJobDetail = async (job: any) => {
    setSelectedJob(job);
    setJobDetailLoading(true);
    try {
      const res = await adminAPI.getJob(job.id);
      setJobDetail(res.data);
    } catch {
      setJobDetail(null);
    } finally {
      setJobDetailLoading(false);
    }
  };

  const closeJobDetail = () => {
    setSelectedJob(null);
    setJobDetail(null);
  };

  const totalBuses = data?.fleet_overview.bus
    ? Object.values(data.fleet_overview.bus).reduce((a, b) => a + b, 0)
    : 0;

  const totalBakkies = data?.fleet_overview.bakkie
    ? Object.values(data.fleet_overview.bakkie).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => setShowSidebar(true)}>
          <Feather name="menu" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Admin Dashboard</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Feather name="refresh-cw" size={24} color={COLORS.white} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {/* Revenue Card */}
        <TouchableOpacity
          style={styles.revenueCard}
          onPress={() => router.push('/(admin)/revenue')}
          activeOpacity={0.8}
        >
          <View style={styles.revenueIcon}>
            <Feather name="dollar-sign" size={32} color={COLORS.white} />
          </View>
          <Text style={styles.revenueLabel}>Total Platform Revenue</Text>
          <Text style={styles.revenueAmount}>
            R{data?.total_revenue?.toFixed(2) || '0.00'}
          </Text>
          <View style={styles.revenueTap}>
            <Text style={styles.revenueTapText}>Tap to view breakdown</Text>
            <Feather name="chevron-right" size={14} color={COLORS.white} />
          </View>
        </TouchableOpacity>

        {/* Quick Job Search */}
        <View style={styles.jobSearchCard}>
          <Text style={styles.sectionTitle}>Quick Job Search</Text>
          <View style={styles.jobSearchBar}>
            <Feather name="search" size={15} color={COLORS.gray} />
            <TextInput
              style={styles.jobSearchInput}
              placeholder="Job #, customer or driver name..."
              placeholderTextColor={COLORS.gray}
              value={jobQuery}
              onChangeText={onJobQueryChange}
              autoCapitalize="none"
              returnKeyType="search"
            />
            {jobQuery.length > 0 && (
              <TouchableOpacity onPress={() => { setJobQuery(''); setJobResults([]); }}>
                <Feather name="x" size={15} color={COLORS.gray} />
              </TouchableOpacity>
            )}
          </View>

          {jobSearching && (
            <View style={styles.jobSearchStatus}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.jobSearchStatusText}>Searching…</Text>
            </View>
          )}

          {!jobSearching && jobQuery.length >= 2 && jobResults.length === 0 && (
            <Text style={styles.jobNoResults}>No jobs found for {'"'}{jobQuery}{'"'}</Text>
          )}

          {jobResults.map(job => (
            <TouchableOpacity
              key={job.id}
              style={styles.jobResultCard}
              onPress={() => openJobDetail(job)}
              activeOpacity={0.7}
            >
              <View style={styles.jobResultHead}>
                <View style={styles.jobNumBadge}>
                  <Text style={styles.jobNumText}>#{job.job_number}</Text>
                </View>
                <View style={[styles.jobStatusChip, { backgroundColor: (JOB_STATUS_COLORS[job.status] || COLORS.gray) + '20' }]}>
                  <Text style={[styles.jobStatusChipText, { color: JOB_STATUS_COLORS[job.status] || COLORS.gray }]}>
                    {JOB_STATUS_LABELS[job.status] || job.status}
                  </Text>
                </View>
                {!!job.pickup_date && <Text style={styles.jobResultDate} numberOfLines={1}>{job.pickup_date}</Text>}
              </View>
              <View style={styles.jobResultRow}>
                <Feather name="package" size={11} color={COLORS.gray} />
                <Text style={styles.jobResultText} numberOfLines={1}>
                  {(job.item_type || '').replace(/_/g, ' ')}
                </Text>
              </View>
              {!!job.customer_name && (
                <View style={styles.jobResultRow}>
                  <Feather name="user" size={11} color={COLORS.gray} />
                  <Text style={styles.jobResultText} numberOfLines={1}>{job.customer_name}</Text>
                </View>
              )}
              {!!job.driver_name && (
                <View style={styles.jobResultRow}>
                  <Feather name="truck" size={11} color={COLORS.gray} />
                  <Text style={styles.jobResultText} numberOfLines={1}>{job.driver_name}</Text>
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          <TouchableOpacity
            style={[styles.statCard, { backgroundColor: COLORS.info }]}
            onPress={() => router.push('/(admin)/users')}
          >
            <Feather name="users" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>{data?.total_users || 0}</Text>
            <Text style={styles.statLabel}>Total Users</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.statCard, { backgroundColor: COLORS.primary }]}
            onPress={() => router.push('/(admin)/verified-drivers')}
          >
            <Feather name="truck" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>{data?.total_drivers || 0}</Text>
            <Text style={styles.statLabel}>Total Drivers</Text>
          </TouchableOpacity>
          <View style={[styles.statCard, { backgroundColor: COLORS.secondary }]}>
            <Feather name="briefcase" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>{data?.total_jobs || 0}</Text>
            <Text style={styles.statLabel}>Total Jobs</Text>
          </View>
          <TouchableOpacity
            style={[styles.statCard, { backgroundColor: COLORS.warning }]}
            onPress={() => router.push('/(admin)/pending-drivers')}
          >
            <Feather name="clock" size={24} color={COLORS.white} />
            <Text style={styles.statValue}>{data?.pending_drivers || 0}</Text>
            <Text style={styles.statLabel}>Pending Verification</Text>
          </TouchableOpacity>
        </View>

        {/* Fleet Overview */}
        <View style={styles.fleetCard}>
          <Text style={styles.sectionTitle}>Fleet Overview</Text>
          <View style={styles.fleetGrid}>
            <View style={styles.fleetItem}>
              <View style={[styles.fleetIcon, { backgroundColor: COLORS.info + '20' }]}>
                <MaterialCommunityIcons name="van-utility" size={24} color={COLORS.info} />
              </View>
              <Text style={styles.fleetValue}>{data?.fleet_overview.van || 0}</Text>
              <Text style={styles.fleetLabel}>Vans</Text>
            </View>
            <View style={styles.fleetItem}>
              <View style={[styles.fleetIcon, { backgroundColor: COLORS.primary + '20' }]}>
                <MaterialCommunityIcons name="truck" size={24} color={COLORS.primary} />
              </View>
              <Text style={styles.fleetValue}>{data?.fleet_overview.truck || 0}</Text>
              <Text style={styles.fleetLabel}>Trucks</Text>
            </View>
            <View style={styles.fleetItem}>
              <View style={[styles.fleetIcon, { backgroundColor: COLORS.warning + '20' }]}>
                <MaterialCommunityIcons name="bus" size={24} color={COLORS.warning} />
              </View>
              <Text style={styles.fleetValue}>{totalBuses}</Text>
              <Text style={styles.fleetLabel}>Buses</Text>
            </View>
            <View style={styles.fleetItem}>
              <View style={[styles.fleetIcon, { backgroundColor: COLORS.secondary + '20' }]}>
                <MaterialCommunityIcons name="car-hatchback" size={24} color={COLORS.secondary} />
              </View>
              <Text style={styles.fleetValue}>{data?.fleet_overview.small_vehicle || 0}</Text>
              <Text style={styles.fleetLabel}>Small</Text>
            </View>
            <View style={styles.fleetItem}>
              <View style={[styles.fleetIcon, { backgroundColor: COLORS.danger + '20' }]}>
                <MaterialCommunityIcons name="truck-flatbed" size={24} color={COLORS.danger} />
              </View>
              <Text style={styles.fleetValue}>{totalBakkies}</Text>
              <Text style={styles.fleetLabel}>Bakkies</Text>
            </View>
          </View>

          {/* Bus Breakdown */}
          {totalBuses > 0 && (
            <View style={styles.busBreakdown}>
              <Text style={styles.busBreakdownTitle}>Bus Categories</Text>
              <View style={styles.busCategories}>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bus.mini_bus || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Mini-bus</Text>
                </View>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bus.midi_bus || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Midi-bus</Text>
                </View>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bus.coach || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Coach</Text>
                </View>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bus.double_decker || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Double-decker</Text>
                </View>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bus.high_capacity || 0}</Text>
                  <Text style={styles.busCategoryLabel}>High Capacity</Text>
                </View>
              </View>
            </View>
          )}

          {/* Bakkie Breakdown */}
          {totalBakkies > 0 && (
            <View style={styles.busBreakdown}>
              <Text style={styles.busBreakdownTitle}>Bakkie Categories</Text>
              <View style={styles.busCategories}>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bakkie.small_bakkie || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Small Bakkie</Text>
                </View>
                <View style={styles.busCategory}>
                  <Text style={styles.busCategoryValue}>{data?.fleet_overview.bakkie.big_bakkie || 0}</Text>
                  <Text style={styles.busCategoryLabel}>Big Bakkie</Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Quick Actions */}
        <View style={styles.quickActions}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.actionsGrid}>
            {[
              { icon: 'user-check', label: 'Pending Drivers', route: '/(admin)/pending-drivers', color: COLORS.warning },
              { icon: 'dollar-sign', label: 'Withdrawals', route: '/(admin)/withdrawals', color: COLORS.primary },
              { icon: 'rotate-ccw', label: 'Refunds', route: '/(admin)/refunds', color: COLORS.info },
              { icon: 'alert-triangle', label: 'Late Reports', route: '/(admin)/late-reports', color: COLORS.danger },
            ].map((action, index) => (
              <TouchableOpacity
                key={index}
                style={styles.actionCard}
                onPress={() => router.push(action.route as any)}
              >
                <View style={[styles.actionIcon, { backgroundColor: action.color + '20' }]}>
                  <Feather name={action.icon as any} size={24} color={action.color} />
                </View>
                <Text style={styles.actionLabel}>{action.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Job Detail Modal */}
      <Modal
        visible={!!selectedJob}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeJobDetail}
      >
        <View style={[styles.jobDetailSheet, { paddingTop: 0 }]}>
          {/* Header */}
          <View style={styles.jobDetailHeader}>
            <TouchableOpacity onPress={closeJobDetail} style={styles.jobDetailClose}>
              <Feather name="x" size={24} color={COLORS.black} />
            </TouchableOpacity>
            <View style={styles.jobDetailTitleArea}>
              {selectedJob && (
                <>
                  <Text style={styles.jobDetailTitle}>Job #{selectedJob.job_number}</Text>
                  <View style={[styles.jobStatusChip, { backgroundColor: (JOB_STATUS_COLORS[selectedJob.status] || COLORS.gray) + '20', marginTop: 4, alignSelf: 'flex-start' }]}>
                    <Text style={[styles.jobStatusChipText, { color: JOB_STATUS_COLORS[selectedJob.status] || COLORS.gray }]}>
                      {JOB_STATUS_LABELS[selectedJob.status] || selectedJob.status}
                    </Text>
                  </View>
                </>
              )}
            </View>
            <View style={{ width: 44 }} />
          </View>

          {jobDetailLoading ? (
            <View style={styles.jobDetailLoading}>
              <ActivityIndicator size="large" color={COLORS.primary} />
              <Text style={styles.jobDetailLoadingText}>Loading job details…</Text>
            </View>
          ) : jobDetail ? (
            <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
              {/* Job Info */}
              <View style={styles.jobDetailSection}>
                <Text style={styles.jobDetailSectionTitle}>Job Info</Text>
                <View style={styles.jobDetailRow}>
                  <Text style={styles.jobDetailLabel}>Type</Text>
                  <Text style={styles.jobDetailValue} numberOfLines={1}>
                    {(jobDetail.item_type || '').replace(/_/g, ' ') || '—'}
                  </Text>
                </View>
                <View style={styles.jobDetailRow}>
                  <Text style={styles.jobDetailLabel}>Date</Text>
                  <Text style={styles.jobDetailValue}>{jobDetail.pickup_date || '—'}{jobDetail.pickup_time ? ` at ${jobDetail.pickup_time}` : ''}</Text>
                </View>
                {jobDetail.total_amount != null && (
                  <View style={styles.jobDetailRow}>
                    <Text style={styles.jobDetailLabel}>Amount</Text>
                    <Text style={[styles.jobDetailValue, { color: COLORS.primary, fontWeight: '700' }]}>
                      {jobDetail.currency_symbol || 'R'}{(jobDetail.total_amount || 0).toFixed(2)}
                    </Text>
                  </View>
                )}
              </View>

              {/* Locations */}
              <View style={styles.jobDetailSection}>
                <Text style={styles.jobDetailSectionTitle}>Locations</Text>
                <View style={styles.jobDetailRow}>
                  <Feather name="map-pin" size={13} color={COLORS.primary} style={{ marginTop: 2 }} />
                  <Text style={[styles.jobDetailValue, { color: COLORS.darkGray }]} numberOfLines={2}>
                    {jobDetail.pickup_location || '—'}
                  </Text>
                </View>
                <View style={[styles.jobDetailRow, { paddingLeft: 4, marginVertical: 2 }]}>
                  <Feather name="arrow-down" size={12} color={COLORS.lightGray} />
                </View>
                <View style={styles.jobDetailRow}>
                  <Feather name="map-pin" size={13} color={COLORS.danger} style={{ marginTop: 2 }} />
                  <Text style={[styles.jobDetailValue, { color: COLORS.darkGray }]} numberOfLines={2}>
                    {jobDetail.dropoff_location || '—'}
                  </Text>
                </View>
              </View>

              {/* Customer */}
              {jobDetail.customer && (
                <View style={styles.jobDetailSection}>
                  <Text style={styles.jobDetailSectionTitle}>Customer</Text>
                  <View style={styles.jobDetailRow}>
                    <Text style={styles.jobDetailLabel}>Name</Text>
                    <Text style={styles.jobDetailValue}>{jobDetail.customer.full_name || '—'}</Text>
                  </View>
                  {!!jobDetail.customer.email && (
                    <View style={styles.jobDetailRow}>
                      <Text style={styles.jobDetailLabel}>Email</Text>
                      <Text style={styles.jobDetailValue} numberOfLines={1}>{jobDetail.customer.email}</Text>
                    </View>
                  )}
                  {!!jobDetail.customer.phone && (
                    <View style={styles.jobDetailRow}>
                      <Text style={styles.jobDetailLabel}>Phone</Text>
                      <Text style={styles.jobDetailValue}>{jobDetail.customer.phone}</Text>
                    </View>
                  )}
                </View>
              )}

              {/* Driver */}
              {jobDetail.driver && (
                <View style={styles.jobDetailSection}>
                  <Text style={styles.jobDetailSectionTitle}>Assigned Driver</Text>
                  <View style={styles.jobDetailRow}>
                    <Text style={styles.jobDetailLabel}>Name</Text>
                    <Text style={styles.jobDetailValue}>{jobDetail.driver.full_name || '—'}</Text>
                  </View>
                  {!!jobDetail.driver.email && (
                    <View style={styles.jobDetailRow}>
                      <Text style={styles.jobDetailLabel}>Email</Text>
                      <Text style={styles.jobDetailValue} numberOfLines={1}>{jobDetail.driver.email}</Text>
                    </View>
                  )}
                  {!!jobDetail.driver.phone && (
                    <View style={styles.jobDetailRow}>
                      <Text style={styles.jobDetailLabel}>Phone</Text>
                      <Text style={styles.jobDetailValue}>{jobDetail.driver.phone}</Text>
                    </View>
                  )}
                  {!!jobDetail.driver.vehicle_type && (
                    <View style={styles.jobDetailRow}>
                      <Text style={styles.jobDetailLabel}>Vehicle</Text>
                      <Text style={styles.jobDetailValue}>{jobDetail.driver.vehicle_type}</Text>
                    </View>
                  )}
                </View>
              )}

              {/* Quotes */}
              {jobDetail.quotes && jobDetail.quotes.length > 0 && (
                <View style={styles.jobDetailSection}>
                  <Text style={styles.jobDetailSectionTitle}>Quotes ({jobDetail.quotes.length})</Text>
                  {jobDetail.quotes.map((q: any, i: number) => (
                    <View key={q.id ?? i} style={styles.quoteRow}>
                      <View style={styles.quoteRowLeft}>
                        <Text style={styles.quoteDriver} numberOfLines={1}>{q.driver?.full_name || 'Unknown driver'}</Text>
                        {!!q.message && <Text style={styles.quoteMsg} numberOfLines={1}>{q.message}</Text>}
                      </View>
                      <Text style={[styles.quoteAmt, { color: q.status === 'accepted' ? COLORS.primary : COLORS.black }]}>
                        {jobDetail.currency_symbol || 'R'}{(q.amount || 0).toFixed(2)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          ) : (
            <View style={styles.jobDetailLoading}>
              <Feather name="alert-circle" size={36} color={COLORS.danger} />
              <Text style={[styles.jobDetailLoadingText, { color: COLORS.danger }]}>Failed to load job details</Text>
            </View>
          )}
        </View>
      </Modal>

      {/* Sidebar Modal */}
      <Modal visible={showSidebar} animationType="slide" transparent>
        <View style={styles.sidebarOverlay}>
          <View style={[styles.sidebarContainer, { paddingTop: insets.top + 20 }]}>
            <View style={styles.sidebarHeader}>
              <View style={styles.sidebarLogo}>
                <Logo color={COLORS.primary} size="md" />
              </View>
              <TouchableOpacity onPress={() => setShowSidebar(false)}>
                <Feather name="x" size={24} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sidebarItems}>
              {SIDEBAR_ITEMS.map((item, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.sidebarItem}
                  onPress={() => {
                    setShowSidebar(false);
                    router.push(item.route as any);
                  }}
                >
                  <Feather name={item.icon as any} size={22} color={COLORS.darkGray} />
                  <Text style={styles.sidebarItemText}>{item.label}</Text>
                  <Feather name="chevron-right" size={20} color={COLORS.gray} />
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity style={styles.logoutButton} onPress={handleLogout} testID="admin-logout">
              <Feather name="log-out" size={22} color={COLORS.danger} />
              <Text style={styles.logoutText}>Logout</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    backgroundColor: COLORS.secondary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  revenueCard: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
  },
  revenueIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  revenueLabel: {
    fontSize: 14,
    color: COLORS.white,
    opacity: 0.9,
  },
  revenueAmount: {
    fontSize: 36,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 4,
  },
  revenueTap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    gap: 4,
    opacity: 0.75,
  },
  revenueTapText: {
    fontSize: 12,
    color: COLORS.white,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  statCard: {
    width: (width - 44) / 2,
    borderRadius: SIZES.radiusLg,
    padding: 20,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: COLORS.white,
    marginTop: 8,
  },
  statLabel: {
    fontSize: 12,
    color: COLORS.white,
    opacity: 0.9,
    marginTop: 4,
    textAlign: 'center',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 16,
  },
  fleetCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  fleetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  fleetItem: {
    alignItems: 'center',
    width: '20%',
    marginBottom: 8,
  },
  fleetIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fleetValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.black,
    marginTop: 8,
  },
  fleetLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  busBreakdown: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  busBreakdownTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 12,
  },
  busCategories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  busCategory: {
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: SIZES.radius,
    alignItems: 'center',
  },
  busCategoryValue: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  busCategoryLabel: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 2,
  },
  quickActions: {
    marginBottom: 16,
  },
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  actionCard: {
    width: (width - 44) / 2,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    alignItems: 'center',
  },
  actionIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  actionLabel: {
    fontSize: 13,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  sidebarOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sidebarContainer: {
    width: width * 0.85,
    height: '100%',
    backgroundColor: COLORS.white,
  },
  sidebarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  sidebarLogo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sidebarLogoImage: {
    width: 120,
    height: 38,
    borderRadius: 6,
  },
  sidebarItems: {
    flex: 1,
  },
  sidebarItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    gap: 16,
  },
  sidebarItemText: {
    flex: 1,
    fontSize: 15,
    color: COLORS.darkGray,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  logoutText: {
    fontSize: 15,
    color: COLORS.danger,
    fontWeight: '500',
  },

  // ── Quick Job Search ────────────────────────────────────────────────
  jobSearchCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  jobSearchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 42,
    gap: 8,
    marginBottom: 4,
  },
  jobSearchInput: {
    flex: 1,
    fontSize: 14,
    color: COLORS.black,
  },
  jobSearchStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  jobSearchStatusText: {
    fontSize: 12,
    color: COLORS.gray,
  },
  jobNoResults: {
    fontSize: 13,
    color: COLORS.gray,
    textAlign: 'center',
    paddingVertical: 10,
  },
  jobResultCard: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  jobResultHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 5,
    flexWrap: 'wrap',
  },
  jobNumBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: COLORS.secondary,
    borderRadius: 6,
  },
  jobNumText: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '700',
  },
  jobStatusChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  jobStatusChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  jobResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  jobResultText: {
    fontSize: 12,
    color: COLORS.darkGray,
    flex: 1,
    textTransform: 'capitalize',
  },
  jobResultDate: {
    fontSize: 11,
    color: COLORS.gray,
    flex: 1,
  },

  // ── Job Detail Modal ────────────────────────────────────────────────
  jobDetailSheet: {
    flex: 1,
    backgroundColor: COLORS.white,
    marginTop: 60,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  jobDetailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    backgroundColor: COLORS.white,
  },
  jobDetailClose: {
    padding: 4,
  },
  jobDetailTitleArea: {
    flex: 1,
    marginHorizontal: 8,
  },
  jobDetailTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.black,
  },
  jobDetailSection: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  jobDetailSectionTitle: {
    fontSize: 10,
    color: COLORS.gray,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 10,
  },
  jobDetailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 5,
  },
  jobDetailLabel: {
    fontSize: 12,
    color: COLORS.gray,
    width: 56,
    paddingTop: 1,
    fontWeight: '500',
  },
  jobDetailValue: {
    fontSize: 13,
    color: COLORS.black,
    flex: 1,
    fontWeight: '500',
  },
  jobDetailLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  jobDetailLoadingText: {
    fontSize: 14,
    color: COLORS.gray,
  },
  quoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
    gap: 8,
  },
  quoteRowLeft: { flex: 1 },
  quoteDriver: { fontSize: 13, fontWeight: '600', color: COLORS.black },
  quoteMsg: { fontSize: 11, color: COLORS.gray, marginTop: 2 },
  quoteAmt: { fontSize: 15, fontWeight: '700' },
});
