import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useTheme } from '../theme/ThemeContext';

const SIZE_MAP = {
  small: 22,
  medium: 36,
  large: 54,
};

/**
 * Shared ScoreVerse Cricket Bat & Ball Loader:
 * - Light theme: Dark (#111111) + Yellow (#FFD400 / #F59E0B)
 * - Dark theme:  Yellow (#FFD400) + Light (#FFFFFF)
 */
const AppLoader = ({ size = 'large', color, style, animating = true, label }) => {
  const { isDark, colors } = useTheme();
  const cycle = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!animating) return;
    cycle.setValue(0);
    const loop = Animated.loop(
      Animated.timing(cycle, {
        toValue: 1,
        duration: 820,
        easing: Easing.linear,
        useNativeDriver: true,
        isInteraction: false,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [animating, cycle]);

  if (!animating) return null;

  const px = typeof size === 'number' ? size : (SIZE_MAP[size] || 54);
  const ballSize = Math.max(6, Math.round(px * 0.24));
  const batW = px;
  const batH = Math.max(8, Math.round(px * 0.36));

  // Theme colors: Light -> Dark + Yellow | Dark -> Yellow + Light
  const yellow = '#FFD400';
  const amber = '#F59E0B';
  const batStroke = color || (isDark ? '#E2E8F0' : '#111111');
  const batFaceFill = isDark ? '#F8FAFC' : '#FFFFFF';
  const batEdgeFill = isDark ? yellow : '#111111';
  const batHandleFill = isDark ? '#1F2937' : '#111111';
  const batGripColor = isDark ? yellow : yellow;
  const ballFill = yellow;
  const ballStroke = color || (isDark ? amber : '#111111');
  const ballSeam = isDark ? '#111111' : '#111111';
  const batDividerStroke = isDark ? '#0F172A' : '#111111';

  // Ball vertical bounce: top (0) -> impact on bat (0.5) -> top (1.0)
  const travel = Math.round(px * 0.36);
  const ballTranslateY = cycle.interpolate({
    inputRange: [0, 0.25, 0.46, 0.52, 0.75, 1],
    outputRange: [-travel, -travel * 0.42, 0, 1.5, -travel * 0.48, -travel],
  });

  // Subtle squash on impact
  const ballScaleX = cycle.interpolate({
    inputRange: [0, 0.44, 0.5, 0.57, 1],
    outputRange: [1, 0.96, 1.14, 0.98, 1],
  });
  const ballScaleY = cycle.interpolate({
    inputRange: [0, 0.44, 0.5, 0.57, 1],
    outputRange: [1, 1.04, 0.84, 1.02, 1],
  });
  const ballSpin = cycle.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  // Bat recoil tap when ball hits at 0.5
  const batTranslateY = cycle.interpolate({
    inputRange: [0, 0.46, 0.52, 0.66, 1],
    outputRange: [0, 0, Math.max(1.5, px * 0.05), 0, 0],
  });
  const batTilt = cycle.interpolate({
    inputRange: [0, 0.46, 0.53, 0.68, 1],
    outputRange: ['0deg', '0deg', '-3.5deg', '0.5deg', '0deg'],
  });

  return (
    <View style={[{ alignItems: 'center', justifyContent: 'center' }, style]}>
      <View
        style={{
          width: px,
          height: px,
          alignItems: 'center',
          justifyContent: 'flex-end',
          paddingBottom: Math.max(1, Math.round(px * 0.04)),
        }}
      >
        {/* Bouncing Cricket Ball */}
        <Animated.View
          style={{
            position: 'absolute',
            bottom: batH + Math.max(1, Math.round(px * 0.02)),
            left: Math.round(px * 0.29),
            width: ballSize,
            height: ballSize,
            transform: [
              { translateY: ballTranslateY },
              { scaleX: ballScaleX },
              { scaleY: ballScaleY },
              { rotate: ballSpin },
            ],
          }}
        >
          <Svg width={ballSize} height={ballSize} viewBox="0 0 24 24">
            <Circle
              cx="12"
              cy="12"
              r="10"
              fill={ballFill}
              stroke={ballStroke}
              strokeWidth="2.1"
            />
            <Path
              d="M9.5 3.2 C12.8 8.5, 12.8 15.5, 9.5 20.8"
              fill="none"
              stroke={ballSeam}
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <Path
              d="M13.5 3.0 C16.6 8.5, 16.6 15.5, 13.5 21.0"
              fill="none"
              stroke={ballSeam}
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>

        {/* Horizontal Cricket Bat */}
        <Animated.View
          style={{
            width: batW,
            height: batH,
            transform: [
              { translateY: batTranslateY },
              { rotate: batTilt },
            ],
          }}
        >
          <Svg width={batW} height={batH} viewBox="0 0 64 22">
            {/* Bat bottom beveled edge (Dark in light mode, Yellow in dark mode) */}
            <Path
              d="M3 12.5 Q24 18.5 46 13.2 L46 9.5 Q24 12.5 3 10 Z"
              fill={batEdgeFill}
              stroke={batStroke}
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            {/* Bat top face */}
            <Path
              d="M3 10 Q24 12.5 46 9.5 L45.5 7.2 Q24 9.5 3.5 8 Z"
              fill={batFaceFill}
              stroke={batDividerStroke}
              strokeWidth="1.0"
              strokeLinejoin="round"
            />
            {/* Bat collar accent */}
            <Rect
              x="46"
              y="7.6"
              width="2.6"
              height="4.6"
              rx="0.8"
              fill={amber}
            />
            {/* Bat handle */}
            <Path
              d="M49.5 7.5 L62 6.0 L62.4 10.6 L49.5 11.8 Z"
              fill={batHandleFill}
              stroke={batStroke}
              strokeWidth="1.0"
              strokeLinejoin="round"
            />
            {/* Yellow grip stripes on handle */}
            <Path
              d="M52.5 7.3 L53 11.3 M56.5 6.8 L57 10.9"
              stroke={batGripColor}
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </Svg>
        </Animated.View>
      </View>

      {label ? (
        <Text
          style={{
            marginTop: 6,
            fontSize: 12,
            color: colors.textSecondary,
          }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
};

export default AppLoader;
