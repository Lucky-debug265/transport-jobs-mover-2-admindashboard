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
import { userAPI, authAPI } from '../../src/services/api';
import { useNavigationReset } from '../../src/hooks/useNavigationReset';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, updateUser, logout } = useAuthStore();
  const resetNav = useNavigationReset();
  
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [formData, setFormData] = useState({
    full_name: '',
    surname: '',
    physical_address: '',
  });

  useEffect(() => {
    loadProfile();
  }, []);

  const loadProfile = async () => {
    try {
      const response = await userAPI.getProfile();
      setProfile(response.data);
      setFormData({
        full_name: response.data.full_name || '',
        surname: response.data.surname || '',
        physical_address: response.data.physical_address || '',
      });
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

  const handleSave = async () => {
    setLoading(true);
    try {
      await userAPI.updateProfile(formData);
      updateUser(formData);
      setEditing(false);
      loadProfile();
      Alert.alert('Success', 'Profile updated successfully');
    } catch (error) {
      Alert.alert('Error', 'Failed to update profile');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    resetNav();
  };

  // Revokes every outstanding session for this account server-side (bumps
  // `token_version`), then clears local storage. Useful if the user has
  // lost a phone or suspects their account was accessed on another device.
  const handleLogoutEverywhere = () => {
    Alert.alert(
      'Log out from all devices?',
      "This will immediately sign you out everywhere — including this device. You'll need to sign in again on every phone or tablet you use.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log out everywhere',
          style: 'destructive',
          onPress: async () => {
            try {
              await authAPI.logoutEverywhere();
            } catch {
              // Even if the server call fails (e.g. offline), we still
              // sign out locally so the user is never stuck.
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
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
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
                <Feather name="user" size={48} color={COLORS.gray} />
              </View>
            )}
            <View style={styles.editPhotoButton}>
              <Feather name="camera" size={16} color={COLORS.white} />
            </View>
          </TouchableOpacity>
          <Text style={styles.userName}>{profile?.full_name} {profile?.surname}</Text>
          <Text style={styles.userEmail}>{profile?.email}</Text>
        </View>

        {/* Info Card */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Personal Information</Text>
            {!editing && (
              <TouchableOpacity onPress={() => setEditing(true)}>
                <Feather name="edit-2" size={20} color={COLORS.primary} />
              </TouchableOpacity>
            )}
          </View>

          {editing ? (
            <>
              <Input
                label="First Name"
                value={formData.full_name}
                onChangeText={(text) => setFormData({ ...formData, full_name: text })}
              />
              <Input
                label="Surname"
                value={formData.surname}
                onChangeText={(text) => setFormData({ ...formData, surname: text })}
              />
              <Input
                label="Address"
                value={formData.physical_address}
                onChangeText={(text) => setFormData({ ...formData, physical_address: text })}
              />
              <View style={styles.editButtons}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => setEditing(false)}
                  style={styles.editButton}
                />
                <Button
                  title="Save"
                  onPress={handleSave}
                  loading={loading}
                  style={styles.editButton}
                />
              </View>
            </>
          ) : (
            <>
              <View style={styles.infoRow}>
                <Feather name="user" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Full Name</Text>
                  <Text style={styles.infoValue}>{profile?.full_name} {profile?.surname}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="mail" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Email</Text>
                  <Text style={styles.infoValue}>{profile?.email}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="map-pin" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Address</Text>
                  <Text style={styles.infoValue}>{profile?.physical_address || 'Not set'}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="globe" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Location</Text>
                  <Text style={styles.infoValue}>{profile?.province}, {profile?.country}</Text>
                </View>
              </View>
              <View style={styles.infoRow}>
                <Feather name="dollar-sign" size={18} color={COLORS.gray} />
                <View style={styles.infoContent}>
                  <Text style={styles.infoLabel}>Currency</Text>
                  <Text style={styles.infoValue}>{profile?.currency_symbol} ({profile?.currency})</Text>
                </View>
              </View>
            </>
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
  userEmail: {
    fontSize: 14,
    color: COLORS.gray,
    marginTop: 4,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 24,
  },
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
  },
  editButtons: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  editButton: {
    flex: 1,
  },
});
