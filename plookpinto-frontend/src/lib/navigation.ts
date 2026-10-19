import type { useRouter } from 'expo-router';

export interface ProductDetailParams {
  id: number | string;
  name: string;
  price: number | string;
  image_url?: string | null;
  shop_name?: string | null;
}

/** Navigate to the shared product detail screen. */
export function openProductDetail(
  router: ReturnType<typeof useRouter>,
  item: ProductDetailParams
): void {
  router.push({
    pathname: '/(tabs)/manage-shop/product',
    params: {
      id: String(item.id),
      name: item.name,
      price: String(item.price),
      image_url: item.image_url ?? '',
      shop_name: item.shop_name ?? '',
    },
  });
}
