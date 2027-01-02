import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ME } from '../data/mock';
import {
  API_URL,
  APP_VERSION,
  del,
  get,
  getToken,
  loadToken,
  patch,
  post,
  put,
  setToken,
  setUnauthorizedHandler,
} from '../api/client';
import {
  connectSocket,
  disconnectSocket,
  emitLocal,
  onSocket,
} from '../api/socket';
import { refreshHosts } from '../api/hosts';
import { applyEconomy, hostBalance } from '../data/economy';
import {
  activeCall,
  addRinging,
  compareRinging,
  dropRinging,
} from '../utils/callState';
import {
  askCallAccess,
  askNotifications,
  finishCallAlert,
  getPushToken,
  leaveLockScreen,
  onCallAlert,
  setAlertSession,
  showCallAlert,
  stopRinging,
  takeOpenedCall,
} from '../utils/callAlerts';

const AppContext = createContext(null);

// Device-only preferences (everything else lives on the server).
const STORE_KEY = 'rebu.state.v2';

// Restoring the saved session at launch.
const RESTORE_TIMEOUT_MS = 8000;
const RESTORE_RETRY_MS = 5000;
// While the reconnecting screen is up, try again often so the app opens the
// moment the network comes back.
const RECONNECT_RETRY_MS = 1500;
const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};
/** REBU itself said so: the login is no longer valid, or the account is blocked. */
const sessionIsOver = e =>
  (e.status === 401 && e.code === 'unauthorized') ||
  (e.status === 403 && e.code === 'forbidden');

export const HOST_RATE_TIERS = {
  video: [30, 40, 60, 80, 100, 150, 200, 300],
  voice: [15, 20, 30, 40, 60, 80, 100, 150],
};

// Server user → the shape screens already use (photos[0], age, vip…).
const PLACEHOLDER = 'https://i.pravatar.cc/800?img=68';
// From a server host block: online + per-type switches (older servers send online only).
const availFrom = h => ({
  video: !!h?.online && h?.available?.video !== false,
  voice: !!h?.online && h?.available?.voice !== false,
});

export function toAppUser(u) {
  const age = u.dob
    ? Math.floor((Date.now() - new Date(u.dob).getTime()) / (365.25 * 864e5))
    : null;
  return {
    ...ME,
    id: u.id || u._id,
    phone: u.phone,
    email: u.email || '',
    name: u.name || '',
    gender: u.gender,
    age,
    dob: u.dob,
    city: u.city || '',
    bio: u.bio || '',
    photos: u.photos?.length ? u.photos : [PLACEHOLDER],
    verified: !!u.verified,
    vip: u.vip?.until && new Date(u.vip.until) > new Date() ? u.vip.level : 0,
    followers: u.followersCount || 0,
    senderTier: u.senderTier || null,
    following: (u.following || []).length,
    server: u,
  };
}

const EMPTY_STORE = {
  balance: null,
  diamonds: 0,
  vip: { level: 0, until: null },
  royal: null,
  owned: [],
  equipped: {},
};

