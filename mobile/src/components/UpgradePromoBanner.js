import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useSelector } from 'react-redux';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import LinearGradient from './SolidGradient';
import VerifiedBadge from './VerifiedBadge';
import { useTheme, Typography } from '../theme/theme';

const COPY_BY_CONTEXT = {
  gold: {
    home: {
      pill: 'GOLD PRO',
      title: 'Your Name Deserves Gold',
      subtitle: 'Show your Gold Pro Badge on every match & scorecard • Lifetime',
      cta: 'Get Gold',
    },
    leaderboard: {
      pill: 'GOLD PRO',
      title: 'Your Name Deserves Gold',
      subtitle: 'Stand out on the leaderboard with a Gold Badge',
      cta: 'Get Gold',
    },
    fanPoll: {
      pill: 'GOLD PRO',
      title: 'Your Name Deserves Gold',
      subtitle: 'Show your Gold Pro Badge on every match & poll • Lifetime',
      cta: 'Get Gold',
    },
    default: {
      pill: 'GOLD PRO',
      title: 'Your Name Deserves Gold',
      subtitle: 'Show your Gold Pro Badge on every match & scorecard • Lifetime',
      cta: 'Get Gold',
    },
  },
  fans: {
    home: {
      pill: 'FAN SUPPORT',
      title: 'See Who Backed You',
      subtitle: 'Unlock your Fan Support List to see every fan & match • Lifetime',
      cta: 'Get Fan List',
    },
    leaderboard: {
      pill: 'FAN SUPPORT',
      title: 'See Who Backed You',
      subtitle: 'Unlock your Fan Support List & match picks • Lifetime',
      cta: 'Get Fan List',
    },
    fanPoll: {
      pill: 'FAN SUPPORT',
      title: 'See who backed you',
      subtitle: 'Unlock Fan Support List — See every fan who backed you • Lifetime',
      cta: 'Get Fan List',
    },
    default: {
      pill: 'FAN SUPPORT',
      title: 'See Who Backed You',
      subtitle: 'Unlock your Fan Support List & match picks • Lifetime',
      cta: 'Get Fan List',
    },
  },
  bundleFanPoll: {
    pill: 'PRO + FANS',
    title: 'See who backed you',
    subtitle: 'Unlock Fan List + Gold Badge • Lifetime',
    cta: 'Get Gold',
  },
};

const UpgradePromoBanner = ({
  hasGold = false,
  hasFanList = false,
  navigation,
  inProfileStack = false,
  variant = 'compact',
  context = 'default',
  containerStyle,
}) => {
  const { colors, isDark } = useTheme();
  const isAuthenticated = useSelector((state) => !!(state?.auth?.isAuthenticated && state?.auth?.user?._id));
  const isGuest = useSelector((state) => !!state?.auth?.isGuest);

  if (hasGold && hasFanList) return null;

  const isFanAd = hasGold && !hasFanList;
  const isNeitherFanPoll = !hasGold && !hasFanList && context === 'fanPoll';
  const copy = isFanAd
    ? (COPY_BY_CONTEXT.fans[context] || COPY_BY_CONTEXT.fans.default)
    : isNeitherFanPoll
      ? COPY_BY_CONTEXT.bundleFanPoll
      : (COPY_BY_CONTEXT.gold[context] || COPY_BY_CONTEXT.gold.default);

  const openFanModal = isFanAd || isNeitherFanPoll;
  const navParams = openFanModal ? { openFanListModal: true } : { openGoldModal: true };

  const handlePress = () => {
    if (!navigation) return;
    if (!isAuthenticated) {
      navigation.navigate(isGuest ? 'AuthModal' : 'Auth', { screen: 'Login' });
      return;
    }
    if (inProfileStack) {
      navigation.navigate('PlayerProfile', navParams);
    } else {
      navigation.navigate('Profile', { screen: 'PlayerProfile', params: navParams });
    }
  };

  if (variant === 'hero') {
    return (
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={handlePress}
        style={[
          {
            borderRadius: 18,
            marginHorizontal: 16,
            marginBottom: 14,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: 'rgba(255, 204, 0, 0.55)',
            shadowColor: '#FFCC00',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.18,
            shadowRadius: 10,
            elevation: 5,
          },
          containerStyle,
        ]}
      >
        <LinearGradient
          colors={isDark ? ['#1F1908', '#121214', '#09090B'] : ['#FFFBEB', '#FEF3C7', '#FDE68A']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ flexDirection: 'row', alignItems: 'center', padding: 15, gap: 12 }}
        >
          <View
            style={{
              width: 46,
              height: 46,
              borderRadius: 23,
              backgroundColor: 'rgba(255, 204, 0, 0.14)',
              borderWidth: 1,
              borderColor: 'rgba(255, 204, 0, 0.35)',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isFanAd ? (
              <Icon name="account-heart-outline" size={24} color="#FFCC00" />
            ) : (
              <VerifiedBadge isGold={true} size={26} style={{ marginLeft: 0 }} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 }}>
              <View style={{ backgroundColor: 'rgba(255, 204, 0, 0.2)', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                <Text style={{ color: '#FFCC00', fontFamily: Typography.fontFamily.bold, fontSize: 9, letterSpacing: 0.6 }}>
                  {copy.pill}
                </Text>
              </View>
            </View>
            <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 15 }}>
              {copy.title}
            </Text>
            <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 11, marginTop: 2, lineHeight: 15 }}>
              {copy.subtitle}
            </Text>
          </View>
          <View style={{ backgroundColor: '#FFCC00', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12 }}>
            <Text style={{ color: '#111111', fontFamily: Typography.fontFamily.bold, fontSize: 12 }}>
              {copy.cta}
            </Text>
          </View>
        </LinearGradient>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={handlePress}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: isDark ? '#121214' : '#FFFBEB',
          borderWidth: 1,
          borderColor: 'rgba(255, 204, 0, 0.55)',
          borderRadius: 14,
          padding: 12,
          gap: 10,
        },
        containerStyle,
      ]}
    >
      {isFanAd ? (
        <View
          style={{
            width: 30,
            height: 30,
            borderRadius: 15,
            backgroundColor: 'rgba(255, 204, 0, 0.16)',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="account-heart-outline" size={18} color="#FFCC00" />
        </View>
      ) : (
        <VerifiedBadge isGold={true} size={22} style={{ marginLeft: 0 }} />
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 13 }}>
          {copy.title}
        </Text>
        <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 11 }}>
          {copy.subtitle}
        </Text>
      </View>
      <View style={{ backgroundColor: '#FFCC00', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 }}>
        <Text style={{ color: '#111111', fontFamily: Typography.fontFamily.bold, fontSize: 11 }}>
          {copy.cta}
        </Text>
      </View>
    </TouchableOpacity>
  );
};

export default UpgradePromoBanner;
