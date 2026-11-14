import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

export interface VideoCardProps {
  title: string;
  shopName?: string | null;
  thumbnailUrl?: string | null;
  /** Formatted playtime label (e.g. "00:32"). Omit when unknown — no badge is shown. */
  duration?: string | null;
  onPress?: () => void;
  width?: number;
}

export function VideoCard({ title, shopName, thumbnailUrl, duration, onPress, width }: VideoCardProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`วิดีโอ ${title}`}
      className="bg-card rounded-card overflow-hidden border border-line"
      style={width ? { width } : undefined}
    >
      <View style={{ width: '100%', aspectRatio: 1 }} className="bg-ink items-center justify-center">
        {thumbnailUrl ? (
          <Image source={{ uri: thumbnailUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        ) : null}
        <View className="absolute inset-0 items-center justify-center">
          <Ionicons name="play-circle" size={36} color="rgba(255,255,255,0.9)" />
        </View>
        {!!duration && (
          <View className="absolute bottom-1.5 right-1.5 bg-ink rounded px-1.5 py-0.5">
            <Text className="text-card text-caption">{duration}</Text>
          </View>
        )}
      </View>
      <View className="p-2.5">
        <Text className="text-small text-ink" numberOfLines={2} style={{ minHeight: 32 }}>
          {title}
        </Text>
        {!!shopName && (
          <Text className="text-caption text-ink-3 mt-0.5" numberOfLines={1}>
            {shopName}
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

export default VideoCard;
