import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  Alert,
  Dimensions,
  Image,
  BackHandler,
  Platform,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { ReviewPrompt } from '../../src/components/ReviewPrompt';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS } from '../../src/constants/theme';
import { JobCard } from '../../src/components/JobCard';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/authStore';
import { useT } from '../../src/store/languageStore';
import { LanguagePicker } from '../../src/components/LanguagePicker';
import { useNavigationReset } from '../../src/hooks/useNavigationReset';
import { jobAPI, userAPI } from '../../src/services/api';
import { formatNotifTime, useNow } from '../../src/utils/relativeTime';

const { width } = Dimensions.get('window');

const STATUS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'has_quote', label: 'Has Quote' },
  { id: 'driver_assigned', label: 'Assigned' },
  { id: 'paid', label: 'Paid' },
];

export default function UserDashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuthStore();
  
  const [jobs, setJobs] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [showMenu, setShowMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  // Re-evaluates every 30s so relative notification times stay accurate.
  const now = useNow(30_000);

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
      const [jobsRes, notifRes] = await Promise.all([
        jobAPI.getAll(),
        userAPI.getNotifications(),
      ]);
      setJobs(jobsRes.data);
      setNotifications(notifRes.data.notifications || []);
    } catch (error) {
      console.error('Error loading data:', error);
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

  const filteredJobs = jobs.filter(
    (job) => selectedFilter === 'all' || job.status === selectedFilter
  );

  const unreadCount = notifications.filter((n) => !n.read).length;

  const sortedNotifications = [...notifications].sort((a, b) => {
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  const handleMarkAllRead = async () => {
    try {
      const unreadIds = notifications.filter(n => !n.read).map(n => n.id);
      if (unreadIds.length > 0) {
        await userAPI.markNotificationsRead(unreadIds);
        setNotifications(notifications.map(n => ({ ...n, read: true })));
      }
    } catch (error) {
      console.error('Error marking notifications read:', error);
    }
  };

  const handleClearAll = async () => {
    Alert.alert(
      'Clear All Notifications',
      'Are you sure you want to clear all notifications?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            try {
              await userAPI.clearNotifications();
              setNotifications([]);
            } catch (error) {
              Alert.alert('Error', 'Failed to clear notifications');
            }
          },
        },
      ]
    );
  };

  const resetNav = useNavigationReset();

  const handleLogout = async () => {
    await logout();
    resetNav();
  };

  const { t } = useT();
  const menuItems = [
    { icon: 'briefcase', label: t('menu.myWallet'), route: '/(user)/wallet' },
    { icon: 'clock', label: t('menu.jobHistory'), route: '/(user)/history' },
    { icon: 'user', label: t('menu.myProfile'), route: '/(user)/profile' },
    { icon: 'help-circle', label: t('menu.helpFeedback'), route: '/(user)/help-feedback' },
    { icon: 'message-square', label: t('menu.suggestionBox'), route: '/(user)/suggestions' },
    { icon: 'phone', label: t('menu.contactSupport'), route: '/(user)/contact-support' },
    { icon: 'truck', label: 'Become a Driver', route: '/(auth)/register' },
  ];

  return (
    <View style={styles.container}>
      <ReviewPrompt />
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => setShowMenu(true)}>
          <Feather name="menu" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Logo color="#FFFFFF" size="md" />
        </View>
        <TouchableOpacity onPress={() => setShowNotifications(true)} style={styles.notifButton}>
          <Feather name="bell" size={24} color={COLORS.white} />
          {unreadCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{unreadCount}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* Welcome Section */}
      <View style={styles.welcomeSection}>
        <Text style={styles.welcomeText}>Welcome, {user?.full_name}!</Text>
        <Text style={styles.welcomeSubtext}>
          {user?.currency_symbol} {user?.currency} - {user?.province}, {user?.country}
        </Text>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterWrapper}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContentContainer}>
          {STATUS_FILTERS.map((filter) => (
            <TouchableOpacity
              key={filter.id}
              style={[
                styles.filterTab,
                selectedFilter === filter.id && styles.filterTabActive,
              ]}
              onPress={() => setSelectedFilter(filter.id)}
            >
              <Text
                style={[
                  styles.filterText,
                  selectedFilter === filter.id && styles.filterTextActive,
                ]}
              >
                {filter.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Jobs List */}
      <ScrollView
        style={styles.jobsList}
        contentContainerStyle={styles.jobsContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {loading ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyText}>Loading...</Text>
          </View>
        ) : filteredJobs.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={64} color={COLORS.lightGray} />
            <Text style={styles.emptyTitle}>No jobs yet</Text>
            <Text style={styles.emptyText}>Create your first job to get started</Text>
          </View>
        ) : (
          filteredJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              onPress={() => router.push(`/(user)/job-details?id=${job.id}`)}
            />
          ))
        )}
      </ScrollView>

      {/* FAB */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 20 }]}
        onPress={() => router.push('/(user)/create-job')}
      >
        <Feather name="plus" size={28} color={COLORS.white} />
      </TouchableOpacity>

      {/* Menu Modal */}
      <Modal visible={showMenu} animationType="slide" transparent>
        <View style={styles.menuOverlay}>
          <View style={[styles.menuContainer, { paddingTop: insets.top + 20 }]}>
            <View style={styles.menuHeader}>
              <View style={styles.menuUserInfo}>
                <View style={styles.menuAvatar}>
                  <Feather name="user" size={32} color={COLORS.primary} />
                </View>
                <View>
                  <Text style={styles.menuUserName}>{user?.full_name} {user?.surname}</Text>
                  <Text style={styles.menuUserEmail}>{user?.email}</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setShowMenu(false)}>
                <Feather name="x" size={24} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.menuItems}>
              {menuItems.map((item, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.menuItem}
                  onPress={() => {
                    setShowMenu(false);
                    router.push(item.route as any);
                  }}
                >
                  <Feather name={item.icon as any} size={22} color={COLORS.darkGray} />
                  <Text style={styles.menuItemText}>{item.label}</Text>
                  <Feather name="chevron-right" size={20} color={COLORS.gray} />
                </TouchableOpacity>
              ))}
              {/* Language picker inside the menu */}
              <View style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
                <LanguagePicker />
              </View>
            </ScrollView>

            <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
              <Feather name="log-out" size={22} color={COLORS.danger} />
              <Text style={styles.logoutText}>Logout</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Notifications Full Screen */}
      <Modal visible={showNotifications} animationType="slide">
        <View style={[styles.notifFullScreen, { paddingTop: insets.top }]}>
          <View style={styles.notifHeader}>
            <TouchableOpacity onPress={() => setShowNotifications(false)} style={styles.notifBackBtn}>
              <Feather name="arrow-left" size={22} color={COLORS.black} />
            </TouchableOpacity>
            <Text style={styles.notifTitle}>Notifications</Text>
            <View style={{ width: 36 }} />
          </View>

          {notifications.length > 0 && (
            <View style={styles.notifActions}>
              {unreadCount > 0 && (
                <TouchableOpacity style={styles.markReadBtn} onPress={handleMarkAllRead}>
                  <Feather name="check-circle" size={16} color={COLORS.primary} />
                  <Text style={styles.markReadText}>Mark all read</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.clearAllBtn} onPress={handleClearAll}>
                <Feather name="trash-2" size={16} color={COLORS.danger} />
                <Text style={styles.clearAllText}>Clear all</Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView style={styles.notifList} contentContainerStyle={notifications.length === 0 ? { flex: 1 } : undefined}>
            {notifications.length === 0 ? (
              <View style={styles.emptyNotif}>
                <Feather name="bell-off" size={56} color={COLORS.lightGray} />
                <Text style={styles.emptyNotifTitle}>No Notifications</Text>
                <Text style={styles.emptyNotifText}>You&apos;re all caught up!</Text>
              </View>
            ) : (
              sortedNotifications.map((notif, index) => (
                <View
                  key={notif.id || index}
                  style={[styles.notifItem, !notif.read && styles.notifUnread]}
                >
                  <View style={[styles.notifIcon, !notif.read && { backgroundColor: COLORS.primary + '15' }]}>
                    <Feather
                      name={getNotifIcon(notif.type) as any}
                      size={20}
                      color={!notif.read ? COLORS.primary : COLORS.gray}
                    />
                  </View>
                  <View style={styles.notifContent}>
                    <Text style={[styles.notifMessage, !notif.read && styles.notifMessageUnread]}>{notif.message}</Text>
                    <Text style={styles.notifTime}>
                      {formatNotifTime(notif.created_at, now)}
                    </Text>
                  </View>
                  {!notif.read && <View style={styles.unreadDot} />}
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function getNotifIcon(type: string): string {
  const icons: Record<string, string> = {
    quote_received: 'file-text',
    payment_success: 'check-circle',
    credit_issued: 'dollar-sign',
    refund_credited: 'dollar-sign',
    new_message: 'message-circle',
    job_completed: 'check',
    late_report: 'alert-triangle',
  };
  return icons[type] || 'bell';
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    backgroundColor: COLORS.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  headerLogo: {
    width: 120,
    height: 36,
    borderRadius: 6,
  },
  notifButton: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -5,
    backgroundColor: COLORS.danger,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: 'bold',
  },
  welcomeSection: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingBottom: 20,
  },
  welcomeText: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.white,
  },
  welcomeSubtext: {
    fontSize: 13,
    color: COLORS.white,
    opacity: 0.8,
    marginTop: 4,
  },
  filterWrapper: {
    backgroundColor: COLORS.background,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  filterContentContainer: {
    alignItems: 'center',
  },
  filterTab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginRight: 8,
    borderRadius: 20,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  filterTabActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterText: {
    fontSize: 13,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  filterTextActive: {
    color: COLORS.white,
    fontWeight: '600',
  },
  jobsList: {
    flex: 1,
  },
  jobsContent: {
    padding: 16,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.darkGray,
    marginTop: 16,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 8,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 8,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  menuContainer: {
    width: width * 0.8,
    height: '100%',
    backgroundColor: COLORS.white,
  },
  menuHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  menuUserInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  menuAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuUserName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  menuUserEmail: {
    fontSize: 13,
    color: COLORS.gray,
  },
  menuItems: {
    flex: 1,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    gap: 16,
  },
  menuItemText: {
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
  notifFullScreen: {
    flex: 1,
    backgroundColor: COLORS.white,
  },
  notifHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  notifBackBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
  },
  notifActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  markReadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  markReadText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '600',
  },
  clearAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  clearAllText: {
    fontSize: 13,
    color: COLORS.danger,
    fontWeight: '600',
  },
  notifList: {
    flex: 1,
    padding: 16,
  },
  emptyNotif: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyNotifTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.darkGray,
    marginTop: 16,
  },
  emptyNotifText: {
    marginTop: 6,
    fontSize: 14,
    color: COLORS.gray,
  },
  notifItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: 8,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.background,
  },
  notifUnread: {
    backgroundColor: COLORS.primary + '08',
    borderLeftWidth: 3,
    borderLeftColor: COLORS.primary,
  },
  notifIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  notifContent: {
    flex: 1,
  },
  notifMessage: {
    fontSize: 14,
    color: COLORS.darkGray,
    marginBottom: 4,
    lineHeight: 20,
  },
  notifMessageUnread: {
    fontWeight: '600',
    color: COLORS.black,
  },
  notifTime: {
    fontSize: 12,
    color: COLORS.gray,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
    marginLeft: 8,
  },
});
