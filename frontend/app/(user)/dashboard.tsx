import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, JOB_STATUS_COLORS, JOB_STATUS_LABELS } from '../../src/constants/theme';
import { JobCard } from '../../src/components/JobCard';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/authStore';
import { jobAPI, userAPI } from '../../src/services/api';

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

  const handleLogout = async () => {
    await logout();
    router.replace('/');
  };

  const menuItems = [
    { icon: 'briefcase', label: 'My Wallet', route: '/(user)/wallet' },
    { icon: 'clock', label: 'Job History', route: '/(user)/history' },
    { icon: 'user', label: 'My Profile', route: '/(user)/profile' },
    { icon: 'help-circle', label: 'Help & Feedback', route: '/(user)/suggestions' },
    { icon: 'message-square', label: 'Suggestions/Complaints', route: '/(user)/suggestions' },
    { icon: 'phone', label: 'Contact Support', route: '/(user)/suggestions' },
    { icon: 'truck', label: 'Become a Driver', route: '/(auth)/register' },
  ];

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => setShowMenu(true)}>
          <Feather name="menu" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Feather name="truck" size={24} color={COLORS.white} />
          <Text style={styles.headerTitle}>Mover</Text>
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
            </ScrollView>

            <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
              <Feather name="log-out" size={22} color={COLORS.danger} />
              <Text style={styles.logoutText}>Logout</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Notifications Modal */}
      <Modal visible={showNotifications} animationType="slide" transparent>
        <View style={styles.notifOverlay}>
          <View style={[styles.notifContainer, { paddingTop: insets.top + 20 }]}>
            <View style={styles.notifHeader}>
              <Text style={styles.notifTitle}>Notifications</Text>
              <TouchableOpacity onPress={() => setShowNotifications(false)}>
                <Feather name="x" size={24} color={COLORS.black} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.notifList}>
              {notifications.length === 0 ? (
                <View style={styles.emptyNotif}>
                  <Feather name="bell-off" size={48} color={COLORS.lightGray} />
                  <Text style={styles.emptyNotifText}>No notifications</Text>
                </View>
              ) : (
                notifications.map((notif, index) => (
                  <View
                    key={index}
                    style={[styles.notifItem, !notif.read && styles.notifUnread]}
                  >
                    <View style={styles.notifIcon}>
                      <Feather
                        name={getNotifIcon(notif.type)}
                        size={20}
                        color={COLORS.primary}
                      />
                    </View>
                    <View style={styles.notifContent}>
                      <Text style={styles.notifMessage}>{notif.message}</Text>
                      <Text style={styles.notifTime}>
                        {new Date(notif.created_at).toLocaleDateString()}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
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
    new_message: 'message-circle',
    job_completed: 'check',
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
  notifOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  notifContainer: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
  },
  notifHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  notifTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
  },
  notifList: {
    padding: 16,
  },
  emptyNotif: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyNotifText: {
    marginTop: 12,
    fontSize: 14,
    color: COLORS.gray,
  },
  notifItem: {
    flexDirection: 'row',
    padding: 12,
    marginBottom: 8,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.background,
  },
  notifUnread: {
    backgroundColor: COLORS.primaryLight + '20',
  },
  notifIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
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
  },
  notifTime: {
    fontSize: 12,
    color: COLORS.gray,
  },
});
