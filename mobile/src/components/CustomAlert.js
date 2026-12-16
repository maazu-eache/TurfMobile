import React, { useState, forwardRef, useImperativeHandle, useMemo } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, Pressable } from 'react-native';
import { useSelector } from 'react-redux';
import LinearGradient from 'react-native-linear-gradient';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import BadgeGraphic from './BadgeGraphic';
import { useTheme, Typography, Spacing, BorderRadius } from '../theme/theme';

export const customAlertRef = React.createRef();

export const showCustomAlert = (title, message, buttons, options) => {
  customAlertRef.current?.show(title, message, buttons, options);
};

const getSubscriberTierLabel = (isGoldUser, hasFanListUser) => {
  if (isGoldUser && hasFanListUser) return 'GOLD PRO • FAN VIP';
  if (isGoldUser) return 'GOLD PRO MEMBER';
  return 'FAN PASS VIP';
};

const createStyles = (colors, shadows, isDark) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  // Standard non-subscriber alert
  alertBox: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.surface,
    borderRadius: BorderRadius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.lg,
  },
  title: {
    fontSize: 18,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.xl,
    marginHorizontal: Spacing.lg,
  },
  message: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.medium,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.lg,
    marginHorizontal: Spacing.lg,
    lineHeight: 20,
  },
  buttonContainer: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  button: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  buttonText: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    color: isDark ? colors.primary : colors.primaryDark,
    textAlign: 'center',
  },

  // Subscribed VIP & Flagship Gold Pro modal shells
  vipShadowShell: {
    width: '100%',
    maxWidth: 344,
    borderRadius: 24,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: isDark ? 0.34 : 0.22,
    shadowRadius: 20,
    elevation: 14,
  },
  vipCard: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: isDark ? '#12100B' : '#FFFDF7',
    borderWidth: 1.5,
    borderColor: isDark ? 'rgba(245, 158, 11, 0.58)' : '#F59E0B',
  },
  topRibbon: {
    height: 4,
    width: '100%',
  },
  vipHeaderWash: {
    paddingTop: 18,
    paddingHorizontal: 22,
    paddingBottom: 14,
    alignItems: 'center',
  },
  closeIconBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(180, 83, 9, 0.08)',
  },
  haloOuter: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  medallionInner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: isDark ? '#1C1608' : '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tierPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: isDark ? 'rgba(255, 204, 0, 0.15)' : '#111111',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 204, 0, 0.35)' : '#111111',
  },
  tierPillText: {
    color: '#FFCC00',
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.9,
  },
  vipTitle: {
    fontSize: 19,
    fontFamily: Typography.fontFamily.bold,
    color: isDark ? '#FEF3C7' : '#111827',
    textAlign: 'center',
    marginTop: 10,
  },
  vipMessage: {
    fontSize: 13.5,
    fontFamily: Typography.fontFamily.medium,
    color: isDark ? '#D1D5DB' : '#4B5563',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 20,
  },
  perksCard: {
    marginHorizontal: 18,
    marginBottom: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFBEB',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.35)',
    gap: 8,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  perkText: {
    flex: 1,
    fontSize: 12,
    fontFamily: Typography.fontFamily.medium,
    color: isDark ? '#E5E7EB' : '#374151',
    lineHeight: 17,
  },
  vipButtonsWrap: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingBottom: 18,
    gap: 10,
  },
  vipPillBtn: {
    borderRadius: 14,
    overflow: 'hidden',
    minHeight: 46,
    justifyContent: 'center',
  },
  vipPrimaryShell: {
    backgroundColor: '#F59E0B',
  },
  vipPrimaryGrad: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  vipSecondaryBtn: {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : '#F3F4F6',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#E5E7EB',
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vipDestructiveBtn: {
    backgroundColor: isDark ? 'rgba(239, 68, 68, 0.18)' : '#FEF2F2',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(239, 68, 68, 0.48)' : '#FCA5A5',
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vipPrimaryText: {
    fontSize: 14.5,
    fontFamily: Typography.fontFamily.bold,
    color: '#111111',
    textAlign: 'center',
  },
  vipSecondaryText: {
    fontSize: 14.5,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  vipDestructiveText: {
    fontSize: 14.5,
    fontFamily: Typography.fontFamily.bold,
    color: colors.error,
    textAlign: 'center',
  },
});

const CustomAlert = forwardRef((props, ref) => {
  const { colors, shadows, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, shadows, isDark), [colors, shadows, isDark]);

  const user = useSelector((state) => state?.auth?.user);
  const myProfile = useSelector((state) => state?.player?.myProfile);
  const isGoldUser = myProfile?.career ? !!myProfile.career.isGoldVerified : !!user?.isGoldVerified;
  const hasFanListUser = myProfile?.career ? !!myProfile.career.fanSupportUnlocked : !!user?.fanSupportUnlocked;
  const isSubscribedUser = isGoldUser || hasFanListUser;

  const [visible, setVisible] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [buttons, setButtons] = useState([]);
  const [options, setOptions] = useState({});

  const isGoldProModal = options?.variant === 'gold_pro' || options?.variant === 'premium';
  const useVipTheme = isGoldProModal || isSubscribedUser;

  useImperativeHandle(ref, () => ({
    show: (t, m, b, opts) => {
      const nextOpts = opts || {};
      const defaultLabel = nextOpts.variant === 'gold_pro' ? 'Got It' : 'OK';
      setTitle(t);
      setMessage(m);
      setOptions(nextOpts);
      setButtons(Array.isArray(b) && b.length > 0 ? b : [{ text: defaultLabel }]);
      setVisible(true);
    },
    hide: () => setVisible(false),
  }));

  React.useEffect(() => {
    if (visible && buttons.length <= 1 && !isGoldProModal) {
      const timer = setTimeout(() => {
        setVisible(false);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [visible, buttons, isGoldProModal]);

  const handlePress = (onPress) => {
    setVisible(false);
    if (onPress) onPress();
  };

  if (!visible) return null;

  const isHorizontalRow = buttons.length <= 2;

  const renderStandardAlert = () => (
    <View style={styles.alertBox}>
      <Text style={styles.title}>{title}</Text>
      {!!message && <Text style={styles.message}>{message}</Text>}

      <View style={[styles.buttonContainer, !isHorizontalRow && { flexDirection: 'column' }]}>
        {buttons.map((btn, index) => (
          <TouchableOpacity
            key={index}
            style={[
              styles.button,
              isHorizontalRow && index > 0 && { borderLeftWidth: 1, borderLeftColor: colors.border },
              !isHorizontalRow && index > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
              !isHorizontalRow && { flex: 0, width: '100%', paddingVertical: 14 },
              btn.style === 'destructive' && { backgroundColor: colors.errorLight },
            ]}
            onPress={() => handlePress(btn.onPress)}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.buttonText,
                btn.style === 'destructive' && { color: colors.error },
                btn.style === 'cancel' && { color: colors.textSecondary },
              ]}
            >
              {btn.text}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  const renderVipButton = (btn, index) => {
    const sizeStyle = isHorizontalRow ? { flex: 1 } : { width: '100%' };
    const isCancel = btn.style === 'cancel';
    const isDestructive = btn.style === 'destructive';

    if (isCancel || isDestructive) {
      return (
        <TouchableOpacity
          key={index}
          style={[
            styles.vipPillBtn,
            sizeStyle,
            isDestructive ? styles.vipDestructiveBtn : styles.vipSecondaryBtn,
          ]}
          onPress={() => handlePress(btn.onPress)}
          activeOpacity={0.75}
        >
          <Text style={isDestructive ? styles.vipDestructiveText : styles.vipSecondaryText}>
            {btn.text}
          </Text>
        </TouchableOpacity>
      );
    }

    return (
      <TouchableOpacity
        key={index}
        style={[styles.vipPillBtn, styles.vipPrimaryShell, sizeStyle]}
        onPress={() => handlePress(btn.onPress)}
        activeOpacity={0.85}
      >
        <LinearGradient
          colors={['#FDE047', '#F59E0B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.vipPrimaryGrad}
        >
          <Text style={styles.vipPrimaryText}>{btn.text}</Text>
        </LinearGradient>
      </TouchableOpacity>
    );
  };

  const renderVipModal = () => {
    const pillText = options?.pill || getSubscriberTierLabel(isGoldUser, hasFanListUser);
    const perks = Array.isArray(options?.perks) ? options.perks : [];
    const washColors = isDark
      ? (isGoldProModal ? ['#2B2006', '#17130A', '#12100B'] : ['#231A06', '#12100B'])
      : (isGoldProModal ? ['#FEF3C7', '#FFFBEB', '#FFFDF7'] : ['#FEF3C7', '#FFFDF7']);

    return (
      <View style={styles.vipShadowShell}>
        <View style={styles.vipCard}>
          <LinearGradient
            colors={['#FEF08A', '#F59E0B', '#D97706']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.topRibbon}
          />
          <LinearGradient
            colors={washColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.vipHeaderWash}
          >
            {isGoldProModal && (
              <TouchableOpacity
                onPress={() => setVisible(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.closeIconBtn}
              >
                <Icon name="close" size={16} color={isDark ? '#D1D5DB' : '#78350F'} />
              </TouchableOpacity>
            )}

            {isGoldProModal && (
              <View style={[styles.haloOuter, { marginBottom: 12 }]}>
                <View style={styles.medallionInner}>
                  <BadgeGraphic isGold size={32} />
                </View>
              </View>
            )}

            <View style={styles.tierPill}>
              <Icon name="crown" size={12} color="#FFCC00" />
              <Text style={styles.tierPillText}>{pillText}</Text>
            </View>

            {!!title && (
              <Text style={[styles.vipTitle, !isGoldProModal && { marginTop: 12 }]}>
                {title}
              </Text>
            )}
            {!!message && <Text style={styles.vipMessage}>{message}</Text>}
          </LinearGradient>

          {isGoldProModal && perks.length > 0 && (
            <View style={styles.perksCard}>
              {perks.map((perk) => (
                <View key={perk} style={styles.perkRow}>
                  <Icon name="check-decagram" size={15} color="#F59E0B" />
                  <Text style={styles.perkText}>{perk}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={[styles.vipButtonsWrap, !isHorizontalRow && { flexDirection: 'column', gap: 8 }]}>
            {buttons.map(renderVipButton)}
          </View>
        </View>
      </View>
    );
  };

  return (
    <Modal transparent statusBarTranslucent animationType="fade" visible={visible} onRequestClose={() => setVisible(false)}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (buttons.length <= 1) setVisible(false);
          }}
        />
        {useVipTheme ? renderVipModal() : renderStandardAlert()}
      </View>
    </Modal>
  );
});

export default CustomAlert;
