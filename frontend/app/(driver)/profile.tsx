import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Alert,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { useAuthStore } from '../../src/store/authStore';
import { userAPI, driverAPI, authAPI } from '../../src/services/api';
import { ImageViewer } from '../../src/components/ImageViewer';
import { useNavigationReset } from '../../src/hooks/useNavigationReset';

export default function DriverProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const resetNav = useNavigationReset();
  const { user, updateUser, logout } = useAuthStore();
  
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [bankDetails, setBankDetails] = useState({
    bank_name: '',
    account_number: '',
    account_holder: '',
    branch_code: '',
  });
  const [editingBank, setEditingBank] = useState(false);
  const [vehiclePhotoViewer, setVehiclePhotoViewer] = useState<string | null>(null);
  const [uploadingVehicle, setUploadingVehicle] = useState(false);

  const handleUpdateVehiclePhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.5,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setUploadingVehicle(true);
      try {
        const photoData = `data:image/jpeg;base64,${result.assets[0].base64}`;
        await userAPI.updateProfile({ vehicle_photo: photoData });
        updateUser({ vehicle_photo: photoData });
        await loadProfile();
        Alert.alert('Success', 'Vehicle photo updated');
      } catch (error) {
        Alert.alert('Error', 'Failed to update vehicle photo');
      } finally {
        setUploadingVehicle(false);
      }
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      const response = await userAPI.getProfile();
      setProfile(response.data);
      if (response.data.bank_details) {
        setBankDetails(response.data.bank_details);
      }
    } catch (error) {
      console.error('Error loading profile:', error);
    }
  };

  const handleUpdatePhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      try {
        const photoData = `data:image/jpeg;base64,${result.assets[0].base64}`;
        await userAPI.updateProfile({ profile_photo: photoData });
        updateUser({ profile_photo: photoData });
        loadProfile();
        Alert.alert('Success', 'Profile photo updated');
      } catch (error) {
        Alert.alert('Error', 'Failed to update photo');
      }
    }
  };

  const handleUpdateBank = async () => {
    if (!bankDetails.bank_name || !bankDetails.account_number || !bankDetails.account_holder) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }

    setLoading(true);
    try {
      await driverAPI.updateBankDetails(bankDetails);
      setEditingBank(false);
      loadProfile();
      Alert.alert('Success', 'Bank details updated successfully');
    } catch (error) {
      Alert.alert('Error', 'Failed to update bank details');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    resetNav();
  };

  // Revokes every outstanding session for this account server-side (bumps
  // `token_version`), then clears local storage. Useful if the driver has
  // lost a phone or suspects their account was accessed elsewhere.
  const handleLogoutEverywhere = () => {
    Alert.alert(
      'Log out from all devices?',
      'This will immediately sign you out everywhere — including this device. You\'ll need to sign in again on every phone or tablet you use.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log out everywhere',
          style: 'destructive',
          onPress: async () => {
            try {
              await authAPI.logoutEverywhere();
            } catch {
              // Even if the server call fails (e.g. offline), still
              // sign out locally so the driver is never stuck.
            }
            await logout();
            resetNav();
          },
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <Header title="My Profile" showBack />
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 40 }]}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {/* Profile Photo */}
        <View style={styles.photoSection}>
          <TouchableOpacity onPress={handleUpdatePhoto}>
            {profile?.profile_photo ? (
              <Image source={{ uri: profile.profile_photo }} style={styles.photo} />
            ) : (
              <View style={styles.photoPlaceholder}>
                <Feather name="truck" size={48} color={COLORS.gray} />
              </View>
            )}
            <View style={styles.editPhotoButton}>
              <Feather name="camera" size={16} color={COLORS.white} />
            </View>
          </TouchableOpacity>
          <Text style={styles.userName}>{profile?.full_name} {profile?.surname}</Text>
          <View style={styles.verifiedBadge}>
            <Feather name="check-circle" size={14} color={COLORS.primary} />
            <Text style={styles.verifiedText}>Verified Driver</Text>
          </View>
          <View style={styles.ratingRow}>
            <Feather name="star" size={18} color={COLORS.warning} />
            <Text style={styles.ratingText}>{profile?.rating?.toFixed(1) || '0.0'}</Text>
            <Text style={styles.ratingCount}>({profile?.total_ratings || 0} ratings)</Text>
          </View>
        </View>

        {/* Vehicle Info */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Vehicle Information</Text>
          <View style={styles.infoRow}>
            <Feather name="truck" size={18} color={COLORS.gray} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Vehicle Type</Text>
              <Text style={styles.infoValue}>{profile?.vehicle_type || 'Not set'}</Text>
            </View>
          </View>
          {profile?.bus_seats && (
            <View style={styles.infoRow}>
              <Feather name="users" size={18} color={COLORS.gray} />
              <View style={styles.infoContent}>
                <Text style={styles.infoLabel}>Bus Capacity</Text>
                <Text style={styles.infoValue}>{profile.bus_seats}</Text>
              </View>
            </View>
          )}
        </View>

        {/* Vehicle Photo */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Vehicle Photo</Text>
            <TouchableOpacity onPress={handleUpdateVehiclePhoto} disabled={uploadingVehicle}>
              <Text style={styles.editText}>{profile?.vehicle_photo ? 'Replace' : 'Upload'}</Text>
            </TouchableOpacity>
          </View>
          {profile?.vehicle_photo ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setVehiclePhotoViewer(profile.vehicle_photo)}
              style={styles.vehiclePhotoContainer}
            >
              <Image source={{ uri: profile.vehicle_photo }} style={styles.vehiclePhoto} />
              <View style={styles.vehiclePhotoBadge}>
                <Feather name="maximize-2" size={14} color={COLORS.white} />
              </View>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.vehiclePhotoEmpty}
              onPress={handleUpdateVehiclePhoto}
              disabled={uploadingVehicle}
              activeOpacity={0.7}
            >
              <Feather name="camera" size={32} color={COLORS.primary} />
              <Text style={styles.vehiclePhotoEmptyText}>
                {uploadingVehicle ? 'Uploading...' : 'Tap to upload a photo of your vehicle'}
              </Text>
              <Text style={styles.vehiclePhotoEmptyHint}>
                Customers will see this when reviewing your quote
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Personal Info */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Personal Information</Text>
          <View style={styles.infoRow}>
            <Feather name="mail" size={18} color={COLORS.gray} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Email</Text>
              <Text style={styles.infoValue}>{profile?.email}</Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Feather name="globe" size={18} color={COLORS.gray} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Location</Text>
              <Text style={styles.infoValue}>{profile?.province}, {profile?.country}</Text>
            </View>
          </View>
        </View>

        {/* Bank Details */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Bank Details</Text>
            {!editingBank && (
              <TouchableOpacity onPress={() => setEditingBank(true)}>
                <Feather name="edit-2" size={20} color={COLORS.primary} />
              </TouchableOpacity>
            )}
          </View>

          {editingBank ? (
            <>
              <Input
                label="Bank Name *"
                value={bankDetails.bank_name}
                onChangeText={(text) => setBankDetails({ ...bankDetails, bank_name: text })}
              />
              <Input
                label="Account Number *"
                value={bankDetails.account_number}
                onChangeText={(text) => setBankDetails({ ...bankDetails, account_number: text })}
                keyboardType="numeric"
              />
              <Input
                label="Account Holder *"
                value={bankDetails.account_holder}
                onChangeText={(text) => setBankDetails({ ...bankDetails, account_holder: text })}
              />
              <Input
                label="Branch Code (Optional)"
                value={bankDetails.branch_code}
                onChangeText={(text) => setBankDetails({ ...bankDetails, branch_code: text })}
              />
              <View style={styles.editButtons}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditingBank(false)}
                  style={styles.editButton}
                />
                <Button
                  title="Save"
                  onPress={handleUpdateBank}
                  loading={loading}
                  style={styles.editButton}
                />
              </View>
            </>
          ) : profile?.bank_details ? (
            <>
              <View style={styles.infoRow}>
                <Feather name="credit-card" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Bank</Text>
                  <Text style={styles.infoValue}>{profile.bank_details.bank_name}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="hash" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Account Number</Text>
                  <Text style={styles.infoValue}>****{profile.bank_details.account_number?.slice(-4)}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="user" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Account Holder</Text>
                  <Text style={styles.infoValue}>{profile.bank_details.account_holder}</Text>
                </View>
              </View>
            </>
          ) : (
            <View style={styles.noBankDetails}>
              <Feather name="alert-circle" size={24} color={COLORS.warning} />
              <Text style={styles.noBankText}>No bank details added</Text>
              <Text style={styles.noBankSubtext}>Add your bank details to receive withdrawals</Text>
            </View>
          )}
        </View>

        {/* Logout Button */}
        <Button
          title="Logout"
          variant="danger"
          onPress={handleLogout}
          icon={<Feather name="log-out" size={20} color={COLORS.white} />}
        />

        {/* Log out from all devices — bumps server-side token_version so
            every outstanding 90-day session (phones, tablets) is revoked
            instantly. Useful if the account may have been accessed on a
            lost device. */}
        <TouchableOpacity
          onPress={handleLogoutEverywhere}
          style={styles.logoutEverywhereBtn}
          accessibilityRole="button"
        >
          <Feather name="shield-off" size={16} color={COLORS.danger} />
          <Text style={styles.logoutEverywhereText}>Log out from all devices</Text>
        </TouchableOpacity>
      </KeyboardAwareScrollView>
      <ImageViewer
        visible={!!vehiclePhotoViewer}
        imageUri={vehiclePhotoViewer || ''}
        onClose={() => setVehiclePhotoViewer(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  logoutEverywhereBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    marginTop: 12,
  },
  logoutEverywhereText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
  },
  photoSection: {
    alignItems: 'center',
    marginBottom: 24,
  },
  photo: {
    width: 120,
    height: 120,
    borderRadius: 60,
  },
  photoPlaceholder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editPhotoButton: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: COLORS.white,
  },
  userName: {
    fontSize: 22,
    fontWeight: 'bold',
    color: COLORS.black,
    marginTop: 16,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
  verifiedText: {
    fontSize: 14,
    color: COLORS.primary,
    fontWeight: '500',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  ratingText: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
  },
  ratingCount: {
    fontSize: 14,
    color: COLORS.gray,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  vehiclePhotoContainer: {
    marginTop: 8,
    borderRadius: SIZES.radius,
    overflow: 'hidden',
    position: 'relative',
  },
  vehiclePhoto: {
    width: '100%',
    height: 200,
    backgroundColor: COLORS.lightGray,
  },
  vehiclePhotoBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  vehiclePhotoEmpty: {
    marginTop: 8,
    paddingVertical: 32,
    borderRadius: SIZES.radius,
    borderWidth: 1.5,
    borderColor: COLORS.primary + '40',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  vehiclePhotoEmptyText: { fontSize: 13, color: COLORS.primary, fontWeight: '600', textAlign: 'center' },
  vehiclePhotoEmptyHint: { fontSize: 11, color: COLORS.gray, textAlign: 'center', paddingHorizontal: 24 },
  editText: { fontSize: 13, color: COLORS.primary, fontWeight: '700' },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
    gap: 12,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 15,
    color: COLORS.black,
    textTransform: 'capitalize',
  },
  editButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  editButton: {
    flex: 1,
  },
  noBankDetails: {
    alignItems: 'center',
    padding: 20,
  },
  noBankText: {
    fontSize: 16,
    fontWeight: '500',
    color: COLORS.black,
    marginTop: 12,
  },
  noBankSubtext: {
    fontSize: 13,
    color: COLORS.gray,
    marginTop: 4,
  },
});
