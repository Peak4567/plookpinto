import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';
import { GradientHeader } from './ui/GradientHeader';
import { SearchPill } from './ui/SearchPill';
import { Badge } from './ui/Badge';
import { useCart } from '../context/CartContext';
import { colors } from '../theme/tokens';

export interface HeaderProps {
  /** Extra content rendered below the search row, still inside the gradient (e.g. the home quick
   * shortcuts row). */
  footer?: React.ReactNode;
  /** Passed to `GradientHeader`: how far the pink continues below the header. */
  tail?: number;
}

/**
 * Home header: tall pink gradient that melts into the page, a full-width search capsule (navigates to `/search`), and a
 * cart icon with an item-count badge. No logo row — see "แผนปรับ UI" phase 1, ยกเลิกแถวโลโก้.
 */
export default function Header({ footer, tail }: HeaderProps) {
  const router = useRouter();
  const { totalQty } = useCart();

  return (
    <GradientHeader tail={tail}>
      <View className="flex-row items-center px-4 py-3" style={{ gap: 10 }}>
        <View className="flex-1">
          <SearchPill onPress={() => router.push('/search')} />
        </View>
        <TouchableOpacity
          onPress={() => router.push('/cart')}
          style={{ position: 'relative' }}
          accessibilityRole="button"
          accessibilityLabel={totalQty > 0 ? `ตะกร้าสินค้า ${totalQty} รายการ` : 'ตะกร้าสินค้า'}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="bag-handle-outline" size={26} color={colors.ink2} />
          {totalQty > 0 && (
            <View style={{ position: 'absolute', top: -6, right: -8 }}>
              <Badge variant="count" value={totalQty} />
            </View>
          )}
        </TouchableOpacity>
      </View>
      {footer}
    </GradientHeader>
  );
}