export function AppProvider({ children }) {
  const [authed, setAuthed] = useState(false);
  // There is a saved login, but REBU couldn’t be reached to restore it yet.
  const [reconnecting, setReconnecting] = useState(false);
  const [profileDone, setProfileDone] = useState(false);
  const [user, setUser] = useState(ME);
  const [coins, setCoins] = useState(0);
  const [isHost, setIsHost] = useState(false);
  // none | pending | approved | rejected
  const [hostApp, setHostApp] = useState({ status: 'none' });
  const [hostRates, setHostRates] = useState({ video: 40, voice: 20 });
  const [hydrated, setHydrated] = useState(false);
  const [config, setConfig] = useState(null); // GET /config (prices, gifts, levels…)
  // The host's two switches: available for video calls / audio calls.
  const [hostAvail, setHostAvail] = useState({ video: false, voice: false });
  const hostAvailRef = useRef(hostAvail);
  hostAvailRef.current = hostAvail;
  const hostOnline = hostAvail.video || hostAvail.voice;
  const [incomingCall, setIncomingCall] = useState(null);
  // Host money (GET /host/*).
  const [earnings, setEarnings] = useState([]);
  const [withdrawals, setWithdrawals] = useState([]);
  const [withdrawLimits, setWithdrawLimits] = useState(null); // what's left today
  const [payoutMethods, setPayoutMethods] = useState([]);
  const [kyc, setKyc] = useState({ status: 'none' }); // Aadhaar + bank, verified by an admin
  const [hostAgency, setHostAgency] = useState(null);
  const [hostInfo, setHostInfo] = useState(null); // GET /host/me
  const [serverBalance, setServerBalance] = useState(null);
  // Social (GET /store, /social/greeted, /notifications).
  const [following, setFollowing] = useState([]);
  const [greeted, setGreeted] = useState([]);
  const [store, setStore] = useState(EMPTY_STORE);
  const [unread, setUnread] = useState(0);
  const [chatUnread, setChatUnread] = useState(0); // conversations with unread messages
  const [filters, setFilters] = useState({
    ageMin: 21,
    ageMax: 32,
    distance: 25,
    gender: 'Women',
    interests: [],
    verifiedOnly: false,
    onlineOnly: false,
  });

  // Coins live in a ref too so per-minute billing reads the latest balance.
  const coinsRef = useRef(coins);
  coinsRef.current = coins;
  const setCoinsFromServer = useCallback(n => {
    coinsRef.current = n;
    setCoins(n);
  }, []);

  // Incoming calls for hosts arrive over the socket (server rings us).
  useEffect(() => {
    const offs = [
      onSocket('call:incoming', ({ call, caller, joining, alert }) => {
        const ring = {
          ...caller,
          photos: caller.photos?.length ? caller.photos : [caller.photo],
          video: call.type === 'video',
          call,
          alert: alert !== false, // she wants call notifications
        };
        addRinging(ring);
        // She's in another app: ring there. (A push does the same if Android has
        // already paused REBU; the phone rings once either way.)
        if (ring.alert && AppState.currentState !== 'active')
          showCallAlert(ring);
        // Already on a call: CallScreen offers to add this caller instead.
        // Another caller still ringing: this one waits behind it.
        if (joining && (activeCall.hostInCall || activeCall.ringing.length > 1))
          return;
        setIncomingCall(ring);
      }),
      onSocket('call:ended', p => {
        dropRinging(p?.callId);
        finishCallAlert(p?.callId);
      }),
    ];
    return () => offs.forEach(off => off());
  }, []);

  // While REBU was in the background it can have missed a call arriving or ending,
  // so ask the server what is ringing: on opening, on coming back, on reconnecting.
  const openedCall = useRef(null); // the call notification she tapped
  const syncRinging = useCallback(async () => {
    if (AppState.currentState !== 'active') return;
    openedCall.current = (await takeOpenedCall()) || openedCall.current;
    const before = activeCall.ringing.map(x => x.call.id);
    let items;
    try {
      ({ items } = await get('/calls?role=host&status=ringing&limit=20'));
    } catch {
      return; // no internet yet: runs again when the socket connects
    }
    const { missed, gone } = compareRinging(items, before);
    gone.forEach(callId => emitLocal('call:ended', { callId }));
    missed
      .filter(c => c.other)
      .reverse() // oldest first
      .forEach(c =>
        emitLocal('call:incoming', {
          call: c,
          caller: c.other,
          joining: c.joined,
        }),
      );
    const opened = openedCall.current;
    openedCall.current = null;
    // During a call, the call screen itself offers to add the new caller.
    if (activeCall.hostInCall || activeCall.answering) return;
    const ring = activeCall.ringing.find(x => x.call.id === opened?.callId);
    if (ring && opened.action === 'answer')
      setIncomingCall({ ...ring, answer: true });
    if (!activeCall.ringing.length) {
      stopRinging();
      leaveLockScreen();
    }
  }, []);

  // Availability lives on the server so users see the right online state.
  const setHostOnlineRemote = useCallback(on => {
    const before = hostAvailRef.current;
    setHostAvail({ video: on, voice: on });
    patch('/host/me', { available: { video: on, voice: on } })
      .then(r => r?.host && setHostAvail(availFrom(r.host)))
      .catch(e => {
        setHostAvail(before);
        if (e?.code === 'disabled_by_admin')
          Alert.alert('Turned off by REBU', e.message);
      });
  }, []);
  // One call type on/off: "Available for audio calls" / "Available for video calls".
  const setHostAvailable = useCallback((type, on) => {
    const before = hostAvailRef.current;
    setHostAvail(a => ({ ...a, [type]: on }));
    patch('/host/me', { available: { [type]: on } })
      .then(r => r?.host && setHostAvail(availFrom(r.host)))
      .catch(e => {
        setHostAvail(before);
        if (e?.code === 'disabled_by_admin')
          Alert.alert('Turned off by REBU', e.message);
      });
  }, []);

  // ---- Device preferences ---------------------------------------------------
  const savedJson = JSON.stringify({ filters });

  // Latest host application, as the server sees it.
  const refreshHostApp = useCallback(async () => {
    const r = await get('/host/application').catch(() => null);
    const a = r?.application;
    setHostApp(
      a
        ? {
            status: a.status,
            submittedAt: new Date(a.createdAt).getTime(),
            approvedAt: a.reviewedAt ? new Date(a.reviewedAt).getTime() : null,
            reviewedAt: a.reviewedAt ? new Date(a.reviewedAt).getTime() : null,
            reasons: a.reasons || [],
            data: { ...a, agency: a.agencyCode, photos: a.photos },
          }
        : { status: 'none' },
    );
    return a;
  }, []);

  // Host money from the server: balance, ledger, payout accounts, withdrawals.
  const refreshHostMoney = useCallback(async () => {
    const [me, earn, wd, pm] = await Promise.all([
      get('/host/me'),
      get('/host/earnings?range=all&limit=100'),
      get('/host/withdrawals?limit=50'),
      get('/host/payout-methods'),
    ]).catch(() => []);
    if (!me) return;
    setHostInfo(me);
    setServerBalance(me.balance);
    setHostRates(me.host.rates);
    setHostAvail(availFrom(me.host));
    setHostAgency(me.agency?.code || null);
    setEarnings(
      earn.items.map(e => ({
        ...e,
        from: e.fromName || 'User',
        // Server amounts are final; split() uses them as-is.
        agencyAmount: e.agency,
      })),
    );
    setWithdrawals(wd.items);
    setWithdrawLimits(wd.limits || null);
    setPayoutMethods(pm.items);
    if (pm.kyc) setKyc(k => ({ ...k, ...pm.kyc }));
  }, []);

  // The full KYC record (what she sent, and why it was sent back).
  const refreshKyc = useCallback(
    () =>
      get('/host/kyc')
        .then(r => setKyc(r.kyc))
        .catch(() => {}),
    [],
  );

  const submitKyc = useCallback(async details => {
    const r = await post('/host/kyc', details);
    setKyc(r.kyc);
    return r.kyc;
  }, []);

  /** Items, VIP, royal club, diamonds. Purchases return the same shape. */
  const applyStore = useCallback(
    s => {
      setStore({ ...EMPTY_STORE, ...s });
      if (typeof s.balance === 'number') setCoinsFromServer(s.balance);
    },
    [setCoinsFromServer],
  );
  const refreshStore = useCallback(
    () =>
      get('/store')
        .then(applyStore)
        .catch(() => {}),
    [applyStore],
  );

  const refreshUnread = useCallback(
    () =>
      get('/notifications?limit=1')
        .then(r => setUnread(r.unread))
        .catch(() => {}),
    [],
  );

  // The Chats tab badge: how many conversations have unread messages.
  const refreshChatUnread = useCallback(
    () =>
      get('/chats?limit=50')
        .then(r => setChatUnread(r.items.filter(c => c.unread).length))
        .catch(() => {}),
    [],
  );

  // ---- Server session ----------------------------------------------------
  const applyServerUser = useCallback(
    u => {
      setUser(toAppUser(u));
      setCoinsFromServer(u.coins);
      setProfileDone(!!u.profileDone);
      setIsHost(!!u.host?.approved);
      if (u.host?.approved) {
        setHostRates(u.host.rates);
        setHostAvail(availFrom(u.host));
      }
      setFollowing((u.following || []).map(String));
    },
    [setCoinsFromServer],
  );

  const refreshMe = useCallback(async () => {
    const { user: u } = await get('/me');
    applyServerUser(u);
    return u;
  }, [applyServerUser]);

  const endSession = useCallback(async () => {
    disconnectSocket();
    // Calls and chats must stop reaching a phone nobody is signed in on.
    if (getToken()) {
      put('/me/device', { platform: Platform.OS, pushToken: '' }).catch(
        () => {},
      );
    }
    setAlertSession(null);
    activeCall.ringing.forEach(x => finishCallAlert(x.call.id));
    await setToken(null);
    setAuthed(false);
    setReconnecting(false);
    setProfileDone(false);
    // Nothing about the account that just signed out may survive into the next
    // one: the role above all, or a user could land on the host's Menu tab.
    setUser(ME);
    setCoinsFromServer(0);
    setIsHost(false);
    setHostApp({ status: 'none' });
    setHostRates({ video: 40, voice: 20 });
    setHostAgency(null);
    setFollowing([]);
    setHostAvail({ video: false, voice: false });
    setIncomingCall(null);
    activeCall.ringing = [];
    setStore(EMPTY_STORE);
    setGreeted([]);
    setUnread(0);
    setChatUnread(0);
    setEarnings([]);
    setWithdrawals([]);
    setWithdrawLimits(null);
    setPayoutMethods([]);
    setKyc({ status: 'none' });
    setHostInfo(null);
    setServerBalance(null);
  }, [setCoinsFromServer]);

  /** Tell the server which app build this is and where to push. */
  const registerDevice = useCallback(async () => {
    const session = getToken();
    const pushToken = await getPushToken();
    if (!session || getToken() !== session) return; // signed out meanwhile
    put('/me/device', {
      platform: Platform.OS,
      appVersion: APP_VERSION,
      ...(pushToken && { pushToken }),
    }).catch(() => {});
  }, []);

  /** Everything a signed-in session loads once. */
  const loadSession = useCallback(() => {
    refreshHostApp();
    refreshHosts();
    refreshStore();
    refreshUnread();
    refreshChatUnread();
    get('/social/greeted')
      .then(r => setGreeted(r.ids))
      .catch(() => {});
    registerDevice();
  }, [
    refreshHostApp,
    refreshStore,
    refreshUnread,
    refreshChatUnread,
    registerDevice,
  ]);

  /** After OTP verify: store the token, load the profile, open the socket. */
  const startSession = useCallback(
    async (token, u) => {
      await setToken(token);
      connectSocket(token);
      applyServerUser(u);
      setAuthed(true);
      loadSession();
    },
    [applyServerUser, loadSession],
  );

  // Live gifts, prices and settings. Without them the app falls back to its
  // built-in lists, so keep trying until they load (and again on reconnect).
  // force: read them again because an admin may have changed something.
  const configLoaded = useRef(false);
  const configAt = useRef(0);
  const loadConfig = useCallback(async force => {
    if (configLoaded.current && force !== true) return;
    try {
      const c = await get('/config');
      // A Wi-Fi login page can answer 200 with no settings in it.
      if (!c?.economy || !Array.isArray(c.gifts)) return;
      applyEconomy(c.economy);
      setConfig(c);
      configLoaded.current = true;
      configAt.current = Date.now();
    } catch {
      // tried again by the timer below
    }
  }, []);
  useEffect(() => {
    loadConfig();
    const timer = setInterval(() => {
      if (configLoaded.current) clearInterval(timer);
      else loadConfig();
    }, RESTORE_RETRY_MS);
    return () => clearInterval(timer);
  }, [loadConfig]);

  /**
   * Sign back in with the saved login. Anything but a clear "session over" from
   * REBU (no internet, server trouble, a Wi-Fi login page) keeps the login and
   * shows the reconnecting screen instead of the sign-in screen.
   */
  const restoring = useRef(null);
  const restoreSession = useCallback(() => {
    // One attempt at a time: "Try again" waits on the one already running
    // instead of doing nothing.
    if (restoring.current) return restoring.current;
    const run = async () => {
      let t = null;
      try {
        t = await loadToken();
        if (t) {
          const { user: u } = await withTimeout(get('/me'), RESTORE_TIMEOUT_MS);
          if (getToken() !== t) return; // signed out while we waited
          if (!u) throw new Error('unexpected reply');
          loadConfig();
          connectSocket(t);
          applyServerUser(u);
          setAuthed(true);
          loadSession();
        }
        setReconnecting(false);
      } catch (e) {
        if (t && getToken() !== t) return;
        if (sessionIsOver(e)) await endSession();
        else setReconnecting(true);
      } finally {
        restoring.current = null;
      }
    };
    restoring.current = run();
    return restoring.current;
  }, [applyServerUser, endSession, loadConfig, loadSession]);

  /** Signed out by REBU (banned or suspended): say why, on the sign-in screen. */
  const blockedOut = useCallback(
    async message => {
      if (!getToken()) return;
      await endSession();
      Alert.alert('Signed out', message);
    },
    [endSession],
  );

  // Admin changes while the app is open arrive over the socket. A phone that was
  // asleep missed them, so read everything again when the app comes back.
  useEffect(() => {
    let timer = null;
    const off = onSocket('config:update', () => {
      clearTimeout(timer);
      // Spread out, so every open app doesn't ask at the same moment.
      timer = setTimeout(() => loadConfig(true), Math.random() * 5000);
    });
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active' && Date.now() - configAt.current > 30000)
        loadConfig(true);
    });
    return () => {
      clearTimeout(timer);
      off();
      sub.remove();
    };
  }, [loadConfig]);
  useEffect(() => {
    if (!authed) return;
    const refresh = () =>
      refreshMe().catch(e => {
        if (e.status === 403 && e.code === 'forbidden') blockedOut(e.message);
      });
    const offs = [
      onSocket('account:update', refresh),
      onSocket('account:status', p =>
        blockedOut(
          `This account has been ${p?.status || 'blocked'}.${
            p?.reason ? ` Reason: ${p.reason}` : ''
          }`,
        ),
      ),
    ];
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') refresh();
    });
    return () => {
      offs.forEach(f => f());
      sub.remove();
    };
  }, [authed, blockedOut, refreshMe]);

  // Incoming calls: see syncRinging.
  useEffect(() => {
    if (!authed) return;
    setAlertSession(API_URL, getToken());
    syncRinging();
    const offs = [
      onSocket('socket:connect', syncRinging),
      onCallAlert(type => {
        if (type === 'token') registerDevice();
        else if (type === 'sync') syncRinging();
      }),
    ];
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') syncRinging();
    });
    return () => {
      offs.forEach(off => off());
      sub.remove();
    };
  }, [authed, registerDevice, syncRinging]);
  // Everyone gets messages and updates; only hosts get calls, so only they are
  // asked to let the phone ring over the lock screen.
  useEffect(() => {
    if (!authed) return;
    (isHost && hostOnline ? askCallAccess() : askNotifications()).catch(
      () => {},
    );
  }, [authed, isHost, hostOnline]);

  const [hydratedSession, setHydratedSession] = useState(false);
  const [hydratedLocal, setHydratedLocal] = useState(false);
  useEffect(() => {
    setHydrated(hydratedSession && hydratedLocal);
  }, [hydratedSession, hydratedLocal]);

  useEffect(() => {
    setUnauthorizedHandler(() => endSession());
    restoreSession().finally(() => setHydratedSession(true));
  }, [endSession, restoreSession]);

  // Keep trying while REBU can't be reached, and at once when the app reopens.
  useEffect(() => {
    if (!reconnecting) return;
    const timer = setInterval(restoreSession, RECONNECT_RETRY_MS);
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') restoreSession();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [reconnecting, restoreSession]);

  useEffect(() => {
    AsyncStorage.getItem(STORE_KEY)
      .then(raw => {
        const data = raw ? JSON.parse(raw) : null;
        if (data?.filters) setFilters(data.filters);
      })
      .catch(() => {})
      .finally(() => setHydratedLocal(true));
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(
      () => AsyncStorage.setItem(STORE_KEY, savedJson).catch(() => {}),
      300,
    );
    return () => clearTimeout(t);
  }, [hydrated, savedJson]);

  // Host money follows the server: load on sign-in, refresh on anything that pays.
  useEffect(() => {
    if (!authed || !isHost) return;
    refreshHostMoney();
    let t = null;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(refreshHostMoney, 800);
    };
    const offs = [
      'call:ended',
      'gift:received',
      'chat:message',
      'live:gift',
      'withdrawal:update',
      'dispute:update',
      'account:update',
    ].map(ev => onSocket(ev, soon));
    return () => {
      clearTimeout(t);
      offs.forEach(off => off());
    };
  }, [authed, isHost, refreshHostMoney]);

  // Server pushes that change the wallet or the inbox.
  useEffect(() => {
    let chatTimer;
    const balance = p => {
      if (typeof p?.balance === 'number') setCoinsFromServer(p.balance);
    };
    const offs = [
      onSocket('call:tick', balance),
      onSocket('call:ended', balance),
      onSocket('wallet:update', balance),
      onSocket('notification:new', () => setUnread(n => n + 1)),
      onSocket('chat:message', () => {
        clearTimeout(chatTimer);
        chatTimer = setTimeout(refreshChatUnread, 600);
      }),
      // Server changed her availability (working hours, auto-offline, admin).
      onSocket('host:availability', p => {
        setHostAvail({ video: !!p?.available?.video, voice: !!p?.available?.voice });
        // REBU changed what she's allowed to do: pick up the new locks.
        if (p?.reason === 'admin') refreshMe().catch(() => {});
      }),
      onSocket('host:application', () => {
        refreshMe().catch(() => {});
        refreshHostApp();
      }),
    ];
    return () => {
      clearTimeout(chatTimer);
      offs.forEach(off => off());
    };
  }, [refreshMe, refreshHostApp, refreshChatUnread, setCoinsFromServer]);

  // ---- Host ---------------------------------------------------------------
  const addEarning = useCallback(() => {
    refreshHostMoney();
  }, [refreshHostMoney]);

  // Level follows total connected call minutes.
  const callMinutes = useMemo(
    () =>
      hostInfo?.callMinutes ??
      earnings
        .filter(e => e.source === 'video' || e.source === 'voice')
        .reduce((n, e) => n + (e.minutes || 0), 0),
    [earnings, hostInfo],
  );
  // Levels come from gift coins received; the server sends the level, its
  // category (Iron … Diamond) and the price cap that category allows.
  const hostLevel = hostInfo?.level ?? 1;
  const hostMaxRate = hostInfo?.maxRate ?? 60;
  const hostCategory = hostInfo?.category || null;

  const balance = useMemo(
    () => serverBalance || hostBalance(earnings, withdrawals),
    [serverBalance, earnings, withdrawals],
  );

  const requestWithdrawal = useCallback(async (amount, methodId) => {
    const r = await post('/host/withdrawals', { amount, methodId });
    setServerBalance(r.balance);
    setWithdrawals(list => [r.withdrawal, ...list]);
    if (r.limits) setWithdrawLimits(r.limits);
    return r.withdrawal;
  }, []);

  /** "Payment received" / "Not received" on an approved withdrawal. */
  const confirmWithdrawal = useCallback(async (id, received, note = '') => {
    const r = await post(`/host/withdrawals/${id}/receipt`, { received, note });
    setServerBalance(r.balance);
    setWithdrawals(list => list.map(w => (w.id === id ? r.withdrawal : w)));
    return r.withdrawal;
  }, []);

  const reportEarning = useCallback(
    async (id, reason) => {
      await post(`/host/earnings/${id}/report`, { reason });
      await refreshHostMoney();
    },
    [refreshHostMoney],
  );

  const saveHostRates = useCallback(async rates => {
    const r = await patch('/host/me', { rates });
    setHostRates(r.host.rates);
  }, []);

  const joinAgency = useCallback(async code => {
    if (!code) {
      await del('/host/agency');
      setHostAgency(null);
      return;
    }
    const r = await post('/host/agency', { code });
    setHostAgency(r.agency.code);
  }, []);

  // ---- Store ----------------------------------------------------------------
  const storeCall = useCallback(
    async (path, body) => {
      const r = await post(path, body);
      applyStore(r);
      refreshMe().catch(() => {});
      return r;
    },
    [applyStore, refreshMe],
  );
  const buyItem = useCallback(
    id => storeCall(`/store/items/${id}/buy`),
    [storeCall],
  );
  const equipItem = useCallback(
    (category, itemId) => storeCall('/store/equip', { category, itemId }),
    [storeCall],
  );
  const buyVip = useCallback(
    level => storeCall('/store/vip', { level }),
    [storeCall],
  );
  const buyRoyal = useCallback(
    key => storeCall('/store/royal', { key }),
    [storeCall],
  );
  const exchangeDiamonds = useCallback(
    diamonds => storeCall('/store/diamonds/exchange', { diamonds }),
    [storeCall],
  );

  const vipLevel = store.vip?.level || 0;
  const nobility = useMemo(
    () =>
      store.royal
        ? (config?.royalClub || []).find(t => t.key === store.royal.key) || {
            key: store.royal.key,
          }
        : null,
    [store.royal, config],
  );
  const owned = useMemo(() => store.owned.map(o => o.itemId), [store.owned]);

  // ---- Social -----------------------------------------------------------------
  /** Free "Say hi" (once per person). Resolves true when sent. */
  const greet = useCallback(async (id, text) => {
    try {
      await post(`/social/greet/${id}`, text ? { text } : {});
    } catch (e) {
      if (e.code !== 'already_greeted') throw e;
    }
    setGreeted(g => (g.includes(id) ? g : [...g, id]));
    return true;
  }, []);

  // Optimistic: flip locally, then tell the server (roll back if it fails).
  const followingRef = useRef(following);
  followingRef.current = following;
  const toggleFollow = useCallback(id => {
    const on = !followingRef.current.includes(id);
    setFollowing(l => (on ? [...l, id] : l.filter(x => x !== id)));
    const path = `/me/following/${id}`;
    (on ? post(path) : del(path)).catch(() =>
      setFollowing(l => (on ? l.filter(x => x !== id) : [...l, id])),
    );
  }, []);

  const signOut = useCallback(() => {
    endSession();
  }, [endSession]);

  const deleteAccount = useCallback(async () => {
    await del('/me');
    setUser(ME);
    setIsHost(false);
    setHostApp({ status: 'none' });
    await endSession();
  }, [endSession]);

  const value = useMemo(
    () => ({
      hydrated,
      config,
      authed,
      profileDone,
      user,
      coins,
      isHost,
      hostApp,
      hostRates,
      hostLevel,
      hostMaxRate,
      hostCategory,
      callMinutes,
      hostOnline,
      hostAvail,
      setHostAvailable,
      incomingCall,
      earnings,
      withdrawals,
      withdrawLimits,
      payoutMethods,
      kyc,
      refreshKyc,
      submitKyc,
      hostAgency,
      hostInfo,
      balance,
      filters,
      following,
      greeted,
      store,
      vipLevel,
      nobility,
      owned,
      equipped: store.equipped || {},
      diamonds: store.diamonds || 0,
      unread,
      chatUnread,
      setChatUnread,
      refreshChatUnread,
      startSession,
      refreshMe,
      reloadConfig: () => loadConfig(true),
      refreshHostApp,
      refreshHostMoney,
      refreshStore,
      refreshUnread,
      setUnread,
      applyServerUser,
      setCoinsFromServer,
      getCoins: () => coinsRef.current,
      setUser,
      setFilters,
      setIsHost,
      setHostOnline: setHostOnlineRemote,
      setIncomingCall,
      setHostRates: saveHostRates,
      setHostAgency: joinAgency,
      addEarning,
      requestWithdrawal,
      confirmWithdrawal,
      reportEarning,
      buyItem,
      equipItem,
      buyVip,
      buyRoyal,
      exchangeDiamonds,
      greet,
      toggleFollow,
      reconnecting,
      restoreSession,
      signIn: () => setAuthed(true),
      completeProfile: () => setProfileDone(true),
      signOut,
      deleteAccount,
    }),
    [
      hydrated,
      reconnecting,
      restoreSession,
      config,
      authed,
      profileDone,
      user,
      coins,
      isHost,
      hostApp,
      hostRates,
      hostLevel,
      hostMaxRate,
      hostCategory,
      callMinutes,
      hostOnline,
      hostAvail,
      setHostAvailable,
      incomingCall,
      earnings,
      withdrawals,
      withdrawLimits,
      payoutMethods,
      kyc,
      refreshKyc,
      submitKyc,
      hostAgency,
      hostInfo,
      balance,
      filters,
      following,
      greeted,
      store,
      vipLevel,
      nobility,
      owned,
      unread,
      chatUnread,
      setChatUnread,
      refreshChatUnread,
      startSession,
      refreshMe,
      loadConfig,
      refreshHostApp,
      refreshHostMoney,
      refreshStore,
      refreshUnread,
      applyServerUser,
      setCoinsFromServer,
      setHostOnlineRemote,
      saveHostRates,
      joinAgency,
      addEarning,
      requestWithdrawal,
      confirmWithdrawal,
      reportEarning,
      buyItem,
      equipItem,
      buyVip,
      buyRoyal,
      exchangeDiamonds,
      greet,
      toggleFollow,
      signOut,
      deleteAccount,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);
