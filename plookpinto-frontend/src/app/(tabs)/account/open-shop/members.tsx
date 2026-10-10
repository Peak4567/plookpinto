import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { getMyShop } from '../../../../lib/api/seller';
import { supabase } from '../../../../lib/supabase';
import { isValidThaiPhone } from '../../../../lib/validate';

interface Member {
  id: number;
  name: string;
  role: string | null;
  phone: string | null;
  created_at: string;
}

export default function ShopMembersScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [shopId, setShopId] = useState<number | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);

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
          const { data: membersData, error: membersError } = await supabase
            .from('shop_members')
            .select('id, name, role, phone, created_at')
            .eq('shop_id', shopInfo.shop.id)
            .order('created_at', { ascending: false });
          if (membersError) {
            Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลสมาชิกร้านได้');
          } else if (Array.isArray(membersData)) {
            setMembers(membersData as Member[]);
          }
        } catch (error) {
          console.error('ดึงข้อมูลสมาชิกร้านล้มเหลว:', error);
          Alert.alert('ผิดพลาด', toThaiMessage(error));
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchAll();
    }, [router, status])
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

  const handleCloseModal = () => {
    if (isSaving) return;
    setModalVisible(false);
  };

  const handleAdd = async () => {
    if (!shopId || !name.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อสมาชิก');
      return;
    }
    if (phone.trim() && !isValidThaiPhone(phone.trim())) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกเบอร์โทรให้ถูกต้อง');
      return;
    }
    setIsSaving(true);
    try {
      const { data: member, error } = await supabase
        .from('shop_members')
        .insert({ shop_id: shopId, name: name.trim(), role: role.trim() || null, phone: phone.trim() || null })
        .select()
        .single();
      if (error) throw new Error('เพิ่มสมาชิกไม่สำเร็จ');
      setMembers((prev) => [member as Member, ...prev]);
      setModalVisible(false);
      setName('');
      setRole('');
      setPhone('');
    } catch (error) {
      Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถเพิ่มสมาชิกได้');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (member: Member) => {
    if (!shopId) return;
    Alert.alert('ลบสมาชิก', `ต้องการลบ "${member.name}" ออกจากร้านค้าใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const { data, error } = await supabase
              .from('shop_members')
              .delete()
              .eq('id', member.id)
              .eq('shop_id', shopId)
              .select('id');
            if (error || !data || data.length === 0) throw new Error('ลบสมาชิกไม่สำเร็จ');
            setMembers((prev) => prev.filter((m) => m.id !== member.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบสมาชิกได้');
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
          <Text className="text-lg font-ibm-bold text-slate-800">สมาชิกในร้าน</Text>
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
            onPress={() => setModalVisible(true)}
            className="bg-[#5b8c4d] rounded-xl py-3 items-center flex-row justify-center mb-4"
          >
            <FontAwesome name="user-plus" size={13} color="white" />
            <Text className="text-sm font-ibm-bold text-white ml-2">เพิ่มสมาชิก</Text>
          </TouchableOpacity>

          {members.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="users" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ยังไม่มีสมาชิกในร้านค้า</Text>
            </View>
          ) : (
            members.map((member) => (
              <View key={member.id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3 flex-row items-center">
                <View className="w-11 h-11 rounded-full bg-[#eef4ea] items-center justify-center mr-3">
                  <FontAwesome name="user" size={16} color="#5b8c4d" />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-ibm-bold text-slate-800">{member.name}</Text>
                  <Text className="text-xs font-ibm text-slate-400 mt-0.5">
                    {member.role || 'ไม่ระบุตำแหน่ง'}{member.phone ? ` · ${member.phone}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleDelete(member)}
                  className="w-8 h-8 rounded-full bg-red-50 border border-red-100 items-center justify-center"
                >
                  <FontAwesome name="trash" size={12} color="#ef4444" />
                </TouchableOpacity>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={handleCloseModal}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View className="bg-white rounded-2xl p-5 w-full">
            <Text className="text-base font-ibm-bold text-slate-800 mb-4">เพิ่มสมาชิกในร้าน</Text>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ชื่อสมาชิก <Text className="text-red-500">*</Text></Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 mb-3">
              <TextInput className="text-slate-800 font-ibm-bold text-sm h-11" value={name} onChangeText={setName} placeholder="ชื่อ-นามสกุล" placeholderTextColor="#a0aec0" />
            </View>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">ตำแหน่ง / บทบาท</Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 mb-3">
              <TextInput className="text-slate-800 font-ibm-bold text-sm h-11" value={role} onChangeText={setRole} placeholder="เช่น ผู้ช่วยเก็บผลผลิต" placeholderTextColor="#a0aec0" />
            </View>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">เบอร์โทร</Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 mb-4">
              <TextInput className="text-slate-800 font-ibm-bold text-sm h-11" value={phone} onChangeText={setPhone} placeholder="08x-xxx-xxxx" placeholderTextColor="#a0aec0" keyboardType="phone-pad" />
            </View>

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity onPress={handleCloseModal} disabled={isSaving} className="flex-1 bg-slate-100 rounded-xl py-3 items-center">
                <Text className="text-sm font-ibm-bold text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAdd} disabled={isSaving} className="flex-1 bg-[#5b8c4d] rounded-xl py-3 items-center">
                {isSaving ? <ActivityIndicator size="small" color="#fff" /> : <Text className="text-sm font-ibm-bold text-white">เพิ่ม</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
