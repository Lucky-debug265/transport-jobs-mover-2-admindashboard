import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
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

const DOCUMENT_TYPES = [
  { id: 'license', label: 'Driver License', icon: 'credit-card' },
  { id: 'roadworthy', label: 'Roadworthy Certificate', icon: 'file-text' },
  { id: 'police_clearance', label: 'Police Clearance', icon: 'shield' },
  { id: 'id_doc', label: 'ID/Passport', icon: 'user' },
  { id: 'profile_photo', label: 'Profile Photo (Face)', icon: 'camera' },
];

export default function VerificationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { updateUser } = useAuthStore();
  
  const [vehicleType, setVehicleType] = useState('');
  const [busSeats, setBusSeats] = useState('');
  const [bakkieSize, setBakkieSize] = useState('');
  const [phone, setPhone] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  const [documents, setDocuments] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const pickDocument = async (docType: string) => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: docType === 'profile_photo',
      aspect: docType === 'profile_photo' ? [1, 1] : [4, 3],
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      setDocuments({
        ...documents,
        [docType]: `data:image/jpeg;base64,${result.assets[0].base64}`,
      });
    }
  };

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

    const requiredDocs = DOCUMENT_TYPES.map((d) => d.id);
    const missingDocs = requiredDocs.filter((d) => !documents[d]);
    
    if (missingDocs.length > 0) {
      Alert.alert('Error', 'Please upload all required documents');
      return;
    }

    if (!phone.trim()) {
      Alert.alert('Error', 'Please enter your contact phone number');
      return;
    }

    if (!licensePlate.trim()) {
      Alert.alert('Error', 'Please enter your vehicle license plate number');
      return;
    }

    setLoading(true);
    try {
      await driverAPI.submitVerification({
        vehicle_type: vehicleType,
        bus_seats: busSeats || null,
        bakkie_size: bakkieSize || null,
        license_doc: documents.license,
        roadworthy_doc: documents.roadworthy,
        police_clearance_doc: documents.police_clearance,
        id_doc: documents.id_doc,
        profile_photo: documents.profile_photo,
        phone: phone.trim(),
        license_plate: licensePlate.trim().toUpperCase(),
        vehicle_photo: documents.vehicle_photo || null,
      });

      updateUser({
        verification_status: 'pending',
        vehicle_type: vehicleType,
        bus_seats: busSeats,
        bakkie_size: bakkieSize,
      });

      Alert.alert(
        'Documents Submitted',
        'We will verify in the next 24 to 48 hours.',
        [{ text: 'OK', onPress: () => router.replace('/(driver)/dashboard') }]
      );
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to submit documents');
    } finally {
      setLoading(false);
    }
  };

  const vehicleOptions = VEHICLE_TYPES.map((v) => ({ label: v.label, value: v.id }));
  const busOptions = BUS_SEAT_OPTIONS.map((b) => ({ label: b.label, value: b.id }));
  const bakkieOptions = BAKKIE_SIZE_OPTIONS.map((b) => ({ label: b.label, value: b.id }));

  return (
    <View style={styles.container}>
      <Header title="Driver Verification" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Info Card */}
        <View style={styles.infoCard}>
          <Feather name="info" size={20} color={COLORS.info} />
          <Text style={styles.infoText}>
            Submit your verification documents to start receiving jobs.
            All documents are securely stored and reviewed by our team.
          </Text>
        </View>

        {/* Vehicle Type Selection */}
        <Text style={styles.sectionTitle}>Vehicle Type</Text>
        <View style={styles.vehicleGrid}>
          {VEHICLE_TYPES.map((type) => (
            <TouchableOpacity
              key={type.id}
              style={[
                styles.vehicleCard,
                vehicleType === type.id && styles.vehicleCardSelected,
              ]}
              onPress={() => {
                setVehicleType(type.id);
                if (type.id !== 'bus') setBusSeats('');
                if (type.id !== 'bakkie') setBakkieSize('');
              }}
            >
              <MaterialCommunityIcons
                name={type.mcIcon as any}
                size={32}
                color={vehicleType === type.id ? COLORS.primary : COLORS.gray}
              />
              <Text
                style={[
                  styles.vehicleLabel,
                  vehicleType === type.id && styles.vehicleLabelSelected,
                ]}
              >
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

        {/* Bus Seats Selection */}
        {vehicleType === 'bus' && (
          <Dropdown
            label="Bus Capacity *"
            placeholder="Select bus size"
            value={busSeats}
            options={busOptions}
            onSelect={setBusSeats}
          />
        )}

        {/* Bakkie Size Selection */}
        {vehicleType === 'bakkie' && (
          <Dropdown
            label="Bakkie Size *"
            placeholder="Select bakkie size"
            value={bakkieSize}
            options={bakkieOptions}
            onSelect={setBakkieSize}
          />
        )}

        {/* Contact & Vehicle Info */}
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

        {/* Vehicle Photo (optional) */}
        <TouchableOpacity
          style={styles.documentCard}
          onPress={() => pickDocument('vehicle_photo')}
        >
          <View style={styles.documentIcon}>
            <Feather name="camera" size={24} color={COLORS.primary} />
          </View>
          <View style={styles.documentInfo}>
            <Text style={styles.documentLabel}>Vehicle Photo (Optional)</Text>
            <Text style={styles.documentStatus}>
              {documents.vehicle_photo ? 'Uploaded' : 'Tap to upload a photo of your vehicle'}
            </Text>
          </View>
          {documents.vehicle_photo ? (
            <View style={styles.uploadedIndicator}>
              <Feather name="check-circle" size={24} color={COLORS.primary} />
            </View>
          ) : (
            <Feather name="upload" size={24} color={COLORS.gray} />
          )}
        </TouchableOpacity>

        {/* Documents Upload */}
        <Text style={styles.sectionTitle}>Required Documents</Text>
        {DOCUMENT_TYPES.map((doc) => (
          <TouchableOpacity
            key={doc.id}
            style={styles.documentCard}
            onPress={() => pickDocument(doc.id)}
          >
            <View style={styles.documentIcon}>
              <Feather name={doc.icon as any} size={24} color={COLORS.primary} />
            </View>
            <View style={styles.documentInfo}>
              <Text style={styles.documentLabel}>{doc.label}</Text>
              <Text style={styles.documentStatus}>
                {documents[doc.id] ? 'Uploaded' : 'Tap to upload'}
              </Text>
            </View>
            {documents[doc.id] ? (
              <View style={styles.uploadedIndicator}>
                <Feather name="check-circle" size={24} color={COLORS.primary} />
              </View>
            ) : (
              <Feather name="upload" size={24} color={COLORS.gray} />
            )}
          </TouchableOpacity>
        ))}

        {/* Preview Photos */}
        {Object.keys(documents).length > 0 && (
          <View style={styles.previewSection}>
            <Text style={styles.sectionTitle}>Uploaded Documents</Text>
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
                    {DOCUMENT_TYPES.find((d) => d.id === key)?.label}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>

      {/* Submit Button */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          title="Submit for Verification"
          onPress={handleSubmit}
          loading={loading}
          icon={<Feather name="send" size={20} color={COLORS.white} />}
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
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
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
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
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
  documentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 12,
  },
  documentIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.primaryLight + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  documentInfo: {
    flex: 1,
    marginLeft: 16,
  },
  documentLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: COLORS.black,
  },
  documentStatus: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 2,
  },
  uploadedIndicator: {
    marginLeft: 8,
  },
  previewSection: {
    marginTop: 24,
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
  footer: {
    padding: 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
});
