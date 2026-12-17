import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import BadgeGraphic from './BadgeGraphic';
import { showCustomAlert } from './CustomAlert';
import { navigate } from '../navigation/navigationRef';
import { store } from '../store';

const GOLD_PRO_PERKS = [
  'Signature Gold Badge on every scorecard & leaderboard',
  'Verified Pro distinction across tournaments & teams',
  'Lifetime ScoreVerse Gold Pro member status',
];

/**
 * High-quality SVG Verified Badge:
 * - isGold = true -> Metallic gold starburst with white checkmark (tappable for Pro modal)
 */
const VerifiedBadge = ({ isGold = false, size = 16, style, interactive = true }) => {
  if (!isGold) return null;

  const boxStyle = [
    {
      width: size,
      height: size,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: 5,
    },
    style,
  ];

  const graphic = <BadgeGraphic isGold={isGold} size={size} />;

  if (!interactive) {
    return <View style={boxStyle}>{graphic}</View>;
  }

  const handlePress = () => {
    const state = store.getState();
    const authUser = state.auth?.user;
    const isAuthenticated = !!state.auth?.isAuthenticated;
    const isGuest = !!state.auth?.isGuest;
    const myProfile = state.player?.myProfile;
    const viewerHasGold = !!(myProfile?.career?.isGoldVerified || authUser?.isGoldVerified);

    const buttons = viewerHasGold
      ? [{ text: 'Got It' }]
      : [
          { text: 'Close', style: 'cancel' },
          {
            text: 'Get Yours Now',
            onPress: () => {
              if (!isAuthenticated) {
                navigate(isGuest ? 'AuthModal' : 'Auth', { screen: 'Login' });
                return;
              }
              navigate('Profile', {
                screen: 'PlayerProfile',
                params: { openGoldModal: true },
              });
            },
          },
        ];

    showCustomAlert(
      'ScoreVerse Gold Pro',
      'This player is a verified ScoreVerse Gold Pro member with exclusive Gold Badge & Fan Support access.',
      buttons,
      {
        variant: 'gold_pro',
        pill: 'VERIFIED PRO MEMBER',
        perks: GOLD_PRO_PERKS,
      }
    );
  };

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={handlePress}
      style={boxStyle}
    >
      {graphic}
    </TouchableOpacity>
  );
};

export default VerifiedBadge;
