import React, { useEffect, useState } from 'react';
import {
  NavigationContainer,
  DefaultTheme,
  StackActions,
  createNavigationContainerRef,
} from '@react-navigation/native';
import {
  TransitionPresets,
  createStackNavigator,
} from '@react-navigation/stack';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { bloom, colors } from '../theme';
import { useApp } from '../context/AppContext';
import { onCallAlert, takeOpenedLink } from '../utils/callAlerts';
import { linkTarget } from './links';
import TabBar from './TabBar';
import { FrameContext } from './headerSlots';
import { StackHeader } from '../components/Header';
import { LogoBadge } from '../components/Logo';
import { TabTopBarRight, TopBarView } from '../components/Live';
import HostHubScreen from '../screens/hostdash/HostDashboardScreen';
import {
  DashProfileScreen,
  DashAudioScreen,
  DashVideoScreen,
  DashLiveScreen,
  DashGiftsScreen,
} from '../screens/hostdash/SectionsA';
import {
  DashWalletScreen,
  DashTransactionsScreen,
  DashWithdrawalsScreen,
  DashAgencyScreen,
  DashRankingScreen,
} from '../screens/hostdash/SectionsB';
import KycScreen from '../screens/hostdash/KycScreen';
import {
  DashNotificationsScreen,
  DashHelpScreen,
  DashSettingsScreen,
  DashStatusScreen,
  DashPerformanceScreen,
} from '../screens/hostdash/SectionsC';
import {
  DashChatScreen,
  DashAvailabilityScreen,
  DashReferralScreen,
  DashRulesScreen,
  DashHostIdScreen,
} from '../screens/hostdash/SectionsD';

import WelcomeScreen from '../screens/auth/WelcomeScreen';
import PhoneLoginScreen from '../screens/auth/PhoneLoginScreen';
import ReconnectScreen from '../screens/auth/ReconnectScreen';
import OtpScreen from '../screens/auth/OtpScreen';
import RoleChoiceScreen from '../screens/auth/RoleChoiceScreen';
import HostPendingScreen from '../screens/auth/HostPendingScreen';
import ProfileSetupScreen from '../screens/setup/ProfileSetupScreen';

import { ForYouScreen, HostListScreen } from '../screens/feed/FeedScreens';
import CoinsScreen from '../screens/coins/CoinsScreen';
import LiveRoomScreen from '../screens/live/LiveRoomScreen';
import MatchScreen from '../screens/match/MatchScreen';
import RandomCallScreen from '../screens/match/RandomCallScreen';
import HostProfileScreen from '../screens/host/HostProfileScreen';
import MomentsScreen from '../screens/moments/MomentsScreen';
import CreateMomentScreen from '../screens/moments/CreateMomentScreen';
import RoomsScreen from '../screens/rooms/RoomsScreen';
import RoomScreen from '../screens/rooms/RoomScreen';
import CreateRoomScreen from '../screens/rooms/CreateRoomScreen';
import {
  LeaderboardScreen,
  SearchScreen,
} from '../screens/home/DiscoverExtras';
import { AristocracyScreen, VipScreen } from '../screens/me/MembershipScreens';
import {
  DiamondsScreen,
  FamilyScreen,
  TasksScreen,
  VisitorsScreen,
} from '../screens/me/ToolScreens';
import {
  BackpackScreen,
  EventCenterScreen,
  StoreScreen,
} from '../screens/me/ShopScreens';
import ChatListScreen from '../screens/chat/ChatListScreen';
import ChatRoomScreen from '../screens/chat/ChatRoomScreen';
import CallScreen from '../screens/call/CallScreen';
import CallEndedScreen from '../screens/call/CallEndedScreen';
import CallHistoryScreen from '../screens/call/CallHistoryScreen';
import IncomingCallScreen from '../screens/call/IncomingCallScreen';
import MyProfileScreen from '../screens/profile/MyProfileScreen';
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import SettingsScreen from '../screens/profile/SettingsScreen';
import NotificationsScreen from '../screens/profile/NotificationsScreen';
import DeleteAccountScreen from '../screens/profile/DeleteAccountScreen';
import {
  BlockedUsersScreen,
  ContentScreen,
  FollowersScreen,
  ReportScreen,
  VerificationScreen,
} from '../screens/profile/MiscScreens';
import HostDashboardScreen from '../screens/wallet/HostDashboardScreen';
import WithdrawScreen from '../screens/wallet/WithdrawScreen';
import TransactionsScreen from '../screens/wallet/TransactionsScreen';
import BecomeHostScreen from '../screens/wallet/BecomeHostScreen';
import HostApplyScreen from '../screens/host/HostApplyScreen';
import HostStatusScreen from '../screens/host/HostStatusScreen';
import HostCenterScreen from '../screens/host/HostCenterScreen';
import GoLiveScreen from '../screens/live/GoLiveScreen';
import MyLiveScreen from '../screens/live/MyLiveScreen';
import LiveSummaryScreen from '../screens/live/LiveSummaryScreen';
import AppGateScreen from '../screens/auth/AppGateScreen';
import { APP_VERSION } from '../api/client';
import { appGate } from '../utils/appSettings';

