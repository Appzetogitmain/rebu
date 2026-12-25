// Group calls on the real call screens, with the server, media and navigation faked.
import React from 'react';
import { Alert, AppState } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockPost = jest.fn();
const mockListeners = new Map();
const mockSetIncoming = jest.fn();
const mockRtc = { remoteUids: [], live: false, renew: jest.fn() };
let mockChannelArgs = [];

jest.mock('../src/api/client', () => ({ post: (...a) => mockPost(...a) }));
jest.mock('../src/api/socket', () => {
  const { useEffect, useRef } = require('react');
  return {
    useSocketEvent: (event, fn) => {
      const ref = useRef(fn);
      ref.current = fn;
      useEffect(() => {
        const h = p => ref.current(p);
        if (!mockListeners.has(event)) mockListeners.set(event, new Set());
        mockListeners.get(event).add(h);
        return () => mockListeners.get(event).delete(h);
      }, [event]);
    },
  };
});
jest.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    user: { id: 'me', photos: ['x'] },
    hostRates: { video: 80, voice: 40 },
    hostAgency: null,
    setIncomingCall: mockSetIncoming,
  }),
}));
jest.mock('../src/media/agora', () => ({
  useAgoraChannel: (...a) => {
    mockChannelArgs = a;
    return mockRtc;
  },
}));
jest.mock('react-native-agora', () => ({ RtcSurfaceView: 'RtcSurfaceView' }));
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: () => () => {},
}));
jest.mock(
  'lucide-react-native',
  () =>
    new Proxy({}, { get: (_t, k) => (k === '__esModule' ? false : String(k)) }),
);
jest.mock('../src/utils/secure', () => ({ useSecureScreen: () => {} }));
const mockOngoing = { start: jest.fn(), end: jest.fn(), alert: null };
jest.mock('../src/utils/callAlerts', () => ({
  startOngoingCall: (...a) => mockOngoing.start(...a),
  endOngoingCall: () => mockOngoing.end(),
  onCallAlert: fn => {
    mockOngoing.alert = fn;
    return () => {};
  },
  finishCallAlert: () => {},
  handOverCall: () => {},
  leaveLockScreen: () => {},
  startRinging: () => {},
  stopRinging: () => {},
  startRingback: () => {},
  stopRingback: () => {},
}));
jest.mock('../src/data/mock', () => ({ SONGS: [] }));
jest.mock('../src/data/economy', () => ({
  inr: n => `₹${n}`,
  netPerMinute: r => r,
}));
jest.mock('../src/components/Avatar', () => 'Avatar');
jest.mock('../src/components/GiftSheet', () => 'GiftSheet');
jest.mock('../src/components/GiftFx', () => ({
  useGiftFx: () => ({ play: () => {} }),
}));
jest.mock('../src/components/CoinPill', () => ({ CoinIcon: 'CoinIcon' }));
jest.mock('../src/components/Sheet', () => 'Sheet');
jest.mock('../src/components/ListRow', () => 'ListRow');
jest.mock('../src/components/IconButton', () => 'IconButton');

const CallScreen = require('../src/screens/call/CallScreen').default;
const IncomingCallScreen =
  require('../src/screens/call/IncomingCallScreen').default;
const { activeCall, addRinging } = require('../src/utils/callState');

const call = (id, extra) => ({
  id,
  hostUid: 1,
  callerUid: { a: 11, b: 12, c: 13 }[id],
  connectedAt: new Date().toISOString(),
  ...extra,
});
const person = (id, name) => ({
  id: `u-${id}`,
  name,
  photo: 'p',
  call: call(id),
});
const emit = (event, p) =>
  act(async () => mockListeners.get(event)?.forEach(fn => fn(p)));
const incoming = (id, name) =>
  emit('call:incoming', {
    call: call(id),
    caller: person(id, name),
    joining: true,
  });
const texts = t =>
  t.root
    .findAll(n => typeof n.type === 'string' && n.type === 'Text')
    .map(n => [n.props.children].flat(9).join(''))
    .join('|');
const nav = () => ({
  replace: jest.fn(),
  goBack: jest.fn(),
  navigate: jest.fn(),
  isFocused: jest.fn(() => true),
});

let tree;
const mount = async (Screen, params) => {
  const navigation = nav();
  await act(async () => {
    tree = renderer.create(
      <Screen navigation={navigation} route={{ params }} />,
    );
  });
  return navigation;
};
const host = () =>
  mount(CallScreen, {
    user: person('a', 'Rohan'),
    video: true,
    incoming: true,
    call: call('a'),
    agora: { channel: 'r' },
  });
