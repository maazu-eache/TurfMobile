import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Platform,
  Image,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  ScrollView,
  StatusBar
} from 'react-native';
import AppLoader from '../../../components/AppLoader';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useDispatch, useSelector } from 'react-redux';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { appleAuth, AppleButton } from '@invertase/react-native-apple-authentication';
import { loginWithPassword, registerWithPassword, loginWithGoogle, loginWithApple, clearError, setGuestMode, logoutLocal } from '../authSlice';
import Svg, { Path } from 'react-native-svg';
import { useTheme, Typography, Spacing, BorderRadius } from '../../../theme/theme';
import { showCustomAlert } from '../../../components/CustomAlert';
import LocationAutocomplete from '../../../components/LocationAutocomplete';
import NotificationService from '../../../services/NotificationService';
import { reset } from '../../../navigation/navigationRef';
import { validateUserName, validateManualGmail } from '../../../utils/validators';

const GoogleIcon = ({ size = 20 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24">
    <Path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
    />
    <Path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
    />
    <Path
      fill="#FBBC05"
      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
    />
    <Path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
    />
  </Svg>
);

const TECHNICAL_AUTH_ERROR_RE = /\b(token|id[\s_-]?token|identity[\s_-]?token|access[\s_-]?token|refresh[\s_-]?token|jwt|nonce|kid|audience|client[\s_-]?id|developer_error|statuscodes?|econn\w*|syntaxerror|typeerror|axios|getaddrinfo|api error)\b|\bcode[:\s]*\d+\b/i;

const getSafeAuthErrorMessage = (rawError, fallback = 'Unable to sign in right now. Please try again.') => {
  const msg = typeof rawError === 'string' ? rawError : rawError?.message;
  if (!msg || !msg.trim()) return fallback;
  const trimmed = msg.trim();
  if (/network|econn|timeout/i.test(trimmed)) {
    return 'Network connection error. Please check your internet and try again.';
  }
  if (/play services/i.test(trimmed)) {
    return 'Google Play Services is temporarily unavailable on this device.';
  }
  if (TECHNICAL_AUTH_ERROR_RE.test(trimmed)) {
    return fallback;
  }
  return trimmed;
};

const LoginScreen = ({ navigation }) => {
  const { colors, shadows, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, shadows, isDark), [colors, shadows, isDark]);
  const [isLogin, setIsLogin] = useState(true);
  const [registerRole, setRegisterRole] = useState('customer'); // 'customer' or 'owner'

  console.log('🔑 [LoginScreen] RENDERING... isLogin mode:', isLogin);

  useEffect(() => {
    console.log('🔑 [LoginScreen] MOUNTED');
    return () => console.log('🔑 [LoginScreen] UNMOUNTED');
  }, []);

  const navigateByRole = (loggedInUser) => {
    const roles = loggedInUser?.roles || (loggedInUser?.role ? [loggedInUser.role] : []);
    if (roles.includes('admin') || loggedInUser?.role === 'admin') {
      reset('Admin');
    } else if (loggedInUser?.role === 'owner' || (!roles.includes('player') && roles.includes('owner'))) {
      reset('Owner');
    } else {
      reset('Customer');
    }
  };

  const handleSuspendedUser = () => {
    dispatch(logoutLocal());
    dispatch(setGuestMode(true));
    showCustomAlert(
      'Account Suspended',
      'Your account has been suspended by the administrator. You can browse in guest mode.'
    );
    navigation.navigate('Customer');
  };
  
  const [identifier, setIdentifier] = useState(''); // Email or Mobile for Login
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [locationObj, setLocationObj] = useState(null);
  const [focusedInput, setFocusedInput] = useState(null);
  const [activeModal, setActiveModal] = useState(null); // 'terms' | 'privacy' | null
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Google OAuth States
  const [showGoogleSignupModal, setShowGoogleSignupModal] = useState(false);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [googleRole, setGoogleRole] = useState('customer'); // 'customer' or 'owner'
  const [googleIdToken, setGoogleIdToken] = useState('');
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');
  const [googleMobile, setGoogleMobile] = useState('');
  const [googleCity, setGoogleCity] = useState('');
  const [googleLocationObj, setGoogleLocationObj] = useState(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  // Apple OAuth States
  const [showAppleSignupModal, setShowAppleSignupModal] = useState(false);
  const [appleRole, setAppleRole] = useState('customer');
  const [appleIdentityToken, setAppleIdentityToken] = useState('');
  const [appleRawNonce, setAppleRawNonce] = useState('');
  const [appleEmail, setAppleEmail] = useState('');
  const [appleFullName, setAppleFullName] = useState(null);
  const [appleMobile, setAppleMobile] = useState('');
  const [appleCity, setAppleCity] = useState('');
  const [appleLocationObj, setAppleLocationObj] = useState(null);
  const [appleLoading, setAppleLoading] = useState(false);

  const dispatch = useDispatch();
  const { isLoading, error } = useSelector((state) => state.auth);
  const insets = useSafeAreaInsets();

  // Animations
  const heroAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(0)).current;
  const btnScale = useRef(new Animated.Value(1)).current;
  const particles = useRef([...Array(5)].map(() => new Animated.Value(0))).current;
  const pageFade = useRef(new Animated.Value(0)).current;
  const pageSlide = useRef(new Animated.Value(30)).current;
  
  // Segment Sliding
  const segmentSlide = useRef(new Animated.Value(0)).current; // 0 for Player, 1 for Owner

  useEffect(() => {
    Animated.parallel([
      Animated.timing(pageFade, { toValue: 1, duration: 800, useNativeDriver: true }),
      Animated.timing(pageSlide, { toValue: 0, duration: 800, easing: Easing.out(Easing.exp), useNativeDriver: true })
    ]).start();

    Animated.loop(
      Animated.sequence([
        Animated.timing(heroAnim, { toValue: -6, duration: 3000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(heroAnim, { toValue: 0, duration: 3000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    ).start();

    Animated.loop(
      Animated.sequence([
        Animated.timing(rotateAnim, { toValue: 1, duration: 5000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(rotateAnim, { toValue: -1, duration: 10000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(rotateAnim, { toValue: 0, duration: 5000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    ).start();

    particles.forEach((p, i) => {
      Animated.loop(
        Animated.sequence([
          Animated.timing(p, { toValue: 1, duration: 4000 + i * 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          Animated.timing(p, { toValue: 0, duration: 4000 + i * 800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        ])
      ).start();
    });
  }, []);

  useEffect(() => {
    GoogleSignin.configure({
      webClientId: '569117113912-ipv2e2rmqtcijfcm5qf8gml3us9us659.apps.googleusercontent.com', 
      offlineAccess: true,
    });
  }, []);

  useEffect(() => {
    Animated.spring(segmentSlide, {
      toValue: registerRole === 'customer' ? 0 : 1,
      friction: 6,
      tension: 40,
      useNativeDriver: true
    }).start();
  }, [registerRole]);

  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => {
        dispatch(clearError());
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [error, dispatch]);

  const showAuthCancelledAlert = (provider) => {
    showCustomAlert(
      isLogin ? 'Sign-In Cancelled' : 'Sign-Up Cancelled',
      isLogin
        ? `${provider} sign-in was cancelled. You can try again anytime.`
        : `${provider} sign-up was cancelled. You can try again anytime.`
    );
  };

  const handleDismissOAuthSignup = (provider, closeModal) => {
    closeModal(false);
    showCustomAlert(
      'Sign-Up Cancelled',
      `${provider} sign-up was cancelled. Complete your profile whenever you're ready to continue.`
    );
  };

  const handleGoogleSignIn = async () => {
    if (!isLogin && !termsAccepted) {
      showCustomAlert('Terms & Conditions', 'Please accept the Terms of Service and Privacy Policy to register.');
      return;
    }
    try {
      setGoogleLoading(true);
      if (Platform.OS === 'android') {
        await GoogleSignin.hasPlayServices();
      }
      try {
        // Force account picker by signing out first
        await GoogleSignin.signOut();
      } catch (e) {
        // Ignore errors if already signed out
      }
      const userInfo = await GoogleSignin.signIn();
      if (userInfo?.type === 'cancelled') {
        setGoogleLoading(false);
        showAuthCancelledAlert('Google');
        return;
      }
      const idToken = userInfo?.data?.idToken || userInfo?.idToken;

      if (!idToken) {
        showCustomAlert(
          'Sign-In Unavailable',
          'Unable to complete Google sign-in right now. Please try again or use your email and password.'
        );
        setGoogleLoading(false);
        return;
      }

      setGoogleIdToken(idToken);
      const fcmToken = await NotificationService.getFCMToken().catch(() => null);

      const result = await dispatch(loginWithGoogle({
        idToken,
        fcmToken,
        role: isLogin ? undefined : registerRole
      }));

      if (loginWithGoogle.fulfilled.match(result)) {
        const payload = result.payload;
        if (payload?.signUpRequired) {
          setGoogleEmail(payload.email);
          setGoogleName(payload.name);
          setGoogleRole(registerRole || 'customer');
          setShowGoogleSignupModal(true);
        } else if (payload?.user && (payload.user.isSuspended || payload.user.isActive === false || payload.user.isDeactivated || payload.user.isDeleted)) {
          handleSuspendedUser();
        } else if (payload?.user) {
          navigateByRole(payload.user);
        }
      } else {
        const errPayload = String(result.payload || '');
        if (errPayload.toLowerCase().includes('suspended') || errPayload.toLowerCase().includes('deactivated')) {
          handleSuspendedUser();
        } else {
          showCustomAlert('Sign-In Failed', getSafeAuthErrorMessage(result.payload, 'Google sign-in could not be completed. Please try again.'));
        }
      }
    } catch (err) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        showAuthCancelledAlert('Google');
      } else if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        showCustomAlert('Sign-In Unavailable', 'Google Play Services is required to sign in with Google.');
      } else {
        const errMsg = String(err.message || '');
        if (errMsg.toLowerCase().includes('suspended') || errMsg.toLowerCase().includes('deactivated')) {
          handleSuspendedUser();
        } else {
          showCustomAlert('Sign-In Failed', getSafeAuthErrorMessage(err, 'Google sign-in could not be completed. Please try again.'));
        }
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignupSubmit = async () => {
    if (!googleMobile.trim() || googleMobile.trim().length !== 10 || !/^\d+$/.test(googleMobile.trim())) {
      return showCustomAlert('Error', 'Please enter a valid 10-digit phone number');
    }
    if (!googleLocationObj || !googleCity) {
      return showCustomAlert('Error', 'Please select your location');
    }

    setGoogleLoading(true);
    const fcmToken = await NotificationService.getFCMToken().catch(() => null);

    const result = await dispatch(loginWithGoogle({
      idToken: googleIdToken,
      mobile: googleMobile.trim(),
      city: googleCity,
      locationObj: googleLocationObj,
      state: googleLocationObj?.state || '',
      fcmToken,
      role: googleRole
    }));

    setGoogleLoading(false);

    if (loginWithGoogle.fulfilled.match(result)) {
      setShowGoogleSignupModal(false);
      const payload = result.payload;
      if (payload?.user && (payload.user.isSuspended || payload.user.isActive === false || payload.user.isDeactivated || payload.user.isDeleted)) {
        handleSuspendedUser();
      } else if (payload?.user) {
        navigateByRole(payload.user);
      }
    } else {
      const errPayload = String(result.payload || '');
      if (errPayload.toLowerCase().includes('suspended') || errPayload.toLowerCase().includes('deactivated')) {
        setShowGoogleSignupModal(false);
        handleSuspendedUser();
      } else {
        showCustomAlert('Sign-Up Failed', getSafeAuthErrorMessage(result.payload, 'Unable to complete registration. Please try again.'));
      }
    }
  };

  const handleAppleSignIn = async () => {
    if (!isLogin && !termsAccepted) {
      showCustomAlert('Terms & Conditions', 'Please accept the Terms of Service and Privacy Policy to register.');
      return;
    }
    if (Platform.OS !== 'ios') {
      showCustomAlert('Not Supported', 'Sign in with Apple is only supported on iOS devices.');
      return;
    }
    try {
      setAppleLoading(true);
      const rawNonce = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
      
      console.log('🍎 [RN AppleAuth] Triggering appleAuth.performRequest...');
      const appleAuthRequestResponse = await appleAuth.performRequest({
        requestedOperation: appleAuth.Operation.LOGIN,
        requestedScopes: [appleAuth.Scope.EMAIL, appleAuth.Scope.FULL_NAME],
        nonce: rawNonce,
      });

      console.log('🍎 [RN AppleAuth] performRequest response:', JSON.stringify(appleAuthRequestResponse, null, 2));

      const { identityToken, fullName, email } = appleAuthRequestResponse;

      if (!identityToken) {
        console.error('❌ 🍎 [RN AppleAuth] No identityToken returned in response');
        showCustomAlert('Sign-In Unavailable', 'Unable to complete Apple sign-in right now. Please try again.');
        setAppleLoading(false);
        return;
      }

      setAppleIdentityToken(identityToken);
      setAppleRawNonce(rawNonce);
      if (fullName) setAppleFullName(fullName);
      if (email) setAppleEmail(email);

      const fcmToken = await NotificationService.getFCMToken().catch(() => null);

      console.log('🍎 [RN AppleAuth] Dispatching loginWithApple to backend API...');
      const result = await dispatch(loginWithApple({
        identityToken,
        rawNonce,
        fullName,
        email,
        fcmToken,
        role: isLogin ? undefined : registerRole
      }));

      console.log('🍎 [RN AppleAuth] loginWithApple result:', result);

      if (loginWithApple.fulfilled.match(result)) {
        const payload = result.payload;
        if (payload?.signUpRequired) {
          if (payload.email) setAppleEmail(payload.email);
          if (payload.name) setAppleFullName(payload.name);
          setAppleRole(registerRole || 'customer');
          setShowAppleSignupModal(true);
        } else if (payload?.user && (payload.user.isSuspended || payload.user.isActive === false || payload.user.isDeactivated || payload.user.isDeleted)) {
          handleSuspendedUser();
        } else if (payload?.user) {
          navigateByRole(payload.user);
        }
      } else {
        const errPayload = String(result.payload || '');
        if (errPayload.toLowerCase().includes('suspended') || errPayload.toLowerCase().includes('deactivated')) {
          handleSuspendedUser();
        } else {
          showCustomAlert('Sign-In Failed', getSafeAuthErrorMessage(result.payload, 'Apple sign-in could not be completed. Please try again.'));
        }
      }
    } catch (err) {
      const errCode = String(err?.code || '');
      const errMsg = String(err?.message || '');
      
      const isCanceled = 
        errCode === '1001' || 
        errCode === 'ERR_REQUEST_CANCELED' || 
        err?.code === appleAuth.Error.CANCELED ||
        errMsg.includes('1001') ||
        errMsg.toLowerCase().includes('canceled') ||
        errMsg.toLowerCase().includes('cancelled');

      if (isCanceled) {
        showAuthCancelledAlert('Apple');
      } else {
        console.warn('⚠️ [AppleAuth] Sign-In error:', err);
        showCustomAlert('Sign-In Failed', getSafeAuthErrorMessage(err, 'Unable to sign in with Apple right now. Please try again.'));
      }
    } finally {
      setAppleLoading(false);
    }
  };

  const handleAppleSignupSubmit = async () => {
    if (!appleMobile.trim() || appleMobile.trim().length !== 10 || !/^\d+$/.test(appleMobile.trim())) {
      return showCustomAlert('Error', 'Please enter a valid 10-digit phone number');
    }
    if (!appleLocationObj || !appleCity) {
      return showCustomAlert('Error', 'Please select your location');
    }

    setAppleLoading(true);
    const fcmToken = await NotificationService.getFCMToken().catch(() => null);

    const result = await dispatch(loginWithApple({
      identityToken: appleIdentityToken,
      rawNonce: appleRawNonce,
      fullName: appleFullName,
      email: appleEmail,
      mobile: appleMobile.trim(),
      city: appleCity,
      locationObj: appleLocationObj,
      state: appleLocationObj?.state || '',
      fcmToken,
      role: appleRole
    }));

    setAppleLoading(false);

    if (loginWithApple.fulfilled.match(result)) {
      setShowAppleSignupModal(false);
      const payload = result.payload;
      if (payload?.user && (payload.user.isSuspended || payload.user.isActive === false || payload.user.isDeactivated || payload.user.isDeleted)) {
        handleSuspendedUser();
      } else if (payload?.user) {
        navigateByRole(payload.user);
      }
    } else {
      const errPayload = String(result.payload || '');
      if (errPayload.toLowerCase().includes('suspended') || errPayload.toLowerCase().includes('deactivated')) {
        setShowAppleSignupModal(false);
        handleSuspendedUser();
      } else {
        showCustomAlert('Sign-Up Failed', getSafeAuthErrorMessage(result.payload, 'Unable to complete registration. Please try again.'));
      }
    }
  };

  const handleSubmit = async () => {
    Keyboard.dismiss();
    dispatch(clearError());
    
    // Fetch FCM token if available
    const fcmToken = await NotificationService.getFCMToken().catch(() => null);

    if (isLogin) {
      if (!identifier.trim()) return showCustomAlert('Error', 'Please enter your email or phone number');
      if (!password) return showCustomAlert('Error', 'Please enter your password');

      const result = await dispatch(loginWithPassword({
        identifier: identifier.trim().toLowerCase(),
        password: password.trim(),
        fcmToken
      }));
      if (loginWithPassword.fulfilled.match(result)) {
        const payload = result.payload;
        if (payload?.user && (payload.user.isSuspended || payload.user.isActive === false || payload.user.isDeactivated || payload.user.isDeleted)) {
          handleSuspendedUser();
        } else if (payload?.user) {
          navigateByRole(payload.user);
        }
      } else if (loginWithPassword.rejected.match(result)) {
        const errPayload = String(result.payload || '');
        if (errPayload.toLowerCase().includes('suspended') || errPayload.toLowerCase().includes('deactivated')) {
          handleSuspendedUser();
        } else {
          showCustomAlert('Sign-In Failed', getSafeAuthErrorMessage(result.payload, 'Unable to sign in. Please check your credentials and try again.'));
        }
      }
    } else {
      if (!termsAccepted) return showCustomAlert('Terms & Conditions', 'Please accept the Terms of Service and Privacy Policy to register.');
      const nameCheck = validateUserName(name);
      if (!nameCheck.valid) return showCustomAlert('Validation Error', nameCheck.message);
      const emailCheck = validateManualGmail(email);
      if (!emailCheck.valid) return showCustomAlert('Validation Error', emailCheck.message);
      if (!mobile.trim() || mobile.trim().length !== 10 || !/^\d+$/.test(mobile.trim())) {
        return showCustomAlert('Error', 'Please enter a valid 10-digit phone number');
      }
      if (!locationObj || !city) return showCustomAlert('Error', 'Please select your location');
      if (!password.trim()) return showCustomAlert('Error', 'Please enter a password');
      if (password.trim() !== confirmPassword.trim()) return showCustomAlert('Error', 'Passwords do not match');

      const result = await dispatch(registerWithPassword({
        email: emailCheck.value,
        name: nameCheck.value,
        mobile: mobile.trim(),
        password: password.trim(),
        role: registerRole,
        city,
        locationObj,
        state: locationObj?.state || '',
        fcmToken
      }));

      if (registerWithPassword.fulfilled.match(result)) {
        const payload = result.payload;
        if (payload?.user) {
          navigateByRole(payload.user);
        }
      } else if (registerWithPassword.rejected.match(result)) {
        showCustomAlert('Sign-Up Failed', getSafeAuthErrorMessage(result.payload, 'Unable to complete registration. Please try again.'));
      }
    }
  };

  const animateBtnPressIn = () => Animated.spring(btnScale, { toValue: 0.96, useNativeDriver: true }).start();
  const animateBtnPressOut = () => Animated.spring(btnScale, { toValue: 1, friction: 3, tension: 40, useNativeDriver: true }).start();

  const renderInput = (id, icon, placeholder, value, setValue, options = {}) => {
    const isFocused = focusedInput === id;
    const isPasswordField = id === 'password';
    const isConfirmPasswordField = id === 'confirmPassword';
    const isPasswordType = isPasswordField || isConfirmPasswordField;
    
    let secureTextEntry = false;
    if (isPasswordField) secureTextEntry = !showPassword;
    if (isConfirmPasswordField) secureTextEntry = !showConfirmPassword;

    return (
      <View style={[styles.inputContainer, isFocused && styles.inputFocused]}>
        <Icon 
          name={icon} 
          size={22} 
          color={isFocused ? (isDark ? '#FFD400' : colors.primaryDark) : colors.textTertiary} 
          style={styles.inputIcon} 
        />
        <TextInput
          style={styles.input}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          value={value}
          onChangeText={setValue}
          onFocus={() => setFocusedInput(id)}
          onBlur={() => setFocusedInput(null)}
          selectionColor={colors.primary}
          secureTextEntry={isPasswordType ? secureTextEntry : false}
          {...options}
        />
        {isPasswordType && (
          <TouchableOpacity 
            onPress={() => isPasswordField ? setShowPassword(!showPassword) : setShowConfirmPassword(!showConfirmPassword)} 
            style={styles.eyeIcon}
            activeOpacity={0.7}
          >
            <Icon name={secureTextEntry ? "eye-outline" : "eye-off-outline"} size={22} color={colors.textTertiary} />
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <View style={styles.radialGlow} pointerEvents="none" />

      {particles.map((p, i) => {
         const angle = (i * Math.PI * 2) / particles.length;
         return (
           <Animated.View key={i} pointerEvents="none" style={[
             styles.particle,
             { 
               transform: [
                 { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(angle) * 40] }) },
                 { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(angle) * 60] }) },
                 { scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.4] }) }
               ],
               opacity: p.interpolate({ inputRange: [0, 1], outputRange: [0.2, 0] })
             }
           ]} />
         );
      })}

      <KeyboardAwareScrollView 
        style={{ flex: 1 }}
        enableOnAndroid={true} 
        enableAutomaticScroll={true}
        enableResetScrollToCoords={false}
        extraScrollHeight={Platform.OS === 'android' ? 60 : 30} 
        extraHeight={100}
        keyboardShouldPersistTaps="handled" 
        nestedScrollEnabled={true}
        showsVerticalScrollIndicator={false}
        bounces={true}
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + 16, paddingBottom: 140 }]}
      >
        <Animated.View style={{ opacity: pageFade, transform: [{ translateY: pageSlide }], width: '100%' }}>
          
          <View style={[styles.topBar, { justifyContent: 'space-between' }]}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
              <Icon name="chevron-left" size={28} color={colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity 
              onPress={() => {
                dispatch(setGuestMode(true));
                reset('Customer');
              }} 
              style={styles.skipBtn} 
              activeOpacity={0.7}
            >
              <Text style={styles.skipBtnText}>Browse as Guest</Text>
              <Icon name="chevron-right" size={16} color={isDark ? '#FFD400' : colors.primaryDark} />
            </TouchableOpacity>
          </View>

          {isLogin && (
            <View style={styles.heroContainer}>
              <Animated.View style={[styles.icon3DWrapper, { 
                transform: [
                  { translateY: heroAnim },
                  { rotateZ: rotateAnim.interpolate({ inputRange: [-1, 1], outputRange: ['-4deg', '4deg'] }) }
                ] 
              }]}>
                <View style={styles.logoGlass}>
                  <Image source={require('../../../../SportVerse.png')} style={styles.logoImage} resizeMode="contain" />
                </View>
              </Animated.View>
            </View>
          )}

          <View style={[styles.headerTextContainer, !isLogin && { marginBottom: 12, marginTop: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
            <View>
              {isLogin && <Text style={styles.title}>SCORE<Text style={styles.titleYellow}>VERSE</Text></Text>}
              {!isLogin && (
                <TouchableOpacity 
                  style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 2 }}
                  onPress={() => setShowRoleModal(true)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.title, { fontSize: 22 }]}>Registering as </Text>
                  <View style={{ backgroundColor: 'rgba(255,212,0,0.15)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, marginLeft: 4, borderWidth: 1, borderColor: '#FFD400', flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{ color: '#FFD400', fontFamily: Typography.fontFamily.bold, fontSize: 10, textTransform: 'uppercase', marginRight: 2 }}>
                      {registerRole === 'owner' ? 'Turf Owner' : 'Player'}
                    </Text>
                    <Icon name="chevron-down" size={12} color="#FFD400" />
                  </View>
                </TouchableOpacity>
              )}
              <Text style={[styles.subtitle, !isLogin && { fontSize: 13, marginTop: 4, textAlign: 'left' }]}>
                {isLogin ? 'Log in to your account' : 'Please fill in the details below'}
              </Text>
            </View>
            {!isLogin && (
              <TouchableOpacity onPress={() => setShowRoleModal(true)}>
                 <Text style={{ color: '#FFD400', fontFamily: Typography.fontFamily.semiBold, fontSize: 13, textDecorationLine: 'underline' }}>
                   Change Role
                 </Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.authCard}>

            {/* Top Auth Tab Switcher */}
            <View style={styles.tabSwitcher}>
              <TouchableOpacity
                style={[styles.tabBtn, isLogin && styles.tabBtnActive]}
                onPress={() => {
                  setIsLogin(true);
                  dispatch(clearError());
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, isLogin && styles.tabBtnTextActive]}>Log In</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.tabBtn, !isLogin && styles.tabBtnActive]}
                onPress={() => {
                  setShowRoleModal(true);
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, !isLogin && styles.tabBtnTextActive]}>Sign Up</Text>
              </TouchableOpacity>
            </View>

            {/* If Sign Up: Show Apple & Google Sign-Up at the TOP */}
            {!isLogin && (
              <>
                {Platform.OS === 'ios' && (
                  <View style={{ marginBottom: 12 }}>
                    <AppleButton
                      buttonStyle={isDark ? AppleButton.Style.WHITE : AppleButton.Style.BLACK}
                      buttonType={AppleButton.Type.SIGN_IN}
                      style={styles.appleBtn}
                      onPress={handleAppleSignIn}
                    />
                  </View>
                )}

                <TouchableOpacity 
                  style={[styles.googleBtn, { marginBottom: 16 }, (googleLoading || appleLoading) && styles.googleBtnDisabled]}
                  onPress={handleGoogleSignIn}
                  disabled={googleLoading || appleLoading || isLoading}
                  activeOpacity={0.85}
                >
                  {googleLoading ? (
                    <AppLoader color="#FFFFFF" size="small" />
                  ) : (
                    <View style={styles.googleContent}>
                      <View style={styles.googleIconBadge}>
                        <GoogleIcon size={20} />
                      </View>
                      <Text style={styles.googleBtnText}>Register with Google</Text>
                    </View>
                  )}
                </TouchableOpacity>

                <View style={[styles.dividerContainer, { marginTop: 4, marginBottom: 16 }]}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR SIGN UP WITH EMAIL</Text>
                  <View style={styles.dividerLine} />
                </View>
              </>
            )}

            {isLogin ? (
              <>
                {renderInput('identifier', 'account-outline', 'Email or Mobile Number', identifier, setIdentifier, { autoCapitalize: 'none', autoCorrect: false })}
                <View style={{ height: 12 }} />
                {renderInput('password', 'lock-outline', 'Password', password, setPassword)}
              </>
            ) : (
              <>
                {renderInput('name', 'account-outline', 'Full Name', name, setName, { autoCapitalize: 'words' })}
                {name.length > 0 && !validateUserName(name).valid && (
                  <Text style={{ color: '#EF4444', fontSize: 11, fontFamily: Typography.fontFamily.medium, marginTop: 4, marginLeft: 4 }}>
                    {validateUserName(name).message}
                  </Text>
                )}
                <View style={{ height: 8 }} />
                {renderInput('email', 'email-outline', 'Gmail Address (e.g. name@gmail.com)', email, setEmail, { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false })}
                {email.length > 0 && !validateManualGmail(email).valid && (
                  <Text style={{ color: '#EF4444', fontSize: 11, fontFamily: Typography.fontFamily.medium, marginTop: 4, marginLeft: 4 }}>
                    {validateManualGmail(email).message}
                  </Text>
                )}
                <View style={{ height: 8 }} />
                {renderInput('phone', 'phone-outline', 'Phone Number', mobile, setMobile, { keyboardType: 'phone-pad', maxLength: 10 })}
                <View style={{ height: 8 }} />
                
                <View style={[styles.inputContainer, { zIndex: 1000 }]}>
                  {/* <Icon name="map-marker-outline" size={22} color="rgba(255,255,255,0.4)" style={styles.inputIcon} /> */}
                  <LocationAutocomplete
                    value={city}
                    onChangeText={setCity}
                    onSelectLocation={(loc) => {
                      setCity(loc ? loc.name : '');
                      setLocationObj(loc ? { name: loc.name, latitude: loc.latitude, longitude: loc.longitude, state: loc.state } : null);
                    }}
                    placeholder="Search your city/location"
                    variant="none"
                    style={styles.input}
                  />
                </View>
                <View style={{ height: 8 }} />
                
                {renderInput('password', 'lock-outline', 'Password', password, setPassword)}
                <View style={{ height: 8 }} />
                {renderInput('confirmPassword', 'lock-check-outline', 'Confirm Password', confirmPassword, setConfirmPassword)}
                <View style={{ height: 12 }} />
                
                <TouchableOpacity 
                  style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }} 
                  onPress={() => setTermsAccepted(!termsAccepted)}
                  activeOpacity={0.8}
                >
                  <View style={{
                    width: 20, height: 20, borderRadius: 4, 
                    borderWidth: 1, 
                    borderColor: termsAccepted ? (isDark ? '#FFD400' : colors.primaryDark) : (isDark ? 'rgba(255,255,255,0.4)' : colors.border), 
                    backgroundColor: termsAccepted ? colors.primary : 'transparent', 
                    justifyContent: 'center', alignItems: 'center', marginRight: 10 
                  }}>
                    {termsAccepted && <Icon name="check" size={14} color="#000000" />}
                  </View>
                  <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, flex: 1, lineHeight: 18 }}>
                    I agree to the <Text style={{ color: isDark ? '#FFD400' : colors.primaryDark, fontFamily: Typography.fontFamily.semiBold, textDecorationLine: 'underline' }} onPress={() => setActiveModal('terms')}>Terms of Service</Text> and <Text style={{ color: isDark ? '#FFD400' : colors.primaryDark, fontFamily: Typography.fontFamily.semiBold, textDecorationLine: 'underline' }} onPress={() => setActiveModal('privacy')}>Privacy Policy</Text>
                  </Text>
                </TouchableOpacity>
              </>
            )}

            {isLogin && (
              <TouchableOpacity 
                style={styles.forgotBtn}
                onPress={() => navigation.navigate('ForgotPassword')}
              >
                <Text style={styles.forgotBtnText}>Forgot Password?</Text>
              </TouchableOpacity>
            )}

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Animated.View style={{ transform: [{ scale: btnScale }], marginTop: 24 }}>
              <TouchableOpacity 
                style={[styles.verifyBtn, isLoading && styles.verifyBtnDisabled]}
                activeOpacity={1}
                onPressIn={animateBtnPressIn}
                onPressOut={animateBtnPressOut}
                onPress={handleSubmit}
                disabled={isLoading}
              >
                {isLoading ? (
                  <AppLoader color="#000" size="small" />
                ) : (
                  <>
                    <Text style={styles.verifyBtnText}>{isLogin ? 'Log In' : 'Sign Up'}</Text>
                    <Icon name="arrow-right" size={24} color="#000" style={{ marginLeft: 8 }} />
                  </>
                )}
              </TouchableOpacity>
            </Animated.View>

            {/* If Log In: Show Apple & Google Login at the BOTTOM */}
            {isLogin && (
              <>
                {/* Divider */}
                <View style={styles.dividerContainer}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>OR SIGN IN WITH</Text>
                  <View style={styles.dividerLine} />
                </View>

                {Platform.OS === 'ios' && (
                  <View style={{ marginBottom: 12 }}>
                    <AppleButton
                      buttonStyle={isDark ? AppleButton.Style.WHITE : AppleButton.Style.BLACK}
                      buttonType={AppleButton.Type.SIGN_IN}
                      style={styles.appleBtn}
                      onPress={handleAppleSignIn}
                    />
                  </View>
                )}

                {/* Google Login Button */}
                <TouchableOpacity 
                  style={[styles.googleBtn, (googleLoading || appleLoading) && styles.googleBtnDisabled]}
                  onPress={handleGoogleSignIn}
                  disabled={googleLoading || appleLoading || isLoading}
                  activeOpacity={0.85}
                >
                  {googleLoading ? (
                    <AppLoader color="#FFFFFF" size="small" />
                  ) : (
                    <View style={styles.googleContent}>
                      <View style={styles.googleIconBadge}>
                        <GoogleIcon size={20} />
                      </View>
                      <Text style={styles.googleBtnText}>Continue with Google</Text>
                    </View>
                  )}
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity 
              style={styles.toggleButton} 
              onPress={() => {
                if (isLogin) {
                  setShowRoleModal(true);
                } else {
                  setIsLogin(true);
                  dispatch(clearError());
                }
              }}
              disabled={isLoading}
              activeOpacity={0.7}
            >
              <Text style={styles.toggleText}>
                {isLogin ? "Don't have an account? " : "Already have an account? "}
                <Text style={styles.toggleTextYellow}>{isLogin ? "Sign Up" : "Log In"}</Text>
              </Text>
            </TouchableOpacity>

          </View>

          {isLogin && (
            <View style={[styles.termsFooter, { marginBottom: Platform.OS === 'android' ? 80 : Math.max(insets.bottom + 40, 60) }]}>
              <Text style={styles.termsText}>By continuing, you agree to our</Text>
              <View style={styles.termsLinkContainer}>
                <TouchableOpacity onPress={() => setActiveModal('terms')} activeOpacity={0.7} hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}>
                  <Text style={styles.termsLink}>Terms of Service</Text>
                </TouchableOpacity>
                <Text style={styles.termsText}> and </Text>
                <TouchableOpacity onPress={() => setActiveModal('privacy')} activeOpacity={0.7} hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}>
                  <Text style={styles.termsLink}>Privacy Policy</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

        </Animated.View>
      </KeyboardAwareScrollView>

      {/* Terms & Privacy Modal */}
      <Modal visible={!!activeModal} animationType="fade" transparent={true} onRequestClose={() => setActiveModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {activeModal === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
              </Text>
              <TouchableOpacity onPress={() => setActiveModal(null)} style={styles.modalCloseBtn}>
                <Icon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={styles.modalScroll}>
              {activeModal === 'terms' ? (
                <View>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 13, marginBottom: 16 }}>Last Updated: March 2026</Text>
                  
                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>1. Acceptance of Terms</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>Welcome to ScoreVerse. By downloading, accessing, or using our mobile application, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use the application.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>2. Turf Bookings & Cancellations</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>ScoreVerse facilitates slot bookings for sports turfs and arenas. All bookings are final once confirmed. Cancellation and refund policies are managed according to specific venue rules and platform wallet credit guidelines.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>3. User Conduct & Sportsmanship</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>Players and team managers must maintain sportsmanship on and off the field. Harassment, abuse, or fraudulent tournament registrations will result in immediate account suspension and blacklisting.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>4. Limitation of Liability</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>ScoreVerse acts as a digital venue and tournament management facilitator and is not liable for personal injuries sustained on sports turfs or direct disputes between venue owners and players.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>5. Contact Us</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>For questions regarding these Terms of Service, contact our support team at supportatscoreverse@gmail.com.</Text>
                </View>
              ) : (
                <View>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.medium, fontSize: 13, marginBottom: 16 }}>Last Updated: March 2026</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>1. Information We Collect</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>We collect information you provide directly to us, such as your name, email address, phone number, profile pictures, and player/team statistics. We also collect precise location data (to display nearby sports turfs and arenas) and access camera/photo library (to scan QR codes and upload team avatars).</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>2. How We Use Information</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>We use the collected information to facilitate turf slot bookings, manage tournament registrations, display live cricket scorecards, authenticate users, process payments, and deliver push notifications about booking statuses and match updates.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>3. Third-Party Services</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>We do not sell your personal data. We share necessary data with trusted service providers who assist in operating the platform, including secure payment gateways (Razorpay), authentication services (Google Sign-In), and push notification infrastructure (Firebase).</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>4. Data Security</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>We implement industry-standard technical and organizational security measures to protect your personal information against unauthorized access, alteration, disclosure, or destruction.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>5. Account & Data Deletion (Your Rights)</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>You have the right to request the permanent deletion of your account and associated personal data at any time. You can delete your account directly inside the app by going to Profile Settings - Delete Account, or by emailing our privacy team at supportatscoreverse@gmail.com. Upon deletion, your personal details, wallet records, and profile statistics are permanently removed.</Text>

                  <Text style={{ color: colors.textPrimary, fontFamily: Typography.fontFamily.bold, fontSize: 16, marginBottom: 6 }}>6. Contact Us</Text>
                  <Text style={{ color: colors.textSecondary, fontFamily: Typography.fontFamily.regular, fontSize: 14, lineHeight: 22, marginBottom: 16 }}>If you have any questions, concerns, or inquiries regarding this Privacy Policy, please contact us at supportatscoreverse@gmail.com.</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Role Selection Modal on Sign Up */}
      <Modal 
        visible={showRoleModal} 
        animationType="fade" 
        transparent={true} 
        onRequestClose={() => setShowRoleModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContainer, { maxWidth: 420 }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Select Account Type</Text>
                <Text style={[styles.subtitle, { fontSize: 13, marginTop: 4, textAlign: 'left' }]}>
                  Choose how you want to use ScoreVerse
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowRoleModal(false)} style={styles.modalCloseBtn}>
                <Icon name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <View style={{ padding: 20, gap: 14 }}>
              {/* Player Option Card */}
              <TouchableOpacity
                style={[
                  styles.roleOptionCard,
                  registerRole === 'customer' && styles.roleOptionCardSelected,
                ]}
                onPress={() => {
                  setRegisterRole('customer');
                  setGoogleRole('customer');
                  setIsLogin(false);
                  setShowRoleModal(false);
                  dispatch(clearError());
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.roleIconBox, registerRole === 'customer' && styles.roleIconBoxSelected]}>
                  <Icon name="cricket" size={26} color={registerRole === 'customer' ? '#000' : '#FFD400'} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={[styles.roleCardTitle, registerRole === 'customer' && { color: isDark ? '#FFD400' : colors.primaryDark }]}>
                      Player
                    </Text>
                    <View style={styles.roleBadgePopular}>
                      <Text style={styles.roleBadgePopularText}>POPULAR</Text>
                    </View>
                  </View>
                  <Text style={styles.roleCardDesc}>
                    Book turf slots, track live match stats, manage tournaments & join teams.
                  </Text>
                </View>
                <Icon 
                  name={registerRole === 'customer' ? "check-circle" : "chevron-right"} 
                  size={24} 
                  color={registerRole === 'customer' ? (isDark ? '#FFD400' : colors.primaryDark) : colors.textTertiary} 
                />
              </TouchableOpacity>

              {/* Turf Owner Option Card */}
              <TouchableOpacity
                style={[
                  styles.roleOptionCard,
                  registerRole === 'owner' && styles.roleOptionCardSelected,
                ]}
                onPress={() => {
                  setRegisterRole('owner');
                  setGoogleRole('owner');
                  setIsLogin(false);
                  setShowRoleModal(false);
                  dispatch(clearError());
                }}
                activeOpacity={0.8}
              >
                <View style={[styles.roleIconBox, registerRole === 'owner' && styles.roleIconBoxSelected]}>
                  <Icon name="stadium" size={26} color={registerRole === 'owner' ? '#000' : '#FFD400'} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.roleCardTitle, registerRole === 'owner' && { color: isDark ? '#FFD400' : colors.primaryDark }]}>
                    Turf Owner
                  </Text>
                  <Text style={styles.roleCardDesc}>
                    List and manage turf grounds, slot pricing, analytics & booking manager.
                  </Text>
                </View>
                <Icon 
                  name={registerRole === 'owner' ? "check-circle" : "chevron-right"} 
                  size={24} 
                  color={registerRole === 'owner' ? (isDark ? '#FFD400' : colors.primaryDark) : colors.textTertiary} 
                />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Google Complete Profile Modal */}
      <Modal visible={showGoogleSignupModal} animationType="slide" transparent={true} onRequestClose={() => handleDismissOAuthSignup('Google', setShowGoogleSignupModal)}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalContainer, { maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Complete Profile</Text>
              <TouchableOpacity onPress={() => handleDismissOAuthSignup('Google', setShowGoogleSignupModal)} style={styles.modalCloseBtn}>
                <Icon name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <KeyboardAwareScrollView 
              contentContainerStyle={styles.modalScroll}
              enableOnAndroid={true}
              extraScrollHeight={Platform.OS === 'ios' ? 40 : 20}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalContent}>
                We authenticated your Google account. Please choose your account type and enter your mobile number and city to finalize registration.
              </Text>
              
              <View style={styles.googleProfileCard}>
                <Text style={styles.googleProfileName}>{googleName}</Text>
                <Text style={styles.googleProfileEmail}>{googleEmail}</Text>
              </View>

              {/* Google Account Type Selection */}
              <Text style={styles.googleInputLabel}>Account Type</Text>
              <View style={styles.googleRoleContainer}>
                <TouchableOpacity
                  style={[
                    styles.googleRoleCard,
                    googleRole === 'customer' && styles.googleRoleCardActive
                  ]}
                  onPress={() => setGoogleRole('customer')}
                  activeOpacity={0.8}
                >
                  <View style={[styles.googleRoleIconCircle, googleRole === 'customer' && styles.googleRoleIconCircleActive]}>
                    <Icon name="cricket" size={20} color={googleRole === 'customer' ? '#000' : '#FFD400'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.googleRoleTitle, googleRole === 'customer' && { color: '#FFD400' }]}>
                      Player
                    </Text>
                    <Text style={styles.googleRoleDesc}>Book & play matches</Text>
                  </View>
                  {googleRole === 'customer' && (
                    <Icon name="check-circle" size={20} color="#FFD400" />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.googleRoleCard,
                    googleRole === 'owner' && styles.googleRoleCardActive
                  ]}
                  onPress={() => setGoogleRole('owner')}
                  activeOpacity={0.8}
                >
                  <View style={[styles.googleRoleIconCircle, googleRole === 'owner' && styles.googleRoleIconCircleActive]}>
                    <Icon name="stadium" size={20} color={googleRole === 'owner' ? '#000' : '#FFD400'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.googleRoleTitle, googleRole === 'owner' && { color: '#FFD400' }]}>
                      Turf Owner
                    </Text>
                    <Text style={styles.googleRoleDesc}>List & manage turf</Text>
                  </View>
                  {googleRole === 'owner' && (
                    <Icon name="check-circle" size={20} color="#FFD400" />
                  )}
                </TouchableOpacity>
              </View>

              <View style={{ height: 16 }} />

              <Text style={styles.googleInputLabel}>Mobile Number</Text>
              <View style={styles.inputContainer}>
                <Icon name="phone-outline" size={22} color={colors.textTertiary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="10-digit mobile number..."
                  placeholderTextColor={colors.textTertiary}
                  value={googleMobile}
                  onChangeText={(val) => setGoogleMobile(val.replace(/\D/g, ''))}
                  keyboardType="phone-pad"
                  maxLength={10}
                  selectionColor="#FFD400"
                />
              </View>
              
              <View style={{ height: 16 }} />

              <Text style={styles.googleInputLabel}>Select City</Text>
              <View style={[styles.inputContainer, { zIndex: 1000 }]}>
                <LocationAutocomplete
                  value={googleCity}
                  onChangeText={setGoogleCity}
                  onSelectLocation={(loc) => {
                    setGoogleCity(loc ? loc.name : '');
                    setGoogleLocationObj(loc ? { name: loc.name, latitude: loc.latitude, longitude: loc.longitude, state: loc.state } : null);
                  }}
                  placeholder="Search city location..."
                  variant="none"
                  style={styles.input}
                />
              </View>

              <View style={{ height: 24 }} />

              <TouchableOpacity 
                style={[styles.verifyBtn, googleLoading && styles.verifyBtnDisabled]}
                onPress={handleGoogleSignupSubmit}
                disabled={googleLoading}
              >
                {googleLoading ? (
                  <AppLoader color="#000" size="small" />
                ) : (
                  <Text style={styles.verifyBtnText}>Save & Log In</Text>
                )}
              </TouchableOpacity>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Apple Complete Profile Modal */}
      <Modal visible={showAppleSignupModal} animationType="slide" transparent={true} onRequestClose={() => handleDismissOAuthSignup('Apple', setShowAppleSignupModal)}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalContainer, { maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Complete Profile</Text>
              <TouchableOpacity onPress={() => handleDismissOAuthSignup('Apple', setShowAppleSignupModal)} style={styles.modalCloseBtn}>
                <Icon name="close" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <KeyboardAwareScrollView 
              contentContainerStyle={styles.modalScroll}
              enableOnAndroid={true}
              extraScrollHeight={Platform.OS === 'ios' ? 40 : 20}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalContent}>
                We authenticated your Apple ID. Please choose your account type and enter your mobile number and city to finalize registration.
              </Text>
              
              {appleEmail ? (
                <View style={styles.googleProfileCard}>
                  <Text style={styles.googleProfileEmail}>{appleEmail}</Text>
                </View>
              ) : null}

              {/* Apple Account Type Selection */}
              <Text style={styles.googleInputLabel}>Account Type</Text>
              <View style={styles.googleRoleContainer}>
                <TouchableOpacity
                  style={[
                    styles.googleRoleCard,
                    appleRole === 'customer' && styles.googleRoleCardActive
                  ]}
                  onPress={() => setAppleRole('customer')}
                  activeOpacity={0.8}
                >
                  <View style={[styles.googleRoleIconCircle, appleRole === 'customer' && styles.googleRoleIconCircleActive]}>
                    <Icon name="cricket" size={20} color={appleRole === 'customer' ? '#000' : '#FFD400'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.googleRoleTitle, appleRole === 'customer' && { color: '#FFD400' }]}>
                      Player
                    </Text>
                    <Text style={styles.googleRoleDesc}>Book & play matches</Text>
                  </View>
                  {appleRole === 'customer' && (
                    <Icon name="check-circle" size={20} color="#FFD400" />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.googleRoleCard,
                    appleRole === 'owner' && styles.googleRoleCardActive
                  ]}
                  onPress={() => setAppleRole('owner')}
                  activeOpacity={0.8}
                >
                  <View style={[styles.googleRoleIconCircle, appleRole === 'owner' && styles.googleRoleIconCircleActive]}>
                    <Icon name="stadium" size={20} color={appleRole === 'owner' ? '#000' : '#FFD400'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.googleRoleTitle, appleRole === 'owner' && { color: '#FFD400' }]}>
                      Turf Owner
                    </Text>
                    <Text style={styles.googleRoleDesc}>List & manage turf</Text>
                  </View>
                  {appleRole === 'owner' && (
                    <Icon name="check-circle" size={20} color="#FFD400" />
                  )}
                </TouchableOpacity>
              </View>

              <View style={{ height: 16 }} />

              <Text style={styles.googleInputLabel}>Mobile Number</Text>
              <View style={styles.inputContainer}>
                <Icon name="phone-outline" size={22} color={colors.textTertiary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  placeholder="10-digit mobile number..."
                  placeholderTextColor={colors.textTertiary}
                  value={appleMobile}
                  onChangeText={(val) => setAppleMobile(val.replace(/\D/g, ''))}
                  keyboardType="phone-pad"
                  maxLength={10}
                  selectionColor="#FFD400"
                />
              </View>
              
              <View style={{ height: 16 }} />

              <Text style={styles.googleInputLabel}>Select City</Text>
              <View style={[styles.inputContainer, { zIndex: 1000 }]}>
                <LocationAutocomplete
                  value={appleCity}
                  onChangeText={setAppleCity}
                  onSelectLocation={(loc) => {
                    setAppleCity(loc ? loc.name : '');
                    setAppleLocationObj(loc ? { name: loc.name, latitude: loc.latitude, longitude: loc.longitude, state: loc.state } : null);
                  }}
                  placeholder="Search city location..."
                  variant="none"
                  style={styles.input}
                />
              </View>

              <View style={{ height: 24 }} />

              <TouchableOpacity 
                style={[styles.verifyBtn, appleLoading && styles.verifyBtnDisabled]}
                onPress={handleAppleSignupSubmit}
                disabled={appleLoading}
              >
                {appleLoading ? (
                  <AppLoader color="#000" size="small" />
                ) : (
                  <Text style={styles.verifyBtnText}>Save & Log In</Text>
                )}
              </TouchableOpacity>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

    </View>
  );
};

const createStyles = (colors, shadows, isDark) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  radialGlow: {
    position: 'absolute', top: '15%', left: '10%', right: '10%', height: 350,
    backgroundColor: '#FFD400', borderRadius: 200, opacity: 0.06, filter: 'blur(80px)',
  },
  particle: {
    position: 'absolute', width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255, 212, 0, 0.5)', blurRadius: 8,
  },
  scrollContent: { flexGrow: 1, paddingHorizontal: 24, paddingBottom: 40 },
  
  topBar: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  backBtn: { 
    width: 44, height: 44, borderRadius: 22, 
    backgroundColor: isDark ? colors.surface : colors.surfaceVariant, 
    justifyContent: 'center', alignItems: 'center', 
    borderWidth: 1, borderColor: colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isDark ? 0.3 : 0.06, shadowRadius: 4, elevation: 2,
  },
  skipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: isDark ? 'rgba(255, 212, 0, 0.12)' : 'rgba(0, 0, 0, 0.05)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 212, 0, 0.3)' : colors.border,
  },
  skipBtnText: {
    fontSize: 13,
    fontFamily: Typography.fontFamily.semiBold,
    color: isDark ? '#FFD400' : colors.primaryDark,
    marginRight: 4,
  },
  
  heroContainer: { alignItems: 'center', justifyContent: 'center', height: 120, marginBottom: 20, position: 'relative' },
  icon3DWrapper: {
    shadowColor: '#FFD400', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.2, shadowRadius: 25, elevation: 10,
  },
  logoGlass: {
    width: 90, height: 90, borderRadius: 28, 
    backgroundColor: isDark ? 'rgba(23, 23, 23, 0.9)' : '#121212', 
    borderWidth: 1.5, borderColor: isDark ? colors.border : '#2B2B2B',
    justifyContent: 'center', alignItems: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 15, elevation: 8,
  },
  logoImage: { width: 68, height: 68, borderRadius: 20 },

  headerTextContainer: { alignItems: 'center', marginBottom: 36 },
  title: { fontSize: 38, fontFamily: Typography.fontFamily.extraBold, fontWeight: '900', color: colors.textPrimary, letterSpacing: 0.5 },
  titleYellow: { color: '#FFD400', fontFamily: Typography.fontFamily.extraBold, fontWeight: '900' },
  subtitle: { fontSize: 16, fontFamily: Typography.fontFamily.medium, color: colors.textSecondary, textAlign: 'center', marginTop: 8 },

  authCard: { 
    backgroundColor: colors.surface, 
    ...(isDark ? {} : shadows.md),
    borderRadius: 32,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 15 },
    shadowOpacity: isDark ? 0.4 : 0.08,
    shadowRadius: 20,
    elevation: 5,
  },

  tabSwitcher: {
    flexDirection: 'row',
    backgroundColor: isDark ? 'rgba(0, 0, 0, 0.4)' : colors.surfaceVariant,
    borderRadius: 14,
    padding: 4,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
  },
  tabBtnActive: {
    backgroundColor: '#FFD400',
    shadowColor: '#FFD400',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  tabBtnText: {
    fontFamily: Typography.fontFamily.semiBold,
    color: isDark ? 'rgba(255, 255, 255, 0.6)' : colors.textSecondary,
    fontSize: 14,
  },
  tabBtnTextActive: {
    color: '#000000',
    fontFamily: Typography.fontFamily.bold,
  },

  segmentContainer: {
    flexDirection: 'row', 
    backgroundColor: isDark ? 'rgba(0,0,0,0.4)' : colors.surfaceVariant, 
    borderRadius: 22, height: 44, padding: 4, marginBottom: 24,
    borderWidth: 1, borderColor: colors.border, position: 'relative'
  },
  segmentHighlight: {
    position: 'absolute', top: 4, left: 4, bottom: 4, width: '48%', backgroundColor: '#FFD400', borderRadius: 18,
    shadowColor: '#FFD400', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4,
  },
  segmentTab: { flex: 1, justifyContent: 'center', alignItems: 'center', zIndex: 2 },
  segmentText: { fontFamily: Typography.fontFamily.semiBold, color: isDark ? '#FFFFFF' : colors.textSecondary, fontSize: 14, opacity: 0.8 },
  segmentTextActive: { color: '#000000', opacity: 1, fontFamily: Typography.fontFamily.bold },

  inputContainer: {
    flexDirection: 'row', alignItems: 'center', height: 52, borderRadius: 14,
    backgroundColor: isDark ? 'rgba(0, 0, 0, 0.4)' : colors.surfaceVariant,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.1)' : colors.border,
    paddingHorizontal: 16,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 1,
  },
  inputFocused: {
    borderColor: colors.primary,
    backgroundColor: isDark ? 'rgba(26, 26, 26, 0.8)' : colors.background,
    shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 4,
  },
  inputIcon: { marginRight: 12 },
  eyeIcon: { padding: 4 },
  input: {
    flex: 1, color: colors.textPrimary, fontFamily: Typography.fontFamily.medium, fontSize: 15, paddingVertical: Platform.OS === 'ios' ? 16 : 12,
  },

  forgotBtn: { alignSelf: 'flex-end', marginTop: 12 },
  forgotBtnText: { color: isDark ? '#FFD400' : colors.primaryDark, fontFamily: Typography.fontFamily.medium, fontSize: 14 },

  error: { color: colors.error, fontFamily: Typography.fontFamily.medium, fontSize: 13, marginTop: 12, textAlign: 'center' },

  verifyBtn: {
    height: 52, borderRadius: 14, backgroundColor: isDark ? '#FFD400' : (colors.primary || '#FFD400'), justifyContent: 'center', alignItems: 'center', flexDirection: 'row',
    shadowColor: isDark ? '#FFD400' : (colors.primary || '#FFD400'), shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 15, elevation: 8,
  },
  verifyBtnDisabled: { opacity: 0.75, shadowOpacity: 0, elevation: 0 },
  verifyBtnText: { fontSize: 18, fontFamily: Typography.fontFamily.bold, color: '#000000' },

  toggleButton: { marginTop: 24, alignItems: 'center' },
  toggleText: { fontSize: 14, fontFamily: Typography.fontFamily.medium, color: colors.textSecondary },
  toggleTextYellow: { fontFamily: Typography.fontFamily.bold, color: isDark ? '#FFD400' : colors.primaryDark },

  termsFooter: { marginTop: 40, alignItems: 'center' },
  termsText: { textAlign: 'center', fontSize: 13, color: colors.textTertiary, fontFamily: Typography.fontFamily.regular },
  termsLinkContainer: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  termsLink: { color: isDark ? '#FFD400' : colors.primaryDark, fontSize: 13, fontFamily: Typography.fontFamily.medium },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContainer: { width: '100%', maxHeight: '80%', backgroundColor: colors.surface, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderColor: colors.border },
  modalTitle: { fontSize: 20, fontFamily: Typography.fontFamily.bold, color: colors.textPrimary },
  modalCloseBtn: { padding: 8, backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : colors.surfaceVariant, borderRadius: 20 },
  modalScroll: { padding: 24, paddingBottom: 60 },
  modalContent: { fontSize: 14, fontFamily: Typography.fontFamily.regular, color: colors.textSecondary, lineHeight: 24 },

  dividerContainer: { flexDirection: 'row', alignItems: 'center', marginVertical: 18 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.textTertiary, paddingHorizontal: 12, fontSize: 13, fontFamily: Typography.fontFamily.semiBold },

  appleBtn: {
    height: 52,
    width: '100%',
    borderRadius: 14,
  },
  googleBtn: {
    height: 50,
    borderRadius: 6,
    backgroundColor: '#1A73E8',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#1A73E8',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  googleBtnDisabled: { opacity: 0.6 },
  googleContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  googleIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  googleBtnText: {
    fontSize: 15,
    fontFamily: Typography.fontFamily.semiBold,
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },

  googleProfileCard: {
    backgroundColor: isDark ? 'rgba(255,255,255,0.02)' : colors.surfaceVariant, 
    padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border,
    marginBottom: 20, marginTop: 10,
  },
  googleProfileName: { color: colors.textPrimary, fontSize: 15, fontFamily: Typography.fontFamily.bold },
  googleProfileEmail: { color: colors.textSecondary, fontSize: 12, fontFamily: Typography.fontFamily.regular, marginTop: 2 },
  googleInputLabel: { color: colors.textPrimary, fontSize: 13, fontFamily: Typography.fontFamily.semiBold, marginBottom: 8, marginLeft: 4 },

  /* Role Selection Modal & Cards */
  roleOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.surfaceVariant,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1.5,
    borderColor: colors.border,
    gap: 14,
  },
  roleOptionCardSelected: {
    borderColor: colors.primary,
    backgroundColor: isDark ? 'rgba(255,212,0,0.08)' : '#FFFBEA',
  },
  roleIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(255,212,0,0.12)' : '#FFF8E1',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,212,0,0.2)',
  },
  roleIconBoxSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  roleCardTitle: {
    fontSize: 16,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
  },
  roleCardDesc: {
    fontSize: 12,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textSecondary,
    marginTop: 3,
    lineHeight: 16,
  },
  roleBadgePopular: {
    backgroundColor: isDark ? 'rgba(255,212,0,0.2)' : '#FFF8E1',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 8,
    borderWidth: 0.5,
    borderColor: isDark ? '#FFD400' : colors.primaryDark,
  },
  roleBadgePopularText: {
    color: isDark ? '#FFD400' : colors.primaryDark,
    fontSize: 9,
    fontFamily: Typography.fontFamily.bold,
    letterSpacing: 0.5,
  },

  /* Google Role Selector */
  googleRoleContainer: {
    gap: 10,
    marginBottom: 4,
  },
  googleRoleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.surfaceVariant,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    gap: 12,
  },
  googleRoleCardActive: {
    borderColor: colors.primary,
    backgroundColor: isDark ? 'rgba(255,212,0,0.08)' : '#FFFBEA',
  },
  googleRoleIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: isDark ? 'rgba(255,212,0,0.12)' : '#FFF8E1',
    justifyContent: 'center',
    alignItems: 'center',
  },
  googleRoleIconCircleActive: {
    backgroundColor: colors.primary,
  },
  googleRoleTitle: {
    fontSize: 14,
    fontFamily: Typography.fontFamily.bold,
    color: colors.textPrimary,
  },
  googleRoleDesc: {
    fontSize: 11,
    fontFamily: Typography.fontFamily.regular,
    color: colors.textSecondary,
    marginTop: 1,
  },
});

export default LoginScreen;