const Stack = createStackNavigator();
const Tab = createMaterialTopTabNavigator();
const LazyPlaceholder = () => (
  <View style={{ flex: 1, backgroundColor: colors.background }} />
);

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: colors.background,
    primary: colors.primary,
  },
};

// Bottom tabs: For You · Search · Chat. Coins live on the balance pill in the
// top bar. A 4th tab: Menu (Host Dashboard) for hosts, Me for users. Rooms open
// from the Rooms page in the stack, not from a tab.
const SearchTab = props => <SearchScreen {...props} tab />;
// Recharge opened from anywhere (low balance, gifts…): the Coins page with a back button.
const WalletScreen = props => <CoinsScreen {...props} stack />;

// Tells each tab's TopBar to hand its icons to the shared bar above the pages.
const tabLayout = ({ route, children }) => (
  <FrameContext.Provider
    value={{ kind: 'tabs', routeKey: route.key, headerShown: true }}
  >
    {children}
  </FrameContext.Provider>
);

function MainTabs() {
  const insets = useSafeAreaInsets();
  const [focused, setFocused] = useState(null);
  return (
    // One top bar above the pager stays put while the pages swipe under it.
    <View style={[styles.tabs, { paddingTop: insets.top }]}>
      <TopBarView right={<TabTopBarRight routeKey={focused} />} />
      <MainPager onFocus={setFocused} />
    </View>
  );
}

const renderTabBar = props => <TabBar {...props} />;

const HostMenuTab = () => <HostHubScreen inTab />;
// Users: their profile, settings and Log out, one tap away.
const MeTab = props => <MyProfileScreen {...props} inTab />;

function MainPager({ onFocus }) {
  const { isHost } = useApp();
  return (
    // Pager-style tabs: swipe left/right between pages.
    <Tab.Navigator
      screenLayout={tabLayout}
      screenListeners={({ route }) => ({ focus: () => onFocus(route.key) })}
      tabBarPosition="bottom"
      tabBar={renderTabBar}
      screenOptions={{
        lazy: true,
        lazyPreloadDistance: 1,
        lazyPlaceholder: LazyPlaceholder,
      }}
    >
      <Tab.Screen name="ForYou" component={ForYouScreen} />
      <Tab.Screen name="SearchTab" component={SearchTab} />
      <Tab.Screen name="Chats" component={ChatListScreen} />
      {isHost ? (
        <Tab.Screen name="HostMenu" component={HostMenuTab} />
      ) : (
        <Tab.Screen name="MeTab" component={MeTab} />
      )}
    </Tab.Navigator>
  );
}

// Full-screen experiences (calls, lives, rooms) fade in without the header.
const immersive = {
  cardStyleInterpolator: ({ current }) => ({
    cardStyle: { opacity: current.progress },
  }),
  gestureEnabled: false,
};
// Screens that use <Header/> get the shared header that stays still between them.
const withHeader = { headerShown: true };

