import { FontAwesome } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { getMyShop } from '../../../../lib/api/seller';
import { MAX_VIDEO_BYTES, supabase, uploadPublicFile } from '../../../../lib/supabase';

interface ShopVideo {
  id: number;
  video_url: string;
  caption: string | null;
  created_at: string;
}

type PickedAsset = { uri: string; mimeType?: string | null };

/** Only https video URLs are saved or embedded (Supabase storage public URLs are https). */
function isAllowedVideoUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Escapes a value for use inside a double-quoted HTML attribute. */
function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export default function ShopVideosScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [shopId, setShopId] = useState<number | null>(null);
  const [videos, setVideos] = useState<ShopVideo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [pickedAsset, setPickedAsset] = useState<PickedAsset | null>(null);
  const [caption, setCaption] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const fetchVideos = useCallback(async (currentShopId: number) => {
    const { data: videosData, error } = await supabase
      .from('shop_videos')
      .select('id, video_url, caption, created_at')
      .eq('shop_id', currentShopId)
      .order('created_at', { ascending: false });
    if (error) {
      Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลวิดีโอได้');
      return;
    }
    if (Array.isArray(videosData)) setVideos(videosData as ShopVideo[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (status !== 'signedIn') return;
      const fetchAll = async () => {
        try {
          const shopInfo = await getMyShop();
          if (!shopInfo || shopInfo.shop.status !== 'approved') {
            setIsLoading(false);
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }
          setShopId(shopInfo.shop.id);
          await fetchVideos(shopInfo.shop.id);
        } catch (error) {
          console.error('ดึงข้อมูลร้านล้มเหลว:', error);
          Alert.alert('ผิดพลาด', toThaiMessage(error));
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchAll();
    }, [fetchVideos, router, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const pickVideo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      quality: 0.6,
    });
    if (!result.canceled) {
      const asset = result.assets[0];
      setPickedAsset({ uri: asset.uri, mimeType: asset.mimeType });
      setModalVisible(true);
    }
  };

  const handleUpload = async () => {
    if (!shopId || !pickedAsset) return;
    setIsUploading(true);
    try {
      const info = await FileSystem.getInfoAsync(pickedAsset.uri);
      if (info.exists && info.size > MAX_VIDEO_BYTES) {
        throw new Error(`ไฟล์มีขนาดใหญ่เกินไป (สูงสุด ${Math.round(MAX_VIDEO_BYTES / 1024 / 1024)} MB)`);
      }
      // F.2: shop video clips upload to `public-media/<uid>/videos` (D.1), not the legacy bucket.
      // Never fall back to the image default: a missing picker mimeType means a video file.
      const { publicUrl } = await uploadPublicFile(pickedAsset.uri, 'public-media', 'videos', pickedAsset.mimeType || 'video/mp4');
      if (!isAllowedVideoUrl(publicUrl)) throw new Error('ลิงก์วิดีโอไม่ถูกต้อง');
      const { error } = await supabase
        .from('shop_videos')
        .insert({ shop_id: shopId, video_url: publicUrl, caption: caption.trim() || null });
      if (error) throw new Error('อัปโหลดวิดีโอไม่สำเร็จ');

      await fetchVideos(shopId);
      setModalVisible(false);
      setPickedAsset(null);
      setCaption('');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : toThaiMessage(error));
    } finally {
      setIsUploading(false);
    }
  };

  const handleCloseModal = () => {
    if (isUploading) return;
    setModalVisible(false);
    setPickedAsset(null);
    setCaption('');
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
            const { data, error } = await supabase
              .from('shop_videos')
              .delete()
              .eq('id', video.id)
              .eq('shop_id', shopId)
              .select('id');
            if (error || !data || data.length === 0) throw new Error('ลบวิดีโอไม่สำเร็จ');
            setVideos((prev) => prev.filter((v) => v.id !== video.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบวิดีโอได้');
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">ช่องวิดีโอของร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <TouchableOpacity
            onPress={pickVideo}
            className="bg-[#5b8c4d] rounded-xl py-3 items-center flex-row justify-center mb-4"
          >
            <FontAwesome name="video-camera" size={13} color="white" />
            <Text className="text-sm font-ibm-bold text-white ml-2">ลงคลิปใหม่</Text>
          </TouchableOpacity>

          {videos.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="film" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีคลิปในช่องร้านค้า</Text>
            </View>
          ) : (
            videos.map((video) => (
              <View key={video.id} className="bg-white rounded-xl border border-slate-200 mb-3 overflow-hidden">
                {isAllowedVideoUrl(video.video_url) ? (
                  <WebView
                    source={{
                      html: `<html><body style="margin:0;background:#000;display:flex;align-items:center;justify-content:center">
                      <video src="${escapeHtmlAttr(video.video_url)}" controls playsinline style="width:100%;height:100%;object-fit:contain"></video>
                      </body></html>`,
                    }}
                    style={{ width: '100%', height: 200, backgroundColor: '#000' }}
                    allowsInlineMediaPlayback
                    mediaPlaybackRequiresUserAction={false}
                  />
                ) : (
                  <View style={{ width: '100%', height: 200 }} className="bg-black items-center justify-center">
                    <Text className="text-xs font-ibm-bold text-slate-300">ไม่สามารถแสดงวิดีโอนี้ได้</Text>
                  </View>
                )}
                <View className="p-3 flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={2}>
                      {video.caption || 'ไม่มีคำบรรยาย'}
                    </Text>
                    <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">{video.created_at}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDelete(video)}
                    className="w-8 h-8 rounded-full bg-red-50 border border-red-100 items-center justify-center"
                  >
                    <FontAwesome name="trash" size={12} color="#ef4444" />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={handleCloseModal}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View className="bg-white rounded-2xl p-5 w-full">
            <Text className="text-base font-ibm-bold text-slate-800 mb-4">เพิ่มคำบรรยายคลิป</Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5 mb-4">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm p-0"
                placeholder="แนะนำคลิปนี้สั้นๆ"
                placeholderTextColor="#a0aec0"
                value={caption}
                onChangeText={setCaption}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                editable={!isUploading}
              />
            </View>
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={handleCloseModal}
                disabled={isUploading}
                className="flex-1 bg-slate-100 rounded-xl py-3 items-center"
              >
                <Text className="text-sm font-ibm-bold text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleUpload} disabled={isUploading} className="flex-1 bg-[#5b8c4d] rounded-xl py-3 items-center">
                {isUploading ? <ActivityIndicator size="small" color="#fff" /> : <Text className="text-sm font-ibm-bold text-white">อัปโหลด</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
