import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase, uploadPublicFile } from '../../../../lib/supabase';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
interface ShopVideo {
  id: number;
  video_url: string;
  caption: string | null;
  created_at: string;
}

export default function ShopVideosScreen() {
  const { ready } = useRequireAuth();
  const [shopId, setShopId] = useState<number | null>(null);
  const [videos, setVideos] = useState<ShopVideo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const fetchVideos = useCallback(async (currentShopId: number) => {
    try {
      const { data: videosData } = await supabase
        .from('shop_videos')
        .select('id, video_url, caption, created_at')
        .eq('shop_id', currentShopId)
        .order('created_at', { ascending: false });
      if (Array.isArray(videosData)) setVideos(videosData as ShopVideo[]);
    } catch (error) {
      console.error('ดึงข้อมูลวิดีโอล้มเหลว:', error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      const fetchAll = async () => {
        try {
          const shop = await callRpc<{ id: number } | null>('get_my_shop');
          if (!shop) {
            setIsLoading(false);
            return;
          }
          setShopId(shop.id);
          await fetchVideos(shop.id);
        } catch (error) {
          console.error('ดึงข้อมูลร้านล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchAll();
    }, [fetchVideos, ready])
  );

  const pickVideo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      quality: 0.6,
    });
    if (!result.canceled) {
      setPickedUri(result.assets[0].uri);
      setModalVisible(true);
    }
  };

  const handleUpload = async () => {
    if (!shopId || !pickedUri) return;
    setIsUploading(true);
    try {
      const uploaded = await uploadPublicFile(pickedUri, 'public-media', 'shop_videos', 'video/mp4');
      const { error } = await supabase
        .from('shop_videos')
        .insert({ shop_id: shopId, video_url: uploaded.publicUrl, caption: caption.trim() || null });
      if (error) throw new Error('อัปโหลดวิดีโอไม่สำเร็จ');

      await fetchVideos(shopId);
      setModalVisible(false);
      setPickedUri(null);
      setCaption('');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถอัปโหลดวิดีโอได้');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDelete = (video: ShopVideo) => {
    if (!shopId) return;
    Alert.alert('ลบวิดีโอ', 'ต้องการลบคลิปนี้ออกจากช่องร้านค้าใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('shop_videos').delete().eq('id', video.id).eq('shop_id', shopId);
            if (error) throw new Error('ลบวิดีโอไม่สำเร็จ');
            setVideos((prev) => prev.filter((v) => v.id !== video.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบวิดีโอได้');
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'ช่องวิดีโอของร้าน'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <TouchableOpacity
            onPress={pickVideo}
            className="bg-brand rounded-card py-3 items-center flex-row justify-center mb-4"
          >
            <Ionicons name="videocam-outline" size={13} color="white" />
            <Text className="text-body font-kanit-medium text-white ml-2">ลงคลิปใหม่</Text>
          </TouchableOpacity>

          {videos.length === 0 ? (
            <View className="bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="film-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีคลิปในช่องร้านค้า</Text>
            </View>
          ) : (
            videos.map((video) => (
              <View key={video.id} className="bg-white rounded-card border border-line mb-3 overflow-hidden">
                <WebView
                  source={{
                    html: `<html><body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center">
                      <video src="${video.video_url}" controls playsinline style="width:100%;height:100%;object-fit:contain"></video>
                      </body></html>`,
                  }}
                  style={{ width: '100%', height: 200, backgroundColor: colors.ink }}
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                />
                <View className="p-3 flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-small font-kanit-medium text-ink" numberOfLines={2}>
                      {video.caption || 'ไม่มีคำบรรยาย'}
                    </Text>
                    <Text className="text-caption font-kanit text-ink-3 mt-0.5">{video.created_at}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDelete(video)}
                    className="w-8 h-8 rounded-full bg-sale-soft border border-red-100 items-center justify-center"
                  >
                    <Ionicons name="trash-outline" size={12} color={colors.sale} />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
          <DoodleFill />
        </ScrollView>
      )}

      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View className="bg-white rounded-sheet p-5 w-full">
            <Text className="text-title font-kanit-medium text-ink mb-4">เพิ่มคำบรรยายคลิป</Text>
            <View className="bg-page rounded-card border border-line px-3 py-2.5 mb-4">
              <TextInput
                className="text-ink font-kanit-medium text-body p-0"
                placeholder="แนะนำคลิปนี้สั้นๆ"
                placeholderTextColor={colors.ink4}
                value={caption}
                onChangeText={setCaption}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
              />
            </View>
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => { setModalVisible(false); setPickedUri(null); }}
                className="flex-1 bg-page rounded-card py-3 items-center"
              >
                <Text className="text-body font-kanit-medium text-ink-2">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleUpload} disabled={isUploading} className="flex-1 bg-brand rounded-card py-3 items-center">
                {isUploading ? <ActivityIndicator size="small" color={colors.card} /> : <Text className="text-body font-kanit-medium text-white">อัปโหลด</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
