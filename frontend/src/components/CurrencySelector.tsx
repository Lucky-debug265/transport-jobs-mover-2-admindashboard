import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { COLORS, SIZES } from '../constants/theme';
import { getUsdToZarRate, getCachedUsdToZarRate } from '../services/exchangeRate';

export type Currency = 'USD' | 'ZAR';

interface Props {
  /** Base price in USD. The component converts internally for display. */
  basePriceUSD: number;
  /** Notifies the parent which currency the user is currently viewing. The
   * actual charge is unchanged; the parent should still bill the ZAR amount. */
  onCurrencyChange?: (currency: Currency) => void;
  /** Override the auto-detected dark/light theme. */
  variant?: 'light' | 'dark';
  /** Initial selection (defaults to USD per spec). */
  initialCurrency?: Currency;
}

const formatUSD = (amount: number): string =>
  new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);

const formatZAR = (amount: number): string =>
  new Intl.NumberFormat('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);

export const CurrencySelector: React.FC<Props> = ({
  basePriceUSD,
  onCurrencyChange,
  variant = 'dark',
  initialCurrency = 'USD',
}) => {
  const { width } = useWindowDimensions();
  const stacked = width < 480; // mobile = stacked, desktop/tablet = side-by-side

  const [selected, setSelected] = useState<Currency>(initialCurrency);
  const [rate, setRate] = useState<number | undefined>(getCachedUsdToZarRate());
  const [loadingRate, setLoadingRate] = useState<boolean>(rate === undefined);

  const loadRate = useCallback(async () => {
    setLoadingRate(rate === undefined);
    try {
      const r = await getUsdToZarRate();
      setRate(r);
    } finally {
      setLoadingRate(false);
    }
  }, [rate]);

  useEffect(() => {
    loadRate();
    // Refresh once per hour while the screen is mounted in case the user lingers.
    const id = setInterval(loadRate, 60 * 60 * 1000);
    return () => clearInterval(id);
  }, [loadRate]);

  // Surface initial currency to the parent on mount.
  useEffect(() => {
    onCurrencyChange?.(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelect = (c: Currency) => {
    if (c === selected) return;
    setSelected(c);
    onCurrencyChange?.(c);
  };

  const palette = variant === 'dark' ? darkPalette : lightPalette;
  const styles = makeStyles(palette);

  const zarAmount = rate ? basePriceUSD * rate : undefined;

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Choose a currency:</Text>

      <View style={[styles.row, stacked && styles.rowStacked]}>
        <ToggleButton
          flag="🇺🇸"
          code="US$"
          amount={formatUSD(basePriceUSD)}
          selected={selected === 'USD'}
          onPress={() => handleSelect('USD')}
          palette={palette}
          stacked={stacked}
        />
        <ToggleButton
          flag="🇿🇦"
          code="ZAR"
          amount={zarAmount !== undefined ? formatZAR(zarAmount) : '—'}
          selected={selected === 'ZAR'}
          onPress={() => handleSelect('ZAR')}
          palette={palette}
          stacked={stacked}
          loading={loadingRate && zarAmount === undefined}
        />
      </View>

      <View style={styles.rateRow}>
        {loadingRate && rate === undefined ? (
          <>
            <ActivityIndicator size="small" color={palette.muted} />
            <Text style={[styles.rateText, { marginLeft: 8 }]}>Fetching live rate…</Text>
          </>
        ) : rate ? (
          <Text style={styles.rateText}>
            1 USD = {rate.toFixed(2)} ZAR
          </Text>
        ) : (
          <Text style={styles.rateText}>Rate unavailable</Text>
        )}
      </View>
    </View>
  );
};

interface ToggleButtonProps {
  flag: string;
  code: string;
  amount: string;
  selected: boolean;
  onPress: () => void;
  palette: Palette;
  stacked: boolean;
  loading?: boolean;
}

const ToggleButton: React.FC<ToggleButtonProps> = ({ flag, code, amount, selected, onPress, palette, stacked, loading }) => {
  const styles = makeStyles(palette);
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      style={[
        styles.btn,
        stacked && styles.btnStacked,
        selected ? styles.btnSelected : styles.btnUnselected,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${code} ${amount}`}
    >
      <Text style={styles.flag}>{flag}</Text>
      <View style={styles.btnTextWrap}>
        <Text style={[styles.btnCode, selected && styles.btnCodeSelected]}>{code}</Text>
        {loading ? (
          <ActivityIndicator size="small" color={palette.fg} />
        ) : (
          <Text style={[styles.btnAmount, selected && styles.btnAmountSelected]} numberOfLines={1}>
            {amount}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
};

/* ----- theming ----- */

interface Palette {
  bg: string;
  card: string;
  border: string;
  borderSelected: string;
  fg: string;
  muted: string;
  accent: string;
  accentTint: string;
}

const darkPalette: Palette = {
  bg: 'transparent',
  card: '#1F2937',
  border: '#374151',
  borderSelected: '#22D3EE',
  fg: '#F9FAFB',
  muted: '#9CA3AF',
  accent: '#22D3EE',
  accentTint: 'rgba(34, 211, 238, 0.10)',
};

const lightPalette: Palette = {
  bg: 'transparent',
  card: COLORS.white,
  border: COLORS.lightGray,
  borderSelected: COLORS.primary,
  fg: COLORS.black,
  muted: COLORS.gray,
  accent: COLORS.primary,
  accentTint: COLORS.primary + '14',
};

const makeStyles = (p: Palette) =>
  StyleSheet.create({
    container: { backgroundColor: p.bg, paddingVertical: 8 },
    label: {
      fontSize: 14,
      fontWeight: '600',
      color: p.fg,
      marginBottom: 10,
    },
    row: {
      flexDirection: 'row',
      gap: 12,
    },
    rowStacked: {
      flexDirection: 'column',
    },
    btn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: p.card,
      paddingVertical: 14,
      paddingHorizontal: 16,
      borderRadius: SIZES.radius,
      borderWidth: 2,
      minHeight: 64,
    },
    btnStacked: {
      flex: 0,
      width: '100%',
    },
    btnUnselected: {
      borderColor: p.border,
    },
    btnSelected: {
      borderColor: p.borderSelected,
      backgroundColor: p.accentTint,
    },
    flag: {
      fontSize: 22,
    },
    btnTextWrap: {
      flex: 1,
    },
    btnCode: {
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: p.muted,
      marginBottom: 2,
    },
    btnCodeSelected: {
      color: p.accent,
    },
    btnAmount: {
      fontSize: 18,
      fontWeight: '700',
      color: p.fg,
    },
    btnAmountSelected: {
      color: p.fg,
    },
    rateRow: {
      marginTop: 10,
      flexDirection: 'row',
      alignItems: 'center',
    },
    rateText: {
      fontSize: 12,
      color: p.muted,
    },
  });

export default CurrencySelector;