const user = joined =>
  mount(CallScreen, {
    user: { id: 'h', name: 'Zoya' },
    video: true,
    random: true,
    call: call('b', { joined, connectedAt: null }),
    agora: joined ? null : { channel: 'r' },
  });
const pressText = label =>
  act(async () => {
    let n = tree.root.findAll(
      x => x.type === 'Text' && [x.props.children].flat().join('') === label,
    )[0];
    while (!n.props.onPress) n = n.parent;
    n.props.onPress();
  });
const icon = name =>
  tree.root.findAll(n => n.type === 'IconButton' && n.props.icon === name)[0];
const posted = () => mockPost.mock.calls.map(c => c[0]);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockPost.mockReset().mockImplementation(async url => {
    const [, , id, what] = url.split('/');
    return what === 'accept'
      ? { call: call(id), agora: { channel: 'r' } }
      : {
          call: { id, status: 'ended', earned: { a: 10, b: 20, c: 5 }[id] },
          agora: { token: 't2' },
        };
  });
  Alert.alert.mockClear();
  mockSetIncoming.mockReset();
  mockRtc.remoteUids = [];
  activeCall.hostInCall = false;
  activeCall.ringing = [];
});
afterEach(async () => {
  if (tree) await act(async () => tree.unmount());
  tree = null;
  jest.useRealTimers();
});

test('a normal 1-to-1 call stays as it was', async () => {
  const n = await host();
  expect(texts(tree)).toContain('Earning ₹80/min');
  await act(async () => icon('PhoneOff').props.onPress());
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(posted()).toEqual(['/calls/a/end']);
  expect(n.replace).toHaveBeenCalledWith(
    'CallEnded',
    expect.objectContaining({ status: 'completed', earned: 10 }),
  );
});

test('host accepts a second caller; ending asks first, then sums everyone', async () => {
  const n = await host();
  await incoming('b', 'Amit');
  expect(texts(tree)).toContain('Wants to join');
  await pressText('Accept');
  expect(posted()).toEqual(['/calls/b/accept']);
  expect(texts(tree)).toContain('Earning ₹160/min');
  await act(async () => icon('PhoneOff').props.onPress());
  expect(posted()).toEqual(['/calls/b/accept']); // nothing ended yet
  const [, , buttons] = Alert.alert.mock.calls[0];
  await act(async () => buttons[1].onPress());
  expect(posted()).toEqual(['/calls/b/accept', '/calls/b/end', '/calls/a/end']);
  expect(n.replace).toHaveBeenCalledTimes(1);
  expect(n.replace).toHaveBeenCalledWith(
    'CallEnded',
    expect.objectContaining({ earned: 30, people: ['Rohan', 'Amit'] }),
  );
});

test('first caller leaves: the call goes on with the second', async () => {
  const n = await host();
  await incoming('b', 'Amit');
  await pressText('Accept');
  await emit('call:ended', {
    callId: 'a',
    status: 'ended',
    reason: 'hangup',
    earned: 10,
  });
  expect(n.replace).not.toHaveBeenCalled();
  expect(texts(tree)).toContain('Amit');
  expect(texts(tree)).toContain('Earning ₹80/min');
  await emit('call:ended', {
    callId: 'b',
    status: 'ended',
    reason: 'hangup',
    earned: 20,
  });
  expect(n.replace).toHaveBeenCalledWith(
    'CallEnded',
    expect.objectContaining({ earned: 30 }),
  );
});

test('both callers leave in one burst: the call still ends', async () => {
  const n = await host();
  await incoming('b', 'Amit');
  await pressText('Accept');
  await act(async () => {
    for (const id of ['a', 'b'])
      mockListeners
        .get('call:ended')
        .forEach(fn =>
          fn({ callId: id, status: 'ended', reason: 'hangup', earned: 5 }),
        );
  });
  expect(n.replace).toHaveBeenCalledWith(
    'CallEnded',
    expect.objectContaining({ earned: 10 }),
  );
});

test('first caller leaves while the second still rings: the second is not declined', async () => {
  const n = await host();
  addRinging(person('b', 'Amit'));
  await incoming('b', 'Amit');
  await emit('call:ended', {
    callId: 'a',
    status: 'ended',
    reason: 'hangup',
    earned: 10,
  });
  expect(n.replace).toHaveBeenCalledWith('CallEnded', expect.anything());
  expect(mockSetIncoming).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Amit' }),
  );
  await act(async () => tree.unmount());
  tree = null;
  expect(posted()).toEqual([]);
});

