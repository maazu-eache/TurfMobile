import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme, Typography } from '../../../theme/theme';
import api from '../../../api/axios';
import { showCustomAlert } from '../../../components/CustomAlert';

const formatLocation = (item) => {
  const parts = [];
  if (item?.groundName || item?.venue) parts.push(item.groundName || item.venue);
  if (item?.city) parts.push(item.city);
  if (item?.country) parts.push(item.country);
  return parts.length > 0 ? parts.join(' • ') : 'Location not set';
};

const getStatusColor = (status) => {
  const s = String(status || '').toLowerCase();
  if (['in_progress', 'ongoing', 'live'].includes(s)) return '#EF4444';
  if (['completed'].includes(s)) return '#22C55E';
  if (['abandoned', 'cancelled'].includes(s)) return '#94A3B8';
  return '#FFCC00';
};

const AdminMatchesTournamentsCard = () => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [tab, setTab] = useState('matches'); // 'matches' | 'tournaments'
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(false);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setQuery(search.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const endpoint = tab === 'matches' ? '/admin/matches' : '/admin/tournaments';
      const res = await api.get(endpoint, {
        params: { page, limit: 15, ...(query ? { search: query } : {}) },
      });
      const data = res?.data?.data || {};
      setItems(Array.isArray(data.items) ? data.items : []);
      setPagination(data.pagination || { page: 1, pages: 1, total: 0 });
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [tab, page, query]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = (item) => {
    const label =
      tab === 'matches'
        ? `${item?.teamA?.name || 'Team A'} vs ${item?.teamB?.name || 'Team B'}`
        : item?.name || 'Tournament';

    showCustomAlert(
      `Delete ${tab === 'matches' ? 'Match' : 'Tournament'}?`,
      `Are you sure you want to permanently delete "${label}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const endpoint =
                tab === 'matches'
                  ? `/admin/matches/${item._id}`
                  : `/admin/tournaments/${item._id}`;
              await api.delete(endpoint);
              loadData();
            } catch (err) {
              showCustomAlert('Error', err?.response?.data?.message || 'Delete failed.');
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Matches &amp; Tournaments</Text>
        <Text style={styles.countBadge}>{pagination.total} total</Text>
      </View>

      {/* Tabs */}
      <View style={styles.tabsRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'matches' && styles.tabBtnActive]}
          onPress={() => {
            setTab('matches');
            setPage(1);
          }}
        >
          <Text style={[styles.tabText, tab === 'matches' && styles.tabTextActive]}>Matches</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'tournaments' && styles.tabBtnActive]}
          onPress={() => {
            setTab('tournaments');
            setPage(1);
          }}
        >
          <Text style={[styles.tabText, tab === 'tournaments' && styles.tabTextActive]}>Tournaments</Text>
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <Icon name="magnify" size={18} color={colors.textTertiary} />
        <TextInput
          style={styles.searchInput}
          placeholder={`Search ${tab} by name, team, city or country...`}
          placeholderTextColor={colors.textTertiary}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch('')}>
            <Icon name="close-circle" size={17} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>

      {/* List */}
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
      ) : items.length === 0 ? (
        <Text style={styles.emptyText}>No {tab} found.</Text>
      ) : (
        <View style={styles.list}>
          {items.map((item) => {
            const titleText =
              tab === 'matches'
                ? `${item?.teamA?.name || 'Team A'} vs ${item?.teamB?.name || 'Team B'}`
                : item?.name || 'Unnamed Tournament';
            const statusColor = getStatusColor(item?.status);

            return (
              <View key={item._id} style={styles.row}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {titleText}
                  </Text>
                  <View style={styles.metaRow}>
                    <Icon name="map-marker-outline" size={13} color={colors.textTertiary} />
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {formatLocation(item)}
                    </Text>
                  </View>
                  <View style={styles.statusRow}>
                    <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                    <Text style={[styles.statusText, { color: statusColor }]}>
                      {String(item?.status || 'scheduled').replace(/_/g, ' ').toUpperCase()}
                    </Text>
                    {tab === 'tournaments' && (
                      <Text style={styles.teamsMeta}> • {item.teamCount || 0} teams</Text>
                    )}
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => handleDelete(item)}
                  activeOpacity={0.75}
                >
                  <Icon name="trash-can-outline" size={18} color="#EF4444" />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}

      {/* Pagination */}
      {pagination.pages > 1 && (
        <View style={styles.paginationRow}>
          <TouchableOpacity
            style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
            disabled={page <= 1}
            onPress={() => setPage((p) => Math.max(1, p - 1))}
          >
            <Icon name="chevron-left" size={18} color={page <= 1 ? colors.textTertiary : colors.textPrimary} />
            <Text style={[styles.pageBtnText, page <= 1 && { color: colors.textTertiary }]}>Prev</Text>
          </TouchableOpacity>

          <Text style={styles.pageInfo}>
            Page {pagination.page} of {pagination.pages}
          </Text>

          <TouchableOpacity
            style={[styles.pageBtn, page >= pagination.pages && styles.pageBtnDisabled]}
            disabled={page >= pagination.pages}
            onPress={() => setPage((p) => Math.min(pagination.pages, p + 1))}
          >
            <Text style={[styles.pageBtnText, page >= pagination.pages && { color: colors.textTertiary }]}>Next</Text>
            <Icon name="chevron-right" size={18} color={page >= pagination.pages ? colors.textTertiary : colors.textPrimary} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    card: {
      marginHorizontal: 16,
      marginTop: 14,
      marginBottom: 20,
      padding: 14,
      borderRadius: 16,
      backgroundColor: colors.card || colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 16,
      fontFamily: Typography.fontFamily.bold,
    },
    countBadge: {
      color: colors.primary,
      fontSize: 11,
      fontFamily: Typography.fontFamily.bold,
    },
    tabsRow: {
      flexDirection: 'row',
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : colors.surfaceVariant || '#F1F5F9',
      borderRadius: 10,
      padding: 3,
      marginBottom: 10,
      gap: 4,
    },
    tabBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 8,
      alignItems: 'center',
    },
    tabBtnActive: {
      backgroundColor: colors.primary,
    },
    tabText: {
      color: colors.textSecondary,
      fontSize: 12.5,
      fontFamily: Typography.fontFamily.semiBold,
    },
    tabTextActive: {
      color: '#000000',
      fontFamily: Typography.fontFamily.bold,
    },
    searchWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 40,
      borderRadius: 10,
      paddingHorizontal: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 8,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: 13,
      paddingVertical: 0,
    },
    emptyText: {
      color: colors.textTertiary,
      textAlign: 'center',
      paddingVertical: 18,
      fontSize: 13,
    },
    list: {
      gap: 8,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 11,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rowTitle: {
      color: colors.textPrimary,
      fontSize: 13.5,
      fontFamily: Typography.fontFamily.bold,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      marginTop: 3,
    },
    rowSub: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: 11.5,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 4,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      marginRight: 5,
    },
    statusText: {
      fontSize: 10,
      fontFamily: Typography.fontFamily.bold,
      letterSpacing: 0.4,
    },
    teamsMeta: {
      color: colors.textTertiary,
      fontSize: 10.5,
    },
    deleteBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(239,68,68,0.12)',
      borderWidth: 1,
      borderColor: 'rgba(239,68,68,0.3)',
    },
    paginationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 12,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    pageBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    pageBtnDisabled: {
      opacity: 0.45,
    },
    pageBtnText: {
      color: colors.textPrimary,
      fontSize: 12,
      fontFamily: Typography.fontFamily.bold,
    },
    pageInfo: {
      color: colors.textSecondary,
      fontSize: 12,
      fontFamily: Typography.fontFamily.semiBold,
    },
  });

export default AdminMatchesTournamentsCard;
