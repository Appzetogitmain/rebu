import {
  appGate,
  compareVersions,
  featureOn,
  supportFor,
} from '../src/utils/appSettings';

const cfg = s => ({ settings: s });
const v = n => ({ android: n, ios: n });

test('compares versions as numbers', () => {
  expect(compareVersions('1.5.9', '1.5.10')).toBe(-1);
  expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
  expect(compareVersions('1.5', '1.5.0')).toBe(0);
});

test('stops the app only when the admin says so', () => {
  const gate = s => appGate(cfg(s), '1.5.9', 'android');
  expect(appGate(null, '1.5.9', 'android')).toBeNull();
  expect(gate({ minVersion: v('1.3.0'), latestVersion: v('1.6.0') })).toBeNull();
  expect(gate({ minVersion: v('1.6.0') })).toBe('update');
  expect(gate({ latestVersion: v('1.6.0'), forceUpdate: true })).toBe('update');
  expect(gate({ latestVersion: v('1.5.9'), forceUpdate: true })).toBeNull();
  expect(gate({ maintenance: true, minVersion: v('9.0.0') })).toBe('maintenance');
});

test('features stay on until switched off', () => {
  expect(featureOn(null, 'gifts')).toBe(true);
  expect(featureOn(cfg({ features: {} }), 'gifts')).toBe(true);
  expect(featureOn(cfg({ features: { gifts: false } }), 'gifts')).toBe(false);
});

test('help & support is split by audience', () => {
  const config = {
    settings: {
      support: {
        email: 'support@rebu.app',
        topics: [
          { id: 'a', title: 'Payment', audience: 'both' },
          { id: 'b', title: 'Withdrawal', audience: 'host' },
          { id: 'c', title: 'Recharge', audience: 'user' },
          { id: 'd', title: 'Legacy row' },
        ],
        faqs: [{ id: 'f1', q: 'Payout?', audience: 'host' }],
      },
    },
  };
  const users = supportFor(config, 'user');
  const hosts = supportFor(config, 'host');
  // Contact details are shared; the lists are not.
  expect(users.email).toBe('support@rebu.app');
  expect(users.topics.map(t => t.id)).toEqual(['a', 'c', 'd']);
  expect(hosts.topics.map(t => t.id)).toEqual(['a', 'b', 'd']);
  expect(users.faqs).toEqual([]);
  expect(hosts.faqs.map(f => f.id)).toEqual(['f1']);
  // Nothing configured at all is an empty screen, not a crash.
  expect(supportFor(null, 'user').topics).toEqual([]);
});
