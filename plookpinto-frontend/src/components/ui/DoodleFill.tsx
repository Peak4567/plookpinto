import React, { useState } from 'react';
import { View } from 'react-native';
import { DoodleBackdrop } from './DoodleBackdrop';

export interface DoodleFillProps {
  /** Below this height nothing is drawn (too little room to show a doodle whole). Default 80. */
  minHeight?: number;
}

/**
 * Fills the empty space left at the end of a scroll view's content with line doodles. Put it as the
 * last child of a ScrollView whose `contentContainerStyle` has `flexGrow: 1`: it grows into whatever
 * room the content leaves, so the doodles only ever sit in space that is truly empty — never behind
 * text, buttons or cards. On a long page there is no leftover room and it draws nothing.
 */
export function DoodleFill({ minHeight = 80 }: DoodleFillProps) {
  const [height, setHeight] = useState(0);
  return (
    <View
      style={{ flexGrow: 1, minHeight: 0 }}
      pointerEvents="none"
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
    >
      {height >= minHeight && <DoodleBackdrop top={12} height={height - 12} fullOnly pattern="scatter" words />}
    </View>
  );
}

export default DoodleFill;
