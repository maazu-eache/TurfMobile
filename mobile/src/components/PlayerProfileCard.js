import React, { memo, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Animated,
  TouchableWithoutFeedback,
  Dimensions,
  Platform,
} from 'react-native';
import AppImage from './AppImage';
import Ionicons from 'react-native-vector-icons/Ionicons';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import VerifiedBadge from './VerifiedBadge';
import { useTheme, Typography } from '../theme/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = SCREEN_WIDTH * 0.85;

/**
 * PlayerProfileCard - Premium 2026 SportVerse Mobile UI Component
 * Designed with floating player avatar, yellow SportVerse theme,
 * dynamic badges, equal stats columns, and smooth press scale animations.
 */
const PlayerProfileCard = ({
  image,
  playerName,
  role,
  team,
  country,
  isCaptain = false,
  isGold = false,
  matches = 0,
  runs = 0,
  onPress,
}) => {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  // Scale animation value for press interaction
  const scaleAnim = useRef(new Animated.Value(1)).current;

  const handlePressIn = useCallback(() => {
    Animated.spring(scaleAnim, {
      toValue: 0.97,
      useNativeDriver: true,
      speed: 20,
      bounciness: 4,
    }).start();
  }, [scaleAnim]);

  const handlePressOut = useCallback(() => {
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: true,
      speed: 20,
      bounciness: 4,
    }).start();
  }, [scaleAnim]);

  const handlePress = useCallback(() => {
    if (onPress) {
      onPress();
    }
  }, [onPress]);

  // Format numbers with commas (e.g. 12,450)
  const formattedRuns = useMemo(() => {
    return (runs || 0).toLocaleString();
  }, [runs]);

  const formattedMatches = useMemo(() => {
    return (matches || 0).toLocaleString();
  }, [matches]);

  // Subtitle text: Team
  const subtitleText = useMemo(() => {
    return team || '';
  }, [team]);

  // Dynamic badge list filter
  const badges = useMemo(() => {
    const list = [];
    if (role) {
      list.push({
        id: 'role',
        label: role,
        iconName: 'cricket',
        isMci: true,
      });
    }
    if (isCaptain) {
      list.push({
        id: 'captain',
        label: 'Captain',
        iconName: 'star',
        isMci: false,
      });
    }
    if (country) {
      list.push({
        id: 'country',
        label: country,
        iconName: 'globe-outline',
        isMci: false,
      });
    }
    return list;
  }, [role, isCaptain, country]);

  return (
    <View style={styles.outerContainer}>
      <TouchableWithoutFeedback
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={handlePress}
      >
        <Animated.View
          style={[
            styles.cardContainer,
            isGold && styles.cardContainerGold,
            { transform: [{ scale: scaleAnim }] },
          ]}
        >
          {/* Main Split Body: Left Portrait + Right 2x2 Grid */}
          <View style={styles.mainBody}>
            {/* Left Portrait */}
            <View style={styles.portraitWrap}>
              <AppImage
                source={typeof image === 'string' ? { uri: image } : image}
                style={[styles.portraitImg, isGold && styles.portraitImgGold]}
                resizeMode="cover"
              />
            </View>

            {/* Right Info & 2x2 Stats Grid */}
            <View style={styles.rightCol}>
              <View style={styles.nameRow}>
                <Text style={styles.playerName} numberOfLines={1}>
                  {playerName}
                </Text>
                <VerifiedBadge isGold={isGold} size={14} />
              </View>

              <View style={styles.gridWrap}>
                <View style={styles.gridRow}>
                  <View style={[styles.gridCell, styles.gridCellRightBorder]}>
                    <Text style={styles.gridVal} numberOfLines={1}>{formattedMatches}</Text>
                    <Text style={styles.gridLbl}>Matches</Text>
                  </View>
                  <View style={styles.gridCell}>
                    <Text style={styles.gridVal} numberOfLines={1}>{role || 'Cricketer'}</Text>
                    <Text style={styles.gridLbl}>Role</Text>
                  </View>
                </View>
                <View style={styles.gridRowDivider} />
                <View style={styles.gridRow}>
                  <View style={[styles.gridCell, styles.gridCellRightBorder]}>
                    <Text style={styles.gridVal} numberOfLines={1}>{subtitleText || 'Local'}</Text>
                    <Text style={styles.gridLbl}>Location</Text>
                  </View>
                  <View style={styles.gridCell}>
                    <Text style={styles.gridVal} numberOfLines={1}>{formattedRuns}</Text>
                    <Text style={styles.gridLbl}>Runs</Text>
                  </View>
                </View>
              </View>
            </View>
          </View>

          {/* Bottom Accent Bar */}
          <View style={[styles.footerBar, isGold && styles.footerBarGold]}>
            {isGold ? (
              <View style={styles.verifiedTagRow}>
                <Icon name="crown" size={13} color="#111111" />
                <Text style={styles.footerTextGold} numberOfLines={1}>
                  VERIFIED PLAYER
                </Text>
              </View>
            ) : (
              <Text style={styles.footerText} numberOfLines={1}>
                View Player Profile
              </Text>
            )}
            <View style={styles.footerRight}>
              {isGold && <Text style={styles.footerActionGold}>Profile</Text>}
              <Icon
                name="arrow-right"
                size={14}
                color={isGold ? '#111111' : (isDark ? colors.textSecondary : '#1E293B')}
              />
            </View>
          </View>
        </Animated.View>
      </TouchableWithoutFeedback>
    </View>
  );
};

