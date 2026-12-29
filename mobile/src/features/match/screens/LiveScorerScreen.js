import React, { useState, useEffect, useRef, useMemo } from 'react';
import VerifiedBadge from '../../../components/VerifiedBadge';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Animated, Dimensions, Alert, Modal, TextInput, Background, FlatList, BackHandler, Share, Platform, ImageBackground } from 'react-native';
import AppImage from '../../../components/AppImage';
import AppLoader from '../../../components/AppLoader';
import { useIsFocused } from '@react-navigation/native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from '../../../components/SolidGradient';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useDispatch, useSelector } from 'react-redux';
import { scoreBall, undoBall, fetchLiveState, addMatchScorer, setInitialPlayers, setLiveState, clearLiveState } from '../matchSlice';
import api, { BASE_URL, getImageUrl } from '../../../api/axios';
import socketService from '../../../services/socketService';
import { useTheme, Typography, Spacing, BorderRadius } from '../../../theme/theme';
import { showCustomAlert } from '../../../components/CustomAlert';
import GoldenSpinner from '../../../components/GoldenSpinner';
import SharePreviewModal from '../../tournament/components/SharePreviewModal';
import { MatchSummaryPoster } from '../../tournament/components/PosterTemplates';
import EditMatchModal from '../components/EditMatchModal';



const { width } = Dimensions.get('window');
const SCREEN_WIDTH = Dimensions.get('window').width;

// ─── 3D Animated Keypad Button ────────────────────────────────────────────────
const ScoreBtn3D = ({ onPress, style, children, lift = 5 }) => {
  const anim = useRef(new Animated.Value(0)).current;
  const [isHighlighted, setIsHighlighted] = useState(false);

  const handlePressIn = () => {
    setIsHighlighted(true);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 60, bounciness: 0 }).start();
  };
  const handlePressOut = () => {
    Animated.spring(anim, { toValue: 0, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
    setTimeout(() => {
      setIsHighlighted(false);
    }, 150);
  };

  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, lift - 1] });

  // Extract flex/layout props for the outer wrapper so the button fills its row slot
  const flatStyle = Array.isArray(style) ? Object.assign({}, ...style.map(s => s || {})) : (style || {});
  const { flex, width, height: _h, ...innerStyle } = flatStyle;

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={{ flex, width }}
    >
      <Animated.View style={[
        style,
        { flex: undefined, width: undefined, transform: [{ translateY }] }
      ]}>
        {children}
        {isHighlighted && (
          <View
            style={{
              position: 'absolute',
              top: -1,
              left: -1,
              right: -1,
              bottom: -1,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: '#FFD400',
              zIndex: 999
            }}
            pointerEvents="none"
          />
        )}
      </Animated.View>
    </TouchableOpacity>
  );
};
// ─────────────────────────────────────────────────────────────────────────────

const globalAlwaysSkipWagonWheel = {};

