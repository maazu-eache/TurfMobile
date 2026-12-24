import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import FastImage from 'react-native-fast-image';

const RESIZE_MODE_MAP = {
  cover: FastImage.resizeMode.cover,
  contain: FastImage.resizeMode.contain,
  stretch: FastImage.resizeMode.stretch,
  center: FastImage.resizeMode.center,
};

/**
 * Drop-in Image wrapper that routes remote HTTP/HTTPS images through FastImage
 * (Glide on Android) for automatic bitmap downsampling, memory caching, and disk caching.
 */
const AppImage = ({ source, style, resizeMode, ...rest }) => {
  const isNetworkUri =
    source &&
    typeof source === 'object' &&
    typeof source.uri === 'string' &&
    (source.uri.startsWith('http://') || source.uri.startsWith('https://'));

  if (source && typeof source === 'object' && 'uri' in source && !source.uri) {
    return <View style={style} />;
  }

  if (isNetworkUri) {
    const flatStyle = StyleSheet.flatten(style);
    const modeKey = resizeMode || flatStyle?.resizeMode || 'cover';
    const mappedResizeMode = RESIZE_MODE_MAP[modeKey] || FastImage.resizeMode.cover;

    return (
      <FastImage
        source={{
          uri: source.uri,
          priority: FastImage.priority.normal,
          cache: FastImage.cacheControl.immutable,
        }}
        style={style}
        resizeMode={mappedResizeMode}
        {...rest}
      />
    );
  }

  return <Image source={source} style={style} resizeMode={resizeMode} {...rest} />;
};

export default AppImage;
