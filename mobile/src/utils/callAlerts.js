// Ringing for incoming calls (native side: android CallAlerts.kt): a call
// notification while the host uses another app or the phone is locked, and
// ringtone + vibration while REBU is on screen. Does nothing where the native
// module is missing (iOS, tests).
import {
  Alert,
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const { CallAlerts } = NativeModules;
const RING_MS = 30000;
const ASKED_KEY = 'rebu.callAccessAsked.v1';
const AUTOSTART_KEY = 'rebu.autostartAsked.v1';

const args = ring => [
  ring.call.id,
  ring.name || '',
  !!ring.video,
  Math.max(
    1000,
    RING_MS - (ring.at ? Math.max(0, Date.now() - ring.at) : 0),
  ),
];

/** REBU isn't on screen: ring with a notification. */
export const showCallAlert = ring => CallAlerts?.show(...args(ring));
/** She left REBU while this call was ringing on screen. */
export const handOverCall = ring => CallAlerts?.handOver(...args(ring));
/** The call was answered, declined or ended: stop everything about it. */
export const finishCallAlert = callId => callId && CallAlerts?.finish(callId);
export const startRinging = callId => callId && CallAlerts?.startRinging(callId);
/** Without an id: whatever is ringing. */
export const stopRinging = callId => CallAlerts?.stopRinging(callId || null);
export const leaveLockScreen = () => CallAlerts?.leaveLockScreen();

/** What the caller hears until the host answers. */
export const startRingback = () => CallAlerts?.startRingback();
export const stopRingback = () => CallAlerts?.stopRingback();
/** Whose chat is on screen (null: none): their messages need no banner. */
export const setOpenChat = peerId => CallAlerts?.setOpenChat(peerId || null);

// While a call runs, a service keeps the microphone and our timers going in the
// background. The headless task it starts lasts until endOngoingCall().
let ongoing = false;
let finishTask = null;
/** Also call it again to update the notification. since: connect time, 0 while ringing. */
export function startOngoingCall(name, since) {
  ongoing = true;
  CallAlerts?.startOngoing(name || '', since || 0);
}
export function endOngoingCall() {
  if (!ongoing) return;
  ongoing = false;
  CallAlerts?.stopOngoing();
  finishTask?.();
  finishTask = null;
}
export const ongoingCallTask = () =>
  new Promise(resolve => {
    if (ongoing) finishTask = resolve;
    else resolve();
  });

/** The call notification that opened REBU: { callId, action: 'open' | 'answer' } or null. */
export const takeOpenedCall = async () =>
  (await CallAlerts?.takeOpened().catch(() => null)) || null;
/** The message or update that opened REBU: its rebu:// link ('' = none), or null. */
export const takeOpenedLink = async () =>
  (await CallAlerts?.takeOpenedLink().catch(() => null)) ?? null;
export const getPushToken = async () =>
  (await CallAlerts?.getPushToken().catch(() => null)) || null;

/** The Decline button works while JavaScript isn't running, so it needs the login. */
export const setAlertSession = (apiUrl, token) =>
  token ? CallAlerts?.setSession(apiUrl, token) : CallAlerts?.clearSession();

/**
 * fn('sync'): check what is ringing. fn('token'): the push token changed.
 * fn('link'): she tapped a message or update.
 * fn('hangup'): "Hang up" on the notification of the running call.
 */
export function onCallAlert(fn) {
  const sub = DeviceEventEmitter.addListener('rebuCall', fn);
  return () => sub.remove();
}

// Android shows one permission question at a time; share it.
let asking = null;
/** Everyone: messages, gifts and updates (Android 13+ asks; older phones allow it). */
export function askNotifications() {
  if (!CallAlerts || Platform.Version < 33) return Promise.resolve();
  asking =
    asking ||
    PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS')
      .catch(() => null)
      .finally(() => {
        asking = null;
      });
  return asking;
}

/**
 * Hosts: allow notifications (Android 13+) and calls over the lock screen
 * (a separate switch on Android 14+). Explains itself once, then leaves her alone.
 */
export async function askCallAccess() {
  if (!CallAlerts) return;
  await askNotifications();
  const access = await CallAlerts.getAccess();
  if (access.notifications && access.fullScreen) {
    if (access.autostart) await askAutostart();
    return;
  }
  if (await AsyncStorage.getItem(ASKED_KEY).catch(() => null)) return;
  AsyncStorage.setItem(ASKED_KEY, '1').catch(() => {});
  const what = access.notifications ? 'fullScreen' : 'notifications';
  Alert.alert(
    'Don’t miss calls',
    what === 'notifications'
      ? 'Turn on notifications so your phone rings when someone calls you while you use other apps.'
      : 'Allow full-screen notifications so calls show up when your phone is locked.',
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open settings', onPress: () => CallAlerts.openSettings(what) },
    ],
  );
}

/** Some brands stop closed apps from ringing until they are allowed to autostart. */
async function askAutostart() {
  if (await AsyncStorage.getItem(AUTOSTART_KEY).catch(() => null)) return;
  AsyncStorage.setItem(AUTOSTART_KEY, '1').catch(() => {});
  Alert.alert(
    'Ring when REBU is closed',
    'Your phone can stop closed apps from ringing. Find REBU in the next screen and turn on Autostart.',
    [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Open settings',
        onPress: () => CallAlerts.openSettings('autostart'),
      },
    ],
  );
}
