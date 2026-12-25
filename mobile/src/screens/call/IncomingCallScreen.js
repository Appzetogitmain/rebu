import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Phone, PhoneOff, Video } from 'lucide-react-native';
import { colors, fonts } from '../../theme';
import { inr, netPerMinute } from '../../data/economy';
import { useApp } from '../../context/AppContext';
import Txt from '../../components/Txt';
import Avatar from '../../components/Avatar';
import IconButton from '../../components/IconButton';
import { useSecureScreen } from '../../utils/secure';
import { post } from '../../api/client';
import { useSocketEvent } from '../../api/socket';
import { activeCall, dropRinging } from '../../utils/callState';
import {
  finishCallAlert,
  handOverCall,
  leaveLockScreen,
  startRinging,
  stopRinging,
} from '../../utils/callAlerts';

// How long the host's phone rings before it counts as a missed call.
const RING_TIMEOUT = 30000;

export default function IncomingCallScreen({ navigation, route }) {
  useSecureScreen();
  const { caller } = route.params;
  const { hostRates, hostAgency } = useApp();
  const insets = useSafeAreaInsets();
  const type = caller.video ? 'video' : 'voice';
  const earnRate = netPerMinute(hostRates[type], type, hostAgency);

  const callId = caller.call?.id;
  const [, setBusy] = useState(false);

  // Others calling at the same time wait here; the next one rings after this.
  const countWaiting = () =>
    activeCall.ringing.filter(x => x.call.id !== callId).length;
  const [waiting, setWaiting] = useState(countWaiting);
  useSocketEvent('call:incoming', () => setWaiting(countWaiting()));

  // Ring here while REBU is on screen, and as a notification once she leaves it.
  const callerRef = useRef(caller);
  callerRef.current = caller;
  useEffect(() => {
    if (!callId) return;
    const ring = state => {
      if (left.current || activeCall.answering === callId) return;
      if (state === 'active') startRinging(callId);
      else if (callerRef.current.alert === false) stopRinging(callId);
      else handOverCall(callerRef.current);
    };
    ring(AppState.currentState);
    const sub = AppState.addEventListener('change', ring);
    return () => {
      sub.remove();
      stopRinging(callId);
    };
  }, [callId]);

  const left = useRef(false);
  const leave = () => {
    if (left.current) return;
    left.current = true;
    dropRinging(callId);
    finishCallAlert(callId);
    if (!activeCall.ringing.length) leaveLockScreen();
    const next = activeCall.ringing[0];
    if (next) navigation.replace('IncomingCall', { caller: next });
    else navigation.goBack();
  };

  // The caller hung up or the server's ring timeout fired.
  useSocketEvent('call:ended', p => {
    if (p?.callId === callId) leave();
    else setWaiting(countWaiting());
  });

  const decline = () => {
    if (callId) post(`/calls/${callId}/decline`).catch(() => {});
    leave();
  };

  // Backstop only: the server's ring timeout ends the call (as missed) first.
  useEffect(() => {
    const t = setTimeout(leave, RING_TIMEOUT + 5000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accept = async () => {
    if (!callId) {
      navigation.replace('Call', {
        user: caller,
        video: caller.video,
        incoming: true,
      });
      return;
    }
    if (activeCall.answering) return; // tapped twice
    activeCall.answering = callId;
    finishCallAlert(callId); // stop ringing at once
    setBusy(true);
    try {
      const r = await post(`/calls/${callId}/accept`);
      if (left.current) return;
      left.current = true;
      // From here on new callers are offered inside the call screen.
      dropRinging(callId);
      activeCall.hostInCall = callId;
      navigation.replace('Call', {
        user: caller,
        video: caller.video,
        incoming: true,
        call: r.call,
        agora: r.agora,
      });
    } catch {
      leave();
    } finally {
      activeCall.answering = null;
    }
  };

  // "Answer" on the notification.
  useEffect(() => {
    if (caller.answer) accept();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caller.answer, callId]);

  return (
    <LinearGradient
      colors={['#121212', '#121212']}
      style={[
        styles.root,
        { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 40 },
      ]}
    >
      <View style={styles.center}>
        <Txt style={styles.kicker}>
          Incoming {caller.video ? 'video' : 'voice'} call
        </Txt>
        <Avatar uri={caller.photo} size={140} ring frame={caller.senderTier} />
        <Txt style={styles.name}>
          {caller.name}
          {caller.age ? `, ${caller.age}` : ''}
        </Txt>
        <View style={styles.earn}>
          <Txt style={styles.earnText}>
            You earn {inr(earnRate)}/min for connected time
          </Txt>
        </View>
        {waiting ? (
          <Txt style={styles.actionText}>
            {waiting} more {waiting === 1 ? 'person is' : 'people are'} calling
          </Txt>
        ) : null}
      </View>

      <View style={styles.actions}>
        <View style={styles.action}>
          <IconButton
            icon={PhoneOff}
            variant="gradient"
            gradient={['#E5383B', '#E5383B']}
            size={72}
            iconSize={30}
            onPress={() => decline()}
          />
          <Txt style={styles.actionText}>Decline</Txt>
        </View>
        <View style={styles.action}>
          <IconButton
            icon={caller.video ? Video : Phone}
            variant="gradient"
            gradient={['#1E9E5A', '#1E9E5A']}
            size={72}
            iconSize={30}
            onPress={accept}
          />
          <Txt style={styles.actionText}>Accept</Txt>
        </View>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 32, justifyContent: 'space-between' },
  center: { alignItems: 'center', gap: 14 },
  kicker: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.7)',
    marginBottom: 12,
  },
  name: {
    fontFamily: fonts.extrabold,
    fontSize: 30,
    lineHeight: 38,
    color: colors.white,
  },
  earn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(34,197,94,0.18)',
  },
  earnText: { fontFamily: fonts.semibold, fontSize: 13, color: '#86EFAC' },
  actions: { flexDirection: 'row', justifyContent: 'space-around' },
  action: { alignItems: 'center', gap: 10 },
  actionText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.white },
});
