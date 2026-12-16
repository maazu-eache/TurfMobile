import React from 'react';
import Svg, { Defs, LinearGradient, Stop, Path, Circle } from 'react-native-svg';

/**
 * Pure SVG graphic for ScoreVerse Verified Badges (leaf component with no side effects).
 */
const BadgeGraphic = ({ isGold = true, size = 16 }) => {
  if (isGold) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Defs>
          <LinearGradient id="goldBadgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FEF08A" />
            <Stop offset="45%" stopColor="#F59E0B" />
            <Stop offset="100%" stopColor="#B45309" />
          </LinearGradient>
        </Defs>
        <Circle
          cx="11.5"
          cy="12.5"
          r="8.8"
          fill="none"
          stroke="url(#goldBadgeGrad)"
          strokeWidth="2.4"
        />
        <Path
          d="M7.2 12.6 L10.6 16.0 L21.2 4.4"
          fill="none"
          stroke="url(#goldBadgeGrad)"
          strokeWidth="3.0"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        <LinearGradient id="blueBadgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#38BDF8" />
          <Stop offset="55%" stopColor="#0EA5E9" />
          <Stop offset="100%" stopColor="#0284C7" />
        </LinearGradient>
      </Defs>
      <Path
        d="M12 1.5 L14.7 3.7 L18.1 3.3 L19.2 6.6 L22.2 8.2 L21.3 11.5 L22.7 14.6 L20.2 17.0 L20.2 20.4 L16.8 21.1 L14.8 23.8 L11.5 22.5 L8.2 23.8 L6.2 21.1 L2.8 20.4 L2.8 17.0 L0.3 14.6 L1.7 11.5 L0.8 8.2 L3.8 6.6 L4.9 3.3 L8.3 3.7 Z"
        fill="url(#blueBadgeGrad)"
      />
      <Path
        d="M7.8 12.4 L10.7 15.3 L16.5 9.2"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M6.5 6.2 L7.0 7.4 L8.2 7.9 L7.0 8.4 L6.5 9.6 L6.0 8.4 L4.8 7.9 L6.0 7.4 Z"
        fill="#E0F2FE"
      />
    </Svg>
  );
};

export default BadgeGraphic;
