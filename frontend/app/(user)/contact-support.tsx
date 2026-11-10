import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';

const EMAILS = ['support@wheelymovers.org', 'info@wheelymovers.org'];
const PHONES = ['+27 78 452 2358', '+27 67 727 6567'];

export default function ContactSupportScreen() {
  const insets = useSafeAreaInsets();

  const openMail = async (email: string) => {
    try {
      await Linking.openURL(`mailto:${email}`);
    } catch {
      Alert.alert('Email', email);
    }
  };

  const openCall = async (phone: string) => {
    const tel = `tel:${phone.replace(/\s+/g, '')}`;
    try {
      await Linking.openURL(tel);
    } catch {
      Alert.alert('Phone', phone);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Contact Support" showBack />
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
      >
        <View style={styles.hero}>
          <View style={styles.iconCircle}>
            <Feather name="headphones" size={28} color={COLORS.primary} />
          </View>
          <Text style={styles.heroTitle}>{"We're Here to Help"}</Text>
          <Text style={styles.heroSubtitle}>
            {"Email or call the Mover support team. For complaints about a specific job, use the \"Report a Problem\" button inside that job and chat with admin in Help & Feedback."}
          </Text>
        </View>

        {/* Email card */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>EMAIL</Text>
          {EMAILS.map((email) => (
            <TouchableOpacity key={email} style={styles.row} onPress={() => openMail(email)} activeOpacity={0.7}>
              <View style={[styles.rowIcon, { backgroundColor: COLORS.primary + '15' }]}>
                <Feather name="mail" size={18} color={COLORS.primary} />
              </View>
              <Text style={styles.rowText}>{email}</Text>
              <Feather name="external-link" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Phone card */}
        <View style={styles.card}>
          <Text style={styles.cardLabel}>PHONE</Text>
          {PHONES.map((p) => (
            <TouchableOpacity key={p} style={styles.row} onPress={() => openCall(p)} activeOpacity={0.7}>
              <View style={[styles.rowIcon, { backgroundColor: COLORS.info + '15' }]}>
                <Feather name="phone" size={18} color={COLORS.info} />
              </View>
              <Text style={styles.rowText}>{p}</Text>
              <Feather name="phone-call" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.hours}>
          <Feather name="clock" size={14} color={COLORS.gray} />
          <Text style={styles.hoursText}>Mon – Sun, 06:00 – 20:00</Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { flex: 1 },
  scrollContent: { padding: 16 },
  hero: { backgroundColor: COLORS.white, borderRadius: SIZES.radiusLg, padding: 20, marginBottom: 16, alignItems: 'center' },
  iconCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: COLORS.primary + '15', alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  heroTitle: { fontSize: 18, fontWeight: '700', color: COLORS.black, marginBottom: 6 },
  heroSubtitle: { fontSize: 13, color: COLORS.gray, textAlign: 'center', lineHeight: 19 },
  card: { backgroundColor: COLORS.white, borderRadius: SIZES.radiusLg, padding: 16, marginBottom: 12 },
  cardLabel: { fontSize: 11, color: COLORS.gray, fontWeight: '700', letterSpacing: 1, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12, borderTopWidth: 1, borderTopColor: COLORS.background },
  rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, fontSize: 14, color: COLORS.black, fontWeight: '500' },
  hours: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 },
  hoursText: { fontSize: 12, color: COLORS.gray },
});
