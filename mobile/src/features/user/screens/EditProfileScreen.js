import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, TextInput, TouchableOpacity, Platform } from 'react-native';
import AppImage from '../../../components/AppImage';
import AppLoader from '../../../components/AppLoader';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { launchImageLibrary } from 'react-native-image-picker';
import { useSelector, useDispatch } from 'react-redux';
import { useTheme, Typography, Spacing, BorderRadius } from '../../../theme/theme';
import api, { getImageUrl } from '../../../api/axios';
import { updateUser } from '../../auth/authSlice';
import { fetchMyPlayer } from '../../player/playerSlice';
import { showCustomAlert } from '../../../components/CustomAlert';
import ImageCropperModal from '../../../components/ImageCropperModal';
import { validateUserName, validateManualGmail, isUnchangedOAuthEmail } from '../../../utils/validators';

const EditProfileScreen = ({ navigation }) => {
  const { user } = useSelector((state) => state.auth);
  const dispatch = useDispatch();
  const insets = useSafeAreaInsets();
  const safeTop = Math.max(insets?.top || 0, Platform.OS === 'ios' ? 44 : 0);
  const { colors, shadows, isDark } = useTheme();

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [photo, setPhoto] = useState(user?.photo ? { uri: getImageUrl(user.photo) } : null);
  const [isLoading, setIsLoading] = useState(false);
  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [tempImageUri, setTempImageUri] = useState('');

  const styles = useMemo(() => createStyles(colors, shadows, isDark), [colors, shadows, isDark]);

  const handlePickImage = async () => {
    const result = await launchImageLibrary({
      mediaType: 'photo',
      quality: 1.0,
    });

    if (result.assets && result.assets.length > 0) {
      const selected = result.assets[0];
      if (selected.fileSize && selected.fileSize > 10 * 1024 * 1024) {
        showCustomAlert('File Too Large', 'Please select an image smaller than 10MB.');
        return;
      }
      setTempImageUri(selected.uri);
      setCropModalVisible(true);
    }
  };

  const nameValidation = useMemo(() => validateUserName(name), [name]);
  const isOAuthUnchanged = useMemo(() => isUnchangedOAuthEmail(email, user), [email, user]);
  const emailValidation = useMemo(
    () => (isOAuthUnchanged ? { valid: true, value: email.trim().toLowerCase() } : validateManualGmail(email)),
    [email, isOAuthUnchanged]
  );

  const handleSave = async () => {
    if (!nameValidation.valid) {
      showCustomAlert('Validation Error', nameValidation.message);
      return;
    }
    if (!emailValidation.valid) {
      showCustomAlert('Validation Error', emailValidation.message);
      return;
    }

    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append('name', nameValidation.value);
      formData.append('email', emailValidation.value);
      
      if (photo && photo.fileName) {
        formData.append('photo', {
          uri: photo.uri,
          type: photo.type || 'image/jpeg',
          name: photo.fileName || 'profile.jpg'
        });
      }

      const res = await api.put('/users/me', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });

      if (res.data.success) {
        dispatch(updateUser(res.data.data));
        dispatch(fetchMyPlayer()); // Sync photo to PlayerProfile & PlayerDetail screens
        showCustomAlert('Success', 'Profile updated successfully!');
        navigation.goBack();
      }
    } catch (e) {
      console.log('Update failed', e.response?.data || e);
      showCustomAlert('Update Failed', e.response?.data?.message || 'Failed to update profile');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: safeTop }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.7}>
          <Icon name="arrow-left" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edit Profile</Text>
        <View style={styles.backBtn} />
      </View>

      <KeyboardAwareScrollView style={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.avatarSection}>
          <TouchableOpacity onPress={handlePickImage} style={styles.avatarWrapper} activeOpacity={0.8}>
            {photo ? (
              <AppImage source={{ uri: photo.uri }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>{name.charAt(0).toUpperCase() || 'U'}</Text>
              </View>
            )}
            <View style={styles.editIconBadge}>
              <Icon name="camera" size={16} color={colors.textOnPrimary} />
            </View>
          </TouchableOpacity>
          <Text style={styles.maxSizeText}>Max 3 MB</Text>
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Full Name</Text>
          <View style={styles.inputContainer}>
            <Icon name="account" size={20} color={colors.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Enter your name"
              placeholderTextColor={colors.textTertiary}
            />
          </View>
          {name.length > 0 && !nameValidation.valid && (
            <Text style={{ color: '#EF4444', fontSize: 11, fontFamily: Typography.fontFamily.medium, marginTop: 4, marginLeft: 4 }}>
              {nameValidation.message}
            </Text>
          )}
        </View>

        <View style={styles.formGroup}>
          <Text style={[styles.label, styles.labelDisabled]}>Phone Number</Text>
          <View style={[styles.inputContainer, styles.inputDisabled]}>
            <Icon name="phone" size={18} color={colors.textTertiary} style={styles.inputIcon} />
            <TextInput
              style={[styles.input, styles.inputTextDisabled]}
              value={user?.mobile || 'Not provided'}
              editable={false}
            />
            <Icon name="lock" size={14} color={colors.textTertiary} style={{ marginRight: 10 }} />
          </View>
          <Text style={[styles.helpText, styles.helpTextDisabled]}>🔒 Cannot be changed after registration.</Text>
        </View>

        <View style={styles.formGroup}>
          <Text style={styles.label}>Email Address</Text>
          <View style={styles.inputContainer}>
            <Icon name="email" size={18} color={colors.textSecondary} style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="Enter your email address"
              placeholderTextColor={colors.textTertiary}
              keyboardType="email-address"
              autoCapitalize="none"
            />
          </View>
          {email.length > 0 && !emailValidation.valid && (
            <Text style={{ color: '#EF4444', fontSize: 11, fontFamily: Typography.fontFamily.medium, marginTop: 4, marginLeft: 4 }}>
              {emailValidation.message}
            </Text>
          )}
        </View>

        <TouchableOpacity 
          style={styles.saveBtn} 
          onPress={handleSave} 
          disabled={isLoading}
          activeOpacity={0.8}
        >
          {isLoading ? (
            <AppLoader color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.saveBtnText}>Save Changes</Text>
          )}
        </TouchableOpacity>
      </KeyboardAwareScrollView>

      <ImageCropperModal
        visible={cropModalVisible}
        imageUri={tempImageUri}
        onClose={() => setCropModalVisible(false)}
        onCrop={(croppedUri) => {
          setPhoto({
            uri: croppedUri,
            fileName: 'profile.jpg',
            type: 'image/jpeg'
          });
          setCropModalVisible(false);
        }}
      />
    </View>
  );
};

