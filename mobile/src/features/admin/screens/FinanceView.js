import React, { useState, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList,
  ActivityIndicator, ScrollView, Alert
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import api from '../../../api/axios';
import { Colors, Typography } from '../../../theme/theme';
import { useTheme } from '../../../theme/ThemeContext';
import { showCustomAlert } from '../../../components/CustomAlert';

// Full currency — used in list cards, modals
const formatCurrency = (val) => `\u20b9${(val || 0).toLocaleString('en-IN')}`;

// Compact currency — used in small tiles to prevent layout collapse
// ₹1.2Cr  ₹5.4L  ₹12.3K  ₹850
const formatCurrencyShort = (val) => {
  const n = val || 0;
  if (n >= 1_00_00_000) return `\u20b9${(n / 1_00_00_000).toFixed(1)}Cr`;
  if (n >= 1_00_000)    return `\u20b9${(n / 1_00_000).toFixed(1)}L`;
  if (n >= 1_000)       return `\u20b9${(n / 1_000).toFixed(1)}K`;
  return `\u20b9${n.toLocaleString('en-IN')}`;
};

const formatDate = (val) => val ? new Date(val).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A';
const formatTime = (val) => val ? new Date(val).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '';

const TABS = [
  { id: 'summary', label: 'Overview', icon: 'view-dashboard-outline' },
  { id: 'incoming', label: 'Incoming', icon: 'arrow-down-circle-outline' },
  { id: 'outgoing', label: 'Outgoing', icon: 'arrow-up-circle-outline' },
  { id: 'pending_refunds', label: 'Refunds', icon: 'cash-refund' },
  { id: 'pending_withdrawals', label: 'Withdrawals', icon: 'bank-transfer-out' },
  { id: 'ledger', label: 'Ledger', icon: 'book-open-outline' },
  { id: 'platform', label: 'Platform', icon: 'wallet-membership' },
  { id: 'audit', label: 'Audit', icon: 'shield-check-outline' },
];

// ── Small info row ──────────────────────────────────────────────────
const InfoRow = ({ icon, label, value, valueColor }) => {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }}>
      <Icon name={icon} size={13} color={colors.textTertiary} />
      <Text style={{ fontSize: 11, fontFamily: 'Outfit-Medium', color: colors.textSecondary }}>{label}</Text>
      <Text style={[{ fontSize: 11, fontFamily: 'Outfit-Bold', color: colors.textPrimary, marginLeft: 'auto' }, valueColor && { color: valueColor }]}>{value}</Text>
    </View>
  );
};

// ── Empty state ────────────────────────────────────────────────────
const EmptyState = ({ icon, message }) => {
  const { colors, isDark } = useTheme();
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingBottom: 40, gap: 10 }}>
      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)', justifyContent: 'center', alignItems: 'center' }}>
        <Icon name={icon} size={32} color={colors.textTertiary} />
      </View>
      <Text style={{ fontSize: 16, fontFamily: 'Outfit-Bold', color: colors.textPrimary }}>No Data Available</Text>
      <Text style={{ fontSize: 12, fontFamily: 'Outfit-Regular', color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 32 }}>{message}</Text>
    </View>
  );
};

const FINANCE_PAGE_LIMIT = 30;

const dedupeFinanceItems = (prev, next) => {
  const seen = new Set(prev.map((item) => String(item?._id || '')));
  const merged = [...prev];
  for (const item of next) {
    const id = item?._id ? String(item._id) : '';
    if (!id || !seen.has(id)) {
      if (id) seen.add(id);
      merged.push(item);
    }
  }
  return merged;
};

const createEmptyMeta = () => ({ page: 1, hasNext: false, total: 0, loadingMore: false });

