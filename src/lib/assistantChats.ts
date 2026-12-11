/**
 * Saved Assistant chats, so staff can reopen old conversations. The engine forgets a session
 * (history + files) after 30 idle minutes; the text of every turn stays here.
 *
 * assistantChats/{chatId}           { uid, title, sessionId, createdAt, updatedAt, lastPrompt, lastAnswer, runCount }
 * assistantChats/{chatId}/turns/{runId}
 *                                   { prompt, answer, status, files[{name,kind}], steps[{tool,summary,status,duration}],
 *                                     checkpoints[], error, createdAt, finishedAt? }
 * Rules: staff only, and each person can only read/write their own chats (firestore.rules).
 */
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';
import { db } from './firebase';
import { deleteSession, sessionIdFor } from './agent';
import type { RunState } from '../hooks/useAgentRun';

export type Chat = {
  id: string;
  uid: string;
  title: string;
  sessionId: string;
  createdAt?: any;
  updatedAt?: any;
  lastPrompt?: string;
  lastAnswer?: string;
  runCount?: number;
};

export type SavedTurn = {
  id: string; // = run id
  prompt: string;
  answer: string;
  status: string;
  error?: string;
  files: { name: string; kind: 'file' | 'data' }[];
  steps: { tool: string; summary?: string; status: string; duration?: number }[];
  checkpoints: string[];
  createdAt?: any;
};

const chats = () => collection(db, 'assistantChats');
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const toMs = (t: any) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : 0);

/** A new chat id + its engine session id (volt-<uid>-<chatId>). Nothing is written yet. */
export function newChatIds(uid: string) {
  const ref = doc(chats());
  return { chatId: ref.id, sessionId: sessionIdFor(uid, ref.id) };
}

/** My chats, newest first (sorted on the device, so no composite index is needed). */
export const subscribeMyChats = (uid: string, cb: (c: Chat[]) => void, onErr?: (e: any) => void) =>
  onSnapshot(
    query(chats(), where('uid', '==', uid)),
    (s) =>
      cb(
        s.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) }))
          .sort((a, b) => (toMs(b.updatedAt) || 9e15) - (toMs(a.updatedAt) || 9e15))
      ),
    onErr
  );

export async function loadTurns(chatId: string): Promise<SavedTurn[]> {
  const s = await getDocs(collection(db, 'assistantChats', chatId, 'turns'));
  return s.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .sort((a, b) => (toMs(a.createdAt) || 9e15) - (toMs(b.createdAt) || 9e15));
}

/** Called right after a run starts: creates the chat on its first prompt and a "running" turn. */
export async function recordRunStarted(p: { uid: string; chatId: string; sessionId: string; runId: string; prompt: string; isFirst: boolean }) {
  const chatRef = doc(db, 'assistantChats', p.chatId);
  const batch = writeBatch(db);
  if (p.isFirst) {
    batch.set(chatRef, {
      uid: p.uid,
      title: clip(p.prompt.replace(/\s+/g, ' ').trim(), 60),
      sessionId: p.sessionId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastPrompt: clip(p.prompt, 300),
      lastAnswer: '',
      runCount: 1,
    });
  } else {
    batch.update(chatRef, {
      uid: p.uid,
      sessionId: p.sessionId,
      updatedAt: serverTimestamp(),
      lastPrompt: clip(p.prompt, 300),
      runCount: increment(1),
    });
  }
  batch.set(doc(db, 'assistantChats', p.chatId, 'turns', p.runId), {
    prompt: p.prompt,
    answer: '',
    status: 'running',
    files: [],
    steps: [],
    checkpoints: [],
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Called once a run has finished: stores the answer, files and a short step list. */
export async function recordRunFinished(uid: string, chatId: string, s: RunState) {
  if (!s.runId) return;
  const turn = {
    prompt: s.prompt,
    answer: s.answer || '',
    status: s.status,
    error: s.error || '',
    files: s.files,
    steps: s.steps.map((x) => ({
      tool: x.tool,
      summary: clip(x.summary || '', 300),
      status: x.status,
      ...(typeof x.duration === 'number' ? { duration: Math.round(x.duration * 10) / 10 } : {}),
    })),
    checkpoints: s.checkpoints.map((c) => clip(c, 500)),
    finishedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'assistantChats', chatId, 'turns', s.runId), turn, { merge: true });
  await updateDoc(doc(db, 'assistantChats', chatId), {
    uid,
    updatedAt: serverTimestamp(),
    lastAnswer: clip(s.answer || s.error || s.status, 300),
  });
}

/** Deletes the chat, its turns, and the engine session (files) if it still exists. */
export async function deleteChat(chat: Chat) {
  const turns = await getDocs(collection(db, 'assistantChats', chat.id, 'turns'));
  const batch = writeBatch(db);
  turns.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  await deleteDoc(doc(db, 'assistantChats', chat.id));
  if (chat.sessionId) await deleteSession(chat.sessionId).catch(() => {});
}
