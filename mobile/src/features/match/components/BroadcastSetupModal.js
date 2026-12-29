import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Linking,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../../../theme/theme';
import api from '../../../api/axios';
import { showCustomAlert } from '../../../components/CustomAlert';
import CountryPhoneInput from '../../../components/CountryPhoneInput';
import { validateCountryPhone } from '../../../utils/phone';

const BroadcastSetupModal = ({
  visible,
  onClose,
  matchId,
  broadcastInfo,
  currentUserId,
  onUpdated,
  navigation,
  initialShowChangeBroadcaster = false,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [mode, setMode] = useState('scoreverse'); // 'scoreverse' | 'link'
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [youtubeLink, setYoutubeLink] = useState('');
  const [poolStatus, setPoolStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);

  const isActiveLive =
    broadcastInfo?.status === 'live' || broadcastInfo?.status === 'reconnecting';
  const canResume =
    isActiveLive && broadcastInfo?.mode === 'scoreverse';

  // Locally verify broadcaster ownership safely (handles populated object or ID string)
  const rawBId =
    typeof broadcastInfo?.broadcasterId === 'object' && broadcastInfo?.broadcasterId?._id
      ? String(broadcastInfo.broadcasterId._id)
      : String(broadcastInfo?.broadcasterId || '');
  const resolvedBId = rawBId && rawBId !== '[object Object]'
    ? rawBId
    : String(broadcastInfo?.broadcaster?._id || '');
  const isCurrentBroadcaster =
    Boolean(currentUserId && resolvedBId && String(currentUserId) === resolvedBId) ||
    Boolean(broadcastInfo?.canBroadcast);

  // In Settings / while live -> lock mode switching so users cannot accidentally break an active stream
  const hideModeSwitcher = isActiveLive || (!isCurrentBroadcaster && Boolean(broadcastInfo?.canManage));

  // Change broadcaster lookup (exact same /users/lookup/:mobile API as Change Scorer!)
  const [showChangeBroadcaster, setShowChangeBroadcaster] = useState(initialShowChangeBroadcaster);
  const [broadcasterMobile, setBroadcasterMobile] = useState('');
  const [broadcasterCountry, setBroadcasterCountry] = useState({ code: 'IN', phoneCode: '+91', currency: 'INR' });
  const [lookupResult, setLookupResult] = useState(null);
  const [searchingUsers, setSearchingUsers] = useState(false);

  useEffect(() => {
    if (visible) {
      setShowChangeBroadcaster(Boolean(initialShowChangeBroadcaster));
    }
  }, [visible, initialShowChangeBroadcaster]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const loadMeta = async () => {
      setLoading(true);
      try {
        const poolRes = await api.get('/broadcast/pool-status').catch(() => ({ data: { data: null } }));
        if (!active) return;
        setPoolStatus(poolRes?.data?.data || null);
      } finally {
        if (active) setLoading(false);
      }
    };
    loadMeta();
    return () => {
      active = false;
    };
  }, [visible]);

  useEffect(() => {
    const check = validateCountryPhone(broadcasterMobile, broadcasterCountry.code);
    if (!showChangeBroadcaster || !check.valid) {
      setLookupResult(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await api.get(
          `/users/lookup/${check.digits}?country=${broadcasterCountry.code}&countryCode=${encodeURIComponent(broadcasterCountry.phoneCode)}`
        );
        if (active) setLookupResult(res?.data?.data || { exists: false });
      } catch {
        if (active) setLookupResult({ exists: false });
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [broadcasterMobile, broadcasterCountry, showChangeBroadcaster]);

  const handleConnectMyYouTube = async () => {
    try {
      setLoading(true);
      const res = await api.get('/broadcast/oauth/connect');
      const url = res?.data?.data?.url;
      if (url) {
        await Linking.openURL(url);
        showCustomAlert(
          'Connect YouTube',
          'Complete Google Sign-In in your browser, then return here and refresh.'
        );
      }
    } catch (err) {
      showCustomAlert('Error', err?.response?.data?.message || 'Could not start YouTube connection.');
    } finally {
      setLoading(false);
    }
  };

  const handleAssignBroadcaster = async (newUserId, labelName) => {
    try {
      setLoading(true);
      const res = await api.put(`/broadcast/matches/${matchId}/broadcaster`, {
        broadcasterId: newUserId,
      });
      onUpdated?.(res?.data?.data);
      setShowChangeBroadcaster(false);
      setBroadcasterMobile('');
      setLookupResult(null);
      showCustomAlert('Broadcaster Updated', `${labelName || 'Selected user'} can now Go Live.`);
    } catch (err) {
      showCustomAlert('Error', err?.response?.data?.message || 'Failed to update broadcaster.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoLive = async () => {
    if (mode === 'link') {
      if (!youtubeLink.trim()) {
        showCustomAlert('Missing Link', 'Please paste a valid YouTube Live URL.');
        return;
      }
      try {
        setStarting(true);
        const res = await api.put(`/broadcast/matches/${matchId}/link`, {
          youtubeUrl: youtubeLink.trim(),
          rulesAccepted: true,
        });
        onUpdated?.(res?.data?.data);
        onClose?.();
        showCustomAlert('Live Linked!', 'The YouTube Live stream is now visible to spectators.');
      } catch (err) {
        showCustomAlert('Invalid Link', err?.response?.data?.message || 'Please check the URL.');
      } finally {
        setStarting(false);
      }
      return;
    }

    if (Platform.OS === 'ios') {
      showCustomAlert(
        'Android Only (For Now)',
        'Direct camera streaming is enabled on Android first. On iOS, you can still use "Paste YouTube Link" or watch live streams!'
      );
      return;
    }

    if (!rulesAccepted) {
      showCustomAlert(
        'Audio Rule Required',
        'Please confirm there will be no copyrighted music or abusive audio on the stream.'
      );
      return;
    }

    onClose?.();
    navigation?.navigate('Broadcaster', {
      matchId,
      mode: 'scoreverse',
      isResume: canResume,
    });
  };

  const handleResume = () => {
    if (Platform.OS === 'ios') {
      showCustomAlert('Android Only (For Now)', 'Camera broadcasting is currently Android-only.');
      return;
    }
    onClose?.();
    navigation?.navigate('Broadcaster', {
      matchId,
      mode: broadcastInfo?.mode || 'scoreverse',
      isResume: true,
    });
  };

  const isCtaDisabled =
    starting ||
    (mode === 'link' ? !youtubeLink.trim() : !rulesAccepted);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={styles.titleRow}>
              <View style={styles.liveIconCircle}>
                <Icon name="broadcast" size={20} color="#000" />
              </View>
              <View>
                <Text style={styles.sheetTitle}>
                  {hideModeSwitcher ? 'Manage Broadcast' : 'Go Live on YouTube'}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {isActiveLive
                    ? 'Live now • End stream to change mode'
                    : hideModeSwitcher
                    ? 'Reassign live broadcast control'
                    : 'Free during launch • Powered by ScoreVerse'}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Icon name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollBody}
          >
            {/* Resume Active Broadcast Banner */}
            {canResume && isCurrentBroadcaster && (
              <TouchableOpacity style={styles.resumeCard} onPress={handleResume} activeOpacity={0.85}>
                <View style={styles.resumeLeft}>
                  <Icon name="access-point" size={22} color="#FFF" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resumeTitle}>Broadcast Already Active</Text>
                    <Text style={styles.resumeSub}>
                      Tap to resume on this phone (same YouTube link & viewers).
                    </Text>
                  </View>
                </View>
                <Icon name="chevron-right" size={22} color="#FFF" />
              </TouchableOpacity>
            )}

            {/* Mode Cards (hidden while actively live or in manage-only mode) */}
            {!hideModeSwitcher && (
              <>
            <Text style={styles.sectionLabel}>Choose Broadcast Mode</Text>

            <TouchableOpacity
              style={[styles.modeCard, mode === 'scoreverse' && styles.modeCardActive]}
              onPress={() => setMode('scoreverse')}
              activeOpacity={0.8}
            >
              <View style={styles.modeIcon}>
                <Icon name="television-play" size={22} color={mode === 'scoreverse' ? '#000' : colors.primary} />
              </View>
              <View style={styles.modeBody}>
                <View style={styles.modeTopRow}>
                  <Text style={styles.modeTitle}>ScoreVerse Live</Text>
                  <View style={styles.freePill}>
                    <Text style={styles.freePillText}>FREE</Text>
                  </View>
                </View>
                <Text style={styles.modeDesc}>
                  Stream instantly on @scoreversedotin — zero setup.
                </Text>
                {poolStatus && !poolStatus.available && (
                  <Text style={[styles.slotHint, { color: colors.warning || '#FF8F00' }]}>
                    {poolStatus.channelsCount === 0
                      ? 'Official channel activating soon — paste a YouTube Live link'
                      : 'All channels busy right now — paste a YouTube Live link'}
                  </Text>
                )}
              </View>
              <Icon
                name={mode === 'scoreverse' ? 'radiobox-marked' : 'radiobox-blank'}
                size={22}
                color={mode === 'scoreverse' ? colors.primary : colors.textTertiary}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.modeCard, mode === 'link' && styles.modeCardActive]}
              onPress={() => setMode('link')}
              activeOpacity={0.8}
            >
              <View style={styles.modeIcon}>
                <Icon name="link-variant" size={22} color={colors.info || '#2196F3'} />
              </View>
              <View style={styles.modeBody}>
                <Text style={styles.modeTitle}>Paste YouTube Link</Text>
                <Text style={styles.modeDesc}>
                  Already live via OBS / Prism? Paste URL to embed here.
                </Text>
              </View>
              <Icon
                name={mode === 'link' ? 'radiobox-marked' : 'radiobox-blank'}
                size={22}
                color={mode === 'link' ? colors.primary : colors.textTertiary}
              />
            </TouchableOpacity>

            {mode === 'link' && (
              <TextInput
                style={styles.input}
                placeholder="https://youtube.com/live/..."
                placeholderTextColor={colors.textTertiary}
                value={youtubeLink}
                onChangeText={setYoutubeLink}
                autoCapitalize="none"
                autoCorrect={false}
              />
            )}
              </>
            )}

            {/* Assigned Broadcaster Section */}
            <View style={styles.broadcasterBox}>
              <View style={styles.broadcasterRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionLabelInline}>Match Broadcaster</Text>
                  <Text style={styles.broadcasterName}>
                    {broadcastInfo?.broadcaster?.name || 'Match Creator (Default)'}
                  </Text>
                </View>
                {(isCurrentBroadcaster || broadcastInfo?.canManage) && (
                  <TouchableOpacity
                    style={styles.changeBtn}
                    onPress={() => setShowChangeBroadcaster((v) => !v)}
                  >
                    <Icon name="account-switch" size={14} color={colors.textPrimary} />
                    <Text style={styles.changeBtnText}>Change</Text>
                  </TouchableOpacity>
                )}
              </View>

              {showChangeBroadcaster && (
                <View style={styles.searchWrap}>
                  {currentUserId && (
                    <TouchableOpacity
                      style={styles.assignSelfBtn}
                      onPress={() => handleAssignBroadcaster(currentUserId, 'You')}
                    >
                      <Icon name="account-check" size={15} color="#000" />
                      <Text style={styles.assignSelfText}>Assign Myself</Text>
                    </TouchableOpacity>
                  )}
                  <CountryPhoneInput
                    country={broadcasterCountry.code}
                    onChangeCountry={(c) => {
                      setBroadcasterCountry(c);
                      setBroadcasterMobile('');
                    }}
                    value={broadcasterMobile}
                    onChangeText={setBroadcasterMobile}
                  />
                  {searchingUsers && (
                    <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 6 }} />
                  )}
                  {lookupResult?.exists && lookupResult?.user && (
                    <TouchableOpacity
                      style={styles.resultRow}
                      onPress={() => handleAssignBroadcaster(lookupResult.user._id, lookupResult.user.name)}
                    >
                      <Text style={styles.resultName}>
                        {lookupResult.user.name || 'Registered User'}
                      </Text>
                      <Text style={styles.resultSub}>
                        {broadcasterMobile} • Tap to assign
                      </Text>
                    </TouchableOpacity>
                  )}
                  {lookupResult && !lookupResult.exists && !searchingUsers && (
                    <Text style={[styles.resultSub, { color: colors.error || '#F44336' }]}>
                      No ScoreVerse user found for {broadcasterMobile}
                    </Text>
                  )}
                </View>
              )}
            </View>

            {/* 1-tap Audio Safety Checkbox */}
            {!hideModeSwitcher && mode !== 'link' && (
              <TouchableOpacity
                style={styles.checkRow}
                onPress={() => setRulesAccepted((v) => !v)}
                activeOpacity={0.8}
              >
                <Icon
                  name={rulesAccepted ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={22}
                  color={rulesAccepted ? colors.primary : colors.textSecondary}
                />
                <Text style={styles.checkText}>
                  No loud copyrighted music or abusive audio during the live broadcast.
                </Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Footer CTA */}
          {!hideModeSwitcher && (
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <TouchableOpacity
              style={[styles.primaryBtn, isCtaDisabled && styles.primaryBtnDisabled]}
              onPress={handleGoLive}
              disabled={isCtaDisabled}
              activeOpacity={0.85}
            >
              {starting ? (
                <ActivityIndicator color="#000" />
              ) : (
                <>
                  <Icon name={mode === 'link' ? 'link-variant-plus' : 'record-circle'} size={20} color="#000" />
                  <Text style={styles.primaryBtnText}>
                    {mode === 'link' ? 'Attach Live Link' : 'Open Camera & Go Live'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
          )}
          {hideModeSwitcher && <View style={{ height: Math.max(insets.bottom, 12) }} />}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.backgroundModal || colors.backgroundCard,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      maxHeight: '90%',
      borderTopWidth: 1,
      borderColor: colors.border,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingTop: 18,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight || colors.border,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    liveIconCircle: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.primary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    sheetTitle: {
      fontSize: 17,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    sheetSubtitle: {
      fontSize: 11,
      color: colors.textSecondary,
      marginTop: 1,
    },
    closeBtn: {
      padding: 4,
    },
    scrollBody: {
      padding: 16,
      gap: 10,
    },
    resumeCard: {
      backgroundColor: '#E53935',
      borderRadius: 14,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    resumeLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    resumeTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: '#FFF',
    },
    resumeSub: {
      fontSize: 11,
      color: 'rgba(255,255,255,0.9)',
      marginTop: 2,
    },
    sectionLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: 2,
    },
    sectionLabelInline: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
    },
    modeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 14,
      borderRadius: 14,
      borderWidth: 1.5,
      borderColor: colors.border,
      backgroundColor: isDark ? '#171717' : '#F8FAFC',
      gap: 12,
    },
    modeCardActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primaryAlpha10 || 'rgba(255,204,0,0.1)',
    },
    modeIcon: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: isDark ? '#242424' : '#FFFFFF',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modeBody: {
      flex: 1,
    },
    modeTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    modeTitle: {
      fontSize: 14,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    freePill: {
      backgroundColor: colors.primary,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
    },
    freePillText: {
      fontSize: 9,
      fontWeight: '900',
      color: '#000',
    },
    modeDesc: {
      fontSize: 11,
      color: colors.textSecondary,
      marginTop: 2,
    },
    slotHint: {
      fontSize: 10,
      fontWeight: '700',
      color: colors.success || '#2ED573',
      marginTop: 4,
    },
    connectBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
      marginTop: 8,
      gap: 5,
    },
    connectBtnText: {
      fontSize: 11,
      fontWeight: '800',
      color: '#000',
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.textPrimary,
      backgroundColor: isDark ? '#121212' : '#FFFFFF',
      fontSize: 13,
    },
    broadcasterBox: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      marginTop: 4,
      backgroundColor: isDark ? '#171717' : '#FAFAFA',
    },
    broadcasterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    broadcasterName: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 2,
    },
    changeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.backgroundCard,
    },
    changeBtnText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    searchWrap: {
      marginTop: 10,
      gap: 8,
    },
    assignSelfBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      gap: 5,
    },
    assignSelfText: {
      fontSize: 12,
      fontWeight: '800',
      color: '#000',
    },
    resultRow: {
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderLight || colors.border,
    },
    resultName: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    resultSub: {
      fontSize: 11,
      color: colors.textSecondary,
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 4,
      paddingHorizontal: 2,
    },
    checkText: {
      flex: 1,
      fontSize: 12,
      color: colors.textSecondary,
      lineHeight: 16,
    },
    footer: {
      padding: 16,
      borderTopWidth: 1,
      borderTopColor: colors.borderLight || colors.border,
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    primaryBtnDisabled: {
      opacity: 0.45,
    },
    primaryBtnText: {
      fontSize: 15,
      fontWeight: '900',
      color: '#000',
    },
  });

export default BroadcastSetupModal;
