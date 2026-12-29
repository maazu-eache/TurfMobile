import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Modal,
  FlatList,
  StyleSheet,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme, Typography } from '../theme/theme';
import api from '../api/axios';
import { DEFAULT_COUNTRIES, getCountryFlag, getPhoneRule } from '../utils/phone';

let cachedCountries = null;

/**
 * Reusable ScoreVerse-themed Country Selector + Phone Input.
 * Automatically updates dial code, placeholder example, and maxLength per selected country.
 */
const CountryPhoneInput = ({
  country = 'IN',
  onChangeCountry,
  value = '',
  onChangeText,
  placeholder,
  containerStyle,
  inputStyle,
  selectionColor = '#FFCC00',
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [countries, setCountries] = useState(cachedCountries || DEFAULT_COUNTRIES);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (cachedCountries) return;
    let active = true;
    api
      .get('/location/countries')
      .then((res) => {
        const list = res?.data?.data;
        if (active && Array.isArray(list) && list.length > 0) {
          cachedCountries = list;
          setCountries(list);
        }
      })
      .catch(() => {
        // Keep instant DEFAULT_COUNTRIES fallback
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedObj = useMemo(() => {
    const code = String(country || 'IN').toUpperCase();
    return countries.find((c) => c.code === code) || getPhoneRule(code);
  }, [countries, country]);

  const rule = getPhoneRule(selectedObj.code);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter(
      (c) =>
        String(c.name).toLowerCase().includes(q) ||
        String(c.code).toLowerCase().includes(q) ||
        String(c.phoneCode || '').includes(q)
    );
  }, [countries, search]);

  return (
    <View style={[styles.row, containerStyle]}>
      <TouchableOpacity
        style={styles.codeBtn}
        onPress={() => setPickerOpen(true)}
        activeOpacity={0.75}
      >
        <Text style={styles.flag}>{getCountryFlag(selectedObj.code)}</Text>
        <Text style={styles.dial}>{selectedObj.phoneCode || rule.phoneCode}</Text>
        <Icon name="chevron-down" size={16} color={colors.textSecondary} />
      </TouchableOpacity>

      <View style={styles.divider} />

      <TextInput
        style={[styles.input, inputStyle]}
        placeholder={placeholder || rule.example || `${rule.max}-digit number`}
        placeholderTextColor={colors.textTertiary}
        value={value}
        onChangeText={(val) => onChangeText?.(val.replace(/\D/g, '').slice(0, rule.max))}
        keyboardType="phone-pad"
        maxLength={rule.max}
        selectionColor={selectionColor}
      />

      <Modal visible={pickerOpen} transparent animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Select Country</Text>
              <TouchableOpacity onPress={() => setPickerOpen(false)}>
                <Icon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchWrap}>
              <Icon name="magnify" size={18} color={colors.textTertiary} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search country or code..."
                placeholderTextColor={colors.textTertiary}
                value={search}
                onChangeText={setSearch}
              />
            </View>

            <FlatList
              data={filtered}
              keyExtractor={(item) => item.code}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => {
                const isActive = item.code === selectedObj.code;
                return (
                  <TouchableOpacity
                    style={[styles.itemRow, isActive && styles.itemRowActive]}
                    onPress={() => {
                      const nextRule = getPhoneRule(item.code);
                      onChangeCountry?.({
                        code: item.code,
                        name: item.name,
                        phoneCode: item.phoneCode || nextRule.phoneCode,
                        currency: item.currency || nextRule.currency,
                        min: nextRule.min,
                        max: nextRule.max,
                      });
                      setPickerOpen(false);
                      setSearch('');
                    }}
                  >
                    <Text style={styles.itemFlag}>{getCountryFlag(item.code)}</Text>
                    <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.itemDial}>{item.phoneCode || ''}</Text>
                    {isActive && <Icon name="check" size={18} color={colors.primary} />}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 52,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : colors.surface,
      paddingHorizontal: 10,
    },
    codeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingRight: 8,
    },
    flag: {
      fontSize: 18,
    },
    dial: {
      color: colors.textPrimary,
      fontSize: 14,
      fontFamily: Typography.fontFamily.bold,
    },
    divider: {
      width: 1,
      height: 24,
      backgroundColor: colors.border,
      marginRight: 10,
    },
    input: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 15,
      fontFamily: Typography.fontFamily.medium,
      paddingVertical: 0,
    },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.card || colors.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      maxHeight: '72%',
      paddingBottom: 24,
    },
    sheetHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    sheetTitle: {
      color: colors.textPrimary,
      fontSize: 16,
      fontFamily: Typography.fontFamily.bold,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      margin: 14,
      paddingHorizontal: 12,
      height: 42,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
    },
    searchInput: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 14,
      paddingVertical: 0,
    },
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 18,
      paddingVertical: 12,
      gap: 10,
      borderBottomWidth: 1,
      borderBottomColor: isDark ? 'rgba(255,255,255,0.04)' : colors.border,
    },
    itemRowActive: {
      backgroundColor: 'rgba(255,204,0,0.08)',
    },
    itemFlag: {
      fontSize: 20,
    },
    itemName: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 14,
      fontFamily: Typography.fontFamily.medium,
    },
    itemDial: {
      color: colors.textSecondary,
      fontSize: 13,
      fontFamily: Typography.fontFamily.bold,
    },
  });

export default CountryPhoneInput;
