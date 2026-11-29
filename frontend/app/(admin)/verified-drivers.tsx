import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert, TextInput, Modal, Image, Linking } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES, VEHICLE_TYPES, getVehicleIcon } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { adminAPI } from '../../src/services/api';
import { SkeletonList } from '../../src/components/Skeleton';
import { useVerifiedDrivers, useQueryClient } from '../../src/hooks/useAdminQueries';

export default function VerifiedDriversScreen() {
  const insets = useSafeAreaInsets();
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<any>(null);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data: drivers = [], isLoading: loading, isFetching, refetch } = useVerifiedDrivers({
    vehicle_type: vehicleFilter !== 'all' ? vehicleFilter : undefined,
    search: debouncedSearch || undefined,
  });
  const queryClient = useQueryClient();
  const refreshing = isFetching && !loading;
  const onRefresh = () => refetch();

  const handleBlock = async (id: string) => {
    Alert.alert('Block Driver', 'Are you sure? Driver will be blocked for 30 days.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          try {
            await adminAPI.blockDriver(id);
            queryClient.invalidateQueries({ queryKey: ['admin', 'verified-drivers'] });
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
            queryClient.invalidateQueries({ queryKey: ['admin', 'verified-drivers'] });
          } catch (error) {
            Alert.alert('Error', 'Failed to remove driver');
          }
        },
      },
    ]);
  };

  const handleViewDriver = (driver: any) => {
    setSelectedDriver(driver);
    setShowDetailModal(true);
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
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {loading ? (
          <SkeletonList count={5} />
        ) : (
          <>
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
                  <Text style={styles.vehicleType}>
                    {driver.vehicle_type}
                    {driver.bus_seats ? ` — ${driver.bus_seats.replace(/_/g, ' ')}` : ''}
                    {driver.bakkie_size ? ` — ${driver.bakkie_size.replace(/_/g, ' ')}` : ''}
                  </Text>
                  <View style={styles.ratingBadge}>
                    <Feather name="star" size={12} color={COLORS.warning} />
                    <Text style={styles.ratingText}>{driver.rating?.toFixed(1) || '0.0'}</Text>
                  </View>
                </View>
              </View>
            </View>
            <View style={styles.actionButtons}>
              <TouchableOpacity style={styles.viewButton} onPress={() => handleViewDriver(driver)}>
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
        {drivers.length === 0 && (
          <View style={styles.emptyState}>
            <Feather name="truck" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No verified drivers</Text>
          </View>
        )}
          </>
        )}
      </KeyboardAwareScrollView>

      {/* Driver Detail Modal */}
      <Modal
        visible={showDetailModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.detailModal}>
            <View style={styles.modalHeaderBar}>
              <Text style={styles.modalTitle}>Driver Details</Text>
              <TouchableOpacity onPress={() => setShowDetailModal(false)} style={styles.modalCloseBtn}>
                <Feather name="x" size={22} color={COLORS.darkGray} />
              </TouchableOpacity>
            </View>

            {selectedDriver ? (
              <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
                {/* Profile */}
                <View style={styles.detailSection}>
                  <View style={styles.detailProfileRow}>
                    {selectedDriver.verification_docs?.profile_photo ? (
                      <Image source={{ uri: selectedDriver.verification_docs.profile_photo }} style={styles.detailPhoto} />
                    ) : (
                      <View style={styles.detailPhotoPlaceholder}>
                        <Feather name="user" size={32} color={COLORS.gray} />
                      </View>
                    )}
                    <View style={styles.detailProfileInfo}>
                      <Text style={styles.detailName}>{selectedDriver.full_name} {selectedDriver.surname}</Text>
                      <Text style={styles.detailEmail}>{selectedDriver.email}</Text>
                    </View>
                  </View>
                </View>

                {/* Personal Details */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Personal Details</Text>
                  <View style={styles.detailRow}>
                    <Feather name="phone" size={16} color={COLORS.primary} />
                    <Text style={styles.detailLabel}>Phone:</Text>
                    <Text style={styles.detailValue}>{selectedDriver.phone || 'N/A'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Feather name="map-pin" size={16} color={COLORS.primary} />
                    <Text style={styles.detailLabel}>Location:</Text>
                    <Text style={styles.detailValue}>{selectedDriver.province}, {selectedDriver.country}</Text>
                  </View>
                  {selectedDriver.phone && (
                    <TouchableOpacity style={styles.callDriverBtn} onPress={() => Linking.openURL(`tel:${selectedDriver.phone}`)}>
                      <Feather name="phone-call" size={16} color={COLORS.white} />
                      <Text style={styles.callDriverText}>Call Driver</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Vehicle Details */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Vehicle Details</Text>
                  <View style={styles.detailRow}>
                    <MaterialCommunityIcons name={getVehicleIcon(selectedDriver.vehicle_type) as any} size={18} color={COLORS.primary} />
                    <Text style={styles.detailLabel}>Type:</Text>
                    <Text style={[styles.detailValue, { textTransform: 'capitalize' }]}>{selectedDriver.vehicle_type}</Text>
                  </View>
                  {selectedDriver.bus_seats && (
                    <View style={styles.detailRow}>
                      <Feather name="users" size={16} color={COLORS.primary} />
                      <Text style={styles.detailLabel}>Bus Type:</Text>
                      <Text style={styles.detailValue}>{selectedDriver.bus_seats}</Text>
                    </View>
                  )}
                  {selectedDriver.bakkie_size && (
                    <View style={styles.detailRow}>
                      <Feather name="package" size={16} color={COLORS.primary} />
                      <Text style={styles.detailLabel}>Bakkie Size:</Text>
                      <Text style={[styles.detailValue, { textTransform: 'capitalize' }]}>{selectedDriver.bakkie_size?.replace('_', ' ')}</Text>
                    </View>
                  )}
                  {selectedDriver.license_plate && (
                    <View style={styles.detailRow}>
                      <Feather name="tag" size={16} color={COLORS.primary} />
                      <Text style={styles.detailLabel}>License Plate:</Text>
                      <Text style={styles.detailValue}>{selectedDriver.license_plate}</Text>
                    </View>
                  )}
                  <View style={styles.detailRow}>
                    <Feather name="star" size={16} color={COLORS.warning} />
                    <Text style={styles.detailLabel}>Rating:</Text>
                    <Text style={styles.detailValue}>{selectedDriver.rating?.toFixed(1) || '0.0'}</Text>
                  </View>
                  {selectedDriver.verification_docs?.vehicle_photo && (
                    <View style={{ marginTop: 8 }}>
                      <Text style={styles.detailLabel}>Vehicle Photo</Text>
                      <Image source={{ uri: selectedDriver.verification_docs.vehicle_photo }} style={styles.detailDocImage} />
                    </View>
                  )}
                </View>

                {/* Documents */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Verification Documents</Text>
                  {selectedDriver.verification_docs?.license && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={styles.detailDocLabel}>{"Driver's License"}</Text>
                      <Image source={{ uri: selectedDriver.verification_docs.license }} style={styles.detailDocImage} />
                    </View>
                  )}
                  {selectedDriver.verification_docs?.roadworthy && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={styles.detailDocLabel}>Roadworthy Certificate</Text>
                      <Image source={{ uri: selectedDriver.verification_docs.roadworthy }} style={styles.detailDocImage} />
                    </View>
                  )}
                  {selectedDriver.verification_docs?.police_clearance && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={styles.detailDocLabel}>Police Clearance</Text>
                      <Image source={{ uri: selectedDriver.verification_docs.police_clearance }} style={styles.detailDocImage} />
                    </View>
                  )}
                  {selectedDriver.verification_docs?.id_doc && (
                    <View style={{ marginBottom: 12 }}>
                      <Text style={styles.detailDocLabel}>ID / Passport</Text>
                      <Image source={{ uri: selectedDriver.verification_docs.id_doc }} style={styles.detailDocImage} />
                    </View>
                  )}
                </View>

                {/* Banking Details */}
                <View style={[styles.detailSection, { marginBottom: 32 }]}>
                  <Text style={styles.detailSectionTitle}>Banking Details</Text>
                  {selectedDriver.bank_details ? (
                    <>
                      <View style={styles.detailRow}>
                        <Feather name="briefcase" size={16} color={COLORS.primary} />
                        <Text style={styles.detailLabel}>Bank:</Text>
                        <Text style={styles.detailValue}>{selectedDriver.bank_details.bank_name}</Text>
                      </View>
                      <View style={styles.detailRow}>
                        <Feather name="user" size={16} color={COLORS.primary} />
                        <Text style={styles.detailLabel}>Account Holder:</Text>
                        <Text style={styles.detailValue}>{selectedDriver.bank_details.account_holder}</Text>
                      </View>
                      <View style={styles.detailRow}>
                        <Feather name="hash" size={16} color={COLORS.primary} />
                        <Text style={styles.detailLabel}>Account No:</Text>
                        <Text style={styles.detailValue}>{selectedDriver.bank_details.account_number}</Text>
                      </View>
                      {selectedDriver.bank_details.branch_code && (
                        <View style={styles.detailRow}>
                          <Feather name="git-branch" size={16} color={COLORS.primary} />
                          <Text style={styles.detailLabel}>Branch:</Text>
                          <Text style={styles.detailValue}>{selectedDriver.bank_details.branch_code}</Text>
                        </View>
                      )}
                    </>
                  ) : (
                    <Text style={styles.noBankText}>No banking details added yet</Text>
                  )}
                </View>
              </ScrollView>
            ) : null}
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  detailModal: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  modalHeaderBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: COLORS.black,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalLoading: {
    padding: 60,
    alignItems: 'center',
  },
  modalLoadingText: {
    marginTop: 12,
    color: COLORS.gray,
    fontSize: 14,
  },
  modalScroll: {
    paddingHorizontal: 20,
  },
  detailSection: {
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  detailProfileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailPhoto: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  detailPhotoPlaceholder: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailProfileInfo: {
    flex: 1,
    marginLeft: 14,
  },
  detailName: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.black,
  },
  detailEmail: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 2,
  },
  detailSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  detailLabel: {
    fontSize: 13,
    color: COLORS.gray,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 14,
    color: COLORS.black,
    fontWeight: '600',
    flex: 1,
  },
  callDriverBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 10,
  },
  callDriverText: {
    color: COLORS.white,
    fontWeight: '600',
    fontSize: 14,
  },
  detailDocLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 6,
  },
  detailDocImage: {
    width: '100%',
    height: 180,
    borderRadius: 10,
    resizeMode: 'cover',
    backgroundColor: COLORS.lightGray,
  },
  noBankText: {
    fontSize: 14,
    color: COLORS.gray,
    fontStyle: 'italic',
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
