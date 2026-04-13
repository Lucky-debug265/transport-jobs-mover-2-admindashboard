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
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { Calendar } from 'react-native-calendars';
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
    // Bus / Small Vehicle fields
    trip_type: '',
    number_of_people: '',
    trip_direction: '',
    travel_days: '',
    return_date: '',
    special_requests: '',
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showReturnCalendar, setShowReturnCalendar] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [selectedHour, setSelectedHour] = useState('08');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedPeriod, setSelectedPeriod] = useState<'AM' | 'PM'>('AM');

  const isBusOrSmall = formData.vehicle_type === 'bus' || formData.vehicle_type === 'small_vehicle';

  const HOURS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
  const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

  const confirmTime = () => {
    setFormData({ ...formData, pickup_time: `${selectedHour}:${selectedMinute} ${selectedPeriod}` });
    setShowTimePicker(false);
  };

  // Get today's date in YYYY-MM-DD format for minDate
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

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

    if (photos.length === 0 && formData.item_type !== 'people') {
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
            <Text style={styles.fieldLabel}>Date *</Text>
            <TouchableOpacity
              style={styles.datePickerButton}
              onPress={() => setShowCalendar(true)}
              activeOpacity={0.7}
            >
              <Feather name="calendar" size={20} color={COLORS.primary} />
              <Text style={[
                styles.datePickerText,
                !formData.pickup_date && styles.datePickerPlaceholder
              ]}>
                {formData.pickup_date || 'Select date'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={styles.halfInput}>
            <Text style={styles.fieldLabel}>Time *</Text>
            <TouchableOpacity
              style={styles.datePickerButton}
              onPress={() => setShowTimePicker(true)}
              activeOpacity={0.7}
            >
              <Feather name="clock" size={20} color={COLORS.primary} />
              <Text style={[
                styles.datePickerText,
                !formData.pickup_time && styles.datePickerPlaceholder
              ]}>
                {formData.pickup_time || 'Select time'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Calendar Modal */}
        <Modal
          visible={showCalendar}
          transparent
          animationType="fade"
          onRequestClose={() => setShowCalendar(false)}
        >
          <TouchableOpacity
            style={styles.calendarOverlay}
            activeOpacity={1}
            onPress={() => setShowCalendar(false)}
          >
            <View style={styles.calendarContainer}>
              <View style={styles.calendarHeader}>
                <Text style={styles.calendarTitle}>Select Pickup Date</Text>
                <TouchableOpacity onPress={() => setShowCalendar(false)}>
                  <Feather name="x" size={24} color={COLORS.darkGray} />
                </TouchableOpacity>
              </View>
              <Calendar
                minDate={todayStr}
                markedDates={
                  formData.pickup_date
                    ? {
                        [formData.pickup_date]: {
                          selected: true,
                          selectedColor: COLORS.primary,
                          selectedTextColor: '#FFFFFF',
                        },
                      }
                    : {}
                }
                onDayPress={(day: any) => {
                  setFormData({ ...formData, pickup_date: day.dateString });
                  setShowCalendar(false);
                }}
                theme={{
                  backgroundColor: '#FFFFFF',
                  calendarBackground: '#FFFFFF',
                  todayTextColor: COLORS.primary,
                  selectedDayBackgroundColor: COLORS.primary,
                  selectedDayTextColor: '#FFFFFF',
                  arrowColor: COLORS.primary,
                  monthTextColor: COLORS.black,
                  textDayFontSize: 15,
                  textMonthFontSize: 16,
                  textDayHeaderFontSize: 13,
                  textDayFontWeight: '400',
                  textMonthFontWeight: '600',
                  textSectionTitleColor: COLORS.gray,
                  dayTextColor: COLORS.black,
                  textDisabledColor: '#D9D9D9',
                }}
              />
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Time Picker Modal */}
        <Modal
          visible={showTimePicker}
          transparent
          animationType="fade"
          onRequestClose={() => setShowTimePicker(false)}
        >
          <TouchableOpacity
            style={styles.calendarOverlay}
            activeOpacity={1}
            onPress={() => setShowTimePicker(false)}
          >
            <View style={styles.timePickerContainer} onStartShouldSetResponder={() => true}>
              <View style={styles.calendarHeader}>
                <Text style={styles.calendarTitle}>Select Time</Text>
                <TouchableOpacity onPress={() => setShowTimePicker(false)}>
                  <Feather name="x" size={24} color={COLORS.darkGray} />
                </TouchableOpacity>
              </View>

              {/* Preview */}
              <View style={styles.timePreview}>
                <Feather name="clock" size={20} color={COLORS.primary} />
                <Text style={styles.timePreviewText}>{selectedHour}:{selectedMinute} {selectedPeriod}</Text>
              </View>

              {/* AM / PM Toggle */}
              <View style={styles.periodRow}>
                <TouchableOpacity
                  style={[styles.periodBtn, selectedPeriod === 'AM' && styles.periodBtnActive]}
                  onPress={() => setSelectedPeriod('AM')}
                >
                  <Text style={[styles.periodText, selectedPeriod === 'AM' && styles.periodTextActive]}>AM</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.periodBtn, selectedPeriod === 'PM' && styles.periodBtnActive]}
                  onPress={() => setSelectedPeriod('PM')}
                >
                  <Text style={[styles.periodText, selectedPeriod === 'PM' && styles.periodTextActive]}>PM</Text>
                </TouchableOpacity>
              </View>

              {/* Hours */}
              <Text style={styles.timeLabel}>Hour</Text>
              <View style={styles.timeGrid}>
                {HOURS.map((h) => (
                  <TouchableOpacity
                    key={h}
                    style={[styles.timeCell, selectedHour === h && styles.timeCellActive]}
                    onPress={() => setSelectedHour(h)}
                  >
                    <Text style={[styles.timeCellText, selectedHour === h && styles.timeCellTextActive]}>{h}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Minutes */}
              <Text style={styles.timeLabel}>Minute</Text>
              <View style={styles.timeGrid}>
                {MINUTES.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.timeCell, selectedMinute === m && styles.timeCellActive]}
                    onPress={() => setSelectedMinute(m)}
                  >
                    <Text style={[styles.timeCellText, selectedMinute === m && styles.timeCellTextActive]}>{m}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Confirm */}
              <TouchableOpacity style={styles.timeConfirmBtn} onPress={confirmTime}>
                <Text style={styles.timeConfirmText}>Confirm Time</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </Modal>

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

        {/* Bus / Small Vehicle Extra Fields */}
        {isBusOrSmall && (
          <View style={styles.tripFieldsContainer}>
            <View style={styles.tripFieldsHeader}>
              <Feather name="navigation" size={16} color={COLORS.primary} />
              <Text style={styles.tripFieldsTitle}>Trip Details</Text>
            </View>

            {/* Trip Type */}
            <Dropdown
              label="Trip Type *"
              placeholder="Select trip type"
              value={formData.trip_type}
              options={[
                { label: 'Short Trip', value: 'short_trip' },
                { label: 'Long Distance Trip', value: 'long_distance' },
              ]}
              onSelect={(value) => setFormData({ ...formData, trip_type: value })}
            />

            {/* Number of People */}
            <Input
              label="Number of People *"
              placeholder="How many passengers?"
              value={formData.number_of_people}
              onChangeText={(text) => setFormData({ ...formData, number_of_people: text.replace(/[^0-9]/g, '') })}
              leftIcon="users"
              keyboardType="numeric"
            />

            {/* Trip Direction */}
            <Dropdown
              label="Trip Direction *"
              placeholder="Select trip direction"
              value={formData.trip_direction}
              options={[
                { label: 'One Way Trip', value: 'one_way' },
                { label: 'Return Trip', value: 'return' },
              ]}
              onSelect={(value) => setFormData({ ...formData, trip_direction: value, return_date: value === 'one_way' ? '' : formData.return_date })}
            />

            {/* Travel Days */}
            <Input
              label="How Many Days Traveling *"
              placeholder="Number of days"
              value={formData.travel_days}
              onChangeText={(text) => setFormData({ ...formData, travel_days: text.replace(/[^0-9]/g, '') })}
              leftIcon="sun"
              keyboardType="numeric"
            />

            {/* Return Date (shown when return trip selected) */}
            {formData.trip_direction === 'return' && (
              <View>
                <Text style={styles.fieldLabel}>Date of Return *</Text>
                <TouchableOpacity
                  style={styles.datePickerButton}
                  onPress={() => setShowReturnCalendar(true)}
                  activeOpacity={0.7}
                >
                  <Feather name="calendar" size={20} color={COLORS.primary} />
                  <Text style={[
                    styles.datePickerText,
                    !formData.return_date && styles.datePickerPlaceholder
                  ]}>
                    {formData.return_date || 'Select return date'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Special Requests */}
            <Input
              label="Special Requests (Optional)"
              placeholder="Bring trailer (extra luggage space), wheelchair accessibility, etc..."
              value={formData.special_requests}
              onChangeText={(text) => setFormData({ ...formData, special_requests: text })}
              multiline
              numberOfLines={3}
              style={{ height: 80, textAlignVertical: 'top' }}
            />
          </View>
        )}

        {/* Return Date Calendar Modal */}
        <Modal
          visible={showReturnCalendar}
          transparent
          animationType="fade"
          onRequestClose={() => setShowReturnCalendar(false)}
        >
          <TouchableOpacity
            style={styles.calendarOverlay}
            activeOpacity={1}
            onPress={() => setShowReturnCalendar(false)}
          >
            <View style={styles.calendarContainer}>
              <View style={styles.calendarHeader}>
                <Text style={styles.calendarTitle}>Select Return Date</Text>
                <TouchableOpacity onPress={() => setShowReturnCalendar(false)}>
                  <Feather name="x" size={24} color={COLORS.darkGray} />
                </TouchableOpacity>
              </View>
              <Calendar
                minDate={formData.pickup_date || todayStr}
                markedDates={
                  formData.return_date
                    ? {
                        [formData.return_date]: {
                          selected: true,
                          selectedColor: COLORS.primary,
                          selectedTextColor: '#FFFFFF',
                        },
                      }
                    : {}
                }
                onDayPress={(day: any) => {
                  setFormData({ ...formData, return_date: day.dateString });
                  setShowReturnCalendar(false);
                }}
                theme={{
                  backgroundColor: '#FFFFFF',
                  calendarBackground: '#FFFFFF',
                  todayTextColor: COLORS.primary,
                  selectedDayBackgroundColor: COLORS.primary,
                  selectedDayTextColor: '#FFFFFF',
                  arrowColor: COLORS.primary,
                  monthTextColor: COLORS.black,
                  textDayFontSize: 15,
                  textMonthFontSize: 16,
                  textDayHeaderFontSize: 13,
                  textDayFontWeight: '400',
                  textMonthFontWeight: '600',
                  textSectionTitleColor: COLORS.gray,
                  dayTextColor: COLORS.black,
                  textDisabledColor: '#D9D9D9',
                }}
              />
            </View>
          </TouchableOpacity>
        </Modal>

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
          <Text style={styles.photosLabel}>
            {formData.item_type === 'people' ? 'Photos (Optional, Max 3)' : 'Photos * (Max 3)'}
          </Text>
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
  fieldLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 8,
  },
  datePickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    borderRadius: SIZES.radius,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 16,
    gap: 12,
  },
  datePickerText: {
    fontSize: 16,
    color: COLORS.black,
  },
  datePickerPlaceholder: {
    color: COLORS.gray,
  },
  calendarOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  calendarContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    width: '100%',
    maxWidth: 380,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
  },
  timePickerContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 380,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
  },
  timePreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary + '10',
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    marginBottom: 16,
  },
  timePreviewText: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.primary,
    letterSpacing: 1,
  },
  periodRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  periodBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
  },
  periodBtnActive: {
    backgroundColor: COLORS.primary,
  },
  periodText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.gray,
  },
  periodTextActive: {
    color: COLORS.white,
  },
  timeLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.darkGray,
    marginBottom: 8,
  },
  timeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  timeCell: {
    width: '14.5%',
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: COLORS.background,
    alignItems: 'center',
  },
  timeCellActive: {
    backgroundColor: COLORS.primary,
  },
  timeCellText: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
  },
  timeCellTextActive: {
    color: COLORS.white,
    fontWeight: '700',
  },
  timeConfirmBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  timeConfirmText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  calendarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  calendarTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.black,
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
  tripFieldsContainer: {
    backgroundColor: COLORS.primary + '08',
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: COLORS.primary + '20',
  },
  tripFieldsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  tripFieldsTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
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
