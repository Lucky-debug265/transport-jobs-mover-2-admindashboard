import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';

export default function LateReportsScreen() {
  const insets = useSafeAreaInsets();
  const [reports, setReports] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadReports = async () => {
    try {
      const response = await adminAPI.getLateReports();
      setReports(response.data);
    } catch (error) {
      console.error('Error loading reports:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadReports();
  };

  return (
    <View style={styles.container}>
      <Header title="Late Reports" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{reports.length} late reports</Text>
        
        {reports.map((report, index) => (
          <View key={index} style={styles.reportCard}>
            <View style={styles.reportHeader}>
              <View style={styles.driverIcon}>
                <Feather name="alert-triangle" size={24} color={COLORS.danger} />
              </View>
              <View style={styles.driverInfo}>
                <Text style={styles.driverName}>{report.driver_name}</Text>
                <Text style={styles.reportedBy}>Reported by: {report.user_name}</Text>
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: report.status === 'resolved' ? COLORS.primary : COLORS.warning }
              ]}>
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
                <Text style={styles.detailText}>Scheduled: {report.pickup_date} at {report.pickup_time}</Text>
              </View>
              <View style={styles.detailRow}>
                <Feather name="clock" size={14} color={COLORS.gray} />
                <Text style={styles.detailText}>
                  Reported: {new Date(report.created_at).toLocaleString()}
                </Text>
              </View>
            </View>
          </View>
        ))}

        {reports.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="check-circle" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No late reports</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  countText: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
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
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.danger + '20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverInfo: {
    flex: 1,
    marginLeft: 12,
  },
  driverName: {
    fontSize: 16,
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
  },
});
