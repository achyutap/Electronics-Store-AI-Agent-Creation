import React from 'react';
import { Image as RNImage } from 'react-native';
import type { ImageStyle, StyleProp } from 'react-native';

type Props = {
  source?: string | null;
  style?: StyleProp<ImageStyle>;
  contentFit?: 'cover' | 'contain';
  transition?: number;
  recyclingKey?: string;
};

/** Remote image (URL string) with cover/contain fitting. */
export function Image({ source, style, contentFit = 'cover' }: Props) {
  if (!source) return null;
  return <RNImage source={{ uri: source }} style={style} resizeMode={contentFit} fadeDuration={200} />;
}
