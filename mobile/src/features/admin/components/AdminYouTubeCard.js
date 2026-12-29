import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Linking, ActivityIndicator } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import api from '../../../api/axios';
import { useTheme } from '../../../theme/ThemeContext';
import { showCustomAlert } from '../../../components/CustomAlert';

/**
 * Admin card to connect / reconnect @scoreversedotin via:
 * GET /admin/broadcast/channels/oauth/connect (https://api.scoreverse.in in prod)
 */
const AdminYouTubeCard = () => {
  const { colors, isDark } = useTheme();
  const [poolStatus, setPoolStatus] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadPool = useCallback(async () => {
    try {
      const res = await api.get('/broadcast/pool-status');
      setPoolStatus(res?.data?.data || null);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    loadPool();
  }, [loadPool]);

  const handleConnectYouTube = async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/broadcast/channels/oauth/connect');
      const authUrl = res?.data?.data?.url;
      if (!authUrl) {
        showCustomAlert('Error', 'Did not receive Google authorization URL from server.');
        return;
      }
      await Linking.openURL(authUrl);
      showCustomAlert(
        'Finish in Browser',
        'Sign in with the YouTube channel account (e.g. @scoreversedotin or @scoreverse-vt) and click Allow. Once you see "YouTube Connected!", return here and tap Refresh.'
      );
    } catch (err) {
      showCustomAlert(
        'YouTube Connect Failed',
        err?.response?.data?.message || 'Could not start YouTube OAuth flow.'
      );
    } finally {
      setLoading(false);
    }
  };

  const connected = (poolStatus?.channelsCount || 0) > 0;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: connected
            ? isDark
              ? 'rgba(46,213,115,0.35)'
              : 'rgba(46,213,115,0.45)'
            : colors.border,
        },
      ]}
    >
      <View style={styles.row}>
        <View style={styles.iconBox}>
          <Icon name="youtube" size={22} color="#FF0000" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {connected
              ? `YouTube Live (${poolStatus.channelsCount} ${poolStatus.channelsCount === 1 ? 'channel' : 'channels'})`
              : 'YouTube Live Pool'}
          </Text>
          <Text style={[styles.sub, { color: connected ? '#2ED573' : colors.textSecondary }]}>
            {connected
              ? `Connected • ${poolStatus.availableSlots}/${poolStatus.totalCapacity} slots open`
              : 'Not connected — tap Connect to authorize'}
          </Text>
        </View>
        <TouchableOpacity onPress={loadPool} style={styles.refreshBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Icon name="refresh" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={[styles.btn, loading && { opacity: 0.65 }]}
        onPress={handleConnectYouTube}
        disabled={loading}
        activeOpacity={0.85}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#000" />
        ) : (
          <>
            <Icon name="link-variant" size={16} color="#000" />
            <Text style={styles.btnText}>
              {connected ? 'Reconnect YouTube Channel' : 'Connect YouTube Channel'}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 4,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(255,0,0,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '800',
  },
  sub: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  refreshBtn: {
    padding: 4,
  },
  btn: {
    backgroundColor: '#FFCC00',
    borderRadius: 10,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '900',
  },
});

export default AdminYouTubeCard;
