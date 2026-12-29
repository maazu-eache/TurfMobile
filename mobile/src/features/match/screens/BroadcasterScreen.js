import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  NativeModules,
  NativeEventEmitter,
  PermissionsAndroid,
  requireNativeComponent,
  UIManager,
  ActivityIndicator,
  Platform,
  BackHandler,
  useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useTheme } from '../../../theme/theme';
import api, { getImageUrl } from '../../../api/axios';
import socketService from '../../../services/socketService';
import BroadcastScoreOverlay from '../components/BroadcastScoreOverlay';
import { showCustomAlert } from '../../../components/CustomAlert';

// Native Android RootEncoder bridge
const ScoreVerseRtmp = Platform.OS === 'android' ? NativeModules?.ScoreVerseRtmp || null : null;
const hasNativePreview =
  Platform.OS === 'android' &&
  UIManager.getViewManagerConfig &&
  UIManager.getViewManagerConfig('ScoreVerseRtmpPreview') != null;
const ScoreVerseRtmpPreview = hasNativePreview
  ? global.__ScoreVerseRtmpPreview ||
    (global.__ScoreVerseRtmpPreview = requireNativeComponent('ScoreVerseRtmpPreview'))
  : null;

const getDeviceId = () => `android-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const formatDuration = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
};

const requestBroadcastPermissions = async () => {
  if (Platform.OS !== 'android') return true;
  const result = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.CAMERA,
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  ]);
  return (
    result[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED &&
    result[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED
  );
};

const BroadcasterScreen = ({ navigation, route }) => {
  const { colors } = useTheme();
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const matchId = route.params?.matchId;
  const mode = route.params?.mode || 'scoreverse';
  const isResume = Boolean(route.params?.isResume);
  const deviceIdRef = useRef(getDeviceId());

  const [streamStatus, setStreamStatus] = useState('preparing'); // 'preparing' | 'live' | 'reconnecting' | 'ended'
  const [liveState, setLiveState] = useState(null);
  const [broadcastMeta, setBroadcastMeta] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [autoEndSec, setAutoEndSec] = useState(null);
  const [signalStrength, setSignalStrength] = useState('good'); // 'good' | 'fair' | 'poor'
  const [liveBitrateMbps, setLiveBitrateMbps] = useState(null);
  const [nativeNotice, setNativeNotice] = useState(null);

  const heartbeatRef = useRef(null);
  const timerRef = useRef(null);
  const lastBallKeyRef = useRef(null);
  const lastStrikerIdRef = useRef(null);
  const lastNonStrikerIdRef = useRef(null);
  const lastBowlerIdRef = useRef(null);
  const lastBowlerTextRef = useRef('');
  const winnerShownRef = useRef(false);
  const matchCompletedPromptedRef = useRef(false);
  const inningsBreakDataRef = useRef(null);
  const inningsBreakShownRef = useRef(false);
  const inningsBreakTimerRef = useRef(null);
  const [matchCompleted, setMatchCompleted] = useState(false);
  const [inningsBreakCard, setInningsBreakCard] = useState(null);
  const activePopupRef = useRef(null); // { type, title, sub, color }
  const popupClearTimerRef = useRef(null);

  // Safely intercept hardware Back button so pressing Back never crashes or accidentally exits live stream!
  const handleExitCleanly = useCallback(async (shouldEnd = false) => {
    try {
      ScoreVerseRtmp?.stopStream?.();
    } catch {}
    setStreamStatus('ended');
    if (shouldEnd) {
      try {
        await api.post(`/broadcast/matches/${matchId}/end`);
      } catch {}
    } else {
      api.post(`/broadcast/matches/${matchId}/heartbeat`, {
        deviceId: deviceIdRef.current,
        state: 'reconnecting',
      }).catch(() => {});
    }
    // Small delay lets Camera2 + OpenGL tear down safely before orientation changes back to Portrait
    setTimeout(() => {
      try { ScoreVerseRtmp?.setLandscapeMode?.(false); } catch {}
      setTimeout(() => navigation.goBack(), 80);
    }, 180);
  }, [matchId, navigation]);

  const confirmPermanentEnd = useCallback(() => {
    setTimeout(() => {
      showCustomAlert(
        'End Live Permanently?',
        'Once ended, you will NOT be able to go live again for this match. Only the replay will be available. Are you sure?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Yes, End Live', style: 'destructive', onPress: () => handleExitCleanly(true) },
        ]
      );
    }, 150);
  }, [handleExitCleanly]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      showCustomAlert(
        'Live Broadcast Active',
        'Do you want to pause (resume later on same YouTube link), keep streaming, or stop & end the live broadcast?',
        [
          { text: 'Keep Live', style: 'cancel' },
          { text: 'Pause & Exit', onPress: () => handleExitCleanly(false) },
          { text: 'Stop & End Live', style: 'destructive', onPress: confirmPermanentEnd },
        ]
      );
      return true;
    });
    return () => sub.remove();
  }, [handleExitCleanly, confirmPermanentEnd]);

  // Lock screen to Landscape while on BroadcasterScreen, restore Portrait on exit
  useEffect(() => {
    ScoreVerseRtmp?.setLandscapeMode?.(true);
    return () => {
      ScoreVerseRtmp?.setLandscapeMode?.(false);
    };
  }, []);

  // Push live score snapshot to native RootEncoder bitmap overlay (baked into YouTube stream!)
  useEffect(() => {
    if (!ScoreVerseRtmp?.updateOverlay || !liveState) return;
    try {
      const match = liveState?.match || liveState || {};
      const score = liveState?.score || {};
      const strikerObj = liveState?.striker || liveState?.currentBatters?.[0] || null;
      const nonStrikerObj = liveState?.nonStriker || liveState?.currentBatters?.[1] || null;
      const bowlerObj = liveState?.bowler || liveState?.currentBowler || null;
      const sStats = liveState?.strikerStats || strikerObj || {};
      const nsStats = liveState?.nonStrikerStats || nonStrikerObj || {};
      const bStats = liveState?.bowlerStats || bowlerObj || {};
      const bOvers =
        typeof bStats.overs === 'string' && bStats.overs.includes('.')
          ? bStats.overs
          : `${Number(bStats.overs ?? 0)}.${Number(bStats.balls ?? 0)}`;

      const teamA = match?.teamA || {};
      const teamB = match?.teamB || {};
      const battingId =
        typeof liveState?.battingTeam === 'string'
          ? liveState.battingTeam
          : liveState?.battingTeam?._id || '';
      const isTeamBBatting =
        battingId && teamB?._id && String(battingId) === String(teamB._id);
      const batTeamObj =
        typeof liveState?.battingTeam === 'object' && liveState.battingTeam?.name
          ? liveState.battingTeam
          : isTeamBBatting
          ? teamB
          : teamA;
      const bowlTeamObj = isTeamBBatting ? teamA : teamB;

      const batName = batTeamObj?.shortName || batTeamObj?.name || 'TEAM';
      const bowlName = bowlTeamObj?.shortName || bowlTeamObj?.name || 'OPP';
      const ballObjs = Array.isArray(liveState?.currentOverBalls) ? liveState.currentOverBalls : [];
      const ballLabels = ballObjs.map((b) =>
        typeof b === 'object' ? String(b.display ?? b.runs ?? 0) : String(b)
      );

      // Resolve player career stats strictly for this match's ballType (with overall fallback)
      const getBallTypeStats = (playerObj) => {
        const rawBt = String(match?.ballType || liveState?.ballType || '').trim();
        const byBt = playerObj?.statsByBallType;
        if (byBt && typeof byBt === 'object' && rawBt) {
          const exact = byBt[rawBt];
          if (exact) return exact;
          const lower = rawBt.toLowerCase();
          const matchKey = Object.keys(byBt).find((k) => k.toLowerCase() === lower);
          if (matchKey && byBt[matchKey]) return byBt[matchKey];
        }
        return {
          batting: playerObj?.batting || {},
          bowling: playerObj?.bowling || {},
          career: playerObj?.career || {},
        };
      };

      // Helper to build a Portrait Career Card payload for native YouTube bitmap
      const makeCard = (kind, badge, playerObj, pStats, teamStr, align) => {
        const bucket = getBallTypeStats(playerObj);
        const career = bucket?.career || {};
        const bat = bucket?.batting || {};
        const bowl = bucket?.bowling || {};
        const isBowler = kind === 'BOWLER';

        const batRuns = Number(bat.runs ?? 0);
        const batBalls = Number(bat.balls ?? 0);
        const batInn = Number(bat.innings ?? 0);
        const batNO = Number(bat.notOuts ?? 0);
        const dismissals = Math.max(0, batInn - batNO);
        const batAvg = dismissals > 0 ? (batRuns / dismissals).toFixed(1) : batRuns > 0 ? batRuns.toFixed(1) : '0.0';
        const batSr = batBalls > 0 ? ((batRuns / batBalls) * 100).toFixed(0) : '0';

        const bowlWkts = Number(bowl.wickets ?? 0);
        const bowlRuns = Number(bowl.runs ?? 0);
        const bowlTotalBalls = Number(bowl.overs ?? 0) * 6 + Number(bowl.balls ?? 0);
        const bowlEcon = bowlTotalBalls > 0 ? ((bowlRuns / bowlTotalBalls) * 6).toFixed(1) : '0.0';
        const bestW = Number(bowl.bestWickets ?? 0);
        const bestR = Number(bowl.bestRuns ?? 999);
        const bowlBest = bestW > 0 && bestR < 999 ? `${bestW}-${bestR}` : `${bowlWkts}-${bowlRuns}`;

        return {
          kind,
          badge,
          team: String(teamStr || 'TEAM'),
          align,
          name: playerObj?.name || (isBowler ? 'Bowler' : 'Batter'),
          role: playerObj?.playingRole || playerObj?.role || (isBowler ? 'Bowler' : 'Batter'),
          photo: playerObj?.photo ? getImageUrl(playerObj.photo) : '',
          s1v: String(career.matches ?? 0),
          s1l: 'MAT',
          s2v: String(isBowler ? bowlWkts : batRuns),
          s2l: isBowler ? 'WKTS' : 'RUNS',
          s3v: isBowler ? bowlEcon : batAvg,
          s3l: isBowler ? 'ECON' : 'AVG',
          s4v: isBowler ? bowlBest : batSr,
          s4l: isBowler ? 'BEST' : 'SR',
        };
      };

      // Helper to trigger center crest OR portrait side cards onto the live YouTube RTMP video
      const setNativePopup = (popupObj, durationMs = 4200) => {
        activePopupRef.current = popupObj;
        if (popupClearTimerRef.current) clearTimeout(popupClearTimerRef.current);
        popupClearTimerRef.current = setTimeout(() => {
          activePopupRef.current = null;
          if (ScoreVerseRtmp?.updateOverlay) {
            ScoreVerseRtmp.updateOverlay(JSON.stringify({
              ...basePayload,
              popupType: '',
              popupTitle: '',
              popupSub: '',
              popupColor: '',
              cards: [],
              inningsBreak: null,
            }));
          }
        }, durationMs);
      };

      const freshBowlerText = bowlerObj
        ? `${bowlerObj.name || 'Bowler'} ${bStats.wickets ?? 0}-${bStats.runs ?? bStats.runsConceded ?? 0} (${bOvers})`
        : '';
      if (freshBowlerText) {
        lastBowlerTextRef.current = freshBowlerText;
      } else if (String(score?.overs ?? '0.0') === '0.0' && ballObjs.length === 0) {
        lastBowlerTextRef.current = '';
      }

      const innNum = Number(liveState?.inningsNumber || 1);
      const maxOvers = innNum >= 3 ? 1 : Number(match?.overs || 0);
      const ovStr = String(score?.overs ?? liveState?.overs ?? '0.0');
      const ovParts = ovStr.split('.');
      const legalBalls =
        score?.legalBalls != null
          ? Number(score.legalBalls)
          : (parseInt(ovParts[0], 10) || 0) * 6 + (parseInt(ovParts[1], 10) || 0);
      const curRuns = Number(score?.runs ?? liveState?.runs ?? 0);
      const projectedScore =
        !liveState?.target && innNum % 2 === 1 && legalBalls > 0 && maxOvers > 0
          ? String(Math.round((curRuns / legalBalls) * (maxOvers * 6)))
          : '';

      const basePayload = {
        battingTeam: String(batName),
        bowlingTeam: String(bowlName),
        battingLogo: batTeamObj?.logo ? getImageUrl(batTeamObj.logo) : '',
        bowlingLogo: bowlTeamObj?.logo ? getImageUrl(bowlTeamObj.logo) : '',
        runs: curRuns,
        wickets: Number(score?.wickets ?? liveState?.wickets ?? 0),
        overs: ovStr,
        crr: String(score?.runRate ?? liveState?.runRate ?? '0.00'),
        projectedScore,
        target: liveState?.target ? String(liveState.target) : '',
        toWin: liveState?.toWin != null ? String(liveState.toWin) : '',
        ballsRemaining: liveState?.ballsRemaining != null ? String(liveState.ballsRemaining) : '',
        rrr: liveState?.requiredRunRate != null ? String(liveState.requiredRunRate) : '',
        striker: strikerObj ? `${strikerObj.name || 'Batter'} ${sStats.runs ?? 0}(${sStats.balls ?? 0})` : '',
        nonStriker: nonStrikerObj ? `${nonStrikerObj.name || 'Batter'} ${nsStats.runs ?? 0}(${nsStats.balls ?? 0})` : '',
        // Keep previous bowler visible during over breaks until the new bowler is selected
        bowler: freshBowlerText || lastBowlerTextRef.current || '',
        balls: ballLabels.join(','),
        watermark: broadcastMeta?.watermarkEnabled === false ? '' : 'Powered by ScoreVerse',
      };

      // Detect SIX / FOUR / WICKET for compact CENTER angled crest (NO player name, NO CLEAN BOWLED!)
      const lastBall = ballObjs[ballObjs.length - 1];
      const lastDisplay = lastBall && typeof lastBall === 'object' ? String(lastBall.display ?? lastBall.runs ?? '') : String(lastBall || '');
      const ballKey = `${score?.overs ?? '0.0'}-${ballObjs.length}-${lastDisplay}`;
      if (lastBallKeyRef.current !== null && ballKey !== lastBallKeyRef.current) {
        if (lastBall?.isWicket || lastBall?.type === 'wicket' || lastDisplay.toUpperCase() === 'W') {
          setNativePopup({ type: 'CENTER', title: 'WICKET!', color: '#F44336', cards: [] }, 4000);
        } else if (lastBall?.isSix || lastBall?.runs === 6 || lastDisplay === '6') {
          setNativePopup({ type: 'CENTER', title: 'SIX!', color: '#FFCC00', cards: [] }, 3800);
        } else if (lastBall?.isBoundary || lastBall?.runs === 4 || lastDisplay === '4') {
          setNativePopup({ type: 'CENTER', title: 'FOUR!', color: '#4CAF50', cards: [] }, 3500);
        }
      }
      lastBallKeyRef.current = ballKey;

      const sId = strikerObj?._id || strikerObj?.id || null;
      const nsId = nonStrikerObj?._id || nonStrikerObj?.id || null;
      const bId = bowlerObj?._id || bowlerObj?.id || null;

      const isOpeningPhase = String(score?.overs ?? '0.0') === '0.0' && ballObjs.length === 0;
      const isInningsStart =
        isOpeningPhase &&
        sId &&
        nsId &&
        !lastStrikerIdRef.current;

      // Handles 1st innings when scorer selects batters first, saves, and then selects the opening bowler!
      const isOpeningBowlerArrived = Boolean(
        isOpeningPhase &&
          sId &&
          nsId &&
          bId &&
          !lastBowlerIdRef.current &&
          lastStrikerIdRef.current
      );

      const isNewBowler =
        Boolean(lastBowlerIdRef.current && bId && String(bId) !== String(lastBowlerIdRef.current));
      const isNewStriker =
        Boolean(
          lastStrikerIdRef.current &&
            sId &&
            String(sId) !== String(lastStrikerIdRef.current) &&
            String(sId) !== String(lastNonStrikerIdRef.current)
        );
      const isNewNonStriker =
        Boolean(
          lastNonStrikerIdRef.current &&
            nsId &&
            String(nsId) !== String(lastNonStrikerIdRef.current) &&
            String(nsId) !== String(lastStrikerIdRef.current)
        );

      if (isInningsStart || isOpeningBowlerArrived) {
        const openerCards = [
          makeCard('BATTER', 'OPENER 1', strikerObj, sStats, batName, 'left'),
          makeCard('BATTER', 'OPENER 2', nonStrikerObj, nsStats, batName, 'left'),
        ];
        if (bowlerObj) {
          openerCards.push(makeCard('BOWLER', 'BOWLER', bowlerObj, bStats, bowlName, 'right'));
        }
        setNativePopup({ type: 'CARDS', title: '', color: '#07193B', cards: openerCards }, 9000);
      } else if (isNewStriker) {
        // Always show New Batter portrait card immediately (never dropped behind WICKET popup!)
        setNativePopup({
          type: 'CARDS',
          title: '',
          color: '#FFCC00',
          cards: [makeCard('BATTER', 'NEW BATTER', strikerObj, sStats, batName, 'left')],
        }, 6500);
      } else if (isNewNonStriker) {
        setNativePopup({
          type: 'CARDS',
          title: '',
          color: '#FFCC00',
          cards: [makeCard('BATTER', 'NEW BATTER', nonStrikerObj, nsStats, batName, 'left')],
        }, 6500);
      } else if (isNewBowler) {
        setNativePopup({
          type: 'CARDS',
          title: '',
          color: '#2ED573',
          cards: [makeCard('BOWLER', 'NEW BOWLER', bowlerObj, bStats, bowlName, 'right')],
        }, 6500);
      }
      // Keep previous non-null IDs so wicket/over-break nulls never block New Batter / New Bowler cards!
      if (sId) lastStrikerIdRef.current = sId;
      if (nsId) lastNonStrikerIdRef.current = nsId;
      if (bId) lastBowlerIdRef.current = bId;

      // Trigger CONGRATULATIONS {WINNER TEAM NAME} for 6 seconds when match completes
      const matchStatusVal = match?.status || liveState?.status || '';
      const isCompletedNow =
        matchCompleted || ['completed', 'abandoned', 'no_result'].includes(matchStatusVal);
      if (isCompletedNow && !winnerShownRef.current) {
        const winnerRaw = match?.result?.winner || liveState?.result?.winner || null;
        const winnerIdStr =
          typeof winnerRaw === 'object' && winnerRaw?._id
            ? String(winnerRaw._id)
            : winnerRaw
            ? String(winnerRaw)
            : '';
        let winnerTeamName = '';
        if (typeof winnerRaw === 'object' && winnerRaw?.name) {
          winnerTeamName = winnerRaw.name;
        } else if (winnerIdStr && teamA?._id && String(teamA._id) === winnerIdStr) {
          winnerTeamName = teamA.name || teamA.shortName || '';
        } else if (winnerIdStr && teamB?._id && String(teamB._id) === winnerIdStr) {
          winnerTeamName = teamB.name || teamB.shortName || '';
        } else if (liveState?.match?.result?.summary) {
          winnerTeamName = String(liveState.match.result.summary).split(' won')[0].trim();
        }
        if (winnerTeamName) {
          winnerShownRef.current = true;
          setNativePopup(
            {
              type: 'WINNER',
              title: 'CONGRATULATIONS',
              sub: winnerTeamName.toUpperCase(),
              color: '#FFCC00',
              cards: [],
            },
            6000
          );
        }
      }

      if (isCompletedNow && !matchCompletedPromptedRef.current) {
        matchCompletedPromptedRef.current = true;
        setMatchCompleted(true);
        showCustomAlert(
          'Match Completed!',
          'The match is over. Do you want to keep streaming the celebration or end the live broadcast now?',
          [
            { text: 'Keep Streaming', style: 'cancel' },
            { text: 'End Live', style: 'destructive', onPress: () => handleExitCleanly(true) },
          ]
        );
      }

      // Auto-fetch & show 1st Innings Break scorecard ONCE for 8 seconds
      // (never while a FOUR/SIX/WICKET highlight is active or once a 2nd-innings ball is bowled!)
      const scoringStateVal = String(match?.scoringState || liveState?.scoringState || '').toUpperCase();
      const activePopup = activePopupRef.current;
      const hasHighlightPopup = Boolean(
        activePopup?.type && ['FOUR', 'SIX', 'WICKET', 'WINNER', 'MILESTONE'].includes(String(activePopup.type).toUpperCase())
      );
      const isSecondInningsBallBowled =
        innNum >= 2 && (legalBalls > 0 || curRuns > 0 || Number(score?.wickets || 0) > 0);
      const isBreakMoment =
        scoringStateVal === 'INNINGS_BREAK' ||
        match?.status === 'innings_break' ||
        liveState?.status === 'innings_break' ||
        (innNum === 2 && !isSecondInningsBallBowled);

      const shouldShowInningsBreak =
        isBreakMoment && !isSecondInningsBallBowled && !hasHighlightPopup && !inningsBreakShownRef.current;

      if (shouldShowInningsBreak && !inningsBreakDataRef.current && matchId) {
        inningsBreakDataRef.current = 'loading';
        api
          .get(`/matches/${matchId}/scorecard`)
          .then((res) => {
            const scList = res?.data?.data?.scorecards || res?.data?.data || [];
            const inn1 = Array.isArray(scList) ? scList[0] : null;
            if (!inn1) {
              inningsBreakDataRef.current = null;
              return;
            }
            const maxOv = Number(match?.overs || 0);
            const tBalls = maxOv * 6;
            const rawBatting = Array.isArray(inn1?.batting) ? inn1.batting : [];
            const rawBowling = Array.isArray(inn1?.bowling) ? inn1.bowling : [];
            const batRunsSum = rawBatting.reduce((sum, b) => sum + Number(b?.runs ?? 0), 0);
            const extrasNum =
              typeof inn1?.extras === 'object'
                ? Number(inn1.extras?.total ?? 0)
                : Number(inn1?.extras ?? 0);
            const wicketsFromBat = rawBatting.filter((b) => b && (b.isOut || b.isNotOut === false)).length;
            const wicketsFromBowl = rawBowling.reduce((sum, bw) => sum + Number(bw?.wickets ?? 0), 0);
            const bowlerBallsSum = rawBowling.reduce((sum, bw) => {
              if (typeof bw?.overs === 'string' && bw.overs.includes('.')) {
                const p = bw.overs.split('.');
                return sum + (parseInt(p[0], 10) || 0) * 6 + (parseInt(p[1], 10) || 0);
              }
              return sum + Number(bw?.overs ?? 0) * 6 + Number(bw?.balls ?? 0);
            }, 0);

            const tRuns = Number(
              inn1?.innings?.totalRuns ??
              inn1?.totalRuns ??
              inn1?.runs ??
              (batRunsSum + extrasNum > 0 ? batRunsSum + extrasNum : null) ??
              (liveState?.target ? Number(liveState.target) - 1 : curRuns)
            );
            const tWickets = Number(
              inn1?.innings?.totalWickets ??
              inn1?.totalWickets ??
              inn1?.wickets ??
              Math.max(wicketsFromBat, wicketsFromBowl)
            );
            const tLegalBalls = Number(inn1?.innings?.legalBalls ?? inn1?.legalBalls ?? bowlerBallsSum);
            const computedOvers =
              tLegalBalls > 0 ? `${Math.floor(tLegalBalls / 6)}.${tLegalBalls % 6}` : String(inn1?.overs ?? ovStr);
            const computedCrr =
              tLegalBalls > 0 ? ((tRuns / tLegalBalls) * 6).toFixed(2) : String(score?.runRate ?? liveState?.runRate ?? '0.00');
            const tgt = tRuns + 1;

            const batters = rawBatting
              .filter((b) => b && (b.balls > 0 || b.runs > 0 || b.isOut || b.isNotOut === false))
              .sort((a, b) => Number(b.runs || 0) - Number(a.runs || 0))
              .slice(0, 5)
              .map((b) => ({
                name: b.player?.name || b.name || 'Batter',
                dism: (b.isOut || b.isNotOut === false) ? (b.dismissalText || b.howOut || 'out') : 'not out',
                r: String(b.runs ?? 0),
                b: String(b.balls ?? 0),
                fours: String(b.fours ?? 0),
                sixes: String(b.sixes ?? 0),
                sr: Number(b.strikeRate ?? (b.balls > 0 ? (b.runs / b.balls) * 100 : 0)).toFixed(1),
              }));
            const bowlers = rawBowling
              .filter((bw) => bw && (bw.overs > 0 || bw.balls > 0))
              .sort((a, b) => Number(b.wickets || 0) - Number(a.wickets || 0) || Number(a.runs || 0) - Number(b.runs || 0))
              .slice(0, 5)
              .map((bw) => ({
                name: bw.player?.name || bw.name || 'Bowler',
                o: typeof bw.overs === 'string' ? bw.overs : `${bw.overs ?? 0}.${bw.balls ?? 0}`,
                r: String(bw.runs ?? bw.runsConceded ?? 0),
                w: String(bw.wickets ?? 0),
                econ: Number(bw.economy ?? 0).toFixed(2),
              }));
            const extTotal =
              typeof inn1?.extras === 'object'
                ? `${inn1.extras.total ?? 0} (wd ${inn1.extras.wides ?? 0}, nb ${inn1.extras.noBalls ?? 0}, lb ${inn1.extras.legByes ?? 0})`
                : String(inn1?.extras ?? 0);
            const cardPayload = {
              battingTeam: String(batTeamObj?.name || batName),
              battingShort: String(batName),
              battingLogo: batTeamObj?.logo ? getImageUrl(batTeamObj.logo) : '',
              bowlingTeam: String(bowlTeamObj?.name || bowlName),
              score: `${tRuns}-${tWickets}`,
              overs: computedOvers,
              target: String(tgt),
              totalBalls: String(tBalls),
              extras: extTotal,
              crr: computedCrr,
              rrr: maxOv > 0 ? (tgt / maxOv).toFixed(2) : '0.00',
              batters,
              bowlers,
            };
            inningsBreakDataRef.current = cardPayload;
            setInningsBreakCard(cardPayload);
            if (inningsBreakTimerRef.current) clearTimeout(inningsBreakTimerRef.current);
            inningsBreakTimerRef.current = setTimeout(() => {
              inningsBreakShownRef.current = true;
              inningsBreakDataRef.current = null;
              setInningsBreakCard(null);
            }, 8000);
          })
          .catch(() => {
            inningsBreakDataRef.current = null;
          });
      } else if ((!shouldShowInningsBreak) && inningsBreakDataRef.current && inningsBreakDataRef.current !== 'loading') {
        if (inningsBreakTimerRef.current) {
          clearTimeout(inningsBreakTimerRef.current);
          inningsBreakTimerRef.current = null;
        }
        if (isSecondInningsBallBowled) inningsBreakShownRef.current = true;
        inningsBreakDataRef.current = null;
        setInningsBreakCard(null);
      }

      ScoreVerseRtmp.updateOverlay(JSON.stringify({
        ...basePayload,
        popupType: activePopup?.type || '',
        popupTitle: activePopup?.title || '',
        popupSub: activePopup?.sub || '',
        popupColor: activePopup?.color || '',
        cards: activePopup?.cards || [],
        inningsBreak: shouldShowInningsBreak ? (inningsBreakCard || null) : null,
      }));
    } catch {
      // ignore bitmap sync errors
    }
  }, [liveState, broadcastMeta, matchCompleted, inningsBreakCard, matchId, handleExitCleanly]);

  // Listen to native RTMP status events
  useEffect(() => {
    if (!ScoreVerseRtmp) return;
    const emitter = new NativeEventEmitter(ScoreVerseRtmp);
    const sub = emitter.addListener('onRtmpEvent', (evt) => {
      if (!evt?.type) return;
      if (evt.type === 'connected') {
        setStreamStatus('live');
        setSignalStrength('good');
      } else if (evt.type === 'bitrate') {
        const bps = Number(evt.bitrate ?? evt.message ?? 0);
        if (bps > 0) {
          setLiveBitrateMbps(
            bps >= 1_000_000 ? `${(bps / 1_000_000).toFixed(1)} Mbps` : `${Math.round(bps / 1000)} kbps`
          );
          setSignalStrength(bps >= 1_200_000 ? 'good' : bps >= 500_000 ? 'fair' : 'poor');
        }
      } else if (evt.type === 'reconnecting' || evt.type === 'disconnected' || evt.type === 'connecting') {
        setStreamStatus('reconnecting');
        setLiveBitrateMbps(null);
        setSignalStrength('poor');
      } else if (evt.type === 'auth_error' || evt.type === 'error') {
        setSignalStrength('poor');
      }
    });
    return () => sub.remove();
  }, []);

  // Load initial live score state + subscribe to Socket.IO
  useEffect(() => {
    if (!matchId) return;
    let mounted = true;

    const loadInitialScore = async () => {
      try {
        const res = await api.get(`/matches/${matchId}/live`);
        if (mounted) setLiveState(res?.data?.data || null);
      } catch {
        // Silent — socket will push updates
      }
    };
    loadInitialScore();

    socketService.joinMatch(matchId);

    const onScoreUpdate = (data) => {
      if (!mounted || !data) return;
      // Preserve match.teamA / teamB names & logos if socket payload omits them
      setLiveState((prev) => ({
        ...(prev || {}),
        ...data,
        match: {
          ...(prev?.match || {}),
          ...(data?.match || {}),
          teamA: data?.match?.teamA?.name ? data.match.teamA : prev?.match?.teamA,
          teamB: data?.match?.teamB?.name ? data.match.teamB : prev?.match?.teamB,
        },
      }));
    };
    const onBallScored = () => {
      // Immediately pull fresh live state over HTTP if socket ball-scored fires ahead of live_state_update
      if (mounted) loadInitialScore();
    };
    const onDeviceTaken = (data) => {
      if (!mounted) return;
      if (data?.newDeviceId && data.newDeviceId !== deviceIdRef.current) {
        ScoreVerseRtmp?.stopStream?.();
        setStreamStatus('ended');
        showCustomAlert(
          'Broadcast Moved',
          'This live stream was resumed on another device.',
          [{ text: 'OK', onPress: () => navigation.goBack() }]
        );
      }
    };
    const onBroadcastStatus = (data) => {
      if (!mounted || !data) return;
      setBroadcastMeta(data);
      if (data.matchCompleted) {
        setMatchCompleted(true);
      }
      if (data.status === 'ended' || data.status === 'stopped_by_admin') {
        ScoreVerseRtmp?.stopStream?.();
        setStreamStatus('ended');
        const msg =
          data.status === 'stopped_by_admin'
            ? data.stopReason || 'This broadcast was stopped by ScoreVerse Admin.'
            : 'Match completed — live broadcast ended and replay saved!';
        showCustomAlert('Broadcast Ended', msg, [{ text: 'OK', onPress: () => navigation.goBack() }]);
      }
      if (data.autoEndAt) {
        const remain = Math.max(0, Math.floor((new Date(data.autoEndAt).getTime() - Date.now()) / 1000));
        setAutoEndSec(remain);
      } else {
        setAutoEndSec(null);
      }
    };

    socketService.on('score_update', onScoreUpdate);
    socketService.on('live_state_update', onScoreUpdate);
    socketService.on('ball-scored', onBallScored);
    socketService.on('broadcast_device_taken', onDeviceTaken);
    socketService.on('broadcast_status', onBroadcastStatus);

    return () => {
      mounted = false;
      socketService.off('score_update', onScoreUpdate);
      socketService.off('live_state_update', onScoreUpdate);
      socketService.off('ball-scored', onBallScored);
      socketService.off('broadcast_device_taken', onDeviceTaken);
      socketService.off('broadcast_status', onBroadcastStatus);
    };
  }, [matchId, navigation]);

  // Start or Resume YouTube Broadcast
  useEffect(() => {
    if (!matchId) return;
    let mounted = true;

    const startOrResume = async () => {
      try {
        const hasPerm = await requestBroadcastPermissions();
        if (!hasPerm) {
          showCustomAlert(
            'Permissions Needed',
            'Please allow Camera and Microphone permissions to broadcast live.',
            [{ text: 'OK', onPress: () => navigation.goBack() }]
          );
          return;
        }

        const endpoint = isResume
          ? `/broadcast/matches/${matchId}/resume`
          : `/broadcast/matches/${matchId}/start`;

        const res = await api.post(endpoint, {
          mode,
          deviceId: deviceIdRef.current,
          rulesAccepted: true,
        });

        const payload = res?.data?.data;
        if (!mounted || !payload) return;
        setBroadcastMeta(payload);

        if (Platform.OS === 'android' && ScoreVerseRtmp?.startStream && payload.rtmpUrl && payload.streamKey) {
          // Wait for landscape rotation + OpenGlView surfaceCreated to finish before attaching camera
          setTimeout(async () => {
            if (!mounted) return;
            try {
              await ScoreVerseRtmp.startStream(payload.rtmpUrl, payload.streamKey);
              setNativeNotice(null);
            } catch (e) {
              setNativeNotice(`Camera init note: ${e?.message || 'Rebuild Android APK to activate live RTMP.'}`);
            }
          }, 700);
        } else {
          setNativeNotice(
            'Preview Mode: YouTube broadcast & live overlay are active. Rebuild Android APK once to activate live RootEncoder camera streaming.'
          );
          setStreamStatus('live');
        }
      } catch (err) {
        if (!mounted) return;
        const msg = err?.response?.data?.message || 'Could not start live broadcast.';
        showCustomAlert('Broadcast Error', msg, [{ text: 'OK', onPress: () => navigation.goBack() }]);
      }
    };

    startOrResume();

    return () => {
      mounted = false;
      ScoreVerseRtmp?.stopStream?.();
      // Mark stream as paused/reconnecting (NOT ended) if leaving screen unexpectedly without End
      api.post(`/broadcast/matches/${matchId}/heartbeat`, {
        deviceId: deviceIdRef.current,
        state: 'reconnecting',
      }).catch(() => {});
    };
  }, [matchId, mode, isResume, navigation]);

  // 30s Heartbeat Ping + Live Duration & Auto-End Countdown
  useEffect(() => {
    if (streamStatus !== 'live' && streamStatus !== 'reconnecting') return;

    timerRef.current = setInterval(() => {
      setElapsedSec((s) => s + 1);
      setAutoEndSec((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);

    heartbeatRef.current = setInterval(async () => {
      try {
        const res = await api.post(`/broadcast/matches/${matchId}/heartbeat`, {
          deviceId: deviceIdRef.current,
          state: streamStatus,
        });
        const hb = res?.data?.data;
        if (hb?.takenOver) {
          ScoreVerseRtmp?.stopStream?.();
          setStreamStatus('ended');
          navigation.goBack();
          return;
        }
        if (hb?.autoEndAt) {
          const remain = Math.max(0, Math.floor((new Date(hb.autoEndAt).getTime() - Date.now()) / 1000));
          setAutoEndSec(remain);
        }
        setSignalStrength('good');
      } catch {
        setSignalStrength('poor');
      }
    }, 30000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (heartbeatRef.current) clearInterval(heartbeatRef.current);
    };
  }, [streamStatus, matchId, navigation]);

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    ScoreVerseRtmp?.setMuted?.(next);
  };

  const handleFlipCamera = () => {
    ScoreVerseRtmp?.switchCamera?.();
  };

  const handleExtend = async () => {
    try {
      await api.post(`/broadcast/matches/${matchId}/extend`, { minutes: 10 });
      showCustomAlert('Extended', 'Added +10 minutes for post-match celebration!');
    } catch {
      // ignore
    }
  };

  const handleEndConfirm = useCallback(() => {
    showCustomAlert(
      'Live Broadcast Active',
      'Do you want to pause (resume later on the same YouTube link), keep streaming, or stop & end the live broadcast?',
      [
        { text: 'Keep Live', style: 'cancel' },
        { text: 'Pause & Exit', onPress: () => handleExitCleanly(false) },
        { text: 'Stop & End Live', style: 'destructive', onPress: confirmPermanentEnd },
      ]
    );
  }, [handleExitCleanly, confirmPermanentEnd]);

  const signalColor =
    signalStrength === 'good' ? '#2ED573' : signalStrength === 'fair' ? '#FF8F00' : '#F44336';

  return (
    <View style={styles.root}>
      <StatusBar hidden />

      {/* Live Camera Surface (Native RootEncoder OpenGlView wrapped in FrameLayout for Fabric) */}
      <View style={styles.cameraCanvas} collapsable={false}>
        {ScoreVerseRtmpPreview ? (
          <ScoreVerseRtmpPreview
            collapsable={false}
            style={{ position: 'absolute', top: 0, left: 0, width: winWidth, height: winHeight }}
          />
        ) : null}

        {streamStatus === 'preparing' ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Connecting to YouTube Live...</Text>
          </View>
        ) : nativeNotice ? (
          <View style={styles.previewNoticeBox}>
            <Icon name="video-wireless" size={32} color={colors.primary} />
            <Text style={styles.previewTitle}>LIVE BROADCAST STUDIO READY</Text>
            <Text style={styles.previewNotice}>{nativeNotice}</Text>
          </View>
        ) : null}
      </View>

      {/* Top Controls HUD */}
      <View style={styles.topBar}>
        <View style={styles.topLeft}>
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>
              {streamStatus === 'preparing' ? 'STARTING' : 'LIVE'}
            </Text>
          </View>
          <Text style={styles.timerText}>{formatDuration(elapsedSec)}</Text>
          <View style={styles.signalBadge}>
            <Icon name="wifi" size={14} color={signalColor} />
            <Text style={[styles.signalText, { color: signalColor }]}>
              {streamStatus === 'reconnecting'
                ? 'Reconnecting...'
                : liveBitrateMbps
                  ? `720p • ${liveBitrateMbps}`
                  : '720p'}
            </Text>
          </View>
        </View>

        <View style={styles.topRight}>
          <TouchableOpacity style={styles.ctrlBtn} onPress={handleFlipCamera}>
            <Icon name="camera-flip" size={20} color="#FFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.ctrlBtn, isMuted && styles.ctrlBtnMuted]}
            onPress={handleToggleMute}
          >
            <Icon name={isMuted ? 'microphone-off' : 'microphone'} size={20} color="#FFF" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.endBtn} onPress={handleEndConfirm}>
            <Icon name="stop-circle" size={18} color="#FFF" />
            <Text style={styles.endBtnText}>End</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Post-Match Banner: Keep Streaming or End Live */}
      {(matchCompleted || autoEndSec !== null) && (
        <View style={styles.autoEndBanner}>
          <Text style={styles.autoEndText}>
            {autoEndSec !== null ? (
              <>
                Match completed • Auto-ending in <Text style={{ color: '#FFCC00' }}>{formatDuration(autoEndSec)}</Text>
              </>
            ) : (
              'Match completed • Keep streaming or end broadcast?'
            )}
          </Text>
          <View style={styles.autoEndActions}>
            {autoEndSec !== null ? (
              <TouchableOpacity style={styles.extendBtn} onPress={handleExtend}>
                <Text style={styles.extendBtnText}>+10m</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.endNowBtn} onPress={handleEndConfirm}>
              <Text style={styles.endNowBtnText}>End Live</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Live TV Scoreboard Overlay (Openers / New Batter / New Bowler / 4 / 6 / WICKET) */}
      <BroadcastScoreOverlay
        liveState={liveState}
        watermarkEnabled={!ScoreVerseRtmp && broadcastMeta?.watermarkEnabled !== false}
      />
    </View>
  );
};

const createStyles = (colors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: '#000000',
    },
    cameraCanvas: {
      ...StyleSheet.absoluteFillObject,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: '#000000',
    },
    centerBox: {
      alignItems: 'center',
      gap: 12,
    },
    loadingText: {
      color: '#FFFFFF',
      fontSize: 14,
      fontWeight: '700',
    },
    previewNoticeBox: {
      alignItems: 'center',
      maxWidth: 420,
      padding: 20,
      borderRadius: 16,
      backgroundColor: 'rgba(0,0,0,0.55)',
      borderWidth: 1,
      borderColor: 'rgba(255,204,0,0.3)',
      marginBottom: 40,
    },
    previewTitle: {
      color: '#FFCC00',
      fontSize: 13,
      fontWeight: '900',
      letterSpacing: 0.7,
      marginTop: 8,
    },
    previewNotice: {
      color: 'rgba(255,255,255,0.78)',
      fontSize: 11,
      textAlign: 'center',
      marginTop: 6,
      lineHeight: 16,
    },
    topBar: {
      position: 'absolute',
      top: 12,
      left: 12,
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 20,
    },
    topLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    livePill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#E53935',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      gap: 6,
    },
    liveDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: '#FFFFFF',
    },
    liveText: {
      color: '#FFFFFF',
      fontSize: 11,
      fontWeight: '900',
      letterSpacing: 0.7,
    },
    timerText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '800',
      backgroundColor: 'rgba(0,0,0,0.55)',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
    },
    signalBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'rgba(0,0,0,0.55)',
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
    },
    signalText: {
      fontSize: 11,
      fontWeight: '800',
    },
    topRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    ctrlBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: 'rgba(0,0,0,0.62)',
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.2)',
    },
    ctrlBtnMuted: {
      backgroundColor: '#E53935',
      borderColor: '#E53935',
    },
    endBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#E53935',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      gap: 5,
    },
    endBtnText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '800',
    },
    autoEndBanner: {
      position: 'absolute',
      top: 58,
      left: 12,
      right: 12,
      backgroundColor: 'rgba(12,14,18,0.92)',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.primary,
      paddingHorizontal: 12,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 25,
    },
    autoEndText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    autoEndActions: {
      flexDirection: 'row',
      gap: 8,
    },
    extendBtn: {
      backgroundColor: colors.primary,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
    },
    extendBtnText: {
      color: '#000',
      fontSize: 11,
      fontWeight: '900',
    },
    endNowBtn: {
      backgroundColor: '#E53935',
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
    },
    endNowBtnText: {
      color: '#FFF',
      fontSize: 11,
      fontWeight: '800',
    },
  });

export default BroadcasterScreen;
