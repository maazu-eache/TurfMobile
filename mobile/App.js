import React, { useEffect } from 'react';
import { StatusBar, Linking, View, Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { PaperProvider } from 'react-native-paper';
import messaging from '@react-native-firebase/messaging';

import { store, persistor } from './src/store';
import RootNavigator from './src/navigation/RootNavigator';
import { ThemeProvider, useTheme } from './src/theme/theme';
import {
  navigationRef, navigate, setPendingDeepLink,
  navigateToDeepLink, checkAndExecutePendingDeepLink
} from './src/navigation/navigationRef';
import NotificationService from './src/services/NotificationService';
import CustomAlert, { customAlertRef } from './src/components/CustomAlert';
import UpdateModal, { updateModalRef } from './src/components/UpdateModal';
import UpdateService from './src/services/UpdateService';

const linking = {
  prefixes: [
    'scoreverse://',
    'roughturf://',
    'https://scoreverse.in',
    'https://www.scoreverse.in',
    'http://scoreverse.in',
    'http://www.scoreverse.in',
  ],

  async getInitialURL() {
    try {
      const url = await Linking.getInitialURL();
      console.log('🔗 [Linking] Cold-start URL from Linking.getInitialURL():', url);

      if (url) {
        setPendingDeepLink(url);
        return url;
      }

      const message = await NotificationService.getInitialNotification();
      console.log('🔔 [Linking] Cold-start notification payload:', message?.data);

      if (message?.data) {
        let notifUrl = null;
        if (message.data.url) {
          notifUrl = message.data.url;
        } else if (message.data.matchId) {
          notifUrl = `https://www.scoreverse.in/match/${message.data.matchId}`;
        } else if (message.data.playerId) {
          notifUrl = `https://www.scoreverse.in/player/${message.data.playerId}`;
        } else if (message.data.turfId) {
          notifUrl = `https://www.scoreverse.in/turf/${message.data.turfId}`;
        } else if (message.data.tournamentId) {
          notifUrl = `https://www.scoreverse.in/tournament/${message.data.tournamentId}`;
        } else if (message.data.teamId) {
          notifUrl = `https://www.scoreverse.in/team/${message.data.teamId}`;
        } else if (message.data.type) {
          notifUrl = `https://www.scoreverse.in/notifications`;
        }
        if (notifUrl) {
          setPendingDeepLink(notifUrl);
          return notifUrl;
        }
      }
    } catch (e) {
      console.log('Linking getInitialURL error:', e);
    }

    return null;
  },

  subscribe(listener) {
    const onReceiveURL = ({ url }) => {
      console.log('🔗 [Linking] Warm/Foreground URL received:', url);
      listener(url);
      navigateToDeepLink(url);
    };

    const linkingSubscription = Linking.addEventListener('url', onReceiveURL);

    const unsubscribeNotification =
      NotificationService.onNotificationOpenedApp(message => {
        if (!message?.data) return;
        console.log('🔔 [Linking] Notification opened app:', message.data);

        let notifUrl = null;
        if (message.data.url) {
          notifUrl = message.data.url;
        } else if (message.data.matchId) {
          notifUrl = `https://www.scoreverse.in/match/${message.data.matchId}`;
        } else if (message.data.playerId) {
          notifUrl = `https://www.scoreverse.in/player/${message.data.playerId}`;
        } else if (message.data.turfId) {
          notifUrl = `https://www.scoreverse.in/turf/${message.data.turfId}`;
        } else if (message.data.tournamentId) {
          notifUrl = `https://www.scoreverse.in/tournament/${message.data.tournamentId}`;
        } else if (message.data.teamId) {
          notifUrl = `https://www.scoreverse.in/team/${message.data.teamId}`;
        } else if (message.data.type) {
          notifUrl = `https://www.scoreverse.in/notifications`;
        }
        if (notifUrl) {
          listener(notifUrl);
          navigateToDeepLink(notifUrl);
        }
      });

    return () => {
      linkingSubscription.remove();
      unsubscribeNotification?.();
    };
  },

  config: {
    screens: {
      Customer: {
        initialRouteName: 'Home',
        screens: {
          Home: {
            initialRouteName: 'HomeMain',
            screens: {
              TurfDetail: 'turf/:id',
              PlayerDetail: 'player/:id',
              TeamDetail: 'team/:id',
              Notifications: 'notifications',
            },
          },
          'My Cricket': {
            initialRouteName: 'MyCricketMain',
            screens: {
              MatchSummary: 'match/:id',
              TournamentDetail: 'tournament/:id',
              AuctionRegistration: 'tournament/:tournamentId/register',
            },
          },
        },
      },
      Auth: {
        initialRouteName: 'Onboarding',
        screens: {
          Onboarding: 'onboarding',
          Login: 'login',
        },
      },
    },
  },
};

class ErrorBoundary extends React.Component {
  state = { hasError: false, error: null, errorInfo: null };
  static getDerivedStateFromError(error) {
    console.error('💥 [ErrorBoundary] getDerivedStateFromError:', error);
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('💥 [ErrorBoundary] CAUGHT ERROR:', error, errorInfo);
  }
  render() {
    console.log('🛡️ [ErrorBoundary] RENDERING children, hasError:', this.state.hasError);
    if (this.state.hasError) {
      return (
        <View style={{ flex: 1, backgroundColor: '#1A0000', justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <Text style={{ color: '#FF5555', fontSize: 20, fontWeight: 'bold', marginBottom: 12 }}>Rendering Error</Text>
          <Text style={{ color: '#FFFFFF', fontSize: 14, textAlign: 'center' }}>{this.state.error?.toString()}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const ThemedAppContent = () => {
  console.log('🚀 [App] ThemedAppContent STARTING...');
  const themeContext = useTheme();
  console.log('🚀 [App] useTheme() returned:', !!themeContext);
  const { theme, isDark } = themeContext;
  console.log('🚀 [App] ThemedAppContent RENDERING... isDark:', isDark);

  const syncStatusBar = (routeName) => {
    const lightContentRoutes = new Set(['PlayerDetail', 'PlayerProfile']);
    const barStyle = lightContentRoutes.has(routeName)
      ? 'light-content'
      : (isDark ? 'light-content' : 'dark-content');
    StatusBar.setBarStyle(barStyle, true);
    if (StatusBar.setTranslucent) StatusBar.setTranslucent(true);
    if (StatusBar.setBackgroundColor) StatusBar.setBackgroundColor('transparent', true);
  };

  useEffect(() => {
    const currentRoute = navigationRef.isReady() ? navigationRef.getCurrentRoute() : null;
    syncStatusBar(currentRoute?.name);
  }, [isDark]);

  return (
    <PaperProvider theme={theme}>
      <NavigationContainer
        linking={linking}
        ref={navigationRef}
        theme={theme}
        onReady={() => {
          const currentRoute = navigationRef.getCurrentRoute();
          syncStatusBar(currentRoute?.name);
          const rootState = navigationRef.getRootState();
          console.log('🧭 [Navigation] NavigationContainer is READY!');
          console.log('🧭 [Navigation] Current Active Route:', currentRoute?.name);
          console.log('🧭 [Navigation] Current Active Params:', JSON.stringify(currentRoute?.params));
          console.log('🧭 [Navigation] Full Resolved State Tree:', JSON.stringify(rootState));
          checkAndExecutePendingDeepLink();
        }}
        onStateChange={(state) => {
          const currentRoute = navigationRef.getCurrentRoute();
          syncStatusBar(currentRoute?.name);
          console.log('🧭 [Navigation] Navigation state changed -> Active Route:', currentRoute?.name, 'Params:', JSON.stringify(currentRoute?.params));
        }}
      >
        <StatusBar
          barStyle={isDark ? 'light-content' : 'dark-content'}
          backgroundColor="transparent"
          translucent
        />
        <RootNavigator />
        <CustomAlert ref={customAlertRef} />
        <UpdateModal ref={updateModalRef} />
      </NavigationContainer>
    </PaperProvider>
  );
};

const App = () => {
  const [rehydrated, setRehydrated] = React.useState(persistor.getState().bootstrapped);

  console.log('⚡ [App] ROOT APP COMPONENT RENDERING... persistor bootstrapped:', persistor.getState().bootstrapped, 'local rehydrated:', rehydrated);

  useEffect(() => {
    const checkBootstrapped = () => {
      const state = persistor.getState();
      console.log('💾 [Persistor State Update]:', state);
      if (state.bootstrapped) {
        setRehydrated(true);
      }
    };

    const unsubscribe = persistor.subscribe(checkBootstrapped);
    checkBootstrapped();

    // Safety timeout: force rehydration after 1.5s so screen is NEVER stuck blank
    const safetyTimer = setTimeout(() => {
      console.log('⏰ [Safety Timeout] Forcing rehydrated=true to unblock render');
      setRehydrated(true);
    }, 1500);

    try {
      NotificationService.requestUserPermission();
      const unsubNotify = NotificationService.listenToForegroundMessages();
      UpdateService.init();

      return () => {
        unsubscribe?.();
        clearTimeout(safetyTimer);
        unsubNotify?.();
        UpdateService.destroy();
      };
    } catch (err) {
      console.log('App initialization error:', err.message);
      return () => {
        unsubscribe?.();
        clearTimeout(safetyTimer);
        UpdateService.destroy();
      };
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Provider store={store}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics} style={{ flex: 1 }}>
          <ThemeProvider>
            <ThemedAppContent />
          </ThemeProvider>
        </SafeAreaProvider>
      </Provider>
    </GestureHandlerRootView>
  );
};

export default App;
