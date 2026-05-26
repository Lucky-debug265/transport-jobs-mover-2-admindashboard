import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  Image,
  Alert,
  ScrollView,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SIZES } from '../constants/theme';
import { jobAPI } from '../services/api';

interface Props {
  visible: boolean;
  onClose: () => void;
  jobId: string;
  onSuccess?: () => void;
}

export const ReportProblemModal: React.FC<Props> = ({ visible, onClose, jobId, onSuccess }) => {
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const router = useRouter();

  const reset = () => {
    setDescription('');
    setPhotos([]);
    setSubmitting(false);
  };

  const close = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const pickPhoto = async () => {
    if (photos.length >= 5) {
      Alert.alert('Limit Reached', 'Maximum 5 photos');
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

  const removePhoto = (idx: number) => setPhotos(photos.filter((_, i) => i !== idx));

  const submit = async () => {
    if (description.trim().length < 10) {
      Alert.alert('More detail needed', 'Please describe the issue in at least 10 characters');
      return;
    }
    setSubmitting(true);
    try {
      const res = await jobAPI.openDispute(jobId, description.trim(), photos);
      const chatId = res.data?.chat_id;
      reset();
      onClose();
      onSuccess?.();
      Alert.alert(
        'Dispute Opened',
        'A support chat has been opened in your Contact Support tab. Admin will assist shortly.',
        chatId
          ? [
              { text: 'Close', style: 'cancel' },
              {
                text: 'Go to Support Chat',
                onPress: () => router.push({ pathname: '/support-chat', params: { chatId } }),
              },
            ]
          : [{ text: 'OK' }]
      );
    } catch (e: any) {
      Alert.alert('Error', e.response?.data?.detail || 'Failed to open dispute');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Report a Problem</Text>
            <TouchableOpacity onPress={close} disabled={submitting}>
              <Feather name="x" size={24} color={COLORS.darkGray} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            <Text style={styles.subtitle}>
              Describe the issue and (optionally) attach photos. Admin will review.
            </Text>

            <TextInput
              style={styles.input}
              placeholder="What went wrong? (min 10 characters)"
              placeholderTextColor={COLORS.gray}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={4}
              maxLength={1000}
            />
            <Text style={styles.charCount}>{description.length}/1000</Text>

            <View style={styles.photosRow}>
              {photos.map((uri, idx) => (
                <View key={idx} style={styles.photoThumb}>
                  <Image source={{ uri }} style={styles.photoThumbImg} />
                  <TouchableOpacity
                    style={styles.photoRemoveBtn}
                    onPress={() => removePhoto(idx)}
                    disabled={submitting}
                  >
                    <Feather name="x" size={14} color={COLORS.white} />
                  </TouchableOpacity>
                </View>
              ))}
              {photos.length < 5 && (
                <TouchableOpacity
                  style={styles.addPhotoBtn}
                  onPress={pickPhoto}
                  disabled={submitting}
                >
                  <Feather name="camera" size={22} color={COLORS.primary} />
                  <Text style={styles.addPhotoText}>Add</Text>
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              style={[styles.submitBtn, (description.trim().length < 10 || submitting) && styles.submitBtnDisabled]}
              onPress={submit}
              disabled={description.trim().length < 10 || submitting}
              activeOpacity={0.8}
            >
              <Feather name="alert-triangle" size={18} color={COLORS.white} />
              <Text style={styles.submitText}>{submitting ? 'Submitting...' : 'Submit Dispute'}</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  card: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    maxHeight: '88%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.black },
  subtitle: { fontSize: 13, color: COLORS.gray, marginBottom: 12, lineHeight: 18 },
  input: {
    backgroundColor: COLORS.background,
    borderRadius: SIZES.radius,
    padding: 12,
    fontSize: 14,
    color: COLORS.black,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  charCount: { fontSize: 11, color: COLORS.gray, textAlign: 'right', marginTop: 4, marginBottom: 12 },
  photosRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  photoThumb: { width: 80, height: 80, borderRadius: 10, overflow: 'hidden', position: 'relative' },
  photoThumbImg: { width: '100%', height: '100%' },
  photoRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: COLORS.danger,
    borderRadius: 12,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoBtn: {
    width: 80,
    height: 80,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  addPhotoText: { fontSize: 11, color: COLORS.primary, fontWeight: '600' },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning,
    borderRadius: SIZES.radius,
    paddingVertical: 14,
    gap: 8,
  },
  submitBtnDisabled: { backgroundColor: COLORS.lightGray },
  submitText: { fontSize: 15, fontWeight: '700', color: COLORS.white },
});
