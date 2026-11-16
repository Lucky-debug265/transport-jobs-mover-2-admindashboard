import React, { useEffect } from 'react';
import { View, StyleSheet, ViewStyle, DimensionValue } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { COLORS, SIZES } from '../constants/theme';

interface BlockProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: ViewStyle;
}

/** Single pulsing placeholder block. */
export function SkeletonBlock({ width = '100%', height = 14, radius = 6, style }: BlockProps) {
  const opacity = useSharedValue(0.45);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      style={[{ width, height, borderRadius: radius, backgroundColor: COLORS.lightGray }, animated, style]}
    />
  );
}

/** Placeholder card that mimics a list row (avatar + lines + badge). */
export function SkeletonCard() {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <SkeletonBlock width={44} height={44} radius={22} />
        <View style={styles.lines}>
          <SkeletonBlock width="70%" height={14} />
          <SkeletonBlock width="45%" height={12} />
        </View>
        <SkeletonBlock width={60} height={22} radius={11} />
      </View>
      <SkeletonBlock width="100%" height={12} style={styles.gap} />
      <SkeletonBlock width="85%" height={12} />
    </View>
  );
}

/** Full-page list placeholder used while a screen's first load is in flight. */
export function SkeletonList({ count = 5, header = false }: { count?: number; header?: boolean }) {
  return (
    <View style={styles.list} testID="skeleton-list">
      {header && (
        <View style={styles.statsRow}>
          <SkeletonBlock width="48%" height={84} radius={SIZES.radiusLg} />
          <SkeletonBlock width="48%" height={84} radius={SIZES.radiusLg} />
        </View>
      )}
      {Array.from({ length: count }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  lines: { flex: 1, gap: 8 },
  gap: { marginTop: 4 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
});
