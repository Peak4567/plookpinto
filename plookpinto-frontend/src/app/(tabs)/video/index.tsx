import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import BottomNavigation from '../../../components/BottomNavigation';
import {
  Dimensions,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { colors } from '../../../theme/tokens';
import { HeaderBackdrop, ScreenHeader } from '../../../components/ui';
const SCREEN_WIDTH = Dimensions.get('window').width;
const THUMB_HEIGHT = Math.round(((SCREEN_WIDTH - 24) * 9) / 16);

export interface Video {
  id: string;
  title: string;
  channel: string;
  views: string;
  duration: string;
  category: string;
}

export const VIDEOS: Video[] = [
  {
    id: 'JVM6n5_bnww',
    title: 'เริ่มต้นปลูกผักสวนครัว (ฉบับมือใหม่) ปลูกผักกินเองในกระถาง',
    channel: 'มยุรีปลูกผัก',
    views: '',
    duration: '',
    category: 'ผักสวนครัว',
  },
  {
    id: 'YjX8FKRntrw',
    title: 'ปลูกผักสวนครัว 9 อย่างนี้ เพื่อลดค่าใช้จ่ายในบ้าน',
    channel: 'มยุรีปลูกผัก',
    views: '',
    duration: '',
    category: 'ผักสวนครัว',
  },
  {
    id: 'tXGTi2YaHwo',
    title: "Thailand's High-Tech, Low-Cost Farming",
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'เกษตรทันสมัย',
  },
  {
    id: 'qHNimOPt7Po',
    title: 'Amazing Thai Farming — Massive Modern Agriculture',
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'เกษตรทันสมัย',
  },
  {
    id: '4JwU1SMe_rg',
    title: "Inside Thailand's Rice Farming Process From Start to Finish",
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'ข้าว',
  },
  {
    id: '7wryRmZtzIk',
    title: 'How Thailand Produces Millions of Tons of Rice',
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'ข้าว',
  },
  {
    id: 'g9bjdZNLYZ4',
    title: 'How Thai Farmers Harvest Millions of Tons of Coconut',
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'ผลไม้',
  },
  {
    id: '7SIEnrnUfkQ',
    title: 'How Amazing Thai Farm Harvests Jackfruit — Farming Documentary',
    channel: 'Farming Thailand',
    views: '',
    duration: '',
    category: 'ผลไม้',
  },
  {
    id: 'MlNUfeDy6ck',
    title: 'Regeneration in Action | Farming Preservation in Thailand | National Geographic',
    channel: 'National Geographic',
    views: '',
    duration: '',
    category: 'เกษตรอินทรีย์',
  },
  {
    id: 'UrNJCBwhrf0',
    title: 'This Farm Keeps Every Drop of Rain & NEVER Uses Fertilizer',
    channel: 'Living Roots Farm Thailand',
    views: '',
    duration: '',
    category: 'เกษตรอินทรีย์',
  },
];

export default function VideoIndexScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ทั้งหมด');
  const [searching, setSearching] = useState(false);

  const filteredVideos = VIDEOS.filter((v) => {
    const matchCat = selectedCategory === 'ทั้งหมด' || v.category === selectedCategory;
    const matchQuery =
      query.trim() === '' ||
      v.title.toLowerCase().includes(query.toLowerCase()) ||
      v.channel.toLowerCase().includes(query.toLowerCase());
    return matchCat && matchQuery;
  });

  const handleVideoPress = (video: Video) => {
    router.push({
      pathname: '/video/player',
      params: {
        id: video.id,
        title: video.title,
        channel: video.channel,
        views: video.views,
        duration: video.duration,
        category: video.category,
      },
    });
  };

  return (
    <View className="flex-1 bg-page">
      {/* ─── Header (tall pink backdrop, type A) ─── */}
      <HeaderBackdrop tone="main" tail={150}>
        <ScreenHeader title="วิดีโอเกษตร" variant="transparent" onBackPress={() => router.push('/(tabs)/home')} />
        <View className="px-4 pb-3">

        {/* Search Bar */}
        <View className="flex-row items-center bg-card rounded-full px-4 py-2.5 border border-line">
          <Ionicons name="search-outline" size={15} color={colors.ink4} />
          <TextInput
            className="flex-1 ml-3 font-kanit text-ink text-body"
            placeholder="ค้นหาวิดีโอเกษตร..."
            placeholderTextColor={colors.ink4}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearching(true)}
            onBlur={() => setSearching(false)}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <Ionicons name="close-circle-outline" size={15} color={colors.ink4} />
            </TouchableOpacity>
          )}
        </View>
        </View>
      </HeaderBackdrop>

      {/* ─── Video List ─── */}
      <ScrollView showsVerticalScrollIndicator={false} className="flex-1" contentContainerStyle={{ paddingTop: 4 }}>
        {filteredVideos.length === 0 ? (
          <View className="items-center py-20">
            <Ionicons name="search-outline" size={36} color={colors.ink4} />
            <Text className="font-kanit text-ink-3 text-body mt-4">ไม่พบวิดีโอที่ค้นหา</Text>
          </View>
        ) : (
          filteredVideos.map((video) => (
            <TouchableOpacity
              key={video.id}
              onPress={() => handleVideoPress(video)}
              activeOpacity={0.9}
              className="mb-3 mx-3 bg-card rounded-section overflow-hidden"
            >
              {/* Thumbnail */}
              <Image
                source={{ uri: `https://img.youtube.com/vi/${video.id}/mqdefault.jpg` }}
                style={{ width: SCREEN_WIDTH - 24, height: THUMB_HEIGHT }}
                resizeMode="cover"
                className="bg-page"
              />

              {/* Info row */}
              <View className="flex-row px-3 pt-2 pb-2">
                <View className="mr-2 mt-0.5">
                  <Ionicons name="leaf-outline" size={11} color={colors.card} />
                </View>
                <View className="flex-1">
                  <Text className="font-kanit-medium text-ink text-small leading-4" numberOfLines={2}>
                    {video.title}
                  </Text>
                  <View className="flex-row items-center mt-0.5" style={{ gap: 4 }}>
                    <Text className="font-kanit text-ink-3 text-caption">{video.channel}</Text>
                    <View className="bg-brand-soft rounded px-1.5 py-0.5 ml-1">
                      <Text className="font-kanit text-brand text-caption">{video.category}</Text>
                    </View>
                  </View>
                </View>
                <TouchableOpacity className="pl-2">
                  <Ionicons name="ellipsis-vertical" size={13} color={colors.ink4} />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          ))
        )}
        <View className="h-8" />
      </ScrollView>

      <BottomNavigation />
    </View>
  );
}
