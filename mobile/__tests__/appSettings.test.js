import {
  appGate,
  compareVersions,
  featureOn,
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
