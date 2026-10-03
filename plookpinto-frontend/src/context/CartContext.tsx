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
  addItem: (item: Omit<CartItem, 'qty'> & { maxQty?: number }) => boolean;
  removeItem: (productId: number) => void;
  setQty: (productId: number, qty: number) => void;
  clearCart: () => void;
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

function sanitizeItems(parsed: unknown): CartItem[] {
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isValidCartItem);
}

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

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          setItems(sanitizeItems(JSON.parse(stored)));
        } else {
          // one-time migration from legacy SecureStore cart
          const legacy = await SecureStore.getItemAsync(STORAGE_KEY);
          if (legacy) {
            const migrated = sanitizeItems(JSON.parse(legacy));
            setItems(migrated);
            await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
            try {
              await SecureStore.deleteItemAsync(STORAGE_KEY);
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // ignore corrupt cart data
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {});
  }, [items, loaded]);

  // State updaters may run lazily, so the stock check reads the latest committed items from a ref.
  const itemsRef = useRef<CartItem[]>(items);
  itemsRef.current = items;

  const addItem: CartContextValue['addItem'] = useCallback((item) => {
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
  }, []);

  // Every mutator commits through the ref synchronously so consecutive calls within the same tick
  // see each other and none of them overwrites another with stale data.
  const commit = (next: CartItem[]) => {
    itemsRef.current = next;
    setItems(next);
  };

  const removeItem: CartContextValue['removeItem'] = useCallback((productId) => {
    commit(itemsRef.current.filter((i) => i.product_id !== productId));
  }, []);

  const setQty: CartContextValue['setQty'] = useCallback((productId, qty) => {
    if (!Number.isFinite(qty)) return;
    const flooredQty = Math.floor(qty);
    if (flooredQty <= 0) {
      commit(itemsRef.current.filter((i) => i.product_id !== productId));
      return;
    }
    const cappedQty = Math.min(flooredQty, 999);
    commit(itemsRef.current.map((i) => (i.product_id === productId ? { ...i, qty: cappedQty } : i)));
  }, []);

  const clearCart = useCallback(() => commit([]), []);

  const replaceItems = useCallback((newItems: CartItem[]) => commit(newItems), []);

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
