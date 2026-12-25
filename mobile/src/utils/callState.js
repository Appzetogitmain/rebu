// Shared between AppContext and CallScreen: while a host is on a call, a new
// caller joining that call is answered in the call screen, not a full-screen ring.
// `ringing`: callers waiting for the host's answer, oldest first.
// `answering`: the call whose Accept is on its way to the server.
export const activeCall = { hostInCall: false, ringing: [], answering: null };

// Calls already answered, declined or over: a late reply must not ring them again.
const settled = new Set();

const STALE_MS = 100000; // longer than any ring; covers a missed call:ended

export function addRinging(caller) {
  activeCall.ringing = activeCall.ringing.filter(
    x => x.call.id !== caller.call.id && Date.now() - x.at < STALE_MS,
  );
  activeCall.ringing.push({ ...caller, at: Date.now() });
}

export function dropRinging(callId) {
  if (callId) settled.add(callId);
  activeCall.ringing = activeCall.ringing.filter(x => x.call.id !== callId);
}

/**
 * Compares what we think is ringing with the server's list. `before`: the ids we
 * knew when asking (a call that arrived since then is not missing, just newer).
 */
export function compareRinging(serverCalls, before) {
  const onServer = new Set(serverCalls.map(c => c.id));
  const known = new Set(activeCall.ringing.map(x => x.call.id));
  return {
    missed: serverCalls.filter(c => !known.has(c.id) && !settled.has(c.id)),
    gone: before.filter(
      id => known.has(id) && !onServer.has(id) && id !== activeCall.answering,
    ),
  };
}
