import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Dimensions,
  Image,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const SCREEN_WIDTH = Dimensions.get('window').width;
const THUMB_HEIGHT = Math.round(SCREEN_WIDTH * 9 / 20);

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
    <View className="flex-1 bg-white">
      {/* ─── Header ─── */}
      <View className="pt-14 pb-3 px-4 bg-white border-b border-slate-100">
        <View className="flex-row items-center mb-3">
          <TouchableOpacity onPress={() => router.push('/(tabs)/home')} className="mr-3">
            <FontAwesome name="arrow-left" size={18} color="#5b8c4d" />
          </TouchableOpacity>
          <View className="w-7 h-7 rounded-full bg-[#5b8c4d] items-center justify-center mr-2">
            <FontAwesome name="leaf" size={13} color="#fff" />
          </View>
          <Text className="font-ibm-bold text-[#5b8c4d] text-lg flex-1">วิดีโอเกษตร</Text>
        </View>

        {/* Search Bar */}
        <View className="flex-row items-center bg-slate-100 rounded-xl px-4 py-2.5 border border-slate-200">
          <FontAwesome name="search" size={15} color="#94a3b8" />
          <TextInput
            className="flex-1 ml-3 font-ibm text-slate-800 text-sm"
            placeholder="ค้นหาวิดีโอเกษตร..."
            placeholderTextColor="#94a3b8"
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearching(true)}
            onBlur={() => setSearching(false)}
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')}>
              <FontAwesome name="times-circle" size={15} color="#cbd5e1" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ─── Video List ─── */}
      <ScrollView showsVerticalScrollIndicator={false} className="flex-1 bg-white">
        {filteredVideos.length === 0 ? (
          <View className="items-center py-20">
            <FontAwesome name="search" size={36} color="#cbd5e1" />
            <Text className="font-ibm text-slate-400 text-sm mt-4">ไม่พบวิดีโอที่ค้นหา</Text>
          </View>
        ) : (
          filteredVideos.map((video) => (
            <TouchableOpacity
              key={video.id}
              onPress={() => handleVideoPress(video)}
              activeOpacity={0.9}
              className="mb-2 bg-white"
            >
              {/* Thumbnail */}
              <Image
                source={{ uri: `https://img.youtube.com/vi/${video.id}/mqdefault.jpg` }}
                style={{ width: SCREEN_WIDTH, height: THUMB_HEIGHT }}
                resizeMode="cover"
                className="bg-slate-100"
              />

              {/* Info row */}
              <View className="flex-row px-3 pt-2 pb-2">
                <View className="w-7 h-7 rounded-full bg-[#5b8c4d] items-center justify-center mr-2 mt-0.5">
                  <FontAwesome name="leaf" size={11} color="#fff" />
                </View>
                <View className="flex-1">
                  <Text className="font-ibm-bold text-slate-800 text-xs leading-4" numberOfLines={2}>
                    {video.title}
                  </Text>
                  <View className="flex-row items-center mt-0.5" style={{ gap: 4 }}>
                    <Text className="font-ibm text-slate-500 text-[10px]">{video.channel}</Text>
                    <View className="bg-[#eaf4e2] rounded px-1.5 py-0.5 ml-1">
                      <Text className="font-ibm text-[#5b8c4d] text-[9px]">{video.category}</Text>
                    </View>
                  </View>
                </View>
                <TouchableOpacity className="pl-2">
                  <FontAwesome name="ellipsis-v" size={13} color="#94a3b8" />
                </TouchableOpacity>
              </View>
              {/* Divider */}
              <View className="h-px bg-slate-100 mx-3" />
            </TouchableOpacity>
          ))
        )}
        <View className="h-8" />
      </ScrollView>
    </View>
  );
}
