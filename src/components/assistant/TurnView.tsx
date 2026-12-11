import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Feather } from '../Icon';
import { useTheme } from '../../context/ThemeContext';
import { Button, Tag, Txt } from '../ui';
import { RADIUS } from '../../theme/palettes';
import type { FileRef, Interaction } from '../../hooks/useAgentRun';
import AnswerText from './AnswerText';
import StepsList, { StepLike } from './StepsList';
import InteractionCard from './InteractionCard';
import FilesView from './FilesView';

export type TurnData = {
  key: string; // run id
  prompt: string;
  status: string; // starting | running | waiting | done | incomplete | failed | cancelled | timed_out | interrupted
  statusLine?: string;
  checkpoints: string[];
  steps: StepLike[];
  interactions: Interaction[];
  files: FileRef[];
  answer: string;
  error?: string;
  sessionId: string;
  live: boolean;
  note?: string; // small dim note above the prompt (e.g. "earlier context expired")
};

const ENDED: Record<string, { label: string; tone: string; message: string }> = {
  incomplete: { label: 'Incomplete', tone: 'warning', message: 'The assistant ran out of steps before finishing.' },
  failed: { label: 'Failed', tone: 'danger', message: 'The assistant could not finish this question.' },
  timed_out: { label: 'Timed out', tone: 'danger', message: 'This question took too long and was stopped.' },
  cancelled: { label: 'Stopped', tone: 'neutral', message: 'You stopped this question.' },
  interrupted: { label: 'Interrupted', tone: 'warning', message: 'The engine restarted while working on this question.' },
};

export default function TurnView({
  turn,
  onAnswer,
  onRetry,
}: {
  turn: TurnData;
  onAnswer?: (id: string, choice: string, text?: string) => Promise<any>;
  onRetry?: (prompt: string) => void;
}) {
  const { c } = useTheme();
  const running = turn.status === 'starting' || turn.status === 'running' || turn.status === 'waiting';
  const ended = ENDED[turn.status];

  return (
    <View style={{ marginBottom: 26 }}>
      {!!turn.note && (
        <Txt variant="caption" muted center style={{ marginBottom: 10 }}>
          {turn.note}
        </Txt>
      )}

      {/* The question */}
      <View style={[styles.bubble, { backgroundColor: c.accentSoft }]}>
        <Txt selectable>{turn.prompt}</Txt>
      </View>

      <View style={{ marginTop: 14 }}>
        {/* Partial results, shown the moment they arrive */}
        {turn.checkpoints.map((m, i) => (
          <View key={i} style={[styles.checkpoint, { borderColor: c.border, backgroundColor: c.card }]}>
            <Feather name="sparkles" size={14} color={c.accent} style={{ marginTop: 3 }} />
            <View style={{ flex: 1 }}>
              <AnswerText text={m} />
            </View>
          </View>
        ))}

        {/* Questions for the user (approve email, continue, …) */}
        {turn.interactions.map((it) => (
          <InteractionCard key={it.id} it={it} onAnswer={(choice, text) => onAnswer?.(it.id, choice, text)} />
        ))}

        {/* Dim live status line: replaced by each new status, not part of the answer */}
        {running && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: turn.checkpoints.length || turn.interactions.length ? 12 : 0 }}>
            <ActivityIndicator size="small" color={c.muted} />
            <Txt variant="small" muted numberOfLines={2} style={{ flex: 1 }}>
              {turn.status === 'waiting' ? 'Waiting for your answer…' : turn.statusLine || 'Thinking…'}
            </Txt>
          </View>
        )}

        {/* Final answer */}
        {!!turn.answer && (
          <View style={{ marginTop: turn.checkpoints.length ? 6 : 0 }}>
            <AnswerText text={turn.answer} />
          </View>
        )}

        {ended && (
          <View style={{ marginTop: turn.answer ? 10 : 0, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Tag label={ended.label} tone={ended.tone} />
              <Txt variant="small" muted style={{ flex: 1 }}>
                {ended.message}
              </Txt>
            </View>
            {!!turn.error && turn.status !== 'cancelled' && (
              <Txt variant="caption" muted numberOfLines={4}>
                {friendlyError(turn.error)}
              </Txt>
            )}
            {!!onRetry && (
              <Button title="Try again" icon="refresh-cw" variant="outline" size="sm" full={false} onPress={() => onRetry(turn.prompt)} />
            )}
          </View>
        )}

        <FilesView sessionId={turn.sessionId} files={turn.files} version={turn.key} />
        <StepsList steps={turn.steps} />
      </View>
    </View>
  );
}

/** Engine errors can be long provider messages; keep the useful part. */
function friendlyError(e: string) {
  if (/All models failed/i.test(e)) {
    if (/RateLimit|429|quota/i.test(e)) return 'The AI models are rate-limited right now (free tier). Wait a minute and try again.';
    if (/Authentication|API key|401|403/i.test(e)) return 'The engine has no valid AI key. Check GEMINI_API_KEY / GROQ_API_KEY on the PC.';
    return 'The AI service is not reachable right now.';
  }
  return e.length > 240 ? e.slice(0, 239) + '…' : e;
}

const styles = StyleSheet.create({
  bubble: { alignSelf: 'flex-end', maxWidth: '86%', borderRadius: RADIUS.lg, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  checkpoint: { flexDirection: 'row', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.md, padding: 12, marginBottom: 10 },
});
