import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Image,
  ActivityIndicator,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, SIZES, VEHICLE_TYPES, BUS_SEAT_OPTIONS, BAKKIE_SIZE_OPTIONS } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { Input } from '../../src/components/Input';
import { Dropdown } from '../../src/components/Dropdown';
import { driverAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

// Keys that must all be present for a "complete" submission
const REQUIRED_DOC_KEYS = ['license', 'roadworthy', 'police_clearance', 'id_doc', 'profile_photo'] as const;
type DocKey = typeof REQUIRED_DOC_KEYS[number] | 'vehicle_photo';

const DOCUMENT_TYPES: { id: DocKey; label: string; icon: string; required: boolean }[] = [
  { id: 'license',          label: 'Driver License',        icon: 'credit-card', required: true  },
  { id: 'roadworthy',       label: 'Roadworthy Certificate', icon: 'file-text',   required: true  },
  { id: 'police_clearance', label: 'Police Clearance',       icon: 'shield',      required: true  },
  { id: 'id_doc',           label: 'ID / Passport',          icon: 'user',        required: true  },
  { id: 'profile_photo',    label: 'Profile Photo (Face)',    icon: 'camera',      required: true  },
  { id: 'vehicle_photo',    label: 'Vehicle Photo',           icon: 'truck',       required: false },
];

interface DocsPresent {
  license: boolean;
  roadworthy: boolean;
  police_clearance: boolean;
  id_doc: boolean;
  profile_photo: boolean;
  vehicle_photo: boolean;
}

export default function VerificationScreen() {
  const insets = useSafeAreaInsets();
  const { updateUser } = useAuthStore();

  const [vehicleType, setVehicleType]   = useState('');
  const [busSeats, setBusSeats]         = useState('');
  const [bakkieSize, setBakkieSize]     = useState('');
  const [phone, setPhone]               = useState('');
  const [licensePlate, setLicensePlate] = useState('');

  // Newly uploaded docs in this session (base64)
  const [documents, setDocuments] = useState<Record<string, string>>({});

  // Which docs are already stored in the backend (boolean flags, no base64)
  const [savedDocs, setSavedDocs] = useState<DocsPresent>({
    license: false, roadworthy: false, police_clearance: false,
    id_doc: false, profile_photo: false, vehicle_photo: false,
  });

  const [loading,       setLoading]       = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [successBanner, setSuccessBanner] = useState('');
  const [allComplete,   setAllComplete]   = useState(false);

  // ── Load existing verification state on mount ─────────────────────────────
  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await driverAPI.getVerificationStatus();
      const d = res.data;
      if (d.vehicle_type) setVehicleType(d.vehicle_type);
      if (d.bus_seats)    setBusSeats(d.bus_seats);
      if (d.bakkie_size)  setBakkieSize(d.bakkie_size);
      if (d.phone)        setPhone(d.phone);
      if (d.license_plate) setLicensePlate(d.license_plate);
      if (d.docs_present) setSavedDocs(d.docs_present);
      setAllComplete(d.all_docs_complete ?? false);
    } catch {
      // First-time visit — ignore error
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  // ── Pick a document from camera roll ─────────────────────────────────────
  const pickDocument = async (docType: string) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: docType === 'profile_photo',
      aspect: docType === 'profile_photo' ? [1, 1] : [4, 3],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      setDocuments(prev => ({
        ...prev,
        [docType]: `data:image/jpeg;base64,${result.assets[0].base64}`,
      }));
    }
  };

  // ── Helpers ───────────────────────────────────────────────────────────────
  const isDocPresent = (key: string) =>
    !!documents[key] || savedDocs[key as keyof DocsPresent];

  const requiredUploaded = REQUIRED_DOC_KEYS.filter(k => isDocPresent(k)).length;

  // ── Submit ────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!vehicleType) {
      Alert.alert('Error', 'Please select your vehicle type');
      return;
    }
    if (vehicleType === 'bus' && !busSeats) {
      Alert.alert('Error', 'Please select bus capacity');
      return;
    }
    if (vehicleType === 'bakkie' && !bakkieSize) {
      Alert.alert('Error', 'Please select bakkie size');
      return;
    }

    // At least one thing must be new (either a newly added doc or vehicle/contact info change)
    const hasNewDocs = Object.keys(documents).length > 0;
    const hasInfo    = phone.trim() || licensePlate.trim();
    if (!hasNewDocs && !hasInfo && !vehicleType) {
      Alert.alert('Nothing to save', 'Please upload at least one document or fill in your details.');
      return;
    }

    setLoading(true);
    setSuccessBanner('');
    try {
      const payload: Record<string, any> = {
        vehicle_type: vehicleType,
        bus_seats:    busSeats   || null,
        bakkie_size:  bakkieSize || null,
        phone:        phone.trim() || null,
        license_plate: licensePlate.trim().toUpperCase() || null,
        // Only send newly uploaded docs — null means "keep existing"
        license_doc:           documents.license           || null,
        roadworthy_doc:        documents.roadworthy        || null,
        police_clearance_doc:  documents.police_clearance  || null,
        id_doc:                documents.id_doc            || null,
        profile_photo:         documents.profile_photo     || null,
        vehicle_photo:         documents.vehicle_photo     || null,
      };

      const res = await driverAPI.submitVerification(payload);
      const { docs_present, all_docs_complete, message } = res.data;

      // Sync savedDocs so newly uploaded docs don't show "upload" again
      if (docs_present) setSavedDocs(docs_present);
      setAllComplete(all_docs_complete ?? false);

      // Clear newly uploaded docs — they're now "saved"
      setDocuments({});
      setSuccessBanner(message);

      // Sync auth store so dashboard banner updates
      updateUser({
        verification_status: 'pending',
        vehicle_type: vehicleType,
        ...(busSeats    && { bus_seats:   busSeats }),
        ...(bakkieSize  && { bakkie_size: bakkieSize }),
      });
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to save documents');
    } finally {
      setLoading(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const busOptions     = BUS_SEAT_OPTIONS.map(b => ({ label: b.label, value: b.id }));
  const bakkieOptions  = BAKKIE_SIZE_OPTIONS.map(b => ({ label: b.label, value: b.id }));

  if (statusLoading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Header title="Driver Verification" showBack />

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 110 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {/* ── Success banner ─────────────────────────────────────────────── */}
        {!!successBanner && (
          <View style={[styles.banner, allComplete ? styles.bannerSuccess : styles.bannerInfo]}>
            <Feather
              name={allComplete ? 'check-circle' : 'save'}
              size={20}
              color={allComplete ? COLORS.primary : COLORS.info}
            />
            <Text style={[styles.bannerText, allComplete ? styles.bannerTextSuccess : styles.bannerTextInfo]}>
              {successBanner}
            </Text>
          </View>
        )}

        {/* ── Progress card ──────────────────────────────────────────────── */}
        <View style={styles.progressCard}>
          <View style={styles.progressHeader}>
            <Feather name="clipboard" size={18} color={COLORS.primary} />
            <Text style={styles.progressTitle}>Required Documents</Text>
            <Text style={[styles.progressCount, allComplete && styles.progressCountDone]}>
              {requiredUploaded} / {REQUIRED_DOC_KEYS.length}
            </Text>
          </View>
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${(requiredUploaded / REQUIRED_DOC_KEYS.length) * 100}%` as any,
                  backgroundColor: allComplete ? COLORS.primary : COLORS.info,
                },
              ]}
            />
          </View>
          {!allComplete && (
            <Text style={styles.progressHint}>
              Upload all 5 required documents to submit for verification.
            </Text>
          )}
        </View>

        {/* ── Info note ──────────────────────────────────────────────────── */}
        <View style={styles.infoCard}>
          <Feather name="info" size={20} color={COLORS.info} />
          <Text style={styles.infoText}>
            You can save your progress at any time. Once all 5 required documents are
            uploaded, our team will review and verify within 24–48 hours.
          </Text>
        </View>

        {/* ── Vehicle Type ───────────────────────────────────────────────── */}
        <Text style={styles.sectionTitle}>Vehicle Type</Text>
        <View style={styles.vehicleGrid}>
          {VEHICLE_TYPES.map(type => (
            <TouchableOpacity
              key={type.id}
              style={[
                styles.vehicleCard,
                vehicleType === type.id && styles.vehicleCardSelected,
              ]}
              onPress={() => {
                setVehicleType(type.id);
                if (type.id !== 'bus')    setBusSeats('');
                if (type.id !== 'bakkie') setBakkieSize('');
              }}
            >
              <MaterialCommunityIcons
                name={type.mcIcon as any}
                size={32}
                color={vehicleType === type.id ? COLORS.primary : COLORS.gray}
              />
              <Text style={[styles.vehicleLabel, vehicleType === type.id && styles.vehicleLabelSelected]}>
                {type.label}
              </Text>
              {vehicleType === type.id && (
                <View style={styles.checkIcon}>
                  <Feather name="check" size={14} color={COLORS.white} />
                </View>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {vehicleType === 'bus' && (
          <Dropdown
            label="Bus Capacity *"
            placeholder="Select bus size"
            value={busSeats}
            options={busOptions}
            onSelect={setBusSeats}
          />
        )}
        {vehicleType === 'bakkie' && (
          <Dropdown
            label="Bakkie Size *"
            placeholder="Select bakkie size"
            value={bakkieSize}
            options={bakkieOptions}
            onSelect={setBakkieSize}
          />
        )}

        {/* ── Contact & Vehicle Info ─────────────────────────────────────── */}
        <Text style={styles.sectionTitle}>Your Details</Text>
        <Input
          label="Contact Phone Number *"
          placeholder="e.g. +27 81 234 5678"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          leftIcon={<Feather name="phone" size={18} color={COLORS.gray} />}
        />
        <Input
          label="Vehicle License Plate *"
          placeholder="e.g. CA 123-456"
          value={licensePlate}
          onChangeText={setLicensePlate}
          autoCapitalize="characters"
          leftIcon={<Feather name="hash" size={18} color={COLORS.gray} />}
        />

        {/* ── Documents ─────────────────────────────────────────────────── */}
        <Text style={styles.sectionTitle}>Documents</Text>
        {DOCUMENT_TYPES.map(doc => {
          const alreadySaved = savedDocs[doc.id as keyof DocsPresent];
          const justUploaded = !!documents[doc.id];
          const uploaded     = alreadySaved || justUploaded;

          return (
            <TouchableOpacity
              key={doc.id}
              style={[styles.documentCard, uploaded && styles.documentCardUploaded]}
              onPress={() => pickDocument(doc.id)}
            >
              <View style={[styles.documentIcon, uploaded && styles.documentIconUploaded]}>
                <Feather
                  name={doc.icon as any}
                  size={24}
                  color={uploaded ? COLORS.primary : COLORS.gray}
                />
              </View>
              <View style={styles.documentInfo}>
                <View style={styles.documentLabelRow}>
                  <Text style={[styles.documentLabel, uploaded && styles.documentLabelUploaded]}>
                    {doc.label}
                  </Text>
                  {!doc.required && (
                    <Text style={styles.optionalBadge}>Optional</Text>
                  )}
                </View>
                <Text style={[styles.documentStatus, uploaded && styles.documentStatusUploaded]}>
                  {justUploaded ? 'Ready to save' : alreadySaved ? 'Already submitted' : 'Tap to upload'}
                </Text>
              </View>
              {uploaded ? (
                <View style={styles.uploadedIndicator}>
                  <Feather name="check-circle" size={24} color={COLORS.primary} />
                </View>
              ) : (
                <Feather name="upload" size={24} color={COLORS.gray} />
              )}
            </TouchableOpacity>
          );
        })}

        {/* ── Preview of newly selected photos ──────────────────────────── */}
        {Object.keys(documents).length > 0 && (
          <View style={styles.previewSection}>
            <Text style={styles.sectionTitle}>New Uploads (unsaved)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {Object.entries(documents).map(([key, value]) => (
                <View key={key} style={styles.previewContainer}>
                  <Image source={{ uri: value }} style={styles.previewImage} />
                  <TouchableOpacity
                    style={styles.removeButton}
                    onPress={() => {
                      const newDocs = { ...documents };
                      delete newDocs[key];
                      setDocuments(newDocs);
                    }}
                  >
                    <Feather name="x" size={14} color={COLORS.white} />
                  </TouchableOpacity>
                  <Text style={styles.previewLabel}>
                    {DOCUMENT_TYPES.find(d => d.id === key)?.label}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </KeyboardAwareScrollView>

      {/* ── Footer: Save / Submit ─────────────────────────────────────────── */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          title={allComplete ? 'Update Submission' : 'Save Progress'}
          onPress={handleSubmit}
          loading={loading}
          icon={<Feather name={allComplete ? 'refresh-cw' : 'save'} size={20} color={COLORS.white} />}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },

  // ── Banner ──────────────────────────────────────────────────────────────
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: SIZES.radius,
    padding: 14,
    marginBottom: 16,
    gap: 12,
    borderWidth: 1,
  },
  bannerSuccess: {
    backgroundColor: COLORS.primary + '12',
    borderColor: COLORS.primary + '40',
  },
  bannerInfo: {
    backgroundColor: COLORS.info + '12',
    borderColor: COLORS.info + '40',
  },
  bannerText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  bannerTextSuccess: {
    color: COLORS.primary,
  },
  bannerTextInfo: {
    color: COLORS.info,
  },

  // ── Progress ────────────────────────────────────────────────────────────
  progressCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 16,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  progressTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.black,
  },
  progressCount: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.info,
  },
  progressCountDone: {
    color: COLORS.primary,
  },
  progressBar: {
    height: 6,
    backgroundColor: COLORS.lightGray,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
  },
  progressHint: {
    marginTop: 8,
    fontSize: 12,
    color: COLORS.gray,
  },

  // ── Info card ────────────────────────────────────────────────────────────
  infoCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 24,
    gap: 12,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.info,
    lineHeight: 20,
  },

  // ── Section title ────────────────────────────────────────────────────────
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },

  // ── Vehicle cards ────────────────────────────────────────────────────────
  vehicleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 24,
  },
  vehicleCard: {
    width: '47%',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 20,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    position: 'relative',
  },
  vehicleCardSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight + '10',
  },
  vehicleLabel: {
    marginTop: 8,
    fontSize: 14,
    color: COLORS.gray,
  },
  vehicleLabelSelected: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  checkIcon: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Document cards ───────────────────────────────────────────────────────
  documentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  documentCardUploaded: {
    borderColor: COLORS.primary + '40',
    backgroundColor: COLORS.primary + '05',
  },
  documentIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  documentIconUploaded: {
    backgroundColor: COLORS.primary + '20',
  },
  documentInfo: {
    flex: 1,
    marginLeft: 16,
  },
  documentLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  documentLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.black,
  },
  documentLabelUploaded: {
    color: COLORS.primary,
  },
  optionalBadge: {
    fontSize: 11,
    color: COLORS.gray,
    backgroundColor: COLORS.lightGray,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  documentStatus: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  documentStatusUploaded: {
    color: COLORS.primary,
  },
  uploadedIndicator: {
    marginLeft: 8,
  },

  // ── Preview ──────────────────────────────────────────────────────────────
  previewSection: {
    marginTop: 8,
    marginBottom: 8,
  },
  previewContainer: {
    marginRight: 12,
    position: 'relative',
  },
  previewImage: {
    width: 100,
    height: 100,
    borderRadius: SIZES.radius,
  },
  removeButton: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewLabel: {
    fontSize: 11,
    color: COLORS.gray,
    marginTop: 4,
    textAlign: 'center',
    maxWidth: 100,
  },

  // ── Footer ───────────────────────────────────────────────────────────────
  footer: {
    padding: 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
});
