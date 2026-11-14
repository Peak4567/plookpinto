import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import ProductSlideSheet from '../../../components/ProductSlideSheet';
import { ReviewList } from '../../../components/ReviewList';
import { StarRating } from '../../../components/StarRating';
import { getProductById } from '../../../lib/api/products';
import { getProductReviews, type ReviewItem, type ReviewSummary } from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';
import { firstParam } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
const SCREEN_WIDTH = Dimensions.get('window').width;

interface ProductData {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  shop_name: string | null;
  shop_id?: number | null;
  stock?: number;
}

const APPROVED_STATUS = 'อนุมัติ';
const REVIEW_PAGE_SIZE = 10;

export default function ProductDetailScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    name: string | string[];
    price: string | string[];
    image_url: string | string[];
    shop_name: string | string[];
  }>();

  const id = firstParam(rawParams.id);
  const paramName = firstParam(rawParams.name);
  const paramPrice = firstParam(rawParams.price);
  const paramImage = firstParam(rawParams.image_url);
  const paramShopName = firstParam(rawParams.shop_name);

  const buildParamProduct = (): ProductData | null =>
    paramName && paramPrice
      ? {
          id: Number(id) || 0,
          name: paramName,
          price: Number(paramPrice) || 0,
          image_url: paramImage || null,
          shop_name: paramShopName || null,
        }
      : null;

  const [sheetVisible, setSheetVisible] = useState(false);
  const [product, setProduct] = useState<ProductData | null>(buildParamProduct());
  const [isLoading, setIsLoading] = useState(!product);
  const [notFound, setNotFound] = useState(!product && !id);
  // true only once a fresh row for the CURRENT id has been successfully fetched.
  // Stock/status are unknown until then, so add-to-cart must stay disabled.
  const [freshLoaded, setFreshLoaded] = useState(false);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    // Reset to the params for the (possibly new) id so a stale product from a
    // previous id never lingers while the fresh fetch is in flight.
    const paramProduct = buildParamProduct();
    setProduct(paramProduct);
    setNotFound(!paramProduct && !id);
    setFreshLoaded(false);
    setFetchFailed(false);

    if (!id) {
      setIsLoading(false);
      return;
    }

    let isActive = true;
    setIsLoading(!paramProduct);

    (async () => {
      const { data, error } = await getProductById(id, [
        'id',
        'name',
        'price',
        'image_url',
        'shop_name',
        'shop_id',
        'stock',
        'status',
      ]);

      if (!isActive) return;

      if (error) {
        // Fetch failed: keep showing params (if any) without crashing, but
        // stock/status stay unknown so actions remain disabled until retry.
        setFetchFailed(true);
        if (!paramProduct) setNotFound(true);
      } else if (!data || data.status !== APPROVED_STATUS) {
        setNotFound(true);
      } else {
        setProduct({
          id: data.id,
          name: data.name,
          price: Number(data.price),
          image_url: data.image_url,
          shop_name: data.shop_name ?? null,
          shop_id: data.shop_id ?? null,
          stock: data.stock ?? undefined,
        });
        setNotFound(false);
        setFreshLoaded(true);
      }
      setIsLoading(false);
    })();

    return () => {
      isActive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retryKey]);

  // Reviews for this product (get_product_reviews). Declared before the early returns below.
  const reviewProductId = Number(id) > 0 ? Number(id) : null;
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  // Latest-request guard: a slow page for a previous product/offset never overwrites newer data.
  const reviewsReqRef = useRef(0);

  const loadReviews = useCallback(async (productId: number, offset: number) => {
    const reqId = ++reviewsReqRef.current;
    const isFirstPage = offset === 0;
    if (isFirstPage) {
      setReviewsLoading(true);
      setReviewsError(false);
    } else {
      setReviewsLoadingMore(true);
    }
    try {
      const res = await getProductReviews({ p_product_id: productId, p_limit: REVIEW_PAGE_SIZE, p_offset: offset });
      if (reqId !== reviewsReqRef.current) return;
      setReviewSummary(res.summary);
      setReviewItems((prev) => (isFirstPage ? res.items : [...prev, ...res.items]));
      setReviewsHasMore(res.items.length === REVIEW_PAGE_SIZE);
    } catch (err) {
      if (reqId !== reviewsReqRef.current) return;
      // First-page failure replaces the list with a retry state; a failed "load more" keeps the
      // items already shown and leaves the "ดูรีวิวเพิ่มเติม" button for another try.
      if (isFirstPage) setReviewsError(true);
      console.error('โหลดรีวิวสินค้าไม่สำเร็จ:', toThaiMessage(err));
    } finally {
      if (reqId === reviewsReqRef.current) {
        setReviewsLoading(false);
        setReviewsLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    setReviewSummary(null);
    setReviewItems([]);
    setReviewsHasMore(false);
    if (reviewProductId === null) {
      setReviewsLoading(false);
      return;
    }
    void loadReviews(reviewProductId, 0);
  }, [reviewProductId, loadReviews]);

  if (isLoading && !product) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="small" color={colors.brand} />
      </View>
    );
  }

  if (notFound || !product) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-8">
        <Ionicons name="alert-circle-outline" size={40} color={colors.ink4} />
        <Text className="font-kanit-medium text-ink-3 text-body mt-4 text-center">ไม่พบสินค้า</Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-5 bg-brand px-6 py-2.5 rounded-card">
          <Text className="font-kanit-medium text-white text-body">กลับ</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const price = product.price;
  const stock = typeof product.stock === 'number' ? product.stock : undefined;
  const isOutOfStock = typeof stock === 'number' && stock <= 0;
  // While the fresh row hasn't loaded (still loading or last fetch failed),
  // stock/status are unknown — block adding to cart entirely.
  const actionsDisabled = !freshLoaded || isOutOfStock;
  const shopId = typeof product.shop_id === 'number' ? product.shop_id : null;

  return (
    <View className="flex-1 bg-brand-soft">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>

        {/* ── Product Image ── */}
        <View style={{ position: 'relative' }}>
          {product.image_url ? (
            <Image
              source={{ uri: product.image_url }}
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              resizeMode="cover"
              className="bg-page"
            />
          ) : (
            <View
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              className="bg-page items-center justify-center"
            >
              <Ionicons name="image-outline" size={36} color={colors.ink4} />
            </View>
          )}
          <TouchableOpacity
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="ย้อนกลับ"
            style={{
              position: 'absolute', top: 48, left: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Ionicons name="arrow-back" size={15} color={colors.card} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/cart')}
            accessibilityRole="button"
            accessibilityLabel="ตะกร้าสินค้า"
            style={{
              position: 'absolute', top: 48, right: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <Ionicons name="basket-outline" size={15} color={colors.card} />
          </TouchableOpacity>
        </View>

        {/* ── Price & Name ── */}
        <View className="px-4 pt-4 pb-3 bg-white mb-2">
          <Text className="font-kanit-medium text-brand text-h1">฿{price.toLocaleString()}</Text>
          <Text className="font-kanit-medium text-brand-dark text-title leading-6 mt-1">{product.name}</Text>

          <View className="flex-row items-center justify-between mt-3 pt-3 border-t border-brand-soft">
            {reviewSummary && reviewSummary.count > 0 && reviewSummary.avg_rating !== null ? (
              <View className="flex-row items-center" style={{ gap: 4 }}>
                <StarRating value={reviewSummary.avg_rating} size={12} />
                <Text className="font-kanit-medium text-small text-ink-2">{reviewSummary.avg_rating.toFixed(1)}</Text>
                <Text className="font-kanit text-ink-3 text-small">({reviewSummary.count} รีวิว)</Text>
              </View>
            ) : (
              <Text className="font-kanit text-ink-3 text-small">ยังไม่มีรีวิว</Text>
            )}
            {typeof stock === 'number' && (
              <Text className={`font-kanit text-small ${stock > 0 ? 'text-brand' : 'text-sale'}`}>
                {stock > 0 ? `คงเหลือ ${stock} ชิ้น` : 'สินค้าหมด'}
              </Text>
            )}
          </View>
        </View>

        {/* ── Shop ── */}
        <TouchableOpacity
          onPress={() =>
            shopId !== null
              ? router.push({ pathname: '/(tabs)/manage-shop', params: { shop_id: String(shopId) } })
              : router.back()
          }
          accessibilityRole="button"
          accessibilityLabel={`ไปที่ร้าน ${product.shop_name ?? 'ร้านค้า'}`}
          className="bg-white px-4 py-3 flex-row items-center mb-2"
        >
          <View className="w-10 h-10 rounded-full bg-brand-soft items-center justify-center mr-3">
            <Ionicons name="leaf-outline" size={17} color={colors.brand} />
          </View>
          <View className="flex-1">
            <Text className="font-kanit-medium text-brand-dark text-body">{product.shop_name ?? 'ร้านค้า'}</Text>
          </View>
          <Text className="font-kanit text-brand text-small mr-2">ไปที่ร้านค้า</Text>
          <Ionicons name="chevron-forward" size={12} color={colors.brand} />
        </TouchableOpacity>

        {/* ── Reviews ── */}
        <View className="bg-white px-4 py-4">
          <View className="flex-row items-center mb-3">
            <View className="w-1 h-4 bg-brand rounded-sm mr-2" />
            <Text className="font-kanit-medium text-brand-dark text-body">รีวิวจากผู้ซื้อ</Text>
          </View>
          <ReviewList
            summary={reviewSummary}
            items={reviewItems}
            loading={reviewsLoading}
            loadingMore={reviewsLoadingMore}
            hasMore={reviewsHasMore}
            error={reviewsError}
            onRetry={() => {
              if (reviewProductId !== null) void loadReviews(reviewProductId, reviewItems.length);
            }}
            onLoadMore={() => {
              if (reviewProductId !== null) void loadReviews(reviewProductId, reviewItems.length);
            }}
          />
        </View>

      </ScrollView>

      {/* ── Bottom Action ── */}
      <View
        className="bg-white px-4 pt-3 pb-8"
        style={{ borderTopWidth: 1, borderTopColor: colors.brandSoft }}
      >
        {fetchFailed && (
          <TouchableOpacity
            onPress={() => setRetryKey((k) => k + 1)}
            className="mb-2 items-center"
          >
            <Text className="font-kanit text-sale text-small">
              โหลดข้อมูลสินค้าไม่สำเร็จ — ลองใหม่
            </Text>
          </TouchableOpacity>
        )}
        <View className="flex-row" style={{ gap: 10 }}>
          <TouchableOpacity
            className="flex-1 py-3 rounded-card bg-brand-soft border border-brand items-center flex-row justify-center"
            disabled={actionsDisabled}
            style={actionsDisabled ? { opacity: 0.5 } : undefined}
            accessibilityRole="button"
            onPress={() => setSheetVisible(true)}
          >
            <Ionicons name="cart-outline" size={15} color={colors.brand} />
            <Text className="font-kanit-medium text-brand text-body ml-2">
              {isOutOfStock ? 'สินค้าหมด' : 'เพิ่มลงตะกร้า'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="flex-1 py-3 rounded-card bg-brand items-center"
            disabled={actionsDisabled}
            style={actionsDisabled ? { opacity: 0.5 } : undefined}
            accessibilityRole="button"
            onPress={() => setSheetVisible(true)}
          >
            <Text className="font-kanit-medium text-white text-body">
              {isOutOfStock ? 'สินค้าหมด' : 'ซื้อเลย'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {freshLoaded && (
        <ProductSlideSheet
          visible={sheetVisible}
          product={{
            id: product.id,
            name: product.name,
            price: product.price,
            image_url: product.image_url,
            stock: product.stock,
            shop_name: product.shop_name,
            shop_id: product.shop_id,
          }}
          onClose={() => setSheetVisible(false)}
          hideDetailLink
        />
      )}
    </View>
  );
}
