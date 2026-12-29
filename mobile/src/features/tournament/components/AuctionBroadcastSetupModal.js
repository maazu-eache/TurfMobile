import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSelector } from 'react-redux';
import { useTheme, Typography } from '../../../theme/theme';
import { showCustomAlert } from '../../../components/CustomAlert';
import CountryPhoneInput from '../../../components/CountryPhoneInput';
import api from '../../../api/axios';
import { DEFAULT_COUNTRIES } from '../../../utils/phone';

const AuctionBroadcastSetupModal = ({
  visible,
  onClose,
  auctionId,
  tournamentId,
  tournamentName,
  broadcastInfo,
  isOrganizer,
  onRefresh,
  navigation,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user } = useSelector((state) => state.auth);

  const [mode, setMode] = useState('scoreverse'); // 'scoreverse' | 'link'
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [loading, setLoading] = useState(false);

  // Broadcaster assignment (Organiser ONLY, single active broadcaster)
  const [lookupMobile, setLookupMobile] = useState('');
  const [lookupCountry, setLookupCountry] = useState(
    () => DEFAULT_COUNTRIES.find((c) => c.code === (user?.country || 'IN')) || DEFAULT_COUNTRIES[0]
  );
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState(null); // user object | null
  const [lookupNotFound, setLookupNotFound] = useState(false);
  const [showChangeForm, setShowChangeForm] = useState(false);

  const assignedBroadcaster = broadcastInfo?.broadcaster || null;
  const assignedId = broadcastInfo?.broadcasterId ? String(broadcastInfo.broadcasterId) : '';
  const myId = String(user?._id || user?.id || '');
  const isAssignedToMe = Boolean(assignedId) && assignedId === myId;
  const isActiveLive = ['live', 'reconnecting'].includes(broadcastInfo?.status);

  useEffect(() => {
    if (visible) {
      setShowChangeForm(!assignedId && isOrganizer);
      setYoutubeUrl(broadcastInfo?.mode === 'link' ? (broadcastInfo?.youtubeUrl || '') : '');
    }
  }, [visible, assignedId, isOrganizer, broadcastInfo?.mode, broadcastInfo?.youtubeUrl]);

  const handleAssignSelf = async () => {
    if (!auctionId || !myId) return;
    setLookupLoading(true);
    try {
      await api.put(`/broadcast/auctions/${auctionId}/broadcaster`, { userId: myId });
      setShowChangeForm(false);
      await onRefresh?.();
      showCustomAlert('Assigned', 'You are now the active auction broadcaster.');
    } catch (err) {
      showCustomAlert('Error', err?.response?.data?.message || 'Failed to assign broadcaster');
    } finally {
      setLookupLoading(false);
    }
  };

  // Live debounced user lookup as organiser types mobile number
  useEffect(() => {
    if (!visible || !showChangeForm || !isOrganizer) return;
    const digits = String(lookupMobile || '').replace(/\D/g, '');
    if (digits.length < 7) {
      setLookupResult(null);
      setLookupNotFound(false);
      setLookupLoading(false);
      return;
    }

    let cancelled = false;
    setLookupLoading(true);
    setLookupNotFound(false);

    const timer = setTimeout(async () => {
      try {
        const res = await api.get(`/users/lookup/${digits}`, {
          params: {
            country: lookupCountry?.code || user?.country || 'IN',
            countryCode: lookupCountry?.phoneCode || lookupCountry?.dialCode || user?.countryCode || '+91',
          },
        });
        if (cancelled) return;
        const payload = res?.data?.data || res?.data;
        const found = payload?.user || (payload?._id ? payload : null);
        if (found?._id) {
          setLookupResult(found);
          setLookupNotFound(false);
        } else {
          setLookupResult(null);
          setLookupNotFound(true);
        }
      } catch {
        if (!cancelled) {
          setLookupResult(null);
          setLookupNotFound(true);
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lookupMobile, lookupCountry, visible, showChangeForm, isOrganizer, user?.country, user?.countryCode]);

  const handleAssignUser = async (targetUser) => {
    if (!targetUser?._id || !auctionId) return;
    setLookupLoading(true);
    try {
      await api.put(`/broadcast/auctions/${auctionId}/broadcaster`, { userId: targetUser._id });
      setLookupMobile('');
      setLookupResult(null);
      setLookupNotFound(false);
      setShowChangeForm(false);
      await onRefresh?.();
      showCustomAlert(
        'Broadcaster Updated',
        `${targetUser.name || 'Selected user'} is now the ONLY active broadcaster for this auction.`
      );
    } catch (err) {
      showCustomAlert('Error', err?.response?.data?.message || 'Failed to assign broadcaster');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleLookupAndAssign = async () => {
    if (lookupResult?._id) {
      return handleAssignUser(lookupResult);
    }
    const digits = String(lookupMobile || '').replace(/\D/g, '');
    if (digits.length < 7) {
      showCustomAlert('Invalid Number', 'Please enter a valid mobile number.');
      return;
    }
    setLookupLoading(true);
    try {
      const lookupRes = await api.get(`/users/lookup/${digits}`, {
        params: {
          country: lookupCountry?.code || user?.country || 'IN',
          countryCode: lookupCountry?.phoneCode || lookupCountry?.dialCode || user?.countryCode || '+91',
        },
      });
      const payload = lookupRes?.data?.data || lookupRes?.data;
      const targetUser = payload?.user || (payload?._id ? payload : null);
      if (!targetUser?._id) {
        setLookupResult(null);
        setLookupNotFound(true);
        return;
      }
      await handleAssignUser(targetUser);
    } catch (err) {
      setLookupResult(null);
      setLookupNotFound(true);
      showCustomAlert('Not Found', err?.response?.data?.message || 'No user found with that mobile number.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleStartLive = async () => {
    if (!assignedId) {
      showCustomAlert('Broadcaster Required', 'The organiser must assign a broadcaster before going live.');
      return;
    }
    if (mode === 'link') {
      if (!youtubeUrl.trim()) {
        showCustomAlert('Missing URL', 'Please paste a valid YouTube Live URL.');
        return;
      }
      setLoading(true);
      try {
        await api.post(`/broadcast/auctions/${auctionId}/link`, { youtubeUrl: youtubeUrl.trim() });
        await onRefresh?.();
        onClose?.();
        showCustomAlert('Live Linked', 'YouTube Live stream is now linked to this auction!');
      } catch (err) {
        showCustomAlert('Error', err?.response?.data?.message || 'Failed to link YouTube URL');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!isAssignedToMe) {
      showCustomAlert('Not Assigned', 'Only the assigned broadcaster can start the camera stream.');
      return;
    }
    if (!rulesAccepted) {
      showCustomAlert('Confirm Audio Rule', 'Please confirm no copyrighted music or abusive audio will be streamed.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = isActiveLive
        ? `/broadcast/auctions/${auctionId}/resume`
        : `/broadcast/auctions/${auctionId}/start`;
      const res = await api.post(endpoint, {
        mode: 'scoreverse',
        rulesAccepted: true,
        privacyStatus: 'public',
      });
      const payload = res?.data?.data || res?.data;
      await onRefresh?.();
      onClose?.();
      navigation.navigate('AuctionBroadcaster', {
        auctionId,
        tournamentId,
        tournamentName,
        rtmpUrl: payload.rtmpUrl,
        streamKey: payload.streamKey,
        broadcastInfo: payload,
      });
    } catch (err) {
      showCustomAlert('Broadcast Error', err?.response?.data?.message || 'Failed to start live auction stream.');
    } finally {
      setLoading(false);
    }
  };

  const handleEndLive = () => {
    showCustomAlert(
      'End Auction Live?',
      'This will stop the YouTube Live stream. The recorded replay will stay available.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Live',
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await api.post(`/broadcast/auctions/${auctionId}/end`);
              await onRefresh?.();
              onClose?.();
            } catch (err) {
              showCustomAlert('Error', err?.response?.data?.message || 'Failed to end broadcast.');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.liveIconBox}>
                <Icon name="broadcast" size={20} color="#EF4444" />
              </View>
              <View>
                <Text style={styles.title}>Go Live — Auction</Text>
                <Text style={styles.subtitle}>One active broadcaster at a time</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Icon name="close" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
            {/* Assigned Broadcaster Card */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionLabel}>ACTIVE BROADCASTER</Text>
                {isOrganizer && (
                  <TouchableOpacity onPress={() => setShowChangeForm((v) => !v)}>
                    <Text style={styles.changeLink}>
                      {assignedId ? (showChangeForm ? 'Cancel' : 'Change') : 'Assign'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {assignedId ? (
                <View style={styles.broadcasterRow}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(assignedBroadcaster?.name || 'B').slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.broadcasterName}>
                      {assignedBroadcaster?.name || (isAssignedToMe ? user?.name || 'You' : 'Assigned Broadcaster')}
                      {isAssignedToMe ? ' (You)' : ''}
                    </Text>
                    <Text style={styles.broadcasterSub}>
                      {isOrganizer
                        ? 'Only you can reassign to another user'
                        : 'Assigned by organiser'}
                    </Text>
                  </View>
                  <View style={styles.assignedPill}>
                    <Text style={styles.assignedPillText}>ACTIVE</Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.emptyText}>
                  No broadcaster assigned yet. The organiser must assign one broadcaster before going live.
                </Text>
              )}

              {/* Organiser-only Assignment Controls */}
              {isOrganizer && showChangeForm && (
                <View style={{ marginTop: 12, gap: 10 }}>
                  <CountryPhoneInput
                    country={lookupCountry.code}
                    onChangeCountry={(c) => {
                      setLookupCountry(c);
                      setLookupMobile('');
                      setLookupResult(null);
                      setLookupNotFound(false);
                    }}
                    value={lookupMobile}
                    onChangeText={setLookupMobile}
                  />

                  {/* Live Profile Preview / No User Found */}
                  {lookupLoading && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text style={{ fontSize: 12, color: colors.textTertiary }}>Searching user...</Text>
                    </View>
                  )}

                  {!lookupLoading && lookupResult && (
                    <TouchableOpacity
                      style={[
                        styles.broadcasterRow,
                        {
                          padding: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: 'rgba(22,163,74,0.45)',
                          backgroundColor: isDark ? 'rgba(22,163,74,0.1)' : '#F0FDF4',
                        },
                      ]}
                      onPress={() => handleAssignUser(lookupResult)}
                      activeOpacity={0.85}
                    >
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                          {(lookupResult.name || 'U').slice(0, 1).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.broadcasterName}>{lookupResult.name || 'ScoreVerse User'}</Text>
                        <Text style={styles.broadcasterSub}>
                          {lookupResult.phoneE164 || lookupResult.mobile || lookupMobile}
                        </Text>
                      </View>
                      <View style={[styles.assignedPill, { backgroundColor: colors.primary }]}>
                        <Text style={[styles.assignedPillText, { color: '#111' }]}>ASSIGN</Text>
                      </View>
                    </TouchableOpacity>
                  )}

                  {!lookupLoading && lookupNotFound && String(lookupMobile || '').replace(/\D/g, '').length >= 7 && (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        padding: 10,
                        borderRadius: 10,
                        backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : '#FEF2F2',
                        borderWidth: 1,
                        borderColor: 'rgba(239,68,68,0.3)',
                      }}
                    >
                      <Icon name="account-off-outline" size={18} color="#EF4444" />
                      <Text style={{ fontSize: 12, color: '#EF4444', fontFamily: Typography.fontFamily.bold }}>
                        No user found
                      </Text>
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      style={[styles.smallBtn, { flex: 1, backgroundColor: colors.primary }]}
                      onPress={handleLookupAndAssign}
                      disabled={lookupLoading}
                    >
                      {lookupLoading ? (
                        <ActivityIndicator size="small" color="#111" />
                      ) : (
                        <Text style={[styles.smallBtnText, { color: '#111' }]}>Assign by Phone</Text>
                      )}
                    </TouchableOpacity>
                    {!isAssignedToMe && (
                      <TouchableOpacity
                        style={[styles.smallBtn, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}
                        onPress={handleAssignSelf}
                        disabled={lookupLoading}
                      >
                        <Text style={[styles.smallBtnText, { color: colors.textPrimary }]}>Assign Me</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
            </View>

            {/* Broadcast Mode Picker */}
            <View style={styles.modeRow}>
              <TouchableOpacity
                style={[styles.modeBtn, mode === 'scoreverse' && styles.modeBtnActive]}
                onPress={() => setMode('scoreverse')}
              >
                <Icon
                  name="video-wireless"
                  size={18}
                  color={mode === 'scoreverse' ? '#111' : colors.textSecondary}
                />
                <Text style={[styles.modeBtnText, mode === 'scoreverse' && { color: '#111' }]}>
                  ScoreVerse Live
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeBtn, mode === 'link' && styles.modeBtnActive]}
                onPress={() => setMode('link')}
              >
                <Icon
                  name="youtube"
                  size={18}
                  color={mode === 'link' ? '#111' : colors.textSecondary}
                />
                <Text style={[styles.modeBtnText, mode === 'link' && { color: '#111' }]}>
                  Paste YT Link
                </Text>
              </TouchableOpacity>
            </View>

            {mode === 'scoreverse' ? (
              <View style={styles.card}>
                <Text style={styles.featureText}>
                  Streams directly to ScoreVerse YouTube with live player cards, team purse strip, team bidding trail & SOLD / UNSOLD / SKIPPED banners.
                </Text>
                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() => setRulesAccepted((v) => !v)}
                  activeOpacity={0.8}
                >
                  <Icon
                    name={rulesAccepted ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={22}
                    color={rulesAccepted ? colors.primary : colors.textTertiary}
                  />
                  <Text style={styles.checkText}>
                    I confirm no copyrighted music or abusive audio will be streamed.
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.sectionLabel}>YOUTUBE LIVE URL</Text>
                <TextInput
                  style={styles.urlInput}
                  value={youtubeUrl}
                  onChangeText={setYoutubeUrl}
                  placeholder="https://youtube.com/live/..."
                  placeholderTextColor={colors.textTertiary}
                  autoCapitalize="none"
                />
              </View>
            )}

            {/* Action Buttons */}
            <TouchableOpacity
              style={[
                styles.primaryBtn,
                (!assignedId || (mode === 'scoreverse' && !isAssignedToMe)) && { opacity: 0.45 },
              ]}
              onPress={handleStartLive}
              disabled={loading || !assignedId}
            >
              {loading ? (
                <ActivityIndicator color="#111" />
              ) : (
                <>
                  <Icon name="broadcast" size={20} color="#111" />
                  <Text style={styles.primaryBtnText}>
                    {!assignedId
                      ? 'Assign a Broadcaster First'
                      : mode === 'link'
                        ? 'Link YouTube Live'
                        : isActiveLive
                          ? 'Resume Live Stream'
                          : 'Start Auction Live'}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {isActiveLive && (isOrganizer || isAssignedToMe) && (
              <TouchableOpacity style={styles.endBtn} onPress={handleEndLive} disabled={loading}>
                <Icon name="stop-circle-outline" size={18} color="#EF4444" />
                <Text style={styles.endBtnText}>End Live Broadcast</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: 18,
      maxHeight: '88%',
      paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    liveIconBox: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: 'rgba(239,68,68,0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 18,
      fontFamily: Typography.fontFamily.bold,
      color: colors.textPrimary,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textTertiary,
      fontFamily: Typography.fontFamily.medium,
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
      alignItems: 'center',
      justifyContent: 'center',
    },
    card: {
      backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: 12,
    },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    sectionLabel: {
      fontSize: 11,
      letterSpacing: 0.8,
      color: colors.textTertiary,
      fontFamily: Typography.fontFamily.bold,
    },
    changeLink: {
      fontSize: 13,
      color: colors.primary,
      fontFamily: Typography.fontFamily.bold,
    },
    broadcasterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    avatar: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      color: '#111',
      fontSize: 16,
      fontFamily: Typography.fontFamily.bold,
    },
    broadcasterName: {
      fontSize: 14,
      color: colors.textPrimary,
      fontFamily: Typography.fontFamily.bold,
    },
    broadcasterSub: {
      fontSize: 11,
      color: colors.textTertiary,
    },
    assignedPill: {
      backgroundColor: 'rgba(22,163,74,0.14)',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
    },
    assignedPillText: {
      fontSize: 10,
      color: '#16A34A',
      fontFamily: Typography.fontFamily.bold,
    },
    emptyText: {
      fontSize: 12.5,
      color: colors.textSecondary,
      lineHeight: 18,
    },
    smallBtn: {
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    smallBtnText: {
      fontSize: 13,
      fontFamily: Typography.fontFamily.bold,
    },
    modeRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 12,
    },
    modeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
    },
    modeBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    modeBtnText: {
      fontSize: 13,
      color: colors.textSecondary,
      fontFamily: Typography.fontFamily.bold,
    },
    featureText: {
      fontSize: 12.5,
      color: colors.textSecondary,
      lineHeight: 18,
      marginBottom: 10,
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    checkText: {
      flex: 1,
      fontSize: 12,
      color: colors.textPrimary,
      fontFamily: Typography.fontFamily.medium,
    },
    urlInput: {
      marginTop: 6,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
      color: colors.textPrimary,
      backgroundColor: colors.surface,
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginTop: 4,
    },
    primaryBtnText: {
      color: '#111',
      fontSize: 15,
      fontFamily: Typography.fontFamily.bold,
    },
    endBtn: {
      marginTop: 10,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: 'rgba(239,68,68,0.4)',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    endBtnText: {
      color: '#EF4444',
      fontSize: 13,
      fontFamily: Typography.fontFamily.bold,
    },
  });

export default AuctionBroadcastSetupModal;
