// Where a tapped notification leads.
import { linkTarget } from '../src/navigation/links';

test('links from the server open their screen', () => {
  const chat = ['ChatRoom', { chat: { userId: 'u1' } }];
  expect(linkTarget('rebu://chat/u1')).toEqual(chat);
  expect(linkTarget('rebu://user/u1')).toEqual(chat);
  expect(linkTarget('rebu://calls')).toEqual(['CallHistory']);
  expect(linkTarget('rebu://host/earnings', true)).toEqual(['HostDashboard']);
  expect(linkTarget('rebu://host/withdrawals', true)).toEqual(['Withdraw']);
  expect(linkTarget('rebu://host', true)).toEqual(['HostCenter']);
  expect(linkTarget('rebu://host', false)).toEqual(['HostStatus']);
});

test('anything else has no screen of its own', () => {
  [
    '',
    null,
    'rebu://',
    'rebu://support/1',
    'rebu://chat',
    'https://x.test',
  ].forEach(l => expect(linkTarget(l)).toBe(null));
});