const FinanceView = () => {
  const { colors, isDark, shadows } = useTheme();
  const styles = React.useMemo(() => createStyles(colors, isDark, shadows), [colors, isDark, shadows]);
  const [activeTab, setActiveTab] = useState('summary');
  const [loading, setLoading] = useState(true);
  const [summaryData, setSummaryData] = useState(null);
  const [incoming, setIncoming] = useState([]);
  const [outgoingRefunds, setOutgoingRefunds] = useState([]);
  const [outgoingWithdrawals, setOutgoingWithdrawals] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [platformLedger, setPlatformLedger] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [processingId, setProcessingId] = useState(null);
  const [pageMeta, setPageMeta] = useState({
    incoming: createEmptyMeta(),
    outgoing_refunds: createEmptyMeta(),
    outgoing_withdrawals: createEmptyMeta(),
    pending_refunds: createEmptyMeta(),
    pending_withdrawals: createEmptyMeta(),
    ledger: createEmptyMeta(),
    platform: createEmptyMeta(),
    audit: createEmptyMeta(),
  });
  const pageMetaRef = useRef(pageMeta);
  pageMetaRef.current = pageMeta;
  const inFlightRef = useRef({});

  const updateMeta = (key, updater) => {
    setPageMeta((prev) => ({
      ...prev,
      [key]: typeof updater === 'function' ? updater(prev[key] || createEmptyMeta()) : { ...prev[key], ...updater },
    }));
  };

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [activeTab])
  );

  const fetchTabEndpoint = async (metaKey, url, setter, pageNum = 1, append = false) => {
    if (append && inFlightRef.current[metaKey]) return;
    inFlightRef.current[metaKey] = true;
    if (append) updateMeta(metaKey, { loadingMore: true });
    try {
      const separator = url.includes('?') ? '&' : '?';
      const res = await api.get(`${url}${separator}page=${pageNum}&limit=${FINANCE_PAGE_LIMIT}`);
      const nextItems = Array.isArray(res.data?.data) ? res.data.data : [];
      const p = res.data?.pagination || res.data?.meta || {};
      setter((prev) => (append ? dedupeFinanceItems(prev, nextItems) : nextItems));
      updateMeta(metaKey, {
        page: Number(p.page || pageNum),
        hasNext: Boolean(p.hasNext),
        total: Number.isFinite(Number(p.total)) ? Number(p.total) : nextItems.length,
        loadingMore: false,
      });
    } finally {
      inFlightRef.current[metaKey] = false;
      updateMeta(metaKey, { loadingMore: false });
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'summary') {
        const res = await api.get('/admin/finance/summary');
        setSummaryData(res.data.data);
      } else if (activeTab === 'incoming') {
        await fetchTabEndpoint('incoming', '/admin/finance/incoming', setIncoming, 1, false);
      } else if (activeTab === 'outgoing') {
        await Promise.all([
          fetchTabEndpoint('outgoing_refunds', '/admin/finance/outgoing/refunds?status=processed', setOutgoingRefunds, 1, false),
          fetchTabEndpoint('outgoing_withdrawals', '/admin/finance/outgoing/withdrawals?status=processed', setOutgoingWithdrawals, 1, false),
        ]);
      } else if (activeTab === 'pending_refunds') {
        await fetchTabEndpoint('pending_refunds', '/admin/finance/outgoing/refunds?status=pending', setOutgoingRefunds, 1, false);
      } else if (activeTab === 'pending_withdrawals') {
        await fetchTabEndpoint('pending_withdrawals', '/admin/finance/outgoing/withdrawals?status=pending', setOutgoingWithdrawals, 1, false);
      } else if (activeTab === 'ledger') {
        await fetchTabEndpoint('ledger', '/admin/finance/transactions', setLedger, 1, false);
      } else if (activeTab === 'platform') {
        await fetchTabEndpoint('platform', '/admin/finance/platform', setPlatformLedger, 1, false);
      } else if (activeTab === 'audit') {
        await fetchTabEndpoint('audit', '/admin/finance/audit', setAuditLogs, 1, false);
      }
    } catch (err) {
      console.log('Finance fetch error', err?.response?.data || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleLoadMore = async (tabKey) => {
    const m = pageMetaRef.current[tabKey];
    if (!m || !m.hasNext || m.loadingMore || inFlightRef.current[tabKey]) return;
    const nextPage = (m.page || 1) + 1;
    try {
      if (tabKey === 'incoming') {
        await fetchTabEndpoint('incoming', '/admin/finance/incoming', setIncoming, nextPage, true);
      } else if (tabKey === 'pending_refunds') {
        await fetchTabEndpoint('pending_refunds', '/admin/finance/outgoing/refunds?status=pending', setOutgoingRefunds, nextPage, true);
      } else if (tabKey === 'pending_withdrawals') {
        await fetchTabEndpoint('pending_withdrawals', '/admin/finance/outgoing/withdrawals?status=pending', setOutgoingWithdrawals, nextPage, true);
      } else if (tabKey === 'ledger') {
        await fetchTabEndpoint('ledger', '/admin/finance/transactions', setLedger, nextPage, true);
      } else if (tabKey === 'platform') {
        await fetchTabEndpoint('platform', '/admin/finance/platform', setPlatformLedger, nextPage, true);
      } else if (tabKey === 'audit') {
        await fetchTabEndpoint('audit', '/admin/finance/audit', setAuditLogs, nextPage, true);
      }
    } catch (err) {
      console.log(`Finance loadMore error (${tabKey})`, err?.message);
    }
  };

  const handleLoadMoreOutgoing = async () => {
    const rm = pageMetaRef.current.outgoing_refunds;
    const wm = pageMetaRef.current.outgoing_withdrawals;
    const tasks = [];
    if (rm?.hasNext && !rm.loadingMore && !inFlightRef.current.outgoing_refunds) {
      tasks.push(fetchTabEndpoint('outgoing_refunds', '/admin/finance/outgoing/refunds?status=processed', setOutgoingRefunds, (rm.page || 1) + 1, true));
    }
    if (wm?.hasNext && !wm.loadingMore && !inFlightRef.current.outgoing_withdrawals) {
      tasks.push(fetchTabEndpoint('outgoing_withdrawals', '/admin/finance/outgoing/withdrawals?status=processed', setOutgoingWithdrawals, (wm.page || 1) + 1, true));
    }
    if (tasks.length > 0) await Promise.allSettled(tasks);
  };

  const renderFinanceFooter = (metaKey, count) => {
    if (metaKey === 'outgoing') {
      const rm = pageMeta.outgoing_refunds;
      const wm = pageMeta.outgoing_withdrawals;
      const isLoadingMore = rm?.loadingMore || wm?.loadingMore;
      const hasMore = rm?.hasNext || wm?.hasNext;
      const combinedTotal = (rm?.total || 0) + (wm?.total || 0);
      if (isLoadingMore) {
        return (
          <View style={styles.paginationFooter}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={styles.paginationFooterText}>Loading more records...</Text>
          </View>
        );
      }
      if (count > 0 && combinedTotal > 0) {
        return (
          <View style={styles.paginationFooter}>
            <Text style={styles.paginationFooterText}>
              Showing {count} of {combinedTotal} {hasMore ? '• Scroll for more' : '• All loaded'}
            </Text>
          </View>
        );
      }
      return null;
    }

    const m = pageMeta[metaKey];
    if (!m) return null;
    if (m.loadingMore) {
      return (
        <View style={styles.paginationFooter}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.paginationFooterText}>Loading more records...</Text>
        </View>
      );
    }
    if (count > 0 && m.total > 0) {
      return (
        <View style={styles.paginationFooter}>
          <Text style={styles.paginationFooterText}>
            Showing {count} of {m.total} {m.hasNext ? '• Scroll for more' : '• All loaded'}
          </Text>
        </View>
      );
    }
    return null;
  };

  const handleProcessRefund = (id, amount, userName) => {
    showCustomAlert(
      'Process Refund',
      `Are you sure you want to refund ${formatCurrency(amount)} to ${userName || 'this user'}? This will trigger a Razorpay refund.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Process Refund', style: 'destructive',
          onPress: async () => {
            setProcessingId(id);
            try {
              await api.post(`/admin/refunds/${id}/process`);
              fetchData();
            } catch (err) {
              showCustomAlert('Error', err?.response?.data?.message || 'Failed to process refund');
            } finally {
              setProcessingId(null);
            }
          }
        }
      ]
    );
  };

  const handleProcessWithdrawal = (id, amount, name, status) => {
    const action = status === 'processed' ? 'approve' : 'reject';
    showCustomAlert(
      `${action === 'approve' ? 'Approve' : 'Reject'} Withdrawal`,
      `Are you sure you want to ${action} the withdrawal of ${formatCurrency(amount)} for ${name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: action === 'approve' ? 'Approve' : 'Reject',
          style: action === 'approve' ? 'default' : 'destructive',
          onPress: async () => {
            setProcessingId(id);
            try {
              await api.put(`/admin/settlements/${id}/process`, { status, transactionRef: `ADMIN_FINANCE_${Date.now()}` });
              fetchData();
            } catch (err) {
              showCustomAlert('Error', err?.response?.data?.message || 'Failed to update withdrawal');
            } finally {
              setProcessingId(null);
            }
          }
        }
      ]
    );
  };

  // ── Tab Bar ────────────────────────────────────────────────────────
  const renderTabBar = () => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabBar}
      contentContainerStyle={styles.tabBarContent}
    >
      {TABS.map(tab => {
        const isActive = activeTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tab, isActive && styles.tabActive]}
            onPress={() => setActiveTab(tab.id)}
          >
            <Icon name={tab.icon} size={16} color={isActive ? Colors.primary : Colors.textTertiary} />
            <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  // ── Summary ────────────────────────────────────────────
  const renderSummary = () => {
    if (!summaryData) return <EmptyState icon="chart-line" message="Could not load summary data." />;
    const d = summaryData;

    const platformTiles = [
      { label: "Today",  value: d.todayPlatformRevenue,  icon: 'weather-sunny' },
      { label: "Week",   value: d.weekPlatformRevenue,   icon: 'calendar-week' },
      { label: "Month",  value: d.monthPlatformRevenue,  icon: 'calendar-month-outline' },
      { label: "Year",   value: d.yearPlatformRevenue,   icon: 'calendar-blank-outline' },
    ];

    const revenueTiles = [
      { label: "Today",  value: d.todayCollection,  icon: 'weather-sunny' },
      { label: "Week",   value: d.weekCollection,   icon: 'calendar-week' },
      { label: "Month",  value: d.monthCollection,  icon: 'calendar-month-outline' },
      { label: "Year",   value: d.yearCollection,   icon: 'calendar-blank-outline' },
    ];

    return (
      <ScrollView contentContainerStyle={styles.summaryContent}>

        {/* ── Platform Revenue Section ──────────────────────────────── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconWrap}>
              <Icon name="wallet-membership" size={16} color={Colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Platform Revenue</Text>
              <Text style={styles.sectionSub}>Platform commission earned</Text>
            </View>
            <View style={styles.sectionTotal}>
              <Text style={styles.sectionTotalLabel}>All-time</Text>
              <Text style={styles.sectionTotalValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatCurrencyShort(d.totalPlatformRevenue)}</Text>
            </View>
          </View>

          <View style={styles.tilesRow}>
            {platformTiles.map((t, i) => (
              <View key={i} style={[styles.tile, i === 0 && styles.tileHighlight]}>
                <Icon name={t.icon} size={13} color={i === 0 ? Colors.primary : Colors.textTertiary} />
                <Text
                  style={[styles.tileValue, i === 0 && styles.tileValueHighlight]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatCurrencyShort(t.value)}
                </Text>
                <Text style={[styles.tileLabel, i === 0 && { color: Colors.primary }]}>{t.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── Total Revenue Section ─────────────────────────────────── */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <View style={[styles.sectionIconWrap, { backgroundColor: 'rgba(46,213,115,0.12)' }]}>
              <Icon name="trending-up" size={16} color={Colors.success} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Total Revenue</Text>
              <Text style={styles.sectionSub}>Gross collections</Text>
            </View>
            <View style={styles.sectionTotal}>
              <Text style={styles.sectionTotalLabel}>All-time</Text>
              <Text style={[styles.sectionTotalValue, { color: Colors.success }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatCurrencyShort(d.totalIncoming)}</Text>
            </View>
          </View>

          <View style={styles.tilesRow}>
            {revenueTiles.map((t, i) => (
              <View key={i} style={[styles.tile, i === 0 && styles.tileHighlightGreen]}>
                <Icon name={t.icon} size={13} color={i === 0 ? Colors.success : Colors.textTertiary} />
                <Text
                  style={[styles.tileValue, i === 0 && { color: Colors.success }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatCurrencyShort(t.value)}
                </Text>
                <Text style={[styles.tileLabel, i === 0 && { color: Colors.success }]}>{t.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── Cashflow Strip ────────────────────────────────────────── */}
        <View style={styles.cashflowStrip}>
          <View style={styles.cashflowItem}>
            <Icon name="arrow-down-circle" size={18} color={Colors.success} />
            <View style={{ flex: 1 }}>
              <Text
                style={styles.cashflowValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {formatCurrencyShort(d.totalIncoming)}
              </Text>
              <Text style={styles.cashflowLabel}>Total Incoming</Text>
            </View>
          </View>
          <View style={styles.cashflowDivider} />
          <View style={styles.cashflowItem}>
            <Icon name="arrow-up-circle" size={18} color={Colors.error} />
            <View>
              <Text style={[styles.cashflowValue, { color: Colors.error }]}>{formatCurrency(d.totalOutgoing)}</Text>
              <Text style={styles.cashflowLabel}>Total Outgoing</Text>
            </View>
          </View>
        </View>

      </ScrollView>
    );
  };

  // ── Incoming payments ────────────────────────────────────────────
  const renderIncomingItem = ({ item }) => {
    const isProUnlock = item.sourceType === 'pro_unlock';
    return (
      <View style={[styles.card, styles.cardGreenAccent, isProUnlock && { borderLeftColor: '#F59E0B' }]}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, isProUnlock && { backgroundColor: 'rgba(245, 158, 11, 0.14)' }]}>
            <Icon name={isProUnlock ? 'crown' : 'arrow-down-circle'} size={18} color={isProUnlock ? '#F59E0B' : Colors.success} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              {isProUnlock ? (item.planLabel || 'Pro Unlock') : (item.booking?.bookingRef || 'Direct Payment')}
            </Text>
            <Text style={styles.cardSubtitle}>{formatDate(item.createdAt)} · {formatTime(item.createdAt)}</Text>
          </View>
          <Text style={[styles.cardAmount, { color: Colors.success }]}>+{formatCurrency(item.amount)}</Text>
        </View>
        <View style={styles.divider} />
        <InfoRow icon="account-outline" label="User" value={item.user?.name || 'Unknown'} />
        {isProUnlock ? (
          <>
            <InfoRow icon="tag-outline" label="Plan" value={item.description || item.planLabel || 'Pro Unlock'} />
            <InfoRow icon="identifier" label="Payment ID" value={item.reference || 'N/A'} />
          </>
        ) : (
          <InfoRow icon="store-outline" label="Turf" value={item.booking?.turf?.name || item.owner?.businessName || 'N/A'} />
        )}
        <InfoRow icon="credit-card-outline" label="Method" value={item.method || 'Online'} />
      </View>
    );
  };

  // ── Platform Revenue Row ──────────────────────────────────────────
  const renderPlatformItem = ({ item }) => {
    const isProUnlock = item.type === 'pro_unlock';
    const isCommission = item.type === 'booking_commission';
    const title = isProUnlock
      ? (item.planLabel || 'Gold / Fan Unlock')
      : (isCommission ? 'Booking Commission' : 'Cancellation Platform Fee');
    const iconName = isProUnlock ? 'crown' : (isCommission ? 'cash-multiple' : 'cash-refund');
    const iconBg = isProUnlock
      ? 'rgba(245, 158, 11, 0.14)'
      : (isCommission ? 'rgba(255, 212, 0, 0.1)' : 'rgba(46, 213, 115, 0.1)');
    const iconColor = isProUnlock ? '#F59E0B' : (isCommission ? Colors.primary : Colors.success);

    return (
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, { backgroundColor: iconBg }]}>
            <Icon name={iconName} size={18} color={iconColor} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>
            <Text style={styles.cardSubtitle}>Ref: {item.bookingRef || 'N/A'} · {formatDate(item.createdAt)}</Text>
          </View>
          <Text style={[styles.cardAmount, { color: Colors.success }]}>+{formatCurrency(item.amount)}</Text>
        </View>
        <View style={styles.divider} />
        <InfoRow icon="account-outline" label="Customer" value={item.customerName || 'Unknown'} />
      </View>
    );
  };

  // ── Outgoing (combined) ────────────────────────────────────────────
  const renderOutgoingItem = ({ item }) => {
    const isRefund = !!item.refundAmount;
    const amount = isRefund ? item.refundAmount : item.amount;
    const title = isRefund
      ? (item.booking?.bookingRef || 'Refund')
      : (item.owner?.businessName || item.user?.name || 'Withdrawal');
    const sub = isRefund ? 'Customer Refund' : 'Owner Withdrawal';

    return (
      <View style={[styles.card, styles.cardRedAccent]}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, { backgroundColor: Colors.errorLight }]}>
            <Icon name={isRefund ? 'cash-refund' : 'bank-transfer-out'} size={18} color={Colors.error} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>{title}</Text>
            <Text style={styles.cardSubtitle}>{sub} · {formatDate(item.processedAt || item.createdAt)}</Text>
          </View>
          <Text style={[styles.cardAmount, { color: Colors.error }]}>-{formatCurrency(amount)}</Text>
        </View>
        <View style={styles.divider} />
        <InfoRow icon="shield-check-outline" label="Status" value={item.status} valueColor={Colors.success} />
      </View>
    );
  };

  // ── Pending Refund ────────────────────────────────────────────────
  const renderPendingRefund = ({ item }) => {
    const isProcessing = processingId === item._id;
    return (
      <View style={[styles.card, styles.cardOrangeAccent]}>
        <View style={styles.pendingBadge}>
          <Text style={styles.pendingBadgeText}>PENDING REFUND</Text>
        </View>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, { backgroundColor: Colors.warningLight }]}>
            <Icon name="cash-refund" size={18} color={Colors.warning} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>
              Booking: {item.booking?.bookingRef || 'N/A'}
            </Text>
            <Text style={styles.cardSubtitle}>{formatDate(item.createdAt)}</Text>
          </View>
          <Text style={[styles.cardAmount, { color: Colors.warning }]}>{formatCurrency(item.refundAmount)}</Text>
        </View>
        <View style={styles.divider} />
        <InfoRow icon="account-outline" label="Customer" value={item.user?.name || 'Unknown'} />
        <InfoRow icon="identifier" label="Razorpay ID" value={item.razorpayPaymentId || 'N/A'} />
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: Colors.success }, isProcessing && styles.actionBtnDisabled]}
          onPress={() => handleProcessRefund(item._id, item.refundAmount, item.user?.name)}
          disabled={isProcessing}
        >
          {isProcessing
            ? <ActivityIndicator size="small" color="#000" />
            : <>
                <Icon name="check-circle-outline" size={16} color="#000" />
                <Text style={styles.actionBtnText}>Process Refund · {formatCurrency(item.refundAmount)}</Text>
              </>
          }
        </TouchableOpacity>
      </View>
    );
  };

  // ── Pending Withdrawal ────────────────────────────────────────────
  const renderPendingWithdrawal = ({ item }) => {
    const isProcessing = processingId === item._id;
    const name = item.owner?.businessName || item.user?.name || 'Unknown';
    const bank = item.bankDetailsSnapshot || item.owner?.bankDetails || item.user?.bankDetails || {};
    return (
      <View style={[styles.card, styles.cardOrangeAccent]}>
        <View style={styles.pendingBadge}>
          <Text style={styles.pendingBadgeText}>PENDING WITHDRAWAL</Text>
        </View>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, { backgroundColor: Colors.warningLight }]}>
            <Icon name="bank-transfer-out" size={18} color={Colors.warning} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle} numberOfLines={1}>{name}</Text>
            <Text style={styles.cardSubtitle}>{formatDate(item.requestedAt || item.createdAt)}</Text>
          </View>
          <Text style={[styles.cardAmount, { color: Colors.warning }]}>{formatCurrency(item.amount)}</Text>
        </View>
        <View style={styles.divider} />
        {bank.accountHolder ? <InfoRow icon="account-circle-outline" label="Holder" value={bank.accountHolder} /> : null}
        <InfoRow icon="bank-outline" label="Bank" value={bank.bankName || 'N/A'} />
        <InfoRow icon="card-account-details-outline" label="Account" value={bank.accountNumber || 'N/A'} />
        {bank.ifsc ? <InfoRow icon="barcode-scan" label="IFSC" value={bank.ifsc} /> : null}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { flex: 1, backgroundColor: Colors.success }, isProcessing && styles.actionBtnDisabled]}
            onPress={() => handleProcessWithdrawal(item._id, item.amount, name, 'processed')}
            disabled={isProcessing}
          >
            {isProcessing ? <ActivityIndicator size="small" color="#000" /> :
              <><Icon name="check-circle-outline" size={15} color="#000" /><Text style={styles.actionBtnText}>Approve</Text></>
            }
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { flex: 1, backgroundColor: Colors.errorLight, borderWidth: 1, borderColor: Colors.error }, isProcessing && styles.actionBtnDisabled]}
            onPress={() => handleProcessWithdrawal(item._id, item.amount, name, 'rejected')}
            disabled={isProcessing}
          >
            <Icon name="close-circle-outline" size={15} color={Colors.error} />
            <Text style={[styles.actionBtnText, { color: Colors.error }]}>Reject</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // ── Ledger Transaction ────────────────────────────────────────────
  const renderTransactionItem = ({ item }) => {
    const isIn = item.direction === 'incoming';
    return (
      <View style={styles.ledgerRow}>
        <View style={[styles.ledgerDot, { backgroundColor: isIn ? Colors.success : Colors.error }]} />
        <View style={{ flex: 1 }}>
          <Text style={styles.ledgerTitle}>{(item.category || '').replace(/_/g, ' ')}</Text>
          <Text style={styles.ledgerSub}>{item.user?.name || item.description || 'N/A'}</Text>
          <Text style={styles.cardSubtitle}>{formatDate(item.createdAt)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.ledgerAmount, { color: isIn ? Colors.success : Colors.error }]}>
            {isIn ? '+' : '-'}{formatCurrency(item.amount)}
          </Text>
          <View style={[styles.statusPill, { backgroundColor: Colors.surface }]}>
            <Text style={[styles.statusPillText, { color: item.status === 'completed' ? Colors.success : Colors.warning }]}>
              {item.status}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  // ── Audit Log ────────────────────────────────────────────────────
  const renderAuditLog = ({ item }) => {
    const isProUnlock = item.action === 'pro_unlock_payment';
    const actionIcon = isProUnlock
      ? 'crown'
      : (item.action?.includes('refund') ? 'cash-refund' : 'bank-transfer-out');
    const iconBg = isProUnlock ? 'rgba(245, 158, 11, 0.14)' : Colors.infoLight;
    const iconColor = isProUnlock ? '#F59E0B' : Colors.info;
    return (
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <View style={[styles.cardIconWrap, { backgroundColor: iconBg }]}>
            <Icon name={actionIcon} size={16} color={iconColor} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{(item.action || '').replace(/_/g, ' ').toUpperCase()}</Text>
            <Text style={styles.cardSubtitle}>{formatDate(item.createdAt)} · {formatTime(item.createdAt)}</Text>
          </View>
          <View style={styles.statusPill}>
            <Text style={styles.statusPillText}>{item.newStatus}</Text>
          </View>
        </View>
        <View style={styles.divider} />
        <InfoRow icon="shield-account-outline" label="Actor" value={item.adminId?.name || 'System'} />
        <InfoRow icon="swap-horizontal" label="Change" value={`${item.previousStatus || '?'} → ${item.newStatus || '?'}`} />
        {isProUnlock && item.details?.userName ? (
          <InfoRow icon="account-outline" label="Customer" value={item.details.userName} />
        ) : null}
        {isProUnlock && item.details?.planLabel ? (
          <InfoRow icon="tag-outline" label="Plan" value={`${item.details.planLabel} (${formatCurrency(item.details.amount)})`} />
        ) : null}
        {isProUnlock && item.details?.paymentId ? (
          <InfoRow icon="identifier" label="Payment ID" value={item.details.paymentId} />
        ) : null}
        {item.bookingId?.bookingRef && <InfoRow icon="ticket-outline" label="Booking" value={item.bookingId.bookingRef} />}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {renderTabBar()}

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.loadingText}>Loading financial data…</Text>
        </View>
      ) : (
        <>
          {activeTab === 'summary' && renderSummary()}

          {activeTab === 'ledger' && (
            <FlatList
              data={ledger}
              renderItem={renderTransactionItem}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('ledger')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('ledger', ledger.length)}
              ListEmptyComponent={<EmptyState icon="book-open-outline" message="No transactions in the ledger yet." />}
            />
          )}

          {activeTab === 'platform' && (
            <FlatList
              data={platformLedger}
              renderItem={renderPlatformItem}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('platform')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('platform', platformLedger.length)}
              ListEmptyComponent={<EmptyState icon="wallet-membership" message="No platform revenue recorded yet." />}
            />
          )}

          {activeTab === 'audit' && (
            <FlatList
              data={auditLogs}
              renderItem={renderAuditLog}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('audit')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('audit', auditLogs.length)}
              ListEmptyComponent={<EmptyState icon="shield-check-outline" message="No audit logs recorded yet." />}
            />
          )}

          {activeTab === 'pending_refunds' && (
            <FlatList
              data={outgoingRefunds}
              renderItem={renderPendingRefund}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('pending_refunds')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('pending_refunds', outgoingRefunds.length)}
              ListEmptyComponent={<EmptyState icon="cash-refund" message="All caught up! No pending refunds." />}
            />
          )}

          {activeTab === 'pending_withdrawals' && (
            <FlatList
              data={outgoingWithdrawals}
              renderItem={renderPendingWithdrawal}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('pending_withdrawals')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('pending_withdrawals', outgoingWithdrawals.length)}
              ListEmptyComponent={<EmptyState icon="bank-transfer-out" message="No pending withdrawal requests." />}
            />
          )}

          {activeTab === 'incoming' && (
            <FlatList
              data={incoming}
              renderItem={renderIncomingItem}
              keyExtractor={item => item._id}
              contentContainerStyle={styles.list}
              onEndReached={() => handleLoadMore('incoming')}
              onEndReachedThreshold={0.4}
              ListFooterComponent={renderFinanceFooter('incoming', incoming.length)}
              ListEmptyComponent={<EmptyState icon="arrow-down-circle-outline" message="No incoming payments recorded." />}
            />
          )}

          {activeTab === 'outgoing' && (() => {
            const combinedOutgoing = [...outgoingRefunds, ...outgoingWithdrawals].sort(
              (a, b) => new Date(b.processedAt || b.createdAt) - new Date(a.processedAt || a.createdAt)
            );
            return (
              <FlatList
                data={combinedOutgoing}
                renderItem={renderOutgoingItem}
                keyExtractor={item => item._id}
                contentContainerStyle={styles.list}
                onEndReached={handleLoadMoreOutgoing}
                onEndReachedThreshold={0.4}
                ListFooterComponent={renderFinanceFooter('outgoing', combinedOutgoing.length)}
                ListEmptyComponent={<EmptyState icon="arrow-up-circle-outline" message="No outgoing payments found." />}
              />
            );
          })()}
        </>
      )}

      {!!processingId && (
        <View style={styles.overlayLoader}>
          <ActivityIndicator size="large" color={Colors.primary} />
          <Text style={styles.overlayText}>Processing transaction...</Text>
        </View>
      )}
    </View>
  );
};

