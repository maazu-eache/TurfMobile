import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity
} from 'react-native';
import AppLoader from '../../../components/AppLoader';
import Svg, { Polyline, Line, Circle } from 'react-native-svg';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme/ThemeContext';
import api from '../../../api/axios';
import socketService from '../../../services/socketService';

const AIMatchCentreView = ({ matchId, teamAName = 'Team A', teamBName = 'Team B', teamAPlayers = [], teamBPlayers = [] }) => {
  const { colors, isDark } = useTheme();
  const [intelligence, setIntelligence] = useState(null);
  const [matchups, setMatchups] = useState(null);
  const [supportCounts, setSupportCounts] = useState({});
  const [mySupportedPlayerId, setMySupportedPlayerId] = useState(null);
  const [supportLoading, setSupportLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Post-Match Summary
  const [postMatchSummary, setPostMatchSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const loadData = useCallback(async () => {
    if (!matchId) return;
    setLoading(true);
    setError(null);
    try {
      const [intRes, mRes, sRes] = await Promise.allSettled([
        api.get(`/matches/${matchId}/ai/intelligence`),
        api.get(`/matches/${matchId}/ai/matchups`),
        api.get(`/matches/${matchId}/ai/support`),
      ]);
      if (intRes.status === 'fulfilled') {
        setIntelligence(intRes.value.data?.data || intRes.value.data);
      }
      if (mRes.status === 'fulfilled') {
        setMatchups(mRes.value.data?.data || mRes.value.data);
      }
      if (sRes.status === 'fulfilled') {
        const sData = sRes.value.data?.data || sRes.value.data;
        setSupportCounts(sData?.counts || {});
        setMySupportedPlayerId(sData?.mySupportedPlayerId || null);
      }
    } catch {
      setError('Unable to load AI Match Centre.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    loadData();
    const unsub = socketService.on('ai_intelligence_update', (payload) => {
      if (!payload?.latest) return;
      if (payload.matchId && String(payload.matchId) !== String(matchId)) return;
      setIntelligence((prev) => {
        const prevTimeline = prev?.timeline || [];
        const exists = prevTimeline.some((s) => s.sequence === payload.latest.sequence);
        const nextTimeline = exists
          ? prevTimeline.map((s) => (s.sequence === payload.latest.sequence ? payload.latest : s))
          : [...prevTimeline, payload.latest].slice(-60);
        return { ...(prev || {}), latest: payload.latest, timeline: nextTimeline };
      });
    });
    const unsubSupport = socketService.on('match_support_update', (payload) => {
      if (payload?.matchId && String(payload.matchId) !== String(matchId)) return;
      if (payload?.counts) setSupportCounts(payload.counts);
    });
    return () => {
      unsub();
      unsubSupport();
    };
  }, [matchId, loadData]);

  const handleSupportPlayer = async (playerId) => {
    if (!playerId || mySupportedPlayerId || supportLoading) return;
    setSupportLoading(true);
    try {
      const res = await api.post(`/matches/${matchId}/ai/support`, { playerId });
      const data = res.data?.data || res.data;
      if (data?.counts) setSupportCounts(data.counts);
      setMySupportedPlayerId(String(playerId));
    } catch {
      // Ignore duplicate or auth errors silently
    } finally {
      setSupportLoading(false);
    }
  };

  const isTerminal = ['completed', 'abandoned', 'no_result'].includes(intelligence?.status);

  useEffect(() => {
    if (!isTerminal || !matchId || postMatchSummary) return;
    let active = true;
    setSummaryLoading(true);
    api
      .post(`/matches/${matchId}/ai/ask`, { question: 'Summarize this match' })
      .then((res) => {
        if (!active) return;
        const data = res.data?.data || res.data;
        if (data?.answer) setPostMatchSummary(data.answer);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSummaryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isTerminal, matchId, postMatchSummary]);

  if (loading) {
    return (
      <View style={styles.centerBox}>
        <AppLoader size="small" color={colors.primary} />
        <Text style={[styles.mutedText, { color: colors.textSecondary, marginTop: 8 }]}>Loading AI Match Centre...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: '#F44336', fontFamily: 'Outfit-Medium' }}>{error}</Text>
      </View>
    );
  }

  const latest = intelligence?.latest;
  const timeline = intelligence?.timeline || [];
  const probA = latest?.winProbTeamA ?? 50;
  const probB = latest?.winProbTeamB ?? 50;
  const momentum = latest?.momentumScore ?? 0;

  const svgPoints = timeline.length > 1
    ? timeline.map((pt, i) => {
        const x = (i / (timeline.length - 1)) * 280;
        const y = 60 - (pt.winProbTeamA / 100) * 52 - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ')
    : null;

  const lastPoint = timeline.length > 1
    ? {
        x: 280,
        y: 60 - (timeline[timeline.length - 1].winProbTeamA / 100) * 52 - 4,
      }
    : null;

  const teamALabelColor = isDark ? colors.primary : '#B45309';

  const getMomentumLabel = (score) => {
    const abs = Math.abs(score);
    if (abs < 12) return { text: 'Balanced', color: teamALabelColor };
    const side = score > 0 ? 'Batting' : 'Bowling';
    const strength = abs >= 50 ? 'Strong' : abs >= 25 ? 'Moderate' : 'Slight';
    return {
      text: `${strength} ${side} Control`,
      color: score > 0 ? '#22C55E' : '#EF4444',
    };
  };
  const momentumInfo = getMomentumLabel(momentum);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      {/* 1. Win Probability */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: 'rgba(255, 204, 0, 0.35)' }]}>
        <View style={styles.cardHeader}>
          <View style={styles.rowCenter}>
            <Ionicons name={isTerminal ? 'trophy' : 'sparkles'} size={16} color={teamALabelColor} />
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
              {isTerminal ? 'Final Match Outcome' : 'Live Win Probability'}
            </Text>
          </View>
          {latest && (
            <View style={styles.badge}>
              <Text style={[styles.badgeText, { color: teamALabelColor }]}>{String(latest.confidence || 'medium').toUpperCase()}</Text>
            </View>
          )}
        </View>

        {!latest ? (
          <Text style={[styles.mutedText, { color: colors.textSecondary }]}>
            Win probability will appear once live play begins.
          </Text>
        ) : (
          <>
            <View style={styles.probLabels}>
              <Text style={[styles.probText, { color: teamALabelColor }]}>{teamAName} {probA}%</Text>
              <Text style={[styles.probText, { color: colors.textPrimary }]}>{teamBName} {probB}%</Text>
            </View>
            <View style={[styles.probTrack, { backgroundColor: isDark ? 'rgba(255,255,255,0.22)' : '#334155' }]}>
              <View style={[styles.probFill, { width: `${probA}%`, backgroundColor: colors.primary }]} />
            </View>

            {svgPoints && (
              <View style={[styles.chartBox, { backgroundColor: isDark ? 'rgba(0,0,0,0.35)' : '#18181B' }]}>
                <View style={styles.chartHeaderRow}>
                  <Text style={styles.chartLabel}>Win Probability Curve ({teamAName})</Text>
                  <Text style={styles.chartLabel}>50% = Even</Text>
                </View>
                <Svg height="64" width="100%" viewBox="0 0 280 60">
                  <Line x1="0" y1="30" x2="280" y2="30" stroke="rgba(255,255,255,0.22)" strokeDasharray="3,3" />
                  <Polyline fill="none" stroke={colors.primary} strokeWidth="2.5" points={svgPoints} />
                  {lastPoint && (
                    <Circle cx={lastPoint.x} cy={lastPoint.y} r="3.5" fill={colors.primary} />
                  )}
                </Svg>
              </View>
            )}

            <View style={styles.factorsWrap}>
              {(latest.keyFactors || []).map((f) => (
                <View key={f.feature} style={[styles.factorPill, { borderColor: colors.border }]}>
                  <Text style={[styles.factorText, { color: colors.textSecondary }]}>{f.label}</Text>
                </View>
              ))}
            </View>

            {!isTerminal && (
              <View style={[styles.momentumBox, { borderTopColor: colors.border }]}>
                <View style={styles.momentumRow}>
                  <View>
                    <Text style={[styles.insightTitle, { color: colors.textPrimary }]}>Match Momentum</Text>
                    <Text style={{ color: colors.textTertiary, fontSize: 10, fontFamily: 'Outfit-Regular' }}>
                      Last 3 overs: boundaries vs dots & wickets
                    </Text>
                  </View>
                  <View style={[styles.momentumBadge, { backgroundColor: `${momentumInfo.color}18` }]}>
                    <Text style={[styles.momentumVal, { color: momentumInfo.color }]}>
                      {momentumInfo.text}
                    </Text>
                  </View>
                </View>
                <View style={styles.momentumTrack}>
                  <View style={styles.momentumCenterLine} />
                  <View
                    style={[
                      styles.momentumBar,
                      {
                        backgroundColor: momentum >= 0 ? '#22C55E' : '#EF4444',
                        width: `${Math.min(50, Math.abs(momentum) / 2)}%`,
                        left: momentum >= 0 ? '50%' : `${50 - Math.min(50, Math.abs(momentum) / 2)}%`,
                      },
                    ]}
                  />
                </View>
                <View style={styles.momentumLegend}>
                  <Text style={[styles.legendText, { color: '#EF4444' }]}>Bowling Edge</Text>
                  <Text style={[styles.legendText, { color: colors.textTertiary }]}>Even</Text>
                  <Text style={[styles.legendText, { color: '#22C55E' }]}>Batting Edge</Text>
                </View>
              </View>
            )}
          </>
        )}
      </View>

      {/* 1b. Post-Match AI Summary (Completed) */}
      {isTerminal && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <View style={styles.rowCenter}>
              <Ionicons name="document-text-outline" size={16} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Post-Match AI Summary</Text>
            </View>
          </View>
          {summaryLoading ? (
            <View style={styles.rowCenter}>
              <AppLoader size="small" color={colors.primary} />
              <Text style={[styles.mutedText, { color: colors.textSecondary, marginLeft: 8 }]}>
                Generating match summary...
              </Text>
            </View>
          ) : (
            <Text style={[styles.mutedText, { color: colors.textSecondary, lineHeight: 20 }]}>
              {postMatchSummary ||
                (latest?.keyFactors?.length
                  ? latest.keyFactors.map((f) => f.label).join(' • ')
                  : 'Match completed. Open the AI assistant below for detailed post-match analysis.')}
            </Text>
          )}
        </View>
      )}

      {/* 2. Live Insights (hidden on completed matches if empty) */}
      {(!isTerminal || (latest?.insights?.length > 0)) && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <View style={styles.rowCenter}>
              <Ionicons name="flash" size={16} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>AI Match Insights</Text>
            </View>
          </View>
          {!latest?.insights?.length ? (
            <Text style={[styles.mutedText, { color: colors.textSecondary }]}>No critical tactical shifts detected yet.</Text>
          ) : (
            latest.insights.map((ins) => (
              <View key={ins.id} style={styles.insightItem}>
                <Text style={[styles.insightTitle, { color: colors.textPrimary }]}>{ins.title}</Text>
                <Text style={[styles.mutedText, { color: colors.textSecondary }]}>{ins.message}</Text>
              </View>
            ))
          )}
        </View>
      )}

      {/* 3. Player Matchups (only during active match) */}
      {!isTerminal && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.cardHeader}>
            <View style={styles.rowCenter}>
              <Ionicons name="people" size={16} color={colors.primary} />
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Player Matchups</Text>
            </View>
          </View>
          {!matchups?.available ? (
            <Text style={[styles.mutedText, { color: colors.textSecondary }]}>{matchups?.reason || 'Matchup data unavailable.'}</Text>
          ) : (
            matchups.matchups.map((m) => (
              <View key={m.batter._id} style={[styles.subCard, { borderColor: colors.border }]}>
                <Text style={[styles.insightTitle, { color: colors.textPrimary }]}>
                  {m.batter.name} vs {m.bowler.name}
                </Text>
                <Text style={[styles.mutedText, { color: colors.textSecondary }]}>{m.edgeSummary}</Text>
                {m.headToHeadHistorical?.insufficientData && (
                  <Text style={styles.limitText}>{m.headToHeadHistorical.limitationReason}</Text>
                )}
              </View>
            ))
          )}
        </View>
      )}

      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 130, gap: 14 },
  centerBox: { padding: 32, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: 14, borderWidth: 1, padding: 14 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { fontFamily: 'Outfit-Bold', fontSize: 15 },
  badge: { backgroundColor: 'rgba(255,204,0,0.16)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { color: '#FFCC00', fontFamily: 'Outfit-SemiBold', fontSize: 10 },
  probLabels: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  probText: { fontFamily: 'Outfit-Bold', fontSize: 13 },
  probTrack: { height: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden', marginBottom: 10 },
  probFill: { height: '100%' },
  chartBox: { borderRadius: 10, padding: 10, marginBottom: 10 },
  chartHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  chartLabel: { color: '#D1D5DB', fontSize: 11, fontFamily: 'Outfit-Medium' },
  factorsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  factorPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  factorText: { fontSize: 11, fontFamily: 'Outfit-Medium' },
  momentumBox: { paddingTop: 10, borderTopWidth: 1 },
  momentumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  momentumTrack: { height: 8, borderRadius: 999, backgroundColor: 'rgba(150,150,150,0.18)', position: 'relative', overflow: 'hidden' },
  momentumCenterLine: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1.5, backgroundColor: 'rgba(150,150,150,0.5)', zIndex: 2 },
  momentumBar: { position: 'absolute', top: 0, bottom: 0, borderRadius: 999 },
  momentumBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999 },
  momentumLegend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  legendText: { fontSize: 10, fontFamily: 'Outfit-Medium' },
  momentumVal: { fontFamily: 'Outfit-Bold', fontSize: 12 },
  insightItem: { borderLeftWidth: 3, borderLeftColor: '#FFCC00', paddingLeft: 10, marginBottom: 8 },
  insightTitle: { fontFamily: 'Outfit-SemiBold', fontSize: 13, marginBottom: 2 },
  mutedText: { fontFamily: 'Outfit-Regular', fontSize: 12, lineHeight: 17 },
  subCard: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8 },
  limitText: { color: '#FF8F00', fontFamily: 'Outfit-Medium', fontSize: 11, marginTop: 4 },
  simInputsRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  simInputCol: { flex: 1 },
  inputLabel: { fontSize: 11, fontFamily: 'Outfit-Medium', marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontSize: 13, fontFamily: 'Outfit-Medium' },
  presetRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  primaryBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  primaryBtnText: { color: '#111111', fontFamily: 'Outfit-Bold', fontSize: 12 },
  outlineBtn: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  outlineBtnText: { fontFamily: 'Outfit-Medium', fontSize: 12 },
  simOutput: { marginTop: 10, padding: 10, borderRadius: 8, backgroundColor: 'rgba(255,204,0,0.08)' },
});

export default AIMatchCentreView;
