import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { adminAPI } from '../../src/services/api';

const { width } = Dimensions.get('window');

interface JobStarted {
  id: string;
  job_id_short: string;
  user_name: string;
  driver_name: string;
  amount_paid: number;
  currency_symbol: string;
  currency: string;
  item_type: string;
  status: string;
  job_started: boolean;
  job_started_at: string | null;
  completed: boolean;
  completed_at: string | null;
  pickup_location: string;
  dropoff_location: string;
  pickup_date: string;
}

const ITEM_TYPE_LABELS: Record<string, string> = {
  furniture_moving: 'Furniture',
  office_equipment: 'Office Equipment',
  boxes: 'Boxes',
  appliances: 'Appliances',
  vehicle_transport: 'Vehicle Transport',
  construction: 'Construction',
  garden_waste: 'Garden Waste',
  rubble_removal: 'Rubble Removal',
};

export default function JobsStartedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [jobs, setJobs] = useState<JobStarted[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = async () => {
    try {
      const response = await adminAPI.getJobsStarted();
      setJobs(response.data);
    } catch (error) {
      console.error('Error loading jobs started:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    // Auto-refresh every 30 seconds
    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, []);

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={() => router.back()}>
            <Feather name="arrow-left" size={24} color={COLORS.white} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Jobs Started</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.primary} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity onPress={() => router.back()}>
          <Feather name="arrow-left" size={24} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Jobs Started</Text>
        <TouchableOpacity onPress={onRefresh}>
          <Feather name="refresh-cw" size={22} color={COLORS.white} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />
        }
      >
        {/* Summary */}
        <View style={styles.summaryRow}>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.info }]}>
            <Text style={styles.summaryValue}>{jobs.length}</Text>
            <Text style={styles.summaryLabel}>Total</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.warning }]}>
            <Text style={styles.summaryValue}>
              {jobs.filter((j) => !j.job_started && !j.completed).length}
            </Text>
            <Text style={styles.summaryLabel}>Awaiting Start</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.primary }]}>
            <Text style={styles.summaryValue}>
              {jobs.filter((j) => j.job_started && !j.completed).length}
            </Text>
            <Text style={styles.summaryLabel}>In Progress</Text>
          </View>
          <View style={[styles.summaryCard, { backgroundColor: COLORS.success }]}>
            <Text style={styles.summaryValue}>
              {jobs.filter((j) => j.completed).length}
            </Text>
            <Text style={styles.summaryLabel}>Completed</Text>
          </View>
        </View>

        {jobs.length === 0 && (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={48} color={COLORS.gray} />
            <Text style={styles.emptyText}>No active or recently completed jobs</Text>
          </View>
        )}

        {jobs.map((job) => (
          <View key={job.id} style={styles.jobCard}>
            {/* Top: Badge + Job ID */}
            <View style={styles.jobCardTop}>
              <Text style={styles.jobIdText}>Job #{job.job_id_short}</Text>
              {job.completed ? (
                <View style={[styles.badge, styles.badgeCompleted]}>
                  <Text style={styles.badgeText}>Completed</Text>
                </View>
              ) : job.job_started ? (
                <View style={[styles.badge, styles.badgeInProgress]}>
                  <Text style={styles.badgeText}>In Progress</Text>
                </View>
              ) : (
                <View style={[styles.badge, styles.badgePaid]}>
                  <Text style={styles.badgeText}>Paid</Text>
                </View>
              )}
            </View>

            <View style={styles.jobDivider} />

            {/* User & Driver */}
            <View style={styles.personRow}>
              <View style={styles.personIconWrap}>
                <Feather name="user" size={14} color={COLORS.info} />
              </View>
              <View style={styles.personInfo}>
                <Text style={styles.personLabel}>User</Text>
                <Text style={styles.personName}>{job.user_name}</Text>
              </View>
            </View>
            <View style={styles.personRow}>
              <View style={[styles.personIconWrap, { backgroundColor: COLORS.primary + '15' }]}>
                <Feather name="truck" size={14} color={COLORS.primary} />
              </View>
              <View style={styles.personInfo}>
                <Text style={styles.personLabel}>Driver</Text>
                <Text style={styles.personName}>{job.driver_name}</Text>
              </View>
            </View>

            {/* Amount */}
            <View style={styles.amountRow}>
              <Text style={styles.amountLabel}>Amount Paid</Text>
              <Text style={styles.amountValue}>
                {job.currency_symbol}{job.amount_paid.toFixed(2)}
              </Text>
            </View>

            <View style={styles.jobDivider} />

            {/* Checkboxes */}
            <View style={styles.checkboxSection}>
              <View style={styles.checkboxRow}>
                <View
                  style={[
                    styles.checkbox,
                    job.job_started && styles.checkboxChecked,
                  ]}
                >
                  {job.job_started && (
                    <Feather name="check" size={14} color={COLORS.white} />
                  )}
                </View>
                <Text style={[styles.checkboxLabel, job.job_started && styles.checkboxLabelActive]}>
                  Starting Job
                </Text>
                {job.job_started && job.job_started_at && (
                  <Text style={styles.checkboxTime}>
                    {new Date(job.job_started_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                )}
              </View>

              <View style={styles.checkboxRow}>
                <View
                  style={[
                    styles.checkbox,
                    job.completed && styles.checkboxCheckedGreen,
                  ]}
                >
                  {job.completed && (
                    <Feather name="check" size={14} color={COLORS.white} />
                  )}
                </View>
                <Text style={[styles.checkboxLabel, job.completed && styles.checkboxLabelActive]}>
                  Mark as Complete
                </Text>
                {job.completed && job.completed_at && (
                  <Text style={styles.checkboxTime}>
                    {new Date(job.completed_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                )}
              </View>
            </View>

            {/* Item Type & Location */}
            <View style={styles.jobMeta}>
              <Text style={styles.jobMetaText}>
                {ITEM_TYPE_LABELS[job.item_type] || job.item_type} · {job.pickup_date}
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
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
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
  },
  summaryCard: {
    flex: 1,
    borderRadius: SIZES.radius,
    paddingVertical: 12,
    alignItems: 'center',
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  summaryLabel: {
    fontSize: 10,
    color: COLORS.white,
    opacity: 0.9,
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 12,
  },
  jobCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 12,
  },
  jobCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  jobIdText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.darkGray,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeCompleted: {
    backgroundColor: COLORS.success,
  },
  badgeInProgress: {
    backgroundColor: COLORS.primary,
  },
  badgePaid: {
    backgroundColor: COLORS.warning,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.white,
  },
  jobDivider: {
    height: 1,
    backgroundColor: COLORS.lightGray,
    marginVertical: 12,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  personIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.info + '15',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  personInfo: {
    flex: 1,
  },
  personLabel: {
    fontSize: 10,
    color: COLORS.gray,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  personName: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  amountLabel: {
    fontSize: 13,
    color: COLORS.gray,
  },
  amountValue: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.primary,
  },
  checkboxSection: {
    gap: 10,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  checkboxChecked: {
    backgroundColor: COLORS.info,
    borderColor: COLORS.info,
  },
  checkboxCheckedGreen: {
    backgroundColor: COLORS.success,
    borderColor: COLORS.success,
  },
  checkboxLabel: {
    fontSize: 14,
    color: COLORS.gray,
    flex: 1,
  },
  checkboxLabelActive: {
    color: COLORS.black,
    fontWeight: '500',
  },
  checkboxTime: {
    fontSize: 11,
    color: COLORS.gray,
  },
  jobMeta: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  jobMetaText: {
    fontSize: 12,
    color: COLORS.gray,
  },
});
