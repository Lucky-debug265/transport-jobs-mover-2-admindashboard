import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, FlatList } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';
import { SUPPORTED_LANGUAGES, LangCode } from '../i18n';
import { useLanguageStore, useT } from '../store/languageStore';

interface Props {
  /** Compact pill style for header/inline use. Default is the row card style for menus. */
  compact?: boolean;
}

export const LanguagePicker: React.FC<Props> = ({ compact }) => {
  const { t } = useT();
  const lang = useLanguageStore((s) => s.lang);
  const setLanguage = useLanguageStore((s) => s.setLanguage);
  const [open, setOpen] = useState(false);

  const current = SUPPORTED_LANGUAGES.find((l) => l.code === lang) || SUPPORTED_LANGUAGES[0];

  return (
    <>
      <TouchableOpacity
        style={compact ? styles.pill : styles.row}
        onPress={() => setOpen(true)}
        activeOpacity={0.8}
      >
        <Feather name="globe" size={compact ? 16 : 20} color={COLORS.primary} />
        {compact ? (
          <Text style={styles.pillText}>{current.native}</Text>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>{t('menu.language')}</Text>
              <Text style={styles.rowValue}>{current.native}</Text>
            </View>
            <Feather name="chevron-right" size={20} color={COLORS.gray} />
          </>
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{t('profile.changeLanguage')}</Text>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={10}>
                <Feather name="x" size={22} color={COLORS.black} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={SUPPORTED_LANGUAGES}
              keyExtractor={(item) => item.code}
              renderItem={({ item }) => {
                const selected = item.code === lang;
                return (
                  <TouchableOpacity
                    style={[styles.item, selected && styles.itemSelected]}
                    onPress={() => {
                      setLanguage(item.code as LangCode);
                      setOpen(false);
                    }}
                  >
                    <Text style={[styles.itemText, selected && styles.itemTextSelected]}>{item.native}</Text>
                    {selected && <Feather name="check" size={20} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              }}
              ItemSeparatorComponent={() => <View style={styles.sep} />}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pillText: { fontSize: 13, fontWeight: '600', color: COLORS.primary },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
  },
  rowLabel: { fontSize: 13, color: COLORS.gray, marginBottom: 2 },
  rowValue: { fontSize: 15, fontWeight: '600', color: COLORS.black },

  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: '70%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: COLORS.black },
  item: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  itemSelected: { backgroundColor: COLORS.primary + '10' },
  itemText: { fontSize: 16, color: COLORS.black },
  itemTextSelected: { color: COLORS.primary, fontWeight: '700' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: COLORS.lightGray, marginLeft: 20 },
});
