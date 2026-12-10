import React, { useState } from 'react';
import { View, type ViewStyle } from 'react-native';
import { DoodleBackdrop } from './DoodleBackdrop';
import { GradientBackdrop, type BackdropTone } from './GradientBackdrop';

export interface HeaderBackdropProps {
  children: React.ReactNode;
  /** 'main' = home-level screens, 'sub' = ordinary sub-screens, 'work' = seller / staff (paler). */
  tone?: BackdropTone;
  /** How far the gradient keeps going below the wrapped content before it reaches the page color. */
  tail?: number;
  /** Line doodles along the left/right edges of the gradient tail (the pink area below the wrapped
   * content). Only for screens whose tail area is known to be empty at the edges (the welcome screens);
   * elsewhere use `DoodleFill` at the end of the scroll content. Default false. */
  doodles?: boolean;
  /** Include the dashed word labels in the doodles (welcome screens only). Default false. */
  doodleWords?: boolean;
  style?: ViewStyle;
}

/**
 * Wraps a screen's top area (header, search row, date picker…) and paints the page background behind
 * it: the pink gradient, continued `tail` px below the wrapped content. The gradient overflows the
 * wrapper downward and sits *under* everything rendered after it (the scroll view, cards), so it only
 * shows through transparent areas — a true background.
 */
export function HeaderBackdrop({ children, tone = 'sub', tail = 86, doodles = false, doodleWords = false, style }: HeaderBackdropProps) {
  const [contentHeight, setContentHeight] = useState(0);

  return (
    <View style={[{ position: 'relative' }, style]} onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>
      {contentHeight > 0 && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: contentHeight + tail }}>
          <GradientBackdrop height={contentHeight + tail} tone={tone} />
          {doodles && tail > 80 && (
            <DoodleBackdrop words={doodleWords} fullOnly top={contentHeight + 8} height={tail - 40} />
          )}
        </View>
      )}
      {children}
    </View>
  );
}

export default HeaderBackdrop;
