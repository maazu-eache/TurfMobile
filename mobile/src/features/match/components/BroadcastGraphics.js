import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Easing, Image } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
  Polygon,
  Path,
  Circle,
  Line,
  G,
  Rect,
} from 'react-native-svg';
import { getImageUrl } from '../../../api/axios';

/**
 * Compact Animated SVG Broadcast Crest for FOUR!, SIX!, and WICKET!
 * Pure iconic crest — no player name subtitle bar, no dismissal text clutter.
 */
export const BroadcastEventGraphic = ({ type = 'SIX' }) => {
  const scaleAnim = useRef(new Animated.Value(0.35)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(-8)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 5,
        tension: 120,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.spring(rotateAnim, {
        toValue: 0,
        friction: 6,
        useNativeDriver: true,
      }),
    ]).start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.06,
          duration: 500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [type]);

  const palette =
    type === 'SIX'
      ? { bg: '#07193B', left: '#D91E36', bottom: '#7DD3FC', text: '#7DD3FC', sub: '#FFFFFF', tag: 'MAXIMUM • 6', title: 'SIX!' }
      : type === 'FOUR'
      ? { bg: '#FFFFFF', left: '#16A34A', bottom: '#07193B', text: '#07193B', sub: '#475569', tag: 'BOUNDARY • 4', title: 'FOUR!' }
      : { bg: '#D91E36', left: '#07193B', bottom: '#FFFFFF', text: '#FFFFFF', sub: '#FFFFFF', tag: '', title: 'WICKET!' };

  return (
    <Animated.View
      style={[
        styles.eventWrap,
        { opacity: opacityAnim, transform: [{ scale: scaleAnim }] },
      ]}
    >
      <Animated.View
        style={{
          width: 248,
          height: 76,
          backgroundColor: palette.bg,
          borderLeftWidth: 8,
          borderLeftColor: palette.left,
          borderBottomWidth: 4,
          borderBottomColor: palette.bottom,
          justifyContent: 'center',
          alignItems: 'center',
          shadowColor: '#000',
          shadowOpacity: 0.45,
          shadowRadius: 12,
          elevation: 8,
          transform: [{ scale: pulseAnim }],
        }}
      >
        <Text style={[styles.eventBigText, { color: palette.text }, type === 'WICKET' && { fontSize: 28 }]}>
          {palette.title}
        </Text>
        {palette.tag ? (
          <Text style={[styles.eventMiniTag, { color: palette.sub }]}>{palette.tag}</Text>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
};

/**
 * Portrait Trading-Card Style Player Stat Card (Openers / New Batter / New Bowler)
 * Vertical portrait layout with large profile photo & career stats 2x2 grid.
 */
export const BroadcastPlayerSideCard = ({
  kind = 'BATTER', // 'BATTER' | 'BOWLER'
  badgeLabel,
  player = {},
  stats = {},
  teamName = 'TEAM',
  align = 'left', // 'left' | 'right'
}) => {
  const slideAnim = useRef(new Animated.Value(align === 'right' ? 90 : -90)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: 0,
        friction: 7,
        tension: 95,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [player?._id, kind]);

  const isBowler = kind === 'BOWLER';
  const accent = '#07193B';
  const photoUrl = player?.photo ? getImageUrl(player.photo) : null;
  const initial = String(player?.name || 'P').trim().charAt(0).toUpperCase();

  // Prefer match ballType stats bucket if present
  const rawBt = String(stats?.ballType || '').trim();
  const byBt = player?.statsByBallType;
  let bucket = { batting: player?.batting || {}, bowling: player?.bowling || {}, career: player?.career || {} };
  if (byBt && typeof byBt === 'object' && rawBt) {
    const exact = byBt[rawBt];
    const matchKey = !exact ? Object.keys(byBt).find((k) => k.toLowerCase() === rawBt.toLowerCase()) : null;
    if (exact) bucket = exact;
    else if (matchKey && byBt[matchKey]) bucket = byBt[matchKey];
  }
  const career = bucket?.career || {};
  const bat = bucket?.batting || {};
  const bowl = bucket?.bowling || {};

  const batRuns = Number(bat.runs ?? 0);
  const batBalls = Number(bat.balls ?? 0);
  const dismissals = Math.max(0, Number(bat.innings ?? 0) - Number(bat.notOuts ?? 0));
  const batAvg = dismissals > 0 ? (batRuns / dismissals).toFixed(1) : batRuns > 0 ? batRuns.toFixed(1) : '0.0';
  const batSr = batBalls > 0 ? ((batRuns / batBalls) * 100).toFixed(0) : '0';

  const bowlWkts = Number(bowl.wickets ?? 0);
  const bowlRuns = Number(bowl.runs ?? 0);
  const bowlTotalBalls = Number(bowl.overs ?? 0) * 6 + Number(bowl.balls ?? 0);
  const bowlEcon = bowlTotalBalls > 0 ? ((bowlRuns / bowlTotalBalls) * 6).toFixed(1) : '0.0';
  const bestW = Number(bowl.bestWickets ?? 0);
  const bestR = Number(bowl.bestRuns ?? 999);
  const bowlBest = bestW > 0 && bestR < 999 ? `${bestW}-${bestR}` : `${bowlWkts}-${bowlRuns}`;

  const statItems = isBowler
    ? [
        { label: 'MAT', value: career?.matches ?? 0 },
        { label: 'WKTS', value: bowlWkts },
        { label: 'ECON', value: bowlEcon },
        { label: 'BEST', value: bowlBest },
      ]
    : [
        { label: 'MAT', value: career?.matches ?? 0 },
        { label: 'RUNS', value: batRuns },
        { label: 'AVG', value: batAvg },
        { label: 'SR', value: batSr },
      ];

  return (
    <Animated.View
      style={[
        styles.portraitCard,
        align === 'right' ? { right: 14 } : { left: 14 },
        { borderColor: accent, opacity: opacityAnim, transform: [{ translateX: slideAnim }] },
      ]}
    >
      {/* Top Badge Strip */}
      <View style={[styles.cardHead, { backgroundColor: accent }]}>
        <Text style={styles.cardHeadLabel} numberOfLines={1}>
          {badgeLabel || (isBowler ? 'BOWLER' : 'BATTER')}
        </Text>
        <Text style={styles.cardHeadTeam} numberOfLines={1}>
          {String(teamName).toUpperCase().slice(0, 6)}
        </Text>
      </View>

      {/* Large Portrait Photo Area */}
      <View style={styles.photoArea}>
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={styles.portraitPhoto} />
        ) : (
          <View style={styles.photoFallback}>
            <Text style={[styles.photoInitial, { color: accent }]}>{initial}</Text>
          </View>
        )}
        <View style={styles.photoShade} />
        <View style={styles.nameOverlay}>
          <Text style={styles.cardPlayerName} numberOfLines={1}>
            {player?.name || (isBowler ? 'Bowler' : 'Batter')}
          </Text>
          <Text style={styles.cardPlayerRole} numberOfLines={1}>
            {player?.role || (isBowler ? 'Bowler' : 'Batter')}
          </Text>
        </View>
      </View>

      {/* 2x2 Career Stats Grid */}
      <View style={styles.grid2x2}>
        {statItems.map((s) => (
          <View key={s.label} style={styles.gridCell}>
            <Text style={[styles.statValue, { color: accent }]}>{s.value}</Text>
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  eventWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  eventTextLayer: {
    position: 'absolute',
    top: 22,
    left: 88,
    right: 44,
    bottom: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  eventBigText: {
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: 1.4,
  },
  eventMiniTag: {
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 1.8,
    opacity: 0.85,
    marginTop: -2,
  },
  portraitCard: {
    position: 'absolute',
    bottom: 66,
    width: 158,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#07193B',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    zIndex: 28,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#07193B',
    borderBottomWidth: 2,
    borderBottomColor: '#D91E36',
  },
  cardHeadLabel: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  cardHeadTeam: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  photoArea: {
    width: '100%',
    height: 112,
    backgroundColor: '#CBD5E1',
    position: 'relative',
  },
  portraitPhoto: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  photoFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#CBD5E1',
  },
  photoInitial: {
    fontSize: 44,
    fontWeight: '900',
    color: '#475569',
  },
  photoShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 46,
    backgroundColor: 'rgba(7, 25, 59, 0.92)',
  },
  nameOverlay: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 6,
  },
  cardPlayerName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '900',
  },
  cardPlayerRole: {
    color: '#7DD3FC',
    fontSize: 9,
    fontWeight: '700',
  },
  grid2x2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  gridCell: {
    width: '50%',
    alignItems: 'center',
    paddingVertical: 7,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#E2E8F0',
  },
  statValue: {
    fontSize: 14,
    fontWeight: '900',
    color: '#07193B',
  },
  statLabel: {
    color: '#64748B',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginTop: 1,
  },
});
