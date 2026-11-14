import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, type GestureResponderEvent } from 'react-native';
import { colors } from '../../theme/tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress?: (e: GestureResponderEvent) => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  fullWidth?: boolean;
  accessibilityLabel?: string;
}

const CONTAINER_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-brand',
  secondary: 'bg-brand-soft border border-brand',
  outline: 'bg-transparent border border-line',
  danger: 'bg-sale',
  ghost: 'bg-transparent',
};

const TEXT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'text-card',
  secondary: 'text-brand',
  outline: 'text-ink',
  danger: 'text-card',
  ghost: 'text-brand',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'py-1.5 px-3',
  md: 'py-2.5 px-4',
  lg: 'py-3.5 px-5',
};

const TEXT_SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'text-small',
  md: 'text-body',
  lg: 'text-title',
};

const SPINNER_COLOR: Record<ButtonVariant, string> = {
  primary: colors.card,
  secondary: colors.brand,
  outline: colors.ink,
  danger: colors.card,
  ghost: colors.brand,
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  icon,
  fullWidth = false,
  accessibilityLabel,
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={`rounded-card items-center justify-center flex-row ${CONTAINER_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''}`}
      style={isDisabled ? { opacity: 0.5 } : undefined}
    >
      {loading ? (
        <ActivityIndicator size="small" color={SPINNER_COLOR[variant]} />
      ) : (
        <>
          {icon}
          <Text
            className={`${TEXT_CLASSES[variant]} ${TEXT_SIZE_CLASSES[size]}`}
            style={{ fontFamily: 'Kanit-Medium', marginLeft: icon ? 8 : 0 }}
          >
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export default Button;
