import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import BadgeGraphic from './BadgeGraphic';
import { showCustomAlert } from './CustomAlert';

const GOLD_PRO_PERKS = [
  'Signature Gold Badge on every scorecard & leaderboard',
  'Verified Pro distinction across tournaments & teams',
  'Lifetime ScoreVerse Gold Pro member status',
];

/**
 * High-quality SVG Verified Badge:
 * - isGold = true -> Metallic gold ring with bold gold checkmark (tappable for Pro modal)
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

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() =>
        showCustomAlert(
          'ScoreVerse Gold Pro',
          'This player is a verified ScoreVerse Gold Pro member with exclusive Gold Badge & Fan Support access.',
          [{ text: 'Got It' }],
          {
            variant: 'gold_pro',
            pill: 'VERIFIED PRO MEMBER',
            perks: GOLD_PRO_PERKS,
          }
        )
      }
      style={boxStyle}
    >
      {graphic}
    </TouchableOpacity>
  );
};

export default VerifiedBadge;
