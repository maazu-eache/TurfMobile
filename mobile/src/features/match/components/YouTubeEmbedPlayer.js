import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Linking,
  Share,
  AppState,
} from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { WebView } from 'react-native-webview';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../../../theme/theme';

const formatTime = (seconds = 0) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
};

const getHighlightColor = (type, colors) => {
  switch (type) {
    case 'six':
      return colors.six || '#FFCC00';
    case 'four':
      return colors.four || '#4CAF50';
    case 'wicket':
      return colors.wicket || '#F44336';
    default:
      return colors.primary || '#FFCC00';
  }
};

const YouTubeEmbedPlayer = ({
  videoId,
  status = 'live',
  channelTitle,
  channelHandle,
  highlights = [],
  compact = false,
  footerSlot = null,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const isFocused = useIsFocused();
  const webViewRef = useRef(null);
  const [seekSec, setSeekSec] = useState(0);
  const [playKey, setPlayKey] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const prevStatusRef = useRef(status);

  // Auto-refresh embedded player when broadcaster resumes ('reconnecting' -> 'live') on the same videoId
  useEffect(() => {
    if (prevStatusRef.current === 'reconnecting' && status === 'live') {
      setPlayKey((k) => k + 1);
    }
    prevStatusRef.current = status;
  }, [status]);

  const isVisibleOnScreen = isFocused && appActive && !minimized;

  // Track app foreground/background state
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  // Immediately pause & stop YouTube audio whenever leaving MatchSummaryScreen or backgrounding app
  useEffect(() => {
    if (!isVisibleOnScreen && webViewRef.current) {
      webViewRef.current.injectJavaScript(`
        (function() {
          try {
            var iframe = document.querySelector('iframe');
            if (iframe && iframe.contentWindow) {
              iframe.contentWindow.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
              iframe.contentWindow.postMessage('{"event":"command","func":"mute","args":""}', '*');
            }
          } catch (e) {}
          true;
        })();
      `);
    }
  }, [isVisibleOnScreen]);

  if (!videoId) return null;

  const isLive = status === 'live' || status === 'reconnecting';
  const startParam = seekSec > 0 ? `&start=${Math.floor(seekSec)}&autoplay=1` : '';
  const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1&enablejsapi=1&origin=https://scoreverse.in${startParam}`;
  const playerHtml = `<!DOCTYPE html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
      iframe { width: 100%; height: 100%; border: 0; display: block; }
    </style>
  </head>
  <body>
    <iframe
      src="${embedUrl}"
      title="ScoreVerse Live"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
      referrerpolicy="strict-origin-when-cross-origin"
      allowfullscreen>
    </iframe>
  </body>
</html>`;

  const handleJump = (sec) => {
    setSeekSec(sec);
    setPlayKey((k) => k + 1);
    if (minimized) setMinimized(false);
  };

  const handleOpenYouTube = () => {
    const url = `https://www.youtube.com/watch?v=${videoId}${seekSec > 0 ? `&t=${Math.floor(seekSec)}s` : ''}`;
    Linking.openURL(url).catch(() => {});
  };

  const handleShare = () => {
    const url = `https://www.youtube.com/watch?v=${videoId}`;
    Share.share({
      message: `Watch ${isLive ? 'LIVE' : 'Match Replay'} on ${channelTitle || 'ScoreVerse Live'}: ${url}`,
    }).catch(() => {});
  };

  return (
    <View
      style={[
        styles.wrapper,
        isLive && styles.wrapperLive,
        compact && styles.wrapperCompact,
      ]}
    >
      {/* Sleek Compact Header Bar */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          style={styles.headerLeft}
          onPress={() => setMinimized((v) => !v)}
          activeOpacity={0.8}
        >
          <View style={[styles.statusBadge, isLive ? styles.liveBadge : styles.replayBadge]}>
            <View style={[styles.dot, { backgroundColor: isLive ? '#FFFFFF' : '#000000' }]} />
            <Text style={[styles.statusText, { color: isLive ? '#FFFFFF' : '#000000' }]}>
              {isLive ? (status === 'reconnecting' ? 'RETRYING' : 'LIVE') : 'REPLAY'}
            </Text>
          </View>
          <View style={styles.channelMeta}>
            <Text style={styles.channelName} numberOfLines={1}>
              {channelTitle || 'ScoreVerse Live'}
            </Text>
            {channelHandle ? (
              <Text style={styles.channelHandle} numberOfLines={1}>
                {channelHandle}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={() => setMinimized((v) => !v)}
            activeOpacity={0.75}
          >
            <Icon
              name={minimized ? 'chevron-down' : 'chevron-up'}
              size={18}
              color={colors.textPrimary}
            />
          </TouchableOpacity>
          <TouchableOpacity style={styles.iconBtn} onPress={handleShare} activeOpacity={0.75}>
            <Icon name="share-variant" size={15} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.ytBtn} onPress={handleOpenYouTube} activeOpacity={0.8}>
            <Icon name="youtube" size={15} color="#FF0000" />
            <Text style={styles.ytBtnText}>YT</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Collapsible 16:9 YouTube Player (pauses/unmounts audio when off MatchSummaryScreen) */}
      {!minimized && (
        <View style={styles.playerBox}>
          {isFocused && appActive ? (
            <WebView
              ref={webViewRef}
              key={`${videoId}-${playKey}`}
              source={{ html: playerHtml, baseUrl: 'https://scoreverse.in' }}
              originWhitelist={['*']}
              style={styles.webview}
              allowsFullscreenVideo
              allowsInlineMediaPlayback
              mediaPlaybackRequiresUserAction={false}
              javaScriptEnabled
              domStorageEnabled
              mixedContentMode="compatibility"
            />
          ) : null}
        </View>
      )}

      {/* Integrated Compact Controls Strip (passed from MatchBroadcastSection) */}
      {footerSlot}
    </View>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    wrapper: {
      backgroundColor: colors.backgroundCard,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      marginHorizontal: 10,
      marginTop: 8,
      marginBottom: 4,
    },
    wrapperLive: {
      borderColor: isDark ? 'rgba(255,204,0,0.45)' : 'rgba(229,57,53,0.35)',
    },
    wrapperCompact: {
      marginHorizontal: 0,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      paddingVertical: 7,
      backgroundColor: isDark ? '#14161B' : '#FFFFFF',
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
      marginRight: 6,
    },
    statusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      marginRight: 8,
    },
    liveBadge: {
      backgroundColor: '#E53935',
    },
    replayBadge: {
      backgroundColor: colors.primary,
    },
    dot: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      marginRight: 4,
    },
    statusText: {
      fontSize: 9,
      fontWeight: '900',
      letterSpacing: 0.6,
    },
    channelMeta: {
      flex: 1,
    },
    channelName: {
      fontSize: 12,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    channelHandle: {
      fontSize: 10,
      color: colors.textSecondary,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    iconBtn: {
      width: 28,
      height: 28,
      borderRadius: 8,
      backgroundColor: isDark ? '#20242C' : '#F3F4F6',
      justifyContent: 'center',
      alignItems: 'center',
    },
    ytBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
      height: 28,
      borderRadius: 8,
      backgroundColor: isDark ? '#20242C' : '#F3F4F6',
      gap: 3,
    },
    ytBtnText: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    playerBox: {
      width: '100%',
      aspectRatio: 16 / 9,
      backgroundColor: '#000000',
    },
    webview: {
      flex: 1,
      backgroundColor: '#000000',
    },
    highlightsWrap: {
      paddingVertical: 7,
      borderTopWidth: 1,
      borderTopColor: colors.borderLight || colors.border,
      backgroundColor: isDark ? '#111318' : '#FAFAFA',
    },
    chipsRow: {
      paddingHorizontal: 10,
      alignItems: 'center',
      gap: 6,
    },
    hlLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      marginRight: 2,
    },
    highlightsTitle: {
      fontSize: 10,
      fontWeight: '800',
      color: colors.textSecondary,
      textTransform: 'uppercase',
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 999,
      borderWidth: 1,
      backgroundColor: isDark ? '#1B1E26' : '#FFFFFF',
      gap: 5,
      maxWidth: 175,
    },
    chipTime: {
      fontSize: 10,
      fontWeight: '800',
    },
    chipLabel: {
      fontSize: 10,
      fontWeight: '600',
      color: colors.textPrimary,
    },
  });

export default YouTubeEmbedPlayer;
