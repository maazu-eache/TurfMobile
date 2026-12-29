import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useSelector } from 'react-redux';
import AppLoader from './AppLoader';
import LinearGradient from 'react-native-linear-gradient';
import Ionicons from 'react-native-vector-icons/Ionicons';
import BadgeGraphic from './BadgeGraphic';
import api from '../api/axios';
import { useTheme, Typography } from '../theme/theme';
import { formatPrice, refreshCurrencyRates } from '../utils/currency';

const PLAN_CONFIG = {
  gold_only: {
    id: 'gold_only',
    shortTitle: 'Gold Badge',
    title: 'Gold Verified Badge',
    subtitle: 'Stand out on every scorecard & leaderboard',
    total: 47,
    baseAmount: 39,
    gstAmount: 7.02,
    feeAmount: 0.98,
    saveAmount: 0,
    showBadgePreview: true,
    ctaLabel: 'Gold Badge',
    perks: [
      'Signature Gold Badge across ScoreVerse',
      'Highlight on leaderboards, squads & match cards',
      'One-time payment — lifetime verified status',
    ],
  },
  fan_list: {
    id: 'fan_list',
    shortTitle: 'Fan List',
    title: 'Fan Support List',
    subtitle: 'Discover everyone backing your game',
    total: 47,
    baseAmount: 39,
    gstAmount: 7.02,
    feeAmount: 0.98,
    saveAmount: 0,
    showBadgePreview: false,
    ctaLabel: 'Fan List',
    perks: [
      'See every supporter’s name & profile',
      'View the exact matches they backed you in',
      'One-time payment — lifetime supporter access',
    ],
  },
  gold_bundle: {
    id: 'gold_bundle',
    shortTitle: 'Gold + Fans',
    title: 'Gold Badge + Fan List',
    subtitle: 'Complete Pro identity & supporter insights',
    total: 83,
    baseAmount: 70,
    gstAmount: 12.6,
    feeAmount: 0.4,
    saveAmount: 11,
    showBadgePreview: true,
    ctaLabel: 'Pro Bundle',
    popular: true,
    perks: [
      'Golden Verified Badge across ScoreVerse',
      'Full Fan Support List with supporter profiles',
    ],
  },
};

