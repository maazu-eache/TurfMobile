import { AppState, Platform } from 'react-native';
import api from '../api/axios';
import { showUpdateModal } from '../components/UpdateModal';
import pkg from '../../package.json';

const CURRENT_APP_VERSION = pkg.version || '1.34';

const isVersionOlder = (current, latest) => {
  if (!current || !latest) return false;
  const c = String(current).split('.').map(Number);
  const l = String(latest).split('.').map(Number);
  for (let i = 0; i < Math.max(c.length, l.length); i++) {
    if ((c[i] || 0) < (l[i] || 0)) return true;
    if ((c[i] || 0) > (l[i] || 0)) return false;
  }
  return false;
};

class UpdateService {
  constructor() {
    this.appStateSubscription = null;
    this.isChecking = false;
  }

  init() {
    // 1. Check immediately on launch (after app mounts)
    setTimeout(() => {
      this.checkUpdates();
    }, 1200);

    // 2. Also check whenever app returns from background
    this.appStateSubscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        this.checkUpdates();
      }
    });
  }

  destroy() {
    this.appStateSubscription?.remove();
  }

  async checkUpdates() {
    if (this.isChecking) return;
    this.isChecking = true;

    try {
      // ── 1. Check Admin Dashboard Settings via /admin/public-settings ──────
      let adminSettings = null;
      try {
        const res = await api.get('/admin/public-settings', { timeout: 4000 });
        adminSettings = res.data?.data || res.data;
      } catch (err) {
        console.log('⚠️ [UpdateService] Could not fetch public-settings:', err.message);
      }

      if (adminSettings) {
        const latestVersion = Platform.OS === 'ios'
          ? adminSettings.latestIOSVersion
          : adminSettings.latestAndroidVersion;

        const storeUrl = Platform.OS === 'ios'
          ? (adminSettings.iosStoreUrl || 'https://apps.apple.com/app/id6478901234')
          : (adminSettings.androidStoreUrl || 'https://play.google.com/store/apps/details?id=com.scoreverse.sports');

        const isForced = !!adminSettings.forceUpdateRequired;

        // If current app version is older than admin dashboard version
        if (latestVersion && isVersionOlder(CURRENT_APP_VERSION, latestVersion)) {
          console.log(`🚀 [UpdateService] Version update needed: Current (${CURRENT_APP_VERSION}) < Latest (${latestVersion}) | Forced: ${isForced}`);
          showUpdateModal({
            isForced,
            title: isForced ? 'Mandatory Update Required' : 'New Version Available',
            message: isForced
              ? `ScoreVerse v${latestVersion} is required to continue using the app. Please update to proceed.`
              : `A new version (v${latestVersion}) of ScoreVerse is available with performance improvements and bug fixes.`,
            version: `v${latestVersion}`,
            updateType: 'store',
            storeUrl,
          });
          this.isChecking = false;
          return;
        }
      }

      // ── 2. Check EAS OTA Updates (expo-updates) ───────────────────────────
      let Updates = null;
      try {
        Updates = require('expo-updates');
      } catch (_) {
        // expo-updates not linked or not installed yet
      }

      if (Updates && Updates.isEnabled && !__DEV__) {
        console.log('🔄 [UpdateService] Checking for EAS OTA updates...');
        const update = await Updates.checkForUpdateAsync();

        if (update.isAvailable) {
          console.log('✨ [UpdateService] New EAS update found! Manifest:', update.manifest);

          const manifestExtra = update.manifest?.extra?.expoClient?.extra || update.manifest?.extra || {};
          const manifestMetadata = update.manifest?.metadata || {};

          const isForced =
            manifestExtra.isForced === true ||
            manifestMetadata.isForced === 'true';

          const releaseNotes =
            manifestExtra.message ||
            manifestMetadata.message ||
            'A new update is available with performance improvements and bug fixes.';

          showUpdateModal({
            isForced,
            title: isForced ? 'Mandatory Update' : 'New Update Available',
            message: releaseNotes,
            updateType: 'ota',
            onPerformUpdate: async (onProgress) => {
              if (onProgress) onProgress('Downloading update bundle...');
              await Updates.fetchUpdateAsync();
              if (onProgress) onProgress('Applying updates...');
              await Updates.reloadAsync();
            }
          });
        }
      }
    } catch (err) {
      console.log('⚠️ [UpdateService] Update check failed:', err.message);
    } finally {
      this.isChecking = false;
    }
  }
}

const updateService = new UpdateService();
export default updateService;
