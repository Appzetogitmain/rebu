import React from 'react';
import {
  Dimensions,
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { colors } from '../../theme';
import { useHosts } from '../../api/hosts';
import { useApp } from '../../context/AppContext';
import { featureOn } from '../../utils/appSettings';
import Screen from '../../components/Screen';
import Header from '../../components/Header';
import Txt from '../../components/Txt';
import CallAvailability from '../../components/CallAvailability';
import {
  CallFab,
  HostCircles,
  LiveCard,
  QuickActions,
  Section,
  TopBar,
} from '../../components/Live';

const W = Dimensions.get('window').width;
const GAP = 3;
const COL = (W - GAP * 3) / 2;
const ROW_CARD = W * 0.45;

// Hosts who are live open their live room; everyone else opens their profile.
const openHost = (navigation, h) => {
  // Party and audio rooms have their own screen (seats); solo lives open LiveRoom.
  if (h.liveId && (h.liveMode === 'party' || h.liveMode === 'audio')) {
    navigation.navigate('Room', {
      room: {
        id: h.liveId,
        mode: h.liveMode,
        owner: { id: h.id, name: h.name, photo: h.photo },
      },
    });
    return;
  }
  navigation.navigate(h.liveId ? 'LiveRoom' : 'HostProfile', { host: h });
};

const byOnline = list =>
  [...list].sort((a, b) => b.online - a.online || b.followers - a.followers);

// Lists behind the Explore "More" links.
export const LISTS = {
  nearby: {
    title: 'Nearby',
    hosts: all => [...all].sort((a, b) => a.distanceKm - b.distanceKm),
  },
  new: {
    title: 'New hosts',
    hosts: all => all.filter(h => h.followers < 10000),
  },
  popular: {
    title: 'Popular',
    hosts: all => [...all].sort((a, b) => b.followers - a.followers),
  },
  rated: {
    title: 'Top rated',
    hosts: all => [...all].sort((a, b) => b.rating - a.rating),
  },
  online: { title: 'Online now', hosts: all => all.filter(h => h.online) },
};

function Grid({ hosts, header, empty, navigation }) {
  return (
    <FlatList
      data={hosts}
      keyExtractor={h => h.id}
      numColumns={2}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={styles.grid}
      showsVerticalScrollIndicator={false}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderItem={({ item }) => (
        <LiveCard
          host={item}
          width={COL}
          onPress={() => openHost(navigation, item)}
        />
      )}
    />
  );
}

/* ---------- For You ---------- */
export function ForYouScreen({ navigation }) {
  const hosts = useHosts();
  const { following, isHost } = useApp();
  const followed = byOnline(hosts.filter(h => following.includes(h.id)));
  const open = h => openHost(navigation, h);
  return (
    <Screen>
      <TopBar />
      <Grid
        hosts={byOnline(hosts)}
        header={
          <>
            {isHost ? <CallAvailability style={styles.avail} /> : null}
            <QuickActions />
            <HostCircles
              title="Live now"
              live
              hosts={hosts.filter(h => h.liveId)}
              empty="No one is live right now. Lives show up here."
              onPress={open}
            />
            <HostCircles title="Following" hosts={followed} onPress={open} />
            <HostCircles
              title="Online"
              online
              hosts={hosts.filter(h => h.online)}
              empty="No one is online right now."
              onPress={open}
            />
            <HostCircles
              title="Offline"
              hosts={hosts.filter(h => !h.online)}
              onPress={open}
            />
          </>
        }
        navigation={navigation}
      />
      <CallFab />
    </Screen>
  );
}

/* ---------- Explore sections (Search tab, before typing) ---------- */
export function ExploreSections({ navigation }) {
  const { config } = useApp();
  const hosts = useHosts();
  const row = key =>
    LISTS[key]
      .hosts(hosts)
      .map(h => (
        <LiveCard
          key={h.id}
          host={h}
          width={ROW_CARD}
          height={ROW_CARD * 1.5}
          onPress={() => openHost(navigation, h)}
        />
      ));
  const more = list => () => navigation.navigate('HostList', { list });

  return (
    <View style={styles.explore}>
      <Section title="Nearby" onMore={more('nearby')}>
        {row('nearby')}
      </Section>
      <Section title="New hosts" onMore={more('new')}>
        {row('new')}
      </Section>
      <Section title="Top rated" onMore={more('rated')}>
        {row('rated')}
      </Section>
      <Section title="Popular" onMore={more('popular')}>
        {row('popular')}
      </Section>
      {featureOn(config, 'moments') ? (
        <Section title="Moments" onMore={() => navigation.navigate('Moments')}>
          <Pressable
            style={styles.momentsCta}
            onPress={() => navigation.navigate('Moments')}
          >
            <Txt style={styles.momentsEmoji}>📸</Txt>
            <Txt variant="h3">Photos & videos from hosts</Txt>
            <Txt variant="small">See what hosts are sharing today</Txt>
          </Pressable>
        </Section>
      ) : null}
    </View>
  );
}

/* ---------- "More" list ---------- */
export function HostListScreen({ navigation, route }) {
  const hosts = useHosts();
  const list = LISTS[route.params?.list] || LISTS.online;
  return (
    <Screen>
      <Header title={list.title} />
      <Grid hosts={list.hosts(hosts)} navigation={navigation} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  avail: { marginHorizontal: 12, marginTop: 6, marginBottom: 4 },
  grid: { paddingHorizontal: GAP, paddingBottom: 96, gap: GAP },
  gridRow: { gap: GAP },
  explore: { paddingBottom: 96 },
  momentsCta: {
    width: W - 32,
    marginHorizontal: 13,
    padding: 20,
    gap: 4,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
  },
  momentsEmoji: { fontSize: 30, lineHeight: 38 },
});
