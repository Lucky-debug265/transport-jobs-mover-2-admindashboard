/**
 * LiveTrackingMap — Native implementation (iOS / Android)
 * Uses react-native-maps to show driver's live location.
 */
import React, { useRef, useEffect } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { COLORS, SIZES } from '../constants/theme';
import type { LatLng, LiveTrackingMapProps } from './LiveTrackingMap';

export { haversineKm } from './LiveTrackingMap';

export function LiveTrackingMap({
  driverLocation,
  destinationCoords,
  originCoords,
  height = 240,
  title,
  showOrigin,
}: LiveTrackingMapProps) {
  const mapRef = useRef<MapView>(null);

  useEffect(() => {
    if (!mapRef.current || !driverLocation) return;
    mapRef.current.animateToRegion(
      {
        latitude: driverLocation.lat,
        longitude: driverLocation.lng,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      },
      600
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverLocation?.lat, driverLocation?.lng]);

  const center = driverLocation || destinationCoords || { lat: -26.2, lng: 28.0 };
  const initialRegion = {
    latitude: center.lat,
    longitude: center.lng,
    latitudeDelta: 0.08,
    longitudeDelta: 0.08,
  };

  return (
    <View style={[styles.wrapper, { height }]}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      <MapView
        ref={mapRef}
        style={styles.map}
        initialRegion={initialRegion}
        showsUserLocation={false}
        showsMyLocationButton={false}
      >
        {driverLocation && (
          <Marker
            coordinate={{ latitude: driverLocation.lat, longitude: driverLocation.lng }}
            title="Driver"
            description="Current driver position"
            pinColor={COLORS.primary}
          />
        )}
        {destinationCoords && (
          <Marker
            coordinate={{ latitude: destinationCoords.lat, longitude: destinationCoords.lng }}
            title="Destination"
            description="Drop-off location"
            pinColor="#EF4444"
          />
        )}
        {showOrigin && originCoords && (
          <Marker
            coordinate={{ latitude: originCoords.lat, longitude: originCoords.lng }}
            title="Pickup"
            description="Pickup location"
            pinColor="#3B82F6"
          />
        )}
      </MapView>

      <View style={styles.legend}>
        {driverLocation && (
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: COLORS.primary }]} />
            <Text style={styles.legendText}>Driver</Text>
          </View>
        )}
        {destinationCoords && (
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: '#EF4444' }]} />
            <Text style={styles.legendText}>Destination</Text>
          </View>
        )}
        {showOrigin && originCoords && (
          <View style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: '#3B82F6' }]} />
            <Text style={styles.legendText}>Pickup</Text>
          </View>
        )}
        {!driverLocation && (
          <View style={styles.legendItem}>
            <ActivityIndicator size="small" color={COLORS.primary} />
            <Text style={styles.legendText}>Waiting for location…</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: SIZES.radius,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    marginBottom: 4,
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.darkGray,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
    backgroundColor: COLORS.white,
  },
  map: { flex: 1 },
  legend: {
    flexDirection: 'row',
    gap: 12,
    padding: 8,
    backgroundColor: 'rgba(255,255,255,0.92)',
    flexWrap: 'wrap',
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 11, color: COLORS.darkGray, fontWeight: '500' },
});
