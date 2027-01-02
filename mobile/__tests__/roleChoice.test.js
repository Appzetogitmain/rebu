import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('lucide-react-native', () => {
  const React2 = require('react');
  return new Proxy(
    {},
    {
      get: (_, name) =>
        name === '__esModule'
          ? false
          : () => React2.createElement('Icon', { name: String(name) }),
    },
  );
});
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
// The native driver has no host view under react-test-renderer.
jest.mock('../src/components/useReducedMotion', () => () => true);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 44, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../src/navigation/headerSlots', () => ({ useFrame: () => null }));
jest.mock('../src/api/client', () => ({
  signupApi: () => ({
    rules: () =>
      Promise.resolve({
        hostApplications: true,
        rules: { womenOnly: true },
        rates: { video: [10, 20] },
        phone: '8909090909',
      }),
  }),
}));

const RoleChoiceScreen =
  require('../src/screens/auth/RoleChoiceScreen').default;

test('shows the verified number and opens both signup flows', async () => {
  const navigate = jest.fn();
  let tree;
  await act(async () => {
    tree = renderer.create(
      <RoleChoiceScreen
        navigation={{ navigate, popToTop: jest.fn() }}
        route={{ params: { phone: '8909090909', signupToken: 't' } }}
      />,
    );
  });
  const json = JSON.stringify(tree.toJSON());
  expect(json).toContain('Number verified');
  expect(json).toContain('+91 \u2022\u2022\u2022\u2022\u2022\u20220909');
  expect(json).toContain('How do you want to join REBU?');
  expect(json).toContain('Women only');
  // Both cards still reach their flows.
  const presses = [
    ...new Set(
      tree.root
        .findAll(
          n =>
            typeof n.props.onPress === 'function' &&
            /Join as a User|Apply as a Host/.test(
              n.props.accessibilityLabel || '',
            ),
        )
        .map(n => n.props.onPress),
    ),
  ];
  expect(presses).toHaveLength(2);
  presses.forEach(p => act(() => p()));
  expect(navigate.mock.calls.map(c => c[0])).toEqual([
    'ProfileSetup',
    'HostSignup',
  ]);
  // The rules call still feeds the next screen.
  expect(navigate.mock.calls[0][1]).toMatchObject({
    phone: '8909090909',
    signupToken: 't',
    maxRate: 20,
  });
});
