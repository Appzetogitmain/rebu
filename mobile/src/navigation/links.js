/** rebu://… links from the server → [screen, params], or null for no screen. */
export function linkTarget(link, isHost) {
  const [, path = '', id] = /^rebu:\/\/([^/]+)\/?(.*)$/.exec(link || '') || [];
  switch (path) {
    case 'chat':
    case 'user': // a new follower: "Say hi and start a chat"
      return id ? ['ChatRoom', { chat: { userId: id } }] : null;
    case 'calls':
      return ['CallHistory'];
    case 'host':
      if (id === 'earnings') return [isHost ? 'HostDashboard' : 'HostStatus'];
      if (id === 'withdrawals') return [isHost ? 'Withdraw' : 'HostStatus'];
      if (id === 'kyc') return [isHost ? 'HostKyc' : 'HostStatus'];
      if (id === 'status') return ['HostStatus'];
      return [isHost ? 'HostCenter' : 'HostStatus'];
    case 'moment':
      return ['Moments'];
    case 'wallet':
      return ['Wallet'];
    default:
      return null;
  }
}
