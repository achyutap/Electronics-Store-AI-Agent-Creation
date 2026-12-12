import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '../../components/Icon';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { router, useLocalSearchParams } from '../../navigation/router';
import { Chip, IconButton, Input, PageTitle, Screen, Txt, tap } from '../../components/ui';
import { RADIUS } from '../../theme/palettes';
import TurnView, { TurnData } from '../../components/assistant/TurnView';
import {
  AgentError,
  Health,
  errorMessage,
  getEngineUrl,
  getRun,
  health as checkHealth,
  sessionExists,
  sessionIdFor,
  setEngineUrl,
} from '../../lib/agent';
import { RunState, isActive, useAgentRun } from '../../hooks/useAgentRun';
import { loadTurns, newChatIds, recordRunFinished, recordRunStarted } from '../../lib/assistantChats';

export const SUGGESTIONS = [
  'Revenue by category, last 30 days, as a chart',
  'Which products need reordering?',
  'Top 5 customers by spend',
  'How many orders are waiting to be packed?',
  'Cancellation rate by payment method',
  "Email today's sales summary to boss@example.com",
];

const EXPIRED_NOTE = 'The earlier context of this chat expired on the engine, so this question starts fresh.';

type ChatRef = { chatId: string; sessionId: string; saved: boolean };

const runToTurn = (s: RunState, note?: string): TurnData => ({
  key: s.runId || 'pending',
  prompt: s.prompt,
  status: s.status,
  statusLine: s.statusLine,
  checkpoints: s.checkpoints,
  steps: s.steps,
  interactions: s.interactions,
  files: s.files,
  answer: s.answer,
  error: s.error,
  sessionId: s.sessionId || '',
  live: true,
  note,
});

