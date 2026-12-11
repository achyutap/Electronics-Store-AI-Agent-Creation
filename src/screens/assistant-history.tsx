import { useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '../components/Icon';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { router } from '../navigation/router';
import { confirm } from '../components/AccountScreen';
import { EmptyState, IconButton, Loader, Screen, TopBar, Txt, tap } from '../components/ui';
import { Chat, deleteChat, subscribeMyChats } from '../lib/assistantChats';
import { relative } from '../lib/format';

/** The signed-in staff member's saved Assistant chats, newest first. Long-press (or the bin) deletes. */
export default function AssistantHistory() {
  const { c } = useTheme();
  const toast = useToast();
  const { user } = useAuth();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    return subscribeMyChats(user.uid, setChats, (e) => {
      setChats([]);
      toast(e.message, 'error');
    });
  }, [user, toast]);

  const remove = (chat: Chat) =>
    confirm('Delete chat?', `"${chat.title}" and its saved answers will be removed.`, async () => {
      setDeleting(chat.id);
      try {
        await deleteChat(chat);
        toast('Chat deleted', 'info');
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        setDeleting(null);
      }
    }, 'Delete');

  const open = (chat: Chat) =>
    router.push({ pathname: '/staff/assistant', params: { chatId: chat.id, nonce: String(Date.now()) } });

  return (
    <Screen>
      <TopBar title="Chat history" subtitle={chats ? `${chats.length} chat${chats.length === 1 ? '' : 's'}` : undefined} />
      {!chats ? (
        <Loader />
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(ch) => ch.id}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center' }}
          ListEmptyComponent={
            <EmptyState icon="history" title="No chats yet" message="Questions you ask the Assistant are saved here, so you can reopen them later." />
          }
          ListFooterComponent={
            chats.length ? (
              <Txt variant="caption" muted center style={{ marginTop: 18 }}>
                Long-press a chat to delete it.
              </Txt>
            ) : null
          }
          renderItem={({ item, index }) => (
            <Pressable
              onPress={() => {
                tap();
                open(item);
              }}
              onLongPress={() => remove(item)}
              style={({ pressed }) => [
                styles.row,
                index < chats.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
                (pressed || deleting === item.id) && { opacity: 0.55 },
              ]}
            >
              <View style={[styles.icon, { backgroundColor: c.surface }]}>
                <Feather name="sparkles" size={16} color={c.textSoft} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="medium" numberOfLines={1}>
                  {item.title}
                </Txt>
                {!!item.lastAnswer && (
                  <Txt variant="small" muted numberOfLines={2} style={{ marginTop: 2 }}>
                    {item.lastAnswer.replace(/\*\*/g, '').replace(/\s+/g, ' ')}
                  </Txt>
                )}
                <Txt variant="caption" muted style={{ marginTop: 4 }}>
                  {relative(item.updatedAt)} · {item.runCount || 1} question{(item.runCount || 1) === 1 ? '' : 's'}
                </Txt>
              </View>
              <IconButton icon="trash-2" size={36} iconSize={17} color={c.muted} onPress={() => remove(item)} />
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 14 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
});
