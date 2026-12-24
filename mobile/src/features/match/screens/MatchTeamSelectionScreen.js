import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
  Platform
} from 'react-native';
import AppImage from '../../../components/AppImage';
import AppLoader from '../../../components/AppLoader';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useDispatch, useSelector } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { fetchMyTeams, fetchOpponentTeams, fetchFollowingTeams, searchGlobalTeams, fetchTeamById } from '../../team/teamSlice';
import { useTheme, Typography, Spacing, BorderRadius } from '../../../theme/theme';
import { getImageUrl } from '../../../api/axios';
import { isTeamVerified } from '../../../utils/teamUtils';
import AddTeamModal from '../../tournament/components/AddTeamModal';
import TeamQRScannerModal from '../../team/components/TeamQRScannerModal';
import { showCustomAlert } from '../../../components/CustomAlert';

const MatchTeamSelectionScreen = ({ navigation, route }) => {
  const { colors, shadows, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const safeTop = Math.max(insets?.top || 0, Platform.OS === 'ios' ? 44 : 0);
  const styles = useMemo(() => createStyles(colors, shadows, isDark), [colors, shadows, isDark]);
  const dispatch = useDispatch();
  const { selectingFor, teamA, teamB, tournamentDetails, activeTab: initialActiveTab, onSelectTeam, matchStage } = route.params;
  
  const { myTeams, opponentTeams, followingTeams, globalSearchTeams, isLoading: isTeamLoading, searchLoading } = useSelector((state) => state.team);

  const [activeTeamTab, setActiveTeamTab] = useState(initialActiveTab || 'My Teams');
  const [teamSearchQuery, setTeamSearchQuery] = useState('');
  const [showAddTeamModal, setShowAddTeamModal] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      dispatch(fetchMyTeams());
      dispatch(fetchOpponentTeams());
      dispatch(fetchFollowingTeams());
    }, [dispatch])
  );

  React.useEffect(() => {
    if (activeTeamTab === 'Search' && teamSearchQuery.trim().length >= 2) {
      const delayDebounceFn = setTimeout(() => {
        dispatch(searchGlobalTeams(teamSearchQuery));
      }, 500);
      return () => clearTimeout(delayDebounceFn);
    }
  }, [teamSearchQuery, activeTeamTab, dispatch]);

  const getFilteredTeams = () => {
    let list = [];
    if (tournamentDetails) {
      const hasGroups = tournamentDetails.groups && tournamentDetails.groups.length > 0;
      const getGroupName = (teamId) => {
        if (!hasGroups) return 'Unassigned';
        for (const g of tournamentDetails.groups) {
          if (g.teams.some(t => t.toString() === teamId.toString())) return g.name;
        }
        return 'Unassigned';
      };

      list = (tournamentDetails.registeredTeams || []).map(rt => ({
        ...rt.team,
        tournamentGroupName: getGroupName(rt.team._id)
      }));

      // Only show grouped teams if groups exist
      if (hasGroups) {
        list = list.filter(team => team.tournamentGroupName !== 'Unassigned');
      }
    } else {
      if (activeTeamTab === 'My Teams') list = myTeams || [];
      else if (activeTeamTab === 'Opponents') list = opponentTeams || [];
      else if (activeTeamTab === 'Following') list = followingTeams || [];
      else if (activeTeamTab === 'Search') list = globalSearchTeams || [];
    }
    
    const uniqueMap = {};
    let uniqueList = [];
    list.forEach(t => {
      if (t && t._id && !uniqueMap[t._id]) {
        if (selectingFor === 'A' && teamB && t._id === teamB._id) return;
        if (selectingFor === 'B' && teamA && t._id === teamA._id) return;
        
        uniqueMap[t._id] = true;
        uniqueList.push(t);
      }
    });

    if (activeTeamTab !== 'Search' && teamSearchQuery.trim()) {
      uniqueList = uniqueList.filter(t => t?.name?.toLowerCase().includes(teamSearchQuery.toLowerCase()));
    }

    if (tournamentDetails) {
      const isKnockout = matchStage && !['League Match', 'Group Stage', 'Practice Match'].includes(matchStage);
      const isThirdPlaceMatch = matchStage && (matchStage.toLowerCase().includes('third') || matchStage.toLowerCase().includes('3rd') || matchStage.toLowerCase().includes('3rd position') || matchStage.toLowerCase().includes('third position'));

      if (isKnockout && !isThirdPlaceMatch) {
        // Find teams eliminated in previous knockouts
        const eliminationStages = ['Super Knockout', 'Knockout', 'Pre Quarter Final', 'Quarter Final', 'Semi Final', 'Round of 16', 'Eliminator', 'Qualifier 2'];
        const eliminatedIds = new Set();
        
        if (tournamentDetails.matches) {
          tournamentDetails.matches.forEach(m => {
            if (m.status === 'completed' && eliminationStages.includes(m.stage) && m.result?.winner) {
              const winnerId = m.result.winner._id ? m.result.winner._id.toString() : m.result.winner.toString();
              const teamAId = m.teamA?._id ? m.teamA._id.toString() : m.teamA?.toString();
              const teamBId = m.teamB?._id ? m.teamB._id.toString() : m.teamB?.toString();
              
              if (teamAId && teamAId !== winnerId) eliminatedIds.add(teamAId);
              if (teamBId && teamBId !== winnerId) eliminatedIds.add(teamBId);
            }
          });
        }
        
        // Filter out eliminated teams
        uniqueList = uniqueList.filter(t => !eliminatedIds.has(t._id.toString()));

        // Attach points table info
        uniqueList.forEach(t => {
          const ptEntry = tournamentDetails.pointsTable?.find(pt => pt.team?._id === t._id);
          t.points = ptEntry ? ptEntry.points : -1;
          t.netRunRate = ptEntry ? ptEntry.netRunRate : -999;
        });

        uniqueList.sort((a, b) => {
          // Sort by group name first
          const groupCompare = a.tournamentGroupName.localeCompare(b.tournamentGroupName);
          if (groupCompare !== 0) return groupCompare;
          // Within same group, sort by points descending
          if (b.points !== a.points) return b.points - a.points;
          // If points are equal, sort by NRR descending
          return b.netRunRate - a.netRunRate;
        });
      } else {
        uniqueList.sort((a, b) => a.tournamentGroupName.localeCompare(b.tournamentGroupName));
      }
    }

    return uniqueList;
  };

  const filteredTeams = getFilteredTeams();



  const handleSelectTeam = (team) => {
    if (onSelectTeam) onSelectTeam(team);
    navigation.goBack();
  };

  const handleScannedTeamId = async (scannedId) => {
    setQrLoading(true);
    try {
      const res = await dispatch(fetchTeamById(scannedId)).unwrap();
      setQrLoading(false);
      if (res) {
        handleSelectTeam(res);
        showCustomAlert('Team Selected', `${res.name} selected successfully!`);
      } else {
        showCustomAlert('Team Not Found', 'Could not find team for the scanned QR code.');
      }
    } catch (err) {
      setQrLoading(false);
      showCustomAlert('Team Not Found', err?.message || 'Could not find team for the scanned QR code.');
    }
  };

  return (
    <View style={[styles.safe, { paddingTop: safeTop }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Icon name="arrow-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {`Select Team ${selectingFor}`}
        </Text>
      </View>

      <View style={styles.container}>
        <View style={styles.teamListContainer}>
            {/* Tabs for My Teams, Opponents, Following */}
            {!tournamentDetails ? (
              <View style={styles.tabsRow}>
                {['My Teams', 'Opponents', 'Following', 'Search'].map(tab => (
                  <TouchableOpacity 
                    key={tab} 
                    style={[styles.tabBtn, activeTeamTab === tab && styles.tabBtnActive]}
                    onPress={() => setActiveTeamTab(tab)}
                  >
                    <Text style={[styles.tabBtnText, activeTeamTab === tab && styles.tabBtnTextActive]}>
                      {tab}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : (
              <View style={[styles.tabsRow, { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm }]}>
                <Text style={{ color: colors.primary, fontFamily: Typography.fontFamily.bold, fontSize: 16 }}>Tournament Teams</Text>
              </View>
            )}

            <View style={styles.searchRow}>
              <View style={styles.searchBarWrapper}>
                <Icon name="magnify" size={20} color={colors.textTertiary} style={styles.searchIcon} />
                <TextInput
                  style={styles.searchBarInput}
                  placeholder={activeTeamTab === 'Search' ? "Search by name, city, captain mobile..." : "Search teams..."}
                  placeholderTextColor={colors.textTertiary}
                  value={teamSearchQuery}
                  onChangeText={setTeamSearchQuery}
                />
              </View>
              <TouchableOpacity
                style={styles.qrScanBtn}
                onPress={() => setShowQrScanner(true)}
                activeOpacity={0.85}
              >
                <Icon name="qrcode-scan" size={18} color={colors.primary} style={{ marginRight: 6 }} />
                <Text style={styles.qrScanBtnText}>Scan QR</Text>
              </TouchableOpacity>
            </View>

            {!tournamentDetails ? (
              <TouchableOpacity style={styles.addInlineBtn} onPress={() => navigation.navigate('TeamCreate')}>
                <Icon name="plus-circle" size={20} color={colors.primary} />
                <Text style={styles.addInlineBtnText}>Create New Team</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.addInlineBtn} onPress={() => setShowAddTeamModal(true)}>
                <Icon name="plus-circle" size={20} color={colors.primary} />
                <Text style={styles.addInlineBtnText}>Add Team to Tournament</Text>
              </TouchableOpacity>
            )}
            {activeTeamTab === 'Search' && searchLoading ? (
              <AppLoader color={colors.primary} style={{ marginTop: 20 }} />
            ) : (
              <FlatList
                data={filteredTeams}
              keyExtractor={(item) => item._id}
              showsVerticalScrollIndicator={false}
              renderItem={({ item, index }) => {
                const isFirstInGroup = tournamentDetails && (index === 0 || filteredTeams[index - 1].tournamentGroupName !== item.tournamentGroupName);
                return (
                  <View>
                    {isFirstInGroup && (
                      <View style={{ backgroundColor: colors.surface, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, marginTop: index === 0 ? 0 : Spacing.md }}>
                        <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.bold, fontSize: 13 }}>{item.tournamentGroupName}</Text>
                      </View>
                    )}
                    <TouchableOpacity style={styles.teamItemRow} onPress={() => handleSelectTeam(item)}>
                      <View style={styles.teamAvatar}>
                        {item.logo ? (
                          <AppImage source={{ uri: getImageUrl(item.logo) }} style={styles.teamAvatarImg} />
                        ) : (
                          <Text style={styles.teamAvatarInitial}>
                            {item.name ? item.name.substring(0, 1).toUpperCase() : 'T'}
                          </Text>
                        )}

                      </View>
                      <View style={styles.teamItemInfo}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Text style={styles.teamItemName}>{item.name}</Text>
                          {isTeamVerified(item) && <Icon name="check-decagram" size={15} color="#10B981" />}
                        </View>
                        {item.city && <Text style={styles.teamItemCity}>{item.city}</Text>}
                      </View>
                      {item.points !== undefined && (
                        <View style={styles.pointsBadge}>
                          <Text style={styles.pointsText}>{item.points} PTS</Text>
                          <Text style={styles.nrrText}>NRR: {item.netRunRate ? item.netRunRate.toFixed(2) : '0.00'}</Text>
                        </View>
                      )}
                      <Icon name="chevron-right" size={20} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                );
              }}
              ListEmptyComponent={
                <View style={styles.emptyList}>
                  <Icon name="alert-circle-outline" size={40} color={colors.textTertiary} />
                  <Text style={styles.emptyListText}>No teams found.</Text>
                </View>
              }
            />
          )}
          </View>
      </View>
      
      {showAddTeamModal && tournamentDetails && (
        <AddTeamModal
          visible={showAddTeamModal}
          onClose={() => setShowAddTeamModal(false)}
          tournamentId={tournamentDetails._id}
          registeredTeams={tournamentDetails.registeredTeams}
          onRefresh={() => {
            setShowAddTeamModal(false);
          }}
        />
      )}

      <TeamQRScannerModal
        visible={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScannedTeamId={handleScannedTeamId}
      />
    </View>
  );
};

const createStyles = (colors, shadows, isDark) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  backButton: {
    padding: 8,
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textPrimary,
  },
  container: {
    flex: 1,
    padding: Spacing.base,
  },
  teamListContainer: {
    flex: 1,
  },
  tabsRow: {
    flexDirection: 'row',
    marginBottom: Spacing.md,
    backgroundColor: isDark ? '#111111' : '#F0F2F5',
    borderRadius: BorderRadius.md,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
    gap: 10,
  },
  searchBarWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#161616' : '#F5F7FA',
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.base,
    height: 48,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qrScanBtn: {
    height: 48,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.md,
    backgroundColor: isDark ? 'rgba(255, 204, 0, 0.12)' : 'rgba(255, 204, 0, 0.18)',
    borderWidth: 1,
    borderColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrScanBtnText: {
    color: colors.primary,
    fontFamily: Typography.fontFamily.bold,
    fontSize: 13,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: BorderRadius.sm,
  },
  tabBtnActive: {
    backgroundColor: colors.primary,
  },
  tabBtnText: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.medium,
    color: colors.textSecondary,
  },
  tabBtnTextActive: {
    color: colors.textOnPrimary || '#000000',
    fontFamily: Typography.fontFamily.bold,
  },
  searchIcon: {
    marginRight: Spacing.sm,
  },
  searchBarInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    fontFamily: Typography.fontFamily.regular,
  },
  addInlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.md,
    backgroundColor: isDark ? 'rgba(255, 204, 0, 0.08)' : 'rgba(255, 204, 0, 0.12)',
  },
  addInlineBtnText: {
    color: isDark ? colors.primary : '#A37B00',
    fontFamily: Typography.fontFamily.bold,
    fontSize: 14,
    marginLeft: 8,
  },
  teamItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  teamAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: isDark ? '#1A1A1A' : '#F0F2F5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
  },
  teamAvatarImg: {
    width: 48,
    height: 48,
    borderRadius: 24,
  },
  teamAvatarInitial: {
    color: colors.primary,
    fontSize: 20,
    fontFamily: Typography.fontFamily.bold,
  },
  teamItemInfo: {
    flex: 1,
  },
  teamItemName: {
    fontSize: 16,
    fontFamily: Typography.fontFamily.semiBold,
    color: colors.textPrimary,
  },
  teamItemCity: {
    fontSize: 13,
    color: colors.textTertiary,
    marginTop: 2,
  },
  emptyList: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  emptyListText: {
    color: colors.textTertiary,
    fontFamily: Typography.fontFamily.medium,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 8,
  },

});

export default MatchTeamSelectionScreen;
