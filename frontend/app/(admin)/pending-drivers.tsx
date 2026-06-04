import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, TouchableOpacity, Alert, Image, Linking, ActivityIndicator, Modal, TextInput, KeyboardAvoidingView, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { adminAPI } from '../../src/services/api';

const DEFAULT_DECLINE_REASON =
  'You were declined due to verification documents and information not matching. Please re-upload documents that match the information you provided.';

export default function PendingDriversScreen() {
  const insets = useSafeAreaInsets();
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedDriver, setSelectedDriver] = useState<any>(null);
  const [downloading, setDownloading] = useState(false);
  const [declineTarget, setDeclineTarget] = useState<any>(null);
  const [declineReason, setDeclineReason] = useState(DEFAULT_DECLINE_REASON);
  const [decliningSubmit, setDecliningSubmit] = useState(false);

  const loadDrivers = async () => {
    try {
      const response = await adminAPI.getPendingDrivers();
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

  const handleApprove = async (id: string) => {
    try {
      await adminAPI.approveDriver(id);
      Alert.alert('Success', 'Driver approved successfully');
      loadDrivers();
    } catch (error) {
      Alert.alert('Error', 'Failed to approve driver');
    }
  };

  const handleDecline = (driver: any) => {
    setDeclineTarget(driver);
    setDeclineReason(DEFAULT_DECLINE_REASON);
  };

  const submitDecline = async () => {
    if (!declineTarget) return;
    if (!declineReason.trim()) {
      Alert.alert('Reason required', 'Please write a decline reason for the driver.');
      return;
    }
    setDecliningSubmit(true);
    try {
      await adminAPI.declineDriver(declineTarget.id, declineReason.trim());
      setDeclineTarget(null);
      setDeclineReason(DEFAULT_DECLINE_REASON);
      Alert.alert('Driver Declined', 'The driver has been notified with your message.');
      loadDrivers();
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.detail || 'Failed to decline driver');
    } finally {
      setDecliningSubmit(false);
    }
  };

  const handleDownloadAll = async () => {
    setDownloading(true);
    try {
      const token = await AsyncStorage.getItem('adminToken');
      if (!token) {
        Alert.alert('Error', 'Admin session expired. Please login again.');
        setDownloading(false);
        return;
      }
      const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || '';
      const url = `${backendUrl}/api/admin/drivers/pending/download-all?token=${token}`;
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Error', 'Failed to download documents. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadDriverDocs = async (driverId: string, driverName: string) => {
    try {
      const token = await AsyncStorage.getItem('adminToken');
      if (!token) {
        Alert.alert('Error', 'Admin session expired. Please login again.');
        return;
      }
      const backendUrl = process.env.EXPO_PUBLIC_BACKEND_URL || '';
      const url = `${backendUrl}/api/admin/drivers/${driverId}/download-docs?token=${token}`;
      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Error', `Failed to download documents for ${driverName}. Please try again.`);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Pending Drivers" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />}
      >
        <View style={styles.topBar}>
          <Text style={styles.countText}>{drivers.length} pending verifications</Text>
          <TouchableOpacity 
            style={[styles.downloadAllBtn, drivers.length === 0 && styles.downloadAllBtnDisabled]} 
            onPress={handleDownloadAll} 
            disabled={downloading || drivers.length === 0}
          >
            {downloading ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Feather name="download-cloud" size={18} color={drivers.length === 0 ? COLORS.gray : COLORS.white} />
            )}
            <Text style={[styles.downloadAllText, drivers.length === 0 && { color: COLORS.gray }]}>
              {downloading ? 'Preparing...' : 'Download All'}
            </Text>
          </TouchableOpacity>
        </View>
        
        {drivers.map((driver, index) => (
          <View key={index} style={styles.driverCard}>
            <View style={styles.driverHeader}>
              {driver.verification_docs?.profile_photo ? (
                <Image source={{ uri: driver.verification_docs.profile_photo }} style={styles.driverPhoto} />
              ) : (
                <View style={styles.driverIcon}>
                  <Feather name="user" size={24} color={COLORS.gray} />
                </View>
              )}
              <View style={styles.driverInfo}>
                <Text style={styles.driverName}>{driver.full_name} {driver.surname}</Text>
                <Text style={styles.driverEmail}>{driver.email}</Text>
                <Text style={styles.driverLocation}>{driver.province}, {driver.country}</Text>
                <Text style={styles.vehicleType}>
                  {driver.vehicle_type}
                  {driver.bus_seats ? ` — ${driver.bus_seats.replace(/_/g, ' ')}` : ''}
                  {driver.bakkie_size ? ` — ${driver.bakkie_size.replace(/_/g, ' ')}` : ''}
                </Text>
              </View>
            </View>

            {/* Documents */}
            <View style={styles.docsSection}>
              <Text style={styles.docsTitle}>Verification Documents</Text>
              <View style={styles.docsGrid}>
                {driver.verification_docs?.license && (
                  <TouchableOpacity style={styles.docItem}>
                    <Feather name="credit-card" size={16} color={COLORS.primary} />
                    <Text style={styles.docText}>License</Text>
                    <Feather name="download" size={14} color={COLORS.gray} />
                  </TouchableOpacity>
                )}
                {driver.verification_docs?.roadworthy && (
                  <TouchableOpacity style={styles.docItem}>
                    <Feather name="file-text" size={16} color={COLORS.primary} />
                    <Text style={styles.docText}>Roadworthy</Text>
                    <Feather name="download" size={14} color={COLORS.gray} />
                  </TouchableOpacity>
                )}
                {driver.verification_docs?.police_clearance && (
                  <TouchableOpacity style={styles.docItem}>
                    <Feather name="shield" size={16} color={COLORS.primary} />
                    <Text style={styles.docText}>Police Clearance</Text>
                    <Feather name="download" size={14} color={COLORS.gray} />
                  </TouchableOpacity>
                )}
                {driver.verification_docs?.id_doc && (
                  <TouchableOpacity style={styles.docItem}>
                    <Feather name="user" size={16} color={COLORS.primary} />
                    <Text style={styles.docText}>ID/Passport</Text>
                    <Feather name="download" size={14} color={COLORS.gray} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Per-driver Download All button */}
            <TouchableOpacity
              style={styles.cardDownloadBtn}
              onPress={() => handleDownloadDriverDocs(driver.id, `${driver.full_name} ${driver.surname}`)}
            >
              <Feather name="download-cloud" size={16} color={COLORS.primary} />
              <Text style={styles.cardDownloadText}>Download All Documents</Text>
            </TouchableOpacity>

            <View style={styles.actionButtons}>
              <TouchableOpacity
                style={[styles.actionButton, styles.approveButton]}
                onPress={() => handleApprove(driver.id)}
              >
                <Feather name="check" size={20} color={COLORS.white} />
                <Text style={styles.approveButtonText}>Approve</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionButton, styles.declineButton]}
                onPress={() => handleDecline(driver)}
              >
                <Feather name="x" size={20} color={COLORS.white} />
                <Text style={styles.declineButtonText}>Decline</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {drivers.length === 0 && !loading && (
          <View style={styles.emptyState}>
            <Feather name="check-circle" size={48} color={COLORS.lightGray} />
            <Text style={styles.emptyText}>No pending verifications</Text>
          </View>
        )}
      </ScrollView>

      {/* Decline reason modal */}
      <Modal
        visible={!!declineTarget}
        animationType="slide"
        transparent
        onRequestClose={() => setDeclineTarget(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Send Decline Message</Text>
              <TouchableOpacity onPress={() => setDeclineTarget(null)} hitSlop={10}>
                <Feather name="x" size={22} color={COLORS.black} />
              </TouchableOpacity>
            </View>

            {declineTarget && (
              <Text style={styles.modalSubtitle}>
                To: {declineTarget.full_name} {declineTarget.surname} ({declineTarget.email})
              </Text>
            )}

            <Text style={styles.fieldLabel}>Message to Driver</Text>
            <TextInput
              style={styles.textArea}
              value={declineReason}
              onChangeText={setDeclineReason}
              multiline
              numberOfLines={5}
              textAlignVertical="top"
              placeholder="Reason for declining"
            />
            <Text style={styles.helperText}>
              The driver will see this in their in-app notifications and receive an email.
            </Text>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnCancel]}
                onPress={() => setDeclineTarget(null)}
                disabled={decliningSubmit}
              >
                <Text style={styles.modalBtnCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnDecline, decliningSubmit && { opacity: 0.7 }]}
                onPress={submitDecline}
                disabled={decliningSubmit}
              >
                {decliningSubmit ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <>
                    <Feather name="send" size={16} color={COLORS.white} />
                    <Text style={styles.modalBtnDeclineText}>Send & Decline</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  downloadAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  downloadAllBtnDisabled: {
    backgroundColor: COLORS.lightGray,
  },
  downloadAllText: {
    fontSize: 13,
    color: COLORS.white,
    fontWeight: '600',
  },
  cardDownloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary + '12',
    borderWidth: 1,
    borderColor: COLORS.primary + '40',
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 12,
    marginBottom: 12,
  },
  cardDownloadText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: COLORS.black },
  modalSubtitle: {
    fontSize: 13,
    color: COLORS.gray,
    marginBottom: 14,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.gray,
    marginBottom: 6,
    letterSpacing: 0.5,
  },
  textArea: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 14,
    fontSize: 14,
    color: COLORS.black,
    minHeight: 120,
    marginBottom: 8,
  },
  helperText: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
  },
  modalBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: SIZES.radius,
  },
  modalBtnCancel: {
    backgroundColor: COLORS.lightGray,
  },
  modalBtnCancelText: { color: COLORS.darkGray, fontSize: 14, fontWeight: '600' },
  modalBtnDecline: {
    backgroundColor: COLORS.danger || '#DC2626',
  },
  modalBtnDeclineText: { color: COLORS.white, fontSize: 14, fontWeight: '700' },
  driverCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  driverHeader: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  driverPhoto: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  driverIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.lightGray,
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
  driverLocation: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 2,
  },
  vehicleType: {
    fontSize: 12,
    color: COLORS.primary,
    textTransform: 'capitalize',
    marginTop: 4,
  },
  docsSection: {
    marginBottom: 16,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  docsTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 12,
  },
  docsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.background,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: SIZES.radius,
  },
  docText: {
    fontSize: 12,
    color: COLORS.darkGray,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
  },
  approveButton: {
    backgroundColor: COLORS.primary,
  },
  approveButtonText: {
    color: COLORS.white,
    fontWeight: '600',
  },
  declineButton: {
    backgroundColor: COLORS.danger,
  },
  declineButtonText: {
    color: COLORS.white,
    fontWeight: '600',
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
