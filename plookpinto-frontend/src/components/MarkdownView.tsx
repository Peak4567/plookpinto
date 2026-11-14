/**
 * Renders a Markdown string with RN core components only (DESIGN-V3 E.3). Parsing is memoised per
 * `source`. Meant to be placed inside the caller's ScrollView (legal document screens).
 */
import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { parseMarkdown, type MdBlock, type MdSpan } from '../lib/markdown';

interface MarkdownViewProps {
  source: string;
}

/** F4: `selectable` lives only on the outer block Text; nested span Texts stay plain (cheaper on Android). */
function Spans({ spans, className }: { spans: MdSpan[]; className: string }) {
  return (
    <Text selectable className={className}>
      {spans.map((span, index) => (
        <Text
          key={index}
          className={span.bold ? 'font-kanit-medium' : 'font-kanit'}
          style={span.italic ? { fontStyle: 'italic' } : undefined}
        >
          {span.text}
        </Text>
      ))}
    </Text>
  );
}

const Block = React.memo(function Block({ block }: { block: MdBlock }) {
  switch (block.type) {
    case 'heading': {
      const headingClass =
        block.level === 1 ? 'text-h2 font-kanit-medium' : block.level === 2 ? 'text-lg font-kanit-medium' : 'text-title font-kanit-medium';
      return (
        <View className="mb-3" accessibilityRole="header">
          <Spans spans={block.spans} className={headingClass} />
        </View>
      );
    }
    case 'paragraph':
      return (
        <View className="mb-3">
          <Spans spans={block.spans} className="font-kanit text-body leading-6 text-ink-2" />
        </View>
      );
    case 'ul':
    case 'ol':
      return (
        <View className="mb-3">
          {block.items.map((item, index) => {
            const marker = block.type === 'ul' ? '•' : `${block.start + index}.`;
            return (
              <View key={index} className="flex-row mb-1">
                <Text className="w-7 font-kanit text-body leading-6 text-ink-2">{marker}</Text>
                <View className="flex-1">
                  <Spans spans={item} className="font-kanit text-body leading-6 text-ink-2" />
                </View>
              </View>
            );
          })}
        </View>
      );
    case 'quote':
      return (
        <View className="border-l-4 border-ink-4 bg-page pl-3 py-1 mb-3">
          <Spans spans={block.spans} className="font-kanit text-body leading-6 text-ink-2" />
        </View>
      );
    case 'hr':
      return <View className="h-px bg-slate-200 my-3" accessibilityRole="none" />;
    default:
      return null;
  }
});

export function MarkdownView({ source }: MarkdownViewProps) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <View>
      {blocks.map((block, index) => (
        <Block key={index} block={block} />
      ))}
    </View>
  );
}
