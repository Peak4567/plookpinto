import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

export interface CountdownProps {
  /** Target time to count down to. When omitted, nothing is rendered. */
  endsAt?: Date;
}

function split(msLeft: number) {
  const total = Math.max(0, Math.floor(msLeft / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0'));
}

function Digits({ value }: { value: string }) {
  return (
    <View className="bg-ink rounded px-1.5 py-0.5 mx-0.5">
      <Text className="text-card text-caption" style={{ fontFamily: 'Kanit-Medium' }}>
        {value}
      </Text>
    </View>
  );
}

/** Countdown to `endsAt`, white digits on a dark pill. Renders nothing without `endsAt`, and stops
 * (clearing its timer) once it reaches zero. */
export function Countdown({ endsAt }: CountdownProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return;
    const target = endsAt.getTime();
    if (Date.now() >= target) return;
    const id = setInterval(() => {
      setNow((prev) => {
        const next = Date.now();
        if (next >= target) clearInterval(id);
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [endsAt]);

  if (!endsAt) return null;

  const [h, m, s] = split(endsAt.getTime() - now);

  return (
    <View className="flex-row items-center" accessibilityLabel={`เหลือเวลา ${h} ชั่วโมง ${m} นาที ${s} วินาที`}>
      <Digits value={h} />
      <Text className="text-ink text-caption">:</Text>
      <Digits value={m} />
      <Text className="text-ink text-caption">:</Text>
      <Digits value={s} />
    </View>
  );
}

export default Countdown;