const createStyles = (colors, isDark, shadows) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  // ── Tab bar ──────────────────────────────────────────────────────
  tabBar: {
    maxHeight: 56, minHeight: 56,
    borderBottomWidth: 1, borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabBarContent: {
    paddingHorizontal: 12, gap: 8, alignItems: 'center',
  },
  tab: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 12, paddingHorizontal: 16,
    borderBottomWidth: 3, borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: isDark ? '#FFD400' : colors.primaryDark,
  },
  tabLabel: {
    fontSize: 13, fontFamily: 'Outfit-Bold', color: colors.textTertiary,
  },
  tabLabelActive: {
    color: isDark ? '#FFD400' : colors.primaryDark,
  },

  // ── Loading ──────────────────────────────────────────────────────
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { color: colors.textSecondary, fontSize: 14, fontFamily: 'Outfit-Regular' },

  // ── Summary ──────────────────────────────────────────────────────
  summaryContent: { padding: 16, gap: 14, paddingBottom: 32 },

  // Section block (wraps header + tiles)
  sectionBlock: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sectionIconWrap: {
    width: 34, height: 34, borderRadius: 10,
    backgroundColor: isDark ? 'rgba(255,204,0,0.12)' : 'rgba(212,160,0,0.12)',
    justifyContent: 'center', alignItems: 'center',
  },
  sectionTitle: { fontSize: 14, fontFamily: 'Outfit-Bold', color: colors.textPrimary },
  sectionSub: { fontSize: 11, fontFamily: 'Outfit-Regular', color: colors.textTertiary, marginTop: 1 },
  sectionTotal: { alignItems: 'flex-end' },
  sectionTotalLabel: { fontSize: 9, fontFamily: 'Outfit-Bold', color: colors.textTertiary, textTransform: 'uppercase', letterSpacing: 0.5 },
  sectionTotalValue: { fontSize: 15, fontFamily: 'Outfit-ExtraBold', color: isDark ? '#FFD400' : colors.primaryDark, marginTop: 2 },

  // 4-tile row inside a section
  tilesRow: { flexDirection: 'row' },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 14,
    gap: 4,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  tileHighlight: {
    backgroundColor: isDark ? 'rgba(255,204,0,0.06)' : 'rgba(212,160,0,0.06)',
  },
  tileHighlightGreen: {
    backgroundColor: 'rgba(46,213,115,0.06)',
  },
  tileValue: {
    fontSize: 13,
    fontFamily: 'Outfit-ExtraBold',
    color: colors.textPrimary,
  },
  tileValueHighlight: { color: isDark ? '#FFD400' : colors.primaryDark },
  tileLabel: {
    fontSize: 9,
    fontFamily: 'Outfit-Bold',
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },

  // Cashflow strip
  cashflowStrip: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cashflowItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
  },
  cashflowDivider: { width: 1, backgroundColor: colors.border },
  cashflowValue: {
    fontSize: 14,
    fontFamily: 'Outfit-ExtraBold',
    color: '#2ED573',
  },
  cashflowLabel: {
    fontSize: 10,
    fontFamily: 'Outfit-Medium',
    color: colors.textTertiary,
    marginTop: 2,
  },


  // ── List / Cards ─────────────────────────────────────────────────
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardGreenAccent: { borderLeftWidth: 3, borderLeftColor: '#2ED573' },
  cardRedAccent: { borderLeftWidth: 3, borderLeftColor: '#FF4757' },
  cardOrangeAccent: { borderLeftWidth: 3, borderLeftColor: '#FF9800' },

  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardIconWrap: {
    width: 38, height: 38, borderRadius: 10,
    backgroundColor: 'rgba(46,213,115,0.12)',
    justifyContent: 'center', alignItems: 'center',
  },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontFamily: 'Outfit-Bold', flex: 1 },
  cardSubtitle: { color: colors.textTertiary, fontSize: 11, fontFamily: 'Outfit-Regular', marginTop: 2 },
  cardAmount: { fontSize: 16, fontFamily: 'Outfit-ExtraBold' },

  divider: { height: 1, backgroundColor: colors.border, marginVertical: 12 },

  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  infoLabel: { color: colors.textTertiary, fontSize: 12, fontFamily: 'Outfit-Regular', width: 70 },
  infoValue: { color: colors.textSecondary, fontSize: 12, fontFamily: 'Outfit-Medium', flex: 1 },

  pendingBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,152,0,0.12)',
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 6, marginBottom: 12,
  },
  pendingBadgeText: { color: '#FF9800', fontSize: 9, fontFamily: 'Outfit-Bold', letterSpacing: 0.8 },

  actionBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: 11, borderRadius: 10,
    marginTop: 12,
  },
  actionBtnDisabled: { opacity: 0.5 },
  actionBtnText: { color: colors.background, fontSize: 13, fontFamily: 'Outfit-Bold' },
  actionRow: { flexDirection: 'row', gap: 10 },

  // ── Ledger rows ──────────────────────────────────────────────────
  ledgerRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 12, padding: 14,
    borderWidth: 1, borderColor: colors.border,
  },
  ledgerDot: { width: 8, height: 8, borderRadius: 4 },
  ledgerTitle: { color: colors.textPrimary, fontSize: 13, fontFamily: 'Outfit-Bold', textTransform: 'capitalize' },
  ledgerSub: { color: colors.textSecondary, fontSize: 12, fontFamily: 'Outfit-Regular', marginTop: 1 },
  ledgerAmount: { fontSize: 15, fontFamily: 'Outfit-ExtraBold' },

  statusPill: {
    backgroundColor: colors.surfaceVariant,
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: 6, borderWidth: 1, borderColor: colors.border,
    marginTop: 4,
  },
  statusPillText: {
    color: '#2ED573', fontSize: 10,
    fontFamily: 'Outfit-Bold', textTransform: 'capitalize',
  },

  // ── Empty state ──────────────────────────────────────────────────
  emptyContainer: { flex: 1, alignItems: 'center', paddingTop: 60, gap: 12 },
  emptyIconRing: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
    justifyContent: 'center', alignItems: 'center',
  },
  emptyTitle: { color: colors.textPrimary, fontSize: 16, fontFamily: 'Outfit-Bold' },
  emptyText: { color: colors.textTertiary, fontSize: 13, fontFamily: 'Outfit-Regular', textAlign: 'center', paddingHorizontal: 32 },

  overlayLoader: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
    gap: 12
  },
  overlayText: {
    color: '#ffffff',
    fontSize: 15,
    fontFamily: 'Outfit-Bold',
  },
  paginationFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  paginationFooterText: {
    color: colors.textTertiary,
    fontSize: 12,
    fontFamily: 'Outfit-Medium',
  },
});

export default FinanceView;
