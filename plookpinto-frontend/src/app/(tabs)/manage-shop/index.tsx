import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import ProductSlideSheet, { ProductSlideSheetItem } from '../../../components/ProductSlideSheet';
import { useCart } from '../../../context/CartContext';
import { productStore, ProductItem, SHOPS, ShopItem } from '../../../lib/store/productsStore';
import { openProductDetail } from '../../../lib/navigation';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 10) / 2;

export default function PlookPintoShopScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ shop_id?: string }>();
  const { addItem, setQty } = useCart();

  const [currentShopId, setCurrentShopId] = useState<number>(params.shop_id ? Number(params.shop_id) : 1);
  const [products, setProducts] = useState<ProductItem[]>(productStore.getProducts());
  const [selectedProductForSheet, setSelectedProductForSheet] = useState<ProductSlideSheetItem | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [followed, setFollowed] = useState(false);

  // Modal จัดการสินค้า (เพิ่ม/ปรับสต็อก/ลบสินค้า)
  const [manageModalVisible, setManageModalVisible] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('');
  const [newProductStock, setNewProductStock] = useState('20');
  const [newProductImages, setNewProductImages] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('ผัก');

  useEffect(() => {
    if (params.shop_id) {
      setCurrentShopId(Number(params.shop_id));
    }
  }, [params.shop_id]);

  useEffect(() => {
    const unsub = productStore.subscribe(() => {
      setProducts([...productStore.getProducts()]);
    });
    return unsub;
  }, []);

  const currentShop: ShopItem = SHOPS.find((s) => s.id === currentShopId) || SHOPS[0];
  const shopProducts = products.filter((p) => p.shop_id === currentShopId);

  const handleOpenSheet = (item: ProductItem) => {
    setSelectedProductForSheet({
      id: item.id,
      name: item.name,
      shop_name: item.shop_name,
      shop_id: item.shop_id,
      shop_badge: item.shop_badge,
      price: item.price,
      original_price: item.original_price,
      discount_percent: item.discount_percent,
      image_url: item.image_url,
      images: item.images,
      stock: item.stock,
      rating: item.rating,
      sold_count: item.sold_count,
    });
    setSheetVisible(true);
  };

  const handleAddNewProduct = () => {
    if (!newProductName.trim() || !newProductPrice.trim()) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณาระบุชื่อสินค้าและราคา');
      return;
    }

    const priceNum = Number(newProductPrice) || 0;
    const stockNum = Number(newProductStock) || 10;
    const rawImages = newProductImages.split(',').map((u) => u.trim()).filter((u) => u.length > 0);
    const mainImg = rawImages[0] || 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80';
    const allImgs = rawImages.length > 0 ? rawImages : [mainImg];

    productStore.addProduct({
      name: newProductName.trim(),
      shop_name: currentShop.name,
      shop_id: currentShop.id,
      shop_badge: currentShop.badge,
      price: priceNum,
      original_price: Math.round(priceNum * 1.2),
      discount_percent: 15,
      stock: stockNum,
      image_url: mainImg,
      images: allImgs,
      description: `สินค้าคุณภาพดีจาก ${currentShop.name} สดใหม่ สะอาด ปลอดภัย`,
      category: newProductCategory,
      origin: currentShop.location,
      is_organic: true,
    });

    setManageModalVisible(false);
    setNewProductName('');
    setNewProductPrice('');
    setNewProductImages('');
    Alert.alert('สำเร็จ', `เพิ่มสินค้าใน ${currentShop.name} เรียบร้อยแล้ว`);
  };

  const handleDeleteProduct = (productId: number, productName: string) => {
    Alert.alert(
      'ยืนยันการลบสินค้า',
      `คุณต้องการลบ "${productName}" ใช่หรือไม่?`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ลบสินค้า',
          style: 'destructive',
          onPress: () => {
            productStore.deleteProduct(productId);
            Alert.alert('ลบเรียบร้อย', 'สินค้าถูกนำออกจากระบบแล้ว');
          },
        },
      ]
    );
  };

  const handleQuickAdjustStock = (productId: number, currentStock: number) => {
    Alert.prompt(
      'ปรับจำนวนสต็อกสินค้า',
      `ระบุจำนวนสต็อกใหม่ (ปัจจุบันมี ${currentStock} ชิ้น):`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'บันทึก',
          onPress: (val?: string) => {
            if (val && !isNaN(Number(val))) {
              productStore.updateStock(productId, Number(val));
              Alert.alert('สำเร็จ', 'อัปเดตสต็อกเรียบร้อยแล้ว');
            }
          },
        },
      ],
      'plain-text',
      String(currentStock)
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F5F5F5' }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {/* Shop Header Banner (Shopee Style Clean Layout) */}
        <View style={{ position: 'relative', backgroundColor: currentShop.badge === 'mall' ? '#1B5E20' : '#2E7D32', paddingTop: 46, paddingBottom: 18, paddingHorizontal: 16 }}>
          {/* Top Bar Navigation */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/home')}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: 'rgba(255,255,255,0.2)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FontAwesome name="arrow-left" size={14} color="#fff" />
            </TouchableOpacity>

            <Text style={{ fontSize: 16, color: '#fff', fontWeight: '500' }}>
              {currentShop.badge === 'mall' ? 'ร้านปลูกปิ่นโต (Official Store)' : currentShop.name}
            </Text>

            <TouchableOpacity
              onPress={() => router.push('/(tabs)/cart')}
              style={{
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: 'rgba(255,255,255,0.2)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FontAwesome name="shopping-basket" size={14} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Shop Profile Card */}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Image
              source={{ uri: currentShop.avatar }}
              style={{ width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: '#fff', marginRight: 12 }}
            />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 16, color: '#fff', fontWeight: '500' }}>{currentShop.name}</Text>
                <View style={{
                  backgroundColor: currentShop.badge === 'mall' ? '#1B5E20' : '#2E7D32',
                  paddingHorizontal: 6,
                  paddingVertical: 1,
                  borderRadius: 3,
                }}>
                  <Text style={{ color: '#fff', fontSize: 10, fontWeight: '400' }}>{currentShop.badge_label}</Text>
                </View>
              </View>

              <Text style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.85)', marginTop: 2, fontWeight: '300' }}>
                ★ {currentShop.rating} Rating | ผู้ติดตาม {currentShop.follower_count.toLocaleString()} คน
              </Text>
              <Text style={{ fontSize: 11, color: 'rgba(255,255,255,0.75)', marginTop: 1, fontWeight: '300' }}>
                📍 {currentShop.location}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setFollowed(!followed)}
              style={{
                backgroundColor: followed ? 'rgba(255,255,255,0.2)' : '#ffffff',
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 6,
              }}
            >
              <Text style={{ fontSize: 12, color: followed ? '#fff' : '#2E7D32', fontWeight: '400' }}>
                {followed ? 'กำลังติดตาม' : '+ ติดตาม'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Description */}
          <Text style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.9)', marginTop: 12, lineHeight: 17, fontWeight: '300' }}>
            {currentShop.description}
          </Text>
        </View>

        {/* Shop Switcher Tabs (ร้านปลูกปิ่นโต / ร้านเกษตรวัยเยา / สวนคุณตา) */}
        <View style={{ backgroundColor: '#ffffff', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#E8F2E8' }}>
          <Text style={{ fontSize: 11, color: '#68886A', paddingHorizontal: 16, marginBottom: 8, fontWeight: '300' }}>
            เลือกชมร้านค้าการเกษตรในระบบ:
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}>
            {SHOPS.map((s) => {
              const isSelected = currentShopId === s.id;
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => setCurrentShopId(s.id)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                    borderRadius: 16,
                    backgroundColor: isSelected ? '#E8F5E9' : '#F7FAF7',
                    borderWidth: 1,
                    borderColor: isSelected ? '#2E7D32' : '#DCE8DD',
                  }}
                >
                  <Text style={{
                    fontSize: 12,
                    color: isSelected ? '#2E7D32' : '#4E6852',
                    fontWeight: isSelected ? '500' : '300',
                  }}>
                    {s.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Store Manager Action Bar (สำหรับเจ้าของร้าน / แอดมินจัดการสินค้าและสต็อก) */}
        <View style={{
          backgroundColor: '#E8F5E9',
          borderWidth: 1,
          borderColor: '#C8E6C9',
          marginHorizontal: 14,
          marginTop: 10,
          borderRadius: 12,
          padding: 12,
        }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <FontAwesome name="sliders" size={15} color="#1B5E20" />
              <Text style={{ fontSize: 13, color: '#1B5E20', marginLeft: 8, fontWeight: '500' }}>
                แผงจัดการผลผลิตใน {currentShop.name}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setManageModalVisible(true)}
              style={{
                backgroundColor: '#2E7D32',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <FontAwesome name="plus" size={11} color="#fff" />
              <Text style={{ color: '#fff', fontSize: 11.5, fontWeight: '400' }}>+ เพิ่มผลผลิตใหม่</Text>
            </TouchableOpacity>
          </View>
          <Text style={{ fontSize: 11, color: '#4E6852', marginTop: 4, fontWeight: '300' }}>
            แตะที่ไอคอนรูปเฟือง ⚙️ หรือปุ่มแก้ไขบนการ์ดสินค้าเพื่อปรับสต็อกหรือลบสินค้าได้ทันที
          </Text>
        </View>

        {/* Products in this Shop */}
        <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <Text style={{ fontSize: 14, color: '#1B5E20', fontWeight: '500' }}>
              รายการผลผลิตทั้งหมด ({shopProducts.length})
            </Text>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            {shopProducts.map((item) => (
              <View
                key={item.id}
                style={{
                  width: CARD_WIDTH,
                  backgroundColor: '#ffffff',
                  borderRadius: 12,
                  overflow: 'hidden',
                  marginBottom: 10,
                  borderWidth: 1,
                  borderColor: '#E8F2E8',
                }}
              >
                {/* Product Image */}
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => openProductDetail(router, {
                    id: item.id,
                    name: item.name,
                    price: item.price,
                    image_url: item.image_url,
                    shop_name: item.shop_name,
                  })}
                  style={{ position: 'relative', width: '100%', height: CARD_WIDTH }}
                >
                  <Image source={{ uri: item.image_url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />

                  {/* Stock Badge */}
                  <View style={{
                    position: 'absolute',
                    bottom: 6,
                    left: 6,
                    backgroundColor: item.stock > 5 ? 'rgba(27,94,32,0.85)' : '#D32F2F',
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                    borderRadius: 4,
                  }}>
                    <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '300' }}>
                      สต็อก: {item.stock} ชิ้น
                    </Text>
                  </View>

                  {/* Delete Button Shortcut for Manager */}
                  <TouchableOpacity
                    onPress={() => handleDeleteProduct(item.id, item.name)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      backgroundColor: 'rgba(255,255,255,0.9)',
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <FontAwesome name="trash-o" size={13} color="#D32F2F" />
                  </TouchableOpacity>
                </TouchableOpacity>

                {/* Details */}
                <View style={{ padding: 10 }}>
                  <Text
                    style={{ fontSize: 13, color: '#1B5E20', lineHeight: 18, height: 36, fontWeight: '400' }}
                    numberOfLines={2}
                  >
                    {item.name}
                  </Text>

                  <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 6, gap: 6 }}>
                    <Text style={{ fontSize: 16, color: '#2E7D32', fontWeight: '500' }}>
                      ฿{item.price.toLocaleString()}
                    </Text>
                    {item.original_price ? (
                      <Text style={{ fontSize: 11, color: '#9EBA9F', textDecorationLine: 'line-through', fontWeight: '300' }}>
                        ฿{item.original_price.toLocaleString()}
                      </Text>
                    ) : null}
                  </View>

                  {/* Stock Adjust and Add Button */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#E8F2E8' }}>
                    <TouchableOpacity
                      onPress={() => handleQuickAdjustStock(item.id, item.stock)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    >
                      <FontAwesome name="pencil-square-o" size={13} color="#2E7D32" />
                      <Text style={{ fontSize: 11, color: '#2E7D32', fontWeight: '400' }}>ปรับสต็อก</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => handleOpenSheet(item)}
                      style={{
                        backgroundColor: '#E8F5E9',
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: '#2E7D32',
                      }}
                    >
                      <Text style={{ fontSize: 11, color: '#2E7D32', fontWeight: '400' }}>ซื้อ/ตะกร้า</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Modal เพิ่มสินค้าใหม่ (รองรับหลายรูปภาพ ไม่จำกัด) */}
      <Modal visible={manageModalVisible} transparent animationType="slide">
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <Text style={{ fontSize: 16, color: '#222', fontWeight: '500' }}>
                เพิ่มสินค้าใหม่ ({currentShop.name})
              </Text>
              <TouchableOpacity onPress={() => setManageModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#999" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={{ fontSize: 12.5, color: '#555', marginBottom: 4, fontWeight: '400' }}>ชื่อสินค้า:</Text>
              <TextInput
                value={newProductName}
                onChangeText={setNewProductName}
                placeholder="เช่น ผักสลัดคอสปลอดสารพิษ"
                style={{ backgroundColor: '#F7F7F7', borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 8, padding: 10, fontSize: 13, marginBottom: 12, fontWeight: '400' }}
              />

              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, color: '#555', marginBottom: 4, fontWeight: '400' }}>ราคา (บาท):</Text>
                  <TextInput
                    value={newProductPrice}
                    onChangeText={setNewProductPrice}
                    keyboardType="numeric"
                    placeholder="120"
                    style={{ backgroundColor: '#F7F7F7', borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 8, padding: 10, fontSize: 13, fontWeight: '400' }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, color: '#555', marginBottom: 4, fontWeight: '400' }}>จำนวนสต็อก:</Text>
                  <TextInput
                    value={newProductStock}
                    onChangeText={setNewProductStock}
                    keyboardType="numeric"
                    placeholder="50"
                    style={{ backgroundColor: '#F7F7F7', borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 8, padding: 10, fontSize: 13, fontWeight: '400' }}
                  />
                </View>
              </View>

              <Text style={{ fontSize: 12.5, color: '#555', marginBottom: 4, fontWeight: '400' }}>
                URL รูปภาพสินค้า (ใส่ได้หลายรูป คั่นด้วยเครื่องหมายจุลภาค , ได้ไม่จำกัด):
              </Text>
              <TextInput
                value={newProductImages}
                onChangeText={setNewProductImages}
                placeholder="https://.../img1.jpg, https://.../img2.jpg"
                multiline
                style={{ backgroundColor: '#F7F7F7', borderWidth: 1, borderColor: '#E0E0E0', borderRadius: 8, padding: 10, fontSize: 12, height: 64, marginBottom: 14, fontWeight: '300' }}
              />

              <TouchableOpacity
                onPress={handleAddNewProduct}
                style={{ backgroundColor: '#2E7D32', paddingVertical: 12, borderRadius: 8, alignItems: 'center' }}
              >
                <Text style={{ color: '#fff', fontSize: 14, fontWeight: '400' }}>บันทึกและวางขายผลผลิต</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Slide Purchase Sheet */}
      <ProductSlideSheet
        visible={sheetVisible}
        product={selectedProductForSheet}
        onClose={() => setSheetVisible(false)}
        onAddToCart={(p, qty, variant) => {
          addItem({
            product_id: p.id,
            name: `${p.name} (${variant.name})`,
            price: Math.round(p.price * variant.priceMultiplier),
            image_url: p.image_url,
            maxQty: p.stock,
          });
          if (qty > 1) {
            setQty(p.id, qty);
          }
          setSheetVisible(false);
          Alert.alert('เพิ่มลงตะกร้าแล้ว', p.name);
        }}
        onBuyNow={(p, qty, variant) => {
          addItem({
            product_id: p.id,
            name: `${p.name} (${variant.name})`,
            price: Math.round(p.price * variant.priceMultiplier),
            image_url: p.image_url,
            maxQty: p.stock,
          });
          if (qty > 1) {
            setQty(p.id, qty);
          }
          setSheetVisible(false);
          router.push('/(tabs)/cart');
        }}
      />

      <BottomNavigation />
    </View>
  );
}
