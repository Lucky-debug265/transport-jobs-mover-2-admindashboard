import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Image,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { COLORS, SIZES, ITEM_TYPES, VEHICLE_TYPES, BUS_SEAT_OPTIONS, BAKKIE_SIZE_OPTIONS } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Input } from '../../src/components/Input';
import { Button } from '../../src/components/Button';
import { Dropdown } from '../../src/components/Dropdown';
import { jobAPI } from '../../src/services/api';
import { useAuthStore } from '../../src/store/authStore';

export default function CreateJobScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  
  const [formData, setFormData] = useState({
    item_type: '',
    pickup_location: '',
    pickup_lat: null as number | null,
    pickup_lng: null as number | null,
    dropoff_location: '',
    dropoff_lat: null as number | null,
    dropoff_lng: null as number | null,
    pickup_date: '',
    pickup_time: '',
    vehicle_type: '',
    bus_seats: '',
    bakkie_size: '',
    additional_info: '',
    is_fragile: false,
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);

  const getCurrentLocation = async (type: 'pickup' | 'dropoff') => {
    setGettingLocation(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Please enable location permissions');
        return;
      }

      const location = await Location.getCurrentPositionAsync({});
      const [address] = await Location.reverseGeocodeAsync({
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      });

      const addressStr = `${address.street || ''} ${address.city || ''}, ${address.region || ''}`;

      if (type === 'pickup') {
        setFormData({
          ...formData,
          pickup_location: addressStr.trim(),
          pickup_lat: location.coords.latitude,
          pickup_lng: location.coords.longitude,
        });
      } else {
        setFormData({
          ...formData,
          dropoff_location: addressStr.trim(),
          dropoff_lat: location.coords.latitude,
          dropoff_lng: location.coords.longitude,
        });
      }
    } catch (error) {
      Alert.alert('Error', 'Could not get location');
    } finally {
      setGettingLocation(false);
    }
  };

  const pickImage = async () => {
    if (photos.length >= 3) {
      Alert.alert('Limit Reached', 'Maximum 3 photos allowed');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.5,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      setPhotos([...photos, `data:image/jpeg;base64,${result.assets[0].base64}`]);
    }
  };

  const removePhoto = (index: number) => {
    setPhotos(photos.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    if (!formData.item_type || !formData.pickup_location || !formData.dropoff_location ||
        !formData.pickup_date || !formData.pickup_time || !formData.vehicle_type) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }

    if (photos.length === 0) {
      Alert.alert('Error', 'Please add at least one photo');
      return;
    }

    setLoading(true);
    try {
      const response = await jobAPI.create({
        ...formData,
        photos,
      });
      Alert.alert('Success', 'Job created successfully!', [
        { text: 'OK', onPress: () => router.push(`/(user)/job-details?id=${response.data.id}`) }
      ]);
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || 'Failed to create job');
    } finally {
      setLoading(false);
    }
  };

  const itemTypeOptions = ITEM_TYPES.map(i => ({ label: i.label, value: i.id }));
  const vehicleOptions = VEHICLE_TYPES.map(v => ({ label: v.label, value: v.id }));
  const busOptions = BUS_SEAT_OPTIONS.map(b => ({ label: b.label, value: b.id }));
  const bakkieOptions = BAKKIE_SIZE_OPTIONS.map(b => ({ label: b.label, value: b.id }));

  return (
    <View style={styles.container}>
      <Header title="Create Job" showBack />
      
      <ScrollView 
        style={styles.content} 
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Item Type */}
        <Dropdown
          label="Item Type *"
          placeholder="What are you moving?"
          value={formData.item_type}
          options={itemTypeOptions}
          onSelect={(value) => setFormData({ ...formData, item_type: value })}
        />

        {/* Pickup Location */}
        <View style={styles.locationContainer}>
          <Input
            label="Pickup Location *"
            placeholder="Enter pickup address"
            value={formData.pickup_location}
            onChangeText={(text) => setFormData({ ...formData, pickup_location: text })}
            leftIcon="map-pin"
          />
          <TouchableOpacity
            style={styles.locationButton}
            onPress={() => getCurrentLocation('pickup')}
            disabled={gettingLocation}
          >
            <Feather name="crosshair" size={20} color={COLORS.primary} />
            <Text style={styles.locationButtonText}>Use Current</Text>
          </TouchableOpacity>
        </View>

        {/* Dropoff Location */}
        <View style={styles.locationContainer}>
          <Input
            label="Drop-off Location *"
            placeholder="Enter drop-off address"
            value={formData.dropoff_location}
            onChangeText={(text) => setFormData({ ...formData, dropoff_location: text })}
            leftIcon="flag"
          />
          <TouchableOpacity
            style={styles.locationButton}
            onPress={() => getCurrentLocation('dropoff')}
            disabled={gettingLocation}
          >
            <Feather name="crosshair" size={20} color={COLORS.primary} />
            <Text style={styles.locationButtonText}>Use Current</Text>
          </TouchableOpacity>
        </View>

        {/* Date and Time */}
        <View style={styles.row}>
          <View style={styles.halfInput}>
            <Input
              label="Date *"
              placeholder="YYYY-MM-DD"
              value={formData.pickup_date}
              onChangeText={(text) => setFormData({ ...formData, pickup_date: text })}
              leftIcon="calendar"
            />
          </View>
          <View style={styles.halfInput}>
            <Input
              label="Time *"
              placeholder="HH:MM"
              value={formData.pickup_time}
              onChangeText={(text) => setFormData({ ...formData, pickup_time: text })}
              leftIcon="clock"
            />
          </View>
        </View>

        {/* Vehicle Type */}
        <Dropdown
          label="Vehicle Type *"
          placeholder="Select vehicle type"
          value={formData.vehicle_type}
          options={vehicleOptions}
          onSelect={(value) => setFormData({ ...formData, vehicle_type: value, bus_seats: '', bakkie_size: '' })}
        />

        {formData.vehicle_type === 'bus' && (
          <Dropdown
            label="Bus Capacity *"
            placeholder="Select bus size"
            value={formData.bus_seats}
            options={busOptions}
            onSelect={(value) => setFormData({ ...formData, bus_seats: value })}
          />
        )}

        {formData.vehicle_type === 'bakkie' && (
          <Dropdown
            label="Bakkie Size *"
            placeholder="Select bakkie size"
            value={formData.bakkie_size}
            options={bakkieOptions}
            onSelect={(value) => setFormData({ ...formData, bakkie_size: value })}
          />
        )}

        {/* Additional Info */}
        <Input
          label="Additional Information"
          placeholder="Any special instructions..."
          value={formData.additional_info}
          onChangeText={(text) => setFormData({ ...formData, additional_info: text })}
          multiline
          numberOfLines={3}
          style={{ height: 80, textAlignVertical: 'top' }}
        />

        {/* Fragile Toggle */}
        <TouchableOpacity
          style={styles.fragileToggle}
          onPress={() => setFormData({ ...formData, is_fragile: !formData.is_fragile })}
        >
          <Feather
            name={formData.is_fragile ? 'check-square' : 'square'}
            size={24}
            color={formData.is_fragile ? COLORS.warning : COLORS.gray}
          />
          <Text style={styles.fragileText}>Contains fragile items</Text>
          <Feather name="alert-triangle" size={20} color={COLORS.warning} />
        </TouchableOpacity>

        {/* Photos */}
        <View style={styles.photosSection}>
          <Text style={styles.photosLabel}>Photos * (Max 3)</Text>
          <View style={styles.photosGrid}>
            {photos.map((photo, index) => (
              <View key={index} style={styles.photoContainer}>
                <Image source={{ uri: photo }} style={styles.photo} />
                <TouchableOpacity
                  style={styles.removePhoto}
                  onPress={() => removePhoto(index)}
                >
                  <Feather name="x" size={16} color={COLORS.white} />
                </TouchableOpacity>
              </View>
            ))}
            {photos.length < 3 && (
              <TouchableOpacity style={styles.addPhotoButton} onPress={pickImage}>
                <Feather name="camera" size={24} color={COLORS.gray} />
                <Text style={styles.addPhotoText}>Add Photo</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Currency Info */}
        <View style={styles.currencyInfo}>
          <Feather name="info" size={16} color={COLORS.info} />
          <Text style={styles.currencyText}>
            Quotes will be in {user?.currency_symbol} ({user?.currency})
          </Text>
        </View>
      </ScrollView>

      {/* Submit Button */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          title="Post Job"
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
  locationContainer: {
    position: 'relative',
  },
  locationButton: {
    position: 'absolute',
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  locationButtonText: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: '500',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  halfInput: {
    flex: 1,
  },
  fragileToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.white,
    padding: 16,
    borderRadius: SIZES.radius,
    marginBottom: 16,
  },
  fragileText: {
    flex: 1,
    fontSize: 15,
    color: COLORS.darkGray,
  },
  photosSection: {
    marginBottom: 16,
  },
  photosLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 12,
  },
  photosGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  photoContainer: {
    position: 'relative',
  },
  photo: {
    width: 100,
    height: 100,
    borderRadius: SIZES.radius,
  },
  removePhoto: {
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
  addPhotoButton: {
    width: 100,
    height: 100,
    borderRadius: SIZES.radius,
    borderWidth: 2,
    borderColor: COLORS.lightGray,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.white,
  },
  addPhotoText: {
    fontSize: 12,
    color: COLORS.gray,
    marginTop: 4,
  },
  currencyInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    backgroundColor: COLORS.info + '15',
    borderRadius: SIZES.radius,
  },
  currencyText: {
    fontSize: 13,
    color: COLORS.info,
  },
  footer: {
    padding: 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
});
