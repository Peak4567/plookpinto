import React from 'react';
import { Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors } from '../../theme/tokens';

export interface FormFieldProps extends TextInputProps {
  label: string;
  error?: string;
  hint?: string;
  /** Extra element shown inside the input row, e.g. a show/hide-password toggle. */
  right?: React.ReactNode;
}

export function FormField({ label, error, hint, right, secureTextEntry, style, ...inputProps }: FormFieldProps) {
  return (
    <View className="mb-4">
      <Text className="text-small text-ink-2 mb-1.5" style={{ fontFamily: 'Kanit-Medium' }}>
        {label}
      </Text>
      <View
        className={`flex-row items-center bg-card rounded-card border px-3 ${error ? 'border-sale' : 'border-line'}`}
      >
        <TextInput
          {...inputProps}
          secureTextEntry={secureTextEntry}
          placeholderTextColor={colors.ink4}
          className="flex-1 text-body text-ink py-2.5"
          style={[{ fontFamily: 'Kanit-Regular' }, style]}
          accessibilityLabel={label}
        />
        {right}
      </View>
      {!!error && <Text className="text-caption text-sale mt-1">{error}</Text>}
      {!error && !!hint && <Text className="text-caption text-ink-3 mt-1">{hint}</Text>}
    </View>
  );
}

export default FormField;
