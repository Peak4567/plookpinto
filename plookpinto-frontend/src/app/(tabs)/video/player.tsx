import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import YoutubePlayer from 'react-native-youtube-iframe';
import { firstParam } from '../../../lib/validate';
import { VIDEOS } from './index';

const SCREEN_WIDTH = Dimensions.get('window').width;

export default function VideoPlayerScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    title: string | string[];
    channel: string | string[];
    views: string | string[];
    duration: string | string[];
    category: string | string[];
  }>();
  const params = {
    id: firstParam(rawParams.id),
    title: firstParam(rawParams.title),
    channel: firstParam(rawParams.channel),
    views: firstParam(rawParams.views),
    duration: firstParam(rawParams.duration),
    category: firstParam(rawParams.category),
  };

  const [playing, setPlaying] = useState(true);
  const [liked, setLiked] = useState(false);

  useEffect(() => {
    setLiked(false);
    setPlaying(true);
  }, [params.id]);

  const onStateChange = useCallback((state: string) => {
    if (state === 'ended') setPlaying(false);
  }, []);

  // วิดีโอที่เกี่ยวข้อง (ยกเว้นวิดีโอที่กำลังดูอยู่)
  const related = VIDEOS.filter((v) => v.id !== params.id);

  return (
    <View className="flex-1 bg-white">
      {/* ─── Top bar ─── */}
      <View className="pt-14 pb-2 px-4 flex-row items-center bg-white border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="mr-3">
          <FontAwesome name="arrow-left" size={18} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="font-ibm-bold text-slate-800 text-base flex-1" numberOfLines={1}>
          {params.title}
        </Text>
      </View>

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
        <View className="px-4 pt-3 pb-3 border-b border-slate-100">
          <View className="bg-[#eaf4e2] self-start rounded-full px-3 py-0.5 mb-2">
            <Text className="font-ibm text-[#5b8c4d] text-xs">{params.category}</Text>
          </View>
          <Text className="font-ibm-bold text-slate-800 text-base leading-6">
            {params.title}
          </Text>

          {/* Channel */}
          <View className="flex-row items-center mt-3">
            <View className="mr-3">
              <FontAwesome name="leaf" size={14} color="#fff" />
            </View>
            <View className="flex-1">
              <Text className="font-ibm-bold text-slate-700 text-sm">{params.channel}</Text>
            </View>
          </View>

          {/* Action buttons */}
          <View className="flex-row mt-3 border-t border-slate-100 pt-3" style={{ gap: 24 }}>
            <TouchableOpacity
              onPress={() => setLiked((l) => !l)}
              className="flex-row items-center"
            >
              <FontAwesome
                name={liked ? 'thumbs-up' : 'thumbs-o-up'}
                size={18}
                color={liked ? '#5b8c4d' : '#94a3b8'}
              />
              <Text
                className={`font-ibm text-xs ml-2 ${liked ? 'text-[#5b8c4d]' : 'text-slate-400'}`}
              >
                ถูกใจ
              </Text>
            </TouchableOpacity>
            <TouchableOpacity className="flex-row items-center">
              <FontAwesome name="share" size={16} color="#94a3b8" />
              <Text className="font-ibm text-slate-400 text-xs ml-2">แชร์</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setPlaying((p) => !p)}
              className="flex-row items-center"
            >
              <FontAwesome
                name={playing ? 'pause' : 'play'}
                size={16}
                color="#94a3b8"
              />
              <Text className="font-ibm text-slate-400 text-xs ml-2">
                {playing ? 'หยุดชั่วคราว' : 'เล่น'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ─── Related Videos ─── */}
        <View className="px-4 pt-4">
          <Text className="font-ibm-bold text-slate-700 text-sm mb-3">วิดีโอที่เกี่ยวข้อง</Text>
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
                  className="bg-slate-100"
                />
                {video.duration ? (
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
                    <Text className="font-ibm text-white text-[10px]">{video.duration}</Text>
                  </View>
                ) : null}
              </View>

              {/* Info */}
              <View className="flex-1 ml-3 justify-center">
                <Text className="font-ibm-bold text-slate-800 text-xs leading-4" numberOfLines={2}>
                  {video.title}
                </Text>
                <Text className="font-ibm text-slate-400 text-[11px] mt-1">{video.channel}</Text>
                <View className="flex-row items-center mt-0.5" style={{ gap: 4 }}>
                  {video.views ? (
                    <>
                      <FontAwesome name="eye" size={9} color="#94a3b8" />
                      <Text className="font-ibm text-slate-400 text-[10px]">{video.views}</Text>
                    </>
                  ) : null}
                  <View className="bg-[#eaf4e2] rounded px-1.5 py-0.5 ml-1">
                    <Text className="font-ibm text-[#5b8c4d] text-[9px]">{video.category}</Text>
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