const LiveScorerScreen = ({ navigation, route }) => {
  const { colors, shadows, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const safeTop = Math.max(insets?.top || 0, Platform.OS === 'ios' ? 44 : 0);
  const safeBottom = Math.max(insets?.bottom || 0, Platform.OS === 'ios' ? 24 : 0);
  const styles = useMemo(() => createStyles(colors, shadows, isDark, safeTop, safeBottom), [colors, shadows, isDark, safeTop, safeBottom]);
  const matchIdRaw = route.params?.matchId || route.params?.id || route.params?.match?._id || route.params?.match;
  const cleanMatchId = socketService.cleanId(matchIdRaw);
  const matchId = cleanMatchId;
  const dispatch = useDispatch();
  const { liveState, isLoading } = useSelector((state) => state.match);
  const [isFinishing, setIsFinishing] = useState(false);
  const [scoringToast, setScoringToast] = useState(null);
  const toastTimeoutRef = useRef(null);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(6)).current;

  // Scoring Modal/Drawer states
  const [showExtrasPanel, setShowExtrasPanel] = useState(null);
  const [extraWicketToggle, setExtraWicketToggle] = useState(false);
  const [nbRunSource, setNbRunSource] = useState('bat');
  const [pendingExtraOpts, setPendingExtraOpts] = useState(null);
  const [pendingExtraScore, setPendingExtraScore] = useState(0);
  const [advWicketRuns, setAdvWicketRuns] = useState(0);
  const [selectedExtraRuns, setSelectedExtraRuns] = useState(0); // Default to 0 runs
  const [showWicketPanel, setShowWicketPanel] = useState(false);
  const [showFiveSevenModal, setShowFiveSevenModal] = useState(false);
  const [fiveSevenRuns, setFiveSevenRuns] = useState(5);

  // Wagon Wheel states
  const [showWagonWheelModal, setShowWagonWheelModal] = useState(false);
  const [wagonWheelData, setWagonWheelData] = useState(null); // { angle, distance, color }
  const [alwaysSkipWagonWheel, setAlwaysSkipWagonWheelState] = useState(globalAlwaysSkipWagonWheel[cleanMatchId] || false);

  const setAlwaysSkipWagonWheel = (val) => {
    globalAlwaysSkipWagonWheel[cleanMatchId] = val;
    setAlwaysSkipWagonWheelState(val);
  };

  const [pendingScoreOptions, setPendingScoreOptions] = useState(null);
  const [pendingRuns, setPendingRuns] = useState(0);

  // Scorer Modal
  const [showAddScorerModal, setShowAddScorerModal] = useState(false);
  const [newScorerMobile, setNewScorerMobile] = useState('');
  const [scorerSearchResult, setScorerSearchResult] = useState(null);
  const [isScorerSearching, setIsScorerSearching] = useState(false);

  const handleSearchScorer = async (mobArg) => {
    const raw = typeof mobArg === 'string' ? mobArg : newScorerMobile;
    const searchMob = String(raw || '').replace(/\D/g, '');
    if (!searchMob || searchMob.length < 7) {
      setScorerSearchResult(null);
      return;
    }
    setIsScorerSearching(true);
    setScorerSearchResult(null);
    try {
      const res = await api.get(`/users/lookup/${searchMob}`, {
        params: {
          country: currentUser?.country || 'IN',
          countryCode: currentUser?.countryCode || '+91',
        },
      });
      setScorerSearchResult(res.data?.data || { exists: false });
    } catch (e) {
      setScorerSearchResult({ exists: false });
    } finally {
      setIsScorerSearching(false);
    }
  };

  useEffect(() => {
    const digits = String(newScorerMobile || '').replace(/\D/g, '');
    if (digits.length < 7) {
      setScorerSearchResult(null);
      return;
    }
    const timer = setTimeout(() => handleSearchScorer(digits), 350);
    return () => clearTimeout(timer);
  }, [newScorerMobile]);

  const [scorerTab, setScorerTab] = useState('teamA'); // 'teamA' | 'teamB' | 'search'
  const [scorerAddingId, setScorerAddingId] = useState(null); // tracks loading per player
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showOverCompletedModal, setShowOverCompletedModal] = useState(false);
  const lastOverModalShownRef = useRef('');
  const dismissedOversRef = useRef(new Set());
  const overModalTimeoutRef = useRef(null);

  useEffect(() => {
    return () => {
      if (overModalTimeoutRef.current) {
        clearTimeout(overModalTimeoutRef.current);
      }
    };
  }, []);
  const [showEditMatchModal, setShowEditMatchModal] = useState(false);
  const [showPenaltyModal, setShowPenaltyModal] = useState(false);
  const [penaltyRuns, setPenaltyRuns] = useState('5');
  const [penaltyTeam, setPenaltyTeam] = useState('batting');
  const [showReviseModal, setShowReviseModal] = useState(false);
  const [revisedOvers, setRevisedOvers] = useState('');
  const [revisedTarget, setRevisedTarget] = useState('');
  const [showAbandonModal, setShowAbandonModal] = useState(false);
  const [abandonReason, setAbandonReason] = useState('');
  const [showDeclareWinnerModal, setShowDeclareWinnerModal] = useState(false);
  const [showStrikeModal, setShowStrikeModal] = useState(false);

  // Current User
  const currentUser = useSelector(state => state.auth.user);

  // Wicket flow state
  const [wicketType, setWicketType] = useState(null);
  const [showInningsModal, setShowInningsModal] = useState(false);


  // Advanced Wicket State
  const [showAdvancedWicketModal, setShowAdvancedWicketModal] = useState(false);
  const [advWicketType, setAdvWicketType] = useState(null);
  const [dismissedBatter, setDismissedBatter] = useState(null);
  const [primaryFielder, setPrimaryFielder] = useState(null);
  const [secondaryFielder, setSecondaryFielder] = useState(null);
  const [fielderSelectionMode, setFielderSelectionMode] = useState(null);

  // Track visual position of batters (left vs right)
  const [leftBatterId, setLeftBatterId] = useState(liveState?.striker?._id || liveState?.striker || null);
  const [rightBatterId, setRightBatterId] = useState(liveState?.nonStriker?._id || liveState?.nonStriker || null);

  // Navigation lock — prevents duplicate navigation calls when liveState fires rapidly
  const navLockRef = useRef(false);

  // Scoring lock — prevents multiple rapid taps on scoring buttons
  const [isScoring, setIsScoring] = useState(false);
  const [shareModalVisible, setShareModalVisible] = useState(false);
  const scoringLockRef = useRef(false);

  // Socket.io for Realtime updates
  const lastScoredAtRef = useRef(0); // timestamp of last ball scored — used to debounce socket overwrites
  const liveStateRef = useRef(liveState);
  const overTimelineScrollRef = useRef(null);
  useEffect(() => {
    liveStateRef.current = liveState;
  }, [liveState]);

  const getOversTotalBalls = (oversStr) => {
    if (!oversStr) return 0;
    const parts = String(oversStr).split('.');
    const overs = parseInt(parts[0], 10) || 0;
    const balls = parseInt(parts[1], 10) || 0;
    return (overs * 6) + balls;
  };

  const isStateNewer = (currentState, newState) => {
    if (!currentState) return true;
    if (newState.isUndo) return true;
    const currentInnings = currentState.inningsNumber || 1;
    const newInnings = newState.inningsNumber || 1;
    if (newInnings > currentInnings) return true;
    if (newInnings < currentInnings) return false;

    const currentOvers = currentState.score?.overs || '0.0';
    const newOvers = newState.score?.overs || '0.0';

    const currentBalls = getOversTotalBalls(currentOvers);
    const newBalls = getOversTotalBalls(newOvers);

    if (newBalls > currentBalls) return true;
    if (newBalls < currentBalls) return false;

    const currentRuns = currentState.score?.runs || 0;
    const newRuns = newState.score?.runs || 0;
    if (newRuns > currentRuns) return true;
    if (newRuns < currentRuns) return false;

    const currentWickets = currentState.score?.wickets || 0;
    const newWickets = newState.score?.wickets || 0;
    if (newWickets > currentWickets) return true;
    if (newWickets < currentWickets) return false;

    // If legal balls, runs, and wickets are identical, check if newState has more deliveries in this over (e.g. extras like NB/WD)
    const currentBallsCount = currentState.currentOverBalls?.length || 0;
    const newBallsCount = newState.currentOverBalls?.length || 0;
    if (newBallsCount > currentBallsCount) return true;

    if (newState.ballEvent && !currentState.ballEvent) return true;

    return false;
  };

  useEffect(() => {
    if (!cleanMatchId) return;

    socketService.remoteLog('LiveScorerScreen', `Joined Match Room: match_${cleanMatchId}`);
    socketService.joinMatch(cleanMatchId);

    const handleScoreUpdate = (data) => {
      if (!data || (!data.match && !data.isDelta)) {
        socketService.remoteLog('LiveScorerScreen', 'Socket Score Update Ignored: No match data');
        return;
      }

      const updateMatchId = socketService.cleanId(data?.match?._id || data?.matchId || data);
      const activeCleanId = socketService.cleanId(cleanMatchId);
      if (activeCleanId && updateMatchId && activeCleanId !== updateMatchId) return;

      const currentLiveState = liveStateRef.current;
      if (!isStateNewer(currentLiveState, data)) {
        socketService.remoteLog('LiveScorerScreen', `Socket Update Ignored: Stale event received`);
        return;
      }

      // Skip socket updates for 1.5 seconds after we score to protect our optimistic UI
      // But allow updates if the innings or match is completed (terminal state change)
      const isCompleteUpdate = data.isInningsComplete || data.isMatchComplete || data.isUndo;
      const msSinceScore = Date.now() - lastScoredAtRef.current;
      if (msSinceScore < 1500 && !isCompleteUpdate) {
        socketService.remoteLog('LiveScorerScreen', 'Socket Update Skipped (optimistic state active)');
        return;
      }

      // If user has already selected a bowler for the new over, ignore lagging over-completion socket events
      if (currentLiveState?.bowler && !currentLiveState?.needsBowler && data?.needsBowler && !data?.bowler) {
        socketService.remoteLog('LiveScorerScreen', 'Socket Update Ignored: Stale over-completion event');
        return;
      }

      // Also ignore stale events from before the bowler change
      if (currentLiveState?.bowler && data?.bowler && typeof currentLiveState.bowler === 'object' && typeof data.bowler === 'object') {
        if (currentLiveState.bowler._id !== data.bowler._id) {
          // Check if we recently selected a bowler (within 2 seconds)
          const msSinceScore = Date.now() - lastScoredAtRef.current;
          if (msSinceScore < 2000) {
            socketService.remoteLog('LiveScorerScreen', 'Socket Update Ignored: Stale bowler data');
            return;
          }
        }
      }

      // Prevent stale background socket events from reverting bowler selection at the start of an over
      if (currentLiveState?.bowler && !data?.bowler && data?.needsBowler) {
        socketService.remoteLog('LiveScorerScreen', 'Socket Update Ignored: Stale between-overs state reverting active bowler');
        return;
      }

      const runs = data?.score?.runs ?? data?.teamAScore?.runs ?? 0;
      const wickets = data?.score?.wickets ?? data?.teamAScore?.wickets ?? 0;
      const overs = data?.score?.overs ?? data?.teamAScore?.overs ?? '0.0';

      socketService.remoteLog('LiveScorerScreen', `Socket Score Update Received | Score: ${runs}/${wickets} (${overs} Ov)`, { matchId: updateMatchId });
      dispatch(setLiveState(data));
    };

    const handleScorerAssigned = (data) => {
      const updateMatchId = socketService.cleanId(data?.matchId);
      const activeCleanId = socketService.cleanId(cleanMatchId);
      if (activeCleanId && updateMatchId && activeCleanId !== updateMatchId) {
        return;
      }
      if (data.activeScorerId && String(data.activeScorerId) !== String(currentUser?._id || currentUser?.id)) {
        socketService.remoteLog('LiveScorerScreen', `Scoring reassigned to another user. Exiting scoring.`);
        showCustomAlert('Access Transferred', 'Scoring has been reassigned to another user. You no longer have scoring control.');
        navigation.reset({ index: 0, routes: [{ name: 'MatchSummary', params: { matchId: cleanMatchId } }] });
      }
    };

    const unsubscribeScore = socketService.onScoreUpdate(handleScoreUpdate);
    const unsubscribeScorer = socketService.on('scorer_assigned', handleScorerAssigned);
    dispatch(fetchLiveState(cleanMatchId));

    const unsubscribeFocus = navigation.addListener('focus', () => {
      console.log(`⚡ [Frontend Scorer] Re-joining Match Room on focus: match_${cleanMatchId}`);
      socketService.joinMatch(cleanMatchId);
      if (!route.params?.skipFocusFetch) {
        dispatch(fetchLiveState(cleanMatchId));
      } else {
        navigation.setParams({ skipFocusFetch: false });
      }
    });

    const unsubscribeBlur = navigation.addListener('blur', () => {
      console.log(`⚡ [Frontend Scorer] Leaving Match Room on blur: match_${cleanMatchId}`);
      socketService.leaveMatch(cleanMatchId);
    });

    return () => {
      unsubscribeFocus();
      unsubscribeBlur();
      unsubscribeScore();
      unsubscribeScorer();
      socketService.leaveMatch(cleanMatchId);
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, [dispatch, cleanMatchId, navigation, currentUser?._id, currentUser?.id, route.params?.skipFocusFetch]);

  // Reset nav lock every time this screen comes into focus (e.g. after returning from player selection)
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      if (route.params?.skipAutoBowler || route.params?.skipFocusFetch) {
        navLockRef.current = true;
        navigation.setParams({ skipAutoBowler: false, skipFocusFetch: false });
      } else {
        navLockRef.current = false;
      }
      if (route.params?.bowlerSelectedTime) {
        lastScoredAtRef.current = route.params.bowlerSelectedTime;
        navigation.setParams({ bowlerSelectedTime: null });
      }
    });
    return unsubscribe;
  }, [navigation, route.params?.skipAutoBowler, route.params?.skipFocusFetch]);

  // Enforce Active Scorer Exclusivity
  useEffect(() => {
    if (!isFocused) return;
    if (liveState?.match && currentUser?._id) {
      const liveMatchId = socketService.cleanId(liveState?.match?._id || liveState?.matchId || liveState?.match);
      if (cleanMatchId && liveMatchId && cleanMatchId !== liveMatchId) return;

      const match = liveState.match;
      const activeScorerId =
        (typeof match.activeScorerId === 'object' ? match.activeScorerId?._id : match.activeScorerId) ||
        (typeof match.creator === 'object' ? match.creator?._id : match.creator) ||
        (typeof match.organizerId === 'object' ? match.organizerId?._id : match.organizerId);

      if (activeScorerId && String(activeScorerId) !== String(currentUser._id)) {
        showCustomAlert('Access Transferred', 'You have transferred scoring rights. You are no longer the active scorer.');
        navigation.reset({ index: 0, routes: [{ name: 'MatchSummary', params: { matchId: cleanMatchId } }] });
      }
    }
  }, [liveState?.match?.activeScorerId, liveState?.match?.organizerId, liveState?.match?.creator, currentUser?._id, navigation, cleanMatchId, isFocused]);

  // Self-correcting reset: release nav lock when active bowler/batters are successfully set
  useEffect(() => {
    if (!liveState) return;
    const needsBatter = (!liveState.striker || !liveState.nonStriker);
    const batterOk = !needsBatter;
    const bowlerOk = !liveState.needsBowler || liveState.bowler;
    if (batterOk && bowlerOk) {
      navLockRef.current = false;
    }
  }, [liveState?.needsBowler, liveState?.bowler, liveState?.striker, liveState?.nonStriker]);

  useEffect(() => {
    if (route.params?.isAmbiguousStrike) {
      setShowStrikeModal(true);
      navigation.setParams({ isAmbiguousStrike: false });
    }
  }, [route.params?.isAmbiguousStrike]);

  useEffect(() => {
    if (route.params?.initialAction && typeof handleSettingsAction === 'function') {
      // Defer execution slightly to ensure LiveScorerScreen is mounted
      setTimeout(() => {
        handleSettingsAction(route.params.initialAction);
      }, 500);
    }
  }, [route.params?.initialAction]);


  const handleBackPress = () => {
    navigation.navigate('MatchSummary', { matchId });
    return true;
  };

  useEffect(() => {
    const backHandler = BackHandler.addEventListener(
      'hardwareBackPress',
      handleBackPress
    );

    return () => backHandler.remove();
  }, [navigation]);

  useEffect(() => {
    if (!isFocused) return;
    if (liveState?.match && currentUser) {
      const liveMatchId = socketService.cleanId(liveState?.match?._id || liveState?.matchId || liveState?.match);
      if (cleanMatchId && liveMatchId && cleanMatchId !== liveMatchId) return;

      const rawActiveScorerId = liveState.match.activeScorerId;
      // activeScorerId may be a populated object {_id, name} or a raw ID string
      const activeScorerId =
        (typeof rawActiveScorerId === 'object' ? rawActiveScorerId?._id : rawActiveScorerId) ||
        (typeof liveState.match.creator === 'object' ? liveState.match.creator?._id : liveState.match.creator) ||
        (typeof liveState.match.organizerId === 'object' ? liveState.match.organizerId?._id : liveState.match.organizerId);
      if (activeScorerId && String(activeScorerId) !== String(currentUser._id)) {
        showCustomAlert(
          'Scoring Transferred',
          'Scoring has been transferred to another scorer.',
          [{ text: 'OK', onPress: () => navigation.navigate('MatchSummary', { matchId }) }]
        );
      }
    }
  }, [liveState?.match?.activeScorerId, liveState?.match?.organizerId, liveState?.match?.creator, currentUser?._id, isFocused, cleanMatchId, matchId]);

  const creatorId = typeof liveState?.match?.creator === 'object' ? liveState?.match?.creator?._id : liveState?.match?.creator;
  const isCreator = String(creatorId) === String(currentUser?._id);

  const isMatchActive = useMemo(
    () => !['completed', 'abandoned'].includes(liveState?.match?.status),
    [liveState?.match?.status]
  );

  const isScorer = useMemo(() => {
    const creator = typeof liveState?.match?.creator === 'object'
      ? liveState?.match?.creator?._id
      : liveState?.match?.creator;
    const creatorMatch = String(creator) === String(currentUser?._id);

    // match.organizerId = permanent match manager; always retains access even after delegating scoring
    const organizerId = typeof liveState?.match?.organizerId === 'object'
      ? liveState?.match?.organizerId?._id
      : liveState?.match?.organizerId;
    const isMatchOrganizer = String(organizerId) === String(currentUser?._id);

    const activeScorer = typeof liveState?.match?.activeScorerId === 'object'
      ? liveState?.match?.activeScorerId?._id
      : liveState?.match?.activeScorerId;
    const activeScorerMatch = Boolean(activeScorer && String(activeScorer) === String(currentUser?._id));

    const scorerMatch = liveState?.match?.scorers?.some(s => {
      // scorers array items are { userId: ObjectId|PopulatedUser, addedBy, addedAt }
      const sId = s?.userId
        ? (typeof s.userId === 'object' ? s.userId?._id : s.userId)
        : (typeof s === 'object' ? s?._id : s);
      return String(sId) === String(currentUser?._id);
    });

    // Check tournament organizers/scorers
    const t = liveState?.match?.tournament;
    let tournamentScorer = false;
    if (t) {
      const isOrganizer = typeof t.organizer === 'object' ? String(t.organizer?._id) === String(currentUser?._id) : String(t.organizer) === String(currentUser?._id);
      const isCoOrganizer = t.coOrganizers?.some(c => (typeof c === 'object' ? String(c?._id) : String(c)) === String(currentUser?._id));
      const isTScorer = t.scorers?.some(s => (typeof s === 'object' ? String(s?._id) : String(s)) === String(currentUser?._id));
      tournamentScorer = isOrganizer || isCoOrganizer || isTScorer;
    }

    return (creatorMatch || isMatchOrganizer || activeScorerMatch || scorerMatch || tournamentScorer);
  }, [liveState?.match?.creator, liveState?.match?.organizerId, liveState?.match?.activeScorerId, liveState?.match?.scorers, liveState?.match?.tournament, currentUser?._id]);

  const isBeforeFirstBall = useMemo(() => {
    const status = liveState?.match?.status || match?.status;
    if (['scheduled', 'toss_done'].includes(status)) return true;
    const currentInningsNum = liveState?.inningsNumber || liveState?.currentInnings || match?.currentInnings || 1;
    if (currentInningsNum > 1) return false;
    const totalBalls = liveState?.score?.totalBalls !== undefined
      ? liveState.score.totalBalls
      : (() => {
          const [o, b] = String(liveState?.score?.overs || '0.0').split('.');
          return (parseInt(o || '0', 10) * 6) + parseInt(b || '0', 10);
        })();
    const oversStr = String(liveState?.score?.overs || '0.0');
    const currentOverBalls = (liveState?.currentOver?.balls || []).filter(b => !b?.isDeleted);
    return totalBalls === 0 && (oversStr === '0.0' || oversStr === '0') && currentOverBalls.length === 0;
  }, [liveState?.match?.status, match?.status, liveState?.inningsNumber, liveState?.currentInnings, match?.currentInnings, liveState?.score?.totalBalls, liveState?.score?.overs, liveState?.currentOver?.balls]);

  const tossSummaryText = useMemo(() => {
    const m = liveState?.match || match;
    if (!m?.toss?.winner) return null;
    const winnerId = String(typeof m.toss.winner === 'object' ? (m.toss.winner._id || m.toss.winner.id) : m.toss.winner);
    const teamAId = String(m.teamA?._id || m.teamA?.id || m.teamA || '');
    const winnerName = typeof m.toss.winner === 'object' && m.toss.winner.name
      ? m.toss.winner.name
      : (winnerId === teamAId ? m.teamA?.name : m.teamB?.name);
    if (!winnerName) return null;
    return `${winnerName} won toss & elected to ${m.toss.choice || 'bat'}`;
  }, [liveState?.match, match]);

  const getLocalMatchSummary = (completedReason) => {
    if (match?.result?.summary) return match.result.summary;
    if (!liveState || !match) return '';
    const teamAScore = liveState.teamAScore || { runs: 0, wickets: 0 };
    const teamBScore = liveState.teamBScore || { runs: 0, wickets: 0 };

    const normalizeId = (id) => typeof id === 'object' && id !== null ? (id._id || id).toString() : (id || '').toString();
    const teamAId = normalizeId(match.teamA._id);
    const teamBId = normalizeId(match.teamB._id);
    const maxWickets = match.wickets || 10;
    const dlsSuffix = liveState.isDlsTarget ? ' (DLS Method)' : '';
    const fallbackStr = `Reason: ${completedReason === 'all_out' ? 'All Out' : completedReason === 'overs_completed' ? 'Overs Completed' : completedReason === 'target_achieved' ? 'Target Achieved' : 'Completed'}`;

    const inningsList = liveState.innings || liveState.match?.innings || match?.innings || [];
    const isSuperOver = liveState.inningsNumber >= 3;

    // For Super Over: use current super over innings pair and their actual scores
    if (isSuperOver) {
      const currInn = liveState.inningsNumber || 3;
      const soInn1Num = currInn % 2 === 0 ? currInn - 1 : currInn;
      const soInn2Num = currInn % 2 === 0 ? currInn : currInn + 1;
      const soInn1 = inningsList.find(i => i.inningsNumber === soInn1Num);
      const soInn2 = inningsList.find(i => i.inningsNumber === soInn2Num);

      const soTarget = liveState.target || (soInn1 ? (soInn1.totalRuns || 0) + 1 : null);
      const currentRuns = liveState.score?.runs ?? 0;

      // If chase innings and runs match target - 1, it's definitely tied
      if (currInn % 2 === 0 && soTarget && currentRuns === soTarget - 1) {
        return 'Match Tied (Super Over)';
      }

      if (!soInn1) {
        if (currInn % 2 === 0 && soTarget && currentRuns === soTarget - 1) {
          return 'Match Tied (Super Over)';
        }
        return fallbackStr;
      }

      const soFirstTeamId = normalizeId(soInn1.battingTeam);
      const soFirstTeamName = soFirstTeamId === teamAId ? match.teamA.name : match.teamB.name;
      const soSecondTeamName = soFirstTeamId === teamAId ? match.teamB.name : match.teamA.name;
      const soFirstScore = soInn1.totalRuns || 0;
      const soSecondScore = soInn2 ? (soInn2.totalRuns || 0) : (
        // If inn4 not saved yet, use live score of whichever team is currently batting
        soFirstTeamId === teamAId ? teamBScore.runs : teamAScore.runs
      );
      const soSecondWickets = soInn2 ? (soInn2.totalWickets || 0) : (
        soFirstTeamId === teamAId ? teamBScore.wickets : teamAScore.wickets
      );

      const resolvedTarget = soTarget || (soFirstScore + 1);
      if (soSecondScore >= resolvedTarget) {
        const margin = maxWickets - soSecondWickets;
        return `${soSecondTeamName} won by ${margin} wicket${margin !== 1 ? 's' : ''} (Super Over)`;
      } else if (soSecondScore === resolvedTarget - 1) {
        return 'Match Tied (Super Over)';
      } else {
        const margin = resolvedTarget - 1 - soSecondScore;
        return `${soFirstTeamName} won by ${margin} run${margin !== 1 ? 's' : ''} (Super Over)`;
      }
    }

    // Normal match: use toss to determine who batted first
    let firstInningsBattingTeamId = null;
    if (match.toss && match.toss.winner) {
      const winnerId = typeof match.toss.winner === 'object' ? match.toss.winner._id : match.toss.winner;
      if (match.toss.choice === 'bat') {
        firstInningsBattingTeamId = winnerId;
      } else {
        firstInningsBattingTeamId = winnerId.toString() === teamAId ? match.teamB._id : match.teamA._id;
      }
    } else {
      const firstInnings = inningsList.find(i => i.inningsNumber === 1);
      if (firstInnings) firstInningsBattingTeamId = firstInnings.battingTeam;
    }

    if (!firstInningsBattingTeamId) return fallbackStr;

    const firstBattedId = normalizeId(firstInningsBattingTeamId);
    const teamABattedFirst = firstBattedId === teamAId;

    const scoreFirst = teamABattedFirst ? teamAScore : teamBScore;
    const scoreSecond = teamABattedFirst ? teamBScore : teamAScore;
    const firstTeamName = teamABattedFirst ? match.teamA.name : match.teamB.name;
    const secondTeamName = teamABattedFirst ? match.teamB.name : match.teamA.name;

    const target = liveState.target || (scoreFirst.runs + 1);

    if (scoreSecond.runs >= target) {
      const margin = maxWickets - scoreSecond.wickets;
      return `${secondTeamName} won by ${margin} wicket${margin !== 1 ? 's' : ''}${dlsSuffix}`;
    } else if (scoreSecond.runs === target - 1) {
      return `Match Tied${dlsSuffix}`;
    } else {
      const margin = target - 1 - scoreSecond.runs;
      return `${firstTeamName} won by ${margin} run${margin !== 1 ? 's' : ''}${dlsSuffix}`;
    }
  };

  const { isInningsComplete, isMatchComplete, completedReason } = liveState || {};
  const isTargetAchieved = liveState?.inningsNumber % 2 === 0 && liveState?.toWin !== null && liveState?.toWin <= 0;
  const showInningsComplete = isInningsComplete || isMatchComplete || isTargetAchieved;

  const isMatchTied = useMemo(() => {
    if (!liveState) return false;
    const innNum = liveState.inningsNumber || 1;
    // Only even innings (chase innings: 2, 4, 6, etc.) can result in a tie
    if (innNum % 2 !== 0) return false;

    // Must be innings complete, match complete, or target/overs reached
    if (!showInningsComplete) return false;

    // If target achieved (runs >= target), it's a win, not a tie
    if (isTargetAchieved) return false;

    const currentRuns = liveState.score?.runs ?? 0;
    const target = liveState.target;

    // 1. Target check: if current runs is target - 1
    if (target !== null && target !== undefined) {
      if (currentRuns === target - 1) {
        return true;
      }
    }

    // 2. toWin check: if toWin is exactly 1 when innings complete
    if (liveState.toWin === 1) {
      return true;
    }

    // 3. Match summary string check
    const summary = getLocalMatchSummary(completedReason);
    if (summary && summary.toLowerCase().includes('match tied')) {
      return true;
    }

    return false;
  }, [liveState, showInningsComplete, isTargetAchieved, completedReason, getLocalMatchSummary]);

  useEffect(() => {
    if (!isFocused) return;
    if (!liveState) return;
    const liveMatchId = socketService.cleanId(liveState?.match?._id || liveState?.matchId || liveState?.match);
    if (cleanMatchId && liveMatchId && cleanMatchId !== liveMatchId) return;

    // Prevent rapid repeated navigations
    if (navLockRef.current) return;

    // 1. Innings break — navigate to player selection ONLY if players haven't been set yet.
    //    If striker + nonStriker + bowler are already set, scoring has started and we should
    //    NOT re-navigate even if match.status hasn't flipped to 'in_progress' in DB yet
    //    (race window between set_players socket and buildLiveState DB re-fetch).
    if (liveState.match?.status === 'innings_break') {
      const allPlayersSet = liveState.striker && liveState.nonStriker && liveState.bowler;
      if (isScorer && !allPlayersSet) {
        navLockRef.current = true;
        navigation.navigate('MatchPlayerSelection', { matchId });
      }
    } else if (liveState.match?.status === 'in_progress') {
      // 2. Innings/Match complete — stay on live screen, show End Innings / Match Complete UI.
      //    DO NOT navigate to batter selection or bowler selection.
      if (isInningsComplete || isMatchComplete) {
        return;
      }

      const needsBatter = (!liveState.striker || !liveState.nonStriker);

      if (needsBatter) {
        if (isScorer) {
          navLockRef.current = true;
          const lastBall = liveState.ballEvent;
          let isAmbiguousStrike = false;
          if (lastBall && lastBall.wicket) {
            const wType = lastBall.wicket.type;
            if (['run_out', 'cheating', 'obstructing_field', 'retired_hurt', 'retired_out'].includes(wType)) {
              isAmbiguousStrike = true;
            }
          }
          setTimeout(() => {
            navigation.navigate('MatchPlayerSelection', { matchId, isAmbiguousStrike });
          }, 50);
        }
      } else if (liveState.needsBowler && !liveState.bowler && !needsBatter && liveState.score?.overs === '0.0') {
        if (isScorer) {
          navLockRef.current = true;
          setTimeout(() => {
            navigation.navigate('SelectBowler', { matchId });
          }, 50);
        }
      }
    }
  }, [liveState?.match?.status, liveState?.striker, liveState?.nonStriker, liveState?.needsBowler, liveState?.bowler, liveState?.isInningsComplete, liveState?.isMatchComplete, isScorer, matchId, cleanMatchId, navigation, isFocused]);

  const submitPenaltyRuns = async () => {
    try {
      const activeId = cleanMatchId || matchId;
      await api.post(`/matches/${activeId}/penalty`, {
        runs: Number(penaltyRuns),
        team: penaltyTeam // 'batting' or 'fielding'
      });
      setShowPenaltyModal(false);
      dispatch(fetchLiveState(activeId));
      showCustomAlert('Success', `${penaltyRuns} penalty runs added`);
    } catch (e) {
      showCustomAlert('Error', e.response?.data?.message || `Failed to add penalty runs: ${e.message || e}`);
    }
  };

  const submitReviseMatch = async () => {
    try {
      await api.post(`/matches/${matchId}/revise`, {
        revisedOvers: Number(revisedOvers)
      });
      setShowReviseModal(false);
      dispatch(fetchLiveState(matchId));
      showCustomAlert('Success', 'Match revised successfully');
    } catch (e) {
      showCustomAlert('Error', 'Failed to revise match');
    }
  };

  // Track visual position of batters — must be above early returns to satisfy Rules of Hooks
  const striker = liveState?.striker;
  const nonStriker = liveState?.nonStriker;

  useEffect(() => {
    if (!striker && !nonStriker) {
      setLeftBatterId(null);
      setRightBatterId(null);
      return;
    }

    const sId = striker?._id || striker;
    const nsId = nonStriker?._id || nonStriker;

    if (!leftBatterId && !rightBatterId) {
      setLeftBatterId(sId);
      setRightBatterId(nsId);
    } else {
      const activeIds = [sId, nsId].filter(Boolean);
      const isLeftOnField = activeIds.includes(leftBatterId);
      const isRightOnField = activeIds.includes(rightBatterId);

      if (!isLeftOnField && isRightOnField) {
        const newBatterId = activeIds.find(id => id !== rightBatterId);
        setLeftBatterId(newBatterId);
      } else if (isLeftOnField && !isRightOnField) {
        const newBatterId = activeIds.find(id => id !== leftBatterId);
        setRightBatterId(newBatterId);
      } else if (!isLeftOnField && !isRightOnField) {
        setLeftBatterId(sId);
        setRightBatterId(nsId);
      }
    }
  }, [striker, nonStriker, leftBatterId, rightBatterId]);

  // ── Scoreboard UI (memoized here ABOVE early returns to satisfy Rules of Hooks) ──
  const scoreBoardUI = useMemo(() => {
    const s = liveState?.score;
    const m = liveState?.match;
    const rawRrr = liveState?.requiredRunRate;
    const rrr = (rawRrr !== undefined && rawRrr !== null && !isNaN(parseFloat(rawRrr)))
      ? parseFloat(rawRrr).toFixed(2)
      : '0.00';
    const tw = liveState?.toWin;
    const br = liveState?.ballsRemaining;
    const dls = liveState?.isDlsTarget;
    const dlsPar = liveState?.dlsParScore;
    const battingTeam = liveState?.battingTeam;
    const inningsNum = liveState?.inningsNumber;
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => navigation.navigate('MatchSummary', { matchId, initialTab: 'Scorecard' })}
        style={styles.scoreBoard}
      >
        <View style={styles.scoreBoardDivider} />
        <View style={styles.mainScore}>
          <Text style={styles.runs}>{s?.runs || 0}</Text>
          <View style={styles.scoreRight}>
            <Text style={styles.wickets}>/{s?.wickets || 0}</Text>
            <Text style={styles.oversText}>{s?.overs || '0.0'} / {inningsNum >= 3 ? 1 : m?.overs} ov</Text>
          </View>
        </View>
        {isBeforeFirstBall ? (
          <View style={styles.tossBanner}>
            <View style={styles.tossBannerLeft}>
              <Icon name="hand-coin" size={15} color={colors.primary} />
              <Text style={styles.tossBannerText} numberOfLines={1}>
                {tossSummaryText || 'Toss completed'}
              </Text>
            </View>
          </View>
        ) : null}
        {inningsNum % 2 !== 0 ? (
          <View style={styles.statsPill}>
            <Text style={styles.statsPillText}>{(() => {
              const [o, b] = String(s?.overs || '0.0').split('.');
              const totalBalls = parseInt(o || 0) * 6 + parseInt(b || 0);
              const crr = totalBalls > 0 ? ((s?.runs || 0) / totalBalls) * 6 : 0;
              return `CRR  ${crr.toFixed(2)}`;
            })()}</Text>
          </View>
        ) : null}
        {inningsNum % 2 === 0 && tw !== null ? (
          tw <= 0 ? (
            <View style={[styles.chaseStrip, { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }]}>
              <Icon name="trophy" size={16} color="#FFD54F" style={{ marginRight: 6 }} />
              <Text style={[styles.chaseStripHighlight, { fontSize: 14 }]}>Target Reached!</Text>
            </View>
          ) : (
            <View style={styles.chaseStrip}>
              {/* Row 1: Need X runs from Y balls */}
              <View style={styles.chaseNeedRow}>
                <Text style={styles.chaseNeedLabel}>Need </Text>
                <Text style={styles.chaseNeedRuns}>{tw}</Text>
                <Text style={styles.chaseNeedLabel}> runs from </Text>
                <Text style={styles.chaseNeedRuns}>{br}</Text>
                <Text style={styles.chaseNeedLabel}> balls{dls ? <Text style={styles.chaseDlsTag}> (DLS)</Text> : null}</Text>
              </View>
              {/* Row 2: Target | CRR | RRR pills */}
              <View style={styles.chaseMetaRow}>
                <View style={styles.chaseMetaPill}>
                  <Text style={styles.chaseMetaLabel}>Target</Text>
                  <Text style={styles.chaseMetaValue}>{(s?.runs || 0) + tw}</Text>
                </View>
                <View style={styles.chaseMetaDot} />
                <View style={styles.chaseMetaPill}>
                  <Text style={styles.chaseMetaLabel}>CRR</Text>
                  <Text style={styles.chaseMetaValue}>{(() => {
                    const [o, b] = String(s?.overs || '0.0').split('.');
                    const totalBalls = parseInt(o || 0) * 6 + parseInt(b || 0);
                    return (totalBalls > 0 ? ((s?.runs || 0) / totalBalls) * 6 : 0).toFixed(2);
                  })()}</Text>
                </View>
                <View style={styles.chaseMetaDot} />
                <View style={styles.chaseMetaPill}>
                  <Text style={styles.chaseMetaLabel}>RRR</Text>
                  <Text style={styles.chaseMetaValue}>{rrr}</Text>
                </View>
              </View>
              {/* DLS Par line */}
              {dlsPar !== null && dlsPar > 0 ? (() => {
                const isAhead = s?.runs > dlsPar;
                const isBehind = s?.runs < dlsPar;
                const color = isAhead ? '#22c55e' : isBehind ? '#ef4444' : colors.textSecondary;
                const statusText = isAhead ? 'Ahead' : isBehind ? 'Behind' : 'On Par';
                const statusIcon = isAhead ? '▲' : isBehind ? '▼' : '=';
                const battingName = battingTeam === m?.teamA?._id ? m?.teamA?.name : m?.teamB?.name;
                const fieldingName = battingTeam === m?.teamA?._id ? m?.teamB?.name : m?.teamA?.name;
                const safeTeam = isAhead ? battingName : (isBehind ? fieldingName : null);
                return (
                  <View style={[styles.chaseDlsParRow, { borderColor: color + '40', backgroundColor: color + '12' }]}>
                    <Text style={[styles.chaseDlsParText, { color }]}>
                      {statusIcon} DLS Par {Math.round(dlsPar)} — {statusText}{safeTeam ? ` (${safeTeam} safe)` : ''}
                    </Text>
                  </View>
                );
              })() : null}
            </View>
          )
        ) : null}
      </TouchableOpacity>
    );
  }, [navigation, matchId, liveState?.battingTeam, liveState?.inningsNumber, liveState?.score?.runs, liveState?.score?.wickets, liveState?.score?.overs, liveState?.requiredRunRate, liveState?.toWin, liveState?.ballsRemaining, liveState?.isDlsTarget, liveState?.dlsParScore, liveState?.match?.teamA?.name, liveState?.match?.teamB?.name, liveState?.match?.overs, isBeforeFirstBall, tossSummaryText, isCreator, isScorer]);


  const overCompletedStats = useMemo(() => {
    const oversStr = String(liveState?.score?.overs || '0.0');
    const currentTotalRuns = Number(liveState?.score?.runs ?? 0);
    const currentTotalWickets = Number(liveState?.score?.wickets ?? 0);

    const completedOverNum = Math.max(1, Math.round(parseFloat(oversStr || '1')));
    
    // Deliveries in this completed over
    const ballsList = (liveState?.currentOverBalls || []).filter(b => !b?.isDeleted);
    
    let runsThisOver = 0;
    let wicketsThisOver = 0;
    let extrasThisOver = 0;

    ballsList.forEach(b => {
      runsThisOver += Number(b.runs || 0);
      if (b.type === 'wicket' || b.display === 'W') {
        wicketsThisOver += 1;
      }
      if (['wide', 'noball', 'bye', 'legbye'].includes(b.type) || (b.display && /^(Wd|Nb|B|Lb)/i.test(b.display))) {
        extrasThisOver += 1;
      }
    });

    const runsBeforeOver = Math.max(0, currentTotalRuns - runsThisOver);
    const wicketsBeforeOver = Math.max(0, currentTotalWickets - wicketsThisOver);
    const prevOverNum = Math.max(0, completedOverNum - 1);

    const displayBowler = liveState?.previousBowler || liveState?.bowler;

    return {
      overNumber: completedOverNum,
      bowlerName: displayBowler?.name || 'Bowler',
      deliveries: ballsList,
      runsThisOver,
      wicketsThisOver,
      extrasThisOver,
      runsBeforeOver,
      wicketsBeforeOver,
      prevOversStr: `${prevOverNum}.0`,
      currentTotalRuns,
      currentTotalWickets,
      currentOversStr: oversStr,
    };
  }, [liveState?.score?.overs, liveState?.score?.runs, liveState?.score?.wickets, liveState?.currentOverBalls, liveState?.bowler, liveState?.previousBowler]);

  useEffect(() => {
    if (!isScorer || !isFocused) return;
    const oversStr = String(liveState?.score?.overs || '0.0');
    const isOverComplete = (liveState?.needsBowler || !liveState?.bowler) &&
      !liveState?.isInningsComplete &&
      !liveState?.isMatchComplete &&
      oversStr !== '0.0' &&
      oversStr.endsWith('.0');

    if (isOverComplete) {
      const overKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
      if (!dismissedOversRef.current.has(overKey) && lastOverModalShownRef.current !== overKey) {
        lastOverModalShownRef.current = overKey;
        setShowOverCompletedModal(true);
      }
    } else if (oversStr && !oversStr.endsWith('.0')) {
      setShowOverCompletedModal(false);
    }
  }, [liveState?.needsBowler, liveState?.bowler, liveState?.score?.overs, liveState?.isInningsComplete, liveState?.isMatchComplete, liveState?.inningsNumber, isScorer, isFocused]);

  if (!liveState) {
    return <View style={styles.container}><Text style={styles.loading}>Loading match...</Text></View>;
  }

  if (isFinishing) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }]}>
        <AppLoader size="large" color={colors.primary} style={{ marginBottom: 16 }} />
        <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold, fontSize: 18 }}>
          Finalizing Match...
        </Text>
        <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 14, marginTop: 8 }}>
          Calculating scorecard and awards
        </Text>
      </View>
    );
  }

  const {
    score,
    match,
    strikerStats,
    nonStrikerStats,
    bowler,
    previousBowler,
    bowlerStats,
    currentOverBalls,
    requiredRunRate,
    toWin,
    ballsRemaining,
    dlsParScore,
    isDlsTarget
  } = liveState;
  const batterNeeded = !striker || !nonStriker;

  // (useEffect for batter-side tracking moved above early returns)

  const handleWicketSelect = (type) => {
    const extraOpts = pendingExtraOpts || {};
    const baseScore = pendingExtraScore || 0;
    const finalOpts = { ...extraOpts, isWicket: true, wicketType: type };

    if (['bowled', 'lbw', 'hit_wicket', 'timed_out'].includes(type)) {
      handleScore(baseScore, finalOpts);
      setShowWicketPanel(false);
      setPendingExtraOpts(null);
      setPendingExtraScore(0);
    } else if (type === 'caught_and_bowled') {
      finalOpts.fielderId = liveState.bowler?._id;
      handleScore(baseScore, finalOpts);
      setShowWicketPanel(false);
      setPendingExtraOpts(null);
      setPendingExtraScore(0);
    } else {
      setAdvWicketType(type);
      setDismissedBatter(liveState.striker?._id);

      // Prefill wicket keeper for stumped or caught_behind
      if (type === 'stumped' || type === 'caught_behind') {
        const match = liveState.match;
        const isTeamABatting = String(liveState.battingTeam?._id || liveState.battingTeam) === String(match.teamA?._id || match.teamA);
        const wk = isTeamABatting ? match.wicketKeeper?.teamB : match.wicketKeeper?.teamA;
        setPrimaryFielder(wk || null);
        setFielderSelectionMode(wk ? null : 'primary');
      } else if (type === 'caught') {
        setPrimaryFielder(null);
        setFielderSelectionMode('primary');
      } else {
        setPrimaryFielder(null);
        setFielderSelectionMode(null);
      }

      setSecondaryFielder(null);
      setShowWicketPanel(false);
      setShowAdvancedWicketModal(true);
    }
  };

  const submitAdvancedWicket = () => {
    if (advWicketType === 'run_out' && (!dismissedBatter || !primaryFielder)) {
      return showCustomAlert('Error', 'Please select dismissed batter and primary fielder');
    }
    if (['caught', 'caught_behind', 'stumped'].includes(advWicketType) && !primaryFielder) {
      return showCustomAlert('Error', 'Please select the fielder');
    }
    if (['obstructing_field', 'cheating', 'retired_hurt', 'retired_out'].includes(advWicketType) && !dismissedBatter) {
      return showCustomAlert('Error', 'Please select the dismissed batter');
    }

    const extraOpts = pendingExtraOpts || {};
    // If it's an extra, we already captured baseScore. If it's a normal run out, use advWicketRuns.
    const baseScore = pendingExtraOpts ? pendingExtraScore : advWicketRuns;

    handleScore(baseScore, {
      ...extraOpts,
      isWicket: true,
      wicketType: advWicketType,
      dismissedBatsmanId: dismissedBatter,
      fielderId: primaryFielder,
      fielder2Id: secondaryFielder,
    });
    setShowAdvancedWicketModal(false);
    setPendingExtraOpts(null);
    setPendingExtraScore(0);
  };

  const handleAddScorer = async () => {
    if (!scorerSearchResult?.exists) {
      showCustomAlert('Error', 'Please search for a valid user first');
      return;
    }
    if (!newScorerMobile) {
      showCustomAlert('Error', 'Please enter a mobile number');
      return;
    }
    const res = await dispatch(addMatchScorer({ matchId, mobile: newScorerMobile }));
    if (addMatchScorer.fulfilled.match(res)) {
      showCustomAlert('Success', 'Scorer added successfully');
      setShowAddScorerModal(false);
      setNewScorerMobile('');
    } else {
      showCustomAlert('Error', res.payload);
    }
  };

  const handleAddScorerFromPlayer = async (player) => {
    const mobile = player?.userId?.mobile || player?.mobile;
    if (!mobile) {
      showCustomAlert('Error', 'This player has no mobile number on record.');
      return;
    }
    setScorerAddingId(player._id || player.userId?._id);
    try {
      const res = await dispatch(addMatchScorer({ matchId, mobile }));
      if (addMatchScorer.fulfilled.match(res)) {
        showCustomAlert('Success', `${player.name || player.userId?.name || 'Player'} added as scorer!`);
        dispatch(fetchLiveState(matchId));
      } else {
        showCustomAlert('Error', res.payload || 'Could not add scorer');
      }
    } finally {
      setScorerAddingId(null);
    }
  };

  const executeSettingsAction = async (action, extraParam) => {
    try {
      if (action === 'end_innings' || action === 'declare_innings') {
        setIsFinishing(true);
        const reason = action === 'declare_innings' ? 'declared' : (liveState?.completedReason || 'overs_completed');
        await api.put(`/matches/${matchId}/end-innings`, { reason });
        const res = await dispatch(fetchLiveState(matchId)).unwrap();

        if (isMatchComplete || res?.isMatchComplete) {
          showCustomAlert('Success', 'Match completed successfully');
          navigation.reset({
            index: 1,
            routes: [
              { name: 'MyCricketMain' },
              { name: 'MatchSummary', params: { matchId } }
            ]
          });
        } else {
          setIsFinishing(false);
          showCustomAlert('Success', 'Innings completed');
        }
      } else if (action === 'abandon') {
        setIsFinishing(true);
        await api.put(`/matches/${matchId}/abandon`, { reason: extraParam });
        dispatch(fetchLiveState(matchId));
        showCustomAlert('Success', 'Match abandoned');
        navigation.reset({
          index: 0,
          routes: [{ name: 'MyCricketMain' }]
        });
      } else if (action === 'declare_dls') {
        setIsFinishing(true);
        await api.put(`/matches/${matchId}/declare-dls`);
        const res = await dispatch(fetchLiveState(matchId)).unwrap();
        showCustomAlert('Success', res?.completedReason ? 'Match ended (DLS Method)' : 'Match ended (DLS Method)');
        navigation.reset({
          index: 1,
          routes: [
            { name: 'MyCricketMain' },
            { name: 'MatchSummary', params: { matchId } }
          ]
        });
      } else if (action === 'view_scoreboard') {
        navigation.navigate('MatchSummary', { matchId: match._id, initialTab: 'Scorecard' });
      } else if (action === 'add_scorer') {
        setShowAddScorerModal(true);
      } else if (action === 'super_over') {
        dismissedOversRef.current.clear();
        lastOverModalShownRef.current = '';
        const res = await api.post(`/matches/${matchId}/super-over`);
        if (res.data?.data) {
          dispatch(setLiveState(res.data.data));
        } else {
          dispatch(fetchLiveState(matchId));
        }
        showCustomAlert('Success', 'Super Over started! Select batters and bowler.');
      } else if (action === 'declare_winner') {
        setShowDeclareWinnerModal(true);
      }
    } catch (e) {
      setIsFinishing(false);
      showCustomAlert('Error', e.response?.data?.message || 'Failed to update settings');
    }
  };

  const handleRotateStrikePress = (tappedBatterId = null, tappedStats = null) => {
    if (!isScorer) return;
    if (!striker || !nonStriker) return;

    const options = [
      {
        text: 'One Short',
        onPress: () => performStrikeSwap('One Short'),
      },
      {
        text: 'Overthrow',
        onPress: () => performStrikeSwap('Overthrow'),
      },
      {
        text: 'Manual Swap',
        onPress: () => performStrikeSwap('Manual Swap'),
      },
    ];

    if (tappedBatterId && tappedStats && tappedStats.balls === 0) {
      const isStriker = (tappedBatterId === striker?._id || tappedBatterId === striker);
      const tappedPlayer = isStriker ? striker : nonStriker;
      if (tappedPlayer) {
        options.unshift({
          text: `Change Batter (${tappedPlayer.name || 'Unknown'})`,
          style: 'destructive',
          onPress: () => {
            showCustomAlert(
              'Change Batter',
              `Are you sure you want to change ${tappedPlayer.name || 'this batter'}?`,
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Change',
                  style: 'destructive',
                  onPress: () => {
                    const payload = { matchId };
                    if (isStriker) payload.striker = null;
                    else payload.nonStriker = null;

                    socketService.getSocket()?.emit('set_players', payload);

                    if (liveState) {
                      dispatch(setLiveState({
                        ...liveState,
                        striker: isStriker ? null : striker,
                        nonStriker: isStriker ? nonStriker : null
                      }));
                    }
                  }
                }
              ]
            );
          }
        });
      }
    }

    options.push({
      text: 'Cancel',
      style: 'cancel',
    });

    showCustomAlert(
      'Batting Action',
      'Select action:',
      options
    );
  };

  const performStrikeSwap = async (reason) => {
    if (!striker || !nonStriker) return;

    // Instant 0ms Optimistic UI Update
    if (liveState) {
      dispatch(setLiveState({
        ...liveState,
        striker: nonStriker,
        strikerStats: nonStrikerStats,
        nonStriker: striker,
        nonStrikerStats: strikerStats,
      }));
    }

    try {
      await api.post(`/matches/${matchId}/set-players`, {
        striker: nonStriker._id || nonStriker,
        nonStriker: striker._id || striker,
        bowler: bowler?._id || bowler,
      });
    } catch (e) {
      dispatch(fetchLiveState(matchId));
      showCustomAlert('Error', e.response?.data?.message || 'Failed to change strike');
    }
  };

  const handleSelectStrike = async (selectedPlayerId) => {
    setShowStrikeModal(false);
    const currentStrikerId = striker?._id || striker;
    if (selectedPlayerId !== currentStrikerId && striker && nonStriker) {
      // Instant 0ms Optimistic UI Update
      if (liveState) {
        dispatch(setLiveState({
          ...liveState,
          striker: nonStriker,
          strikerStats: nonStrikerStats,
          nonStriker: striker,
          nonStrikerStats: strikerStats,
        }));
      }

      try {
        await api.post(`/matches/${matchId}/set-players`, {
          striker: nonStriker?._id || nonStriker,
          nonStriker: striker?._id || striker,
          bowler: bowler?._id || bowler,
        });
      } catch (e) {
        dispatch(fetchLiveState(matchId));
        showCustomAlert('Error', e.response?.data?.message || 'Failed to change strike');
      }
    }
  };

  const handleBowlerPress = () => {
    if (!isScorer) return;
    const hasBallsInOver = currentOverBalls && currentOverBalls.length > 0;
    if (!hasBallsInOver) {
      navigation.navigate('SelectBowler', { matchId });
      return;
    }

    const displayBowler = bowler || previousBowler || liveState?.previousBowler;
    const legalBallsInOver = (currentOverBalls || []).filter(b => !b.isWide && !b.isNoBall).length;
    showCustomAlert(
      'Change Bowler Mid-Over?',
      `${displayBowler?.name || 'Current bowler'} has bowled ${legalBallsInOver} legal ball${legalBallsInOver !== 1 ? 's' : ''} in this over.\n\nDo you want to replace this bowler (due to injury or suspension) for the remaining balls of this over?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Change Bowler',
          onPress: () => {
            navigation.navigate('SelectBowler', {
              matchId,
              isMidOver: true,
              currentBowlerId: displayBowler?._id || displayBowler,
            });
          }
        }
      ]
    );
  };

  const handleSettingsAction = async (action) => {
    if (!action) return;

    // Check if initialAction triggered this
    if (route.params?.initialAction) {
      navigation.setParams({ initialAction: null });
    }

    setShowSettingsModal(false);

    if (action === 'edit_match_details') {
      setShowEditMatchModal(true);
    } else if (action === 'change_bowler') {
      handleBowlerPress();
    } else if (action === 'delete_match') {
      showCustomAlert(
        'Delete Match',
        'Are you sure you want to permanently delete this match? All match statistics, live scoring, and scorecards will be deleted. This cannot be undone.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                const currentTourId = route.params?.tournamentId || liveState?.match?.tournament?._id || liveState?.match?.tournament;
                await api.delete(`/matches/${cleanMatchId}`);
                try { dispatch(clearLiveState()); } catch (_) {}
                showCustomAlert('Match Deleted', 'The match has been deleted successfully.');

                if (currentTourId) {
                  const tourIdStr = socketService.cleanId(currentTourId);
                  navigation.navigate('TournamentDetail', { tournamentId: tourIdStr, initialTab: 'Matches', refresh: Date.now() });
                } else if (navigation.canGoBack()) {
                  navigation.goBack();
                } else {
                  try {
                    navigation.reset({
                      index: 0,
                      routes: [{ name: 'MyCricketMain', params: { tab: 'Matches' } }]
                    });
                  } catch (_) {
                    navigation.navigate('My Cricket', { screen: 'MyCricketMain', params: { tab: 'Matches' } });
                  }
                }
              } catch (err) {
                console.error('Error deleting match:', err);
                showCustomAlert('Error', err.response?.data?.message || err.message || 'Failed to delete match');
              }
            }
          }
        ]
      );
    } else if (action === 'view_scoreboard') {
      navigation.navigate('MatchSummary', { matchId, initialTab: 'Scorecard' });
    } else if (action === 'add_scorer') {
      setShowAddScorerModal(true);
    } else if (action === 'add_penalty_runs') {
      setShowPenaltyModal(true);
    } else if (action === 'revise_overs') {
      setRevisedOvers(String(match?.overs || ''));
      setRevisedTarget('');
      setShowReviseModal(true);
    } else if (action === 'retired_hurt') {
      const sName = liveState?.striker?.name || 'Striker';
      const nsName = liveState?.nonStriker?.name || 'Non-Striker';
      showCustomAlert(
        'Retired Hurt',
        'Who is retiring hurt?',
        [
          { text: sName, onPress: () => handleScore(0, { isWicket: true, wicketType: 'retired_hurt', dismissedBatsmanId: liveState?.striker?._id }) },
          { text: nsName, onPress: () => handleScore(0, { isWicket: true, wicketType: 'retired_hurt', dismissedBatsmanId: liveState?.nonStriker?._id }) },
          { text: 'Cancel', style: 'cancel' }
        ]
      );
    } else if (action === 'declare_innings') {
      showCustomAlert(
        'Declare Innings',
        'Are you sure you want to declare this innings?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Declare', style: 'destructive', onPress: () => executeSettingsAction('declare_innings') }
        ]
      );
    } else if (action === 'end_innings') {
      showCustomAlert(
        'End Innings Manually',
        'Are you sure you want to end this innings manually?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'End Innings', style: 'destructive', onPress: () => executeSettingsAction('end_innings') }
        ]
      );
    } else if (action === 'declare_dls') {
      const minDlsBalls = Math.min(30, Math.ceil((match?.overs || 20) / 4) * 6);
      const minDlsOvers = minDlsBalls / 6;
      let winText = `Are you sure you want to end the match now and declare a winner using the DLS method? (Requires min ${minDlsOvers} overs bowled)`;
      if (liveState?.dlsParScore !== null && liveState?.dlsParScore !== undefined && liveState?.score?.runs !== undefined) {
        const battingTeamName = liveState.battingTeam === match.teamA._id ? match.teamA.name : match.teamB.name;
        const fieldingTeamName = liveState.battingTeam === match.teamA._id ? match.teamB.name : match.teamA.name;

        let expectedWinner = '';
        if (liveState.score.runs > liveState.dlsParScore) {
          expectedWinner = `${battingTeamName} will win.`;
        } else if (liveState.score.runs < liveState.dlsParScore) {
          expectedWinner = `${fieldingTeamName} will win.`;
        } else {
          expectedWinner = 'The match will be tied.';
        }
        winText = `Current DLS Par is ${liveState.dlsParScore}. ${expectedWinner}\n\nAre you sure you want to declare this result? (Requires min ${minDlsOvers} overs)`;
      }

      showCustomAlert(
        'Declare Winner (DLS)',
        winText,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Declare Winner', style: 'destructive', onPress: () => executeSettingsAction('declare_dls') }
        ]
      );
    } else if (action === 'abandon') {
      setAbandonReason('');
      setShowAbandonModal(true);
    } else if (action === 'retired_hurt') {
      const sName = liveState?.striker?.name || 'Striker';
      const nsName = liveState?.nonStriker?.name || 'Non-Striker';
      showCustomAlert(
        'Retired Hurt',
        'Who is retiring hurt?',
        [
          { text: sName, onPress: () => handleScore(0, { isWicket: true, wicketType: 'retired_hurt', dismissedBatsmanId: liveState?.striker?._id }) },
          { text: nsName, onPress: () => handleScore(0, { isWicket: true, wicketType: 'retired_hurt', dismissedBatsmanId: liveState?.nonStriker?._id }) },
          { text: 'Cancel', style: 'cancel' }
        ]
      );
    } else if (action === 'declare_winner') {
      setShowDeclareWinnerModal(true);
    } else {
      executeSettingsAction(action);
    }
  };

  const handleDeclareManualWinner = (teamId, teamName) => {
    setShowDeclareWinnerModal(false);
    showCustomAlert(
      'Declare Winner',
      `Are you sure you want to declare ${teamName} as the winner of this match?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Declare Winner',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsFinishing(true);
              const mId = cleanMatchId || matchId;
              await api.put(`/matches/${mId}/declare-result`, {
                resultType: 'manual',
                winnerTeamId: teamId,
                summary: `${teamName} won (Declared Winner)`
              });
              await dispatch(fetchLiveState(mId)).unwrap();
              showCustomAlert('Success', `${teamName} declared as winner`);
              navigation.reset({
                index: 1,
                routes: [
                  { name: 'MyCricketMain' },
                  { name: 'MatchSummary', params: { matchId: mId } }
                ]
              });
            } catch (err) {
              setIsFinishing(false);
              console.error('Error declaring manual winner:', err);
              showCustomAlert('Error', err.response?.data?.message || err.message || 'Failed to declare winner');
            }
          }
        }
      ]
    );
  };

  const submitAbandon = async () => {
    if (!abandonReason) return showCustomAlert('Error', 'Please enter a reason');
    try {
      await api.put(`/matches/${matchId}/abandon`, { reason: abandonReason });
      setShowAbandonModal(false);
      dispatch(fetchLiveState(matchId));
      // Use replace so the back stack is cleared — user goes straight to
      // MatchSummary and cannot navigate back to the live scorer or any
      // team-selection screen.
      navigation.replace('MatchSummary', { matchId });
    } catch (e) {
      showCustomAlert('Error', 'Failed to abandon match');
    }
  };

  const handleUndoBall = () => {
    if (overModalTimeoutRef.current) {
      clearTimeout(overModalTimeoutRef.current);
    }
    const oversStr = String(liveState?.score?.overs || '0.0');
    const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
    dismissedOversRef.current.delete(currentOverKey);
    setShowOverCompletedModal(false);
    lastOverModalShownRef.current = '';
    if (scoringLockRef.current) return;
    const currentBalls = liveState?.currentOverBalls || [];
    const isNewOverWithNoBalls = currentBalls.length === 0 && liveState?.bowler && !liveState?.needsBowler;

    const isFirstOverOfInnings = parseFloat(liveState?.score?.overs || 0) === 0;
    const alertTitle = isNewOverWithNoBalls ? "Unselect Bowler" : "Undo Ball";
    const alertMsg = isNewOverWithNoBalls
      ? (isFirstOverOfInnings
        ? "No balls bowled in this match yet. Do you want to unselect the opening bowler?"
        : "No balls bowled in this over yet. Unselect current bowler and return to previous over?")
      : "Are you sure you want to undo the last ball?";
    const confirmBtnText = isNewOverWithNoBalls ? "Unselect Bowler" : "Undo";

    showCustomAlert(
      alertTitle,
      alertMsg,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: confirmBtnText,
          style: "destructive",
          onPress: async () => {
            if (scoringLockRef.current) return;
            scoringLockRef.current = true;

            const socket = socketService.getSocket();

            if (isNewOverWithNoBalls) {
              try {
                navLockRef.current = true;
                socket.emit('change_bowler', { matchId, bowlerId: null });
                dispatch(setLiveState({
                  ...liveState,
                  bowler: null,
                  needsBowler: true
                }));
              } catch (err) {
                console.log('Error unsetting bowler:', err);
              } finally {
                scoringLockRef.current = false;
              }
              return;
            }

            if (liveState) {
              let deductedRuns = 0;
              let isWicket = false;
              let poppedBalls = currentBalls;

              if (currentBalls.length > 0) {
                const lastOverBall = currentBalls[currentBalls.length - 1];
                poppedBalls = currentBalls.slice(0, currentBalls.length - 1);
                deductedRuns = lastOverBall.runs || 0;
                isWicket = lastOverBall.type === 'wicket' || lastOverBall.display === 'W';
              }

              let newOvers = parseFloat(liveState.score?.overs || 0);
              if (currentBalls.length > 0) {
                const lastOverBall = currentBalls[currentBalls.length - 1];
                if (lastOverBall.type !== 'wide' && lastOverBall.type !== 'noball') {
                  let overWhole = Math.floor(newOvers);
                  let overBalls = Math.round((newOvers - overWhole) * 10);
                  overBalls--;
                  if (overBalls < 0) {
                    overWhole = Math.max(0, overWhole - 1);
                    overBalls = 5;
                  }
                  newOvers = overWhole + (overBalls / 10);
                }
              }

              dispatch(setLiveState({
                ...liveState,
                score: {
                  ...liveState.score,
                  runs: Math.max(0, (liveState.score?.runs || 0) - deductedRuns),
                  wickets: Math.max(0, (liveState.score?.wickets || 0) - (isWicket ? 1 : 0)),
                  overs: newOvers.toFixed(1)
                },
                currentOverBalls: poppedBalls,
                isInningsComplete: false,
                isMatchComplete: false,
                completedReason: null
              }));
            }

            socket.emit('undo_ball', { matchId });
            setTimeout(() => {
              scoringLockRef.current = false;
            }, 50);
          }
        }
      ]
    );
  };

  const handleScore = async (runs, options = {}) => {
    if (!liveState?.match) return;
    const match = liveState.match;
    // Prevent multiple rapid taps silently to avoid annoying alerts
    if (scoringLockRef.current) {
      return;
    }
    scoringLockRef.current = true;

    // Wagon Wheel Interception Logic: trigger for 1, 2, 3, 4, 6 runs on normal deliveries, or boundaries (4/6) on extras
    const isExtra = options.isWide || options.isNoBall || options.isBye || options.isLegBye;
    let isWagonWheelEligible = [1, 2, 3, 4, 6].includes(runs) && !isExtra;

    if (isExtra) {
      const totalExtraOrBatRuns = runs > 0 ? runs : (options.extraRuns || 0);
      if ([4, 6].includes(totalExtraOrBatRuns)) {
        isWagonWheelEligible = true;
      }
    }

    if (isWagonWheelEligible && !options.wagonWheelResolved && !alwaysSkipWagonWheel) {
      setWagonWheelData(null); // reset previous selection
      setPendingRuns(runs);
      setPendingScoreOptions(options);
      setShowWagonWheelModal(true);
      scoringLockRef.current = false; // release lock — modal handles submission
      return;
    }


    try {
      const payload = {
        batsmanRuns: runs,
        batsmanId: liveState.striker?._id || liveState.striker,
        nonStrikerId: liveState.nonStriker?._id || liveState.nonStriker,
        bowlerId: liveState.bowler?._id || liveState.bowler,
        isWide: options.isWide || false,
        isNoBall: options.isNoBall || false,
        isBye: options.isBye || false,
        isLegBye: options.isLegBye || false,
        isWicket: options.isWicket || false,
        wicketType: options.wicketType || null,
        dismissedBatsmanId: options.dismissedBatsmanId || null,
        fielderId: options.fielderId || null,
        fielder2Id: options.fielder2Id || null,
        extraRuns: options.extraRuns || 0,
        runReason: options.runReason || null,
        wagonWheel: options.wagonWheel || null,
      };

      socketService.remoteLog('LiveScorerScreen', 'Score Submitted', payload);

      // Optimistic UI Update (Instant 0ms Scorer Feedback)
      if (liveState) {
        const addedRuns = runs + (options.extraRuns || 0) + ((options.isWide || options.isNoBall) ? 1 : 0);
        const currentRuns = liveState.score?.runs || 0;
        const currentWickets = (liveState.score?.wickets || 0) + (options.isWicket ? 1 : 0);

        let currentOvers = parseFloat(liveState.score?.overs || 0);

        // Optimistic ball creation
        const optimisticBallType = options.isWicket ? 'wicket' : options.isWide ? 'wide' : options.isNoBall ? 'noball' : options.isBye ? 'bye' : options.isLegBye ? 'legbye' : (runs === 0 ? 'dot' : 'normal');
        let optimisticBallDisplay = runs === 0 ? '•' : runs.toString();
        if (options.isWicket) {
          optimisticBallDisplay = 'W';
        } else if (options.isWide) {
          const extra = options.extraRuns || 0;
          optimisticBallDisplay = extra > 0 ? `Wd${extra}` : 'Wd';
        } else if (options.isNoBall) {
          const extra = options.extraRuns || 0;
          if (options.isBye || options.isLegBye) {
            optimisticBallDisplay = extra > 0 ? `Nb+${extra}B` : 'Nb';
          } else {
            optimisticBallDisplay = (runs > 0 || extra > 0) ? `Nb${runs || extra}` : 'Nb';
          }
        } else if (options.isBye) {
          optimisticBallDisplay = runs > 0 ? `${runs}B` : 'B';
        } else if (options.isLegBye) {
          optimisticBallDisplay = runs > 0 ? `${runs}Lb` : 'Lb';
        }

        const optimisticBall = {
          runs: runs + (options.extraRuns || 0) + ((options.isWide || options.isNoBall) ? 1 : 0),
          type: optimisticBallType,
          display: optimisticBallDisplay
        };

        // Determine if this ball is truly starting a new over:
        // An over starts fresh only if currentOverBalls is empty OR already contains a completed over (>= 6 legal deliveries).
        // If currentOvers is X.0 but we already have extras bowled in THIS over (legal deliveries < 6),
        // we must NOT wipe them.
        const existingBalls = liveState.currentOverBalls || [];
        const legalBallsInCurrentOver = existingBalls.filter(b => {
          const isWide = b.type === 'wide' || String(b.display || '').includes('Wd');
          const isNoBall = b.type === 'noball' || b.type === 'no_ball' || String(b.display || '').includes('Nb');
          return !isWide && !isNoBall;
        }).length;

        const isStartOfNewOver = existingBalls.length === 0 || legalBallsInCurrentOver >= 6;
        const baseBalls = isStartOfNewOver ? [] : existingBalls;
        const newCurrentOverBalls = [...baseBalls, optimisticBall];

        let isOptimisticOverComplete = false;
        if (!options.isWide && !options.isNoBall) {
          let overWhole = Math.floor(currentOvers);
          let overBalls = Math.round((currentOvers - overWhole) * 10);
          overBalls++;
          if (overBalls >= 6) {
            overWhole++;
            overBalls = 0;
            isOptimisticOverComplete = true;
          }
          currentOvers = overWhole + (overBalls / 10);
        }

        // 1. Optimistic stats updates FIRST
        let newStrikerStats = { ...(liveState.strikerStats || { runs: 0, balls: 0, fours: 0, sixes: 0 }) };
        let newBowlerStats = { ...(liveState.bowlerStats || { balls: 0, runs: 0, wickets: 0 }) };

        const isRunOffBat = !options.isWide && !options.isBye && !options.isLegBye && (!options.isNoBall || nbRunSource === 'bat' || runs > 0);
        if (isRunOffBat && runs > 0) {
          newStrikerStats.runs = (newStrikerStats.runs || 0) + runs;
          newStrikerStats.balls = (newStrikerStats.balls || 0) + 1;
          if (runs === 4) newStrikerStats.fours = (newStrikerStats.fours || 0) + 1;
          if (runs === 6) newStrikerStats.sixes = (newStrikerStats.sixes || 0) + 1;
        } else if (!options.isWide) {
          newStrikerStats.balls = (newStrikerStats.balls || 0) + 1;
        }

        if (!options.isWide && !options.isNoBall) {
          newBowlerStats.balls = (newBowlerStats.balls || 0) + 1;
        }
        newBowlerStats.runs = (newBowlerStats.runs || 0) + runs + (options.extraRuns || 0) + ((options.isWide || options.isNoBall) ? 1 : 0);
        if (options.isWicket && options.wicketType !== 'run_out' && options.wicketType !== 'retired_hurt') {
          newBowlerStats.wickets = (newBowlerStats.wickets || 0) + 1;
        }

        // 2. Strike rotation calculation SECOND
        let runsRunByBatsmen = runs;
        if (options.isWide) runsRunByBatsmen = options.extraRuns || 0;
        if (options.isBye || options.isLegBye) runsRunByBatsmen = options.extraRuns || 0;
        if (options.isNoBall && options.isBye) runsRunByBatsmen = options.extraRuns || 0; // for NB Byes

        const shouldRotateStrike = (runsRunByBatsmen % 2 === 1);

        let nextStriker = liveState.striker;
        let nextStrikerStats = newStrikerStats;
        let nextNonStriker = liveState.nonStriker;
        let nextNonStrikerStats = liveState.nonStrikerStats || { runs: 0, balls: 0, fours: 0, sixes: 0 };

        if (shouldRotateStrike) {
          nextStriker = liveState.nonStriker;
          nextStrikerStats = liveState.nonStrikerStats || { runs: 0, balls: 0, fours: 0, sixes: 0 };
          nextNonStriker = liveState.striker;
          nextNonStrikerStats = newStrikerStats;
        }

        if (isOptimisticOverComplete) {
          // On over complete, rotate strike again for next over
          const tempS = nextStriker;
          const tempSStats = nextStrikerStats;
          nextStriker = nextNonStriker;
          nextStrikerStats = nextNonStrikerStats;
          nextNonStriker = tempS;
          nextNonStrikerStats = tempSStats;
        }

        // Optimistically clear the dismissed batsman immediately
        if (options.isWicket) {
          const dismissedId = options.dismissedBatsmanId || liveState.striker?._id || liveState.striker;
          if (String(nextStriker?._id || nextStriker) === String(dismissedId)) {
            nextStriker = null;
            nextStrikerStats = null;
          } else if (String(nextNonStriker?._id || nextNonStriker) === String(dismissedId)) {
            nextNonStriker = null;
            nextNonStrikerStats = null;
          }
        }

        let isOptimisticInningsComplete = false;
        let maxOvers = match.overs;
        if (liveState.inningsNumber >= 3) {
          maxOvers = 1;
        }
        const maxWickets = (liveState.inningsNumber >= 3) ? 2 : (match.wickets || 10);

        const inningsList = liveState.match?.innings || [];
        const prevInn = inningsList.find(i => i.inningsNumber === (liveState.inningsNumber - 1));
        const computedTarget = liveState.target || (prevInn?.score?.runs ? (prevInn.score.runs + 1) : null);

        if (currentWickets >= maxWickets) {
          isOptimisticInningsComplete = true;
        } else if (currentOvers >= maxOvers) {
          isOptimisticInningsComplete = true;
        } else if (
          liveState.inningsNumber % 2 === 0 &&
          computedTarget &&
          (currentRuns + addedRuns) >= computedTarget
        ) {
          isOptimisticInningsComplete = true;
        }

        const isTeamABatting = String(liveState.battingTeam?._id || liveState.battingTeam || '').trim() === String(match.teamA?._id || match.teamA || '').trim();
        const updatedRuns = currentRuns + addedRuns;
        const updatedWickets = currentWickets;
        const updatedOvers = currentOvers.toFixed(1);

        const newTeamAScore = isTeamABatting
          ? { ...liveState.teamAScore, runs: updatedRuns, wickets: updatedWickets, overs: updatedOvers }
          : liveState.teamAScore;

        const newTeamBScore = !isTeamABatting
          ? { ...liveState.teamBScore, runs: updatedRuns, wickets: updatedWickets, overs: updatedOvers }
          : liveState.teamBScore;

        const optimisticState = {
          ...liveState,
          ballEvent: payload,
          score: {
            ...liveState.score,
            runs: updatedRuns,
            wickets: updatedWickets,
            overs: updatedOvers
          },
          teamAScore: newTeamAScore,
          teamBScore: newTeamBScore,
          currentOverBalls: newCurrentOverBalls,
          striker: nextStriker,
          strikerStats: nextStrikerStats,
          nonStriker: nextNonStriker,
          nonStrikerStats: nextNonStrikerStats,
          bowlerStats: newBowlerStats,
          needsBowler: isOptimisticInningsComplete ? false : (isOptimisticOverComplete ? true : liveState.needsBowler),
          ...(isOptimisticOverComplete ? {
            previousBowler: liveState.bowler,
            bowler: null,
            bowlerStats: null,
          } : {}),
          isInningsComplete: liveState.isInningsComplete || isOptimisticInningsComplete,
          isMatchComplete: liveState.isMatchComplete || (isOptimisticInningsComplete && liveState.inningsNumber % 2 === 0)
        };

        if (optimisticState.toWin !== null && optimisticState.toWin !== undefined) {
          optimisticState.toWin = Math.max(0, optimisticState.toWin - addedRuns);
        }
        if (optimisticState.ballsRemaining !== null && optimisticState.ballsRemaining !== undefined && !options.isWide && !options.isNoBall) {
          optimisticState.ballsRemaining = Math.max(0, optimisticState.ballsRemaining - 1);
        }

        dispatch(setLiveState(optimisticState));

        if (isOptimisticOverComplete && !isOptimisticInningsComplete) {
          const overKey = `${liveState?.inningsNumber || 1}_${updatedOvers}`;
          lastOverModalShownRef.current = overKey;
          if (overModalTimeoutRef.current) {
            clearTimeout(overModalTimeoutRef.current);
          }
          overModalTimeoutRef.current = setTimeout(() => {
            if (isFocused && !dismissedOversRef.current.has(overKey)) {
              setShowOverCompletedModal(true);
            }
          }, 350);
        }
      }

      // Display scoring toast in yellow color
      let scoredText = '';
      if (options.isWicket) {
        scoredText = 'Wicket Scored!';
      } else if (options.isWide) {
        const extraRuns = options.extraRuns || 0;
        if (extraRuns > 0) {
          scoredText = `Wide + ${extraRuns} Run${extraRuns !== 1 ? 's' : ''} Scored!`;
        } else {
          scoredText = 'Wide Scored!';
        }
      } else if (options.isNoBall) {
        const extraRuns = options.extraRuns || 0;
        if (options.isBye) {
          scoredText = `No Ball + ${extraRuns} Bye${extraRuns !== 1 ? 's' : ''} Scored!`;
        } else if (options.isLegBye) {
          scoredText = `No Ball + ${extraRuns} Leg Bye${extraRuns !== 1 ? 's' : ''} Scored!`;
        } else if (runs > 0) {
          scoredText = `No Ball + ${runs} Run${runs !== 1 ? 's' : ''} Scored!`;
        } else {
          scoredText = 'No Ball Scored!';
        }
      } else if (options.isBye) {
        const extraRuns = options.extraRuns || 0;
        scoredText = `${extraRuns} Bye${extraRuns !== 1 ? 's' : ''} Scored!`;
      } else if (options.isLegBye) {
        const extraRuns = options.extraRuns || 0;
        scoredText = `${extraRuns} Leg Bye${extraRuns !== 1 ? 's' : ''} Scored!`;
      } else {
        scoredText = `${runs} Run${runs !== 1 ? 's' : ''} Scored!`;
      }

      setScoringToast(scoredText);
      toastOpacity.stopAnimation();
      toastTranslateY.stopAnimation();
      toastTranslateY.setValue(6);
      Animated.parallel([
        Animated.timing(toastOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true
        }),
        Animated.timing(toastTranslateY, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true
        })
      ]).start();

      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
      toastTimeoutRef.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(toastOpacity, {
            toValue: 0,
            duration: 300,
            useNativeDriver: true
          }),
          Animated.timing(toastTranslateY, {
            toValue: -6,
            duration: 300,
            useNativeDriver: true
          })
        ]).start(({ finished }) => {
          if (finished) {
            setScoringToast(null);
            toastTranslateY.setValue(6);
          }
        });
      }, 1700);

      // Emit via Socket.IO instead of slow HTTP API call
      lastScoredAtRef.current = Date.now(); // stamp so socket knows we just scored
      const socket = socketService.getSocket();
      socket.emit('ball_event', { matchId: cleanMatchId, ballData: payload });

      // Release scoring lock after a brief delay to prevent spamming
      setTimeout(() => {
        scoringLockRef.current = false;
        setIsScoring(false);
      }, 150);
    } catch (e) {
      showCustomAlert('Error', e.message);
      scoringLockRef.current = false;
    }
  };

  const renderOverTimeline = () => {
    return (
      <View style={styles.overTimeline}>
        <Text style={styles.overTimelineLabel}>This Over:</Text>
        <ScrollView
          ref={overTimelineScrollRef}
          horizontal
          nestedScrollEnabled={true}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.timelineScroll}
          onContentSizeChange={() => {
            overTimelineScrollRef.current?.scrollToEnd({ animated: true });
          }}
        >
          {currentOverBalls?.map((ball, i) => {
            const isWicket = ball.type === 'wicket' || ball.display === 'W';
            const isFour = ball.display ? String(ball.display).includes('4') : ball.runs === 4;
            const isSix = ball.display ? String(ball.display).includes('6') : ball.runs === 6;
            const isZero = ball.runs === 0 && !isWicket;
            const isExtra = ball.display && (String(ball.display).includes('Wd') || String(ball.display).includes('Nb') || String(ball.display).includes('Lb') || String(ball.display).includes('B'));

            return (
              <View key={i} style={[
                styles.ballCircle,
                { marginRight: 7 },
                isWicket && styles.ballWicket,
                isFour && { backgroundColor: '#4CAF50', borderColor: '#4CAF50' },
                isSix && { backgroundColor: colors.primary, borderColor: colors.primary },
                isZero && { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                isExtra && { backgroundColor: colors.surfaceVariant, borderColor: colors.primary }
              ]}>
                <Text style={[
                  styles.ballText,
                  (isWicket || isFour) && { color: '#FFF' },
                  isSix && { color: '#000000', fontFamily: Typography.fontFamily.bold },
                  isZero && { color: colors.textSecondary },
                  isExtra && { color: colors.primary }
                ]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                  {ball.display}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  const handleShare = () => {
    setShareModalVisible(true);
  };


  return (
    <View style={[styles.container, { paddingTop: safeTop }]}>
      {isScoring && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 9999, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', alignItems: 'center' }]}>
          <AppLoader size="large" color={colors.primary} />
        </View>
      )}
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBackPress} style={styles.headerBackBtn}>
          <Icon name="arrow-left" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <View style={styles.headerTeamsRow}>
            <Text style={[styles.headerTeamName, liveState?.battingTeam === liveState?.match?.teamA?._id && styles.headerTeamNameActive]} numberOfLines={1}>
              {liveState?.match?.teamA?.name || 'Team A'}
            </Text>
            <View style={styles.headerVsChip}><Text style={styles.headerVsText}>VS</Text></View>
            <Text style={[styles.headerTeamName, liveState?.battingTeam === liveState?.match?.teamB?._id && styles.headerTeamNameActive]} numberOfLines={1}>
              {liveState?.match?.teamB?.name || 'Team B'}
            </Text>
          </View>
          <View style={styles.headerLiveBadge}>
            <View style={styles.headerLiveDot} />
            <Text style={styles.headerLiveText}>LIVE</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => setShowSettingsModal(true)} style={[styles.headerActionBtn, { backgroundColor: colors.primaryAlpha20 }]}>
          <Icon name="cog" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <KeyboardAwareScrollView enableOnAndroid={true} extraScrollHeight={20} keyboardShouldPersistTaps="handled" style={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── Score Board ── */}
        {scoreBoardUI}

        {/* ── Players Context ── */}
        <View style={styles.playersGrid}>
          {(() => {
            const sId = striker?._id || striker;
            const nsId = nonStriker?._id || nonStriker;

            const leftPlayer = (leftBatterId === sId) ? striker : (leftBatterId === nsId) ? nonStriker : null;
            const leftPlayerStats = (leftBatterId === sId) ? strikerStats : (leftBatterId === nsId) ? nonStrikerStats : null;
            const isLeftStriker = leftBatterId && leftBatterId === sId;

            const rightPlayer = (rightBatterId === sId) ? striker : (rightBatterId === nsId) ? nonStriker : null;
            const rightPlayerStats = (rightBatterId === sId) ? strikerStats : (rightBatterId === nsId) ? nonStrikerStats : null;
            const isRightStriker = rightBatterId && rightBatterId === sId;

            return (
              <View style={{ width: '100%' }}>
                <View style={styles.playersGridHeader}>
                  <Icon name="cricket" size={12} color={colors.textTertiary} />
                  <Text style={styles.playersGridHeaderText}>Batting</Text>
                </View>
                <View style={styles.battingRow}>
                  {/* Left batter col */}
                  {leftBatterId ? (
                    <TouchableOpacity
                      style={[
                        styles.batterCol,
                        isLeftStriker ? styles.batterColStriker : styles.batterColNonStriker,
                      ]}
                      onPress={() => handleRotateStrikePress(leftBatterId, leftPlayerStats)}
                      disabled={!isScorer}
                      activeOpacity={0.75}
                    >
                      <View style={styles.batterColInner}>
                        <View style={styles.batterColLeft}>
                          {isLeftStriker && (
                            <Icon
                              name="cricket"
                              size={12}
                              color={isDark ? '#FFD633' : '#CA8A04'}
                              style={styles.strikerIcon}
                            />
                          )}
                          <Text
                            style={[
                              styles.batterColName,
                              isLeftStriker && styles.batterColNameActive,
                              { flex: 0, flexShrink: 1 },
                            ]}
                            numberOfLines={1}
                          >
                            {leftPlayer?.name || 'Striker'}
                          </Text>
                          {!!leftPlayer?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={11} style={{ marginLeft: 3 }} />}
                        </View>
                        <View style={styles.batterColRight}>
                          <Text
                            style={[
                              styles.batterColScore,
                              isLeftStriker && styles.batterColScoreActive,
                            ]}
                          >
                            {leftPlayerStats?.runs ?? 0}
                          </Text>
                          <Text
                            style={[
                              styles.batterColBalls,
                              isLeftStriker && styles.batterColBallsActive,
                            ]}
                          >
                            ({leftPlayerStats?.balls ?? 0})
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ) : <View style={{ flex: 1 }} />}

                  {/* Right batter col */}
                  {rightBatterId ? (
                    <TouchableOpacity
                      style={[
                        styles.batterCol,
                        isRightStriker ? styles.batterColStriker : styles.batterColNonStriker,
                      ]}
                      onPress={() => handleRotateStrikePress(rightBatterId, rightPlayerStats)}
                      disabled={!isScorer}
                      activeOpacity={0.75}
                    >
                      <View style={styles.batterColInner}>
                        <View style={styles.batterColLeft}>
                          {isRightStriker && (
                            <Icon
                              name="cricket"
                              size={12}
                              color={isDark ? '#FFD633' : '#CA8A04'}
                              style={styles.strikerIcon}
                            />
                          )}
                          <Text
                            style={[
                              styles.batterColName,
                              isRightStriker && styles.batterColNameActive,
                              { flex: 0, flexShrink: 1 },
                            ]}
                            numberOfLines={1}
                          >
                            {rightPlayer?.name || 'Non-Striker'}
                          </Text>
                          {!!rightPlayer?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={11} style={{ marginLeft: 3 }} />}
                        </View>
                        <View style={styles.batterColRight}>
                          <Text
                            style={[
                              styles.batterColScore,
                              isRightStriker && styles.batterColScoreActive,
                            ]}
                          >
                            {rightPlayerStats?.runs ?? 0}
                          </Text>
                          <Text
                            style={[
                              styles.batterColBalls,
                              isRightStriker && styles.batterColBallsActive,
                            ]}
                          >
                            ({rightPlayerStats?.balls ?? 0})
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ) : <View style={{ flex: 1 }} />}
                </View>

                <View style={styles.playerRowDividerLine} />

                {/* Bowling Table */}
                <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 }}>
                  {/* Column Headers */}
                  <View style={styles.bowlingTableHeader}>
                    <Text style={[styles.bowlingTableHeaderCell, { flex: 1, textAlign: 'left' }]}>Bowler</Text>
                    <Text style={styles.bowlingTableHeaderCell}>W-R</Text>
                    <Text style={styles.bowlingTableHeaderCell}>Overs</Text>
                    <Text style={styles.bowlingTableHeaderCell}>Econ</Text>
                    {isScorer && (!currentOverBalls || currentOverBalls.length === 0) ? <View style={{ width: 16 }} /> : null}
                  </View>
                  {/* Bowler Data Row */}
                  {(() => {
                    const displayBowler = bowler || previousBowler || liveState?.previousBowler;
                    const displayBowlerStats = bowlerStats;
                    return (
                      <TouchableOpacity
                        style={styles.bowlingTableRow}
                        onPress={handleBowlerPress}
                        disabled={!isScorer || (currentOverBalls && currentOverBalls.length > 0)}
                        activeOpacity={0.7}
                      >
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[styles.bowlingTableName, { flexShrink: 1 }]} numberOfLines={1}>
                            {displayBowler?.name || 'Select Bowler'}
                          </Text>
                          {!!displayBowler?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={12} style={{ marginLeft: 0 }} />}
                        </View>
                        <Text style={styles.bowlingTableCell}>
                          {displayBowlerStats?.wickets || 0}-{displayBowlerStats?.runs || 0}
                        </Text>
                        <Text style={styles.bowlingTableCell}>
                          {displayBowlerStats ? `${displayBowlerStats.overs}.${displayBowlerStats.balls || 0}` : '0.0'}
                        </Text>
                        <Text style={styles.bowlingTableCell}>
                          {(() => {
                            if (!displayBowlerStats) return '0.00';
                            const balls = (displayBowlerStats.overs * 6) + (displayBowlerStats.balls || 0);
                            return balls > 0 ? ((displayBowlerStats.runs / balls) * 6).toFixed(2) : '0.00';
                          })()}
                        </Text>
                        {isScorer && (!currentOverBalls || currentOverBalls.length === 0) && !bowler ? (
                          <Icon name="chevron-right" size={16} color={colors.textTertiary} />
                        ) : null}
                      </TouchableOpacity>
                    );
                  })()}
                </View>
              </View>
            );
          })()}
        </View>

        {renderOverTimeline()}

        {!isScorer ? (
          <View style={styles.readOnlyContainer}>
            <Icon name="shield-lock-outline" size={32} color={colors.textTertiary} />
            <Text style={styles.readOnlyText}>You are viewing this match as a spectator.</Text>
            <TouchableOpacity style={styles.actionBtnPrimary} onPress={() => navigation.navigate('MatchSummary', { matchId: match._id, initialTab: 'Scorecard' })}>
              <Text style={[styles.actionBtnText, styles.textDark]}>Full Scorecard</Text>
            </TouchableOpacity>
            <SafeAreaView edges={['bottom']} />
          </View>
        ) : null}
      </KeyboardAwareScrollView>

      {isScorer ? (
        <SafeAreaView edges={['bottom']} style={[styles.scorerBottomContainer, { backgroundColor: colors.surface }]}>
          {scoringToast ? (
            <Animated.View
              style={[
                styles.toastContainer,
                {
                  opacity: toastOpacity,
                  transform: [{ translateY: toastTranslateY }]
                }
              ]}
              pointerEvents="none"
            >
              <View style={styles.toastBadge}>
                <Text style={styles.toastText}>{scoringToast}</Text>
              </View>
            </Animated.View>
          ) : null}

          {/* Scoring Keypad */}
          {showInningsComplete ? (
            <View style={[styles.keypad, { padding: Spacing.lg }]}>
              <Text style={styles.inningsCompleteTitle}>
                {isMatchComplete || isTargetAchieved ? 'Match Complete' : 'Innings Complete'}
              </Text>
              <Text style={styles.inningsCompleteSubtitle}>
                {isMatchComplete || isTargetAchieved ? getLocalMatchSummary(completedReason || 'target_achieved') : `Reason: ${completedReason === 'all_out' ? 'All Out' : completedReason === 'overs_completed' ? 'Overs Completed' : completedReason === 'target_achieved' || isTargetAchieved ? 'Target Achieved' : 'Completed'}`}
              </Text>

              {isMatchTied ? (
                <View style={{ gap: Spacing.sm }}>
                  <Text style={styles.tiedText}>
                    {liveState?.inningsNumber >= 4 ? 'Super Over Tied!' : 'Scores are Tied!'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                    <TouchableOpacity
                      style={[styles.keypadActionBtn, styles.keypadActionBtnSecondary, { flex: 1, height: 44 }]}
                      onPress={() => {
                        showCustomAlert(
                          "Undo Last Ball",
                          "Are you sure you want to undo?",
                          [
                            { text: "Cancel", style: "cancel" },
                            { text: "Undo", style: "destructive", onPress: () => dispatch(undoBall(matchId)) }
                          ]
                        );
                      }}
                    >
                      <Text style={styles.keypadActionBtnSecondaryText}>UNDO BALL</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.keypadActionBtn, { flex: 1, height: 44, backgroundColor: colors.error }]}
                      onPress={() => {
                        showCustomAlert(
                          "End Match as Draw?",
                          "Are you sure you want to end this match as a draw/tie?",
                          [
                            { text: "Cancel", style: "cancel" },
                            {
                              text: "End Match",
                              style: "destructive",
                              onPress: () => executeSettingsAction('end_innings')
                            }
                          ]
                        );
                      }}
                    >
                      <Text style={styles.keypadActionBtnText}>END (DRAW)</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={[styles.keypadActionBtn, { backgroundColor: colors.accent, height: 50 }]}
                    onPress={() => {
                      showCustomAlert(
                        liveState?.inningsNumber >= 4 ? "Start Another Super Over?" : "Start Super Over?",
                        liveState?.inningsNumber >= 4
                          ? "The Super Over ended in a tie. Do you want to start another Super Over to determine the winner?"
                          : "Are you sure you want to start a Super Over to break the tie?",
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Start Super Over",
                            onPress: () => executeSettingsAction('super_over')
                          }
                        ]
                      );
                    }}
                  >
                    <Text style={[styles.keypadActionBtnText, { fontSize: 16 }]}>
                      {liveState?.inningsNumber >= 4 ? '⚡ ANOTHER SUPER OVER' : '⚡ SUPER OVER'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.keypadActionBtn, { backgroundColor: '#D97706', height: 44 }]}
                    onPress={() => setShowDeclareWinnerModal(true)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="trophy" size={16} color="#FFF" style={{ marginRight: 6 }} />
                      <Text style={[styles.keypadActionBtnText, { fontSize: 14 }]}>DECLARE WINNER MANUALLY</Text>
                    </View>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: Spacing.sm }}>
                  <TouchableOpacity
                    style={[styles.keypadActionBtn, styles.keypadActionBtnSecondary, { flex: 1, height: 50 }]}
                    onPress={() => {
                      showCustomAlert(
                        "Undo Ball",
                        "Are you sure you want to undo the last ball?",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Undo", style: "destructive", onPress: () => dispatch(undoBall(matchId)) }
                        ]
                      );
                    }}
                  >
                    <Text style={styles.keypadActionBtnSecondaryText}>UNDO LAST</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.keypadActionBtn, { flex: 1, height: 50, backgroundColor: colors.accent }]}
                    onPress={() => {
                      showCustomAlert(
                        isMatchComplete || isTargetAchieved ? "End Match" : "End Innings",
                        isMatchComplete || isTargetAchieved ? "Are you sure you want to complete this match?" : "Are you sure you want to complete this innings?",
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: isMatchComplete || isTargetAchieved ? "End Match" : "End Innings", onPress: () => executeSettingsAction('end_innings') }
                        ]
                      );
                    }}
                  >
                    <Text style={styles.keypadActionBtnText}>
                      {isMatchComplete ? 'END MATCH' : 'END INNINGS'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ) : (liveState?.needsBowler || !bowler) && !batterNeeded ? (
            <View style={styles.needsBowlerCard}>
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setShowOverCompletedModal(true)}
                style={styles.needsBowlerIconRow}
              >
                <Icon name="cricket" size={28} color={colors.primary} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={styles.needsBowlerTitle}>Over Completed</Text>
                    <Text style={{ color: colors.primary, fontSize: 12, fontFamily: Typography.fontFamily.semiBold }}>View Summary ›</Text>
                  </View>
                  <Text style={styles.needsBowlerSub}>Select bowler for next over or undo previous ball</Text>
                </View>
              </TouchableOpacity>
              <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                <TouchableOpacity
                  style={[styles.keypadActionBtnSecondary, { flex: 1, height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' }]}
                  onPress={handleUndoBall}
                  activeOpacity={0.8}
                >
                  <Text style={styles.keypadActionBtnSecondaryText}>UNDO LAST</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.selectBowlerBtnAction, { flex: 2, height: 48 }]}
                  onPress={() => {
                    if (overModalTimeoutRef.current) {
                      clearTimeout(overModalTimeoutRef.current);
                    }
                    const oversStr = String(liveState?.score?.overs || '0.0');
                    const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
                    dismissedOversRef.current.add(currentOverKey);
                    setShowOverCompletedModal(false);
                    navigation.navigate('SelectBowler', { matchId });
                  }}
                  activeOpacity={0.8}
                >
                  <Icon name="account-plus" size={20} color="#000" />
                  <Text style={styles.selectBowlerBtnActionText}>SELECT BOWLER</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.keypad}>
              {/* Row 1: RUNS [ 0 ] [ 1 ] [ 2 ] [ 3 ] [ UNDO ] */}
              <View style={styles.keypadRow}>
                {[0, 1, 2, 3].map(n => (
                  <ScoreBtn3D key={n} style={styles.scoreBtn} onPress={() => handleScore(n)}>
                    <Text style={styles.scoreBtnText}>{n}</Text>
                  </ScoreBtn3D>
                ))}
                <ScoreBtn3D style={styles.scoreBtnUndo} onPress={handleUndoBall} lift={3}>
                  <Text style={styles.scoreBtnUndoText}>UNDO</Text>
                </ScoreBtn3D>
              </View>

              {/* Row 2: [ 4 ] [ 6 ] [ WICKET ] [ MORE ] */}
              <View style={styles.keypadRow}>
                <ScoreBtn3D style={[styles.scoreBtn, styles.scoreBtnFour]} onPress={() => handleScore(4)}>
                  <Text style={[styles.scoreBtnText, styles.scoreBtnBoundaryText]}>4</Text>
                </ScoreBtn3D>
                <ScoreBtn3D style={[styles.scoreBtn, styles.scoreBtnSix]} onPress={() => handleScore(6)}>
                  <Text style={[styles.scoreBtnText, styles.scoreBtnBoundaryText, { color: '#000000' }]}>6</Text>
                </ScoreBtn3D>
                <ScoreBtn3D style={[styles.scoreBtn, styles.scoreBtnWicket]} onPress={() => setShowWicketPanel(true)}>
                  <Text style={[styles.scoreBtnText, { color: '#fff', fontSize: 15 }]}>WICKET</Text>
                </ScoreBtn3D>
                <ScoreBtn3D style={[styles.scoreBtnExtra, styles.scoreBtnMore]} onPress={() => setShowFiveSevenModal(true)}>
                  <Text style={[styles.scoreBtnExtraText, { color: isDark ? colors.primary : colors.textPrimary }]}>MORE</Text>
                </ScoreBtn3D>
              </View>

              {/* Row 3: EXTRAS [ WD ] [ NB ] [ BYE ] [ LB ] */}
              <View style={styles.keypadRow}>
                {[
                  { label: 'WD', action: () => { setExtraWicketToggle(false); setSelectedExtraRuns(0); setShowExtrasPanel({ type: 'wide' }); } },
                  { label: 'NB', action: () => { setExtraWicketToggle(false); setSelectedExtraRuns(0); setShowExtrasPanel({ type: 'noBall' }); } },
                  { label: 'BYE', action: () => { setExtraWicketToggle(false); setSelectedExtraRuns(0); setShowExtrasPanel({ type: 'bye' }); } },
                  { label: 'LB', action: () => { setExtraWicketToggle(false); setSelectedExtraRuns(0); setShowExtrasPanel({ type: 'legBye' }); } },
                ].map(({ label, action }) => (
                  <ScoreBtn3D key={label} style={styles.scoreBtnExtra} onPress={action} lift={4}>
                    <Text style={styles.scoreBtnExtraText}>{label}</Text>
                  </ScoreBtn3D>
                ))}
              </View>
            </View>
          )}
        </SafeAreaView>
      ) : null}


      {/* Add / Change Scorer Modal */}
      {showAddScorerModal ? (
        <Modal visible={true} transparent animationType="slide" onRequestClose={() => setShowAddScorerModal(false)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
            <View style={{ backgroundColor: colors.background, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '85%', paddingBottom: 30 }}>
              {/* Header */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text style={{ fontSize: 18, fontFamily: Typography.fontFamily.bold, color: colors.textPrimary }}>Add / Change Scorer</Text>
                <TouchableOpacity onPress={() => { setShowAddScorerModal(false); setNewScorerMobile(''); }}>
                  <Icon name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              {/* Tab Bar */}
              <View style={{ flexDirection: 'row', marginHorizontal: 16, marginTop: 14, backgroundColor: colors.surface, borderRadius: 10, padding: 3 }}>
                {[
                  { key: 'teamA', label: match?.teamA?.name || 'Team A' },
                  { key: 'teamB', label: match?.teamB?.name || 'Team B' },
                  { key: 'search', label: 'Search', icon: 'magnify' },
                ].map(tab => (
                  <TouchableOpacity
                    key={tab.key}
                    onPress={() => setScorerTab(tab.key)}
                    style={[
                      { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4 },
                      scorerTab === tab.key && { backgroundColor: colors.primary },
                    ]}
                  >
                    {tab.icon ? (
                      <Icon name={tab.icon} size={13} color={scorerTab === tab.key ? '#000' : colors.textSecondary} />
                    ) : null}
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 11,
                        fontFamily: Typography.fontFamily.semiBold,
                        color: scorerTab === tab.key ? '#000' : colors.textSecondary,
                      }}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Tab Content */}
              {scorerTab === 'search' ? (
                <View style={{ padding: 16 }}>
                  <Text style={{ color: colors.textSecondary, marginBottom: 10, fontSize: 13 }}>Enter mobile number to search and add scorer:</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border }}>
                    <Icon name="phone-outline" size={20} color={colors.textTertiary} />
                    <TextInput
                      style={{ flex: 1, color: colors.textPrimary, fontSize: 15, paddingVertical: 12, marginLeft: 8 }}
                      placeholder="Mobile number (or +code)"
                      placeholderTextColor={colors.textTertiary}
                      keyboardType="phone-pad"
                      value={newScorerMobile}
                      onChangeText={(val) => {
                        if (val === newScorerMobile) return;
                        setNewScorerMobile(val);
                        setScorerSearchResult(null);
                        if (val.replace(/\D/g, '').length >= 8) {
                          handleSearchScorer(val);
                        }
                      }}
                      maxLength={15}
                    />
                    {isScorerSearching && <AppLoader color={colors.primary} size="small" />}
                  </View>

                  {scorerSearchResult && scorerSearchResult.exists && (
                    <View style={{ marginTop: 16, backgroundColor: colors.surfaceVariant, padding: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center' }}>
                      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryAlpha20, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                        <Text style={{ color: colors.primary, fontFamily: Typography.fontFamily.bold, fontSize: 16 }}>
                          {(scorerSearchResult.user?.name || 'U').charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold, fontSize: 15 }}>
                          {scorerSearchResult.user?.name || 'Registered User'}
                        </Text>
                        <Text style={{ color: colors.textSecondary, fontSize: 12 }}>Registered User</Text>
                      </View>
                    </View>
                  )}

                  {scorerSearchResult && !scorerSearchResult.exists && (
                    <Text style={{ color: colors.error, fontSize: 13, marginTop: 12, textAlign: 'center' }}>
                      User not found. Please enter a registered user's number.
                    </Text>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.modalBtnAdd,
                      { marginTop: 16, width: '100%', borderRadius: 10, height: 48, justifyContent: 'center', alignItems: 'center', opacity: (scorerSearchResult && scorerSearchResult.exists && !isLoading) ? 1 : 0.5 }
                    ]}
                    onPress={handleAddScorer}
                    disabled={!scorerSearchResult?.exists || isLoading}
                  >
                    <Text style={[styles.modalBtnTextAdd, { fontSize: 15 }]}>{isLoading ? 'Adding...' : 'Add Scorer'}</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <FlatList
                  data={(() => {
                    const squad = scorerTab === 'teamA'
                      ? (match?.playingXI?.teamA || [])
                      : (match?.playingXI?.teamB || []);
                    // Exclude already-assigned scorers
                    const existingScorers = (match?.scorers || []).map(s => {
                      const id = typeof s === 'object' ? (s._id || s.userId?._id) : s;
                      return String(id);
                    });
                    return squad.filter(p => {
                      const userIdStr = String(p.userId?._id || p.userId || '');
                      const playerIdStr = String(p._id || '');
                      return !existingScorers.includes(userIdStr) && !existingScorers.includes(playerIdStr);
                    });
                  })()}
                  keyExtractor={item => String(item._id || item.userId?._id || Math.random())}
                  initialNumToRender={10}
                  maxToRenderPerBatch={10}
                  windowSize={5}
                  removeClippedSubviews={Platform.OS === 'android'}
                  contentContainerStyle={{ padding: 16, gap: 10 }}
                  showsVerticalScrollIndicator={false}
                  ListEmptyComponent={() => (
                    <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                      <Icon name="account-group-outline" size={48} color={colors.textTertiary} />
                      <Text style={{ color: colors.textTertiary, marginTop: 10, fontSize: 14 }}>No players available</Text>
                      <Text style={{ color: colors.textTertiary, fontSize: 12, marginTop: 4 }}>All players may already be scorers</Text>
                    </View>
                  )}
                  renderItem={({ item }) => {
                    const name = item.name || item.userId?.name || 'Unknown';
                    const role = item.playingRole || item.userId?.role || '';
                    const photo = item.photo || item.userId?.photo;
                    const pid = item._id || item.userId?._id;
                    const isAdding = scorerAddingId === pid;
                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}>
                        {/* Avatar */}
                        {photo ? (
                          <AppImage source={{ uri: getImageUrl(photo) }} style={{ width: 44, height: 44, borderRadius: 22, marginRight: 12 }} />
                        ) : (
                          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primaryAlpha20, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                            <Text style={{ color: colors.primary, fontFamily: Typography.fontFamily.bold, fontSize: 18 }}>{name.charAt(0).toUpperCase()}</Text>
                          </View>
                        )}
                        {/* Name & Role */}
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold, fontSize: 15 }}>{name}</Text>
                          {role ? <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 2 }}>{role}</Text> : null}
                        </View>
                        {/* Add Button */}
                        <TouchableOpacity
                          onPress={() => handleAddScorerFromPlayer(item)}
                          disabled={isAdding}
                          style={{
                            backgroundColor: isAdding ? colors.border : colors.primary,
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                            borderRadius: 8,
                          }}
                        >
                          {isAdding
                            ? <Icon name="loading" size={16} color={colors.textSecondary} />
                            : <Text style={{ color: '#000', fontFamily: Typography.fontFamily.bold, fontSize: 12 }}>Add</Text>
                          }
                        </TouchableOpacity>
                      </View>
                    );
                  }}
                />
              )}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Extras Panel (Bottom Sheet) */}
      {showExtrasPanel ? (
        <View style={styles.bottomSheetOverlay}>
          <View style={[styles.bottomSheet, { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 32 }]}>
            <View style={[styles.bsHeader, { alignItems: 'center', marginBottom: 18, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }]}>
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }} onPress={() => setShowExtrasPanel(null)} activeOpacity={0.7}>
                <Icon name="arrow-left" size={22} color={colors.textPrimary} />
                <Text style={[styles.bsTitle, { color: colors.textPrimary, fontSize: 18 }]}>
                  {showExtrasPanel.type === 'wide' ? 'Wide Delivery' :
                    showExtrasPanel.type === 'noBall' ? 'No Ball Delivery' :
                      showExtrasPanel.type === 'bye' ? 'Bye Runs' : 'Leg Bye Runs'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowExtrasPanel(null)} style={{ padding: 4 }} activeOpacity={0.7}>
                <Icon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {/* Wicket Toggle for WD/NB */}
            {(showExtrasPanel.type === 'wide' || showExtrasPanel.type === 'noBall') && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 14 }}>Wicket on this delivery?</Text>
                <View style={{ flexDirection: 'row', gap: 16 }}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => setExtraWicketToggle(true)}
                    activeOpacity={0.7}
                  >
                    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: extraWicketToggle ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                      {extraWicketToggle && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
                    </View>
                    <Text style={{ color: extraWicketToggle ? colors.textPrimary : colors.textSecondary, fontFamily: extraWicketToggle ? Typography.fontFamily.semiBold : Typography.fontFamily.medium, fontSize: 14 }}>Yes</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => setExtraWicketToggle(false)}
                    activeOpacity={0.7}
                  >
                    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: !extraWicketToggle ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                      {!extraWicketToggle && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
                    </View>
                    <Text style={{ color: !extraWicketToggle ? colors.textPrimary : colors.textSecondary, fontFamily: !extraWicketToggle ? Typography.fontFamily.semiBold : Typography.fontFamily.medium, fontSize: 14 }}>No</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <Text style={{ color: colors.textSecondary, marginBottom: 12, fontFamily: Typography.fontFamily.medium, fontSize: 14 }}>Select additional runs scored:</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 24 }}>
              {[0, 1, 2, 3, 4, 5, 6].map((runs) => {
                const actualRuns = (showExtrasPanel.type === 'bye' || showExtrasPanel.type === 'legBye')
                  ? runs + 1
                  : runs;

                const isSelected = selectedExtraRuns === runs;

                return (
                  <TouchableOpacity
                    key={runs}
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: isSelected ? colors.primary : colors.border,
                      backgroundColor: isSelected ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    onPress={() => setSelectedExtraRuns(runs)}
                  >
                    <Text style={{
                      color: isSelected ? '#000' : colors.textPrimary,
                      fontFamily: Typography.fontFamily.semiBold,
                      fontSize: 16
                    }}>
                      {actualRuns}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {showExtrasPanel.type === 'noBall' && selectedExtraRuns > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 14 }}>Runs scored from:</Text>
                <View style={{ flexDirection: 'row', gap: 16 }}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => setNbRunSource('bat')}
                    activeOpacity={0.7}
                  >
                    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: nbRunSource === 'bat' ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                      {nbRunSource === 'bat' && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
                    </View>
                    <Text style={{ color: nbRunSource === 'bat' ? colors.textPrimary : colors.textSecondary, fontFamily: nbRunSource === 'bat' ? Typography.fontFamily.semiBold : Typography.fontFamily.medium, fontSize: 14 }}>Bat</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => setNbRunSource('byes')}
                    activeOpacity={0.7}
                  >
                    <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: nbRunSource === 'byes' ? colors.primary : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                      {nbRunSource === 'byes' && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary }} />}
                    </View>
                    <Text style={{ color: nbRunSource === 'byes' ? colors.textPrimary : colors.textSecondary, fontFamily: nbRunSource === 'byes' ? Typography.fontFamily.semiBold : Typography.fontFamily.medium, fontSize: 14 }}>Byes</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={{ flexDirection: 'row', gap: 12, marginTop: 10 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  backgroundColor: colors.surfaceVariant,
                  paddingVertical: 14,
                  borderRadius: 12,
                  alignItems: 'center',
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
                onPress={() => setShowExtrasPanel(null)}
              >
                <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold, fontSize: 15 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 1.5,
                  backgroundColor: colors.primary,
                  paddingVertical: 14,
                  borderRadius: 12,
                  alignItems: 'center',
                }}
                onPress={() => {
                  const runs = selectedExtraRuns;
                  const actualRuns = (showExtrasPanel.type === 'bye' || showExtrasPanel.type === 'legBye') ? runs + 1 : runs;
                  const opts = {};
                  let scoreValue = 0;

                  if (showExtrasPanel.type === 'wide') {
                    opts.isWide = true;
                    opts.extraRuns = actualRuns;
                  } else if (showExtrasPanel.type === 'noBall') {
                    opts.isNoBall = true;
                    if (nbRunSource === 'byes') {
                      opts.isBye = true;
                      opts.extraRuns = actualRuns;
                      scoreValue = 0;
                    } else {
                      opts.extraRuns = 0;
                      scoreValue = actualRuns;
                    }
                  } else if (showExtrasPanel.type === 'bye') {
                    opts.isBye = true;
                    opts.extraRuns = actualRuns;
                  } else if (showExtrasPanel.type === 'legBye') {
                    opts.isLegBye = true;
                    opts.extraRuns = actualRuns;
                  }

                  if (extraWicketToggle && (showExtrasPanel.type === 'wide' || showExtrasPanel.type === 'noBall')) {
                    setPendingExtraOpts(opts);
                    setPendingExtraScore(scoreValue);
                    setShowExtrasPanel(null);
                    setExtraWicketToggle(false);
                    setShowWicketPanel(true);
                  } else {
                    handleScore(scoreValue, opts);
                    setShowExtrasPanel(null);
                  }
                }}
              >
                <Text style={{ color: '#000', fontFamily: Typography.fontFamily.bold, fontSize: 15 }}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}

      {/* Wicket Panel */}
      {showWicketPanel ? (
        <View style={styles.bottomSheetOverlay}>
          <View style={styles.bottomSheet}>
            <View style={styles.bsHeader}>
              <Text style={[styles.bsTitle, { color: colors.textPrimary }]}>Wicket</Text>
              <TouchableOpacity onPress={() => {
                setShowWicketPanel(false);
                setPendingExtraOpts(null);
                setPendingExtraScore(0);
              }}><Icon name="close" size={24} color={colors.textPrimary} /></TouchableOpacity>
            </View>
            <View style={styles.bsGrid}>
              {(() => {
                let availableWickets = ['bowled', 'caught', 'caught_behind', 'caught_and_bowled', 'lbw', 'run_out', 'stumped', 'hit_wicket', 'obstructing_field', 'cheating'];
                if (pendingExtraOpts?.isWide) availableWickets = ['stumped', 'run_out', 'hit_wicket', 'obstructing_field', 'cheating'];
                if (pendingExtraOpts?.isNoBall) availableWickets = ['run_out', 'obstructing_field', 'cheating'];

                const WICKET_META = {
                  bowled: { image: require('../../../../Bowled.png'), label: 'Bowled' },
                  caught: { image: require('../../../../Caught.png'), label: 'Caught' },
                  caught_behind: { image: require('../../../../CaughtBehind.png'), label: 'Caught Behind' },
                  caught_and_bowled: { image: require('../../../../CaughtBowled.png'), label: 'Caught & Bowled' },
                  lbw: { image: require('../../../../LBW.png'), label: 'LBW' },
                  run_out: { image: require('../../../../RunOut.png'), label: 'Run Out' },
                  stumped: { image: require('../../../../Stumped.png'), label: 'Stumped' },
                  hit_wicket: { image: require('../../../../HitWicket.png'), label: 'Hit Wicket' },
                  obstructing_field: { image: require('../../../../FieldRestrict.png'), label: 'Obstructing Field' },
                  cheating: { image: require('../../../../Cheating.png'), label: 'Cheating' },
                };

                const wicketColor = isDark ? '#FF8A80' : '#D32F2F';

                return availableWickets.map((type) => {
                  const meta = WICKET_META[type] || { icon: 'close-circle', label: type.replace(/_/g, ' ').toUpperCase() };
                  return (
                    <TouchableOpacity
                      key={type}
                      style={[styles.bsBtn, styles.bsBtnDanger, {
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingVertical: 14,
                        paddingHorizontal: 8,
                        gap: 8,
                        width: '48%',
                        height: 90,
                      }]}
                      onPress={() => handleWicketSelect(type)}
                    >
                      {meta.image
                        ? <AppImage source={meta.image} style={{ width: 44, height: 44, tintColor: wicketColor }} resizeMode="contain" />
                        : <Icon name={meta.icon} size={38} color={wicketColor} />
                      }
                      <Text style={[styles.bsBtnText, { fontSize: 10, textAlign: 'center', color: wicketColor, fontFamily: Typography.fontFamily.bold }]}>{meta.label.toUpperCase()}</Text>
                    </TouchableOpacity>
                  );
                });




              })()}
            </View>
          </View>
        </View>
      ) : null}

      {/* Advanced Wicket Modal */}
      {showAdvancedWicketModal ? (
        <Modal visible={true} transparent animationType="slide">
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, fielderSelectionMode ? { height: '80%' } : { maxHeight: '80%' }]}>
              {fielderSelectionMode ? (
                <View style={{ flex: 1, width: '100%' }}>
                  <View style={[styles.bsHeader, { paddingHorizontal: 0, marginBottom: 15, alignItems: 'center' }]}>
                    <TouchableOpacity onPress={() => setFielderSelectionMode(null)}><Icon name="arrow-left" size={24} color={colors.textPrimary} /></TouchableOpacity>
                    <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.modalTitle, { flex: 1, textAlign: 'center', marginHorizontal: 10, marginBottom: 0 }]}>Select {fielderSelectionMode === 'primary' ? 'Primary Fielder' : 'Secondary Fielder'}</Text>
                    <View style={{ width: 24 }} />
                  </View>
                  <FlatList
                    data={(() => {
                      const batId = String(liveState?.battingTeam?._id || liveState?.battingTeam || '');
                      const tAId = String(liveState?.match?.teamA?._id || liveState?.match?.teamA || '');
                      const isTeamABatting = batId === tAId;
                      return (isTeamABatting ? liveState?.match?.playingXI?.teamB : liveState?.match?.playingXI?.teamA) || [];
                    })()}
                    keyExtractor={item => item._id}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ gap: 10, paddingBottom: 20 }}
                    ListHeaderComponent={() => {
                      if (fielderSelectionMode === 'secondary') {
                        return (
                          <TouchableOpacity
                            style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border, marginBottom: 10 }}
                            onPress={() => { setSecondaryFielder(null); setFielderSelectionMode(null); }}
                          >
                            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                              <Icon name="close" size={20} color={colors.textSecondary} />
                            </View>
                            <Text style={{ color: colors.textPrimary, fontSize: 16 }}>None</Text>
                          </TouchableOpacity>
                        );
                      }
                      return null;
                    }}
                    renderItem={({ item }) => {
                      if (fielderSelectionMode === 'secondary' && item._id === primaryFielder) return null;
                      const photo = item.photo || item.user?.photo || item.userId?.photo || item.avatar || item.profileImage || item.image || item.profilePic || item.profile;
                      return (
                        <TouchableOpacity
                          style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                          onPress={() => {
                            if (fielderSelectionMode === 'primary') setPrimaryFielder(item._id);
                            if (fielderSelectionMode === 'secondary') setSecondaryFielder(item._id);
                            setFielderSelectionMode(null);
                          }}
                        >
                          {photo ? (
                            <AppImage source={{ uri: getImageUrl(photo) }} style={{ width: 40, height: 40, borderRadius: 20, marginRight: 12 }} />
                          ) : (
                            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                              <Text style={{ color: '#000', fontWeight: 'bold' }}>{item.name.charAt(0).toUpperCase()}</Text>
                            </View>
                          )}
                          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ color: colors.textPrimary, fontSize: 16, flexShrink: 1 }} numberOfLines={1}>{item.name}</Text>
                            {!!item?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={14} />}
                          </View>
                        </TouchableOpacity>
                      );
                    }}
                  />
                </View>
              ) : (
                <>
                  <View style={styles.bsHeader}>
                    <Text style={styles.modalTitle}>{advWicketType?.replace(/_/g, ' ').toUpperCase()}</Text>
                    <TouchableOpacity onPress={() => setShowAdvancedWicketModal(false)}><Icon name="close" size={24} color={colors.textPrimary} /></TouchableOpacity>
                  </View>
                  <KeyboardAwareScrollView enableOnAndroid={true} extraScrollHeight={20} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={{ width: '100%' }}>

                    {/* Dismissed Batter Selection (For Run Out, Obstructing, Cheating, Retired) */}
                    {['run_out', 'obstructing_field', 'cheating', 'retired_hurt', 'retired_out'].includes(advWicketType) && (
                      <View style={{ marginBottom: 20 }}>
                        <Text style={{ color: colors.textSecondary, marginBottom: 10 }}>Who got out?</Text>
                        <View style={{ flexDirection: 'row', gap: 10 }}>
                          {[liveState.striker, liveState.nonStriker].filter(Boolean).map(b => (
                            <TouchableOpacity
                              key={b._id}
                              style={[{ flexDirection: 'row', alignItems: 'center', padding: 8, borderRadius: 8, flex: 1 }, dismissedBatter === b._id ? { backgroundColor: colors.primary } : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }]}
                              onPress={() => setDismissedBatter(b._id)}
                            >
                              {(b.photo || b.userId?.photo || b.avatar) ? (
                                <AppImage source={{ uri: getImageUrl(b.photo || b.userId?.photo || b.avatar) }} style={{ width: 36, height: 36, borderRadius: 18, marginRight: 8 }} resizeMode="cover" />
                              ) : (
                                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: dismissedBatter === b._id ? '#000' : colors.primary, justifyContent: 'center', alignItems: 'center', marginRight: 8 }}>
                                  <Text style={{ color: dismissedBatter === b._id ? colors.primary : '#000', fontWeight: 'bold' }}>{b.name.charAt(0).toUpperCase()}</Text>
                                </View>
                              )}
                              <Text style={[{ flex: 1, fontSize: 14, fontWeight: '600' }, dismissedBatter === b._id ? { color: '#000' } : { color: colors.textPrimary }]} numberOfLines={1}>{b.name}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* Fielder Selection (For Caught, Caught Behind, Stumped, Run Out) */}
                    {['caught', 'caught_behind', 'stumped', 'run_out'].includes(advWicketType) && (
                      <View style={{ marginBottom: 20 }}>
                        <Text style={{ color: colors.textSecondary, marginBottom: 10 }}>
                          {advWicketType === 'run_out' ? 'Primary Fielder (Assisted by)' : advWicketType === 'stumped' ? 'Stumped by' : 'Catcher'}
                        </Text>
                        {(() => {
                          const _batId = String(liveState?.battingTeam?._id || liveState?.battingTeam || '');
                          const _tAId = String(liveState?.match?.teamA?._id || liveState?.match?.teamA || '');
                          const isTeamABatting = _batId === _tAId;
                          const fieldingSquad = (isTeamABatting ? liveState?.match?.playingXI?.teamB : liveState?.match?.playingXI?.teamA) || [];
                          const selected = fieldingSquad.find(f => String(f._id) === String(primaryFielder));
                          return (
                            <TouchableOpacity
                              style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                              onPress={() => setFielderSelectionMode('primary')}
                            >
                              {selected ? (
                                selected.photo ? (
                                  <AppImage source={{ uri: getImageUrl(selected.photo) }} style={{ width: 40, height: 40, borderRadius: 20, marginRight: 12 }} />
                                ) : (
                                  <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                                    <Text style={{ color: '#000', fontWeight: 'bold' }}>{selected.name.charAt(0).toUpperCase()}</Text>
                                  </View>
                                )
                              ) : (
                                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                                  <Icon name="account" size={20} color={colors.textSecondary} />
                                </View>
                              )}
                              <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ color: colors.textPrimary, fontSize: 16 }}>{selected ? selected.name : 'Tap to Select Fielder'}</Text>
                            {!!selected?.career?.isGoldVerified && <VerifiedBadge isGold={true} size={14} />}
                          </View>
                              </View>
                              <Icon name="chevron-down" size={20} color={colors.textTertiary} />
                            </TouchableOpacity>
                          );
                        })()}
                      </View>
                    )}

                    {/* Secondary Fielder (For Run Out) */}
                    {advWicketType === 'run_out' && (
                      <View style={{ marginBottom: 20 }}>
                        <Text style={{ color: colors.textSecondary, marginBottom: 10 }}>Secondary Fielder (Optional)</Text>
                        {(() => {
                          const _batId2 = String(liveState?.battingTeam?._id || liveState?.battingTeam || '');
                          const _tAId2 = String(liveState?.match?.teamA?._id || liveState?.match?.teamA || '');
                          const isTeamABatting = _batId2 === _tAId2;
                          const fieldingSquad = (isTeamABatting ? liveState?.match?.playingXI?.teamB : liveState?.match?.playingXI?.teamA) || [];
                          const selected = fieldingSquad.find(f => String(f._id) === String(secondaryFielder));
                          return (
                            <TouchableOpacity
                              style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, padding: 12, borderRadius: 8, borderWidth: 1, borderColor: colors.border }}
                              onPress={() => setFielderSelectionMode('secondary')}
                            >
                              {selected ? (
                                selected.photo ? (
                                  <AppImage source={{ uri: getImageUrl(selected.photo) }} style={{ width: 40, height: 40, borderRadius: 20, marginRight: 12 }} />
                                ) : (
                                  <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                                    <Text style={{ color: '#000', fontWeight: 'bold' }}>{selected.name.charAt(0).toUpperCase()}</Text>
                                  </View>
                                )
                              ) : (
                                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.border, justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                                  <Icon name="account-off" size={20} color={colors.textSecondary} />
                                </View>
                              )}
                              <View style={{ flex: 1 }}>
                                <Text style={{ color: colors.textPrimary, fontSize: 16 }}>{selected ? selected.name : 'None (Tap to Select)'}</Text>
                              </View>
                              <Icon name="chevron-down" size={20} color={colors.textTertiary} />
                            </TouchableOpacity>
                          );
                        })()}
                      </View>
                    )}

                    {/* Runs completed on Run Out */}
                    {advWicketType === 'run_out' && !pendingExtraOpts && (
                      <View style={{ marginBottom: 20 }}>
                        <Text style={{ color: colors.textSecondary, marginBottom: 10 }}>Runs completed before Run Out</Text>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                          {[0, 1, 2, 3, 4, 5].map(runs => (
                            <TouchableOpacity
                              key={runs}
                              style={[{ flex: 1, paddingVertical: 12, backgroundColor: colors.surfaceVariant, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: 'transparent' }, advWicketRuns === runs && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                              onPress={() => setAdvWicketRuns(runs)}
                            >
                              <Text style={[{ color: colors.textPrimary, fontSize: 16, fontFamily: Typography.fontFamily.semiBold }, advWicketRuns === runs && { color: '#000' }]}>{runs}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    <TouchableOpacity style={styles.modalBtnAdd} onPress={submitAdvancedWicket}>
                      <Text style={styles.modalBtnTextAdd}>Save Wicket</Text>
                    </TouchableOpacity>
                  </KeyboardAwareScrollView>
                </>
              )}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Settings Modal (Right Sidebar) */}
      {showSettingsModal ? (
        <Modal visible={true} transparent animationType="fade" onRequestClose={() => setShowSettingsModal(false)}>
          <TouchableOpacity
            style={styles.sidebarBackdrop}
            activeOpacity={1}
            onPress={() => setShowSettingsModal(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              style={styles.sidebarSheet}
            >
              {/* Sidebar Header */}
              <View style={styles.sidebarHeader}>
                <View style={styles.sidebarHeaderLeft}>
                  <View style={styles.sidebarHeaderIconBadge}>
                    <Icon name="cog" size={20} color={colors.primary} />
                  </View>
                  <View>
                    <Text style={styles.sidebarHeaderTitle}>Match Controls</Text>
                    <Text style={styles.sidebarHeaderSub}>Innings {liveState?.inningsNumber || 1} Settings</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.sidebarCloseBtn}
                  onPress={() => setShowSettingsModal(false)}
                  activeOpacity={0.7}
                >
                  <Icon name="close" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.sidebarHairline} />

              <KeyboardAwareScrollView
                enableOnAndroid={true}
                extraScrollHeight={20}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: Math.max(safeBottom, 20) }}
              >
                {/* QUICK ACTIONS SECTION */}
                <Text style={styles.sidebarSectionTitle}>Quick Actions</Text>

                <TouchableOpacity
                  style={styles.sidebarCard}
                  activeOpacity={0.7}
                  onPress={() => handleSettingsAction('view_scoreboard')}
                >
                  <View style={[styles.sidebarCardIconBox, { backgroundColor: `${colors.primary}20` }]}>
                    <Icon name="clipboard-text-outline" size={20} color={colors.primary} />
                  </View>
                  <View style={styles.sidebarCardBody}>
                    <Text style={styles.sidebarCardTitle}>View Full Scorecard</Text>
                    <Text style={styles.sidebarCardDesc}>Detailed breakdown of match stats</Text>
                  </View>
                  <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                </TouchableOpacity>

                {(isCreator || isScorer) && (
                  <TouchableOpacity
                    style={styles.sidebarCard}
                    activeOpacity={0.7}
                    onPress={() => handleSettingsAction('edit_match_details')}
                  >
                    <View style={[styles.sidebarCardIconBox, { backgroundColor: `${colors.primary}20` }]}>
                      <Icon name="tune-variant" size={20} color={colors.primary} />
                    </View>
                    <View style={styles.sidebarCardBody}>
                      <Text style={styles.sidebarCardTitle}>Edit Match Details</Text>
                      <Text style={styles.sidebarCardDesc}>Edit overs, overs/bowler, wickets & format</Text>
                    </View>
                    <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>
                )}



                {(isCreator || isScorer) && isMatchActive ? (
                  <>
                    <Text style={[styles.sidebarSectionTitle, { marginTop: 16 }]}>Innings Controls</Text>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('add_penalty_runs')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(16, 185, 129, 0.12)' }]}>
                        <Icon name="plus-circle-outline" size={20} color="#10B981" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Add Penalty Runs</Text>
                        <Text style={styles.sidebarCardDesc}>Award extra runs to either team</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('retired_hurt')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(244, 63, 94, 0.12)' }]}>
                        <Icon name="medical-bag" size={20} color="#F43F5E" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Retired Hurt</Text>
                        <Text style={styles.sidebarCardDesc}>Mark current batter as retired</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('change_bowler')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(234, 179, 8, 0.12)' }]}>
                        <Icon name="account-switch" size={20} color="#EAB308" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Change Bowler (Mid-Over)</Text>
                        <Text style={styles.sidebarCardDesc}>
                          {currentOverBalls && currentOverBalls.length > 0
                            ? `Replace injured bowler for remaining ${Math.max(0, 6 - currentOverBalls.filter(b => !b.isWide && !b.isNoBall).length)} balls`
                            : 'Select or change bowler for this over'}
                        </Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('declare_innings')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(249, 115, 22, 0.12)' }]}>
                        <Icon name="flag-outline" size={20} color="#F97316" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Declare Innings</Text>
                        <Text style={styles.sidebarCardDesc}>Conclude current batting innings</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('end_innings')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(100, 116, 139, 0.12)' }]}>
                        <Icon name="stop-circle-outline" size={20} color="#64748B" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>End Innings Manually</Text>
                        <Text style={styles.sidebarCardDesc}>Advance to next innings</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('declare_winner')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(245, 158, 11, 0.15)' }]}>
                        <Icon name="trophy" size={20} color="#D97706" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Declare Winner Manually</Text>
                        <Text style={styles.sidebarCardDesc}>Select winning team and award match</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>

                    {/* 2nd Innings Settings */}
                    {liveState?.inningsNumber >= 2 && (
                      <>
                        <Text style={[styles.sidebarSectionTitle, { marginTop: 16 }]}>2nd Innings Rain / Rules</Text>

                        <TouchableOpacity
                          style={styles.sidebarCard}
                          activeOpacity={0.7}
                          onPress={() => handleSettingsAction('revise_overs')}
                        >
                          <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(14, 165, 233, 0.12)' }]}>
                            <Icon name="weather-lightning-rainy" size={20} color="#0EA5E9" />
                          </View>
                          <View style={styles.sidebarCardBody}>
                            <Text style={styles.sidebarCardTitle}>Revised Target (Rain / DLS)</Text>
                            <Text style={styles.sidebarCardDesc}>Reduce overs & recalculate target</Text>
                          </View>
                          <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.sidebarCard}
                          activeOpacity={0.7}
                          onPress={() => handleSettingsAction('declare_dls')}
                        >
                          <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(139, 92, 246, 0.12)' }]}>
                            <Icon name="scale-balance" size={20} color="#8B5CF6" />
                          </View>
                          <View style={styles.sidebarCardBody}>
                            <Text style={styles.sidebarCardTitle}>Declare Winner via DLS</Text>
                            <Text style={styles.sidebarCardDesc}>End match using DLS method</Text>
                          </View>
                          <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                        </TouchableOpacity>
                      </>
                    )}

                    {/* Abandon Match */}
                    <Text style={[styles.sidebarSectionTitle, { marginTop: 20 }]}>Danger Zone</Text>
                    <TouchableOpacity
                      style={styles.sidebarDangerCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('abandon')}
                    >
                      <View style={styles.sidebarDangerIconBox}>
                        <Icon name="cancel" size={20} color={colors.error} />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarDangerTitle}>Abandon Match</Text>
                        <Text style={styles.sidebarDangerDesc}>Irreversible — match will be void</Text>
                      </View>
                      <Icon name="alert-circle-outline" size={18} color={colors.error} />
                    </TouchableOpacity>

                    {/* Delete Match for Scorer / Creator */}
                    <TouchableOpacity
                      style={[styles.sidebarDangerCard, { marginTop: 10 }]}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('delete_match')}
                    >
                      <View style={styles.sidebarDangerIconBox}>
                        <Icon name="trash-can-outline" size={20} color={colors.error} />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarDangerTitle}>Delete Match</Text>
                        <Text style={styles.sidebarDangerDesc}>Permanently remove match and all scores</Text>
                      </View>
                      <Icon name="alert-circle-outline" size={18} color={colors.error} />
                    </TouchableOpacity>
                  </>
                ) : null}

                {(isCreator || isScorer) && !isMatchActive && liveState?.match?.status === 'completed' ? (
                  <>
                    <Text style={[styles.sidebarSectionTitle, { marginTop: 16 }]}>Match Outcome</Text>
                    <TouchableOpacity
                      style={styles.sidebarCard}
                      activeOpacity={0.7}
                      onPress={() => handleSettingsAction('declare_winner')}
                    >
                      <View style={[styles.sidebarCardIconBox, { backgroundColor: 'rgba(245, 158, 11, 0.15)' }]}>
                        <Icon name="trophy" size={20} color="#D97706" />
                      </View>
                      <View style={styles.sidebarCardBody}>
                        <Text style={styles.sidebarCardTitle}>Declare Winner Manually</Text>
                        <Text style={styles.sidebarCardDesc}>Select winning team to award or set result</Text>
                      </View>
                      <Icon name="chevron-right" size={18} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </>
                ) : null}
              </KeyboardAwareScrollView>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      ) : null}

      {/* ── Over Completed Summary Modal (Bootstrap Dialog Style) ── */}
      <Modal
        visible={showOverCompletedModal && isFocused}
        animationType="fade"
        transparent={true}
        onRequestClose={() => {
          if (overModalTimeoutRef.current) {
            clearTimeout(overModalTimeoutRef.current);
          }
          const oversStr = String(liveState?.score?.overs || '0.0');
          const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
          dismissedOversRef.current.add(currentOverKey);
          setShowOverCompletedModal(false);
        }}
      >
        <View style={styles.overModalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => {
              if (overModalTimeoutRef.current) {
                clearTimeout(overModalTimeoutRef.current);
              }
              const oversStr = String(liveState?.score?.overs || '0.0');
              const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
              dismissedOversRef.current.add(currentOverKey);
              setShowOverCompletedModal(false);
            }}
          />
          <View style={[styles.overModalContent, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {/* Header */}
            <View style={styles.overModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <View style={[styles.overModalIconBox, { backgroundColor: `${colors.primary}20` }]}>
                  <Icon name="cricket" size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.overModalTitle, { color: colors.textPrimary }]}>
                    Over {overCompletedStats.overNumber} Completed
                  </Text>
                  <Text style={[styles.overModalSub, { color: colors.textSecondary }]}>
                    Bowled by {overCompletedStats.bowlerName}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => {
                  if (overModalTimeoutRef.current) {
                    clearTimeout(overModalTimeoutRef.current);
                  }
                  const oversStr = String(liveState?.score?.overs || '0.0');
                  const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
                  dismissedOversRef.current.add(currentOverKey);
                  setShowOverCompletedModal(false);
                }}
                style={[styles.overModalCloseBtn, { backgroundColor: colors.surfaceVariant }]}
                activeOpacity={0.7}
              >
                <Icon name="close" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Bowled Deliveries (Scrollable) */}
            <View style={styles.overDeliveriesHeaderRow}>
              <Text style={[styles.overModalSectionTitle, { color: colors.textTertiary }]}>
                DELIVERIES ({overCompletedStats.deliveries.length} BALLS)
              </Text>
            </View>
            <View style={[styles.overDeliveriesScrollWrapper, { backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F3F4F6', borderColor: colors.border }]}>
              <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                nestedScrollEnabled={true}
                contentContainerStyle={styles.overDeliveriesRow}
              >
                {overCompletedStats.deliveries.map((ball, i) => {
                  const isWicket = ball.type === 'wicket' || ball.display === 'W';
                  const isFour = ball.display ? String(ball.display).includes('4') : ball.runs === 4;
                  const isSix = ball.display ? String(ball.display).includes('6') : ball.runs === 6;
                  const isZero = ball.runs === 0 && !isWicket;
                  const isExtra = ball.display && (String(ball.display).includes('Wd') || String(ball.display).includes('Nb') || String(ball.display).includes('Lb') || String(ball.display).includes('B'));

                  return (
                    <View
                      key={i}
                      style={[
                        styles.overBallCircle,
                        isWicket && { backgroundColor: '#F44336', borderColor: '#D32F2F' },
                        isFour && { backgroundColor: '#4CAF50', borderColor: '#388E3C' },
                        isSix && { backgroundColor: colors.primary, borderColor: isDark ? '#E6B800' : '#D4A300' },
                        isZero && { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                        isExtra && { backgroundColor: colors.surfaceVariant, borderColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          styles.overBallText,
                          (isWicket || isFour) && { color: '#FFF' },
                          isSix && { color: '#000', fontFamily: Typography.fontFamily.bold },
                          isZero && { color: colors.textSecondary },
                          isExtra && { color: colors.primary },
                          !isWicket && !isFour && !isSix && !isZero && !isExtra && { color: colors.textPrimary }
                        ]}
                        numberOfLines={1}
                      >
                        {ball.display}
                      </Text>
                    </View>
                  );
                })}
              </ScrollView>
            </View>

            {/* Total runs from the over */}
            <View style={[styles.overStatsRow, { backgroundColor: colors.surfaceVariant, borderColor: colors.border, borderWidth: 1 }]}>
              <View style={styles.overStatItem}>
                <Text style={[styles.overStatValue, { color: colors.primary }]}>
                  {overCompletedStats.runsThisOver} {overCompletedStats.runsThisOver === 1 ? 'Run' : 'Runs'}
                </Text>
                <Text style={[styles.overStatLabel, { color: colors.textSecondary }]}>From Over</Text>
              </View>
              <View style={[styles.overStatDivider, { backgroundColor: colors.border }]} />
              <View style={styles.overStatItem}>
                <Text style={[styles.overStatValue, { color: overCompletedStats.wicketsThisOver > 0 ? '#F44336' : colors.textPrimary }]}>
                  {overCompletedStats.wicketsThisOver} {overCompletedStats.wicketsThisOver === 1 ? 'Wkt' : 'Wkts'}
                </Text>
                <Text style={[styles.overStatLabel, { color: colors.textSecondary }]}>Wickets</Text>
              </View>
              <View style={[styles.overStatDivider, { backgroundColor: colors.border }]} />
              <View style={styles.overStatItem}>
                <Text style={[styles.overStatValue, { color: colors.textPrimary }]}>
                  {overCompletedStats.extrasThisOver}
                </Text>
                <Text style={[styles.overStatLabel, { color: colors.textSecondary }]}>Extras</Text>
              </View>
            </View>

            {/* Score Comparison (Last Over Score & After This Over Score) */}
            <View style={[styles.overScoreCompareCard, { backgroundColor: isDark ? '#141414' : '#F9FAFB', borderColor: colors.border }]}>
              <View style={styles.overCompareRow}>
                {/* Last Over Score */}
                <View style={styles.overCompareCol}>
                  <Text style={[styles.overCompareLabel, { color: colors.textTertiary }]}>LAST OVER SCORE</Text>
                  <Text style={[styles.overCompareScore, { color: colors.textSecondary }]}>
                    {overCompletedStats.runsBeforeOver}/{overCompletedStats.wicketsBeforeOver}
                  </Text>
                  <Text style={[styles.overCompareSub, { color: colors.textTertiary }]}>
                    {overCompletedStats.prevOversStr} ov
                  </Text>
                </View>

                {/* Arrow */}
                <View style={styles.overCompareArrowBox}>
                  <Icon name="arrow-right-bold" size={18} color={colors.primary} />
                  <View style={[styles.overCompareBadge, { backgroundColor: `${colors.primary}20` }]}>
                    <Text style={[styles.overCompareBadgeText, { color: colors.primary }]}>
                      +{overCompletedStats.runsThisOver}
                    </Text>
                  </View>
                </View>

                {/* After This Over Score */}
                <View style={styles.overCompareCol}>
                  <Text style={[styles.overCompareLabel, { color: colors.primary }]}>AFTER THIS OVER</Text>
                  <Text style={[styles.overCompareScore, { color: colors.textPrimary }]}>
                    {overCompletedStats.currentTotalRuns}/{overCompletedStats.currentTotalWickets}
                  </Text>
                  <Text style={[styles.overCompareSub, { color: colors.textSecondary }]}>
                    {overCompletedStats.currentOversStr} ov
                  </Text>
                </View>
              </View>
            </View>

            {/* Action Buttons: Undo Last Ball & Select Bowler */}
            <View style={styles.overModalActions}>
              <TouchableOpacity
                style={[styles.overModalUndoBtn, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                onPress={() => {
                  if (overModalTimeoutRef.current) {
                    clearTimeout(overModalTimeoutRef.current);
                  }
                  const oversStr = String(liveState?.score?.overs || '0.0');
                  const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
                  dismissedOversRef.current.delete(currentOverKey);
                  setShowOverCompletedModal(false);
                  handleUndoBall();
                }}
                activeOpacity={0.8}
              >
                <Icon name="undo" size={16} color={colors.textPrimary} />
                <Text style={[styles.overModalUndoText, { color: colors.textPrimary }]}>UNDO LAST</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.overModalSelectBtn, { backgroundColor: colors.primary }]}
                onPress={() => {
                  if (overModalTimeoutRef.current) {
                    clearTimeout(overModalTimeoutRef.current);
                  }
                  const oversStr = String(liveState?.score?.overs || '0.0');
                  const currentOverKey = `${liveState?.inningsNumber || 1}_${oversStr}`;
                  dismissedOversRef.current.add(currentOverKey);
                  setShowOverCompletedModal(false);
                  navigation.navigate('SelectBowler', { matchId });
                }}
                activeOpacity={0.8}
              >
                <Icon name="account-plus" size={18} color="#000" />
                <Text style={styles.overModalSelectText}>SELECT BOWLER</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Edit Match Details Modal */}
      <EditMatchModal
        visible={showEditMatchModal}
        onClose={() => setShowEditMatchModal(false)}
        match={liveState?.match || match}
        onUpdate={() => {
          dispatch(fetchLiveState(cleanMatchId));
        }}
      />


      {/* Penalty Modal */}
      {showPenaltyModal ? (
        <Modal visible={true} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Penalty Runs</Text>
              <Text style={styles.modalSub}>Add runs without counting a ball.</Text>

              <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>Award Penalty to:</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 20 }}>
                <TouchableOpacity style={[styles.bsBtn, { flex: 1 }, penaltyTeam === 'batting' ? { backgroundColor: colors.primary } : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }]} onPress={() => setPenaltyTeam('batting')}>
                  <Text style={[styles.bsBtnText, penaltyTeam === 'batting' ? { color: '#000' } : { color: colors.textPrimary }]}>Batting Team</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.bsBtn, { flex: 1 }, penaltyTeam === 'fielding' ? { backgroundColor: colors.primary } : { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }]} onPress={() => setPenaltyTeam('fielding')}>
                  <Text style={[styles.bsBtnText, penaltyTeam === 'fielding' ? { color: '#000' } : { color: colors.textPrimary }]}>Fielding Team</Text>
                </TouchableOpacity>
              </View>

              <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>Penalty Runs:</Text>
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={penaltyRuns}
                onChangeText={setPenaltyRuns}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowPenaltyModal(false)}>
                  <Text style={styles.modalBtnTextCancel}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalBtnAdd} onPress={submitPenaltyRuns}>
                  <Text style={styles.modalBtnTextAdd}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Revise Match Modal (Rain/DLS) */}
      {showReviseModal ? (
        <Modal visible={true} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Revise Match</Text>
              <Text style={styles.modalSub}>Reduce overs due to rain or other interruptions.</Text>

              <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>Revised Total Overs:</Text>
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={revisedOvers}
                onChangeText={setRevisedOvers}
              />

              {liveState?.inningsNumber === 2 && (
                <>
                  <Text style={{ color: colors.textTertiary, fontSize: 12, marginTop: 10 }}>Note: The revised target will be automatically calculated using the DLS method.</Text>
                </>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowReviseModal(false)}>
                  <Text style={styles.modalBtnTextCancel}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalBtnAdd} onPress={submitReviseMatch}>
                  <Text style={styles.modalBtnTextAdd}>Save Revision</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Abandon Match Modal */}
      {showAbandonModal ? (
        <Modal visible={true} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Abandon Match</Text>
              <Text style={styles.modalSub}>Are you sure you want to abandon this match? This action cannot be undone.</Text>

              <Text style={{ color: colors.textSecondary, marginBottom: 8, marginTop: 10 }}>Reason for abandoning:</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {['Rain', 'Bad Light', 'Pitch Unplayable', 'Other'].map(r => {
                  const presets = ['Rain', 'Bad Light', 'Pitch Unplayable'];
                  const isPresetSelected = presets.includes(abandonReason);
                  const isOtherSelected = !isPresetSelected && abandonReason !== '';
                  const isSelected = r === 'Other' ? isOtherSelected : abandonReason === r;

                  return (
                    <TouchableOpacity
                      key={r}
                      style={{
                        backgroundColor: isSelected ? colors.primary : colors.surface,
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        borderRadius: 16,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.primary : colors.border
                      }}
                      onPress={() => setAbandonReason(r === 'Other' ? 'Custom Reason' : r)}
                    >
                      <Text style={{ color: isSelected ? '#000' : colors.textPrimary, fontSize: 12 }}>{r}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {(!['Rain', 'Bad Light', 'Pitch Unplayable'].includes(abandonReason)) && (
                <TextInput
                  style={[styles.modalInput, { height: 80 }]}
                  placeholder="Type custom reason here"
                  placeholderTextColor={colors.textTertiary}
                  value={abandonReason === 'Custom Reason' ? '' : abandonReason}
                  onChangeText={setAbandonReason}
                  multiline
                />
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowAbandonModal(false)}>
                  <Text style={styles.modalBtnTextCancel}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.modalBtnAdd, { backgroundColor: colors.error }]} onPress={submitAbandon}>
                  <Text style={[styles.modalBtnTextAdd, { color: '#FFF' }]}>Abandon Match</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Declare Winner Manually Modal */}
      {showDeclareWinnerModal ? (
        <Modal visible={true} transparent animationType="fade" onRequestClose={() => setShowDeclareWinnerModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { maxWidth: 400 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 14 }}>
                <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(245, 158, 11, 0.15)', justifyContent: 'center', alignItems: 'center', marginRight: 12 }}>
                  <Icon name="trophy" size={22} color="#D97706" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalTitle, { marginBottom: 2, fontSize: 18 }]}>Declare Match Winner</Text>
                  <Text style={[styles.modalSub, { marginBottom: 0, fontSize: 13 }]}>Select the team to award this match to</Text>
                </View>
                <TouchableOpacity onPress={() => setShowDeclareWinnerModal(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <Icon name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
                Choosing a team will immediately conclude the match and record them as the official winner.
              </Text>

              {(() => {
                const matchObj = liveState?.match || match;
                const teamAObj = matchObj?.teamA;
                const teamBObj = matchObj?.teamB;
                const teamAId = String(teamAObj?._id || teamAObj || '');
                const teamBId = String(teamBObj?._id || teamBObj || '');
                const teamAName = teamAObj?.name || 'Team A';
                const teamBName = teamBObj?.name || 'Team B';

                return (
                  <View style={{ gap: 12, marginBottom: 20 }}>
                    {/* Team A Card */}
                    <TouchableOpacity
                      activeOpacity={0.7}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        padding: 16,
                        backgroundColor: colors.surfaceVariant,
                        borderRadius: BorderRadius.md,
                        borderWidth: 1.5,
                        borderColor: colors.border,
                      }}
                      onPress={() => handleDeclareManualWinner(teamAId, teamAName)}
                    >
                      <View style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: colors.primary,
                        justifyContent: 'center',
                        alignItems: 'center',
                        marginRight: 12,
                      }}>
                        <Text style={{ color: '#000', fontWeight: 'bold', fontSize: 16 }}>
                          {teamAName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontFamily: Typography.fontFamily.bold, color: colors.textPrimary }} numberOfLines={1}>
                          {teamAName}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                          Declare {teamAName} as Winner
                        </Text>
                      </View>
                      <Icon name="trophy-outline" size={20} color="#D97706" />
                    </TouchableOpacity>

                    {/* Team B Card */}
                    <TouchableOpacity
                      activeOpacity={0.7}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        padding: 16,
                        backgroundColor: colors.surfaceVariant,
                        borderRadius: BorderRadius.md,
                        borderWidth: 1.5,
                        borderColor: colors.border,
                      }}
                      onPress={() => handleDeclareManualWinner(teamBId, teamBName)}
                    >
                      <View style={{
                        width: 40,
                        height: 40,
                        borderRadius: 20,
                        backgroundColor: colors.accent || '#3B82F6',
                        justifyContent: 'center',
                        alignItems: 'center',
                        marginRight: 12,
                      }}>
                        <Text style={{ color: '#FFF', fontWeight: 'bold', fontSize: 16 }}>
                          {teamBName.charAt(0).toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontFamily: Typography.fontFamily.bold, color: colors.textPrimary }} numberOfLines={1}>
                          {teamBName}
                        </Text>
                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                          Declare {teamBName} as Winner
                        </Text>
                      </View>
                      <Icon name="trophy-outline" size={20} color="#D97706" />
                    </TouchableOpacity>
                  </View>
                );
              })()}

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowDeclareWinnerModal(false)}>
                  <Text style={styles.modalBtnTextCancel}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}



      {/* Wagon Wheel Modal */}
      {showWagonWheelModal ? (
        <Modal visible={true} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>Wagon Wheel</Text>
              {(() => {
                const displayRuns = pendingRuns > 0 ? pendingRuns : (pendingScoreOptions?.extraRuns || 0);
                return (
                  <Text style={styles.modalSub}>Tap the ground to indicate where the {displayRuns} run{displayRuns > 1 ? 's were' : ' was'} hit.</Text>
                );
              })()}

              <View style={{ alignItems: 'center', marginBottom: 20 }}>
                {(() => {
                  const isTurf = match.pitchType === 'Box Cricket' || match.groundType === 'Box Cricket' || match.groundType === 'Indoor';
                  const W = isTurf ? 200 : 240;
                  const H = isTurf ? 300 : 240;
                  const CX = W / 2;
                  const CY = H / 2;
                  const CY_ACTUAL = CY - (isTurf ? 50 : 32); // Scale pitch start dynamically
                  const padX = 35;
                  const padY = 10;

                  return (
                    <View style={{ width: W + padX * 2, height: H + padY * 2, justifyContent: 'center', alignItems: 'center', position: 'relative' }}>
                      <TouchableOpacity
                        activeOpacity={1}
                        onPress={(evt) => {
                          const { locationX, locationY } = evt.nativeEvent;
                          const dx = locationX - CX;
                          const dy = locationY - CY_ACTUAL;
                          const rawDist = Math.sqrt(dx * dx + dy * dy);
                          if (rawDist < 1) return;

                          let boundaryDist = W / 2;
                          if (isTurf) {
                            // Rectangle boundary intersection: [0, W] x [0, H]
                            let tX = Infinity;
                            if (dx > 0) tX = (W - CX) / dx;
                            else if (dx < 0) tX = (0 - CX) / dx;

                            let tY = Infinity;
                            if (dy > 0) tY = (H - CY_ACTUAL) / dy;
                            else if (dy < 0) tY = (0 - CY_ACTUAL) / dy;

                            const tBoundary = Math.min(Math.abs(tX), Math.abs(tY));
                            boundaryDist = tBoundary * rawDist;
                          } else {
                            // Circle boundary intersection: (x - CX)^2 + (y - CY)^2 = R^2
                            const R = W / 2;
                            const dy_pitch = CY_ACTUAL - CY;
                            const A = dx * dx + dy * dy;
                            const B = 2 * dy_pitch * dy;
                            const C = dy_pitch * dy_pitch - R * R;
                            const disc = B * B - 4 * A * C;
                            if (disc >= 0) {
                              const t = (-B + Math.sqrt(disc)) / (2 * A);
                              boundaryDist = t * rawDist;
                            }
                          }

                          const runsToUse = pendingRuns > 0 ? pendingRuns : (pendingScoreOptions?.extraRuns || 0);
                          let distance = rawDist;

                          if (runsToUse === 6) {
                            distance = boundaryDist; // Six always reaches the complete boundary/end of the ground
                          } else if (runsToUse === 4) {
                            distance = boundaryDist * 0.96; // Four reaches the boundary line
                          } else {
                            // 1, 2, 3 runs scaled proportionately inside the field
                            const maxInfield = boundaryDist * 0.82;
                            distance = Math.min(rawDist, maxInfield);
                          }

                          let angle = Math.atan2(dy, dx) * (180 / Math.PI);

                          let color = "#FFFFFF"; // 1s & 2s (White)
                          if (runsToUse === 3) color = "#FFD700"; // 3s (Yellow)
                          else if (runsToUse === 4) color = "#4CAF50"; // 4s (Green)
                          else if (runsToUse === 6) color = "#E53935"; // 6s (Red)

                          setWagonWheelData({ angle, distance, color });
                        }}
                      >
                        <ImageBackground
                          source={isTurf ? require('../../../turf.png') : require('../../../ground.png')}
                          style={{ width: W, height: H, overflow: 'hidden', borderRadius: isTurf ? 16 : W / 2 }}
                          resizeMode="cover"
                        >
                          {/* Pitch Center */}
                          <View pointerEvents="none" style={{ position: 'absolute', left: CX - 3, top: CY_ACTUAL - 3, width: 6, height: 6, borderRadius: 3, backgroundColor: 'red' }} />

                          {wagonWheelData ? (
                            <View style={{
                              position: 'absolute',
                              left: CX - wagonWheelData.distance / 2,
                              top: CY_ACTUAL - 1.25,
                              width: wagonWheelData.distance,
                              height: 2.5,
                              borderRadius: 1.25,
                              backgroundColor: wagonWheelData.color,
                              transform: [
                                { rotate: `${wagonWheelData.angle}deg` },
                                { translateX: wagonWheelData.distance / 2 }
                              ]
                            }} />
                          ) : null}
                        </ImageBackground>
                      </TouchableOpacity>

                      {/* Field Labels (Positioned outside circular boundaries) */}
                      <Text pointerEvents="none" style={{ position: 'absolute', left: 4, top: CY - 8 + padY, color: '#FFFFFF', fontSize: 10, fontFamily: Typography.fontFamily.bold, letterSpacing: 0.5 }}>OFF</Text>
                      <Text pointerEvents="none" style={{ position: 'absolute', right: 4, top: CY - 8 + padY, color: '#FFFFFF', fontSize: 10, fontFamily: Typography.fontFamily.bold, letterSpacing: 0.5 }}>LEG</Text>
                    </View>
                  );
                })()}
              </View>

              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 20, paddingHorizontal: 10 }}
                onPress={() => setAlwaysSkipWagonWheel(!alwaysSkipWagonWheel)}
              >
                <Icon name={alwaysSkipWagonWheel ? 'checkbox-marked' : 'checkbox-blank-outline'} size={24} color={colors.primary} />
                <Text style={{ marginLeft: 10, color: colors.textSecondary, fontSize: 14 }}>Don't show this again for this match</Text>
              </TouchableOpacity>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.modalBtnCancel}
                  onPress={() => {
                    setShowWagonWheelModal(false);
                    const optionsWithWheel = { ...pendingScoreOptions, wagonWheelResolved: true };
                    handleScore(pendingRuns, optionsWithWheel);
                    setWagonWheelData(null);
                  }}
                >
                  <Text style={styles.modalBtnTextCancel}>Skip</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalBtnAdd, !wagonWheelData && { opacity: 0.5 }]}
                  disabled={!wagonWheelData}
                  onPress={() => {
                    setShowWagonWheelModal(false);
                    const optionsWithWheel = { ...pendingScoreOptions, wagonWheel: wagonWheelData, wagonWheelResolved: true };
                    handleScore(pendingRuns, optionsWithWheel);
                    setWagonWheelData(null);
                  }}
                >
                  <Text style={styles.modalBtnTextAdd}>Save & Score</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* 5 / 7 Runs Modal */}
      {showFiveSevenModal ? (
        <Modal visible={true} transparent animationType="fade" onRequestClose={() => setShowFiveSevenModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { paddingBottom: 24 }]}>
              <Text style={styles.modalTitle}>SELECT RUNS</Text>

              <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginVertical: 24, gap: 10 }}>
                {[5, 7, 8].map((runs) => (
                  <TouchableOpacity
                    key={runs}
                    style={[styles.bsBtn, { flex: 1, paddingVertical: 14, backgroundColor: colors.primary }]}
                    onPress={() => {
                      setShowFiveSevenModal(false);
                      handleScore(runs);
                    }}
                  >
                    <Text style={[styles.bsBtnText, { color: '#000', fontWeight: 'bold', fontSize: 18 }]}>{runs}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.modalBtnCancel} onPress={() => setShowFiveSevenModal(false)}>
                  <Text style={styles.modalBtnTextCancel}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Strike Selection Modal */}
      {showStrikeModal ? (
        <Modal visible={true} transparent animationType="slide">
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { height: 'auto', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: 40 }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
                <Text style={{ fontSize: 20, color: colors.textPrimary, fontWeight: 'bold' }}>Who is on strike?</Text>
                <TouchableOpacity onPress={() => setShowStrikeModal(false)}>
                  <Icon name="close" size={24} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', gap: 16 }}>
                <TouchableOpacity
                  style={{ flex: 1, backgroundColor: colors.surface, padding: 20, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: colors.border }}
                  onPress={() => handleSelectStrike(striker?._id || striker)}
                >
                  {striker?.photo ? (
                    <AppImage key="strike-photo-1" source={{ uri: getImageUrl(striker.photo) }} style={{ width: 70, height: 70, borderRadius: 35, marginBottom: 12 }} />
                  ) : (
                    <View key="strike-avatar-1" style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
                      <Text style={{ color: '#000', fontWeight: 'bold', fontSize: 24 }}>{striker?.name?.charAt(0)?.toUpperCase()}</Text>
                    </View>
                  )}
                  <Text style={{ color: colors.textPrimary, fontSize: 16, textAlign: 'center', fontWeight: '500' }} numberOfLines={2}>{striker?.name}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flex: 1, backgroundColor: colors.surface, padding: 20, borderRadius: 16, alignItems: 'center', borderWidth: 1, borderColor: colors.border }}
                  onPress={() => handleSelectStrike(nonStriker?._id || nonStriker)}
                >
                  {nonStriker?.photo ? (
                    <AppImage key="strike-photo-2" source={{ uri: getImageUrl(nonStriker.photo) }} style={{ width: 70, height: 70, borderRadius: 35, marginBottom: 12 }} />
                  ) : (
                    <View key="strike-avatar-2" style={{ width: 70, height: 70, borderRadius: 35, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginBottom: 12 }}>
                      <Text style={{ color: '#000', fontWeight: 'bold', fontSize: 24 }}>{nonStriker?.name?.charAt(0)?.toUpperCase()}</Text>
                    </View>
                  )}
                  <Text style={{ color: colors.textPrimary, fontSize: 16, textAlign: 'center', fontWeight: '500' }} numberOfLines={2}>{nonStriker?.name}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Share Preview Modal */}
      <SharePreviewModal
        visible={shareModalVisible}
        onClose={() => setShareModalVisible(false)}
        title={`${match?.teamA?.name || 'Team A'} vs ${match?.teamB?.name || 'Team B'}`}
        shareUrl={`https://www.scoreverse.in/match/${cleanMatchId}`}
      >
        <MatchSummaryPoster liveState={liveState} />
      </SharePreviewModal>
    </View>
  );
};

