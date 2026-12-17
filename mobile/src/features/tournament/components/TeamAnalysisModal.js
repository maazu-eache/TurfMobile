import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput
} from 'react-native';
import AppLoader from '../../../components/AppLoader';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../../../theme/theme';
import api from '../../../api/axios';

const TeamAnalysisModal = ({ visible, tournamentId, teamId, onClose }) => {
  const { colors, isDark } = useTheme();
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);

  // NRR Target Calculator state
  const [targetNRR, setTargetNRR] = useState('0.50');
  const [firstRuns, setFirstRuns] = useState('160');
  const [battingFirst, setBattingFirst] = useState(true);
  const [nrrResult, setNrrResult] = useState(null);
  const [nrrLoading, setNrrLoading] = useState(false);

  useEffect(() => {
    if (!visible || !tournamentId || !teamId) return;
    setLoading(true);
    setNrrResult(null);
    api.get(`/tournaments/${tournamentId}/intelligence/team-analysis/${teamId}`)
      .then((res) => setAnalysis(res.data?.data || res.data))
      .catch(() => setAnalysis(null))
      .finally(() => setLoading(false));
  }, [visible, tournamentId, teamId]);

  const runNrrCalc = async () => {
    setNrrLoading(true);
    try {
      const res = await api.post(`/tournaments/${tournamentId}/intelligence/nrr-target`, {
        teamId,
        targetNRR: Number(targetNRR) || 0,
        battingFirst,
        firstInningsRuns: Number(firstRuns) || 150,
      });
      setNrrResult(res.data?.data || res.data);
    } catch {
      // ignore
    } finally {
      setNrrLoading(false);
    }
  };

  const goldText = isDark ? colors.primary : '#B45309';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.background }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {analysis?.team?.name || 'Team Qualification Analysis'}
            </Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.center}>
              <AppLoader size="small" color="#4834D4" />
            </View>
          ) : !analysis ? (
            <View style={styles.center}>
              <Text style={{ color: colors.textSecondary, fontFamily: 'Outfit-Regular' }}>Unable to load analysis.</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
              {/* Status & Explanation */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: analysis.color }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.badgeText, { color: analysis.color }]}>{analysis.tier}</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: 'Outfit-SemiBold', fontSize: 12 }}>
                    {analysis.groupName} · Pos #{analysis.position}
                  </Text>
                </View>
                <Text style={[styles.muted, { color: colors.textPrimary, marginTop: 6 }]}>{analysis.explanation}</Text>
              </View>

              {/* Key Metrics */}
              <View style={styles.grid}>
                {[
                  { label: 'Qual Prob', val: `${analysis.probabilities?.qualificationProb ?? '--'}%` },
                  { label: 'Group #1', val: `${analysis.probabilities?.groupWinnerProb ?? '--'}%` },
                  { label: 'Champ %', val: `${analysis.probabilities?.championshipProb ?? '--'}%` },
                  { label: 'Pts Range', val: `${analysis.minPossiblePoints}–${analysis.maxPossiblePoints}` },
                ].map((m) => (
                  <View key={m.label} style={[styles.kpiBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Text style={{ color: colors.textTertiary, fontSize: 10, fontFamily: 'Outfit-Medium' }}>{m.label}</Text>
                    <Text style={{ color: goldText, fontSize: 16, fontFamily: 'Outfit-Bold', marginTop: 2 }}>{m.val}</Text>
                  </View>
                ))}
              </View>

              {/* Conditions & NRR */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Qualification & Elimination Scenarios</Text>
                {analysis.qualificationConditions.map((c, i) => (
                  <Text key={`q_${i}`} style={[styles.bullet, { color: '#22C55E' }]}>• {c}</Text>
                ))}
                {analysis.eliminationConditions.map((c, i) => (
                  <Text key={`e_${i}`} style={[styles.bullet, { color: '#EF4444' }]}>• {c}</Text>
                ))}
                <Text style={[styles.muted, { color: colors.textSecondary, marginTop: 6 }]}>{analysis.nrrRequirementNote}</Text>
              </View>

              {/* NRR Target Calculator */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.secTitle, { color: colors.textPrimary }]}>NRR Target Calculator</Text>
                <View style={styles.toggleRow}>
                  <TouchableOpacity
                    onPress={() => setBattingFirst(true)}
                    style={[styles.toggleBtn, { backgroundColor: battingFirst ? '#4834D4' : 'transparent', borderColor: colors.border }]}
                  >
                    <Text style={{ color: battingFirst ? '#FFF' : colors.textSecondary, fontSize: 11, fontFamily: 'Outfit-SemiBold' }}>Batting 1st</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setBattingFirst(false)}
                    style={[styles.toggleBtn, { backgroundColor: !battingFirst ? '#4834D4' : 'transparent', borderColor: colors.border }]}
                  >
                    <Text style={{ color: !battingFirst ? '#FFF' : colors.textSecondary, fontSize: 11, fontFamily: 'Outfit-SemiBold' }}>Chasing (2nd)</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.inputRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 10, marginBottom: 4 }}>Target NRR</Text>
                    <TextInput
                      style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                      keyboardType="numeric"
                      value={targetNRR}
                      onChangeText={setTargetNRR}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.textSecondary, fontSize: 10, marginBottom: 4 }}>1st Inn Score</Text>
                    <TextInput
                      style={[styles.input, { color: colors.textPrimary, borderColor: colors.border }]}
                      keyboardType="numeric"
                      value={firstRuns}
                      onChangeText={setFirstRuns}
                    />
                  </View>
                </View>
                <TouchableOpacity onPress={runNrrCalc} disabled={nrrLoading} style={[styles.calcBtn, { backgroundColor: colors.primary }]}>
                  <Text style={{ color: '#111', fontFamily: 'Outfit-Bold', fontSize: 12 }}>
                    {nrrLoading ? 'Calculating...' : 'Calculate Required Margin'}
                  </Text>
                </TouchableOpacity>
                {nrrResult && (
                  <Text style={[styles.muted, { color: nrrResult.achievable ? '#22C55E' : '#EF4444', marginTop: 8 }]}>
                    {nrrResult.message}
                  </Text>
                )}
              </View>

              {/* Potential Knockout Opponents */}
              {analysis.potentialOpponents?.length > 0 && (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, marginBottom: 30 }]}>
                  <Text style={[styles.secTitle, { color: colors.textPrimary }]}>Potential Knockout Opponents</Text>
                  {analysis.potentialOpponents.map((o) => (
                    <View key={o.teamId} style={[styles.rowBetween, { paddingVertical: 4 }]}>
                      <Text style={{ color: colors.textPrimary, fontFamily: 'Outfit-Medium', fontSize: 12 }}>
                        {o.team?.name || o.team?.shortName || o.teamId}
                      </Text>
                      <Text style={{ color: '#4834D4', fontFamily: 'Outfit-Bold', fontSize: 12 }}>{o.probability}%</Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { height: '86%', borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  title: { fontFamily: 'Outfit-Bold', fontSize: 16 },
  closeBtn: { padding: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 16, gap: 12 },
  card: { borderRadius: 14, borderWidth: 1, padding: 14 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeText: { fontFamily: 'Outfit-Bold', fontSize: 13 },
  muted: { fontFamily: 'Outfit-Regular', fontSize: 12, lineHeight: 17 },
  grid: { flexDirection: 'row', gap: 8 },
  kpiBox: { flex: 1, borderRadius: 12, borderWidth: 1, padding: 10, alignItems: 'center' },
  secTitle: { fontFamily: 'Outfit-Bold', fontSize: 13, marginBottom: 8 },
  bullet: { fontFamily: 'Outfit-Medium', fontSize: 12, lineHeight: 18 },
  toggleRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  toggleBtn: { flex: 1, borderWidth: 1, borderRadius: 8, paddingVertical: 7, alignItems: 'center' },
  inputRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, fontFamily: 'Outfit-Medium', fontSize: 13 },
  calcBtn: { borderRadius: 8, paddingVertical: 9, alignItems: 'center' },
});

export default TeamAnalysisModal;
