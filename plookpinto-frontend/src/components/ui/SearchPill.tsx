import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';

export interface SearchPillProps {
  placeholder?: string;
  /** Press-to-navigate mode (e.g. push to /search). Ignored if `onChangeText` is given. */
  onPress?: () => void;
  /** Typeable mode: controlled value. */
  value?: string;
  onChangeText?: (text: string) => void;
  onSubmit?: () => void;
  autoFocus?: boolean;
  /** Draw a hairline border; use on white backgrounds where the white capsule would vanish. */
  bordered?: boolean;
}

/** White search capsule with a red "ค้นหา" pill button, used in the home/search headers. */
export function SearchPill({
  placeholder = 'ค้นหาสินค้าเกษตร...',
  onPress,
  value,
  onChangeText,
  onSubmit,
  autoFocus,
  bordered = false,
}: SearchPillProps) {
  const typeable = !!onChangeText;

  const content = (
    <View
      className={`flex-1 flex-row items-center bg-card rounded-full pl-4 pr-1 py-1 ${bordered ? 'border border-line' : ''}`}
      style={{ height: 44 }}
    >
      <Ionicons name="search-outline" size={18} color={colors.ink4} />
      {typeable ? (
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          autoFocus={autoFocus}
          placeholder={placeholder}
          placeholderTextColor={colors.ink4}
          returnKeyType="search"
          className="flex-1 text-body text-ink ml-2"
          style={{ fontFamily: 'Kanit-Regular' }}
          accessibilityLabel="ช่องค้นหาสินค้า"
        />
      ) : (
        <TouchableOpacity
          className="flex-1 ml-2"
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel="ค้นหาสินค้า"
        >
          <TextInput
            editable={false}
            pointerEvents="none"
            value=""
            placeholder={placeholder}
            placeholderTextColor={colors.ink4}
            className="text-body text-ink"
            style={{ fontFamily: 'Kanit-Regular' }}
          />
        </TouchableOpacity>
      )}
      {typeable && !!value && (
        <TouchableOpacity
          onPress={() => onChangeText?.('')}
          accessibilityRole="button"
          accessibilityLabel="ล้างคำค้น"
          hitSlop={8}
          className="px-2"
        >
          <Ionicons name="close-circle" size={18} color={colors.ink4} />
        </TouchableOpacity>
      )}
      <TouchableOpacity
        onPress={typeable ? onSubmit : onPress}
        accessibilityRole="button"
        accessibilityLabel="ค้นหา"
        className="bg-sale rounded-full px-4 justify-center"
        style={{ height: 36 }}
      >
        <Text className="text-small text-card" style={{ fontFamily: 'Kanit-Medium' }}>
          ค้นหา
        </Text>
      </TouchableOpacity>
    </View>
  );

  return content;
}

export default SearchPill;
