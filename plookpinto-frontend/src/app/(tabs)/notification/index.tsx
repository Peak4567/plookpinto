import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import { useInbox } from '../../../context/InboxContext';

type TabType = 'all' | 'orders' | 'promotions' | 'system';

interface NotificationItem {
  id: string;
  category: 'orders' | 'promotions' | 'system';
  title: string;
  description: string;
  time: string;
  isRead: boolean;
  icon: React.ComponentProps<typeof FontAwesome>['name'];
  iconColor: string;
  iconBg: string;
  route?: string;
}

const NOTIFICATIONS: NotificationItem[] = [
  {
    id: '1',
    category: 'orders',
    title: 'คำสั่งซื้อ #ORD-20261019 จัดส่งสำเร็จแล้ว',
    description: 'ชุดผักสลัด 5 สี จากร้านปลูกปิ่นโต ถูกส่งมอบถึงจุดรับเรียบร้อยแล้ว อย่าลืมให้คะแนนร้านค้านะครับ',
    time: '10 นาทีที่แล้ว',
    isRead: false,
    icon: 'check-circle',
    iconColor: '#2E7D32',
    iconBg: '#E8F5E9',
    route: '/(tabs)/history',
  },
  {
    id: '2',
    category: 'promotions',
    title: '🌱 โค้ดส่งฟรีแปลงผัก 0 บาท ประจำวัน พร้อมใช้แล้ว!',
    description: 'รับส่วนลดค่าจัดส่ง 40 บาท เมื่อสั่งซื้อสินค้าจากร้านปลูกปิ่นโต หรือร้านเกษตรวัยเยา ครบ 200 บาท',
    time: '1 ชั่วโมงที่แล้ว',
    isRead: false,
    icon: 'tags',
    iconColor: '#2E7D32',
    iconBg: '#E8F5E9',
    route: '/(tabs)/coupons',
  },
  {
    id: '3',
    category: 'system',
    title: 'แอดมินได้เติมเครดิตเข้ากระเป๋าเงินเกษตรของคุณ',
    description: 'คุณได้รับยอดเงินเพิ่ม 500 บาท สำหรับทดสอบการสั่งซื้อในระบบ PlookPinto Organic',
    time: '3 ชั่วโมงที่แล้ว',
    isRead: true,
    icon: 'money',
    iconColor: '#1B5E20',
    iconBg: '#E8F5E9',
    route: '/(tabs)/account',
  },
  {
    id: '4',
    category: 'orders',
    title: 'ร้านเกษตรวัยเยา ได้ยืนยันคำสั่งซื้อของคุณ',
    description: 'เมลอนญี่ปุ่นคิโมจิ กำลังอยู่ระหว่างการคัดเกรดและแพ็กกล่องส่งความสดถึงบ้านคุณ',
    time: 'เมื่อวานนี้',
    isRead: true,
    icon: 'truck',
    iconColor: '#388E3C',
    iconBg: '#E8F5E9',
    route: '/(tabs)/history',
  },
  {
    id: '5',
    category: 'promotions',
    title: 'แนะนำ: มะเขือเทศเชอร์รี่สีทอง Sweet Gold ลดพิเศษ 20%',
    description: 'ผลผลิตคัดสดจากกลุ่มเกษตรวัยเยา รสหวานกรอบ อุดมวิตามิน ช้อปเลยวันนี้',
    time: '2 วันที่แล้ว',
    isRead: true,
    icon: 'star',
    iconColor: '#2E7D32',
    iconBg: '#E8F5E9',
    route: '/(tabs)/manage-shop?shop_id=2',
  },
];

export default function NotificationScreen() {
  const router = useRouter();
  const { setUnreadCount, unreadCount } = useInbox();
  const [activeTab, setActiveTab] = useState<TabType>('all');
  const [items, setItems] = useState<NotificationItem[]>(NOTIFICATIONS);

  const filteredItems =
    activeTab === 'all' ? items : items.filter((item) => item.category === activeTab);

  const handleMarkAllRead = () => {
    setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
    setUnreadCount(0);
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F1F8F2' }}>
      {/* Header */}
      <View style={{
        backgroundColor: '#ffffff',
        paddingTop: 48,
        paddingBottom: 12,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#E8F2E8',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity onPress={() => router.back()} style={{ marginRight: 12 }}>
            <FontAwesome name="arrow-left" size={16} color="#1B5E20" />
          </TouchableOpacity>
          <Text style={{ fontSize: 17, color: '#1B5E20', fontWeight: '500' }}>
            การแจ้งเตือนผลผลิต & คำสั่งซื้อ
          </Text>
        </View>

        <TouchableOpacity onPress={handleMarkAllRead}>
          <Text style={{ fontSize: 12, color: '#2E7D32', fontWeight: '400' }}>
            อ่านทั้งหมดแล้ว
          </Text>
        </TouchableOpacity>
      </View>

      {/* Category Tabs */}
      <View style={{ backgroundColor: '#ffffff', borderBottomWidth: 1, borderBottomColor: '#E8F2E8' }}>
        <View style={{ flexDirection: 'row' }}>
          {[
            { key: 'all', label: 'ทั้งหมด' },
            { key: 'orders', label: 'คำสั่งซื้อ' },
            { key: 'promotions', label: 'สิทธิประโยชน์' },
            { key: 'system', label: 'ระบบ/การเงิน' },
          ].map((tab) => {
            const isSelected = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => setActiveTab(tab.key as TabType)}
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  alignItems: 'center',
                  borderBottomWidth: 2,
                  borderBottomColor: isSelected ? '#2E7D32' : 'transparent',
                }}
              >
                <Text style={{
                  fontSize: 13,
                  color: isSelected ? '#2E7D32' : '#6A8A6C',
                  fontWeight: isSelected ? '500' : '300',
                }}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Notification List */}
      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingVertical: 8 }}
        renderItem={({ item }) => (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              // Mark as read
              setItems((prev) =>
                prev.map((i) => (i.id === item.id ? { ...i, isRead: true } : i))
              );
              if (item.route) router.push(item.route as any);
            }}
            style={{
              backgroundColor: item.isRead ? '#ffffff' : '#FAFCFA',
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderBottomWidth: 1,
              borderBottomColor: '#EAEFEA',
              flexDirection: 'row',
              alignItems: 'flex-start',
            }}
          >
            {/* Category Icon */}
            <View style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: item.iconBg,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 12,
            }}>
              <FontAwesome name={item.icon} size={18} color={item.iconColor} />
            </View>

            {/* Content */}
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{
                  fontSize: 13.5,
                  color: '#1B5E20',
                  fontWeight: item.isRead ? '400' : '500',
                  flex: 1,
                  marginRight: 8,
                }} numberOfLines={1}>
                  {item.title}
                </Text>
                {!item.isRead && (
                  <View style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#2E7D32' }} />
                )}
              </View>

              <Text style={{ fontSize: 12, color: '#555', lineHeight: 18, fontWeight: '300' }}>
                {item.description}
              </Text>

              <Text style={{ fontSize: 10.5, color: '#8BA68D', marginTop: 6, fontWeight: '300' }}>
                {item.time}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      />

      <BottomNavigation />
    </View>
  );
}