const GoldPlanCheckoutCard = ({
  planIds,
  selectedPlan,
  onSelectPlan,
  playerName = 'Maazu Eache',
  loading = false,
  onPay,
}) => {
  const { colors, isDark } = useTheme();
  const userCurrency = useSelector((state) => state.auth?.user?.currency) || 'INR';
  const userCountry = useSelector((state) => state.auth?.user?.country) || 'IN';
  const isInternationalUser = String(userCountry).toUpperCase() !== 'IN' || userCurrency !== 'INR';
  const [intlEnabled, setIntlEnabled] = useState(false);
  const [, setRateTick] = useState(0);

  useEffect(() => {
    let active = true;
    if (isInternationalUser) {
      refreshCurrencyRates().then(() => {
        if (active) setRateTick((t) => t + 1);
      });
      api
        .get('/location/payment-config')
        .then((res) => {
          if (active) setIntlEnabled(Boolean(res?.data?.data?.internationalPaymentsEnabled));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [isInternationalUser]);

  const isPaymentLocked = isInternationalUser && !intlEnabled;

  const activeId = planIds.includes(selectedPlan) ? selectedPlan : planIds[0];
  const plan = PLAN_CONFIG[activeId] || PLAN_CONFIG.gold_only;
  const priceObj = formatPrice(plan.total, userCurrency);
  const dynamicPerks = plan.saveAmount > 0
    ? [...plan.perks, `Save ${formatPrice(plan.saveAmount, userCurrency).display} vs buying separately • Lifetime`]
    : plan.perks;
  const dynamicFeeLine = `${formatPrice(plan.baseAmount, userCurrency).display} + 18% GST (${formatPrice(plan.gstAmount, userCurrency).display}) + ${formatPrice(plan.feeAmount, userCurrency).display} fee`;
  const initial = (playerName || 'S').trim().charAt(0).toUpperCase();

  return (
    <View>
      {planIds.length > 1 && (
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F3F4F6',
            borderRadius: 15,
            padding: 4,
            marginBottom: 14,
            gap: 6,
          }}
        >
          {planIds.map((id) => {
            const tab = PLAN_CONFIG[id];
            if (!tab) return null;
            const active = activeId === id;
            return (
              <TouchableOpacity
                key={id}
                activeOpacity={0.85}
                onPress={() => onSelectPlan(id)}
                style={{
                  flex: 1,
                  paddingVertical: 9,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: active ? colors.primary : 'transparent',
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Text
                    style={{
                      color: active ? '#111111' : colors.textPrimary,
                      fontFamily: active ? Typography.fontFamily.bold : Typography.fontFamily.semiBold,
                      fontSize: 12.5,
                    }}
                  >
                    {tab.shortTitle}
                  </Text>
                  {tab.popular && (
                    <View
                      style={{
                        backgroundColor: active ? '#111111' : '#FFCC00',
                        paddingHorizontal: 5,
                        paddingVertical: 1.5,
                        borderRadius: 4,
                      }}
                    >
                      <Text
                        style={{
                          color: active ? '#FFCC00' : '#111111',
                          fontFamily: Typography.fontFamily.bold,
                          fontSize: 8,
                          letterSpacing: 0.4,
                        }}
                      >
                        POPULAR
                      </Text>
                    </View>
                  )}
                </View>
                <Text
                  style={{
                    color: active ? '#27272A' : colors.textTertiary,
                    fontFamily: active ? Typography.fontFamily.bold : Typography.fontFamily.medium,
                    fontSize: 11,
                    marginTop: 2,
                  }}
                >
                  {formatPrice(tab.total, userCurrency).display} • Lifetime
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View
        style={{
          borderRadius: 18,
          padding: 15,
          backgroundColor: isDark ? '#14120B' : '#FFFDF8',
          borderWidth: 1,
          borderColor: isDark ? 'rgba(245, 158, 11, 0.32)' : 'rgba(245, 158, 11, 0.42)',
          marginBottom: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 15.5 }}>
              {plan.title}
            </Text>
            <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 11.5, marginTop: 2 }}>
              {plan.subtitle}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: isDark ? '#FFCC00' : '#B45309', fontFamily: Typography.fontFamily.bold, fontSize: 21 }}>
              {priceObj.display}
            </Text>
            <Text style={{ color: colors.textTertiary, fontFamily: Typography.fontFamily.medium, fontSize: 10 }}>
              {priceObj.inrNote || 'Incl. GST'}
            </Text>
          </View>
        </View>

        {plan.showBadgePreview && (
          <View
            style={{
              marginTop: 12,
              borderRadius: 12,
              paddingHorizontal: 11,
              paddingVertical: 8.5,
              backgroundColor: isDark ? 'rgba(255, 204, 0, 0.08)' : '#141417',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 204, 0, 0.25)' : '#27272A',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: '#FFCC00',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ color: '#111111', fontFamily: Typography.fontFamily.bold, fontSize: 11.5 }}>
                  {initial}
                </Text>
              </View>
              <Text
                style={{
                  color: '#FFFFFF',
                  fontFamily: Typography.fontFamily.bold,
                  fontSize: 13.5,
                  marginLeft: 8,
                  marginRight: 5,
                  flexShrink: 1,
                }}
                numberOfLines={1}
              >
                {playerName}
              </Text>
              <BadgeGraphic isGold size={15} />
            </View>
            <View
              style={{
                backgroundColor: 'rgba(255, 204, 0, 0.16)',
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 6,
              }}
            >
              <Text style={{ color: '#FFCC00', fontFamily: Typography.fontFamily.bold, fontSize: 9, letterSpacing: 0.5 }}>
                PREVIEW
              </Text>
            </View>
          </View>
        )}

        <View
          style={{
            height: 1,
            backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F3F4F6',
            marginVertical: 12,
          }}
        />

        <View style={{ gap: 7 }}>
          {dynamicPerks.map((perk) => (
            <View key={perk} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="checkmark-circle" size={15} color="#F59E0B" />
              <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 12, flex: 1 }}>
                {perk}
              </Text>
            </View>
          ))}
        </View>

        <View
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: isDark ? 'rgba(255,255,255,0.06)' : '#F3F4F6',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ color: colors.textTertiary, fontFamily: Typography.fontFamily.medium, fontSize: 10.5 }}>
            Breakup
          </Text>
          <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 10.5 }}>
            {dynamicFeeLine}
          </Text>
        </View>
      </View>

      {isPaymentLocked && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 11,
            backgroundColor: isDark ? 'rgba(255,204,0,0.12)' : '#FEF3C7',
            borderWidth: 1,
            borderColor: 'rgba(245,158,11,0.4)',
            marginBottom: 10,
          }}
        >
          <Ionicons name="sparkles" size={16} color={isDark ? '#FFCC00' : '#B45309'} />
          <Text style={{ flex: 1, color: isDark ? '#FDE047' : '#92400E', fontSize: 12, fontFamily: Typography.fontFamily.bold }}>
            Coming soon — get ready to unlock your Pro badge!
          </Text>
        </View>
      )}

      <TouchableOpacity
        activeOpacity={0.86}
        disabled={loading || isPaymentLocked}
        onPress={() => onPay(activeId)}
        style={{ borderRadius: 15, overflow: 'hidden', backgroundColor: isPaymentLocked ? colors.border : '#F59E0B', opacity: isPaymentLocked ? 0.72 : 1 }}
      >
        <LinearGradient
          colors={isPaymentLocked ? ['#94A3B8', '#64748B'] : ['#FDE047', '#F59E0B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{
            paddingVertical: 14,
            paddingHorizontal: 16,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          {loading ? (
            <AppLoader size="small" color="#111111" />
          ) : isPaymentLocked ? (
            <>
              <Ionicons name="lock-closed" size={15} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontFamily: Typography.fontFamily.bold, fontSize: 14.5 }}>
                Coming Soon
              </Text>
            </>
          ) : (
            <>
              <Ionicons name="sparkles" size={16} color="#111111" />
              <Text style={{ color: '#111111', fontFamily: Typography.fontFamily.bold, fontSize: 14.5 }}>
                Unlock {plan.ctaLabel} • {priceObj.display}
              </Text>
            </>
          )}
        </LinearGradient>
      </TouchableOpacity>
    </View>
  );
};

export default GoldPlanCheckoutCard;