export default function Assistant() {
  const { c } = useTheme();
  const toast = useToast();
  const { user } = useAuth();
  const uid = user?.uid;
  const params = useLocalSearchParams<{ chatId?: string; prompt?: string; nonce?: string }>();

  const [health, setHealth] = useState<Health | null>(null);
  const [checking, setChecking] = useState(false);
  const [urlDraft, setUrlDraft] = useState<string | null>(null); // non-null = editing the engine address
  const [chat, setChat] = useState<ChatRef>(() => ({ ...newChatIds(uid), saved: false }));
  const [turns, setTurns] = useState<TurnData[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatExpired, setChatExpired] = useState(false);
  const [input, setInput] = useState('');

  const chatRef = useRef(chat);
  const notesRef = useRef<Record<string, string | undefined>>({});
  const startWriteRef = useRef<Promise<any>>(Promise.resolve());
  const scrollRef = useRef<any>(null);
  const nearBottom = useRef(true);

  useEffect(() => {
    chatRef.current = chat;
  }, [chat]);

  // ── a run finished: move it into the list and save it ──
  const onFinished = useCallback(
    (s: RunState) => {
      const { chatId } = chatRef.current;
      setTurns((t) => [...t.filter((x) => x.key !== s.runId), { ...runToTurn(s, notesRef.current[s.runId!]), live: false }]);
      run.reset();
      startWriteRef.current
        .then(() => recordRunFinished(uid, chatId, s))
        .catch((e) => toast(`Couldn't save this answer to history: ${e.message}`, 'error'));
    },
    // run.reset is stable; uid/toast are stable for the screen's life
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid]
  );
  const run = useAgentRun(onFinished);
  const active = isActive(run.state);

  // ── engine status dot ──
  const refreshHealth = useCallback(async () => {
    setChecking(true);
    const h = await checkHealth();
    setHealth(h);
    setChecking(false);
    return h;
  }, []);

  const saveUrl = async () => {
    try {
      const url = await setEngineUrl(urlDraft || '');
      setUrlDraft(null);
      const h = await refreshHealth();
      toast(h.online ? `Connected to ${url}` : `Saved ${url}, but the engine doesn't answer there yet.`, h.online ? 'success' : 'info');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  useFocusEffect(
    useCallback(() => {
      refreshHealth();
      const t = setInterval(refreshHealth, 30000);
      return () => clearInterval(t);
    }, [refreshHealth])
  );

  // ── open a saved chat (from History) or prefill a prompt (from the dashboard) ──
  const openChat = useCallback(
    async (chatId: string) => {
      if (isActive(run.state)) return toast('Stop the current question first.', 'info');
      setLoadingChat(true);
      try {
        const saved = await loadTurns(chatId);
        const sid = sessionIdFor(uid, chatId); // volt-<uid>-<chatId>
        const next: ChatRef = { chatId, sessionId: sid, saved: true };
        chatRef.current = next;
        setChat(next);
        const list: TurnData[] = saved.map((t) => ({
          key: t.id,
          prompt: t.prompt,
          status: t.status,
          checkpoints: t.checkpoints || [],
          steps: t.steps || [],
          interactions: [],
          files: t.files || [],
          answer: t.answer || '',
          error: t.error,
          sessionId: sid,
          live: false,
        }));
        // Last question still running when the app was closed? Reconnect to it.
        const last = saved[saved.length - 1];
        if (last && ['running', 'waiting', 'starting'].includes(last.status)) {
          try {
            await getRun(last.id);
            setTurns(list.slice(0, -1));
            run.attach(last.id, sid, last.prompt);
          } catch (e) {
            const gone = e instanceof AgentError && e.code === 'expired';
            setTurns(list.map((t) => (t.key === last.id ? { ...t, status: gone ? 'interrupted' : t.status } : t)));
            if (gone)
              recordRunFinished(uid, chatId, { ...run.state, runId: last.id, prompt: last.prompt, status: 'interrupted', answer: '', error: '' }).catch(() => {});
          }
        } else {
          setTurns(list);
        }
        setChatExpired(saved.length > 0 && !(await sessionExists(sid).catch(() => true)));
        nearBottom.current = true;
      } catch (e) {
        toast(errorMessage(e), 'error');
      } finally {
        setLoadingChat(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid]
  );

  useEffect(() => {
    if (params.chatId) openChat(params.chatId);
    else if (params.prompt) setInput(params.prompt);
    // re-run when the same tab is opened again with new params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.chatId, params.prompt, params.nonce]);

  const newChat = () => {
    if (active) return toast('Stop the current question first.', 'info');
    const next = { ...newChatIds(uid), saved: false };
    chatRef.current = next;
    setChat(next);
    setTurns([]);
    setChatExpired(false);
    setInput('');
  };

  // ── send a prompt ──
  const send = async (text: string) => {
    const prompt = text.trim();
    if (!prompt || active) return;
    const h = health?.online && health.authOk ? health : await refreshHealth();
    if (!h.online || !h.authOk) return toast(h.message, 'error');

    const { chatId, sessionId, saved } = chatRef.current;
    let note: string | undefined;
    if (turns.length > 0) {
      const exists = await sessionExists(sessionId).catch(() => true);
      if (!exists) note = EXPIRED_NOTE;
    }
    setInput('');
    nearBottom.current = true;
    try {
      const runId = await run.start(prompt, sessionId);
      notesRef.current[runId] = note;
      if (note) setChatExpired(false);
      startWriteRef.current = recordRunStarted({ uid, chatId, sessionId, runId, prompt, isFirst: !saved }).catch((e) =>
        toast(`Couldn't save this chat: ${e.message}`, 'error')
      );
      if (!saved) {
        const next = { ...chatRef.current, saved: true };
        chatRef.current = next;
        setChat(next);
      }
    } catch (e) {
      setInput(prompt);
      toast(errorMessage(e), 'error');
      if (e instanceof AgentError && e.code === 'offline') refreshHealth();
    }
  };

  const stop = async () => {
    try {
      await run.stop();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const liveTurn = run.state.status !== 'idle' ? runToTurn(run.state, run.state.runId ? notesRef.current[run.state.runId] : undefined) : null;
  const all = liveTurn ? [...turns, liveTurn] : turns;
  const offline = health && (!health.online || !health.authOk);

  return (
    <Screen>
      <PageTitle
        title="Assistant"
        style={{ paddingBottom: 6 }}
        right={
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <IconButton icon="message-square-plus" onPress={newChat} />
            <IconButton icon="history" onPress={() => router.push('/assistant-history')} />
          </View>
        }
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 10 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: !health ? c.muted : offline ? c.danger : health.sandbox ? c.success : c.warning }} />
        {/* Long-press the status to change the engine address at any time. */}
        <Pressable style={{ flex: 1 }} onLongPress={() => setUrlDraft(getEngineUrl())} delayLongPress={600}>
          <Txt variant="caption" muted numberOfLines={3}>
            {!health ? 'Checking the engine…' : health.message}
          </Txt>
        </Pressable>
        {offline && urlDraft === null && (
          <Pressable onPress={() => { tap(); setUrlDraft(getEngineUrl()); }} hitSlop={8} style={[styles.retry, { borderColor: c.border }]}>
            <Txt variant="caption" weight="semibold">
              Address
            </Txt>
          </Pressable>
        )}
        {offline && (
          <Pressable onPress={() => { tap(); refreshHealth(); }} hitSlop={8} style={[styles.retry, { borderColor: c.border }]}>
            <Txt variant="caption" weight="semibold">
              {checking ? 'Checking…' : 'Retry'}
            </Txt>
          </Pressable>
        )}
      </View>
      {urlDraft !== null && (
        <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
          <Input
            label="Engine address (the PC's Wi-Fi IP; empty = default)"
            value={urlDraft}
            onChangeText={setUrlDraft}
            placeholder="http://192.168.1.5:8000"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            onSubmitEditing={saveUrl}
            style={{ marginBottom: 8 }}
          />
          <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
            <Chip label="Cancel" onPress={() => setUrlDraft(null)} />
            <Chip label="Save" active onPress={saveUrl} />
          </View>
        </View>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          ref={scrollRef}
          style={{ flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}
          contentContainerStyle={{ padding: 20, paddingBottom: 12, flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={100}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            nearBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 120;
          }}
          onContentSizeChange={() => nearBottom.current && scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {loadingChat ? (
            <Txt muted center style={{ marginTop: 40 }}>
              Loading chat…
            </Txt>
          ) : all.length === 0 ? (
            <Welcome onPick={send} disabled={!!offline} />
          ) : (
            <>
              {chatExpired && (
                <Txt variant="caption" muted center style={{ marginBottom: 14 }}>
                  This chat's session expired on the engine: charts and files are gone, new questions start fresh.
                </Txt>
              )}
              {all.map((t) => (
                <TurnView
                  key={t.key}
                  turn={t}
                  onAnswer={t.live ? run.answer : undefined}
                  onRetry={!t.live && !active ? send : undefined}
                />
              ))}
            </>
          )}
        </ScrollView>

        {/* Composer */}
        <View style={[styles.composer, { borderTopColor: c.border, backgroundColor: c.bg }]}>
          <Input
            value={input}
            onChangeText={setInput}
            placeholder={offline ? 'Assistant offline' : 'Ask about orders, stock, revenue…'}
            multiline
            minHeight={48}
            maxLength={2000}
            style={{ flex: 1, marginBottom: 0 }}
          />
          {active ? (
            <IconButton icon="stop-circle" size={48} iconSize={22} color={c.onPrimary} style={{ backgroundColor: c.danger }} onPress={stop} />
          ) : (
            <IconButton
              icon="arrow-up"
              size={48}
              iconSize={22}
              color={c.onPrimary}
              style={{ backgroundColor: c.primary, opacity: input.trim() ? 1 : 0.4 }}
              onPress={() => send(input)}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function Welcome({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ paddingTop: 18 }}>
      <View style={[styles.hero, { backgroundColor: c.surface }]}>
        <Feather name="sparkles" size={24} color={c.text} />
      </View>
      <Txt variant="h2" style={{ marginTop: 16 }}>
        Ask about your store
      </Txt>
      <Txt muted style={{ marginTop: 6 }}>
        Plain-English questions about orders, stock, customers and revenue. The assistant reads the store's data
        (read-only), makes charts and CSV files, and asks you before it sends any email. Customer contact details stay
        hidden from it.
      </Txt>
      <Txt variant="overline" muted style={{ marginTop: 22, marginBottom: 10 }}>
        Try
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SUGGESTIONS.map((s) => (
          <Chip key={s} label={s} onPress={() => !disabled && onPick(s)} style={{ height: undefined, minHeight: 36, paddingVertical: 8 }} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, borderTopWidth: StyleSheet.hairlineWidth },
  retry: { paddingHorizontal: 10, height: 28, borderRadius: RADIUS.pill, borderWidth: 1, justifyContent: 'center' },
  hero: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
