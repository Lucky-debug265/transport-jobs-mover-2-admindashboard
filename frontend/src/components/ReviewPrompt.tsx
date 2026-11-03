import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Platform,
  Linking,
} from 'react-native';
import * as StoreReview from 'expo-store-review';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';
import { jobAPI } from '../services/api';

const APP_STORE_URL  = 'https://apps.apple.com/app/org.wheelymovers.mover';
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=org.wheelymovers.mover';

/**
 * Rate-the-App modal.
 *
 * Display rules (enforced by the backend /review-prompt-check endpoint):
 *   • Never shown if the user has already tapped "Rate Us" (permanent flag).
 *   • Shown on every 5th login (login_count % 5 == 0).
 *   • Tapping "Maybe Later" just closes the modal — the count keeps ticking,
 *     so the user will see it again after 5 more logins.
 */
export const ReviewPrompt: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    checkShouldShow();
  }, []);

  const checkShouldShow = async () => {
    try {
      const res = await jobAPI.checkReviewPrompt();
      if (res.data?.show === true) {
        setVisible(true);
      }
    } catch {
      // Silently ignore — never block the dashboard
    }
  };

  /** User chose "Maybe Later" — close without marking as rated. */
  const dismiss = () => setVisible(false);

  /** User tapped "Rate Us" — mark rated permanently, then open the store. */
  const handleRate = async () => {
    setVisible(false);
    try {
      await jobAPI.markAppRated();
    } catch {
      // best-effort
    }
    const canUseNative = await StoreReview.isAvailableAsync();
    if (canUseNative) {
      await StoreReview.requestReview();
    } else {
      const url = Platform.OS === 'ios' ? APP_STORE_URL : PLAY_STORE_URL;
      Linking.openURL(url).catch(() => {});
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismiss}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Star icon */}
          <View style={styles.iconCircle}>
            <Feather name="star" size={32} color={COLORS.warning} />
          </View>

          <Text style={styles.title}>Enjoying Mover?</Text>
          <Text style={styles.subtitle}>
            We&apos;d love to hear what you think! Leave us a quick rating on the{' '}
            {Platform.OS === 'ios' ? 'App Store' : 'Play Store'} &mdash; it really helps.
          </Text>

          {/* Stars row decoration */}
          <View style={styles.starsRow}>
            {[1, 2, 3, 4, 5].map((i) => (
              <Feather key={i} name="star" size={28} color={COLORS.warning} />
            ))}
          </View>

          <TouchableOpacity style={styles.rateBtn} onPress={handleRate} activeOpacity={0.8}>
            <Feather name="thumbs-up" size={18} color={COLORS.white} />
            <Text style={styles.rateBtnText}>Rate Us</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.laterBtn} onPress={dismiss} activeOpacity={0.7}>
            <Text style={styles.laterText}>Maybe Later</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 20,
    padding: 28,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.warning + '18',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.black,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.gray,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 24,
  },
  rateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    width: '100%',
    marginBottom: 10,
  },
  rateBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },
  laterBtn: {
    paddingVertical: 10,
  },
  laterText: {
    fontSize: 14,
    color: COLORS.gray,
    fontWeight: '500',
  },
});
