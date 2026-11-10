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
  Linking,
  Image,
  BackHandler,
  Platform,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Logo } from '../../src/components/Logo';
import { ReviewPrompt } from '../../src/components/ReviewPrompt';
import { COLORS, SIZES, VEHICLE_TYPES, ITEM_TYPES, getVehicleIcon } from '../../src/constants/theme';
import { JobCard } from '../../src/components/JobCard';
import { useAuthStore } from '../../src/store/authStore';
import { useT } from '../../src/store/languageStore';
import { LanguagePicker } from '../../src/components/LanguagePicker';
import { driverAPI, userAPI } from '../../src/services/api';
import { formatNotifTime, useNow } from '../../src/utils/relativeTime';
import { useNavigationReset } from '../../src/hooks/useNavigationReset';

const { width } = Dimensions.get('window');
const AUTO_REFRESH_INTERVAL = 30000; // 30 seconds

export default function DriverDashboard() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuthStore();
  const resetNav = useNavigationReset();

  const [activeTab, setActiveTab] = useState<'available' | 'my_jobs'>('available');
  const [availableJobs, setAvailableJobs] = useState<any[]>([]);
  const [myJobs, setMyJobs] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [showLateReportModal, setShowLateReportModal] = useState(false);
  const [activeLateReport, setActiveLateReport] = useState<any>(null);
  const lateReportShown = React.useRef(false);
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

  // ─── Verification gate ─────────────────────────────────────────────
  // Auto-redirect drivers who registered but never uploaded documents to the
  // verification screen.
  const declineModalDismissed = React.useRef(false);
  const [showDeclineModal, setShowDeclineModal] = useState(false);

  useEffect(() => {
    if (!user || user.user_type !== 'driver') return;

    const status = user.verification_status;
    const hasDocs = user.verification_docs_uploaded;

    // Case A: registered but no docs ever uploaded → straight to verification.
    if (!user.is_verified && (status === 'pending' || !status) && !hasDocs) {
      router.replace('/(driver)/verification');
      return;
    }

    // Case B: declined → show modal with the reason (only once per session).
    if (status === 'declined' && user.decline_reason && !declineModalDismissed.current) {
      setShowDeclineModal(true);
    }
  }, [user?.verification_status, user?.verification_docs_uploaded, user?.is_verified, user?.decline_reason]);

  const loadData = async () => {
    try {
      if (!user?.is_verified) {
        setLoading(false);
        return;
      }
      const [availableRes, myJobsRes, notifRes] = await Promise.all([
        driverAPI.getAvailableJobs(),
        driverAPI.getMyJobs(),
        userAPI.getNotifications(),
      ]);
      setAvailableJobs(availableRes.data);
      setMyJobs(myJobsRes.data);
      setNotifications(notifRes.data.notifications || []);
      
      // Check for active late reports — only show modal once
      if (!lateReportShown.current) {
        try {
          const lateRes = await driverAPI.getLateReports();
          if (lateRes.data && lateRes.data.length > 0) {
            lateReportShown.current = true;
            setActiveLateReport(lateRes.data[0]);
            setShowLateReportModal(true);
            // Acknowledge immediately so it won't show again
            try { await driverAPI.acknowledgeLateReport(lateRes.data[0].id); } catch(e) {}
          }
        } catch (e) {
          console.log('Late reports check:', e);
        }
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    
    // Auto refresh every 30 seconds
    const interval = setInterval(loadData, AUTO_REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, [user?.is_verified]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, []);

  const filteredJobs = availableJobs.filter(
    (job) => vehicleFilter === 'all' || job.vehicle_type === vehicleFilter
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

  const handleLogout = async () => {
    await logout();
    resetNav();
  };

  const { t } = useT();
  const menuItems = [
    { icon: 'briefcase', label: t('menu.myWallet'), route: '/(driver)/wallet' },
    { icon: 'clock', label: t('menu.jobHistory'), route: '/(driver)/history' },
    { icon: 'user', label: t('menu.myProfile'), route: '/(driver)/profile' },
    { icon: 'truck', label: t('menu.vehiclePhoto'), route: '/(driver)/profile' },
    { icon: 'bar-chart-2', label: t('menu.analytics'), route: '/(driver)/analytics' },
    { icon: 'help-circle', label: t('menu.helpFeedback'), route: '/(driver)/help-feedback' },
    { icon: 'message-square', label: t('menu.suggestionBox'), route: '/(driver)/suggestions' },
    { icon: 'phone', label: t('menu.contactSupport'), route: '/(driver)/contact-support' },
  ];

  // Show verification required screen
  if (!user?.is_verified && user?.verification_status !== 'approved') {
    const isDeclined = user?.verification_status === 'declined';
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <View style={styles.headerCenter}>
            <Logo color="#FFFFFF" size="md" />
          </View>
        </View>
        
        <View style={styles.verificationRequired}>
          <View style={styles.verificationIcon}>
            <Feather
              name={isDeclined ? 'alert-octagon' : 'shield'}
              size={48}
              color={isDeclined ? COLORS.danger : COLORS.warning}
            />
          </View>
          <Text style={styles.verificationTitle}>
            {isDeclined
              ? 'Verification Declined'
              : user?.verification_status === 'pending'
                ? 'Verification Pending'
                : 'Verification Required'}
          </Text>
          <Text style={styles.verificationText}>
            {isDeclined
              ? (user?.decline_reason || 'Your verification was declined. Please review and re-upload your documents.')
              : user?.verification_status === 'pending'
                ? 'We will verify your documents in the next 24 to 48 hours.'
                : 'Please submit your verification documents to start receiving jobs.'}
          </Text>
          {(isDeclined || user?.verification_status !== 'pending') && (
            <TouchableOpacity
              style={styles.verifyButton}
              onPress={() => router.push('/(driver)/verification')}
            >
              <Text style={styles.verifyButtonText}>
                {isDeclined ? 'Re-upload Documents' : 'Submit Documents'}
              </Text>
              <Feather name="arrow-right" size={20} color={COLORS.white} />
            </TouchableOpacity>
          )}
        </View>

        {/* Decline reason modal — shown automatically the first time a declined
            driver opens the app, then dismissible. */}
        <Modal
          visible={showDeclineModal && isDeclined}
          transparent
          animationType="fade"
          onRequestClose={() => { setShowDeclineModal(false); declineModalDismissed.current = true; }}
        >
          <View style={styles.declineOverlay}>
            <View style={styles.declineCard}>
              <View style={styles.declineIconWrap}>
                <Feather name="alert-octagon" size={32} color={COLORS.danger} />
              </View>
              <Text style={styles.declineTitle}>Verification Declined</Text>
              <Text style={styles.declineLabel}>Admin&apos;s message:</Text>
              <Text style={styles.declineReason}>
                {user?.decline_reason || 'No reason provided.'}
              </Text>
              <TouchableOpacity
                style={styles.declineCta}
                onPress={() => {
                  setShowDeclineModal(false);
                  declineModalDismissed.current = true;
                  router.push('/(driver)/verification');
                }}
              >
                <Feather name="upload-cloud" size={18} color={COLORS.white} />
                <Text style={styles.declineCtaText}>Re-upload Documents</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.declineLater}
                onPress={() => { setShowDeclineModal(false); declineModalDismissed.current = true; }}
              >
                <Text style={styles.declineLaterText}>Later</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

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
        <View style={styles.verifiedBadge}>
          <Feather name="check-circle" size={14} color={COLORS.white} />
          <Text style={styles.verifiedText}>Verified Driver</Text>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'available' && styles.tabActive]}
          onPress={() => setActiveTab('available')}
        >
          <Text style={[styles.tabText, activeTab === 'available' && styles.tabTextActive]}>
            Available Jobs ({availableJobs.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'my_jobs' && styles.tabActive]}
          onPress={() => setActiveTab('my_jobs')}
        >
          <Text style={[styles.tabText, activeTab === 'my_jobs' && styles.tabTextActive]}>
            My Jobs ({myJobs.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Vehicle Filter (for available jobs) */}
      {activeTab === 'available' && (
        <View style={styles.filterWrapper}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContentContainer}>
            <TouchableOpacity
              style={[styles.filterChip, vehicleFilter === 'all' && styles.filterChipActive]}
              onPress={() => setVehicleFilter('all')}
            >
              <Text style={[styles.filterChipText, vehicleFilter === 'all' && styles.filterChipTextActive]}>
                All
              </Text>
            </TouchableOpacity>
            {VEHICLE_TYPES.map((type) => (
              <TouchableOpacity
                key={type.id}
                style={[styles.filterChip, vehicleFilter === type.id && styles.filterChipActive]}
                onPress={() => setVehicleFilter(type.id)}
              >
                <Text style={[styles.filterChipText, vehicleFilter === type.id && styles.filterChipTextActive]}>
                  {type.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Refresh Button */}
      {activeTab === 'available' && (
        <TouchableOpacity style={styles.refreshButton} onPress={onRefresh}>
          <Feather name="refresh-cw" size={16} color={COLORS.primary} />
          <Text style={styles.refreshText}>Refresh (auto: 30s)</Text>
        </TouchableOpacity>
      )}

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
        ) : activeTab === 'available' ? (
          filteredJobs.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={64} color={COLORS.lightGray} />
              <Text style={styles.emptyTitle}>No available jobs</Text>
              <Text style={styles.emptyText}>New jobs will appear here</Text>
            </View>
          ) : (
            filteredJobs.map((job) => (
              <JobCard
                key={job.id}
                job={job}
                showStatus={false}
                onPress={() => router.push(`/(driver)/job-details?id=${job.id}`)}
              />
            ))
          )
        ) : myJobs.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="briefcase" size={64} color={COLORS.lightGray} />
            <Text style={styles.emptyTitle}>No active jobs</Text>
            <Text style={styles.emptyText}>Jobs you quote on will appear here</Text>
          </View>
        ) : (
          myJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              onPress={() => router.push(`/(driver)/job-details?id=${job.id}`)}
            />
          ))
        )}
      </ScrollView>

      {/* Menu Modal */}
      <Modal visible={showMenu} animationType="slide" transparent>
        <View style={styles.menuOverlay}>
          <View style={[styles.menuContainer, { paddingTop: insets.top + 20 }]}>
            <View style={styles.menuHeader}>
              <View style={styles.menuUserInfo}>
                <View style={styles.menuAvatar}>
                  {/* Vehicle icon reflects the driver's chosen vehicle_type
                      dynamically via MaterialCommunityIcons; falls back to a
                      generic truck if the profile has no vehicle_type set. */}
                  <MaterialCommunityIcons
                    name={getVehicleIcon(user?.vehicle_type || '') as any}
                    size={32}
                    color={COLORS.primary}
                  />
                </View>
                <View>
                  <Text style={styles.menuUserName}>{user?.full_name} {user?.surname}</Text>
                  <Text style={styles.menuUserEmail}>
                    {VEHICLE_TYPES.find(v => v.id === user?.vehicle_type)?.label
                      || user?.vehicle_type
                      || 'Vehicle not set'}
                  </Text>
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

      {/* Late Report Alert Modal */}
      <Modal visible={showLateReportModal} transparent animationType="fade">
        <View style={styles.lateOverlay}>
          <View style={styles.lateModal}>
            <View style={styles.lateIconCircle}>
              <Feather name="alert-triangle" size={40} color={COLORS.danger} />
            </View>
            <Text style={styles.lateTitle}>Late Report</Text>
            <Text style={styles.lateMessage}>
              You have been reported late by the user. Contact the user immediately.
            </Text>
            {activeLateReport?.user_name && (
              <Text style={styles.lateUserName}>
                Customer: {activeLateReport.user_name}
              </Text>
            )}
            <View style={styles.lateButtons}>
              {activeLateReport?.user_phone ? (
                <TouchableOpacity
                  style={styles.lateCallBtn}
                  onPress={() => {
                    Linking.openURL(`tel:${activeLateReport.user_phone}`);
                    setShowLateReportModal(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Feather name="phone-call" size={20} color={COLORS.white} />
                  <Text style={styles.lateCallText}>Call User</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={styles.lateDetailsBtn}
                onPress={() => {
                  setShowLateReportModal(false);
                  if (activeLateReport?.job_id) {
                    router.push(`/(driver)/job-details?id=${activeLateReport.job_id}`);
                  }
                }}
                activeOpacity={0.7}
              >
                <Feather name="user" size={20} color={COLORS.primary} />
                <Text style={styles.lateDetailsText}>See User Contact Details</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function getNotifIcon(type: string): string {
  const icons: Record<string, string> = {
    new_job: 'briefcase',
    quote_accepted: 'check-circle',
    payment_received: 'dollar-sign',
    job_completed: 'check',
    late_report: 'alert-triangle',
    account_blocked: 'slash',
    new_message: 'message-circle',
    verification_approved: 'shield',
    verification_declined: 'x-circle',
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
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  verifiedText: {
    fontSize: 12,
    color: COLORS.white,
  },
  verificationRequired: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  verificationIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.warning + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  verificationTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: COLORS.black,
    marginBottom: 12,
  },
  verificationText: {
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: SIZES.radius,
  },
  verifyButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  declineOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  declineCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 24,
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
  },
  declineIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.danger + '18',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  declineTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
    marginBottom: 12,
    textAlign: 'center',
  },
  declineLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.gray,
    alignSelf: 'flex-start',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  declineReason: {
    fontSize: 14,
    color: COLORS.darkGray,
    lineHeight: 20,
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    width: '100%',
    marginBottom: 18,
  },
  declineCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 20,
    paddingVertical: 13,
    borderRadius: SIZES.radius,
    width: '100%',
  },
  declineCtaText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.white,
  },
  declineLater: {
    marginTop: 10,
    paddingVertical: 8,
  },
  declineLaterText: {
    color: COLORS.gray,
    fontSize: 13,
    fontWeight: '500',
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: COLORS.primary,
  },
  tabText: {
    fontSize: 14,
    color: COLORS.gray,
  },
  tabTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  filterWrapper: {
    backgroundColor: COLORS.background,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  filterContentContainer: {
    alignItems: 'center',
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    marginRight: 8,
    borderRadius: 20,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  filterChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterChipText: {
    fontSize: 13,
    color: COLORS.darkGray,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: COLORS.white,
    fontWeight: '600',
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    backgroundColor: COLORS.primaryLight + '20',
  },
  refreshText: {
    fontSize: 13,
    color: COLORS.primary,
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
    textTransform: 'capitalize',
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
  lateOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  lateModal: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 28,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  lateIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.danger + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  lateTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.danger,
    marginBottom: 12,
  },
  lateMessage: {
    fontSize: 15,
    color: COLORS.darkGray,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 8,
  },
  lateUserName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 20,
  },
  lateButtons: {
    width: '100%',
    gap: 10,
  },
  lateCallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    gap: 10,
  },
  lateCallText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  lateDetailsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    gap: 10,
  },
  lateDetailsText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.primary,
  },
});
