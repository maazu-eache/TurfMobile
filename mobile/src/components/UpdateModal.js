import React, { useState, forwardRef, useImperativeHandle, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  BackHandler,
  ActivityIndicator,
  Linking,
  Platform,
  Dimensions
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme, Typography, Spacing, BorderRadius } from '../theme/theme';

export const updateModalRef = React.createRef();

/**
 * Trigger update modal globally
 * @param {Object} options
 * @param {boolean} options.isForced - If true, user cannot dismiss without updating
 * @param {string} options.title - Header title
 * @param {string} options.message - Release notes or description
 * @param {string} [options.version] - Version number (e.g. "v1.35")
 * @param {string} [options.updateType] - 'ota' | 'store'
 * @param {string} [options.storeUrl] - Play Store or App Store link if updateType is 'store'
 * @param {Function} [options.onPerformUpdate] - Async callback to run OTA download & reload
 */
export const showUpdateModal = (options) => {
  updateModalRef.current?.show(options);
};

export const hideUpdateModal = () => {
  updateModalRef.current?.hide();
};

const createStyles = (colors, shadows, isDark) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  modalContainer: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : colors.border,
    paddingTop: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.lg,
    alignItems: 'center',
    ...shadows.lg,
  },
  iconGlowBox: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: `${colors.primary}18`,
    borderWidth: 2,
    borderColor: `${colors.primary}40`,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  badge: {
    backgroundColor: colors.error ? `${colors.error}20` : 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    marginBottom: Spacing.xs,
  },
  badgeText: {
    color: colors.error || '#EF4444',
    fontSize: 11,
    fontFamily: Typography.fontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 20,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginTop: 4,
  },
  versionText: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.medium,
    color: colors.textTertiary,
    marginTop: 2,
    marginBottom: Spacing.sm,
  },
  message: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.xs,
  },
  progressContainer: {
    width: '100%',
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
    borderRadius: 12,
    padding: Spacing.md,
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  progressText: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.medium,
    color: colors.textPrimary,
    marginTop: 8,
  },
  actionsContainer: {
    width: '100%',
    gap: 10,
  },
  updateBtn: {
    width: '100%',
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.lg || 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  updateBtnText: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    color: '#000000',
  },
  laterBtn: {
    width: '100%',
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterBtnText: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textTertiary,
  },
});

const UpdateModal = forwardRef((props, ref) => {
  const { colors, shadows, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, shadows, isDark), [colors, shadows, isDark]);

  const [visible, setVisible] = useState(false);
  const [config, setConfig] = useState({
    isForced: false,
    title: 'Update Available',
    message: 'A new version of ScoreVerse is ready with the latest improvements.',
    version: null,
    updateType: 'ota', // 'ota' or 'store'
    storeUrl: null,
    onPerformUpdate: null,
  });

  const [updating, setUpdating] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useImperativeHandle(ref, () => ({
    show: (options = {}) => {
      setConfig({
        isForced: options.isForced ?? false,
        title: options.title || (options.isForced ? 'Mandatory Update' : 'Update Available'),
        message: options.message || 'A new update is available with important improvements and bug fixes.',
        version: options.version || null,
        updateType: options.updateType || 'ota',
        storeUrl: options.storeUrl || null,
        onPerformUpdate: options.onPerformUpdate || null,
      });
      setUpdating(false);
      setStatusMessage('');
      setVisible(true);
    },
    hide: () => {
      if (!config.isForced) {
        setVisible(false);
      }
    }
  }));

  // Block back button if update is forced
  useEffect(() => {
    if (!visible || !config.isForced) return;

    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      // Return true to prevent back navigation
      return true;
    });

    return () => backHandler.remove();
  }, [visible, config.isForced]);

  const handleUpdatePress = async () => {
    if (config.updateType === 'store') {
      const defaultStoreUrl = Platform.OS === 'ios'
        ? 'https://apps.apple.com/app/id6478901234'
        : 'https://play.google.com/store/apps/details?id=com.scoreverse.sports';
      const targetUrl = config.storeUrl || defaultStoreUrl;
      try {
        await Linking.openURL(targetUrl);
      } catch (err) {
        console.log('Error opening store URL:', err);
      }
      return;
    }

    // OTA Update flow
    setUpdating(true);
    setStatusMessage('Downloading latest update...');
    try {
      if (typeof config.onPerformUpdate === 'function') {
        await config.onPerformUpdate((progressMsg) => {
          if (progressMsg) setStatusMessage(progressMsg);
        });
      } else {
        // Fallback default expo-updates trigger if expo-updates is installed
        try {
          const Updates = require('expo-updates');
          setStatusMessage('Applying updates...');
          await Updates.fetchUpdateAsync();
          setStatusMessage('Restarting app...');
          await Updates.reloadAsync();
        } catch (e) {
          console.log('[UpdateModal] Updates reload error:', e);
          setStatusMessage('Reload failed. Please restart the app manually.');
        }
      }
    } catch (e) {
      console.log('Update download failed:', e);
      setStatusMessage('Update failed. Please try again.');
      setUpdating(false);
    }
  };

  if (!visible) return null;

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={() => {
        if (!config.isForced) {
          setVisible(false);
        }
      }}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          {/* Header Icon */}
          <View style={styles.iconGlowBox}>
            <Icon
              name={config.isForced ? "alert-decagram" : "rocket-launch"}
              size={36}
              color={config.isForced ? (colors.error || '#EF4444') : colors.primary}
            />
          </View>

          {/* Badge for Forced Updates */}
          {config.isForced && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>Action Required</Text>
            </View>
          )}

          {/* Title & Version */}
          <Text style={styles.title}>{config.title}</Text>
          {config.version && (
            <Text style={styles.versionText}>{config.version}</Text>
          )}

          {/* Message / Release Notes */}
          <Text style={styles.message}>{config.message}</Text>

          {/* Progress / Updating State */}
          {updating && (
            <View style={styles.progressContainer}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.progressText}>{statusMessage || 'Updating application...'}</Text>
            </View>
          )}

          {/* Action Buttons */}
          <View style={styles.actionsContainer}>
            <TouchableOpacity
              style={[styles.updateBtn, updating && { opacity: 0.8 }]}
              activeOpacity={0.8}
              onPress={handleUpdatePress}
              disabled={updating}
            >
              {updating ? (
                <ActivityIndicator size="small" color="#000" />
              ) : (
                <>
                  <Icon name="download" size={18} color="#000" />
                  <Text style={styles.updateBtnText}>
                    {config.updateType === 'store' ? 'Update on Store' : 'Update & Restart'}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* Later Button ONLY rendered if NOT forced */}
            {!config.isForced && !updating && (
              <TouchableOpacity
                style={styles.laterBtn}
                activeOpacity={0.7}
                onPress={() => setVisible(false)}
              >
                <Text style={styles.laterBtnText}>Later</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
});

export default UpdateModal;
