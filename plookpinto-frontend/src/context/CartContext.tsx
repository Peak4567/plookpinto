import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { roundMoney } from '../lib/validate';

export interface CartItem {
  product_id: number;
  name: string;
  price: number;
  image_url: string | null;
  qty: number;
}

interface CartContextValue {
  items: CartItem[];
  loaded: boolean;
  /** Returns false when the item could not be added (stock limit reached). */
  addItem: (item: Omit<CartItem, 'qty'> & { maxQty?: number }) => boolean;
  removeItem: (productId: number) => void;
  setQty: (productId: number, qty: number) => void;
  clearCart: () => void;
  /** Replaces all items (used after revalidating prices/stock against the DB). */
  replaceItems: (items: CartItem[]) => void;
  subtotal: number;
  totalQty: number;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);
const STORAGE_KEY = 'plookpinto_cart';

function isValidCartItem(x: any): x is CartItem {
  return (
    x &&
    typeof x === 'object' &&
    Number.isFinite(x.product_id) &&
    Number.isFinite(x.price) &&
    Number.isInteger(x.qty) &&
    x.qty >= 1
  );
}

/** Drops corrupt entries from persisted data so one bad row cannot break the cart screen. */
function sanitizeItems(parsed: unknown): CartItem[] {
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isValidCartItem);
}

/**
 * Removes the persisted cart (used on logout, so the next account does not inherit it).
 * The cart is kept in AsyncStorage: SecureStore has a ~2 KB per-value limit that a large cart
 * exceeds (design F.1). The legacy SecureStore copy is removed as well.
 */
export async function clearPersistedCart(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    await SecureStore.deleteItemAsync(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  // State updaters may run lazily, so every mutator reads and writes the latest items through this ref.
  // Consecutive calls within the same tick then see each other and none overwrites another with stale data.
  const itemsRef = useRef<CartItem[]>(items);

  const commit = useCallback((next: CartItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        let stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (!stored) {
          // One-time migration from the legacy SecureStore cart (before the AsyncStorage move).
          const legacy = await SecureStore.getItemAsync(STORAGE_KEY).catch(() => null);
          if (legacy) {
            stored = legacy;
            await SecureStore.deleteItemAsync(STORAGE_KEY).catch(() => undefined);
          }
        }
        if (stored) {
          // Go through commit() so itemsRef sees the restored cart; items added before the load
          // finished win over stored lines for the same product.
          const restored = sanitizeItems(JSON.parse(stored));
          const current = itemsRef.current;
          const currentIds = new Set(current.map((i) => i.product_id));
          commit([...restored.filter((i) => !currentIds.has(i.product_id)), ...current]);
        }
      } catch {
        // ignore corrupt cart data
      } finally {
        setLoaded(true);
      }
    })();
  }, [commit]);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {});
  }, [items, loaded]);

  const addItem: CartContextValue['addItem'] = useCallback(
    (item) => {
      const { maxQty, ...rest } = item;
      const price = Number(rest.price);
      const prev = itemsRef.current;
      const existing = prev.find((i) => i.product_id === rest.product_id);

      if (typeof maxQty === 'number' && (existing?.qty ?? 0) >= maxQty) {
        return false;
      }

      const next = existing
        ? prev.map((i) => (i.product_id === rest.product_id ? { ...i, qty: i.qty + 1 } : i))
        : [...prev, { ...rest, price, qty: 1 }];

      commit(next);
      return true;
    },
    [commit]
  );

  const removeItem: CartContextValue['removeItem'] = useCallback(
    (productId) => {
      commit(itemsRef.current.filter((i) => i.product_id !== productId));
    },
    [commit]
  );

  const setQty: CartContextValue['setQty'] = useCallback(
    (productId, qty) => {
      if (!Number.isFinite(qty)) return;
      const flooredQty = Math.floor(qty);
      if (flooredQty <= 0) {
        commit(itemsRef.current.filter((i) => i.product_id !== productId));
        return;
      }
      const cappedQty = Math.min(flooredQty, 999);
      commit(itemsRef.current.map((i) => (i.product_id === productId ? { ...i, qty: cappedQty } : i)));
    },
    [commit]
  );

  const clearCart = useCallback(() => commit([]), [commit]);

  const replaceItems = useCallback((next: CartItem[]) => commit(sanitizeItems(next)), [commit]);

  const subtotal = useMemo(
    () => roundMoney(items.reduce((sum, i) => sum + i.price * i.qty, 0)),
    [items]
  );
  const totalQty = useMemo(() => items.reduce((sum, i) => sum + i.qty, 0), [items]);

  const value = useMemo<CartContextValue>(
    () => ({ items, loaded, addItem, removeItem, setQty, clearCart, replaceItems, subtotal, totalQty }),
    [items, loaded, addItem, removeItem, setQty, clearCart, replaceItems, subtotal, totalQty]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within a CartProvider');
  return ctx;
}
