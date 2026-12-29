import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  NativeModules,
  NativeEventEmitter,
  UIManager,
  requireNativeComponent,
  Platform,
  PermissionsAndroid,
  StatusBar,
  BackHandler,
  useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSelector } from 'react-redux';
import api, { getImageUrl } from '../../../api/axios';
import auctionService from '../../../services/auctionService';
import socketService from '../../../services/socketService';
import { showCustomAlert } from '../../../components/CustomAlert';

const ScoreVerseRtmp = Platform.OS === 'android' ? NativeModules?.ScoreVerseRtmp || null : null;
const hasNativePreview =
  Platform.OS === 'android' &&
  UIManager.getViewManagerConfig &&
  UIManager.getViewManagerConfig('ScoreVerseRtmpPreview') != null;
const ScoreVerseRtmpPreview = hasNativePreview
  ? global.__ScoreVerseRtmpPreview ||
    (global.__ScoreVerseRtmpPreview = requireNativeComponent('ScoreVerseRtmpPreview'))
  : null;

const AuctionBroadcasterScreen = ({ route, navigation }) => {
  const { width: winWidth, height: winHeight } = useWindowDimensions();
  const { auctionId, tournamentName = 'LIVE AUCTION', rtmpUrl, streamKey } = route.params || {};
  const { user } = useSelector((state) => state.auth);
  const myId = String(user?._id || user?.id || '');

  const [streamStatus, setStreamStatus] = useState('STARTING'); // STARTING | LIVE | RECONNECTING | ENDED
  const [bitrateLabel, setBitrateLabel] = useState(null);
  const [muted, setMuted] = useState(false);
  const [liveViewers, setLiveViewers] = useState(0);
  const [auctionCompleted, setAuctionCompleted] = useState(false);

  const auctionStateRef = useRef(null);
  const eventRef = useRef({ eventType: '', eventTitle: '', eventSub: '', expiresAt: 0 });
  const bidTrailRef = useRef([]);
  const lastPlayerIdRef = useRef(null);
  const lastBidRef = useRef(0);
  const completedPromptedRef = useRef(false);

  const formatStatsLine = (player) => {
    const s = player?.playerStats || player?.stats || {};
    const bat = s.batting || {};
    const bowl = s.bowling || {};
    const parts = [];
    const matches = s.matches ?? bat.matches ?? bowl.matches;
    if (matches !== undefined && matches !== null) parts.push(`${matches} M`);
    const runs = s.runs ?? bat.runs;
    if (runs !== undefined && runs !== null) parts.push(`${runs} R`);
    const sr = s.strikeRate ?? bat.strikeRate;
    if (sr !== undefined && sr !== null && Number(sr) > 0) parts.push(`SR ${sr}`);
    const wkts = s.wickets ?? bowl.wickets;
    if (wkts !== undefined && wkts !== null) parts.push(`${wkts} W`);
    const eco = s.economy ?? bowl.economy;
    if (eco !== undefined && eco !== null && Number(eco) > 0) parts.push(`ECO ${eco}`);
    return parts.join(' • ');
  };

  const pushOverlay = useCallback(
    (state) => {
      if (!ScoreVerseRtmp?.updateOverlay || !state) return;

      // buildLiveAuctionState wraps fields inside state.auction (support both nested and flat)
      const a = state.auction || state;
      const curPlayer = a.currentPlayer || state.currentPlayer || null;
      const curPlayerId = curPlayer?._id ? String(curPlayer._id) : null;
      const curBid = Number(a.currentHighestBid ?? state.currentHighestBid ?? 0);
      const leadTeam = a.currentHighestTeam || state.currentHighestTeam || null;
      const leadShort = leadTeam?.shortName || (leadTeam?.name || '').slice(0, 4).toUpperCase();

      // Track live team bidding trail per player (seed from history if available)
      if (curPlayerId !== lastPlayerIdRef.current) {
        lastPlayerIdRef.current = curPlayerId;
        lastBidRef.current = 0;
        const seededTrail = [];
        if (Array.isArray(state.history) && curPlayerId) {
          const playerBids = state.history
            .filter(
              (h) =>
                (h.eventType === 'bid_updated' || h.action === 'bid_updated') &&
                String(h.registration?._id || h.registration || '') === curPlayerId &&
                h.team
            )
            .slice(0, 4)
            .reverse();
          for (const h of playerBids) {
            const tShort = h.team?.shortName || (h.team?.name || '').slice(0, 4).toUpperCase();
            seededTrail.push(`${tShort} ${h.amount || 0}`);
          }
        }
        bidTrailRef.current = seededTrail;
      }
      if (curBid > lastBidRef.current && leadTeam) {
        lastBidRef.current = curBid;
        const entry = `${leadShort} ${curBid}`;
        if (bidTrailRef.current[bidTrailRef.current.length - 1] !== entry) {
          bidTrailRef.current.push(entry);
          if (bidTrailRef.current.length > 4) {
            bidTrailRef.current = bidTrailRef.current.slice(-4);
          }
        }
      }

      // Detect SOLD / UNSOLD / SKIPPED events from latest history entry
      const latestHist = Array.isArray(state.history) ? state.history[0] : null;
      if (latestHist && latestHist.createdAt) {
        const ageMs = Date.now() - new Date(latestHist.createdAt).getTime();
        const rawEvt = String(latestHist.eventType || latestHist.action || '').toLowerCase();
        const mappedAction =
          rawEvt.includes('sold') && !rawEvt.includes('unsold')
            ? 'SOLD'
            : rawEvt.includes('unsold')
              ? 'UNSOLD'
              : rawEvt.includes('skip')
                ? 'SKIPPED'
                : '';
        if (ageMs >= 0 && ageMs < 6000 && mappedAction) {
          const pName =
            latestHist.registration?.fullName ||
            latestHist.registration?.player?.name ||
            'Player';
          const tName = latestHist.team?.name || latestHist.team?.shortName || '';
          const amt = latestHist.amount || latestHist.bidAmount || 0;
          eventRef.current = {
            eventType: mappedAction,
            eventTitle: pName,
            eventSub:
              mappedAction === 'SOLD'
                ? `${tName} • ${amt} PTS`
                : mappedAction === 'UNSOLD'
                  ? 'Passed — available for re-auction'
                  : 'Skipped for now',
            expiresAt: Date.now() + 5000,
          };
        }
      }

      if (a.status === 'completed') {
        eventRef.current = {
          eventType: 'COMPLETED',
          eventTitle: a.tournament?.name || tournamentName,
          eventSub: `${a.totalSold || 0} SOLD • ${a.totalUnsold || 0} UNSOLD`,
          expiresAt: Date.now() + 60000,
        };
      }

      const activeEvent = Date.now() < eventRef.current.expiresAt ? eventRef.current : {};

      // Teams Purse Strip (with team logos!)
      const leadTeamId = leadTeam?._id ? String(leadTeam._id) : '';
      const teams = Array.isArray(state.teams)
        ? state.teams.slice(0, 8).map((t) => ({
            shortName: t.shortName || (t.name || 'TM').slice(0, 4).toUpperCase(),
            name: t.name || 'Team',
            logo: getImageUrl(t.logo || ''),
            remaining: Number(
              t.purseRemaining ??
                t.remainingPurse ??
                Math.max(0, (t.auctionPurse || 0) - (t.purseSpent || 0))
            ),
            squad: Number(t.squadCount ?? t.playersBought ?? (t.players?.length || 0)),
            maxSquad: Number(a.maxSquadSize || t.maxSquadSize || 15),
            isLeading: Boolean(leadTeamId && String(t._id) === leadTeamId),
          }))
        : [];

      // Compute exact counts directly from live state.players (avoids stale Auction counter!)
      const playersList = Array.isArray(state.players)
        ? state.players
        : Array.isArray(state.allRegistrations)
          ? state.allRegistrations
          : null;
      const totalSold = playersList
        ? playersList.filter((r) => r.soldStatus === 'sold').length
        : (a.totalSold ?? 0);
      const totalUnsold = playersList
        ? playersList.filter((r) => r.soldStatus === 'unsold').length
        : (a.totalUnsold ?? 0);
      const totalSkipped = playersList
        ? playersList.filter((r) => r.soldStatus === 'skipped').length
        : (a.totalSkipped ?? 0);
      const totalUpcoming = playersList
        ? playersList.filter((r) => r.soldStatus === 'available' || r.soldStatus === 'pending').length
        : 0;

      const trailArr = bidTrailRef.current;
      const prevBidText = trailArr.length >= 2 ? trailArr[trailArr.length - 2] : '';

      const pStats = curPlayer?.playerStats || curPlayer?.stats || {};
      const pBat = pStats.batting || {};
      const pBowl = pStats.bowling || {};
      const matchesVal = pStats.matches ?? pBat.matches ?? pBowl.matches ?? 0;
      const runsVal = pStats.runs ?? pBat.runs ?? 0;
      const srVal = pStats.strikeRate ?? pBat.strikeRate ?? 0;
      const avgVal = pStats.battingAverage ?? pBat.average ?? 0;
      const wktsVal = pStats.wickets ?? pBowl.wickets ?? 0;
      const ecoVal = pStats.economy ?? pBowl.economy ?? 0;

      const payload = {
        overlayMode: 'auction',
        tournamentName: a.tournament?.name || tournamentName,
        setName: a.currentSet?.name || a.currentSet?.title || '',
        totalSold,
        totalUnsold,
        totalSkipped,
        totalUpcoming,
        watermark: 'Powered by ScoreVerse',
        player: curPlayer
          ? {
              name: curPlayer.fullName || curPlayer.player?.name || 'Player',
              role: curPlayer.role || curPlayer.player?.playingRole || '',
              style: [curPlayer.battingStyle, curPlayer.bowlingStyle].filter(Boolean).join(' • '),
              photo: getImageUrl(curPlayer.photo || curPlayer.player?.photo || ''),
              basePrice: Number(curPlayer.basePrice || a.defaultBasePrice || 0),
              statsLine: formatStatsLine(curPlayer),
              stats: {
                matches: String(matchesVal),
                runs: String(runsVal),
                sr: Number(srVal) > 0 ? Number(srVal).toFixed(0) : '-',
                avg: Number(avgVal) > 0 ? Number(avgVal).toFixed(1) : '-',
                wickets: String(wktsVal),
                economy: Number(ecoVal) > 0 ? Number(ecoVal).toFixed(1) : '-',
              },
            }
          : null,
        highestBid: curBid,
        prevBidText,
        leadingTeam: leadTeam?.name || '',
        leadingTeamShort: leadShort,
        leadingTeamLogo: getImageUrl(leadTeam?.logo || ''),
        teams,
        bidTrail: trailArr.join(' → '),
        eventType: activeEvent.eventType || '',
        eventTitle: activeEvent.eventTitle || '',
        eventSub: activeEvent.eventSub || '',
      };

      try {
        ScoreVerseRtmp.updateOverlay(JSON.stringify(payload));
      } catch (err) {
        // Never crash broadcaster on overlay serialization error
      }
    },
    [tournamentName]
  );

  // Stop & exit helper
  const stopAndExit = useCallback(async (callEndApi = true) => {
    try { ScoreVerseRtmp?.stopStream?.(); } catch {}
    try { ScoreVerseRtmp?.setLandscapeMode?.(false); } catch {}
    if (callEndApi && auctionId) {
      try { await api.post(`/broadcast/auctions/${auctionId}/end`); } catch {}
    }
    navigation.goBack();
  }, [auctionId, navigation]);

  // Boot camera + RTMP stream + landscape mode
  useEffect(() => {
    let eventSub = null;
    let mounted = true;

    const boot = async () => {
      if (Platform.OS === 'android') {
        const grants = await PermissionsAndroid.requestMultiple([
          PermissionsAndroid.PERMISSIONS.CAMERA,
          PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        ]);
        const camOk = grants[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
        const micOk = grants[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
        if (!camOk || !micOk) {
          showCustomAlert('Permissions Needed', 'Camera & Microphone permissions are required to broadcast live.');
          navigation.goBack();
          return;
        }
      }

      if (ScoreVerseRtmp) {
        const emitter = new NativeEventEmitter(ScoreVerseRtmp);
        eventSub = emitter.addListener('onRtmpEvent', (evt) => {
          if (!mounted) return;
          if (evt.type === 'connected') setStreamStatus('LIVE');
          else if (evt.type === 'reconnecting' || evt.type === 'disconnected' || evt.type === 'failed') {
            setStreamStatus('RECONNECTING');
            setBitrateLabel(null);
          } else if (evt.type === 'bitrate') {
            const raw = Number(evt.bitrate ?? evt.message ?? 0);
            if (Number.isFinite(raw) && raw > 0) {
              setBitrateLabel(
                raw >= 1024 * 1024
                  ? `${(raw / (1024 * 1024)).toFixed(1)} Mbps`
                  : `${Math.round(raw / 1024)} kbps`
              );
            }
          }
        });

        try { ScoreVerseRtmp.setLandscapeMode?.(true); } catch {}
        if (rtmpUrl && streamKey) {
          // Wait for landscape rotation + OpenGlView surfaceCreated before attaching camera
          const tryStart = async (attempt = 0) => {
            if (!mounted) return;
            try {
              await ScoreVerseRtmp.startStream(rtmpUrl, streamKey);
            } catch (err) {
              const msg = String(err?.message || '');
              if (attempt < 2 && /surface/i.test(msg)) {
                setTimeout(() => tryStart(attempt + 1), 650);
                return;
              }
              showCustomAlert('Stream Error', msg || 'Unable to start RTMP stream.');
            }
          };
          setTimeout(() => tryStart(0), 800);
        }
      }
    };

    boot();

    const hb = setInterval(() => {
      if (auctionId) api.post(`/broadcast/auctions/${auctionId}/heartbeat`).catch(() => {});
    }, 25000);

    const confirmPermanentEnd = () => {
      setTimeout(() => {
        showCustomAlert(
          'End Live Permanently?',
          'Once ended, you will NOT be able to go live again for this auction. Only the replay will be available. Are you sure?',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Yes, End Live', style: 'destructive', onPress: () => stopAndExit(true) },
          ]
        );
      }, 150);
    };

    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      showCustomAlert(
        'Live Broadcast Active',
        'Do you want to pause (resume later on the same YouTube link), keep streaming, or stop & end the live broadcast?',
        [
          { text: 'Keep Live', style: 'cancel' },
          { text: 'Pause & Exit', onPress: () => stopAndExit(false) },
          { text: 'Stop & End Live', style: 'destructive', onPress: confirmPermanentEnd },
        ]
      );
      return true;
    });

    return () => {
      mounted = false;
      clearInterval(hb);
      backHandler.remove();
      if (eventSub) eventSub.remove();
      try { ScoreVerseRtmp?.stopStream?.(); } catch {}
      try { ScoreVerseRtmp?.setLandscapeMode?.(false); } catch {}
    };
  }, [auctionId, rtmpUrl, streamKey, navigation, stopAndExit]);

  // Subscribe to Auction Socket.IO room for real-time overlay updates & single-broadcaster enforcement
  useEffect(() => {
    if (!auctionId) return;
    auctionService.joinAuctionRoom(auctionId);

    const triggerAuctionClosed = () => {
      if (completedPromptedRef.current) return;
      completedPromptedRef.current = true;
      setAuctionCompleted(true);
      showCustomAlert(
        'Auction Completed',
        'The auction has ended — stopping live broadcast automatically and saving your YouTube replay.',
        [{ text: 'OK', onPress: () => stopAndExit(false) }]
      );
      setTimeout(() => {
        stopAndExit(false);
      }, 3000);
    };

    const fetchInitial = async () => {
      try {
        const res = await auctionService.getLiveState(auctionId);
        const state = res?.data?.data || res?.data;
        if (state) {
          auctionStateRef.current = state;
          setLiveViewers(Number(state.liveViewers || 0));
          pushOverlay(state);
          const st = state?.auction?.status || state?.status;
          if (st === 'completed') triggerAuctionClosed();
        }
      } catch {}
    };
    fetchInitial();

    const unsubState = auctionService.onAuctionUpdate((state) => {
      auctionStateRef.current = state;
      pushOverlay(state);
      const st = state?.auction?.status || state?.status;
      if (st === 'completed') triggerAuctionClosed();
    });
    const unsubViewers = auctionService.onViewersUpdate?.((payload) => {
      if (payload?.liveViewers !== undefined) setLiveViewers(Number(payload.liveViewers));
    });

    const socket = socketService.getSocket();
    const onBroadcasterChanged = (payload) => {
      const newId = payload?.broadcasterId ? String(payload.broadcasterId) : '';
      if (newId !== myId) {
        showCustomAlert(
          'Broadcaster Changed',
          'The organiser assigned another broadcaster. Your live stream has been stopped.',
          [{ text: 'OK', onPress: () => stopAndExit(false) }]
        );
      }
    };
    const onBroadcastStatus = (payload) => {
      if (payload?.auctionCompleted) {
        triggerAuctionClosed();
      }
      if (payload?.status === 'ended' || payload?.status === 'stopped_by_admin') {
        stopAndExit(false);
      }
    };

    if (socket) {
      socket.on('auction_broadcaster_changed', onBroadcasterChanged);
      socket.on('auction_broadcast_status', onBroadcastStatus);
    }

    // Only re-push overlay on interval when an active SOLD/UNSOLD/SKIPPED banner just expired
    // (avoids unnecessary 1280x720 bitmap uploads every 2s that starve low-end CPUs & GL thread!)
    const overlayTick = setInterval(() => {
      if (eventRef.current.eventType && Date.now() >= eventRef.current.expiresAt) {
        eventRef.current = { eventType: '', eventTitle: '', eventSub: '', expiresAt: 0 };
        if (auctionStateRef.current) pushOverlay(auctionStateRef.current);
      }
    }, 1000);

    return () => {
      clearInterval(overlayTick);
      unsubState?.();
      unsubViewers?.();
      if (socket) {
        socket.off('auction_broadcaster_changed', onBroadcasterChanged);
        socket.off('auction_broadcast_status', onBroadcastStatus);
      }
      auctionService.leaveAuctionRoom(auctionId);
    };
  }, [auctionId, myId, pushOverlay, stopAndExit]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    try { ScoreVerseRtmp?.setMuted?.(next); } catch {}
  };

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {/* Live Camera Surface (Native RootEncoder OpenGlView wrapped in FrameLayout for Fabric) */}
      <View style={StyleSheet.absoluteFillObject} collapsable={false}>
        {ScoreVerseRtmpPreview ? (
          <ScoreVerseRtmpPreview
            collapsable={false}
            style={{ position: 'absolute', top: 0, left: 0, width: winWidth, height: winHeight }}
          />
        ) : (
          <View style={[StyleSheet.absoluteFillObject, styles.fallback]}>
            <Icon name="video-off" size={40} color="#94A3B8" />
            <Text style={styles.fallbackText}>Native camera preview unavailable on this device.</Text>
          </View>
        )}
      </View>

      {/* Top HUD */}
      <View style={styles.topHud}>
        <View style={styles.statusGroup}>
          <View style={[styles.livePill, streamStatus === 'LIVE' ? styles.liveBg : styles.warnBg]}>
            <View style={styles.dot} />
            <Text style={styles.liveText}>
              {streamStatus === 'LIVE' && bitrateLabel
                ? `LIVE • 720p • ${bitrateLabel}`
                : streamStatus}
            </Text>
          </View>
          <View style={styles.viewerPill}>
            <Icon name="eye-outline" size={14} color="#FFF" />
            <Text style={styles.viewerText}>{liveViewers}</Text>
          </View>
          {auctionCompleted && (
            <View style={styles.completedPill}>
              <Text style={styles.completedText}>AUCTION COMPLETED</Text>
            </View>
          )}
        </View>

        <View style={styles.controls}>
          <TouchableOpacity style={styles.iconBtn} onPress={() => ScoreVerseRtmp?.switchCamera?.()}>
            <Icon name="camera-flip" size={20} color="#FFF" />
          </TouchableOpacity>
          <TouchableOpacity style={[styles.iconBtn, muted && { backgroundColor: '#DC2626' }]} onPress={toggleMute}>
            <Icon name={muted ? 'microphone-off' : 'microphone'} size={20} color="#FFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.endBtn}
            onPress={() =>
              showCustomAlert(
                'Live Broadcast Active',
                'Do you want to pause (resume later on the same YouTube link), keep streaming, or stop & end the live broadcast?',
                [
                  { text: 'Keep Live', style: 'cancel' },
                  { text: 'Pause & Exit', onPress: () => stopAndExit(false) },
                  { text: 'Stop & End Live', style: 'destructive', onPress: () =>
                    setTimeout(() => {
                      showCustomAlert(
                        'End Live Permanently?',
                        'Once ended, you will NOT be able to go live again for this auction. Only the replay will be available. Are you sure?',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Yes, End Live', style: 'destructive', onPress: () => stopAndExit(true) },
                        ]
                      );
                    }, 150)
                  },
                ]
              )
            }
          >
            <Icon name="stop-circle" size={18} color="#FFF" />
            <Text style={styles.endText}>END</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Persistent Auction Closed Banner */}
      {auctionCompleted && (
        <View style={styles.closedBanner}>
          <View style={{ flex: 1 }}>
            <Text style={styles.closedBannerTitle}>AUCTION IS CLOSED</Text>
            <Text style={styles.closedBannerSub}>Ending live broadcast automatically — replay saved.</Text>
          </View>
          <TouchableOpacity
            style={styles.closedEndBtn}
            onPress={() => stopAndExit(false)}
          >
            <Icon name="check-circle" size={16} color="#FFF" />
            <Text style={styles.closedEndBtnText}>CLOSE</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  fallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#0F172A' },
  fallbackText: { color: '#CBD5E1', marginTop: 10, fontSize: 13 },
  topHud: {
    position: 'absolute',
    top: 46,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  liveBg: { backgroundColor: 'rgba(220,38,38,0.9)' },
  warnBg: { backgroundColor: 'rgba(217,119,6,0.9)' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFF' },
  liveText: { color: '#FFF', fontSize: 11, fontWeight: '800' },
  viewerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(7,25,59,0.8)',
  },
  viewerText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  completedPill: {
    backgroundColor: '#FFCC00',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 16,
  },
  completedText: { color: '#07193B', fontSize: 10, fontWeight: '900' },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(7,25,59,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  endBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DC2626',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
  },
  endText: { color: '#FFF', fontSize: 11, fontWeight: '900' },
  closedBanner: {
    position: 'absolute',
    bottom: 20,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(7,25,59,0.95)',
    borderWidth: 2,
    borderColor: '#FFCC00',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  closedBannerTitle: { color: '#FFCC00', fontSize: 14, fontWeight: '900', letterSpacing: 0.6 },
  closedBannerSub: { color: '#E2E8F0', fontSize: 12, marginTop: 2 },
  closedEndBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#DC2626',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  closedEndBtnText: { color: '#FFF', fontSize: 12, fontWeight: '900' },
});

export default AuctionBroadcasterScreen;