const createStyles = (colors, isDark) => StyleSheet.create({
  outerContainer: {
    paddingVertical: 6,
  },
  cardContainer: {
    width: 276,
    backgroundColor: isDark ? '#11141B' : '#F8FAFC',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#CBD5E1',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: isDark ? 6 : 3 },
    shadowOpacity: isDark ? 0.35 : 0.08,
    shadowRadius: isDark ? 10 : 8,
    elevation: isDark ? 5 : 3,
  },
  cardContainerGold: {
    backgroundColor: isDark ? '#11141B' : '#FFFBEB',
    borderColor: isDark ? 'rgba(255, 212, 0, 0.55)' : '#F59E0B',
    borderWidth: 1.5,
  },
  mainBody: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 124,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
  },
  portraitWrap: {
    width: 92,
    height: 108,
    justifyContent: 'center',
  },
  portraitImg: {
    width: 92,
    height: 108,
    borderRadius: 12,
    backgroundColor: isDark ? '#1A1F2B' : '#E2E8F0',
  },
  portraitImgGold: {
    borderWidth: 1.5,
    borderColor: isDark ? '#FFD400' : '#F59E0B',
  },
  rightCol: {
    flex: 1,
    height: '100%',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playerName: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.bold,
    color: isDark ? '#FFFFFF' : '#0F172A',
    flexShrink: 1,
    letterSpacing: -0.2,
  },
  gridWrap: {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : 'rgba(15, 23, 42, 0.04)',
    borderRadius: 10,
    paddingVertical: 3,
    paddingHorizontal: 4,
    marginTop: 4,
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  gridCell: {
    flex: 1,
    paddingVertical: 3,
    paddingHorizontal: 5,
  },
  gridCellRightBorder: {
    borderRightWidth: 1,
    borderRightColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.09)',
  },
  gridRowDivider: {
    height: 1,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.09)',
  },
  gridVal: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
    color: isDark ? '#F8FAFC' : '#0F172A',
  },
  gridLbl: {
    fontSize: 9,
    fontFamily: Typography.fontFamily.medium,
    color: isDark ? '#94A3B8' : '#64748B',
    marginTop: 1,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: isDark ? '#1A1F2B' : '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  footerBarGold: {
    backgroundColor: '#FFD400',
  },
  verifiedTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  footerText: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.semiBold,
    color: isDark ? colors.textSecondary : '#1E293B',
    letterSpacing: 0.2,
  },
  footerTextGold: {
    fontSize: 10.5,
    fontFamily: Typography.fontFamily.extraBold || Typography.fontFamily.bold,
    color: '#111111',
    letterSpacing: 0.6,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footerActionGold: {
    fontSize: 10.5,
    fontFamily: Typography.fontFamily.bold,
    color: '#111111',
  },
});

export default memo(PlayerProfileCard);
