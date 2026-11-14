import React from 'react';
import { ScrollView, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

export interface ScreenProps {
  children: React.ReactNode;
  /** Page background ('page' = app gray, 'card' = white). Default 'page'. */
  background?: 'page' | 'card';
  /** Reserves space for `BottomNavigation` so content never sits under it. Default false. */
  bottomNav?: boolean;
  /** Optional header rendered above the scrollable/plain content, outside the safe-area padding that
   * would otherwise double up with the header's own top inset. */
  header?: React.ReactNode;
  /** Wrap children in a ScrollView. Default true. */
  scroll?: boolean;
  /** Safe-area edges to apply. Default ['top','left','right'] (bottom is handled by `bottomNav` /
   * the screen's own footer so screens aren't forced to pad for both). */
  edges?: Edge[];
  contentContainerStyle?: ViewStyle;
}

const BOTTOM_NAV_HEIGHT = 64;

export function Screen({
  children,
  background = 'page',
  bottomNav = false,
  header,
  scroll = true,
  edges = ['top', 'left', 'right'],
  contentContainerStyle,
}: ScreenProps) {
  const bgClass = background === 'card' ? 'bg-card' : 'bg-page';

  return (
    <SafeAreaView edges={edges} className={`flex-1 ${bgClass}`}>
      {header}
      {scroll ? (
        <ScrollView
          className="flex-1"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            bottomNav ? { paddingBottom: BOTTOM_NAV_HEIGHT } : undefined,
            contentContainerStyle,
          ]}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, bottomNav ? { paddingBottom: BOTTOM_NAV_HEIGHT } : undefined, contentContainerStyle]}>
          {children}
        </View>
      )}
    </SafeAreaView>
  );
}

export default Screen;