const stackLayout = ({ route, options, children }) => (
  <FrameContext.Provider
    value={{
      kind: 'stack',
      routeKey: route.key,
      headerShown: !!options.headerShown,
    }}
  >
    {children}
  </FrameContext.Provider>
);
const renderHeader = props => <StackHeader {...props} />;

const navigationRef = createNavigationContainerRef();

export default function RootNavigator() {
  const {
    hydrated,
    authed,
    reconnecting,
    config,
    incomingCall,
    setIncomingCall,
    isHost,
  } = useApp();
  const gate = appGate(config, APP_VERSION, Platform.OS);

  // Opened from a call notification, the call can be here before the screens are.
  const [navReady, setNavReady] = useState(false);

  // Ring the host wherever she is in the app.
  useEffect(() => {
    if (!incomingCall || !authed || !navReady || !navigationRef.isReady())
      return;
    navigationRef.navigate('IncomingCall', { caller: incomingCall });
    setIncomingCall(null);
  }, [incomingCall, authed, navReady, setIncomingCall]);

  // A tapped message or update opens its screen, or else the notifications list.
  useEffect(() => {
    if (!authed || !navReady) return;
    const openTapped = async () => {
      const link = await takeOpenedLink();
      if (link === null || !navigationRef.isReady()) return;
      const [name, params] = linkTarget(link, isHost) || ['Notifications'];
      const now = navigationRef.getCurrentRoute();
      const same =
        now?.name === name && now.params?.chat?.userId === params?.chat?.userId;
      if (!same) navigationRef.dispatch(StackActions.push(name, params));
    };
    openTapped();
    return onCallAlert(type => type === 'link' && openTapped());
  }, [authed, navReady, isHost]);

  // Wait for the saved session so the login screen doesn’t flash on launch.
  // On slow internet this can take several seconds, so never leave it blank.
  if (!hydrated) {
    return (
      <View style={styles.launch}>
        <LogoBadge size={140} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }
  if (gate) return <AppGateScreen gate={gate} />;
  if (reconnecting && !authed) return <ReconnectScreen />;

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={theme}
      onReady={() => setNavReady(true)}
    >
      <Stack.Navigator
        screenLayout={stackLayout}
        screenOptions={{
          ...TransitionPresets.SlideFromRightIOS,
          headerShown: false,
          headerMode: 'float',
          header: renderHeader,
          cardStyle: { backgroundColor: colors.background },
        }}
      >
        {!authed ? (
          <>
            <Stack.Screen name="Welcome" component={WelcomeScreen} />
            <Stack.Screen
              name="PhoneLogin"
              component={PhoneLoginScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Otp"
              component={OtpScreen}
              options={withHeader}
            />
            {/* A number REBU has never seen chooses a side. Joining as a user
                creates the account here and now; applying as a host creates
                nothing until an admin approves it, so HostPending is where that
                number lands on every sign-in until then. */}
            <Stack.Screen
              name="RoleChoice"
              component={RoleChoiceScreen}
              // Draws its own floating back button over a pastel gradient,
              // so the shared header stays out of the way.
              options={{
                headerShown: false,
                cardStyle: { backgroundColor: bloom.bgTop },
              }}
            />
            <Stack.Screen
              name="ProfileSetup"
              component={ProfileSetupScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostSignup"
              component={HostApplyScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostPending"
              component={HostPendingScreen}
              options={withHeader}
            />
          </>
        ) : (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen
              name="Me"
              component={MyProfileScreen}
              options={withHeader}
            />
            <Stack.Screen name="Moments" component={MomentsScreen} />
            <Stack.Screen name="Rooms" component={RoomsScreen} />
            <Stack.Screen
              name="HostList"
              component={HostListScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="LiveRoom"
              component={LiveRoomScreen}
              options={immersive}
            />
            <Stack.Screen name="HostProfile" component={HostProfileScreen} />
            <Stack.Screen
              name="Spark"
              component={MatchScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Search"
              component={SearchScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Leaderboard"
              component={LeaderboardScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="CreateMoment"
              component={CreateMomentScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Room"
              component={RoomScreen}
              options={immersive}
            />
            <Stack.Screen
              name="CreateRoom"
              component={CreateRoomScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Vip"
              component={VipScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="RoyalClub"
              component={AristocracyScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Diamonds"
              component={DiamondsScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Visitors"
              component={VisitorsScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Tasks"
              component={TasksScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Family"
              component={FamilyScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Events"
              component={EventCenterScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Store"
              component={StoreScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="MyItems"
              component={BackpackScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="RandomCall"
              component={RandomCallScreen}
              options={immersive}
            />
            <Stack.Screen
              name="Call"
              component={CallScreen}
              options={immersive}
            />
            <Stack.Screen
              name="CallEnded"
              component={CallEndedScreen}
              options={immersive}
            />
            <Stack.Screen
              name="CallHistory"
              component={CallHistoryScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="IncomingCall"
              component={IncomingCallScreen}
              options={immersive}
            />
            <Stack.Screen name="ChatRoom" component={ChatRoomScreen} />
            <Stack.Screen
              name="EditProfile"
              component={EditProfileScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Settings"
              component={SettingsScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="DeleteAccount"
              component={DeleteAccountScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Notifications"
              component={NotificationsScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="BlockedUsers"
              component={BlockedUsersScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Followers"
              component={FollowersScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Report"
              component={ReportScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Verification"
              component={VerificationScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Content"
              component={ContentScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Wallet"
              component={WalletScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostDashboard"
              component={HostDashboardScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Withdraw"
              component={WithdrawScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="Transactions"
              component={TransactionsScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="BecomeHost"
              component={BecomeHostScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostApply"
              component={HostApplyScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostStatus"
              component={HostStatusScreen}
              options={withHeader}
            />
            <Stack.Screen
              name="HostCenter"
              component={HostCenterScreen}
              options={withHeader}
            />
            {/* Host Dashboard: the hub (also the hosts' Menu tab) and its 20 sections.
                Hosts only — for anyone else these screens don't exist, so a stale
                deeplink or an old back stack can't open one. A host who loses the
                role mid-session is dropped back to the tabs as they unmount. */}
            {!isHost ? null : (
              <>
                <Stack.Screen
                  name="HostDash"
                  component={HostHubScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashProfile"
                  component={DashProfileScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashAudio"
                  component={DashAudioScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashVideo"
                  component={DashVideoScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashLive"
                  component={DashLiveScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashGifts"
                  component={DashGiftsScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashWallet"
                  component={DashWalletScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashTransactions"
                  component={DashTransactionsScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashWithdrawals"
                  component={DashWithdrawalsScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="HostKyc"
                  component={KycScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashAgency"
                  component={DashAgencyScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashRanking"
                  component={DashRankingScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashNotifications"
                  component={DashNotificationsScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashHelp"
                  component={DashHelpScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashSettings"
                  component={DashSettingsScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashStatus"
                  component={DashStatusScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashPerformance"
                  component={DashPerformanceScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashChat"
                  component={DashChatScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashAvailability"
                  component={DashAvailabilityScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashReferral"
                  component={DashReferralScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashRules"
                  component={DashRulesScreen}
                  options={withHeader}
                />
                <Stack.Screen
                  name="DashHostId"
                  component={DashHostIdScreen}
                  options={withHeader}
                />
              </>
            )}
            <Stack.Screen
              name="GoLive"
              component={GoLiveScreen}
              options={immersive}
            />
            <Stack.Screen
              name="MyLive"
              component={MyLiveScreen}
              options={{ ...immersive, gestureEnabled: false }}
            />
            <Stack.Screen
              name="LiveSummary"
              component={LiveSummaryScreen}
              options={immersive}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  tabs: { flex: 1, backgroundColor: colors.background },
  launch: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    backgroundColor: colors.background,
  },
});
