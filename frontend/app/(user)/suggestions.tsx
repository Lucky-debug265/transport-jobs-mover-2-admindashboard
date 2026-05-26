import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, SIZES } from '../../src/constants/theme';
import { Header } from '../../src/components/Header';
import { Button } from '../../src/components/Button';
import { SupportChatsList } from '../../src/components/SupportChatsList';
import { suggestionAPI } from '../../src/services/api';

export default function SuggestionsScreen() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'suggestion' | 'complaint'>('suggestion');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!message.trim()) {
      Alert.alert('Error', 'Please enter your message');
      return;
    }

    setLoading(true);
    try {
      await suggestionAPI.create(message, activeTab);
      Alert.alert('Success', 'Your message has been submitted. We will respond soon.');
      setMessage('');
    } catch (error) {
      Alert.alert('Error', 'Failed to submit. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Header title="Help & Feedback" showBack />
      
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 20 }]}
      >
        {/* Contact Info */}
        <View style={styles.contactCard}>
          <Text style={styles.contactTitle}>Contact Support</Text>
          <TouchableOpacity style={styles.contactRow}>
            <Feather name="mail" size={20} color={COLORS.primary} />
            <Text style={styles.contactText}>moverinfo1@gmail.com</Text>
          </TouchableOpacity>
        </View>

        {/* Support Chats (auto-created when "Report a Problem" is submitted on a job) */}
        <SupportChatsList myType="user" />

        {/* Tabs */}
        <View style={styles.tabs}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'suggestion' && styles.tabActive]}
            onPress={() => setActiveTab('suggestion')}
          >
            <Feather
              name="message-circle"
              size={20}
              color={activeTab === 'suggestion' ? COLORS.primary : COLORS.gray}
            />
            <Text style={[styles.tabText, activeTab === 'suggestion' && styles.tabTextActive]}>
              Suggestion
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'complaint' && styles.tabActive]}
            onPress={() => setActiveTab('complaint')}
          >
            <Feather
              name="alert-circle"
              size={20}
              color={activeTab === 'complaint' ? COLORS.primary : COLORS.gray}
            />
            <Text style={[styles.tabText, activeTab === 'complaint' && styles.tabTextActive]}>
              Complaint
            </Text>
          </TouchableOpacity>
        </View>

        {/* Form */}
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>
            {activeTab === 'suggestion' ? 'Share Your Suggestion' : 'Submit a Complaint'}
          </Text>
          <Text style={styles.formSubtitle}>
            {activeTab === 'suggestion'
              ? 'Help us improve our service with your valuable feedback'
              : 'Let us know about any issues you have encountered'}
          </Text>
          
          <TextInput
            style={styles.textArea}
            placeholder={activeTab === 'suggestion' 
              ? 'What would you like to suggest?' 
              : 'Describe your complaint...'}
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={6}
            textAlignVertical="top"
          />

          <Button
            title="Submit"
            onPress={handleSubmit}
            loading={loading}
            icon={<Feather name="send" size={20} color={COLORS.white} />}
          />
        </View>

        {/* FAQ */}
        <View style={styles.faqCard}>
          <Text style={styles.faqTitle}>Frequently Asked Questions</Text>
          {[
            { q: 'How do I create a job?', a: 'Tap the + button on the dashboard to create a new job.' },
            { q: 'How are credits issued?', a: 'Credits are automatically issued when a driver is late or doesn\'t show up.' },
            { q: 'How do I become a driver?', a: 'Register as a driver and submit your verification documents.' },
          ].map((faq, index) => (
            <View key={index} style={styles.faqItem}>
              <Text style={styles.faqQuestion}>{faq.q}</Text>
              <Text style={styles.faqAnswer}>{faq.a}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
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
  contactCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  contactTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 12,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  contactText: {
    fontSize: 15,
    color: COLORS.primary,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 4,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: SIZES.radius - 4,
  },
  tabActive: {
    backgroundColor: COLORS.primaryLight + '30',
  },
  tabText: {
    fontSize: 14,
    color: COLORS.gray,
  },
  tabTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
    marginBottom: 16,
  },
  formTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 4,
  },
  formSubtitle: {
    fontSize: 14,
    color: COLORS.gray,
    marginBottom: 16,
  },
  textArea: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 16,
    fontSize: 15,
    marginBottom: 16,
    minHeight: 120,
  },
  faqCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: 16,
  },
  faqTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
    marginBottom: 16,
  },
  faqItem: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.lightGray,
  },
  faqQuestion: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.black,
    marginBottom: 4,
  },
  faqAnswer: {
    fontSize: 13,
    color: COLORS.gray,
    lineHeight: 20,
  },
});
