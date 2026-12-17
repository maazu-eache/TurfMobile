import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  TextInput,
  Modal
} from 'react-native';
import AppLoader from '../../../components/AppLoader';
import Ionicons from 'react-native-vector-icons/Ionicons';
import VerifiedBadge from '../../../components/VerifiedBadge';
import { useTheme, Typography, Spacing, BorderRadius } from '../../../theme/theme';
import api, { getImageUrl } from '../../../api/axios';
import socketService from '../../../services/socketService';

const TypingDots = ({ color }) => {
  const [dots, setDots] = useState('.');
  useEffect(() => {
    const id = setInterval(() => setDots((d) => (d.length >= 3 ? '.' : `${d}.`)), 350);
    return () => clearInterval(id);
  }, []);
  return <Text style={{ color, fontFamily: Typography.fontFamily.bold, fontSize: 16, letterSpacing: 2 }}>{dots}</Text>;
};

const TypewriterText = ({ text, style, animate = false }) => {
  const [shown, setShown] = useState(animate ? '' : text);
  useEffect(() => {
    if (!animate) { setShown(text); return; }
    let idx = 0;
    setShown('');
    const id = setInterval(() => {
      idx += 4;
      setShown(text.slice(0, idx));
      if (idx >= text.length) clearInterval(id);
    }, 18);
    return () => clearInterval(id);
  }, [text, animate]);
  return <Text style={style}>{shown}</Text>;
};

