import React from 'react';
import Svg, { Defs, LinearGradient, Stop, Path, Circle } from 'react-native-svg';

/**
 * Pure SVG graphic for ScoreVerse Verified Badges (leaf component with no side effects).
 */
const BadgeGraphic = ({ isGold = true, size = 16 }) => {
  if (isGold) {
    const starPath =
      'M12 0.8 L14.4 3.0 L17.6 2.3 L18.6 5.4 L21.7 6.4 L21.0 9.6 L23.2 12.0 L21.0 14.4 L21.7 17.6 L18.6 18.6 L17.6 21.7 L14.4 21.0 L12.0 23.2 L9.6 21.0 L6.4 21.7 L5.4 18.6 L2.3 17.6 L3.0 14.4 L0.8 12.0 L3.0 9.6 L2.3 6.4 L5.4 5.4 L6.4 2.3 L9.6 3.0 Z';
    return (
      <Svg width={size} height={size} viewBox="-0.5 -0.5 25 25">
        <Defs>
          <LinearGradient id="goldBadgeBevel" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#FBBF24" />
            <Stop offset="50%" stopColor="#F59E0B" />
            <Stop offset="100%" stopColor="#D97706" />
          </LinearGradient>
          <LinearGradient id="goldBadgeGrad" x1="10%" y1="0%" x2="90%" y2="100%">
            <Stop offset="0%" stopColor="#FFFBEB" />
            <Stop offset="25%" stopColor="#FFE24A" />
            <Stop offset="65%" stopColor="#F59E0B" />
            <Stop offset="100%" stopColor="#D97706" />
          </LinearGradient>
          <LinearGradient id="goldGlossSheen" x1="0%" y1="0%" x2="70%" y2="100%">
            <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.55" />
            <Stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.08" />
            <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        {/* Smooth 360° pure-gold outer bevel (no dark brown border) */}
        <Path
          d={starPath}
          transform="translate(-0.48, -0.48) scale(1.04)"
          fill="url(#goldBadgeBevel)"
          stroke="url(#goldBadgeBevel)"
          strokeWidth="0.7"
          strokeLinejoin="round"
        />
        {/* Main metallic gold face */}
        <Path
          d={starPath}
          fill="url(#goldBadgeGrad)"
          stroke="url(#goldBadgeGrad)"
          strokeWidth="0.4"
          strokeLinejoin="round"
        />
        {/* Diagonal specular glass sheen */}
        <Circle cx="10.2" cy="9.2" r="7.2" fill="url(#goldGlossSheen)" />
        {/* Crisp white checkmark */}
        <Path
          d="M7.9 12.2 L10.7 15.0 L16.4 9.0"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.65"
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
