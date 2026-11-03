/**
 * LiveTrackingMap — shared types & web fallback
 * ============================================
 * On native (iOS / Android), Metro automatically resolves
 * `LiveTrackingMap.native.tsx` which uses `react-native-maps`.
 * This file is the web fallback — it never imports react-native-maps.
 *
 * All consumers should import from this path:
 *   import { LiveTrackingMap, haversineKm } from '../components/LiveTrackingMap';
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';

// ─── Shared types (used by both web & native implementations) ─────────────
export interface LatLng {
  lat: number;
  lng: number;
}

export interface LiveTrackingMapProps {
  driverLocation: LatLng | null;
  destinationCoords: LatLng | null;
  originCoords?: LatLng | null;
  height?: number;
  title?: string;
  showOrigin?: boolean;
}

// ─── Haversine distance helper (km) ───────────────────────────────────────
export function haversineKm(
  lat1: number, lon1: number,
  lat2: number, lon2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Web fallback component ────────────────────────────────────────────────
// The native version (LiveTrackingMap.native.tsx) replaces this on iOS/Android.
export function LiveTrackingMap({
  driverLocation,
  destinationCoords,
  title,
}: LiveTrackingMapProps) {
  const openInMaps = (lat: number, lng: number) => {
    Linking.openURL(
      `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}&zoom=15`
    );
  };

  return (
    <View style={styles.card}>
      {title ? <Text style={styles.title}>{title}</Text> : null}
      <View style={styles.iconRow}>
        <Feather name="map" size={32} color={COLORS.primary} />
        <Text style={styles.mapNote}>Live map available on mobile</Text>
      </View>
      {driverLocation ? (
        <TouchableOpacity
          style={styles.linkBtn}
          onPress={() => openInMaps(driverLocation.lat, driverLocation.lng)}
          activeOpacity={0.7}
        >
          <Feather name="navigation" size={16} color={COLORS.white} />
          <Text style={styles.linkBtnText}>View Driver Location</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.waitingRow}>
          <ActivityIndicator size="small" color={COLORS.primary} />
          <Text style={styles.waitingText}>Waiting for driver location…</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    marginBottom: 4,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.darkGray,
    marginBottom: 12,
    alignSelf: 'flex-start',
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  mapNote: { fontSize: 13, color: COLORS.gray },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  linkBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '600' },
  waitingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  waitingText: { fontSize: 13, color: COLORS.gray },
});