test('blocking one person in a group removes only them', async () => {
  await host();
  await incoming('b', 'Amit');
  await pressText('Accept');
  const row = tree.root.findAll(
    n => n.type === 'ListRow' && n.props.title === 'Block Amit',
  )[0];
  await act(async () => row.props.onPress());
  expect(posted()).toEqual([
    '/calls/b/accept',
    '/me/blocked/u-b',
    '/calls/b/end',
  ]);
});

test('a caller who rings while the host is in a chat is offered in an alert', async () => {
  const n = await host();
  n.isFocused.mockReturnValue(false);
  await incoming('b', 'Amit');
  expect(Alert.alert.mock.calls[0][0]).toBe('Amit is calling');
  await act(async () => Alert.alert.mock.calls[0][2][1].onPress());
  expect(posted()).toEqual(['/calls/b/accept']);
});

test('two callers ring together: the second waits, then rings', async () => {
  addRinging(person('a', 'Rohan'));
  addRinging(person('b', 'Amit'));
  const n = await mount(IncomingCallScreen, { caller: person('a', 'Rohan') });
  expect(texts(tree)).toContain('1 more person is calling');
  await act(async () => icon('PhoneOff').props.onPress());
  await emit('call:ended', { callId: 'a' });
  expect(n.goBack).not.toHaveBeenCalled();
  expect(n.replace).toHaveBeenCalledTimes(1);
  expect(n.replace).toHaveBeenCalledWith('IncomingCall', {
    caller: expect.objectContaining({ name: 'Amit' }),
  });
});

test('answering the first of two offers the second inside the call', async () => {
  addRinging(person('b', 'Amit'));
  await host();
  expect(texts(tree)).toContain('Wants to join');
});

test('a joining user waits without media, then hears host and members only', async () => {
  await user(true);
  expect(texts(tree)).toContain('you join it as a group');
  expect(mockChannelArgs[0]).toBeNull();
  await emit('call:accepted', {
    call: call('b', { joined: true }),
    agora: { channel: 'r' },
  });
  expect(mockChannelArgs[0]).toEqual({ channel: 'r' });
  expect(mockChannelArgs[1].only).toEqual([1]);
  await emit('call:members', {
    callId: 'b',
    members: [{ uid: 11, user: { id: 'u-a', name: 'Rohan' } }],
  });
  expect(mockChannelArgs[1].only).toEqual([1, 11]);
  expect(texts(tree)).toContain('Rohan is in this call too');
  await emit('call:members', { callId: 'b', members: [] });
  expect(mockChannelArgs[1].only).toEqual([1]);
});

test('a long call gets a new media token', async () => {
  await user(false);
  await act(async () => mockChannelArgs[1].onTokenExpiring());
  expect(posted()).toEqual(['/calls/b/token']);
  expect(mockRtc.renew).toHaveBeenCalledWith('t2');
});

describe('while she uses another app', () => {
  let change;
  beforeEach(() => {
    mockOngoing.start.mockClear();
    mockOngoing.end.mockClear();
    mockRtc.live = true;
    mockRtc.setCameraOn = jest.fn();
    AppState.currentState = 'active';
    const subs = new Set();
    change = s => act(async () => subs.forEach(fn => fn(s)));
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
      subs.add(fn);
      return { remove: () => subs.delete(fn) };
    });
  });
  afterEach(() => {
    mockRtc.live = false;
  });

  test('the call is kept going, with the camera paused until she is back', async () => {
    await host();
    expect(mockOngoing.start).toHaveBeenCalledWith('Rohan', expect.any(Number));
    await change('background');
    expect(mockRtc.setCameraOn).toHaveBeenLastCalledWith(false);
    expect(mockOngoing.end).not.toHaveBeenCalled();
    await change('active');
    expect(mockRtc.setCameraOn).toHaveBeenLastCalledWith(true);
  });

  test('hanging up from the notification ends the call and frees the microphone', async () => {
    await host();
    await change('background');
    await act(async () => mockOngoing.alert('hangup'));
    expect(posted()).toEqual(['/calls/a/end']);
    expect(mockOngoing.end).toHaveBeenCalled();
    expect(mockChannelArgs[0]).toBeNull();
  });

  test('the other side hanging up frees the microphone too', async () => {
    await host();
    await change('background');
    await emit('call:ended', { callId: 'a', status: 'ended', reason: 'hangup' });
    expect(mockOngoing.end).toHaveBeenCalled();
    expect(mockChannelArgs[0]).toBeNull();
  });
});
