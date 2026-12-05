import React, { useState } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';
import { colors } from '../../theme/tokens';

/**
 * Line-only background doodles ("สติ๊กเกอร์พื้นหลังแบบเส้น"): small produce icons, stars and dashed
 * word labels, drawn as thin colored outlines with no fill and no shadow. Icons have no ring around
 * them and word labels use a dashed outline so neither reads as a tappable control.
 *
 * Render it behind the content (before it, absolutely positioned). Opaque cards cover it, so the
 * doodles only show through the gaps and empty areas of the page — it is a background, never on top.
 */

type IconKind = 'leaf' | 'apple' | 'sprout' | 'egg' | 'sun' | 'heart' | 'drop' | 'flower' | 'star';

interface IconItem {
  kind: IconKind;
  /** x in a 390-wide reference tile; scaled to the screen width. */
  x: number;
  y: number;
  size: number;
  rotate: number;
  color: string;
}
interface WordItem {
  word: string;
  x: number;
  y: number;
  rotate: number;
  color: string;
}

const TILE_WIDTH = 390;
const TILE_HEIGHT = 460;

// One tile of the pattern; it repeats down the page. Everything hugs the left and right edges and the
// middle column stays empty, so a doodle never sits behind centred text (empty states, notices).
const ICONS: IconItem[] = [
  { kind: 'leaf', x: 12, y: 18, size: 30, rotate: -12, color: colors.brand },
  { kind: 'apple', x: 346, y: 128, size: 26, rotate: 10, color: colors.sale },
  { kind: 'star', x: 26, y: 172, size: 18, rotate: 0, color: colors.star },
  { kind: 'drop', x: 352, y: 214, size: 22, rotate: -8, color: colors.info },
  { kind: 'heart', x: 16, y: 268, size: 24, rotate: 12, color: colors.sale },
  { kind: 'sprout', x: 344, y: 290, size: 28, rotate: -10, color: colors.brand },
  { kind: 'sun', x: 342, y: 400, size: 26, rotate: 0, color: colors.star },
  { kind: 'flower', x: 20, y: 412, size: 22, rotate: 6, color: colors.sale },
];
const WORDS: WordItem[] = [
  { word: 'ปลูกเอง', x: 306, y: 60, rotate: 8, color: colors.warn },
  { word: 'สดใหม่', x: 300, y: 350, rotate: -6, color: colors.brand },
];

function IconShape({ kind, size, color }: { kind: IconKind; size: number; color: string }) {
  const sw = (1.6 * 24) / size; // keep the on-screen line ~1.6px whatever the doodle size
  const common = { stroke: color, strokeWidth: sw, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (kind) {
    case 'leaf':
      return (
        <>
          <Path {...common} d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
          <Path {...common} d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
        </>
      );
    case 'apple':
      return (
        <>
          <Path {...common} d="M12 7c-1.5-2-5-2.2-6.5.5C4 10 5 15 7.5 18c1.2 1.4 2.4 2 4.5 1 2.1 1 3.3.4 4.5-1C19 15 20 10 18.5 7.5 17 4.8 13.5 5 12 7z" />
          <Path {...common} d="M12 7c0-2 1-3.5 3-4" />
        </>
      );
    case 'sprout':
      return (
        <>
          <Path {...common} d="M7 20h10M12 20v-9" />
          <Path {...common} d="M12 11c0-3-2-5-6-5 0 3 2 5 6 5z" />
          <Path {...common} d="M12 13c0-3 2-5 6-5 0 3-2 5-6 5z" />
        </>
      );
    case 'egg':
      return <Path {...common} d="M12 22c4 0 7-3 7-8S15.5 2 12 2 5 9 5 14s3 8 7 8z" />;
    case 'sun':
      return (
        <>
          <Circle {...common} cx={12} cy={12} r={4} />
          <Path {...common} d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </>
      );
    case 'heart':
      return <Path {...common} d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />;
    case 'drop':
      return <Path {...common} d="M12 2.7l5.7 5.6a8 8 0 1 1-11.3 0z" />;
    case 'flower':
      return (
        <>
          <Circle {...common} cx={12} cy={12} r={3} />
          <Path {...common} d="M12 9a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM12 21a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" />
        </>
      );
    case 'star':
      return <Polygon {...common} points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />;
  }
}

function WordDoodle({ item, left, top }: { item: WordItem; left: number; top: number }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  return (
    <View
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{ position: 'absolute', left, top, paddingHorizontal: 9, paddingVertical: 2, transform: [{ rotate: `${item.rotate}deg` }] }}
    >
      {box && (
        <Svg style={{ position: 'absolute', left: 0, top: 0 }} width={box.w} height={box.h}>
          <Rect
            x={0.75}
            y={0.75}
            width={box.w - 1.5}
            height={box.h - 1.5}
            rx={(box.h - 1.5) / 2}
            fill="none"
            stroke={item.color}
            strokeWidth={1.4}
            strokeDasharray="4 3"
          />
        </Svg>
      )}
      <Text style={{ fontFamily: 'Kanit-Bold', fontSize: 11, lineHeight: 17, color: item.color }}>{item.word}</Text>
    </View>
  );
}

export interface DoodleBackdropProps {
  /** Where the doodles start, in px from the top of the parent. */
  top?: number;
  /** Height of the doodle area. Default: the window height minus `top`. */
  height?: number;
  /** Whole-layer opacity. Default 0.6. */
  opacity?: number;
  /** Include the dashed word labels. Off by default: on screens with headings and links on the page
   * background a word label can read as a tag on that heading. Turn on only where the layout is known
   * to leave the edges clear (the welcome screens). */
  words?: boolean;
  /** Skip any doodle that would be cut by the bottom of the area (draw whole doodles only). */
  fullOnly?: boolean;
}

export function DoodleBackdrop({ top = 0, height, opacity = 0.6, words = false, fullOnly = false }: DoodleBackdropProps) {
  const { height: windowHeight } = useWindowDimensions();
  // Measure our own width (the parent may be padded), so right-edge doodles are never cut off.
  const [width, setWidth] = useState(0);
  const areaHeight = height ?? Math.max(0, windowHeight - top);
  const scaleX = width / TILE_WIDTH;
  const tiles = Math.max(1, Math.ceil(areaHeight / TILE_HEIGHT));

  const nodes: React.ReactNode[] = [];
  for (let t = 0; width > 0 && t < tiles; t++) {
    const offsetY = t * TILE_HEIGHT;
    ICONS.forEach((it, i) => {
      if (offsetY + it.y + (fullOnly ? it.size + 6 : 0) > areaHeight) return;
      nodes.push(
        <View
          key={`i${t}-${i}`}
          style={{ position: 'absolute', left: Math.min(it.x * scaleX, width - it.size - 6), top: offsetY + it.y, transform: [{ rotate: `${it.rotate}deg` }] }}
        >
          <Svg width={it.size} height={it.size} viewBox="0 0 24 24">
            <IconShape kind={it.kind} size={it.size} color={it.color} />
          </Svg>
        </View>
      );
    });
    (words ? WORDS : []).forEach((w, i) => {
      if (offsetY + w.y + (fullOnly ? 26 : 0) > areaHeight) return;
      nodes.push(<WordDoodle key={`w${t}-${i}`} item={w} left={Math.min(w.x * scaleX, width - 86)} top={offsetY + w.y} />);
    });
  }

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ position: 'absolute', left: 0, right: 0, top, height: areaHeight, overflow: 'hidden', opacity }}
    >
      {nodes}
    </View>
  );
}

export default DoodleBackdrop;
