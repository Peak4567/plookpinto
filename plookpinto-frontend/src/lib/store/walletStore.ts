// beta-v.1.0.0: Shared Wallet & Customer Credit Store for Shopee-style PlookPintoPay
// Allows Admin to top-up customer balance and simulate purchases with instant checkout/cart sync.

type WalletListener = () => void;

class WalletStore {
  private balance: number = 2500;
  private coins: number = 180;
  private listeners: Set<WalletListener> = new Set();

  getBalance(): number {
    return this.balance;
  }

  getCoins(): number {
    return this.coins;
  }

  topUp(amount: number) {
    if (amount > 0) {
      this.balance += amount;
      this.notify();
    }
  }

  deduct(amount: number): boolean {
    if (this.balance >= amount) {
      this.balance -= amount;
      this.notify();
      return true;
    }
    return false;
  }

  subscribe(listener: WalletListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((cb) => cb());
  }
}

export const walletStore = new WalletStore();
