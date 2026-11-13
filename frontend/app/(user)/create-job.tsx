import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Platform,
  Modal,
  Linking,
} from 'react-native';
import { Image } from 'expo-image';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useRouter, useLocalSearchParams } from 'expo-router';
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
  const { edit: editJobId } = useLocalSearchParams<{ edit?: string }>();
  const isEditing = !!editJobId;
  
  const [formData, setFormData] = useState({
    item_type: '',
    item_type_other: '',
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
    // Staff Transport fields
    payment_frequency: '',
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [pickupLocations, setPickupLocations] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showReturnCalendar, setShowReturnCalendar] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [selectedHour, setSelectedHour] = useState('08');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedPeriod, setSelectedPeriod] = useState<'AM' | 'PM'>('AM');

  const isBusOrSmall = formData.vehicle_type === 'bus' || formData.vehicle_type === 'small_vehicle';
  const isStaffTransport = formData.item_type === 'staff_transport';
  // Vehicles allowed for staff transport (small vehicles and buses)
  const STAFF_TRANSPORT_VEHICLES = ['small_vehicle', 'bus'];

  const HOURS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
  const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

  // ─── Edit mode: prefill the form from the existing job ──────────────
  // When `?edit=<jobId>` is present we load the job and populate the entire
  // form (including photos) so the user can change fields without losing
  // anything. On submit we hit PUT /jobs/{id} instead of POST /jobs.
  useEffect(() => {
    if (!editJobId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data: job } = await jobAPI.getOne(String(editJobId));
        if (cancelled || !job) return;

        // Apply server time string to picker state (best-effort parse).
        const t: string = job.pickup_time || '';
        const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(t.trim());
        if (m) {
          const hh = m[1].padStart(2, '0');
          setSelectedHour(hh);
          setSelectedMinute(m[2]);
          if (m[3]) setSelectedPeriod(m[3].toUpperCase() as 'AM' | 'PM');
        }

        setFormData({
          item_type: job.item_type || '',
          item_type_other: job.item_type_other || '',
          pickup_location: job.pickup_location || '',
          pickup_lat: job.pickup_lat ?? null,
          pickup_lng: job.pickup_lng ?? null,
          dropoff_location: job.dropoff_location || '',
          dropoff_lat: job.dropoff_lat ?? null,
          dropoff_lng: job.dropoff_lng ?? null,
          pickup_date: job.pickup_date || '',
          pickup_time: job.pickup_time || '',
          vehicle_type: job.vehicle_type || '',
          bus_seats: job.bus_seats || '',
          bakkie_size: job.bakkie_size || '',
          additional_info: job.additional_info || '',
          is_fragile: !!job.is_fragile,
          trip_type: job.trip_type || '',
          number_of_people: job.number_of_people || '',
          trip_direction: job.trip_direction || '',
          travel_days: job.travel_days || '',
          return_date: job.return_date || '',
          special_requests: job.special_requests || '',
          payment_frequency: job.payment_frequency || '',
        });
        setPhotos(Array.isArray(job.photos) ? job.photos : []);
        // Restore per-person pickup locations for staff transport edit
        if (job.item_type === 'staff_transport' && Array.isArray(job.pickup_locations) && job.pickup_locations.length > 0) {
          setPickupLocations(job.pickup_locations);
        }
      } catch (err: any) {
        Alert.alert('Could not load job', err?.response?.data?.detail || 'Please try again.');
      }
    })();
    return () => { cancelled = true; };
  }, [editJobId]);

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
      // ── Web fallback ────────────────────────────────────────────────
      // expo-location uses navigator.geolocation under the hood on web,
      // but reverse-geocode is unsupported. Handle web explicitly so the
      // button at least fills coordinates and a sensible placeholder.
      if (Platform.OS === 'web') {
        if (!('geolocation' in navigator)) {
          Alert.alert(
            'Location unavailable',
            'Your browser does not support geolocation. Please enter the address manually.',
          );
          return;
        }
        const coords: GeolocationCoordinates = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve(pos.coords),
            (err) => reject(err),
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
          );
        });
        // Best-effort reverse geocode via OpenStreetMap Nominatim (no key required).
        let label = `Lat ${coords.latitude.toFixed(5)}, Lng ${coords.longitude.toFixed(5)}`;
        try {
          const resp = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${coords.latitude}&lon=${coords.longitude}`,
            { headers: { 'Accept-Language': 'en' } },
          );
          if (resp.ok) {
            const j = await resp.json();
            if (j?.display_name) label = j.display_name;
          }
        } catch { /* ignore — keep coordinate label */ }

        setFormData((prev) => ({
          ...prev,
          ...(type === 'pickup'
            ? { pickup_location: label, pickup_lat: coords.latitude, pickup_lng: coords.longitude }
            : { dropoff_location: label, dropoff_lat: coords.latitude, dropoff_lng: coords.longitude }),
        }));
        return;
      }

      // ── Native (iOS / Android) ──────────────────────────────────────
      const current = await Location.getForegroundPermissionsAsync();
      let status = current.status;
      let canAskAgain = current.canAskAgain;
      if (status !== 'granted') {
        if (canAskAgain) {
          const req = await Location.requestForegroundPermissionsAsync();
          status = req.status;
          canAskAgain = req.canAskAgain;
        }
      }
      if (status !== 'granted') {
        if (!canAskAgain) {
          Alert.alert(
            'Location permission needed',
            'Please enable location access in Settings to autofill your current address.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ],
          );
        } else {
          Alert.alert('Permission denied', 'We need location access to autofill your address.');
        }
        return;
      }

      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      let label = `Lat ${location.coords.latitude.toFixed(5)}, Lng ${location.coords.longitude.toFixed(5)}`;
      try {
        const geocoded = await Location.reverseGeocodeAsync({
          latitude: location.coords.latitude,
          longitude: location.coords.longitude,
        });
        const address = geocoded?.[0];
        if (address) {
          const parts = [
            address.streetNumber,
            address.street,
            address.district,
            address.city || address.subregion,
            address.region,
            address.country,
          ].filter((p): p is string => !!p && p.trim().length > 0);
          if (parts.length) label = parts.join(', ');
        }
      } catch { /* keep coordinate label on geocode failure */ }

      setFormData((prev) => ({
        ...prev,
        ...(type === 'pickup'
          ? { pickup_location: label, pickup_lat: location.coords.latitude, pickup_lng: location.coords.longitude }
          : { dropoff_location: label, dropoff_lat: location.coords.latitude, dropoff_lng: location.coords.longitude }),
      }));
    } catch (error: any) {
      const msg = error?.message || 'Could not get your location. Please enter it manually.';
      Alert.alert('Location error', msg);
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
    // Build a friendly list of missing required fields so the user knows
    // exactly what to fix instead of just "Please fill in all required fields".
    const missing: string[] = [];
    if (!formData.item_type) missing.push('Item type');
    if (formData.item_type === 'other' && !formData.item_type_other.trim()) {
      missing.push('Item description (required when "Other" is selected)');
    }
    // For staff transport: validate per-person pickups; otherwise validate single field
    if (isStaffTransport) {
      if (pickupLocations.length === 0) {
        missing.push('Number of people (enter at least 1 to add pickup locations)');
      } else if (!pickupLocations[0]?.trim()) {
        // Only the first pickup is mandatory; the rest are optional
        missing.push('Person 1 pickup location is required');
      }
    } else {
      if (!formData.pickup_location.trim()) missing.push('Pickup location');
    }
    if (!formData.dropoff_location.trim()) missing.push('Drop-off location');
    if (!formData.pickup_date) missing.push('Pickup date');
    if (!formData.pickup_time) missing.push('Pickup time');
    if (!formData.vehicle_type) missing.push('Vehicle type');

    // Conditional requirements for bus/small-vehicle workflow (not applicable to staff_transport).
    if (isBusOrSmall && !isStaffTransport) {
      if (!formData.trip_type) missing.push('Trip type');
      if (!formData.number_of_people) missing.push('Number of people');
      if (!formData.trip_direction) missing.push('Trip direction');
      if (formData.trip_direction === 'return' && !formData.return_date) {
        missing.push('Return date');
      }
    }

    // Staff Transport number_of_people is already validated above via pickupLocations check
    if (isStaffTransport && !formData.payment_frequency) {
      missing.push('Payment frequency (Weekly or Monthly)');
    }
    if (formData.vehicle_type === 'bus' && !formData.bus_seats) {
      missing.push('Bus seat option');
    }
    if (formData.vehicle_type === 'bakkie' && !formData.bakkie_size) {
      missing.push('Bakkie size');
    }

    // Photos are required for everything except people/staff_transport.
    if (photos.length === 0 && formData.item_type !== 'people' && formData.item_type !== 'staff_transport') {
      missing.push('At least one photo');
    }

    if (missing.length > 0) {
      const list = missing.map((m) => `• ${m}`).join('\n');
      Alert.alert(
        'Missing required information',
        `Please fill in the following before posting:\n\n${list}`,
      );
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...formData,
        photos,
        // For staff transport pass per-person pickup locations; set pickup_location to summary
        ...(isStaffTransport && pickupLocations.length > 0 ? {
          pickup_locations: pickupLocations,
          pickup_location: pickupLocations[0] || '',
        } : {}),
      };
      if (isEditing && editJobId) {
        // Edit flow → PUT /jobs/{id}, then return to the job details screen.
        await jobAPI.update(String(editJobId), payload);
        Alert.alert('Saved', 'Your job has been updated.', [
          { text: 'OK', onPress: () => router.replace(`/(user)/job-details?id=${editJobId}`) },
        ]);
      } else {
        const response = await jobAPI.create(payload);
        Alert.alert('Success', 'Job created successfully!', [
          { text: 'OK', onPress: () => router.push(`/(user)/job-details?id=${response.data.id}`) },
        ]);
      }
    } catch (error: any) {
      Alert.alert('Error', error.response?.data?.detail || (isEditing ? 'Failed to update job' : 'Failed to create job'));
    } finally {
      setLoading(false);
    }
  };

  const itemTypeOptions = ITEM_TYPES.map(i => ({ label: i.label, value: i.id }));
  // When staff transport is selected, only show private vehicle and bus
  const vehicleOptions = isStaffTransport
    ? VEHICLE_TYPES.filter(v => STAFF_TRANSPORT_VEHICLES.includes(v.id)).map(v => ({ label: v.label, value: v.id }))
    : VEHICLE_TYPES.map(v => ({ label: v.label, value: v.id }));
  const busOptions = BUS_SEAT_OPTIONS.map(b => ({ label: b.label, value: b.id }));
  const bakkieOptions = BAKKIE_SIZE_OPTIONS.map(b => ({ label: b.label, value: b.id }));

  return (
    <View style={styles.container}>
      <Header title={isEditing ? 'Edit Job' : 'Create Job'} showBack />
      
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 100 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={20}
      >
        {/* Item Type */}
        <Dropdown
          label="Item Type *"
          placeholder="What are you moving?"
          value={formData.item_type}
          options={itemTypeOptions}
          onSelect={(value) => {
            const newIsStaff = value === 'staff_transport';
            const currentVehicleValid = !newIsStaff || STAFF_TRANSPORT_VEHICLES.includes(formData.vehicle_type);
            setFormData({
              ...formData,
              item_type: value,
              item_type_other: '',
              // Reset vehicle_type when switching to staff_transport if current vehicle is not allowed
              vehicle_type: currentVehicleValid ? formData.vehicle_type : '',
              bus_seats: currentVehicleValid ? formData.bus_seats : '',
            });
            // Reset pickup locations when switching away from staff transport
            if (!newIsStaff) {
              setPickupLocations([]);
              setFormData(prev => ({ ...prev, payment_frequency: '' }));
            }
          }}
        />

        {/* Other — custom description field */}
        {formData.item_type === 'other' && (
          <Input
            label="Describe your item *"
            placeholder="e.g. antique piano, industrial equipment…"
            value={formData.item_type_other}
            onChangeText={(text) => setFormData({ ...formData, item_type_other: text })}
            leftIcon="edit-3"
            maxLength={120}
          />
        )}

        {/* Staff Transport — number of people */}
        {isStaffTransport && (
          <>
            <Input
              label="Number of People *"
              placeholder="How many people need transport?"
              value={formData.number_of_people}
              onChangeText={(text) => {
                const sanitized = text.replace(/[^0-9]/g, '');
                const count = Math.min(parseInt(sanitized) || 0, 50);
                setFormData({ ...formData, number_of_people: sanitized });
                // Resize per-person pickup array, preserving existing values
                setPickupLocations(prev => {
                  if (count > prev.length) {
                    return [...prev, ...Array(count - prev.length).fill('')];
                  }
                  return prev.slice(0, count);
                });
              }}
              leftIcon="users"
              keyboardType="numeric"
            />

            {/* Payment Frequency */}
            <View style={styles.payFreqSection}>
              <Text style={styles.payFreqLabel}>Payment Frequency *</Text>
              <View style={styles.payFreqRow}>
                {(['weekly', 'monthly'] as const).map((opt) => {
                  const active = formData.payment_frequency === opt;
                  return (
                    <TouchableOpacity
                      key={opt}
                      style={[styles.payFreqBtn, active && styles.payFreqBtnActive]}
                      onPress={() => setFormData({ ...formData, payment_frequency: opt })}
                      activeOpacity={0.8}
                    >
                      <Feather
                        name={opt === 'weekly' ? 'calendar' : 'repeat'}
                        size={16}
                        color={active ? COLORS.white : COLORS.darkGray}
                      />
                      <Text style={[styles.payFreqBtnText, active && styles.payFreqBtnTextActive]}>
                        {opt === 'weekly' ? 'Weekly' : 'Monthly'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </>
        )}

        {/* Pickup Location(s) */}
        {isStaffTransport ? (
          /* Staff Transport — one field per person */
          pickupLocations.length > 0 ? (
            pickupLocations.map((loc, idx) => (
              <View key={idx} style={styles.locationContainer}>
                <Input
                  label={idx === 0 ? 'Person 1 Pickup Location *' : `Person ${idx + 1} Pickup Location (Optional)`}
                  placeholder={`Enter pickup address for Person ${idx + 1}`}
                  value={loc}
                  onChangeText={(text) => {
                    const updated = [...pickupLocations];
                    updated[idx] = text;
                    setPickupLocations(updated);
                  }}
                  leftIcon="map-pin"
                />
              </View>
            ))
          ) : (
            <View style={styles.staffPickupHint}>
              <Feather name="info" size={14} color={COLORS.darkGray} />
              <Text style={styles.staffPickupHintText}>
                Enter the number of people above to add pickup locations for each person.
              </Text>
            </View>
          )
        ) : (
          /* Standard single pickup */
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
        )}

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

        {/* Bus / Small Vehicle Extra Fields — hidden for Staff Transport (uses its own fields) */}
        {isBusOrSmall && !isStaffTransport && (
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
            {(formData.item_type === 'people' || formData.item_type === 'staff_transport') ? 'Photos (Optional, Max 3)' : 'Photos * (Max 3)'}
          </Text>
          <View style={styles.photosGrid}>
            {photos.map((photo, index) => (
              <View key={index} style={styles.photoContainer}>
                <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" cachePolicy="memory-disk" />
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
      </KeyboardAwareScrollView>

      {/* Submit Button */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
        <Button
          title={isEditing ? 'Save Changes' : 'Post Job'}
          onPress={handleSubmit}
          loading={loading}
          icon={<Feather name={isEditing ? 'save' : 'send'} size={20} color={COLORS.white} />}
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
  staffPickupHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.lightGray,
    borderRadius: 8,
    padding: 12,
    marginBottom: 8,
  },
  staffPickupHintText: {
    flex: 1,
    fontSize: 13,
    color: COLORS.darkGray,
    lineHeight: 18,
  },
  payFreqSection: {
    marginBottom: 8,
  },
  payFreqLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.darkGray,
    marginBottom: 10,
  },
  payFreqRow: {
    flexDirection: 'row',
    gap: 12,
  },
  payFreqBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: SIZES.radius,
    borderWidth: 1.5,
    borderColor: COLORS.lightGray,
    backgroundColor: COLORS.white,
  },
  payFreqBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  payFreqBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.darkGray,
  },
  payFreqBtnTextActive: {
    color: COLORS.white,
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
