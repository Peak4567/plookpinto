import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ReviewList } from '../../../components/ReviewList';
import ProductSlideSheet, { ProductSlideSheetItem } from '../../../components/ProductSlideSheet';
import { useCart } from '../../../context/CartContext';
import { productStore, ProductItem } from '../../../lib/store/productsStore';
import { firstParam } from '../../../lib/validate';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function ProductDetailScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    name: string | string[];
    price: string | string[];
    image_url: string | string[];
    shop_name: string | string[];
  }>();

  const { addItem, setQty } = useCart();
  const id = firstParam(rawParams.id);
  const paramIdNum = Number(id) || 101;

  // ดึงข้อมูลสินค้าจาก Store (มีภาพหลายภาพ + สต็อกแบบเรียลไทม์)
  const storeProduct = productStore.getProductById(paramIdNum);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [liked, setLiked] = useState(false);

  const fallbackProduct: ProductItem = {
    id: paramIdNum,
    name: firstParam(rawParams.name) || 'ชุดผักสลัดออร์แกนิก 5 สี ปลูกปิ่นโต',
    price: Number(firstParam(rawParams.price)) || 249,
    original_price: 320,
    discount_percent: 22,
    stock: 45,
    sold_count: 1240,
    rating: 4.9,
    review_count: 312,
    shop_name: firstParam(rawParams.shop_name) || 'ร้านปลูกปิ่นโต (Official Store)',
    shop_id: 1,
    shop_badge: 'mall',
    image_url: firstParam(rawParams.image_url) || 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80',
    images: [
      firstParam(rawParams.image_url) || 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80',
      'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=800&q=80',
      'https://images.unsplash.com/photo-1556801712-76c8eb07bbc9?w=800&q=80',
      'https://images.unsplash.com/photo-1506484381205-f7945653044d?w=800&q=80',
    ],
    description: 'ผลผลิตอินทรีย์สดจากแปลง ปลอดภัย ได้มาตรฐาน GAP และ Organic Thailand เก็บสดเช้าวันจัดส่ง ทานสดกรอบอร่อย',
    category: 'ผัก',
    origin: 'ฟาร์มปลูกปิ่นโต',
    is_organic: true,
  };

  const product = storeProduct || fallbackProduct;

  const imagesList = product.images && product.images.length > 0 ? product.images : [product.image_url];

  const sheetItem: ProductSlideSheetItem = {
    id: product.id,
    name: product.name,
    price: product.price,
    original_price: product.original_price,
    discount_percent: product.discount_percent,
    image_url: product.image_url,
    images: product.images,
    shop_name: product.shop_name,
    shop_id: product.shop_id,
    shop_badge: product.shop_badge,
    stock: product.stock,
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F5F5F5' }}>
      {/* Floating Header */}
      <View style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingTop: 46,
        paddingBottom: 10,
        backgroundColor: 'rgba(255,255,255,0.85)',
        borderBottomWidth: 1,
        borderBottomColor: '#f0f0f0',
      }}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.06)', alignItems: 'center', justifyContent: 'center' }}
        >
          <FontAwesome name="arrow-left" size={15} color="#333" />
        </TouchableOpacity>

        <Text style={{ fontSize: 14, color: '#333', fontWeight: '400', maxWidth: '60%' }} numberOfLines={1}>
          {product.name}
        </Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <TouchableOpacity onPress={() => setLiked(!liked)}>
            <FontAwesome name={liked ? 'heart' : 'heart-o'} size={20} color={liked ? '#2E7D32' : '#555'} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push('/(tabs)/cart')}>
            <FontAwesome name="shopping-basket" size={20} color="#555" />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 88, paddingBottom: 80 }}>
        {/* Multi-Image Gallery Carousel (รองรับรูปภาพหลายรูป ไม่จำกัดจำนวน) */}
        <View style={{ position: 'relative', width: SCREEN_WIDTH, height: 320, backgroundColor: '#fff' }}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
              setActiveImageIndex(idx);
            }}
          >
            {imagesList.map((img, i) => (
              <View key={i} style={{ width: SCREEN_WIDTH, height: 320 }}>
                <Image source={{ uri: img }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              </View>
            ))}
          </ScrollView>

          {/* Image Counter Badge แบบ Shopee เช่น 1/4 */}
          <View style={{
            position: 'absolute',
            bottom: 12,
            right: 14,
            backgroundColor: 'rgba(0,0,0,0.6)',
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 12,
          }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '300' }}>
              {activeImageIndex + 1}/{imagesList.length}
            </Text>
          </View>
        </View>

        {/* Price & Name Box (Organic Green Agriculture Style) */}
        <View style={{ backgroundColor: '#fff', padding: 16, marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={{ fontSize: 26, color: '#2E7D32', fontWeight: '500' }}>
              ฿{product.price.toLocaleString()}
            </Text>
            {product.original_price ? (
              <Text style={{ fontSize: 14, color: '#999', textDecorationLine: 'line-through', fontWeight: '300' }}>
                ฿{product.original_price.toLocaleString()}
              </Text>
            ) : null}
            {product.discount_percent ? (
              <View style={{ backgroundColor: '#E8F5E9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 3 }}>
                <Text style={{ color: '#2E7D32', fontSize: 11, fontWeight: '400' }}>-{product.discount_percent}%</Text>
              </View>
            ) : null}
          </View>

          <Text style={{ fontSize: 16, color: '#1B5E20', marginTop: 8, lineHeight: 23, fontWeight: '400' }}>
            {product.name}
          </Text>

          {/* Rating, Sold & Stock */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f5f5f5' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <FontAwesome name="star" size={13} color="#2E7D32" />
              <Text style={{ fontSize: 12, color: '#222', fontWeight: '400' }}>{product.rating}</Text>
              <Text style={{ fontSize: 12, color: '#999', fontWeight: '300' }}>({product.review_count} รีวิว)</Text>
            </View>

            <Text style={{ fontSize: 12, color: '#777', fontWeight: '300' }}>
              ขายแล้ว {product.sold_count} ชิ้น
            </Text>

            <Text style={{ fontSize: 12, color: product.stock > 0 ? '#2E7D32' : '#D32F2F', fontWeight: '400' }}>
              คลัง: {product.stock} ชิ้น
            </Text>
          </View>
        </View>

        {/* Store Info Banner */}
        <View style={{ backgroundColor: '#fff', padding: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#E8F5E9', alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
              <FontAwesome name="leaf" size={20} color="#2E7D32" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 14, color: '#1B5E20', fontWeight: '500' }}>{product.shop_name}</Text>
                {product.shop_badge === 'mall' ? (
                  <View style={{ backgroundColor: '#1B5E20', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 }}>
                    <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400' }}>ทางการ</Text>
                  </View>
                ) : (
                  <View style={{ backgroundColor: '#2E7D32', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3 }}>
                    <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400' }}>แนะนำ</Text>
                  </View>
                )}
              </View>
              <Text style={{ fontSize: 11, color: '#68886A', marginTop: 2, fontWeight: '300' }}>📍 {product.origin}</Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => router.push(`/(tabs)/manage-shop?shop_id=${product.shop_id || 1}` as any)}
            style={{ borderWidth: 1, borderColor: '#2E7D32', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, backgroundColor: '#E8F5E9' }}
          >
            <Text style={{ fontSize: 12, color: '#2E7D32', fontWeight: '400' }}>ไปที่ร้านค้า</Text>
          </TouchableOpacity>
        </View>

        {/* Product Details & Description */}
        <View style={{ backgroundColor: '#fff', padding: 16, marginBottom: 8 }}>
          <Text style={{ fontSize: 14, color: '#1B5E20', fontWeight: '500', marginBottom: 10 }}>รายละเอียดผลผลิต</Text>
          <Text style={{ fontSize: 13, color: '#555', lineHeight: 22, fontWeight: '300' }}>
            {product.description}
          </Text>

          <View style={{ marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#f5f5f5', gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: '#888', fontWeight: '300' }}>หมวดหมู่</Text>
              <Text style={{ fontSize: 12, color: '#333', fontWeight: '400' }}>{product.category}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: '#888', fontWeight: '300' }}>แหล่งกำเนิด</Text>
              <Text style={{ fontSize: 12, color: '#333', fontWeight: '400' }}>{product.origin}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: '#888', fontWeight: '300' }}>มาตรฐาน</Text>
              <Text style={{ fontSize: 12, color: '#2E7D32', fontWeight: '400' }}>อินทรีย์ ปลอดภัย 100%</Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Organic Bottom Bar: Chat + Add to Cart + Buy Now */}
      <View style={{
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 60,
        backgroundColor: '#fff',
        borderTopWidth: 1,
        borderTopColor: '#E8F2E8',
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        gap: 8,
      }}>
        {/* Chat with Store / AI Assistant */}
        <TouchableOpacity
          onPress={() => router.push(`/(tabs)/chat?shop_name=${encodeURIComponent(product.shop_name)}` as any)}
          style={{ width: 50, alignItems: 'center', justifyContent: 'center' }}
        >
          <FontAwesome name="comments-o" size={20} color="#2E7D32" />
          <Text style={{ fontSize: 9.5, color: '#2E7D32', marginTop: 2, fontWeight: '300' }}>แชทเลย</Text>
        </TouchableOpacity>

        {/* Add to Cart */}
        <TouchableOpacity
          onPress={() => setSheetVisible(true)}
          disabled={product.stock <= 0}
          style={{
            flex: 1,
            backgroundColor: '#E8F5E9',
            borderWidth: 1,
            borderColor: '#2E7D32',
            height: 42,
            borderRadius: 6,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 6,
            opacity: product.stock <= 0 ? 0.5 : 1,
          }}
        >
          <FontAwesome name="cart-plus" size={15} color="#2E7D32" />
          <Text style={{ fontSize: 13, color: '#2E7D32', fontWeight: '400' }}>เพิ่มลงรถเข็น</Text>
        </TouchableOpacity>

        {/* Buy Now (เด้งไปหน้าชำระเงินทันที) */}
        <TouchableOpacity
          onPress={() => setSheetVisible(true)}
          disabled={product.stock <= 0}
          style={{
            flex: 1,
            backgroundColor: product.stock > 0 ? '#2E7D32' : '#ccc',
            height: 42,
            borderRadius: 6,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: 13, color: '#fff', fontWeight: '400' }}>
            {product.stock > 0 ? 'สั่งซื้อผลผลิตทันที' : 'ผลผลิตหมด'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Slide-Up Purchase Sheet */}
      <ProductSlideSheet
        visible={sheetVisible}
        product={sheetItem}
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
    </View>
  );
}
