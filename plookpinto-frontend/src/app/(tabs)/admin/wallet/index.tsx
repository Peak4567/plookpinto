import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCart } from '../../../../context/CartContext';
import { productStore } from '../../../../lib/store/productsStore';
import { walletStore } from '../../../../lib/store/walletStore';
import { supabase } from '../../../../lib/supabase';

interface UserWalletItem {
  id: number;
  username: string;
  name: string;
  email: string;
  phone: string;
  wallet_balance: number;
  level: string;
}

interface AdminWalletLog {
  id: number;
  user_id: number;
  user_name: string;
  amount: number;
  type: string;
  reason: string;
  created_at: string;
}

const QUICK_AMOUNTS = [100, 300, 500, 1000, 2000];

export default function AdminWalletManagementScreen() {
  const router = useRouter();
  const { addItem } = useCart();

  const [users, setUsers] = useState<UserWalletItem[]>([
    {
      id: 1,
      username: 'somchai_farmer',
      name: 'สมชาย รักการเกษตร',
      email: 'somchai@plookpinto.com',
      phone: '081-234-5678',
      wallet_balance: 1500,
      level: 'เกษตรกรพรีเมียม',
    },
    {
      id: 2,
      username: 'somying_buyer',
      name: 'สมหญิง ช้อปเพลิน',
      email: 'somying@buyer.com',
      phone: '089-876-5432',
      wallet_balance: 750,
      level: 'ผู้บริโภคทั่วไป',
    },
    {
      id: 3,
      username: 'test_user',
      name: 'บัญชีทดสอบระบบ (Beta Tester)',
      email: 'tester@plookpinto.com',
      phone: '082-111-2233',
      wallet_balance: 3200,
      level: 'VIP Tester',
    },
  ]);

  const [logs, setLogs] = useState<AdminWalletLog[]>([
    {
      id: 1,
      user_id: 1,
      user_name: 'สมชาย รักการเกษตร',
      amount: 500,
      type: 'credit',
      reason: 'แอดมินเติมเงินเครดิตส่งเสริมการขาย',
      created_at: '19/10/2026 14:30',
    },
  ]);

  const [search, setSearch] = useState('');
  const [targetUser, setTargetUser] = useState<UserWalletItem | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('แอดมินเติมเงินเครดิตระบบ');

  const filteredUsers = users.filter(
    (u) =>
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      u.phone.includes(search)
  );

  const handleTopup = () => {
    if (!targetUser || !amount.trim()) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณาระบุจำนวนเงิน');
      return;
    }

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      Alert.alert('จำนวนเงินไม่ถูกต้อง', 'กรุณาระบุจำนวนเงินที่มากกว่า 0');
      return;
    }

    // อัปเดตยอดเงินใน state และ shared store
    walletStore.topUp(numAmount);
    setUsers((prev) =>
      prev.map((u) =>
        u.id === targetUser.id ? { ...u, wallet_balance: u.wallet_balance + numAmount } : u
      )
    );

    // บันทึก Log
    setLogs((prev) => [
      {
        id: Date.now(),
        user_id: targetUser.id,
        user_name: targetUser.name,
        amount: numAmount,
        type: 'credit',
        reason: reason,
        created_at: new Date().toLocaleString('th-TH'),
      },
      ...prev,
    ]);

    setModalVisible(false);
    setAmount('');
    Alert.alert(
      'เติมเงินสำเร็จ! 🎉',
      `ได้เพิ่มยอดเงิน ฿${numAmount.toLocaleString()} ให้กับคุณ "${targetUser.name}" เรียบร้อยแล้ว (ยอดคงเหลือใหม่: ฿${(targetUser.wallet_balance + numAmount).toLocaleString()})`
    );
  };

  // จำลองการซื้อสินค้าทันทีตามคำสั่งผู้ใช้
  const handleSimulatePurchase = (user: UserWalletItem) => {
    const products = productStore.getProducts();
    const sampleProduct = products[0] || {
      id: 101,
      name: 'ชุดปิ่นโตผักสลัด 5 สี ออร์แกนิก',
      price: 249,
      image_url: 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80',
      shop_name: 'ร้านปลูกปิ่นโต (Official Store)',
    };

    // เพิ่มสินค้าลงตะกร้า
    addItem({
      product_id: sampleProduct.id,
      name: sampleProduct.name,
      price: sampleProduct.price,
      image_url: sampleProduct.image_url,
      maxQty: sampleProduct.stock,
    });

    // ตัดสต็อกสินค้า
    productStore.deductStock(sampleProduct.id, 1);

    Alert.alert(
      'จำลองการซื้อสินค้าสำเร็จ',
      `จำลองสั่งซื้อ "${sampleProduct.name}" ให้กับ ${user.name} เรียบร้อยแล้ว (ตัดสต็อกแล้ว) ระบบจะเด้งไปที่หน้าซื้อสินค้าทันที`,
      [
        {
          text: 'ไปที่หน้าซื้อสินค้า / ตะกร้า',
          onPress: () => router.push('/(tabs)/cart'),
        },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F5F5F5' }}>
      {/* Header */}
      <View style={{
        backgroundColor: '#2E7D32',
        paddingTop: 52,
        paddingBottom: 14,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 3,
        elevation: 3,
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12, padding: 4 }}>
            <FontAwesome name="arrow-left" size={16} color="#ffffff" />
          </TouchableOpacity>
          <Text style={{ fontSize: 16, color: '#ffffff', fontWeight: '500' }}>
            หลังบ้านแอดมิน: จัดการกระเป๋าเงิน & เติมเงิน
          </Text>
        </View>
      </View>

      <ScrollView style={{ flex: 1, padding: 14 }}>
        {/* Banner Alert */}
        <View style={{
          backgroundColor: '#E8F5E9',
          borderWidth: 1,
          borderColor: '#C8E6C9',
          borderRadius: 12,
          padding: 12,
          marginBottom: 14,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <FontAwesome name="shield" size={16} color="#2E7D32" />
            <Text style={{ fontSize: 13, color: '#2E7D32', fontWeight: '500' }}>
              ระบบเติมเครดิต & จำลองการซื้อสินค้า (PlookPinto Admin)
            </Text>
          </View>
          <Text style={{ fontSize: 11.5, color: '#4CAF50', marginTop: 4, lineHeight: 18, fontWeight: '300' }}>
            แอดมินสามารถเพิ่มยอดเงินให้ลูกค้าได้ทันที และกดปุ่มจำลองการซื้อสินค้าเพื่อเด้งเข้าสู่หน้าสั่งซื้อสินค้าโดยตรง
          </Text>
        </View>

        {/* Search Input */}
        <View style={{
          backgroundColor: '#ffffff',
          borderRadius: 10,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 12,
          paddingVertical: 8,
          marginBottom: 14,
          borderWidth: 1,
          borderColor: '#EAEAEA',
        }}>
          <FontAwesome name="search" size={14} color="#888" />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="ค้นหาชื่อลูกค้า, Username หรือเบอร์โทร..."
            placeholderTextColor="#999"
            style={{ flex: 1, marginLeft: 8, fontSize: 13, color: '#222', fontWeight: '300' }}
          />
        </View>

        {/* User Wallet List */}
        <Text style={{ fontSize: 13, color: '#666', marginBottom: 8, fontWeight: '400' }}>
          รายชื่อลูกค้าและยอดเงินคงเหลือ ({filteredUsers.length})
        </Text>

        {filteredUsers.map((u) => (
          <View
            key={u.id}
            style={{
              backgroundColor: '#ffffff',
              borderRadius: 12,
              padding: 14,
              marginBottom: 10,
              borderWidth: 1,
              borderColor: '#EDEDED',
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <View>
                <Text style={{ fontSize: 14.5, color: '#222', fontWeight: '500' }}>{u.name}</Text>
                <Text style={{ fontSize: 11.5, color: '#777', marginTop: 2, fontWeight: '300' }}>
                  @{u.username} | 📞 {u.phone}
                </Text>
                <View style={{
                  backgroundColor: '#F5F5F5',
                  alignSelf: 'flex-start',
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 4,
                  marginTop: 6,
                }}>
                  <Text style={{ fontSize: 10, color: '#555', fontWeight: '300' }}>{u.level}</Text>
                </View>
              </View>

              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 11, color: '#888', fontWeight: '300' }}>ยอดเงินคงเหลือ</Text>
                <Text style={{ fontSize: 18, color: '#2E7D32', fontWeight: '500', marginTop: 2 }}>
                  ฿{u.wallet_balance.toLocaleString()}
                </Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f5f5f5' }}>
              {/* เติมเงินปุ่ม */}
              <TouchableOpacity
                onPress={() => {
                  setTargetUser(u);
                  setModalVisible(true);
                }}
                style={{
                  flex: 1,
                  backgroundColor: '#2E7D32',
                  paddingVertical: 8,
                  borderRadius: 6,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <FontAwesome name="plus-circle" size={13} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 12, fontWeight: '400' }}>+ เติมเงินให้ลูกค้า</Text>
              </TouchableOpacity>

              {/* จำลองกดซื้อแล้วเด้งไปหน้าซื้อสินค้าทันที */}
              <TouchableOpacity
                onPress={() => handleSimulatePurchase(u)}
                style={{
                  flex: 1,
                  backgroundColor: '#E8F5E9',
                  borderWidth: 1,
                  borderColor: '#2E7D32',
                  paddingVertical: 8,
                  borderRadius: 6,
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <FontAwesome name="bolt" size={13} color="#2E7D32" />
                <Text style={{ color: '#2E7D32', fontSize: 12, fontWeight: '400' }}>จำลองกดซื้อผลผลิตทันที</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        {/* History Log */}
        <Text style={{ fontSize: 13, color: '#666', marginTop: 14, marginBottom: 8, fontWeight: '400' }}>
          ประวัติการเติมเงินล่าสุด
        </Text>
        {logs.map((log) => (
          <View
            key={log.id}
            style={{
              backgroundColor: '#fff',
              borderRadius: 8,
              padding: 10,
              marginBottom: 6,
              borderWidth: 1,
              borderColor: '#f0f0f0',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View>
              <Text style={{ fontSize: 12.5, color: '#333', fontWeight: '400' }}>
                เติมเงินให้ {log.user_name}
              </Text>
              <Text style={{ fontSize: 10.5, color: '#888', marginTop: 2, fontWeight: '300' }}>
                {log.reason} • {log.created_at}
              </Text>
            </View>
            <Text style={{ fontSize: 14, color: '#2E7D32', fontWeight: '500' }}>
              +฿{log.amount.toLocaleString()}
            </Text>
          </View>
        ))}
      </ScrollView>

      {/* Topup Modal */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <Text style={{ fontSize: 15.5, color: '#222', fontWeight: '500' }}>
                เติมเงินให้ "{targetUser?.name}"
              </Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#999" />
              </TouchableOpacity>
            </View>

            <Text style={{ fontSize: 12, color: '#666', marginBottom: 6, fontWeight: '400' }}>
              เลือกจำนวนเงินด่วน:
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
              {QUICK_AMOUNTS.map((amt) => (
                <TouchableOpacity
                  key={amt}
                  onPress={() => setAmount(String(amt))}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 6,
                    backgroundColor: amount === String(amt) ? '#E8F5E9' : '#F5F5F5',
                    borderWidth: 1,
                    borderColor: amount === String(amt) ? '#2E7D32' : '#E0E0E0',
                  }}
                >
                  <Text style={{
                    fontSize: 12,
                    color: amount === String(amt) ? '#2E7D32' : '#333',
                    fontWeight: '400',
                  }}>
                    +฿{amt.toLocaleString()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={{ fontSize: 12, color: '#666', marginBottom: 4, fontWeight: '400' }}>
              หรือระบุจำนวนเงินเอง (บาท):
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              keyboardType="numeric"
              placeholder="เช่น 500"
              style={{
                backgroundColor: '#F7F7F7',
                borderWidth: 1,
                borderColor: '#E0E0E0',
                borderRadius: 8,
                padding: 10,
                fontSize: 14,
                marginBottom: 12,
                fontWeight: '400',
              }}
            />

            <Text style={{ fontSize: 12, color: '#666', marginBottom: 4, fontWeight: '400' }}>
              เหตุผลการเติมเงิน:
            </Text>
            <TextInput
              value={reason}
              onChangeText={setReason}
              style={{
                backgroundColor: '#F7F7F7',
                borderWidth: 1,
                borderColor: '#E0E0E0',
                borderRadius: 8,
                padding: 10,
                fontSize: 13,
                marginBottom: 16,
                fontWeight: '300',
              }}
            />

            <TouchableOpacity
              onPress={handleTopup}
              style={{
                backgroundColor: '#2E7D32',
                paddingVertical: 12,
                borderRadius: 8,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '400' }}>ยืนยันการเติมเงิน</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
