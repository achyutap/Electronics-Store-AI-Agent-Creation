import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Feather } from '../Icon';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { Button, Chip, Input, Txt } from '../ui';
import { RADIUS } from '../../theme/palettes';
import type { Interaction } from '../../hooks/useAgentRun';
import { Mono } from './StepsList';

const CHOICE_LABEL: Record<string, string> = {
  approve: 'approved',
  reject: 'rejected',
  continue: 'continued',
  stop: 'stopped',
  keep_waiting: 'kept waiting',
  answer: 'answered',
};

const fmtLeft = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * A question from the assistant inside a turn: approve an email, continue after many steps,
 * keep waiting for a slow step, or answer a clarifying question. Collapses to one line once resolved.
 */
export default function InteractionCard({ it, onAnswer }: { it: Interaction; onAnswer: (choice: string, text?: string) => Promise<any> }) {
  const { c } = useTheme();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (it.resolved) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [it.resolved]);

  if (it.resolved) {
    const label = CHOICE_LABEL[it.resolved.choice] || it.resolved.choice;
    const line =
      it.resolved.by === 'user'
        ? `${label[0].toUpperCase()}${label.slice(1)} by you${it.resolved.text ? `: “${it.resolved.text}”` : ''}`
        : it.resolved.by === 'default'
          ? `Timed out → ${label}`
          : 'Closed without an answer';
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
        <Feather name={it.kind === 'approval' ? 'shield' : 'info'} size={13} color={c.muted} />
        <Txt variant="caption" muted style={{ flex: 1 }}>
          {it.kind === 'approval' ? `${toolTitle(it.details?.tool)}: ` : ''}
          {line}
        </Txt>
      </View>
    );
  }

  const send = async (choice: string, t?: string) => {
    setBusy(choice);
    try {
      await onAnswer(choice, t);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const left = it.deadline - now;
  const defaultLabel = CHOICE_LABEL[it.default] || it.default;
  const args = it.details?.args || {};

  let title = it.message;
  let body = null;
  let buttons: { choice: string; label: string; variant: string }[] = [];
  if (it.kind === 'approval') {
    title = it.details?.tool === 'send_email' ? 'The assistant wants to send an email' : `The assistant wants to run ${toolTitle(it.details?.tool)}`;
    body = it.details?.tool === 'send_email' ? <EmailPreview args={args} /> : <Mono text={JSON.stringify(args, null, 2)} maxHeight={200} />;
    buttons = [
      { choice: 'approve', label: 'Approve', variant: 'primary' },
      { choice: 'reject', label: 'Reject', variant: 'outline' },
    ];
  } else if (it.kind === 'step_limit') {
    title = 'This is taking many steps.';
    body = <Txt variant="small" muted>{it.message}</Txt>;
    buttons = [
      { choice: 'continue', label: 'Continue', variant: 'primary' },
      { choice: 'stop', label: 'Stop and summarise', variant: 'outline' },
    ];
  } else if (it.kind === 'soft_timeout') {
    title = 'This step is slow.';
    body = <Txt variant="small" muted>{it.message}</Txt>;
    buttons = [
      { choice: 'keep_waiting', label: 'Keep waiting', variant: 'primary' },
      { choice: 'stop', label: 'Stop it', variant: 'outline' },
    ];
  }

  return (
    <View style={[styles.card, { borderColor: c.warning, backgroundColor: c.card }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <Feather name={it.kind === 'approval' ? 'shield' : it.kind === 'soft_timeout' ? 'hourglass' : 'info'} size={16} color={c.warning} />
        <Txt weight="semibold" style={{ flex: 1 }}>
          {title}
        </Txt>
      </View>
      {body}
      {it.kind === 'ask_user' && (
        <>
          {it.options.length > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {it.options.map((o) => (
                <Chip key={o} label={o} active={busy === o} onPress={() => !busy && send(o)} />
              ))}
            </View>
          )}
          {it.allowText && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 12 }}>
              <Input value={text} onChangeText={setText} placeholder="Type your answer" style={{ flex: 1, marginBottom: 0 }} />
              <Button title="Send" size="md" full={false} loading={busy === 'answer'} disabled={!text.trim()} onPress={() => send('answer', text.trim())} />
            </View>
          )}
        </>
      )}
      {buttons.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          {buttons.map((b) => (
            <Button
              key={b.choice}
              title={b.label}
              variant={b.variant}
              size="md"
              loading={busy === b.choice}
              disabled={!!busy && busy !== b.choice}
              onPress={() => send(b.choice)}
              style={{ flex: 1 }}
            />
          ))}
        </View>
      )}
      <Txt variant="caption" muted style={{ marginTop: 10 }}>
        {left > 0 ? `If nobody answers in ${fmtLeft(left)}, it will be ${defaultLabel}.` : `Using the default: ${defaultLabel}…`}
      </Txt>
    </View>
  );
}

const toolTitle = (tool?: string) => (tool === 'send_email' ? 'Email' : tool || 'an action');

function EmailPreview({ args }: { args: any }) {
  const { c } = useTheme();
  const to = Array.isArray(args.to) ? args.to.join(', ') : args.to;
  const cc = Array.isArray(args.cc) ? args.cc.join(', ') : args.cc;
  const files: string[] = args.attachments || [];
  return (
    <View>
      <Row k="To" v={to || '—'} />
      {!!cc && <Row k="Cc" v={cc} />}
      <Row k="Subject" v={args.subject || '(no subject)'} />
      <ScrollView style={{ maxHeight: 180, marginTop: 6, borderRadius: RADIUS.sm, backgroundColor: c.surface }} nestedScrollEnabled contentContainerStyle={{ padding: 10 }}>
        <Txt variant="small" color={c.textSoft} selectable>
          {args.body || '(empty)'}
        </Txt>
      </ScrollView>
      {files.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {files.map((f) => (
            <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, height: 26, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: c.border }}>
              <Feather name="file-text" size={12} color={c.textSoft} />
              <Txt variant="caption" color={c.textSoft}>
                {f}
              </Txt>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Row({ k, v }: any) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 4 }}>
      <Txt variant="small" muted style={{ width: 62 }}>
        {k}
      </Txt>
      <Txt variant="small" weight="medium" style={{ flex: 1 }} selectable>
        {v}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 12, borderWidth: 1.5, borderRadius: RADIUS.lg, padding: 14 },
});
