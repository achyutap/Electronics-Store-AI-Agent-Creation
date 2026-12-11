import { View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { Txt } from '../ui';

/**
 * Tiny renderer for the assistant's answers: paragraphs, line breaks, bullet and numbered lines,
 * **bold**, `code` and "### headings" (shown bold). Anything else is shown as plain text.
 */
export default function AnswerText({ text, muted }: { text: string; muted?: boolean }) {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: { kind: 'p' | 'li' | 'ol' | 'h' | 'gap'; text: string; mark?: string }[] = [];
  lines.forEach((raw) => {
    const line = raw.trimEnd();
    if (!line.trim()) {
      if (blocks.length && blocks[blocks.length - 1].kind !== 'gap') blocks.push({ kind: 'gap', text: '' });
      return;
    }
    let m = line.match(/^\s*(?:[-*•])\s+(.*)$/);
    if (m) return blocks.push({ kind: 'li', text: m[1] });
    m = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (m) return blocks.push({ kind: 'ol', text: m[2], mark: `${m[1]}.` });
    m = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (m) return blocks.push({ kind: 'h', text: m[1] });
    blocks.push({ kind: 'p', text: line });
  });
  while (blocks.length && blocks[blocks.length - 1].kind === 'gap') blocks.pop();

  return (
    <View>
      {blocks.map((b, i) => {
        if (b.kind === 'gap') return <View key={i} style={{ height: 8 }} />;
        if (b.kind === 'li' || b.kind === 'ol')
          return (
            <View key={i} style={{ flexDirection: 'row', gap: 8, marginBottom: 3, paddingLeft: 2 }}>
              <Txt muted={muted} style={{ minWidth: b.kind === 'ol' ? 18 : 8 }}>
                {b.kind === 'ol' ? b.mark : '•'}
              </Txt>
              <Inline text={b.text} muted={muted} style={{ flex: 1 }} />
            </View>
          );
        return <Inline key={i} text={b.text} muted={muted} weight={b.kind === 'h' ? 'semibold' : undefined} style={{ marginBottom: 2 }} />;
      })}
    </View>
  );
}

/** One line with **bold** and `code` spans. */
function Inline({ text, muted, weight, style }: any) {
  const { c } = useTheme();
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return (
    <Txt muted={muted} weight={weight} style={style}>
      {parts.map((p: string, i: number) => {
        if (p.startsWith('**') && p.endsWith('**'))
          return (
            <Txt key={i} weight="semibold" muted={muted}>
              {p.slice(2, -2)}
            </Txt>
          );
        if (p.startsWith('`') && p.endsWith('`'))
          return (
            <Txt key={i} variant="small" color={c.textSoft} style={{ fontFamily: 'monospace', backgroundColor: c.surface }}>
              {` ${p.slice(1, -1)} `}
            </Txt>
          );
        return p;
      })}
    </Txt>
  );
}
