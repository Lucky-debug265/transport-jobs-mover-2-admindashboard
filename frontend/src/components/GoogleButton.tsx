import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, View, ViewStyle } from 'react-native';
import { AntDesign } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';

const GOOGLE_BLUE = '#4285F4';

interface Props {
  onPress: () => void;
  loading?: boolean;
  style?: ViewStyle;
}

export const GoogleButton: React.FC<Props> = ({ onPress, loading, style }) => (
  <TouchableOpacity
    testID="google-signin-button"
    style={[styles.button, style]}
    onPress={onPress}
    disabled={loading}
    activeOpacity={0.8}
  >
    {loading ? (
      <ActivityIndicator color={GOOGLE_BLUE} />
    ) : (
      <>
        <AntDesign name="google" size={20} color={GOOGLE_BLUE} />
        <Text style={styles.text}>Continue with Google</Text>
      </>
    )}
  </TouchableOpacity>
);

export const OrDivider: React.FC = () => (
  <View style={styles.divider}>
    <View style={styles.line} />
    <Text style={styles.orText}>or</Text>
    <View style={styles.line} />
  </View>
);

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
    borderRadius: SIZES.radius,
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
  },
  text: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 12,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.lightGray,
  },
  orText: {
    color: COLORS.gray,
    fontSize: 13,
  },
});
