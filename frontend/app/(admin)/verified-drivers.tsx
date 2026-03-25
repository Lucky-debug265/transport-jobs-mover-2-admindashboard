import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert, TextInput } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, VEHICLE_TYPES, getVehicleIcon } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { adminAPI } from '../../src/services/api';

export default function VerifiedDriversScreen() {
  const insets = useSafeAreaInsets();
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadDrivers = async () => {
    try {
      const params: any = {};
      if (vehicleFilter !== 'all') params.vehicle_type = vehicleFilter;
      if (searchQuery) params.search = searchQuery;
      const response = await adminAPI.getVerifiedDrivers(params);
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
  }, [vehicleFilter]);

  const onRefresh = () => {
    setRefreshing(true);
    loadDrivers();
  };

  const handleBlock = async (id: string) => {
    Alert.alert('Block Driver', 'Are you sure? Driver will be blocked for 30 days.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          try {
            await adminAPI.blockDriver(id);
            loadDrivers();
          } catch (error) {
            Alert.alert('Error', 'Failed to block driver');
          }
        },
      },
    ]);
  };

  const handleRemove = async (id: string) => {
    Alert.alert('Remove Driver', 'Are you sure you want to remove this driver?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await adminAPI.removeDriver(id);
            loadDrivers();
          } catch (error) {
            Alert.alert('Error', 'Failed to remove driver');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <Header title="Verified Drivers" showBack />
      
      {/* Search */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Feather name="search" size={20} color={COLORS.gray} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search drivers..."
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={loadDrivers}
          />
        </View>
      </View>

      {/* Filter */}
      <View style={styles.filterWrapper}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterContentContainer}>
          <TouchableOpacity
            style={[styles.filterChip, vehicleFilter === 'all' && styles.filterChipActive]}
            onPress={() => setVehicleFilter('all')}
          >
            <Text style={[styles.filterChipText, vehicleFilter === 'all' && styles.filterChipTextActive]}>All</Text>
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
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <Text style={styles.countText}>{drivers.length} verified drivers</Text>
        
        {drivers.map((driver, index) => (
          <View key={index} style={styles.driverCard}>
            <View style={styles.driverHeader}>
              <View style={styles.driverIcon}>
                <MaterialCommunityIcons name={getVehicleIcon(driver.vehicle_type) as any} size={24} color={COLORS.primary} />
              </View>
              <View style={styles.driverInfo}>
                <Text style={styles.driverName}>{driver.full_name} {driver.surname}</Text>
                <Text style={styles.driverEmail}>{driver.email}</Text>
                <View style={styles.driverMeta}>
                  <Text style={styles.vehicleType}>{driver.vehicle_type}</Text>
                  <View style={styles.ratingBadge}>
                    <Feather name="star" size={12} color={COLORS.warning} />
                    <Text style={styles.ratingText}>{driver.rating?.toFixed(1) || '0.0'}</Text>
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.actionButtons}>
              <TouchableOpacity style={styles.viewButton}>
                <Feather name="eye" size={16} color={COLORS.primary} />
                <Text style={styles.viewButtonText}>View</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.blockButton} onPress={() => handleBlock(driver.id)}>
                <Feather name="slash" size={16} color={COLORS.warning} />
                <Text style={styles.blockButtonText}>Block</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.removeButton} onPress={() => handleRemove(driver.id)}>
                <Feather name="trash-2" size={16} color={COLORS.danger} />
                <Text style={styles.removeButtonText}>Remove</Text>
              </TouchableOpacity>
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
  searchContainer: {
    backgroundColor: COLORS.white,
    padding: 16,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
  },
  filterWrapper: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingBottom: 12,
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
  driverCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 12,
  },
  driverHeader: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  driverIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primaryLight + '30',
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
  driverMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  vehicleType: {
    fontSize: 12,
    color: COLORS.primary,
    textTransform: 'capitalize',
    backgroundColor: COLORS.primaryLight + '30',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratingText: {
    fontSize: 12,
    color: COLORS.gray,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  viewButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.primaryLight + '30',
  },
  viewButtonText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '500',
  },
  blockButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.warning + '20',
  },
  blockButtonText: {
    fontSize: 13,
    color: COLORS.warning,
    fontWeight: '500',
  },
  removeButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.danger + '20',
  },
  removeButtonText: {
    fontSize: 13,
    color: COLORS.danger,
    fontWeight: '500',
  },
});
