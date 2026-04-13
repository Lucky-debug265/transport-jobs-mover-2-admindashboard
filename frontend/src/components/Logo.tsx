import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';

interface LogoProps {
  color?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZES = {
  sm: { fontSize: 22, iconSize: 14, lineSize: 10, gap: 2 },
  md: { fontSize: 28, iconSize: 18, lineSize: 12, gap: 3 },
  lg: { fontSize: 36, iconSize: 22, lineSize: 14, gap: 3 },
  xl: { fontSize: 44, iconSize: 28, lineSize: 18, gap: 4 },
};

export const Logo: React.FC<LogoProps> = ({ color = '#16A34A', size = 'lg' }) => {
  const s = SIZES[size];

  return (
    <View style={styles.container}>
      {/* Motion lines */}
      <View style={[styles.motionLines, { gap: s.gap }]}>
        <View style={[styles.line, { width: s.lineSize, height: 2.5, backgroundColor: color }]} />
        <View style={[styles.line, { width: s.lineSize * 1.3, height: 2.5, backgroundColor: color }]} />
        <View style={[styles.line, { width: s.lineSize, height: 2.5, backgroundColor: color }]} />
      </View>

      {/* M */}
      <Text style={[styles.text, { fontSize: s.fontSize, color }]}>M</Text>

      {/* Location pin replacing "o" */}
      <View style={[styles.pinWrap, { marginBottom: s.fontSize * 0.08 }]}>
        <Feather name="map-pin" size={s.iconSize} color={color} />
      </View>

      {/* ver */}
      <Text style={[styles.text, { fontSize: s.fontSize, color }]}>ver</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  motionLines: {
    justifyContent: 'center',
    marginRight: 4,
  },
  line: {
    borderRadius: 2,
  },
  text: {
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  pinWrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
