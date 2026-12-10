import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';
import { isValidThaiPhone } from '../../../../lib/validate';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
interface Member {
  id: number;
  name: string;
  role: string | null;
  phone: string | null;
  created_at: string;
}

export default function ShopMembersScreen() {
  const { ready } = useRequireAuth();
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
      if (!ready) return;
      const fetchAll = async () => {
        try {
          const shop = await callRpc<{ id: number } | null>('get_my_shop');
          if (!shop) {
            setIsLoading(false);
            return;
          }
          setShopId(shop.id);
          const { data: membersData } = await supabase
            .from('shop_members')
            .select('id, name, role, phone, created_at')
            .eq('shop_id', shop.id)
            .order('created_at', { ascending: false });
          if (Array.isArray(membersData)) setMembers(membersData as Member[]);
        } catch (error) {
          console.error('ดึงข้อมูลสมาชิกร้านล้มเหลว:', error);
        } finally {
          setIsLoading(false);
        }
      };
      setIsLoading(true);
      fetchAll();
    }, [ready])
  );

  const handleAdd = async () => {
    if (!shopId || !name.trim()) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกชื่อสมาชิก');
      return;
    }
    if (phone.trim() && !isValidThaiPhone(phone.trim())) {
      Alert.alert('แจ้งเตือน', 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0');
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
            const { error } = await supabase.from('shop_members').delete().eq('id', member.id).eq('shop_id', shopId);
            if (error) throw new Error('ลบสมาชิกไม่สำเร็จ');
            setMembers((prev) => prev.filter((m) => m.id !== member.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบสมาชิกได้');
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'สมาชิกในร้าน'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <TouchableOpacity
            onPress={() => setModalVisible(true)}
            className="bg-brand rounded-card py-3 items-center flex-row justify-center mb-4"
          >
            <Ionicons name="person-add-outline" size={13} color="white" />
            <Text className="text-body font-kanit-medium text-white ml-2">เพิ่มสมาชิก</Text>
          </TouchableOpacity>

          {members.length === 0 ? (
            <View className="bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="people-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2">ยังไม่มีสมาชิกในร้านค้า</Text>
            </View>
          ) : (
            members.map((member) => (
              <View key={member.id} className="bg-white rounded-card border border-line p-3.5 mb-3 flex-row items-center">
                <View className="w-11 h-11 rounded-full bg-brand-soft items-center justify-center mr-3">
                  <Ionicons name="person-outline" size={16} color={colors.brand} />
                </View>
                <View className="flex-1">
                  <Text className="text-body font-kanit-medium text-ink">{member.name}</Text>
                  <Text className="text-small font-kanit text-ink-3 mt-0.5">
                    {member.role || 'ไม่ระบุตำแหน่ง'}{member.phone ? ` · ${member.phone}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleDelete(member)}
                  className="w-8 h-8 rounded-full bg-sale-soft border border-red-100 items-center justify-center"
                >
                  <Ionicons name="trash-outline" size={12} color={colors.sale} />
                </TouchableOpacity>
              </View>
            ))
          )}
          <DoodleFill />
        </ScrollView>
      )}

      <Modal visible={modalVisible} transparent animationType="fade" onRequestClose={() => setModalVisible(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View className="bg-white rounded-sheet p-5 w-full">
            <Text className="text-title font-kanit-medium text-ink mb-4">เพิ่มสมาชิกในร้าน</Text>

            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ชื่อสมาชิก <Text className="text-sale">*</Text></Text>
            <View className="bg-page rounded-card border border-line px-3 mb-3">
              <TextInput className="text-ink font-kanit-medium text-body h-11" value={name} onChangeText={setName} placeholder="ชื่อ-นามสกุล" placeholderTextColor={colors.ink4} />
            </View>

            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">ตำแหน่ง / บทบาท</Text>
            <View className="bg-page rounded-card border border-line px-3 mb-3">
              <TextInput className="text-ink font-kanit-medium text-body h-11" value={role} onChangeText={setRole} placeholder="เช่น ผู้ช่วยเก็บผลผลิต" placeholderTextColor={colors.ink4} />
            </View>

            <Text className="text-small font-kanit-medium text-ink-3 mb-1.5">เบอร์โทร</Text>
            <View className="bg-page rounded-card border border-line px-3 mb-4">
              <TextInput className="text-ink font-kanit-medium text-body h-11" value={phone} onChangeText={setPhone} placeholder="08x-xxx-xxxx" placeholderTextColor={colors.ink4} keyboardType="phone-pad" />
            </View>

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity onPress={() => setModalVisible(false)} className="flex-1 bg-page rounded-card py-3 items-center">
                <Text className="text-body font-kanit-medium text-ink-2">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAdd} disabled={isSaving} className="flex-1 bg-brand rounded-card py-3 items-center">
                {isSaving ? <ActivityIndicator size="small" color={colors.card} /> : <Text className="text-body font-kanit-medium text-white">เพิ่ม</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
