import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
import { useAuth } from '../../../context/AuthContext';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { toThaiMessage } from '../../../lib/errors';
import {
  createWalletTopup,
  getMyWallet,
  getWalletTopupStatus,
  type TopupQrData,
  type WalletGatewayId,
  type WalletGatewayStatus,
  type WalletTransaction,
} from '../../../lib/wallet';
import { colors } from '../../../theme/tokens';

const PRESET_AMOUNTS = [100, 300, 500, 1000];
const POLL_MS = 4000;

function formatMoney(n: number): string {
  return `฿${Number(n || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export default function WalletScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();
  const { refreshProfile } = useAuth();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [gateways, setGateways] = useState<WalletGatewayStatus[]>([]);

  const [selectedProvider, setSelectedProvider] = useState<WalletGatewayId>('kbank_qr');
  const [amountInput, setAmountInput] = useState('');
  const [creatingQr, setCreatingQr] = useState(false);

  const [activeTopup, setActiveTopup] = useState<TopupQrData | null>(null);
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  const [topupSuccessAmount, setTopupSuccessAmount] = useState<number | null>(null);
  const pollingRef = useRef(false);

  const loadWallet = useCallback(async () => {
    if (!ready) return;
    try {
      const data = await getMyWallet();
      setBalance(data.balance);
      setTransactions(data.transactions);
      setGateways(data.gateways);
    } catch (err) {
      Alert.alert('โหลดข้อมูลกระเป๋าเงินไม่สำเร็จ', toThaiMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [ready]);

  useFocusEffect(
    useCallback(() => {
      void loadWallet();
    }, [loadWallet])
  );

  // Countdown + auto-polling when a QR top-up is active
  useEffect(() => {
    if (!activeTopup || activeTopup.status !== 'pending') return;

    const tick = setInterval(() => {
      const left = new Date(activeTopup.expires_at).getTime() - Date.now();
      setRemainingMs(left);
      if (left <= 0) {
        setActiveTopup((prev) => (prev ? { ...prev, status: 'expired' } : null));
      }
    }, 1000);

    const poll = setInterval(async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      try {
        const statusRes = await getWalletTopupStatus(activeTopup.id);
        if (statusRes.status === 'paid') {
          setTopupSuccessAmount(statusRes.amount);
          setBalance(statusRes.new_balance);
          setActiveTopup(null);
          await Promise.all([loadWallet(), refreshProfile()]);
        } else if (statusRes.status !== 'pending') {
          setActiveTopup((prev) => (prev ? { ...prev, status: statusRes.status } : null));
        }
      } catch {
        // transient network error; retry on next poll
      } finally {
        pollingRef.current = false;
      }
    }, POLL_MS);

    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [activeTopup, loadWallet, refreshProfile]);

  const kbankGw = gateways.find((g) => g.provider === 'kbank_qr');
  const trueGw = gateways.find((g) => g.provider === 'truemoney_qr');
  const currentGw = selectedProvider === 'kbank_qr' ? kbankGw : trueGw;
  const isSelectedReady = Boolean(currentGw?.ready);

  const handleCreateQr = async () => {
    if (!isSelectedReady) {
      Alert.alert(
        'ระบบยังไม่สามารถใช้งานได้',
        selectedProvider === 'kbank_qr'
          ? 'ช่องทางเติมเงิน QR Payment (ธนาคารกสิกรไทย) ยังไม่สามารถใช้งานได้ในขณะนี้ (รอตั้งค่าและยืนยัน Token ในระบบหลังบ้าน)'
          : 'ช่องทางเติมเงิน TrueMoney QR ยังไม่สามารถใช้งานได้ในขณะนี้ (รอตั้งค่าและยืนยัน Token ในระบบหลังบ้าน)',
      );
      return;
    }

    const num = Number(amountInput.replace(/,/g, '').trim());
    if (!Number.isFinite(num) || num < 1 || num > 100000) {
      Alert.alert('จำนวนเงินไม่ถูกต้อง', 'กรุณากรอกจำนวนเงินระหว่าง 1 ถึง 100,000 บาท');
      return;
    }

    setCreatingQr(true);
    setTopupSuccessAmount(null);
    try {
      const topup = await createWalletTopup(num, selectedProvider);
      setActiveTopup(topup);
      setRemainingMs(new Date(topup.expires_at).getTime() - Date.now());
      setAmountInput('');
    } catch (err) {
      Alert.alert('ไม่สามารถสร้าง QR เติมเงินได้', toThaiMessage(err));
    } finally {
      setCreatingQr(false);
    }
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader
        title="กระเป๋าเงิน PlookPinto"
        tone="main"
        doodles
        tail={140}
        onBackPress={() => router.back()}
      />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadWallet();
            }}
            tintColor={colors.brand}
          />
        }
      >
        {/* Read-only Wallet Balance Card */}
        <View className="bg-brand rounded-sheet p-5 mb-4">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center">
              <Ionicons name="wallet-outline" size={18} color="#FFFFFF" />
              <Text className="font-kanit text-small text-white/90 ml-2">ยอดเงินคงเหลือในกระเป๋า</Text>
            </View>
            <View className="bg-white/20 px-2.5 py-0.5 rounded-full">
              <Text className="font-kanit text-caption text-white">ใช้ซื้อสินค้าได้ทันที</Text>
            </View>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color="#FFFFFF" style={{ marginTop: 14, alignSelf: 'flex-start' }} />
          ) : (
            <Text className="font-kanit-bold text-3xl text-white mt-2">{formatMoney(balance)}</Text>
          )}
          <Text className="font-kanit text-caption text-white/80 mt-1">
            เติมเงินผ่าน QR Payment / TrueMoney หรือผ่านผู้ดูแลระบบ
          </Text>
        </View>

        {/* Top-Up Success Banner */}
        {topupSuccessAmount !== null && (
          <View className="bg-brand-soft border border-brand rounded-card p-4 mb-4 flex-row items-center">
            <Ionicons name="checkmark-circle" size={28} color={colors.brand} />
            <View className="ml-3 flex-1">
              <Text className="font-kanit-medium text-body text-ink">เติมเงินสำเร็จแล้ว!</Text>
              <Text className="font-kanit text-small text-ink-2 mt-0.5">
                เพิ่มยอดเข้ากระเป๋าจำนวน {formatMoney(topupSuccessAmount)} เรียบร้อย
              </Text>
            </View>
          </View>
        )}

        {/* Active QR Code View */}
        {activeTopup && (
          <View className="bg-white rounded-sheet border border-line p-5 mb-4 items-center">
            <View
              className={`px-4 py-1.5 rounded-full mb-3 flex-row items-center ${
                activeTopup.provider === 'kbank_qr' ? 'bg-brand' : 'bg-orange-500'
              }`}
            >
              <Ionicons name="qr-code-outline" size={14} color="#FFFFFF" />
              <Text className="font-kanit-medium text-small text-white ml-1.5">
                {activeTopup.provider === 'kbank_qr' ? 'KBank QR Payment' : 'TrueMoney QR'}
              </Text>
            </View>

            <Text className="font-kanit text-small text-ink-3">ยอดเติมเงิน</Text>
            <Text className="font-kanit-bold text-3xl text-brand mt-1">{formatMoney(activeTopup.amount)}</Text>

            <TouchableOpacity
              onPress={async () => {
                await Clipboard.setStringAsync(activeTopup.amount.toFixed(2));
                Alert.alert('คัดลอกแล้ว', `ยอดเติมเงิน ฿${activeTopup.amount.toFixed(2)}`);
              }}
              className="flex-row items-center mt-1"
            >
              <Ionicons name="copy-outline" size={11} color={colors.ink3} />
              <Text className="font-kanit text-caption text-ink-3 ml-1">คัดลอกยอด · รายการ #{activeTopup.id}</Text>
            </TouchableOpacity>

            <View className="bg-white border-2 border-line rounded-sheet p-4 mt-4 items-center justify-center">
              <QRCode value={activeTopup.qr_payload || ' '} size={220} color={colors.ink} backgroundColor={colors.card} />
            </View>

            {activeTopup.status === 'pending' ? (
              <>
                {remainingMs !== null && (
                  <View className="flex-row items-center mt-4 bg-warn-soft border border-amber-200 rounded-full px-4 py-1.5">
                    <Ionicons name="time-outline" size={13} color={colors.warn} />
                    <Text className="font-kanit-medium text-small text-warn ml-1.5">
                      สแกนชำระภายใน {formatCountdown(remainingMs)}
                    </Text>
                  </View>
                )}
                <View className="flex-row items-center mt-3">
                  <ActivityIndicator size="small" color={colors.brand} />
                  <Text className="font-kanit text-caption text-ink-3 ml-2">กำลังรอการยืนยันยอดเงินอัตโนมัติ...</Text>
                </View>
              </>
            ) : (
              <Text className="font-kanit-medium text-small text-sale mt-4">
                QR Code หมดอายุหรือไม่สำเร็จ กรุณาสร้างรายการใหม่
              </Text>
            )}

            <TouchableOpacity
              onPress={() => setActiveTopup(null)}
              className="mt-4 px-6 py-2 rounded-card border border-line"
            >
              <Text className="font-kanit-medium text-small text-ink-3">ปิด / สร้างรายการใหม่</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Top-Up Channel & Amount Card */}
        {!activeTopup && (
          <View className="bg-white rounded-sheet border border-line p-4 mb-4">
            <Text className="font-kanit-medium text-body text-ink mb-3">เติมเงินเข้ากระเป๋า</Text>

            {/* Channel Selector */}
            <Text className="font-kanit text-caption text-ink-3 mb-2">เลือกช่องทางการเติมเงิน</Text>
            <View className="flex-row mb-4" style={{ gap: 10 }}>
              {/* KBank QR Payment */}
              <TouchableOpacity
                onPress={() => setSelectedProvider('kbank_qr')}
                activeOpacity={0.85}
                className={`flex-1 rounded-card border p-3 ${
                  selectedProvider === 'kbank_qr' ? 'border-brand bg-brand-soft' : 'border-line bg-page'
                }`}
              >
                <View className="flex-row items-center justify-between mb-1.5">
                  <Ionicons
                    name="qr-code-outline"
                    size={18}
                    color={selectedProvider === 'kbank_qr' ? colors.brand : colors.ink3}
                  />
                  <View
                    className={`px-2 py-0.5 rounded-full ${
                      kbankGw?.ready ? 'bg-brand/15' : 'bg-warn-soft'
                    }`}
                  >
                    <Text
                      className={`font-kanit text-[10px] ${
                        kbankGw?.ready ? 'text-brand' : 'text-warn'
                      }`}
                    >
                      {kbankGw?.ready ? 'พร้อมใช้งาน' : 'ยังไม่พร้อม'}
                    </Text>
                  </View>
                </View>
                <Text className="font-kanit-medium text-small text-ink">QR Payment</Text>
                <Text className="font-kanit text-caption text-ink-3 mt-0.5">ธนาคารกสิกรไทย</Text>
              </TouchableOpacity>

              {/* TrueMoney QR */}
              <TouchableOpacity
                onPress={() => setSelectedProvider('truemoney_qr')}
                activeOpacity={0.85}
                className={`flex-1 rounded-card border p-3 ${
                  selectedProvider === 'truemoney_qr' ? 'border-orange-500 bg-orange-50' : 'border-line bg-page'
                }`}
              >
                <View className="flex-row items-center justify-between mb-1.5">
                  <Ionicons
                    name="wallet-outline"
                    size={18}
                    color={selectedProvider === 'truemoney_qr' ? '#EA580C' : colors.ink3}
                  />
                  <View
                    className={`px-2 py-0.5 rounded-full ${
                      trueGw?.ready ? 'bg-brand/15' : 'bg-warn-soft'
                    }`}
                  >
                    <Text
                      className={`font-kanit text-[10px] ${
                        trueGw?.ready ? 'text-brand' : 'text-warn'
                      }`}
                    >
                      {trueGw?.ready ? 'พร้อมใช้งาน' : 'ยังไม่พร้อม'}
                    </Text>
                  </View>
                </View>
                <Text className="font-kanit-medium text-small text-ink">TrueMoney QR</Text>
                <Text className="font-kanit text-caption text-ink-3 mt-0.5">ทรูมันนี่ วอลเล็ท</Text>
              </TouchableOpacity>
            </View>

            {/* Status Notice when Token is not yet configured/verified */}
            {!isSelectedReady && (
              <View className="bg-warn-soft border border-amber-200 rounded-card p-3 mb-4 flex-row items-start">
                <Ionicons name="alert-circle-outline" size={18} color={colors.warn} style={{ marginTop: 1 }} />
                <View className="ml-2 flex-1">
                  <Text className="font-kanit-medium text-small text-warn">ระบบยังไม่สามารถใช้งานได้</Text>
                  <Text className="font-kanit text-caption text-ink-2 mt-0.5 leading-4">
                    {selectedProvider === 'kbank_qr'
                      ? 'ช่องทาง QR Payment (ธนาคารกสิกรไทย) อยู่ระหว่างรอตั้งค่าและยืนยัน Token จากระบบหลังบ้าน เมื่อพร้อมใช้งานจะสามารถสร้าง QR Code เติมเงินได้ทันที'
                      : 'ช่องทาง TrueMoney QR อยู่ระหว่างรอตั้งค่าและยืนยัน Token จากระบบหลังบ้าน เมื่อพร้อมใช้งานจะสามารถสร้าง QR Code เติมเงินได้ทันที'}
                  </Text>
                </View>
              </View>
            )}

            {/* Amount Input */}
            <Text className="font-kanit text-caption text-ink-3 mb-1.5">ระบุจำนวนเงินที่ต้องการเติม (บาท)</Text>
            <View className="bg-page border border-line rounded-card flex-row items-center px-3.5 py-2.5 mb-3">
              <Text className="font-kanit-bold text-lg text-brand mr-2">฿</Text>
              <TextInput
                value={amountInput}
                onChangeText={setAmountInput}
                keyboardType="decimal-pad"
                placeholder="เช่น 100, 300, 500"
                placeholderTextColor={colors.ink4}
                editable={!creatingQr}
                className="flex-1 font-kanit-medium text-lg text-ink p-0"
              />
            </View>

            {/* Preset Chips */}
            <View className="flex-row flex-wrap mb-4" style={{ gap: 8 }}>
              {PRESET_AMOUNTS.map((amt) => (
                <TouchableOpacity
                  key={amt}
                  onPress={() => setAmountInput(String(amt))}
                  className="px-3.5 py-1.5 rounded-full bg-page border border-line active:bg-brand-soft"
                >
                  <Text className="font-kanit-medium text-caption text-ink-2">฿{amt.toLocaleString()}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Submit Button */}
            <TouchableOpacity
              onPress={() => void handleCreateQr()}
              disabled={creatingQr}
              activeOpacity={0.85}
              className={`rounded-card py-3.5 items-center justify-center flex-row ${
                !isSelectedReady
                  ? 'bg-slate-300'
                  : selectedProvider === 'kbank_qr'
                    ? 'bg-brand'
                    : 'bg-orange-500'
              }`}
            >
              {creatingQr ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="qr-code-outline" size={16} color="#FFFFFF" />
                  <Text className="font-kanit-medium text-body text-white ml-2">
                    {!isSelectedReady
                      ? 'ระบบยังไม่สามารถใช้งานได้'
                      : selectedProvider === 'kbank_qr'
                        ? 'สร้าง QR Payment กสิกรไทย'
                        : 'สร้าง TrueMoney QR'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Wallet Transaction History */}
        <View className="bg-white rounded-sheet border border-line p-4">
          <Text className="font-kanit-medium text-body text-ink mb-3">ประวัติรายการกระเป๋าเงิน</Text>
          {loading ? (
            <ActivityIndicator size="small" color={colors.brand} style={{ marginVertical: 16 }} />
          ) : transactions.length === 0 ? (
            <View className="py-6 items-center">
              <Ionicons name="receipt-outline" size={28} color={colors.ink4} />
              <Text className="font-kanit text-small text-ink-3 mt-2">ยังไม่มีประวัติธุรกรรมกระเป๋าเงิน</Text>
            </View>
          ) : (
            transactions.map((tx, idx) => {
              const isCredit = tx.type === 'credit';
              return (
                <View
                  key={tx.id}
                  className={`flex-row items-center justify-between py-3 ${
                    idx !== transactions.length - 1 ? 'border-b border-line' : ''
                  }`}
                >
                  <View className="flex-row items-center flex-1 mr-3">
                    <View
                      className={`w-9 h-9 rounded-full items-center justify-center ${
                        isCredit ? 'bg-brand-soft' : 'bg-sale-soft'
                      }`}
                    >
                      <Ionicons
                        name={isCredit ? 'arrow-down-outline' : 'arrow-up-outline'}
                        size={16}
                        color={isCredit ? colors.brand : colors.sale}
                      />
                    </View>
                    <View className="ml-3 flex-1">
                      <Text className="font-kanit-medium text-small text-ink" numberOfLines={1}>
                        {tx.reason || (isCredit ? 'เติมเงินเข้ากระเป๋า' : 'ชำระค่าสินค้า')}
                      </Text>
                      <Text className="font-kanit text-caption text-ink-3 mt-0.5">
                        {new Date(tx.created_at).toLocaleString('th-TH')}
                      </Text>
                    </View>
                  </View>
                  <Text
                    className={`font-kanit-bold text-body ${
                      isCredit ? 'text-brand' : 'text-sale'
                    }`}
                  >
                    {isCredit ? '+' : '-'}
                    {formatMoney(tx.amount)}
                  </Text>
                </View>
              );
            })
          )}
        </View>

        <DoodleFill />
      </ScrollView>
    </View>
  );
}
