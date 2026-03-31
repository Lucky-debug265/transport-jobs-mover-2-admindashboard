import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { COLORS, SIZES } from '../../src/constants/theme';
import { adminAPI } from '../../src/services/api';

type Tab = 'reports' | 'blocked';

interface LateReport {
  id: string;
  driver_name: string;
  user_name: string;
  job_id: string;
  pickup_date: string;
  pickup_time: string;
  status: string;
  created_at: string;
}

interface Offender {
  driver_id: string;
  driver_name: string;
  report_count: number;
  phone: string;
  email: string;
  is_blocked: boolean;
  block_reason: string;
  reports: Array<{
    job_id: string;
    user_name: string;
    pickup_date: string;
    created_at: string;
  }>;
}

interface BlockedDriver {
  driver_id: string;
  driver_name: string;
  email: string;
  phone: string;
  blocked_until: string;
  report_count: number;
}

export default function LateReportsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<Tab>('reports');
  const [reports, setReports] = useState<LateReport[]>([]);
  const [offenders, setOffenders] = useState<Offender[]>([]);
  const [blockedDrivers, setBlockedDrivers] = useState<BlockedDriver[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [blockingId, setBlockingId] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const loadData = async () => {
    try {
      if (activeTab === 'reports') {
        const [reportsRes, offendersRes, blockedRes] = await Promise.all([
          adminAPI.getLateReports(),
          adminAPI.getLateOffenders(),
          adminAPI.getLateBlockedDrivers(),
        ]);
        setReports(reportsRes.data);
        setOffenders(offendersRes.data);
        setBlockedDrivers(blockedRes.data);
      } else {
        const [blockedRes, offendersRes] = await Promise.all([
          adminAPI.getLateBlockedDrivers(),
          adminAPI.getLateOffenders(),
        ]);
        setBlockedDrivers(blockedRes.data);
        setOffenders(offendersRes.data);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [activeTab]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [activeTab]);

  const handleBlockDriver = (driver: Offender) => {
    Alert.alert(
      'Block Driver for 2 Weeks',
      `Block ${driver.driver_name} for 2 weeks due to ${driver.report_count} late reports this month? They will receive a notification.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block for 2 Weeks',
          style: 'destructive',
          onPress: async () => {
            setBlockingId(driver.driver_id);
            try {
              const res = await adminAPI.blockDriverLate(driver.driver_id);
              Alert.alert('Driver Blocked', res.data.message || 'Driver has been blocked for 2 weeks.');
              loadData();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to block driver');
            } finally {
              setBlockingId(null);
            }
          },
        },
      ]
    );
  };

  const handleUnblockDriver = (driver: BlockedDriver) => {
    Alert.alert(
      'Unblock Driver',
      `Are you sure you want to unblock ${driver.driver_name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            setUnblockingId(driver.driver_id);
            try {
              await adminAPI.unblockDriver(driver.driver_id);
              Alert.alert('Unblocked', `${driver.driver_name} has been unblocked.`);
              loadData();
            } catch (error: any) {
              Alert.alert('Error', error.response?.data?.detail || 'Failed to unblock driver');
            } finally {
              setUnblockingId(null);
            }
          },
        },
      ]
    );
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getRemainingDays = (blockedUntil: string) => {
    const diff = new Date(blockedUntil).getTime() - Date.now();
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
    return days > 0 ? `${days} days left` : 'Expiring soon';
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Late Reports</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Feather name="refresh-cw" size={22} color={COLORS.white} />
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'reports' && styles.tabActive]}
          onPress={() => setActiveTab('reports')}
          activeOpacity={0.7}
        >
          <Feather name="alert-triangle" size={16} color={activeTab === 'reports' ? COLORS.primary : COLORS.gray} />
          <Text style={[styles.tabText, activeTab === 'reports' && styles.tabTextActive]}>
            Reports
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'blocked' && styles.tabActive]}
          onPress={() => setActiveTab('blocked')}
          activeOpacity={0.7}
        >
          <Feather name="slash" size={16} color={activeTab === 'blocked' ? COLORS.danger : COLORS.gray} />
          <Text style={[styles.tabText, activeTab === 'blocked' && styles.tabTextActive]}>
            Blocked Drivers
          </Text>
          {blockedDrivers.length > 0 && activeTab !== 'blocked' && (
            <View style={styles.tabBadge}>
              <Text style={styles.tabBadgeText}>{blockedDrivers.length}</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      ) : (
        <ScrollView
          style={styles.content}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />
          }
        >
          {activeTab === 'reports' ? (
            <>
              {/* Repeat Offenders Section */}
              {offenders.length > 0 && (
                <View style={styles.offendersSection}>
                  <View style={styles.offendersTitleRow}>
                    <Feather name="alert-octagon" size={18} color={COLORS.danger} />
                    <Text style={styles.offendersTitle}>
                      Repeat Offenders ({offenders.length})
                    </Text>
                  </View>
                  <Text style={styles.offendersSubtitle}>
                    Drivers with 3+ late reports this month
                  </Text>

                  {offenders.map((offender) => (
                    <View key={offender.driver_id} style={styles.offenderCard}>
                      <View style={styles.offenderHeader}>
                        <View style={styles.offenderAvatar}>
                          <Feather name="user-x" size={20} color={COLORS.danger} />
                        </View>
                        <View style={styles.offenderInfo}>
                          <Text style={styles.offenderName}>{offender.driver_name}</Text>
                          <Text style={styles.offenderMeta}>
                            {offender.report_count} late reports this month
                          </Text>
                          {offender.phone ? (
                            <Text style={styles.offenderContact}>{offender.phone}</Text>
                          ) : null}
                        </View>
                        <View style={styles.countBadge}>
                          <Text style={styles.countBadgeText}>{offender.report_count}x</Text>
                        </View>
                      </View>

                      {/* Recent reports for this offender */}
                      <View style={styles.offenderReports}>
                        {offender.reports.slice(0, 3).map((r, idx) => (
                          <View key={idx} style={styles.miniReport}>
                            <Feather name="clock" size={12} color={COLORS.gray} />
                            <Text style={styles.miniReportText}>
                              {r.user_name} · {r.pickup_date} · {formatDate(r.created_at).split(',')[0]}
                            </Text>
                          </View>
                        ))}
                        {offender.reports.length > 3 && (
                          <Text style={styles.moreReports}>
                            +{offender.reports.length - 3} more reports
                          </Text>
                        )}
                      </View>

                      {/* Block Button */}
                      {offender.is_blocked ? (
                        <View style={styles.alreadyBlocked}>
                          <Feather name="slash" size={14} color={COLORS.danger} />
                          <Text style={styles.alreadyBlockedText}>Already Blocked</Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={styles.blockBtn}
                          onPress={() => handleBlockDriver(offender)}
                          disabled={blockingId === offender.driver_id}
                          activeOpacity={0.7}
                        >
                          <Feather name="slash" size={16} color={COLORS.white} />
                          <Text style={styles.blockBtnText}>
                            {blockingId === offender.driver_id ? 'Blocking...' : 'Block for 2 Weeks'}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))}
                </View>
              )}

              {/* All Late Reports */}
              <Text style={styles.sectionTitle}>
                All Late Reports ({reports.length})
              </Text>

              {reports.map((report, index) => (
                <View key={report.id || index} style={styles.reportCard}>
                  <View style={styles.reportHeader}>
                    <View style={styles.driverIcon}>
                      <Feather name="alert-triangle" size={20} color={COLORS.danger} />
                    </View>
                    <View style={styles.driverInfo}>
                      <Text style={styles.driverName}>{report.driver_name}</Text>
                      <Text style={styles.reportedBy}>Reported by: {report.user_name}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor:
                            report.status === 'resolved' ? COLORS.primary : COLORS.warning,
                        },
                      ]}
                    >
                      <Text style={styles.statusText}>
                        {report.status === 'resolved' ? 'Resolved' : 'Pending'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.reportDetails}>
                    <View style={styles.detailRow}>
                      <Feather name="briefcase" size={14} color={COLORS.gray} />
                      <Text style={styles.detailText}>Job #{report.job_id?.slice(0, 8)}</Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Feather name="calendar" size={14} color={COLORS.gray} />
                      <Text style={styles.detailText}>
                        Scheduled: {report.pickup_date} at {report.pickup_time}
                      </Text>
                    </View>
                    <View style={styles.detailRow}>
                      <Feather name="clock" size={14} color={COLORS.gray} />
                      <Text style={styles.detailText}>
                        Reported: {formatDate(report.created_at)}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}

              {reports.length === 0 && (
                <View style={styles.emptyState}>
                  <Feather name="check-circle" size={48} color={COLORS.lightGray} />
                  <Text style={styles.emptyText}>No late reports</Text>
                </View>
              )}
            </>
          ) : (
            <>
              {/* Blocked Drivers Tab */}
              {blockedDrivers.length === 0 ? (
                <View style={styles.emptyState}>
                  <Feather name="check-circle" size={48} color={COLORS.lightGray} />
                  <Text style={styles.emptyText}>No drivers currently blocked for late reports</Text>
                </View>
              ) : (
                blockedDrivers.map((driver) => (
                  <View key={driver.driver_id} style={styles.blockedCard}>
                    <View style={styles.blockedHeader}>
                      <View style={styles.blockedAvatar}>
                        <Feather name="slash" size={22} color={COLORS.white} />
                      </View>
                      <View style={styles.blockedInfo}>
                        <Text style={styles.blockedName}>{driver.driver_name}</Text>
                        <Text style={styles.blockedMeta}>{driver.email}</Text>
                        {driver.phone ? (
                          <Text style={styles.blockedMeta}>{driver.phone}</Text>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.blockedDetails}>
                      <View style={styles.blockedDetailRow}>
                        <Feather name="alert-triangle" size={14} color={COLORS.danger} />
                        <Text style={styles.blockedDetailText}>
                          {driver.report_count} total late report{driver.report_count !== 1 ? 's' : ''}
                        </Text>
                      </View>
                      <View style={styles.blockedDetailRow}>
                        <Feather name="calendar" size={14} color={COLORS.gray} />
                        <Text style={styles.blockedDetailText}>
                          Blocked until: {formatDate(driver.blocked_until)}
                        </Text>
                      </View>
                      <View style={styles.blockedDetailRow}>
                        <Feather name="clock" size={14} color={COLORS.warning} />
                        <Text style={[styles.blockedDetailText, { color: COLORS.warning, fontWeight: '600' }]}>
                          {getRemainingDays(driver.blocked_until)}
                        </Text>
                      </View>
                    </View>

                    <TouchableOpacity
                      style={styles.unblockBtn}
                      onPress={() => handleUnblockDriver(driver)}
                      disabled={unblockingId === driver.driver_id}
                      activeOpacity={0.7}
                    >
                      <Feather name="unlock" size={16} color={COLORS.white} />
                      <Text style={styles.unblockBtnText}>
                        {unblockingId === driver.driver_id ? 'Unblocking...' : 'Unblock Driver'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>
      )}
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
    fontSize: 18,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    gap: 6,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: COLORS.primary,
  },
  tabText: {
    fontSize: 14,
    color: COLORS.gray,
    fontWeight: '500',
  },
  tabTextActive: {
    color: COLORS.black,
    fontWeight: '600',
  },
  tabBadge: {
    backgroundColor: COLORS.danger,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 4,
  },
  tabBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: COLORS.white,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },

  // Offenders Section
  offendersSection: {
    marginBottom: 24,
  },
  offendersTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  offendersTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.danger,
  },
  offendersSubtitle: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 4,
    marginBottom: 12,
  },
  offenderCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.danger,
  },
  offenderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  offenderAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.danger + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  offenderInfo: {
    flex: 1,
    marginLeft: 12,
  },
  offenderName: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.black,
  },
  offenderMeta: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  offenderContact: {
    fontSize: 12,
    color: COLORS.darkGray,
    marginTop: 1,
  },
  countBadge: {
    backgroundColor: COLORS.danger,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  countBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  offenderReports: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 10,
    marginTop: 12,
    gap: 6,
  },
  miniReport: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  miniReportText: {
    fontSize: 12,
    color: COLORS.darkGray,
    flex: 1,
  },
  moreReports: {
    fontSize: 11,
    color: COLORS.gray,
    fontStyle: 'italic',
    marginTop: 2,
  },
  blockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.danger,
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    gap: 8,
    marginTop: 12,
  },
  blockBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
  },
  alreadyBlocked: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.danger + '15',
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    gap: 8,
    marginTop: 12,
  },
  alreadyBlockedText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.danger,
  },

  // All Reports
  sectionTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  reportCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  driverIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.danger + '20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInfo: {
    flex: 1,
    marginLeft: 12,
  },
  driverName: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.black,
  },
  reportedBy: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: '600',
  },
  reportDetails: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: SIZES.radius,
    gap: 8,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailText: {
    fontSize: 13,
    color: COLORS.darkGray,
  },
  emptyState: {
    alignItems: 'center',
    padding: 48,
  },
  emptyText: {
    marginTop: 12,
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
  },

  // Blocked Drivers Tab
  blockedCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.danger,
  },
  blockedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  blockedAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockedInfo: {
    flex: 1,
    marginLeft: 12,
  },
  blockedName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  blockedMeta: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  blockedDetails: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 12,
    marginTop: 12,
    gap: 8,
  },
  blockedDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  blockedDetailText: {
    fontSize: 13,
    color: COLORS.darkGray,
  },
  unblockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    gap: 8,
    marginTop: 12,
  },
  unblockBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.white,
  },
});
