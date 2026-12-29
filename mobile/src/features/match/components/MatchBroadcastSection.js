import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useIsFocused } from '@react-navigation/native';
import { useTheme } from '../../../theme/theme';
import api from '../../../api/axios';
import socketService from '../../../services/socketService';
import YouTubeEmbedPlayer from './YouTubeEmbedPlayer';
import BroadcastSetupModal from './BroadcastSetupModal';
import { showCustomAlert } from '../../../components/CustomAlert';

/**
 * Self-contained Live Broadcast & Replay block for MatchSummaryScreen.
 * Compact, theme-native control strip integrated right inside the video card
 * (no bulky separate red banner!).
 */
const MatchBroadcastSection = ({
  matchId,
  matchStatus,
  currentUserId,
  navigation,
  openBroadcasterTrigger = 0,
  onBroadcastInfoChange,
}) => {
  const { colors, isDark } = useTheme();
  const isFocused = useIsFocused();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [broadcastInfo, setBroadcastInfo] = useState(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [openBroadcasterPicker, setOpenBroadcasterPicker] = useState(false);

  const isMatchEnded = ['completed', 'abandoned', 'no_result'].includes(matchStatus);

  // Sync broadcastInfo to parent safely outside render/setState updater
  useEffect(() => {
    if (!broadcastInfo) {
      onBroadcastInfoChange?.(null);
      return;
    }
    const rawBId =
      typeof broadcastInfo.broadcasterId === 'object' && broadcastInfo.broadcasterId?._id
        ? String(broadcastInfo.broadcasterId._id)
        : String(broadcastInfo.broadcasterId || '');
    const bId = rawBId && rawBId !== '[object Object]'
      ? rawBId
      : String(broadcastInfo.broadcaster?._id || '');
    const localCanBroadcast =
      currentUserId && bId ? bId === String(currentUserId) : Boolean(broadcastInfo.canBroadcast);
    onBroadcastInfoChange?.({ ...broadcastInfo, canBroadcast: localCanBroadcast });
  }, [broadcastInfo, currentUserId, onBroadcastInfoChange]);

  useEffect(() => {
    if (openBroadcasterTrigger > 0) {
      setOpenBroadcasterPicker(true);
      setModalVisible(true);
    }
  }, [openBroadcasterTrigger]);

  const loadBroadcast = useCallback(async () => {
    if (!matchId) return;
    try {
      const res = await api.get(`/broadcast/matches/${matchId}`);
      setBroadcastInfo(res?.data?.data || null);
    } catch {
      // Silent — match may not have broadcast yet
    }
  }, [matchId]);

  useEffect(() => {
    if (isFocused) loadBroadcast();
  }, [isFocused, loadBroadcast]);

  useEffect(() => {
    loadBroadcast();
    if (!matchId) return;

    socketService.joinMatch(matchId);
    const onStatus = (data) => {
      if (data && (!data.matchId || String(data.matchId) === String(matchId))) {
        setBroadcastInfo((prev) => {
          const next = { ...(prev || {}), ...data };
          const rawBId =
            typeof next.broadcasterId === 'object' && next.broadcasterId?._id
              ? String(next.broadcasterId._id)
              : String(next.broadcasterId || '');
          const bId = rawBId && rawBId !== '[object Object]'
            ? rawBId
            : String(next.broadcaster?._id || '');
          if (currentUserId && bId) {
            next.canBroadcast = bId === String(currentUserId);
          }
          return next;
        });
      }
    };
    socketService.on('broadcast_status', onStatus);
    return () => {
      socketService.off('broadcast_status', onStatus);
    };
  }, [matchId, currentUserId, loadBroadcast]);

  const hasVideo = Boolean(broadcastInfo?.youtubeVideoId);
  const rawResolvedBId =
    typeof broadcastInfo?.broadcasterId === 'object' && broadcastInfo?.broadcasterId?._id
      ? String(broadcastInfo.broadcasterId._id)
      : String(broadcastInfo?.broadcasterId || '');
  const resolvedBroadcasterId = rawResolvedBId && rawResolvedBId !== '[object Object]'
    ? rawResolvedBId
    : String(broadcastInfo?.broadcaster?._id || '');
  const canBroadcast = currentUserId && resolvedBroadcasterId
    ? resolvedBroadcasterId === String(currentUserId)
    : Boolean(broadcastInfo?.canBroadcast);
  const isLive =
    broadcastInfo?.status === 'live' || broadcastInfo?.status === 'reconnecting';
  const isCameraMode =
    broadcastInfo?.mode === 'scoreverse' || broadcastInfo?.mode === 'custom';

  const handleQuickEnd = () => {
    showCustomAlert(
      'End Live Broadcast?',
      'Spectators will still see the saved replay link.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Live',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await api.post(`/broadcast/matches/${matchId}/end`);
              if (res?.data?.data) {
                setBroadcastInfo((prev) => ({ ...(prev || {}), ...res.data.data }));
              }
            } catch (err) {
              showCustomAlert('Error', err?.response?.data?.message || 'Could not end broadcast.');
            }
          },
        },
      ]
    );
  };

  const handleQuickResume = () => {
    if (Platform.OS === 'ios') {
      showCustomAlert('Android Only', 'Direct camera streaming is enabled on Android first.');
      return;
    }
    navigation?.navigate('Broadcaster', {
      matchId,
      mode: broadcastInfo?.mode || 'scoreverse',
      isResume: true,
    });
  };

  if (!hasVideo && (isMatchEnded || !canBroadcast) && !modalVisible) return null;

  // Compact control pills integrated right inside the video card (hidden once match is completed!)
  const controlStrip = !isMatchEnded && canBroadcast && hasVideo ? (
    <View style={styles.controlStrip}>
      {isLive && isCameraMode ? (
        <TouchableOpacity
          style={[styles.pillBtn, styles.pillPrimary]}
          onPress={handleQuickResume}
          activeOpacity={0.8}
        >
          <Icon name="video-wireless" size={13} color="#000" />
          <Text style={styles.pillPrimaryText}>Resume Cam</Text>
        </TouchableOpacity>
      ) : !isLive ? (
        <TouchableOpacity
          style={[styles.pillBtn, styles.pillNeutral]}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.8}
        >
          <Icon name="link-variant" size={13} color={colors.textPrimary} />
          <Text style={styles.pillNeutralText}>Link / Mode</Text>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        style={[styles.pillBtn, styles.pillNeutral]}
        onPress={() => {
          setOpenBroadcasterPicker(true);
          setModalVisible(true);
        }}
        activeOpacity={0.8}
      >
        <Icon name="account-switch" size={13} color={colors.textPrimary} />
        <Text style={styles.pillNeutralText} numberOfLines={1}>
          {broadcastInfo?.broadcaster?.name?.split(' ')[0] || 'Broadcaster'}
        </Text>
      </TouchableOpacity>

      {isLive && isCameraMode && (
        <TouchableOpacity
          style={[styles.pillBtn, styles.pillDanger]}
          onPress={handleQuickEnd}
          activeOpacity={0.8}
        >
          <Icon name="stop-circle-outline" size={13} color="#E53935" />
          <Text style={styles.pillDangerText}>End</Text>
        </TouchableOpacity>
      )}
    </View>
  ) : null;

  return (
    <View style={styles.container}>
      {hasVideo ? (
        <YouTubeEmbedPlayer
          videoId={broadcastInfo.youtubeVideoId}
          status={isMatchEnded ? 'ended' : broadcastInfo.status}
          channelTitle={broadcastInfo.channelTitle}
          channelHandle={broadcastInfo.channelHandle}
          highlights={broadcastInfo.highlights || []}
          footerSlot={controlStrip}
        />
      ) : !isMatchEnded && canBroadcast ? (
        <TouchableOpacity
          style={styles.goLiveBar}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.85}
        >
          <View style={styles.goLiveLeft}>
            <View style={styles.iconCircle}>
              <Icon name="broadcast" size={16} color="#000" />
            </View>
            <View>
              <Text style={styles.goLiveTitle}>Go Live on YouTube</Text>
              <Text style={styles.goLiveSub}>Free • @scoreversedotin or paste live link</Text>
            </View>
          </View>
          <View style={styles.startChip}>
            <Text style={styles.startChipText}>Setup</Text>
            <Icon name="chevron-right" size={14} color="#FFCC00" />
          </View>
        </TouchableOpacity>
      ) : null}

      <BroadcastSetupModal
        visible={modalVisible}
        onClose={() => {
          setModalVisible(false);
          setOpenBroadcasterPicker(false);
        }}
        matchId={matchId}
        broadcastInfo={broadcastInfo}
        currentUserId={currentUserId}
        initialShowChangeBroadcaster={openBroadcasterPicker}
        onUpdated={(updated) => {
          if (updated) {
            setBroadcastInfo((prev) => ({ ...(prev || {}), ...updated }));
          } else {
            loadBroadcast();
          }
        }}
        navigation={navigation}
      />
    </View>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    container: {
      marginBottom: 2,
    },
    controlStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 8,
      gap: 6,
      borderTopWidth: 1,
      borderTopColor: colors.borderLight || colors.border,
      backgroundColor: isDark ? '#14161B' : '#F8FAFC',
    },
    pillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      gap: 4,
    },
    pillPrimary: {
      backgroundColor: colors.primary,
      flex: 1,
    },
    pillPrimaryText: {
      fontSize: 11,
      fontWeight: '800',
      color: '#000000',
    },
    pillNeutral: {
      backgroundColor: isDark ? '#20242C' : '#FFFFFF',
      borderWidth: 1,
      borderColor: colors.border,
      flex: 1,
    },
    pillNeutralText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    pillDanger: {
      backgroundColor: isDark ? 'rgba(229,57,53,0.16)' : 'rgba(229,57,53,0.08)',
      borderWidth: 1,
      borderColor: 'rgba(229,57,53,0.35)',
    },
    pillDangerText: {
      fontSize: 11,
      fontWeight: '800',
      color: '#E53935',
    },
    goLiveBar: {
      marginHorizontal: 10,
      marginTop: 8,
      marginBottom: 4,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    goLiveLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      flex: 1,
    },
    iconCircle: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: 'rgba(0,0,0,0.12)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    goLiveTitle: {
      fontSize: 13,
      fontWeight: '900',
      color: '#000000',
    },
    goLiveSub: {
      fontSize: 10,
      fontWeight: '600',
      color: '#222222',
    },
    startChip: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#111111',
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 999,
      gap: 2,
    },
    startChipText: {
      fontSize: 11,
      fontWeight: '800',
      color: '#FFCC00',
    },
  });

export default MatchBroadcastSection;
