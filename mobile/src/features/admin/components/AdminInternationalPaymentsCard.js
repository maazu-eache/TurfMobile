import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Switch } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme, Typography } from '../../../theme/theme';
import api from '../../../api/axios';
import { showCustomAlert } from '../../../components/CustomAlert';

const AdminInternationalPaymentsCard = () => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get('/location/payment-config')
      .then((res) => {
        if (active) setEnabled(Boolean(res?.data?.data?.internationalPaymentsEnabled));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (nextVal) => {
    setSaving(true);
    setEnabled(nextVal);
    try {
      await api.put('/admin/settings/international-payments', { enabled: nextVal });
      showCustomAlert(
        nextVal ? 'International Payments Live' : 'International Payments Locked',
        nextVal
          ? 'Users outside India can now complete payments.'
          : 'Users outside India will see "Coming Soon" on checkout.'
      );
    } catch (err) {
      setEnabled(!nextVal);
      showCustomAlert('Error', err?.response?.data?.message || 'Could not update setting.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.left}>
        <View style={[styles.iconBox, { backgroundColor: enabled ? 'rgba(34,197,94,0.14)' : 'rgba(255,204,0,0.14)' }]}>
          <Icon name="earth" size={20} color={enabled ? '#22C55E' : colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>International Payments</Text>
          <Text style={[styles.sub, { color: enabled ? '#22C55E' : colors.textSecondary }]}>
            {enabled ? 'LIVE • Open for all countries' : 'LOCKED • Non-India users see "Coming Soon"'}
          </Text>
        </View>
      </View>
      <Switch
        value={enabled}
        onValueChange={handleToggle}
        disabled={saving}
        trackColor={{ false: colors.border, true: '#22C55E' }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
};

const createStyles = (colors) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 16,
      marginTop: 12,
      padding: 14,
      borderRadius: 16,
      backgroundColor: colors.card || colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    left: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    iconBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      color: colors.textPrimary,
      fontSize: 14.5,
      fontFamily: Typography.fontFamily.bold,
    },
    sub: {
      fontSize: 11.5,
      marginTop: 2,
      fontFamily: Typography.fontFamily.medium,
    },
  });

export default AdminInternationalPaymentsCard;
