import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '../Icon';
import { useTheme } from '../../context/ThemeContext';
import { Tag, Txt, tap } from '../ui';
import { RADIUS } from '../../theme/palettes';

export type StepLike = {
  index?: number;
  tool: string;
  args?: any;
  status: string;
  summary?: string;
  resultPreview?: string;
  duration?: number;
};

export const toolIcon = (tool: string) =>
  tool?.startsWith('firestore')
    ? 'database'
    : tool === 'run_python'
      ? 'code'
      : tool === 'send_email'
        ? 'mail'
        : tool === 'show_to_user'
          ? 'sparkles'
          : tool === 'ask_user'
            ? 'info'
            : 'circle';

const TOOL_LABEL: Record<string, string> = {
  firestore_query: 'Query',
  firestore_explore: 'Explore data',
  run_python: 'Python',
  send_email: 'Email',
  show_to_user: 'Progress note',
  ask_user: 'Question',
};

const STATUS_TONE: Record<string, string> = { ok: 'success', error: 'danger', rejected: 'warning', stopped: 'neutral', timeout: 'danger' };

const fmtDuration = (d?: number) => (typeof d !== 'number' ? '' : d < 1 ? `${Math.round(d * 1000)} ms` : `${d.toFixed(1)} s`);

/** "▸ Show steps (n)" that expands into one row per tool call. */
export default function StepsList({ steps, defaultOpen = false }: { steps: StepLike[]; defaultOpen?: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  if (!steps.length) return null;
  return (
    <View style={{ marginTop: 10 }}>
      <Pressable
        onPress={() => {
          tap();
          setOpen(!open);
        }}
        hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4 }}
      >
        <Feather name={open ? 'chevron-down' : 'chevron-right'} size={15} color={c.muted} />
        <Txt variant="caption" muted>
          {open ? 'Hide steps' : 'Show steps'} ({steps.length})
        </Txt>
      </Pressable>
      {open && (
        <View style={[styles.box, { borderColor: c.border, backgroundColor: c.card }]}>
          {steps.map((s, i) => (
            <StepRow key={`${s.index ?? i}-${i}`} step={s} last={i === steps.length - 1} />
          ))}
        </View>
      )}
    </View>
  );
}

function StepRow({ step, last }: { step: StepLike; last: boolean }) {
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  const running = step.status === 'running';
  const hasDetail = step.args !== undefined || !!step.resultPreview;
  const code = step.tool === 'run_python' && typeof step.args?.code === 'string' ? step.args.code : null;
  return (
    <View style={!last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }}>
      <Pressable
        disabled={!hasDetail}
        onPress={() => {
          tap();
          setOpen(!open);
        }}
        style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 12 }, pressed && { opacity: 0.7 }]}
      >
        <Feather name={toolIcon(step.tool)} size={16} color={c.textSoft} />
        <View style={{ flex: 1 }}>
          <Txt variant="small" weight="medium" numberOfLines={1}>
            {TOOL_LABEL[step.tool] || step.tool}
          </Txt>
          {!!step.summary && (
            <Txt variant="caption" muted numberOfLines={open ? undefined : 1}>
              {step.summary}
            </Txt>
          )}
        </View>
        {running ? (
          <ActivityIndicator size="small" color={c.muted} />
        ) : (
          <View style={{ alignItems: 'flex-end', gap: 3 }}>
            <Tag label={step.status} tone={STATUS_TONE[step.status] || 'neutral'} />
            {!!fmtDuration(step.duration) && (
              <Txt variant="caption" muted style={{ fontSize: 10 }}>
                {fmtDuration(step.duration)}
              </Txt>
            )}
          </View>
        )}
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
          {step.args !== undefined && (
            <>
              <Txt variant="overline" muted>
                {code ? 'Python code' : 'Arguments'}
              </Txt>
              <Mono text={code ?? JSON.stringify(step.args, null, 2)} />
            </>
          )}
          {!!step.resultPreview && (
            <>
              <Txt variant="overline" muted>
                Result
              </Txt>
              <Mono text={step.resultPreview} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Monospace block that scrolls sideways (code, JSON, previews). */
export function Mono({ text, maxHeight = 260 }: { text: string; maxHeight?: number }) {
  const { c } = useTheme();
  return (
    <ScrollView style={{ maxHeight, borderRadius: RADIUS.sm, backgroundColor: c.surface }} nestedScrollEnabled>
      <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ padding: 10 }}>
        <Txt variant="small" color={c.textSoft} selectable style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 17 }}>
          {text}
        </Txt>
      </ScrollView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: 6, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, overflow: 'hidden' },
});