const createStyles = (colors, shadows, isDark) => StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: isDark ? colors.surface : colors.background,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    height: 60,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { 
    padding: Spacing.xs, 
    width: 40,
  },
  headerTitle: { 
    color: colors.textPrimary, 
    fontSize: 18, 
    fontFamily: Typography.fontFamily.semiBold,
  },
  content: { 
    padding: Spacing.lg,
  },
  avatarSection: { 
    alignItems: 'center', 
    marginBottom: Spacing.xl,
  },
  avatarWrapper: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: colors.surfaceVariant,
    borderWidth: 2,
    borderColor: colors.primary,
    position: 'relative',
    ...(isDark ? {} : shadows.sm),
  },
  avatar: { 
    width: '100%', 
    height: '100%', 
    borderRadius: 50,
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    borderRadius: 50,
    backgroundColor: colors.surfaceVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { 
    fontSize: 36, 
    color: colors.primary, 
    fontFamily: Typography.fontFamily.bold,
  },
  editIconBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: colors.primary,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.background,
  },
  maxSizeText: { 
    color: colors.textSecondary, 
    fontSize: 12, 
    textAlign: 'center', 
    marginTop: 8,
    fontFamily: Typography.fontFamily.medium,
  },
  formGroup: { 
    marginBottom: Spacing.lg,
  },
  label: { 
    color: colors.textSecondary, 
    fontSize: 13, 
    fontFamily: Typography.fontFamily.medium, 
    marginBottom: Spacing.xs,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.sm,
    ...(isDark ? {} : shadows.sm),
  },
  inputDisabled: {
    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F4F5F7',
    borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
    borderStyle: 'solid',
    borderWidth: 1,
  },
  inputTextDisabled: {
    color: colors.textSecondary,
    opacity: 0.8,
  },
  labelDisabled: {
    color: colors.textSecondary,
  },
  helpTextDisabled: {
    color: colors.textTertiary,
  },
  inputIcon: { 
    marginRight: Spacing.sm,
  },
  input: {
    flex: 1,
    height: 48,
    color: colors.textPrimary,
    fontFamily: Typography.fontFamily.regular,
    fontSize: 15,
  },
  helpText: { 
    color: colors.textTertiary, 
    fontSize: 11, 
    marginTop: Spacing.xs,
    fontFamily: Typography.fontFamily.regular,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    height: 50,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.lg,
    ...(isDark ? {} : shadows.sm),
  },
  saveBtnText: { 
    color: colors.textOnPrimary, 
    fontSize: 16, 
    fontFamily: Typography.fontFamily.bold,
  },
});

export default EditProfileScreen;
