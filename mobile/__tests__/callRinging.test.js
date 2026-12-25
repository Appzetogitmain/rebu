// Ringing on the incoming-call screen, and catching up after REBU was in the background.
import React from 'react';
import { AppState } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockPost = jest.fn();
const mockAlerts = {
  finishCallAlert: jest.fn(),
  handOverCall: jest.fn(),
  leaveLockScreen: jest.fn(),
  startRinging: jest.fn(),
  stopRinging: jest.fn(),
};
jest.mock('../src/utils/callAlerts', () => mockAlerts);
jest.mock('../src/api/client', () => ({ post: (...a) => mockPost(...a) }));
jest.mock('../src/api/socket', () => ({ useSocketEvent: () => {} }));
jest.mock('../src/context/AppContext', () => ({
  useApp: () => ({ hostRates: { video: 80, voice: 40 }, hostAgency: null }),
}));
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('lucide-react-native', () => ({
  Phone: 'Phone',
  PhoneOff: 'PhoneOff',
  Video: 'Video',
}));
jest.mock('../src/utils/secure', () => ({ useSecureScreen: () => {} }));
jest.mock('../src/data/economy', () => ({
  inr: n => `₹${n}`,
  netPerMinute: r => r,
}));
jest.mock('../src/components/Avatar', () => 'Avatar');
jest.mock('../src/components/IconButton', () => 'IconButton');

const IncomingCallScreen =
  require('../src/screens/call/IncomingCallScreen').default;
const {
  activeCall,
  addRinging,
  compareRinging,
  dropRinging,
} = require('../src/utils/callState');

const ring = (id, extra) => ({ name: 'Rohan', call: { id }, ...extra });
let change;
let nav;
const show = async caller => {
  let r;
  await act(async () => {
    r = renderer.create(
      <IncomingCallScreen navigation={nav} route={{ params: { caller } }} />,
    );
  });
  return r;
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  activeCall.ringing = [];
  activeCall.hostInCall = false;
  activeCall.answering = null;
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    change = fn;
    return { remove: () => {} };
  });
  nav = { replace: jest.fn(), goBack: jest.fn() };
});

test('rings on screen, hands over to a notification and back', async () => {
  await show(ring('r1'));
  expect(mockAlerts.startRinging).toHaveBeenCalledWith('r1');
  change('background');
  expect(mockAlerts.handOverCall).toHaveBeenCalledTimes(1);
  change('active');
  expect(mockAlerts.startRinging).toHaveBeenCalledTimes(2);
});

test('call notifications off: silent once she leaves REBU', async () => {
  await show(ring('r2', { alert: false }));
  change('background');
  expect(mockAlerts.handOverCall).not.toHaveBeenCalled();
  expect(mockAlerts.stopRinging).toHaveBeenCalledWith('r2');
});

test('Answer on the notification accepts the call once', async () => {
  mockPost.mockResolvedValue({ call: { id: 'r3' }, agora: {} });
  await show(ring('r3', { answer: true }));
  expect(mockPost.mock.calls).toEqual([['/calls/r3/accept']]);
  expect(nav.replace).toHaveBeenCalledWith('Call', expect.anything());
  expect(mockAlerts.leaveLockScreen).not.toHaveBeenCalled();
  expect(activeCall.answering).toBe(null);
});

test('answering a call that just ended goes back behind the lock screen', async () => {
  mockPost.mockRejectedValue(new Error('no longer ringing'));
  await show(ring('r4', { answer: true }));
  expect(nav.goBack).toHaveBeenCalled();
  expect(mockAlerts.leaveLockScreen).toHaveBeenCalled();
});

test('catching up: finds missed calls and drops ended ones', () => {
  addRinging(ring('old'));
  addRinging(ring('accepting'));
  addRinging(ring('newer'));
  addRinging(ring('declined'));
  dropRinging('declined');
  activeCall.answering = 'accepting';
  const { missed, gone } = compareRinging(
    [{ id: 'missed' }, { id: 'declined' }],
    ['old', 'accepting'],
  );
  expect(missed.map(c => c.id)).toEqual(['missed']);
  expect(gone).toEqual(['old']);
});