const TournamentIntelligenceView = ({ tournamentId, onOpenPlayer }) => {
  const { colors } = useTheme();
  const [hub, setHub] = useState(null);
  const [extras, setExtras] = useState({ dreamXI: [], clutchPerformers: [] });
  const [selectedTeamId, setSelectedTeamId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Ask AI About Tournament
  const [chatOpen, setChatOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [pendingQ, setPendingQ] = useState(null);
  const [qaList, setQaList] = useState([]);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState(null);

  const fetchHub = useCallback(async (teamIdOverride = null) => {
    if (!tournamentId) return;
    setLoading((prev) => (hub ? prev : true));
    setError(null);
    try {
      const targetTeam = teamIdOverride || selectedTeamId;
      const qs = targetTeam ? `?teamId=${targetTeam}` : '';
      const [hubRes, extRes] = await Promise.allSettled([
        api.get(`/tournaments/${tournamentId}/intelligence/journey-hub${qs}`),
        api.get(`/tournaments/${tournamentId}/intelligence/extras`),
      ]);
      if (hubRes.status === 'fulfilled') {
        const payload = hubRes.value.data?.data || hubRes.value.data;
        setHub(payload);
        if (!targetTeam && payload?.selectedTeamJourney?.teamId) {
          setSelectedTeamId(payload.selectedTeamJourney.teamId);
        }
      } else {
        setError('Unable to load AI Predictor.');
      }
      if (extRes.status === 'fulfilled') {
        setExtras(extRes.value.data?.data || extRes.value.data || { dreamXI: [], clutchPerformers: [] });
      }
    } catch {
      setError('Unable to load AI Predictor.');
    } finally {
      setLoading(false);
    }
  }, [tournamentId, selectedTeamId]);

  useEffect(() => {
    fetchHub();
    socketService.emit('join_tournament', { tournamentId });
    const unsub = socketService.on('tournament_intelligence_update', (msg) => {
      if (!msg?.tournamentId || String(msg.tournamentId) === String(tournamentId)) {
        fetchHub();
      }
    });
    return () => {
      unsub();
      socketService.emit('leave_tournament', { tournamentId });
    };
  }, [tournamentId]);

  const handleSelectTeam = (teamId) => {
    setSelectedTeamId(teamId);
    fetchHub(teamId);
  };

  const handleAskTournament = async (preset = null) => {
    const q = (preset || question).trim();
    if (!q || askLoading) return;
    setAskLoading(true);
    setPendingQ(q);
    setAskError(null);
    if (!preset) setQuestion('');
    try {
      const res = await api.post(`/tournaments/${tournamentId}/intelligence/ask`, { question: q });
      const data = res.data?.data || res.data;
      setQaList((prev) => [{ question: q, ...data }, ...prev]);
    } catch (err) {
      setAskError(err?.response?.status === 401 ? 'Sign in to ask the AI Assistant.' : 'Could not get AI response.');
    } finally {
      setAskLoading(false);
      setPendingQ(null);
    }
  };

  const getStatusStyle = (status) => {
    switch (status) {
      case 'Qualified':
      case 'QUALIFIED':
        return { bg: colors.successLight, fg: colors.success };
      case 'Likely':
        return { bg: colors.primaryAlpha20, fg: colors.primaryDark };
      case 'Must Win':
      case 'MUST_WIN':
        return { bg: colors.warningLight, fg: colors.warning };
      case 'Eliminated':
      case 'ELIMINATED':
        return { bg: colors.errorLight, fg: colors.error };
      default:
        return { bg: colors.infoLight, fg: colors.info };
    }
  };

  const renderTeamLogo = (team, size = 28) => {
    const uri = team?.logo ? getImageUrl(team.logo) : null;
    if (uri) {
      return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />;
    }
    const initials = (team?.shortName || team?.name || 'T').slice(0, 2).toUpperCase();
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.primaryAlpha20,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 10 }}>
          {initials}
        </Text>
      </View>
    );
  };

  if (loading && !hub) {
    return (
      <View style={styles.centerBox}>
        <AppLoader size="small" color={colors.primary} />
        <Text style={[styles.mutedText, { color: colors.textSecondary, marginTop: Spacing.sm }]}>
          Loading AI Predictor...
        </Text>
      </View>
    );
  }

  if (error || !hub) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, margin: Spacing.base }]}>
        <Text style={[styles.bodyBold, { color: colors.error }]}>{error || 'AI Predictor unavailable'}</Text>
      </View>
    );
  }

  const {
    lifecycleState,
    champion,
    runnerUp,
  } = hub;

  const hasContent =
    (lifecycleState === 'TOURNAMENT_COMPLETED' && champion) ||
    (extras.clutchPerformers?.length > 0) ||
    (extras.dreamXI?.length > 0);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      {!hasContent && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, alignItems: 'center', paddingVertical: Spacing.xl }]}>
          <Ionicons name="sparkles-outline" size={32} color={colors.primary} style={{ marginBottom: Spacing.sm }} />
          <Text style={[styles.cardTitle, { color: colors.textPrimary, marginBottom: 4 }]}>
            AI Insights Coming Soon
          </Text>
          <Text style={[styles.mutedText, { color: colors.textSecondary, textAlign: 'center', lineHeight: 20 }]}>
            Tournament insights, Game Changers, and Dream XI will appear once matches begin.
          </Text>
        </View>
      )}
      {/* Champion Banner when Tournament Completed */}
      {lifecycleState === 'TOURNAMENT_COMPLETED' && champion && (
        <View style={[styles.card, { backgroundColor: colors.primaryAlpha10, borderColor: colors.primary }]}>
          <View style={styles.rowBetween}>
            <View>
              <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>CHAMPION</Text>
              <Text style={[styles.heroTitle, { color: colors.textPrimary }]}>
                {champion.name || champion.shortName}
              </Text>
              {runnerUp && (
                <Text style={[styles.mutedText, { color: colors.textSecondary, marginTop: 2 }]}>
                  Runner-up: {runnerUp.name || runnerUp.shortName}
                </Text>
              )}
            </View>
            <Ionicons name="trophy" size={30} color={colors.primary} />
          </View>
        </View>
      )}

      {/* E. CLUTCH & PRESSURE PERFORMERS */}
      {extras.clutchPerformers?.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary, marginBottom: Spacing.sm }]}>
            Game Changers
          </Text>
          {extras.clutchPerformers.map((c, idx) => (
            <TouchableOpacity
              key={c.tag}
              activeOpacity={0.75}
              disabled={!c.player?._id}
              onPress={() => c.player?._id && onOpenPlayer?.(c.player._id)}
              style={[
                styles.chanceRow,
                idx < extras.clutchPerformers.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.borderLight },
              ]}
            >
              {renderTeamLogo({ logo: c.player?.photo, name: c.player?.name }, 32)}
              <View style={{ flex: 1 }}>
                <Text style={[styles.smallLabel, { color: colors.primaryDark }]}>{c.tag.toUpperCase()}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[styles.bodyBold, { color: colors.textPrimary }]}>{c.player?.name || 'Player'}</Text>
                  {!!c.player?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={13} />}
                </View>
              </View>
              <Text style={[styles.mutedText, { color: colors.textSecondary }]}>{c.stat}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* F. TEAM OF THE TOURNAMENT (DREAM XI) */}
      {extras.dreamXI?.length > 0 && (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.textPrimary, marginBottom: Spacing.sm }]}>
            Team of the Tournament (Dream XI)
          </Text>
          {extras.dreamXI.map((p, idx) => (
            <TouchableOpacity
              key={p.player?._id || idx}
              activeOpacity={0.75}
              disabled={!p.player?._id}
              onPress={() => p.player?._id && onOpenPlayer?.(p.player._id)}
              style={[
                styles.chanceRow,
                idx < extras.dreamXI.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.borderLight },
              ]}
            >
              <Text style={[styles.smallLabel, { color: colors.textTertiary, width: 20 }]}>{idx + 1}</Text>
              {renderTeamLogo({ logo: p.player?.photo, name: p.player?.name }, 30)}
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={[styles.bodyBold, { color: colors.textPrimary, flexShrink: 1 }]} numberOfLines={1}>{p.player?.name || 'Player'}</Text>
                  {!!p.player?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={13} />}
                </View>
                <Text style={[styles.kpiLabel, { color: colors.textSecondary }]}>
                  {p.team?.shortName || p.team?.name || ''} · {p.role}
                </Text>
              </View>
              <View style={[styles.pillBadge, { backgroundColor: colors.primaryAlpha20 }]}>
                <Text style={[styles.pillText, { color: colors.textPrimary }]}>{p.totalMvp} MVP</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

    </ScrollView>

      {/* Floating Chatbot Button in Bottom-Right Corner */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setChatOpen(true)}
        style={[styles.chatFab, { backgroundColor: colors.primary }]}
      >
        <Ionicons name="chatbubbles" size={24} color={colors.textOnPrimary} />
      </TouchableOpacity>

      {/* Ask AI Modal */}
      <Modal visible={chatOpen} animationType="slide" transparent onRequestClose={() => setChatOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.background }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Ask AI About This Tournament</Text>
              <TouchableOpacity onPress={() => setChatOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: Spacing.base, gap: Spacing.sm }} showsVerticalScrollIndicator={false}>
              <View style={styles.preTeamWrap}>
                {['Summarize this tournament', 'Who is the best bowler?', 'Top batting performer?'].map((q) => (
                  <TouchableOpacity
                    key={q}
                    onPress={() => handleAskTournament(q)}
                    style={[styles.teamChip, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                  >
                    <Text style={[styles.mutedText, { color: colors.textSecondary, fontSize: 11 }]}>{q}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: Spacing.xs }}>
                <TextInput
                  style={[styles.askInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                  placeholder="Ask anything about this tournament..."
                  placeholderTextColor={colors.textTertiary}
                  value={question}
                  onChangeText={setQuestion}
                  editable={!askLoading}
                />
                <TouchableOpacity
                  onPress={() => handleAskTournament()}
                  disabled={askLoading}
                  style={[styles.sendBtn, { backgroundColor: colors.primary, opacity: askLoading ? 0.7 : 1 }]}
                >
                  <Ionicons name="send" size={16} color={colors.textOnPrimary} />
                </TouchableOpacity>
              </View>
              {askLoading && (
                <View style={[styles.journeySummary, { backgroundColor: colors.surfaceVariant }]}>
                  {pendingQ && <Text style={[styles.bodyBold, { color: colors.primaryDark }]}>Q: {pendingQ}</Text>}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.mutedText, { color: colors.textSecondary }]}>AI is typing</Text>
                    <TypingDots color={colors.primaryDark} />
                  </View>
                </View>
              )}
              {askError && <Text style={[styles.mutedText, { color: colors.error }]}>{askError}</Text>}
              {qaList.map((qa, idx) => (
                <View key={idx} style={[styles.journeySummary, { backgroundColor: colors.surfaceVariant }]}>
                  <Text style={[styles.bodyBold, { color: colors.primaryDark }]}>Q: {qa.question}</Text>
                  <TypewriterText
                    text={qa.answer}
                    animate={idx === 0}
                    style={[styles.mutedText, { color: colors.textPrimary, marginTop: 2 }]}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { padding: Spacing.base, paddingBottom: 100, gap: Spacing.md },
  centerBox: { padding: Spacing['2xl'], alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: BorderRadius.lg, borderWidth: 1, padding: Spacing.md },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  cardTitle: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.md },
  heroTitle: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.lg },
  bodyBold: { fontFamily: Typography.fontFamily.semiBold, fontSize: Typography.fontSize.sm },
  mutedText: { fontFamily: Typography.fontFamily.regular, fontSize: Typography.fontSize.sm },
  smallLabel: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.xs, letterSpacing: 0.4 },
  progressTrack: { height: 6, borderRadius: BorderRadius.full, marginBottom: Spacing.sm, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: BorderRadius.full },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiItem: { flex: 1, borderRadius: BorderRadius.md, paddingVertical: 8, alignItems: 'center' },
  kpiVal: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.md },
  kpiLabel: { fontFamily: Typography.fontFamily.medium, fontSize: 10 },
  chanceRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 8 },
  miniTrack: { height: 4, borderRadius: BorderRadius.full, marginTop: 4, overflow: 'hidden' },
  miniFill: { height: '100%', borderRadius: BorderRadius.full },
  probNum: { fontFamily: Typography.fontFamily.bold, fontSize: Typography.fontSize.sm, width: 38, textAlign: 'right' },
  pillBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: BorderRadius.full },
  pillText: { fontFamily: Typography.fontFamily.bold, fontSize: 10 },
  preTeamWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preTeamChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: BorderRadius.full },
  teamStrip: { gap: 8, paddingBottom: Spacing.sm },
  teamChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: BorderRadius.full, borderWidth: 1 },
  journeySummary: { borderRadius: BorderRadius.md, padding: Spacing.sm },
  formDot: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  formDotText: { fontFamily: Typography.fontFamily.bold, fontSize: 10 },
  bracketRow: { flexDirection: 'row', alignItems: 'center' },
  bracketNode: { width: 112, borderWidth: 1.5, borderRadius: BorderRadius.md, padding: Spacing.sm },
  connector: { width: 12, height: 2 },
  highlightRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  askInput: { flex: 1, borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: 10, paddingVertical: 8, fontFamily: Typography.fontFamily.regular, fontSize: Typography.fontSize.sm },
  sendBtn: { padding: 10, borderRadius: BorderRadius.md },
  chatFab: { position: 'absolute', right: 18, bottom: 24, width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 } },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { height: '75%', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: Spacing.base, borderBottomWidth: 1 },
});

export default TournamentIntelligenceView;