const createStyles = (colors, shadows, isDark, safeTop = 0, safeBottom = 0) => StyleSheet.create({
  playerChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surface,
    marginRight: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  playerChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  playerChipText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  playerChipTextActive: {
    color: '#000',
    fontWeight: 'bold',
  },

  // ── Layout ──
  container: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
  loading: { color: colors.textPrimary, textAlign: 'center', marginTop: 100 },
  content: { flex: 1 },

  // ── Header ──
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
    gap: 8,
  },
  headerBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.07)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  headerCenter: {
    flex: 1,
    alignItems: 'flex-start',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 0,
  },
  headerTeamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerTeamName: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textPrimary,
  },
  headerTeamNameRight: {
  },
  headerTeamNameActive: {
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 12,
  },
  headerVsChip: {
    backgroundColor: colors.border,
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  headerVsText: {
    fontSize: 7,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textTertiary,
    letterSpacing: 1,
  },
  headerTitle: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
    flexShrink: 1,
  },
  headerLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(244, 67, 54, 0.15)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    gap: 2,
    borderWidth: 1,
    borderColor: 'rgba(244, 67, 54, 0.3)',
    flexShrink: 0,
  },
  headerLiveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.error,
  },
  headerLiveText: {
    fontSize: 8,
    fontFamily: Typography.fontFamily.bold,
    color: colors.error,
    letterSpacing: 0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerActionBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.07)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },

  // ── Score Board ──
  scoreBoard: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  teamsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 4,
    gap: 6,
  },
  teamLabel: {
    flex: 1,
    fontSize: 12,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textTertiary,
    textAlign: 'right',
    letterSpacing: 0.3,
  },
  teamLabelRight: {
    textAlign: 'left',
  },
  teamLabelActive: {
    color: colors.textPrimary,
    fontSize: 13,
  },
  vsChip: {
    backgroundColor: colors.border,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  vsText: {
    fontSize: 9,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textTertiary,
    letterSpacing: 1.5,
  },
  scoreBoardDivider: {
    width: 30,
    height: 1,
    backgroundColor: colors.border,
    marginBottom: 4,
  },
  mainScore: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  scoreRight: {
    marginLeft: 4,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  runs: {
    fontSize: 52,
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.bold,
    lineHeight: 56,
    letterSpacing: -1.5,
  },
  slash: {
    fontSize: 0,
  },
  wickets: {
    fontSize: 22,
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
    lineHeight: 26,
  },
  oversText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.regular,
    lineHeight: 16,
    marginTop: 2,
  },
  statsPill: {
    marginTop: 6,
    backgroundColor: colors.backgroundSecondary || colors.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statsPillText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.semiBold,
    letterSpacing: 0.4,
  },
  chaseBanner: {
    display: 'none', // no longer used
  },
  chaseStrip: {
    marginTop: 5,
    width: '100%',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.primary + '35',
    backgroundColor: 'rgba(154,188,47,0.07)',
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 4,
    alignItems: 'center',
  },
  chaseNeedRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  chaseNeedLabel: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textSecondary,
  },
  chaseNeedRuns: {
    fontSize: 20,
    fontFamily: Typography.fontFamily.bold,
    color: colors.primary,
    lineHeight: 24,
  },
  chaseDlsTag: {
    fontSize: 10,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textTertiary,
  },
  chaseMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  chaseMetaPill: {
    alignItems: 'center',
  },
  chaseMetaLabel: {
    fontSize: 9,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textTertiary,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 1,
  },
  chaseMetaValue: {
    fontSize: 16,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
  },
  chaseMetaDot: {
    width: 1,
    height: 22,
    backgroundColor: colors.border,
  },
  chaseDlsParRow: {
    borderRadius: 5,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: 'center',
  },
  chaseDlsParText: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.semiBold,
    textAlign: 'center',
  },
  chaseStripHighlight: {
    color: colors.primary,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 13,
  },
  chaseStripText: { fontSize: 12, color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold },
  chaseStripMuted: { fontSize: 0 },
  chaseStripDls: { fontSize: 0 },
  chaseStripDlsPar: { fontSize: 0 },
  chaseRow: { display: 'none' },
  chaseBlock: { display: 'none' },
  chaseBlockLabel: { fontSize: 0 },
  chaseBlockValue: { fontSize: 0 },
  chaseBlockSub: { fontSize: 0 },
  chaseDivider: { width: 0 },
  chaseMainText: { fontSize: 0 },
  chaseHighlight: { fontSize: 0 },
  dlsTag: { fontSize: 0 },
  chaseSubText: { fontSize: 0 },
  dlsParRow: { display: 'none' },
  dlsParLabel: { fontSize: 0 },
  dlsParValue: { fontSize: 0 },
  dlsParStatus: { fontSize: 0 },
  tossText: {
    color: colors.textTertiary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.regular,
    textAlign: 'center',
  },
  tossBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: `${colors.primary}14`,
    borderColor: `${colors.primary}35`,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
    width: '100%',
  },
  tossBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 8,
  },
  tossBannerText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.medium,
    flex: 1,
  },
  tossBannerEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  tossBannerEditBtnText: {
    color: '#000',
    fontSize: 11,
    fontFamily: Typography.fontFamily.bold,
  },
  crrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 5,
  },
  crrText: {
    color: colors.primary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.semiBold,
  },
  chaseText: {
    color: colors.primary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
    textAlign: 'center',
    marginTop: 4,
  },

  // ── Over Timeline ──
  overTimeline: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.md,
    marginTop: Spacing.sm,
  },
  overTimelineLabel: {
    color: colors.textPrimary,
    marginBottom: 8,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  timelineScroll: { paddingRight: 20 },
  ballCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  ballWicket: { backgroundColor: colors.error, borderColor: colors.error },
  ballBoundary: { backgroundColor: '#FFC107', borderColor: '#FFC107' },
  ballText: {
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 13,
  },

  // ── Players Grid ──
  playersGrid: {
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  playersGridHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
  },
  playersGridHeaderText: {
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  // Clean 2-column batter layout
  battingRow: {
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 5,
    gap: 8,
  },
  batterCol: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  batterColNonStriker: {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#F8FAFC',
    borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
  },
  batterColStriker: {
    backgroundColor: isDark ? 'rgba(255, 204, 0, 0.12)' : '#FEFCE8',
    borderColor: isDark ? 'rgba(255, 204, 0, 0.45)' : '#FDE047',
    borderLeftWidth: 3.5,
    borderLeftColor: isDark ? '#FFD633' : '#EAB308',
  },
  batterColInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  batterColLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 4,
  },
  strikerIcon: {
    marginRight: 4,
  },
  batterColRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    flexShrink: 0,
  },
  strikerAsterisk: {
    color: colors.primary,
    fontSize: 14,
    fontFamily: Typography.fontFamily.bold,
    lineHeight: 16,
    marginRight: 1,
  },
  batterColName: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.semiBold,
    color: isDark ? colors.textSecondary : '#475569',
    flex: 1,
  },
  batterColNameActive: {
    color: isDark ? '#FFFFFF' : '#0F172A',
    fontFamily: Typography.fontFamily.bold,
  },
  batterColScore: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    color: isDark ? colors.textPrimary : '#1E293B',
  },
  batterColScoreActive: {
    color: isDark ? '#FFD633' : '#A16207',
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
  },
  batterColBalls: {
    fontSize: 11,
    color: isDark ? colors.textTertiary : '#64748B',
    fontFamily: Typography.fontFamily.regular,
  },
  batterColBallsActive: {
    color: isDark ? 'rgba(255, 255, 255, 0.65)' : '#713F12',
    fontFamily: Typography.fontFamily.medium,
  },
  // Legacy chip styles (unused but kept)
  batterChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 20, backgroundColor: 'transparent', gap: 2 },
  batterChipStriker: { backgroundColor: 'rgba(154,188,47,0.12)', borderWidth: 1, borderColor: 'rgba(154,188,47,0.3)' },
  batterChipName: { fontSize: 12, fontFamily: Typography.fontFamily.medium, color: colors.textSecondary, marginRight: 4, maxWidth: 80 },
  batterChipNameStriker: { color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold },
  batterChipScoreWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 1 },
  batterChipRuns: { fontSize: 15, fontFamily: Typography.fontFamily.bold, color: colors.textSecondary },
  batterChipRunsStriker: { color: colors.primary, fontSize: 16 },
  batterChipBalls: { fontSize: 10, color: colors.textTertiary, fontFamily: Typography.fontFamily.regular },
  batterChipSep: { paddingHorizontal: 2 },
  // Legacy styles kept for non-batting areas
  playerRowBordered: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  playerStatsCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  playerStatsColDivider: {
    width: 1,
    backgroundColor: colors.borderLight,
    height: '100%',
  },
  strikerHighlightCol: {
    backgroundColor: 'rgba(154, 188, 47, 0.10)',
    borderTopLeftRadius: 8,
    borderBottomLeftRadius: 8,
  },
  playerRowDividerLine: {
    height: 1,
    backgroundColor: colors.borderLight,
    width: '100%',
  },
  playerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  playerName: {
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
    fontSize: 16,
    flexShrink: 1,
    paddingHorizontal: 2,
  },
  strikerName: { color: colors.textPrimary, fontFamily: Typography.fontFamily.bold },
  playerScore: {
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 15,
  },
  playerScoreBalls: {
    fontSize: 12,
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.regular,
  },
  bowlerOverText: {
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.regular,
    fontSize: 12,
  },
  bowlerStatsText: {
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.medium,
    fontSize: 13,
  },
  bowlingTableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    marginBottom: 1,
  },
  bowlingTableHeaderCell: {
    width: 46,
    fontSize: 9,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    textAlign: 'right',
  },
  bowlingTableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  bowlingTableName: {
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
    fontSize: 13,
  },
  midOverBadge: {
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    borderColor: 'rgba(234, 179, 8, 0.35)',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  midOverBadgeText: {
    color: isDark ? '#FFD633' : '#A16207',
    fontSize: 9,
    fontFamily: Typography.fontFamily.bold,
    textTransform: 'uppercase',
  },
  bowlingTableCell: {
    width: 46,
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
    fontSize: 12,
    textAlign: 'right',
  },

  // ── Keypad ──
  keypad: {
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  scoreBtn: {
    flex: 1,
    height: 72,
    backgroundColor: isDark ? colors.surface : colors.surfaceVariant,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 4,
    borderBottomColor: isDark ? "#111111" : colors.border,
  },
  scoreBtnFour: {
    backgroundColor: "#4CAF50",
    borderColor: "#388E3C",
    borderBottomColor: "#2E7D32",
  },
  scoreBtnSix: {
    backgroundColor: colors.primary,
    borderColor: isDark ? "#E6B800" : "#D4A300",
    borderBottomColor: isDark ? "#B38F00" : "#A67C00",
  },
  scoreBtnMore: {
    backgroundColor: isDark ? colors.primaryAlpha10 : colors.surfaceVariant,
    borderColor: colors.border,
    borderBottomColor: isDark ? colors.primaryAlpha30 : colors.border,
    height: 72,
    borderBottomWidth: 4,
  },
  scoreBtnWicket: {
    backgroundColor: '#F44336',
    borderColor: '#D32F2F',
    borderBottomColor: '#B71C1C',
    flex: 1,
  },
  scoreBtnBoundaryText: {
    color: '#fff',
    fontFamily: Typography.fontFamily.bold,
  },
  scoreBtnText: {
    color: colors.textPrimary,
    fontSize: 28,
    fontFamily: Typography.fontFamily.semiBold,
  },
  scoreBtnSubText: {
    color: colors.textTertiary,
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
    marginTop: -2,
    letterSpacing: 0.5,
  },
  scoreBtnUndo: {
    flex: 1,
    height: 72,
    backgroundColor: colors.card,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    borderBottomWidth: 3,
    borderBottomColor: '#1A1A1A',
  },
  scoreBtnUndoText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.5,
  },
  scoreBtnExtra: {
    flex: 1,
    height: 60,
    backgroundColor: isDark ? colors.primaryAlpha10 : colors.surfaceVariant,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 4,
    borderBottomColor: isDark ? colors.primaryAlpha30 : colors.border,
  },
  scoreBtnExtraText: {
    color: isDark ? colors.primary : colors.textPrimary,
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.3,
  },
  // Legacy secondary style (used in end-innings panel)
  scoreBtnSecondary: {
    flex: 1,
    height: 60,
    backgroundColor: 'transparent',
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scoreBtnTextSecondary: {
    color: colors.primary,
    fontSize: 14,
    fontFamily: Typography.fontFamily.bold,
  },
  // Innings complete action buttons
  keypadActionBtn: {
    borderRadius: BorderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 14,
  },
  keypadActionBtnSecondary: {
    backgroundColor: colors.surfaceVariant,
    borderWidth: 1,
    borderColor: colors.border,
  },
  keypadActionBtnText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.3,
  },
  keypadActionBtnSecondaryText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontFamily: Typography.fontFamily.bold,
  },
  inningsCompleteTitle: {
    fontSize: 18,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  inningsCompleteSubtitle: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.base,
    fontStyle: 'italic',
  },
  tiedText: {
    fontSize: 16,
    fontFamily: Typography.fontFamily.bold,
    color: colors.warning,
    textAlign: 'center',
    marginBottom: 4,
  },
  textDark: { color: '#FFF' },

  readOnlyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    backgroundColor: colors.surfaceVariant,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.xl,
    marginHorizontal: Spacing.md,
  },
  readOnlyText: {
    color: colors.textSecondary,
    fontFamily: Typography.fontFamily.medium,
    marginTop: 12,
    marginBottom: 20,
    textAlign: 'center',
  },

  // ── Modals ──
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { backgroundColor: colors.surface, borderRadius: BorderRadius.lg, padding: 24, width: '100%' },
  modalTitle: { fontSize: 20, fontFamily: Typography.fontFamily.bold, color: colors.textPrimary, marginBottom: 8 },
  modalSub: { fontSize: 14, fontFamily: Typography.fontFamily.medium, color: colors.textSecondary, marginBottom: 20 },
  modalInput: { height: 50, borderWidth: 1, borderColor: colors.border, borderRadius: BorderRadius.md, paddingHorizontal: 16, color: colors.textPrimary, fontFamily: Typography.fontFamily.medium, fontSize: 16, marginBottom: 24 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12 },
  modalBtnCancel: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: BorderRadius.sm, backgroundColor: colors.surfaceVariant },
  modalBtnTextCancel: { color: colors.textPrimary, fontFamily: Typography.fontFamily.semiBold },
  modalBtnAdd: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: BorderRadius.sm, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  modalBtnTextAdd: { color: colors.background || '#000000', fontFamily: Typography.fontFamily.bold },

  bottomSheetOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end', zIndex: 100 },
  bottomSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: Spacing.xl, paddingBottom: 40, borderWidth: 1, borderColor: colors.border, maxHeight: '85%' },
  bsHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.lg },
  bsTitle: { color: colors.textPrimary, fontSize: 20, fontFamily: Typography.fontFamily.bold },
  bsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  bsBtn: { width: '48%', height: 50, backgroundColor: colors.surfaceVariant, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  bsBtnDanger: { backgroundColor: isDark ? 'rgba(244,67,54,0.18)' : 'rgba(244,67,54,0.08)', borderWidth: 1, borderColor: isDark ? 'rgba(244,67,54,0.35)' : 'rgba(244,67,54,0.2)' },
  bsBtnText: { color: colors.textPrimary, fontFamily: Typography.fontFamily.medium },

  // ── Modern Right Sidebar Drawer ──
  sidebarBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  sidebarSheet: {
    width: '84%',
    maxWidth: 360,
    backgroundColor: colors.surface,
    height: '100%',
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
    paddingTop: Math.max(safeTop, 20) + 12,
    paddingHorizontal: 20,
    shadowColor: '#000',
    shadowOffset: { width: -6, height: 0 },
    shadowOpacity: 0.18,
    shadowRadius: 18,
    elevation: 12,
  },
  sidebarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sidebarHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sidebarHeaderIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: `${colors.primary}20`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarHeaderTitle: {
    fontSize: 18,
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.bold,
  },
  sidebarHeaderSub: {
    fontSize: 11,
    color: colors.textTertiary,
    fontFamily: Typography.fontFamily.medium,
    marginTop: 1,
  },
  sidebarCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarHairline: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 14,
  },
  sidebarSectionTitle: {
    fontSize: 11,
    color: colors.textTertiary,
    fontFamily: Typography.fontFamily.bold,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sidebarCard: {
    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)',
    borderRadius: BorderRadius.md || 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 10,
  },
  sidebarCardIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarCardBody: {
    flex: 1,
    paddingHorizontal: 12,
  },
  sidebarCardTitle: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textPrimary,
  },
  sidebarCardDesc: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sidebarDangerCard: {
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    borderRadius: BorderRadius.md || 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    marginBottom: 10,
  },
  sidebarDangerIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sidebarDangerTitle: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.error,
  },
  sidebarDangerDesc: {
    fontSize: 11,
    color: 'rgba(239, 68, 68, 0.75)',
    marginTop: 2,
  },

  // action button shared
  actionBtnPrimary: {
    backgroundColor: colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: 12,
    paddingHorizontal: 20,
    marginTop: Spacing.sm,
    alignSelf: 'center',
  },
  actionBtnText: {
    fontFamily: Typography.fontFamily.bold,
    fontSize: 14,
    color: '#fff',
  },

  needsBowlerCard: {
    backgroundColor: colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    gap: Spacing.md,
    marginVertical: Spacing.sm,
  },
  needsBowlerIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  needsBowlerTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontFamily: Typography.fontFamily.bold,
  },
  needsBowlerSub: {
    color: colors.textSecondary,
    fontSize: 12,
    fontFamily: Typography.fontFamily.regular,
  },
  selectBowlerBtnAction: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 50,
    borderRadius: BorderRadius.md,
    gap: 8,
  },
  selectBowlerBtnActionText: {
    color: '#000000',
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
  },
  scorerBottomContainer: {
    position: 'relative',
    width: '100%',
  },
  toastContainer: {
    position: 'absolute',
    top: -46,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
    elevation: 10,
  },
  toastBadge: {
    backgroundColor: '#FFD400',
    paddingVertical: 8,
    paddingHorizontal: 22,
    borderRadius: 20,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 8,
  },
  toastText: {
    color: '#000000',
    fontSize: 13,
    fontFamily: Typography.fontFamily.bold,
    textAlign: 'center',
  },

  // ── Over Completed Modal (Bootstrap / Toast Dialog Style) ──
  overModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  overModalContent: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 18,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 12,
  },
  overModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  overModalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  overModalTitle: {
    fontSize: 18,
    fontFamily: Typography.fontFamily.bold,
  },
  overModalSub: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.medium,
    marginTop: 2,
  },
  overModalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overDeliveriesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  overModalSectionTitle: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  overDeliveriesScrollWrapper: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 12,
  },
  overDeliveriesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 6,
  },
  overBallCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  overBallText: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.bold,
  },
  overStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  overStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  overStatValue: {
    fontSize: 16,
    fontFamily: Typography.fontFamily.bold,
  },
  overStatLabel: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.medium,
    marginTop: 2,
  },
  overStatDivider: {
    width: 1,
    height: 20,
  },
  overScoreCompareCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  overCompareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  overCompareCol: {
    flex: 1,
    alignItems: 'center',
  },
  overCompareLabel: {
    fontSize: 9,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  overCompareScore: {
    fontSize: 20,
    fontFamily: Typography.fontFamily.bold,
  },
  overCompareSub: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.medium,
    marginTop: 1,
  },
  overCompareArrowBox: {
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  overCompareBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 8,
    marginTop: 2,
  },
  overCompareBadgeText: {
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
  },
  overModalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  overModalUndoBtn: {
    flex: 1,
    height: 46,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  overModalUndoText: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
  },
  overModalSelectBtn: {
    flex: 1.5,
    height: 46,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  overModalSelectText: {
    color: '#000000',
    fontSize: 13,
    fontFamily: Typography.fontFamily.bold,
  },
});

export default LiveScorerScreen;
