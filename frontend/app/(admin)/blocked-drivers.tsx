import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';
import { SkeletonList } from '../../src/components/Skeleton';

export default function BlockedDriversScreen() {
  const insets = useSafeAreaInsets();
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadDrivers = async () => {
    try {
      const response = await adminAPI.getBlockedDrivers();
      setDrivers(response.data);
    } catch (error) {
      console.error('Error loading drivers:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDrivers();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    loadDrivers();
  };

  const handleUnblock = async (id: string) => {
    try {
      await adminAPI.unblockDriver(id);
      Alert.alert('Success', 'Driver unblocked successfully');
      loadDrivers();
    } catch (error) {
      Alert.alert('Error', 'Failed to unblock driver');
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Blocked Drivers" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        {loading ? (
          <SkeletonList count={4} />
        ) : (
          <>
        <View style={styles.infoCard}>
          <Feather name="info" size={16} color={COLORS.info} />
          <Text style={styles.infoText}>
            Blocked drivers are automatically unblocked after 30 days
          </Text>
        </View>

        <Text style={styles.countText}>{drivers.length} blocked drivers</Text>
        
        {drivers.map((driver, index) => (
          <View key={index} style={styles.driverCard}>
            <View style={styles.driverIcon}>
              <Feather name="slash" size={24} color={COLORS.danger} />
            </View>
            <View style={styles.driverInfo}>
              <Text style={styles.driverName}>{driver.full_name} {driver.surname}</Text>
              <Text style={styles.driverEmail}>{driver.email}</Text>
              <Text style={styles.blockedUntil}>
                Blocked until: {driver.blocked_until ? new Date(driver.blocked_until).toLocaleDateString() : 'Unknown'}
              </Text>
            </View>
            <TouchableOpacity style={styles.unblockButton} onPress={() => handleUnblock(driver.id)}>
              <Feather name="unlock" size={18} color={COLORS.primary} />
            </TouchableOpacity>
          </View>
        ))}

        {drivers.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="check-circle" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No blocked drivers</Text>
          </View>
        )}
          </>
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
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.info + '15',
    padding: 12,
    borderRadius: SIZES.radius,
    marginBottom: 16,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.info,
  },
  countText: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  driverCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 8,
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
  driverEmail: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  blockedUntil: {
    fontSize: 12,
    color: COLORS.danger,
    marginTop: 4,
  },
  unblockButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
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
