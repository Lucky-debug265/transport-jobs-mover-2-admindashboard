import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { COLORS, SIZES } from '../constants/theme';

interface QuoteCardProps {
  quote: any;
  currencySymbol: string;
  onAccept?: () => void;
  isAccepted?: boolean;
  showAcceptButton?: boolean;
  onViewVehiclePhoto?: (uri: string) => void;
}

export const QuoteCard: React.FC<QuoteCardProps> = ({
  quote,
  currencySymbol,
  onAccept,
  isAccepted = false,
  showAcceptButton = true,
  onViewVehiclePhoto,
}) => {
  const driver = quote.driver || {};

  return (
    <View style={[styles.container, isAccepted && styles.acceptedContainer]}>
      <View style={styles.header}>
        <View style={styles.driverInfo}>
          {driver.profile_photo ? (
            <Image source={{ uri: driver.profile_photo }} style={styles.avatar} />
          ) : (
            <View style={styles.avatarPlaceholder}>
              <Feather name="user" size={24} color={COLORS.gray} />
            </View>
          )}
          <View style={styles.driverDetails}>
            <Text style={styles.driverName}>{driver.full_name || quote.driver_name}</Text>
            <View style={styles.ratingRow}>
              <Feather name="star" size={14} color={COLORS.warning} />
              <Text style={styles.rating}>{driver.rating?.toFixed(1) || '0.0'}</Text>
              {driver.vehicle_type && (
                <Text style={styles.vehicleType}> - {driver.vehicle_type}</Text>
              )}
            </View>
          </View>
        </View>
        {isAccepted && (
          <View style={styles.acceptedBadge}>
            <Feather name="check" size={12} color={COLORS.white} />
            <Text style={styles.acceptedText}>Accepted</Text>
          </View>
        )}
      </View>

      <View style={styles.priceRow}>
        <Text style={styles.priceLabel}>Quote Amount</Text>
        <Text style={styles.price}>{currencySymbol}{quote.amount?.toFixed(2)}</Text>
      </View>

      {/* Labour — how many extra people the driver is bringing to the job.
          Only shown when the driver actually provided a value (>=0). Even a
          value of 0 is displayed as "Just the driver" so the customer knows
          the driver considered it. */}
      {(typeof quote.labour === 'number' && quote.labour >= 0) && (
        <View style={styles.labourRow}>
          <View style={styles.labourIconWrap}>
            <Feather name="users" size={16} color={COLORS.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.labourLabel}>Labour (extra people)</Text>
            <Text style={styles.labourValue}>
              {quote.labour === 0
                ? 'Just the driver'
                : `${quote.labour} extra ${quote.labour === 1 ? 'person' : 'people'}`}
            </Text>
          </View>
        </View>
      )}

      {quote.message && (
        <View style={styles.messageContainer}>
          <Text style={styles.messageLabel}>Message:</Text>
          <Text style={styles.message}>{quote.message}</Text>
        </View>
      )}

      {driver.vehicle_photo && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onViewVehiclePhoto?.(driver.vehicle_photo)}
          style={styles.vehiclePhotoWrap}
        >
          <Image source={{ uri: driver.vehicle_photo }} style={styles.vehiclePhoto} />
          <View style={styles.vehiclePhotoChip}>
            <Feather name="truck" size={12} color={COLORS.white} />
            <Text style={styles.vehiclePhotoChipText}>Vehicle</Text>
          </View>
        </TouchableOpacity>
      )}

      {showAcceptButton && !isAccepted && onAccept && (
        <TouchableOpacity style={styles.acceptButton} onPress={onAccept}>
          <Text style={styles.acceptButtonText}>Accept Quote</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radius,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.lightGray,
  },
  acceptedContainer: {
    borderColor: COLORS.primary,
    borderWidth: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  driverInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  avatarPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.lightGray,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverDetails: {
    marginLeft: 12,
    flex: 1,
  },
  driverName: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.black,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  rating: {
    fontSize: 13,
    color: COLORS.gray,
    marginLeft: 4,
  },
  vehicleType: {
    fontSize: 13,
    color: COLORS.gray,
    textTransform: 'capitalize',
  },
  acceptedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  acceptedText: {
    fontSize: 12,
    color: COLORS.white,
    fontWeight: '600',
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  priceLabel: {
    fontSize: 14,
    color: COLORS.gray,
  },
  price: {
    fontSize: 20,
    fontWeight: 'bold',
    color: COLORS.primary,
  },
  messageContainer: {
    backgroundColor: COLORS.background,
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  messageLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 4,
  },
  message: {
    fontSize: 14,
    color: COLORS.darkGray,
  },
  labourRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    marginBottom: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.lightGray,
  },
  labourIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  labourLabel: {
    fontSize: 12,
    color: COLORS.gray,
    marginBottom: 2,
  },
  labourValue: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.black,
  },
  vehiclePhotoWrap: {
    position: 'relative',
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 12,
  },
  vehiclePhoto: {
    width: '100%',
    height: 140,
    backgroundColor: COLORS.lightGray,
  },
  vehiclePhotoChip: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 4,
  },
  vehiclePhotoChipText: { color: COLORS.white, fontSize: 11, fontWeight: '700' },
  acceptButton: {
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: SIZES.radius,
    alignItems: 'center',
  },
  acceptButtonText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '600',
  },
});
