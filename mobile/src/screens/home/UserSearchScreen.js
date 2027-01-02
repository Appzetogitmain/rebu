// The Search tab as a host sees it: the people who can call her, newest first.
// Every row is a `U######` code — hosts browse users by code, never by name.
import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { Search } from 'lucide-react-native';
import { colors, fonts, spacing } from '../../theme';
import { get } from '../../api/client';
import { joinedLabel, toAppUser } from '../../api/users';
import { useApp } from '../../context/AppContext';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import Input from '../../components/Input';
import { HiButton, UserRow } from '../../components/Social';
import { TopBar } from '../../components/Live';

// Newest accounts first by default: the point of the list is meeting people
// who just joined. Each tab carries its own colour, like the chat filters.
const TABS = [
  {
    key: 'new',
    label: 'New',
    tint: { soft: '#EFE4FC', ink: '#6B21A8', on: '#873AC1' },
  },
  {
    key: 'online',
    label: 'Online',
    tint: { soft: '#DCF7E9', ink: '#0B7A4B', on: '#12B76A' },
  },
  {
    key: 'all',
    label: 'All',
    tint: { soft: '#FDE4EF', ink: '#B4004E', on: '#D81B60' },
  },
];

export default function UserSearchScreen({ navigation, tab }) {
  const { greeted } = useApp();
  const [sort, setSort] = useState('new');
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [page, setPage] = useState({ page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const term = q.trim();

  const load = useCallback(
    (next = 1) => {
      setLoading(true);
      const search = term ? `&q=${encodeURIComponent(term)}` : '';
      get(`/host/users?sort=${sort}${search}&page=${next}&limit=20`)
        .then(r => {
          setItems(list =>
            next === 1
              ? r.items.map(toAppUser)
              : [...list, ...r.items.map(toAppUser)],
          );
          setPage({ page: r.page || next, pages: r.pages || 1 });
          setError(null);
        })
        .catch(e => setError(e.message))
        .finally(() => setLoading(false));
    },
    [sort, term],
  );

  // A beat after typing stops, and whenever the tab changes.
  useEffect(() => {
    const t = setTimeout(() => load(1), term ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, term]);

  const more = () => {
    if (!loading && page.page < page.pages) load(page.page + 1);
  };

  return (
    <Screen>
      {tab ? <TopBar /> : <Header title="Users" />}
      <Input
        icon={Search}
        autoFocus={!tab}
        autoCapitalize="characters"
        placeholder="Search by user ID"
        value={q}
        onChangeText={setQ}
        style={styles.search}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}
      >
        {TABS.map(t => {
          const active = sort === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setSort(t.key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? t.tint.on : t.tint.soft,
                  borderColor: active ? t.tint.on : `${t.tint.on}26`,
                },
              ]}
            >
              <Txt
                style={[
                  styles.chipText,
                  { color: active ? colors.white : t.tint.ink },
                ]}
              >
                {t.label}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
      <FlatList
        data={items}
        keyExtractor={u => u.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        onEndReached={more}
        onEndReachedThreshold={0.4}
        refreshing={loading && !items.length}
        onRefresh={() => load(1)}
        ListEmptyComponent={
          loading ? null : (
            <Txt
              variant="body"
              color={colors.textMuted}
              center
              style={styles.empty}
            >
              {error ||
                (term
                  ? 'No user with that ID.'
                  : sort === 'online'
                    ? 'No one is online right now.'
                    : 'No users yet.')}
            </Txt>
          )
        }
        renderItem={({ item }) => (
          <UserRow
            user={item}
            subtitle={[item.city, joinedLabel(item.joinedAt)]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => openChat(navigation, item, greeted)}
            right={
              <HiButton
                greeted={greeted.includes(item.id)}
                onPress={() => openChat(navigation, item, greeted)}
              />
            }
          />
        )}
      />
    </Screen>
  );
}

// No user profile screen exists, so a row opens the conversation. The header
// falls back to the code until the server sends the peer back.
const openChat = (navigation, user, greeted) =>
  navigation.navigate('ChatRoom', {
    greet: !greeted.includes(user.id),
    chat: {
      userId: user.id,
      name: user.code,
      photo: user.photo,
      online: user.online,
    },
  });

const styles = StyleSheet.create({
  search: { marginHorizontal: spacing.md, marginBottom: 12 },
  tabs: { gap: 8, paddingHorizontal: spacing.md, paddingBottom: 12 },
  chip: {
    paddingHorizontal: 18,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: { fontFamily: fonts.semibold, fontSize: 15 },
  list: { paddingHorizontal: spacing.md, paddingBottom: 96, gap: 10 },
  empty: { paddingVertical: 40 },
});
