import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import YoutubePlayer from 'react-native-youtube-iframe';
import { VIDEOS } from './index';

import { colors } from '../../../theme/tokens';
import { ScreenHeader } from '../../../components/ui';
const SCREEN_WIDTH = Dimensions.get('window').width;

export default function VideoPlayerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string;
    title: string;
    channel: string;
    views: string;
    duration: string;
    category: string;
  }>();

  const [playing, setPlaying] = useState(true);
  const [liked, setLiked] = useState(false);

  const onStateChange = useCallback((state: string) => {
    if (state === 'ended') setPlaying(false);
  }, []);

  // วิดีโอที่เกี่ยวข้อง (ยกเว้นวิดีโอที่กำลังดูอยู่)
  const related = VIDEOS.filter((v) => v.id !== params.id);

  return (
    <View className="flex-1 bg-white">
      {/* ─── Top bar ─── */}
      <ScreenHeader title={params.title} variant="plain" />

      <ScrollView showsVerticalScrollIndicator={false} className="flex-1 bg-white">
        {/* ─── YouTube Player ─── */}
        <View className="bg-black">
          <YoutubePlayer
            height={Math.round(SCREEN_WIDTH * 9 / 16)}
            play={playing}
            videoId={params.id}
            onChangeState={onStateChange}
          />
        </View>

        {/* ─── Video Info ─── */}
        <View className="px-4 pt-3 pb-3 border-b border-line">
          <View className="bg-brand-soft self-start rounded-full px-3 py-0.5 mb-2">
            <Text className="font-kanit text-brand text-small">{params.category}</Text>
          </View>
          <Text className="font-kanit-medium text-ink text-title leading-6">
            {params.title}
          </Text>

          {/* Channel */}
          <View className="flex-row items-center mt-3">
            <View className="mr-3">
              <Ionicons name="leaf-outline" size={14} color={colors.card} />
            </View>
            <View className="flex-1">
              <Text className="font-kanit-medium text-ink-2 text-body">{params.channel}</Text>
            </View>
          </View>

          {/* Action buttons */}
          <View className="flex-row mt-3 border-t border-line pt-3" style={{ gap: 24 }}>
            <TouchableOpacity
              onPress={() => setLiked((l) => !l)}
              className="flex-row items-center"
            >
              <Ionicons
                name={liked ? 'thumbs-up' : 'thumbs-up-outline'}
                size={18}
                color={liked ? colors.brand : colors.ink4}
              />
              <Text
                className={`font-kanit text-small ml-2 ${liked ? 'text-brand' : 'text-ink-3'}`}
              >
                ถูกใจ
              </Text>
            </TouchableOpacity>
            <TouchableOpacity className="flex-row items-center">
              <Ionicons name="share-outline" size={16} color={colors.ink4} />
              <Text className="font-kanit text-ink-3 text-small ml-2">แชร์</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPlaying((p) => !p)}
              className="flex-row items-center"
            >
              <Ionicons
                name={playing ? 'pause' : 'play'}
                size={16}
                color={colors.ink4}
              />
              <Text className="font-kanit text-ink-3 text-small ml-2">
                {playing ? 'หยุดชั่วคราว' : 'เล่น'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── Related Videos ─── */}
        <View className="px-4 pt-4">
          <Text className="font-kanit-medium text-ink-2 text-body mb-3">วิดีโอที่เกี่ยวข้อง</Text>
          {related.map((video) => (
            <TouchableOpacity
              key={video.id}
              onPress={() =>
                router.replace({
                  pathname: '/video/player',
                  params: {
                    id: video.id,
                    title: video.title,
                    channel: video.channel,
                    views: video.views,
                    duration: video.duration,
                    category: video.category,
                  },
                })
              }
              activeOpacity={0.85}
              className="flex-row mb-4"
            >
              {/* Thumbnail */}
              <View style={{ position: 'relative' }}>
                <Image
                  source={{ uri: `https://img.youtube.com/vi/${video.id}/mqdefault.jpg` }}
                  style={{ width: 140, height: 82, borderRadius: 8 }}
                  resizeMode="cover"
                  className="bg-page"
                />
                <View
                  style={{
                    position: 'absolute',
                    bottom: 5,
                    right: 5,
                    backgroundColor: 'rgba(0,0,0,0.7)',
                    borderRadius: 3,
                    paddingHorizontal: 5,
                    paddingVertical: 2,
                  }}
                >
                  <Text className="font-kanit text-white text-caption">{video.duration}</Text>
                </View>
              </View>

              {/* Info */}
              <View className="flex-1 ml-3 justify-center">
                <Text className="font-kanit-medium text-ink text-small leading-4" numberOfLines={2}>
                  {video.title}
                </Text>
                <Text className="font-kanit text-ink-3 text-caption mt-1">{video.channel}</Text>
                <View className="flex-row items-center mt-0.5" style={{ gap: 4 }}>
                  <Ionicons name="eye-outline" size={9} color={colors.ink4} />
                  <Text className="font-kanit text-ink-3 text-caption">{video.views}</Text>
                  <View className="bg-brand-soft rounded px-1.5 py-0.5 ml-1">
                    <Text className="font-kanit text-brand text-caption">{video.category}</Text>
                  </View>
                </View>
              </View>
            </TouchableOpacity>
          ))}
          <View className="h-8" />
        </View>
      </ScrollView>
    </View>
  );
}
