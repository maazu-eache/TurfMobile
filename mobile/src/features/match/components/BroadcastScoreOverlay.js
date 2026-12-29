import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Image } from 'react-native';
import { getImageUrl } from '../../../api/axios';
import { BroadcastEventGraphic, BroadcastPlayerSideCard } from './BroadcastGraphics';

/**
 * BroadcastScoreOverlay — Star Sports / IPL-style TV graphics
 * Styled in ScoreVerse's signature Yellow (#FFCC00) + dark broadcast bar.
 *
 * Automatically displays:
 *  - Bottom always-on score ticker (team, score/wkts, overs, CRR/RRR, batters, bowler, this over balls)
 *  - Pop-up lower-third cards (6.5s) for: Openers, New Batter, New Bowler
 *  - Animated event bursts for: FOUR (#4CAF50), SIX (#FFCC00), WICKET (#F44336)
 *  - Subtle "Powered by ScoreVerse" corner watermark
 */
const BroadcastScoreOverlay = ({
  liveState,
  watermarkText = 'Powered by ScoreVerse',
  watermarkEnabled = true,
}) => {
  const [popup, setPopup] = useState(null); // { type, title, subtitle, meta, accent }
  const popupAnim = useRef(new Animated.Value(0)).current;
  const popupTimerRef = useRef(null);

  const prevStrikerIdRef = useRef(null);
  const prevNonStrikerIdRef = useRef(null);
  const prevBowlerIdRef = useRef(null);
  const prevInningsRef = useRef(null);
  const prevLastBallKeyRef = useRef(null);

  const showPopup = (config, durationMs = 6500) => {
    if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    setPopup(config);
    popupAnim.setValue(0);
    Animated.spring(popupAnim, {
      toValue: 1,
      useNativeDriver: true,
      friction: 7,
    }).start();

    popupTimerRef.current = setTimeout(() => {
      Animated.timing(popupAnim, {
        toValue: 0,
        duration: 280,
        useNativeDriver: true,
      }).start(() => setPopup(null));
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (popupTimerRef.current) clearTimeout(popupTimerRef.current);
    };
  }, []);

  // Derive clean display values from liveState (battingTeam can be an ObjectId string!)
  const match = liveState?.match || liveState || {};
  const score = liveState?.score || {};
  const teamA = match?.teamA || {};
  const teamB = match?.teamB || {};
  const battingId =
    typeof liveState?.battingTeam === 'string'
      ? liveState.battingTeam
      : liveState?.battingTeam?._id || '';
  const isTeamBBatting =
    battingId && teamB?._id && String(battingId) === String(teamB._id);
  const battingTeamObj =
    typeof liveState?.battingTeam === 'object' && liveState.battingTeam?.name
      ? liveState.battingTeam
      : isTeamBBatting
      ? teamB
      : teamA;
  const bowlingTeamObj = isTeamBBatting ? teamA : teamB;

  const battingTeamName = battingTeamObj?.shortName || battingTeamObj?.name || 'TEAM A';
  const bowlingTeamName = bowlingTeamObj?.shortName || bowlingTeamObj?.name || 'TEAM B';
  const battingLogoUrl = battingTeamObj?.logo ? getImageUrl(battingTeamObj.logo) : null;
  const bowlingLogoUrl = bowlingTeamObj?.logo ? getImageUrl(bowlingTeamObj.logo) : null;
  const battingInitial = String(battingTeamName).trim().charAt(0).toUpperCase() || 'T';
  const bowlingInitial = String(bowlingTeamName).trim().charAt(0).toUpperCase() || 'T';

  const runs = score?.runs ?? liveState?.runs ?? 0;
  const wickets = score?.wickets ?? liveState?.wickets ?? 0;
  const overs = score?.overs ?? liveState?.overs ?? '0.0';
  const crr = score?.runRate ?? liveState?.runRate ?? '0.00';
  const rrr = liveState?.requiredRunRate ?? null;
  const target = liveState?.target ?? null;
  const toWin = liveState?.toWin ?? null;
  const ballsRemaining = liveState?.ballsRemaining ?? null;
  const inningsNumber = liveState?.inningsNumber || match?.currentInnings || 1;

  const striker = liveState?.striker || liveState?.currentBatters?.[0] || null;
  const nonStriker = liveState?.nonStriker || liveState?.currentBatters?.[1] || null;
  const bowler = liveState?.bowler || liveState?.currentBowler || null;

  const strikerStats = liveState?.strikerStats || striker || {};
  const nonStrikerStats = liveState?.nonStrikerStats || nonStriker || {};
  const bowlerStats = liveState?.bowlerStats || bowler || {};

  const formatBowlerOvers = (bs) => {
    if (!bs) return '0.0';
    if (typeof bs.overs === 'string' && bs.overs.includes('.')) return bs.overs;
    const ov = Number(bs.overs ?? 0);
    const bl = Number(bs.balls ?? 0);
    return `${ov}.${bl}`;
  };
  const bowlerOversText = formatBowlerOvers(bowlerStats);
  const bowlerRunsVal = bowlerStats?.runs ?? bowlerStats?.runsConceded ?? 0;
  const bowlerWktsVal = bowlerStats?.wickets ?? 0;

  const currentOverBalls = Array.isArray(liveState?.currentOverBalls)
    ? liveState.currentOverBalls
    : Array.isArray(liveState?.recentBalls)
    ? liveState.recentBalls.slice(-6)
    : [];

  // Automatic lower-third triggers on Openers / New Batter / New Bowler / 4 / 6 / WICKET
  useEffect(() => {
    if (!liveState) return;

    const sId = striker?._id || striker?.playerId || striker?.id || null;
    const nsId = nonStriker?._id || nonStriker?.playerId || nonStriker?.id || null;
    const bId = bowler?._id || bowler?.playerId || bowler?.id || null;

    // 1. Last ball event burst (4 / 6 / WICKET) — handles Undo cleanly because key changes
    const lastBall = currentOverBalls[currentOverBalls.length - 1];
    const lastBallDisplay =
      lastBall && typeof lastBall === 'object' ? String(lastBall.display ?? lastBall.runs ?? '') : String(lastBall || '');
    const lastBallKey =
      lastBall && typeof lastBall === 'object'
        ? `${lastBall._id || lastBall.sequence || ''}-${currentOverBalls.length}-${lastBallDisplay}-${lastBall.isWicket}`
        : `${currentOverBalls.length}-${lastBallDisplay}`;

    if (prevLastBallKeyRef.current !== null && lastBallKey && lastBallKey !== prevLastBallKeyRef.current) {
      if (lastBall?.isWicket || lastBall?.type === 'wicket' || lastBallDisplay.toUpperCase() === 'W') {
        showPopup(
          {
            type: 'WICKET',
            title: 'WICKET!',
            subtitle: lastBall?.dismissedName || striker?.name || 'Batter Out',
            meta: lastBall?.wicketType ? String(lastBall.wicketType).replace(/_/g, ' ').toUpperCase() : '',
            accent: '#F44336',
          },
          4500
        );
      } else if (lastBall?.isSix || lastBall?.batsmanRuns === 6 || lastBall?.runs === 6 || lastBallDisplay === '6') {
        showPopup(
          {
            type: 'SIX',
            title: 'SIX!',
            subtitle: striker?.name || 'Maximum!',
            meta: `${strikerStats?.runs ?? 0} (${strikerStats?.balls ?? 0})`,
            accent: '#FFCC00',
          },
          3800
        );
      } else if (lastBall?.isBoundary || lastBall?.batsmanRuns === 4 || lastBall?.runs === 4 || lastBallDisplay === '4') {
        showPopup(
          {
            type: 'FOUR',
            title: 'FOUR!',
            subtitle: striker?.name || 'Boundary!',
            meta: `${strikerStats?.runs ?? 0} (${strikerStats?.balls ?? 0})`,
            accent: '#4CAF50',
          },
          3500
        );
      }
    }
    prevLastBallKeyRef.current = lastBallKey;

    // 2. Openers + Opening Bowler portrait career cards at innings start (0.0 overs, before first ball!)
    // Also re-triggers cleanly when scorer saves batters first and then picks the opening bowler!
    const isOpeningPhase = String(overs) === '0.0' && currentOverBalls.length === 0;
    const isOpeningBowlerArrived = Boolean(
      isOpeningPhase &&
        prevInningsRef.current === inningsNumber &&
        !prevBowlerIdRef.current &&
        bId &&
        sId &&
        nsId
    );
    if (
      (prevInningsRef.current !== inningsNumber && sId && nsId && isOpeningPhase) ||
      isOpeningBowlerArrived
    ) {
      prevInningsRef.current = inningsNumber;
      prevStrikerIdRef.current = sId;
      prevNonStrikerIdRef.current = nsId;
      prevBowlerIdRef.current = bId;
      showPopup({ type: 'OPENERS', accent: '#07193B' }, 9000);
      return;
    }

    // 3. New Batter arrives
    if (prevStrikerIdRef.current && sId && sId !== prevStrikerIdRef.current && sId !== prevNonStrikerIdRef.current) {
      showPopup(
        {
          type: 'NEW_BATTER',
          title: 'NEW BATTER',
          subtitle: striker?.name || 'Batter',
          meta: striker?.role || battingTeamName,
          accent: '#FFCC00',
        },
        6000
      );
    } else if (
      prevNonStrikerIdRef.current &&
      nsId &&
      nsId !== prevNonStrikerIdRef.current &&
      nsId !== prevStrikerIdRef.current
    ) {
      showPopup(
        {
          type: 'NEW_BATTER',
          title: 'NEW BATTER',
          subtitle: nonStriker?.name || 'Batter',
          meta: nonStriker?.role || battingTeamName,
          accent: '#FFCC00',
        },
        6000
      );
    }

    // 4. New Bowler card
    if (prevBowlerIdRef.current && bId && bId !== prevBowlerIdRef.current) {
      showPopup(
        {
          type: 'NEW_BOWLER',
          title: 'NEW BOWLER',
          subtitle: bowler?.name || 'Bowler',
          meta: `${bowler?.overs || '0.0'}-${bowler?.runsConceded ?? bowler?.runs ?? 0}-${bowler?.wickets ?? 0}  •  ${bowlingTeamName}`,
          accent: '#2ED573',
        },
        6000
      );
    }

    prevStrikerIdRef.current = sId;
    prevNonStrikerIdRef.current = nsId;
    prevBowlerIdRef.current = bId;
    prevInningsRef.current = inningsNumber;
  }, [liveState, inningsNumber]);

  const formatBallLabel = (ball) => {
    if (ball == null) return '';
    if (typeof ball === 'string' || typeof ball === 'number') return String(ball);
    if (ball.display !== undefined && ball.display !== null && String(ball.display) !== '') {
      return String(ball.display);
    }
    if (ball.isWicket || ball.type === 'wicket') return 'W';
    if (ball.isWide) return `${ball.totalRuns || ball.runs || 1}wd`;
    if (ball.isNoBall) return `${ball.totalRuns || ball.runs || 1}nb`;
    if (ball.isSix) return '6';
    if (ball.isBoundary) return '4';
    return String(ball.runs ?? ball.totalRuns ?? ball.batsmanRuns ?? 0);
  };

  const getBallBg = (label) => {
    if (label === 'W') return '#D91E36';
    if (label === '6') return '#07193B';
    if (label === '4') return '#16A34A';
    if (label.includes('wd')) return '#FF8F00';
    if (label.includes('nb')) return '#EF4444';
    return '#94A3B8';
  };

  const translateY = popupAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [28, 0],
  });

  return (
    <View style={styles.container} pointerEvents="none">
      {/* Top-right subtle ScoreVerse Watermark */}
      {watermarkEnabled && (
        <View style={styles.watermark}>
          <View style={styles.watermarkDot} />
          <Text style={styles.watermarkText}>{watermarkText}</Text>
        </View>
      )}

      {/* Animated SVG Highlight Crest (FOUR / SIX / WICKET) OR Portrait Career Player Card(s) */}
      {popup && ['FOUR', 'SIX', 'WICKET'].includes(popup.type) ? (
        <View style={styles.centerBannerWrap} pointerEvents="none">
          <BroadcastEventGraphic type={popup.type} />
        </View>
      ) : popup && popup.type === 'OPENERS' ? (
        <>
          {striker && (
            <BroadcastPlayerSideCard
              kind="BATTER"
              badgeLabel="OPENER 1"
              player={striker}
              stats={{ ...(strikerStats || {}), ballType: match?.ballType || liveState?.ballType || '' }}
              teamName={battingTeamName}
              align="left"
            />
          )}
          {nonStriker && (
            <View style={{ position: 'absolute', bottom: 66, left: 184, zIndex: 28 }}>
              <BroadcastPlayerSideCard
                kind="BATTER"
                badgeLabel="OPENER 2"
                player={nonStriker}
                stats={{ ...(nonStrikerStats || {}), ballType: match?.ballType || liveState?.ballType || '' }}
                teamName={battingTeamName}
                align="left"
              />
            </View>
          )}
          {bowler && (
            <BroadcastPlayerSideCard
              kind="BOWLER"
              badgeLabel="BOWLER"
              player={bowler}
              stats={{ ...(bowlerStats || {}), ballType: match?.ballType || liveState?.ballType || '' }}
              teamName={bowlingTeamName}
              align="right"
            />
          )}
        </>
      ) : popup && popup.type === 'NEW_BOWLER' ? (
        <BroadcastPlayerSideCard
          kind="BOWLER"
          badgeLabel="NEW BOWLER"
          player={bowler || { name: popup.subtitle }}
          stats={{ ...(bowlerStats || {}), ballType: match?.ballType || liveState?.ballType || '' }}
          teamName={bowlingTeamName}
          align="right"
        />
      ) : popup && popup.type === 'NEW_BATTER' ? (
        <BroadcastPlayerSideCard
          kind="BATTER"
          badgeLabel="NEW BATTER"
          player={striker || { name: popup.subtitle }}
          stats={{ ...(strikerStats || {}), ballType: match?.ballType || liveState?.ballType || '' }}
          teamName={battingTeamName}
          align="left"
        />
      ) : null}

      {/* Full-Width ICC / Star Sports Style Bottom Broadcast Ribbon */}
      <View style={styles.tickerBar}>
        {/* Block 1: ScoreVerse Yellow Score Block with Team Logo / Fallback */}
        <View style={styles.scoreBlock}>
          <View style={styles.teamLogoCircle}>
            {battingLogoUrl ? (
              <Image source={{ uri: battingLogoUrl }} style={styles.teamLogoImg} />
            ) : (
              <Text style={styles.teamLogoFallback}>{battingInitial}</Text>
            )}
          </View>
          <View style={styles.scoreLeftCol}>
            <Text style={styles.teamCode} numberOfLines={1}>
              {String(battingTeamName).toUpperCase().slice(0, 6)}
            </Text>
            <Text style={styles.oversText}>{overs} ov</Text>
          </View>
          <Text style={styles.scoreMain}>
            {runs}-{wickets}
          </Text>
        </View>

        {/* Block 2: Active Batters */}
        <View style={styles.battersBlock}>
          {striker ? (
            <View style={styles.batterRow}>
              <Text style={styles.batterName} numberOfLines={1}>
                <Text style={styles.strikerStar}>▶ </Text>
                {striker.name || 'Striker'}
              </Text>
              <Text style={styles.batterStat}>
                {strikerStats.runs ?? 0} <Text style={styles.batterBalls}>{strikerStats.balls ?? 0}</Text>
              </Text>
            </View>
          ) : null}
          {nonStriker ? (
            <View style={styles.batterRow}>
              <Text style={[styles.batterName, { opacity: 0.85 }]} numberOfLines={1}>
                {nonStriker.name || 'Non-Striker'}
              </Text>
              <Text style={[styles.batterStat, { opacity: 0.85 }]}>
                {nonStrikerStats.runs ?? 0} <Text style={styles.batterBalls}>{nonStrikerStats.balls ?? 0}</Text>
              </Text>
            </View>
          ) : null}
        </View>

        {/* Block 3: Center CRR / Chase Equation ("NEED X OFF Y") / Opponent Logo Pill */}
        <View style={[styles.rateBlock, target && toWin != null && { minWidth: 118 }]}>
          {target && toWin != null && ballsRemaining != null ? (
            <>
              <Text style={styles.rateLabel} numberOfLines={1}>
                NEED {toWin} OFF {ballsRemaining}
              </Text>
              <Text style={styles.targetLabel} numberOfLines={1}>
                TGT {target}{rrr ? ` • RRR ${rrr}` : ''}
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.rateLabel}>CRR {crr}</Text>
              <View style={styles.vsInlineRow}>
                {!target && (
                  <View style={styles.oppLogoCircle}>
                    {bowlingLogoUrl ? (
                      <Image source={{ uri: bowlingLogoUrl }} style={styles.oppLogoImg} />
                    ) : (
                      <Text style={styles.oppLogoFallback}>{bowlingInitial}</Text>
                    )}
                  </View>
                )}
                <Text style={styles.targetLabel} numberOfLines={1}>
                  {target ? `TGT ${target}${rrr ? ` • ${rrr}` : ''}` : `v ${String(bowlingTeamName).toUpperCase().slice(0, 5)}`}
                </Text>
              </View>
            </>
          )}
        </View>

        {/* Block 4: Bowler & This Over Balls */}
        <View style={styles.bowlerBlock}>
          {bowler ? (
            <View style={styles.bowlerTopRow}>
              <Text style={styles.bowlerName} numberOfLines={1}>
                {bowler.name || 'Bowler'}
              </Text>
              <Text style={styles.bowlerFig}>
                {bowlerWktsVal}-{bowlerRunsVal} ({bowlerOversText})
              </Text>
            </View>
          ) : null}
          <View style={styles.ballsRow}>
            {currentOverBalls.slice(-6).map((b, idx) => {
              const label = formatBallLabel(b);
              const bg = getBallBg(label);
              const darkText = label === '6';
              return (
                <View key={idx} style={[styles.ballChip, { backgroundColor: bg }]}>
                  <Text style={[styles.ballText, darkText && { color: '#000' }]}>{label}</Text>
                </View>
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 15,
  },
  watermark: {
    position: 'absolute',
    top: 56,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,204,0,0.45)',
    gap: 5,
    zIndex: 20,
  },
  watermarkDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFCC00',
  },
  watermarkText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  centerBannerWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 56,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 30,
  },
  centerBannerCard: {
    minWidth: 250,
    maxWidth: 340,
    borderRadius: 18,
    borderWidth: 3,
    backgroundColor: 'rgba(10, 14, 22, 0.94)',
    overflow: 'hidden',
    alignItems: 'center',
  },
  centerBannerTop: {
    width: '100%',
    paddingVertical: 10,
    paddingHorizontal: 24,
    alignItems: 'center',
  },
  centerBannerTitle: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  centerBannerBottom: {
    paddingVertical: 10,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  centerBannerSub: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  centerBannerMeta: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  popupCard: {
    position: 'absolute',
    bottom: 66,
    left: 12,
    backgroundColor: 'rgba(12, 14, 18, 0.92)',
    borderLeftWidth: 4,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minWidth: 210,
    maxWidth: 320,
    zIndex: 22,
  },
  popupBadge: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.9,
  },
  popupName: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    marginTop: 1,
  },
  popupMeta: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  tickerBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 56,
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 3,
    borderTopColor: '#D91E36',
    zIndex: 20,
  },
  scoreBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#07193B',
    paddingHorizontal: 10,
    minWidth: 168,
    gap: 7,
  },
  teamLogoCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#D91E36',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  teamLogoImg: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  teamLogoFallback: {
    color: '#07193B',
    fontSize: 13,
    fontWeight: '900',
  },
  vsInlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  oppLogoCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#FFCC00',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  oppLogoImg: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  oppLogoFallback: {
    color: '#000000',
    fontSize: 9,
    fontWeight: '900',
  },
  scoreLeftCol: {
    justifyContent: 'center',
  },
  teamCode: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  oversText: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 10,
    fontWeight: '800',
  },
  scoreMain: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '900',
  },
  battersBlock: {
    flex: 1.35,
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 2,
  },
  batterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  batterName: {
    flex: 1,
    color: '#07193B',
    fontSize: 12,
    fontWeight: '800',
  },
  strikerStar: {
    color: '#D91E36',
    fontWeight: '900',
    fontSize: 10,
  },
  batterStat: {
    color: '#07193B',
    fontSize: 12,
    fontWeight: '900',
  },
  batterBalls: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
  },
  rateBlock: {
    backgroundColor: '#0F2B5C',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
    minWidth: 92,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#07193B',
  },
  rateLabel: {
    color: '#7DD3FC',
    fontSize: 11,
    fontWeight: '900',
  },
  targetLabel: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  bowlerBlock: {
    flex: 1.2,
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 4,
  },
  bowlerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bowlerName: {
    flex: 1,
    color: '#07193B',
    fontSize: 12,
    fontWeight: '800',
  },
  bowlerFig: {
    color: '#D91E36',
    fontSize: 11,
    fontWeight: '900',
  },
  ballsRow: {
    flexDirection: 'row',
    gap: 4,
  },
  ballChip: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  ballText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
  },
});

export default BroadcastScoreOverlay;
