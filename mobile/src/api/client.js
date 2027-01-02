// REBU backend client. In dev the phone reaches the PC's API through
// `adb reverse tcp:4000 tcp:4000`, so localhost works on device too.
import AsyncStorage from '@react-native-async-storage/async-storage';

// Test builds use this computer's backend; release builds always use the live server.
export const API_URL = __DEV__ ? 'http://localhost:4000' : 'https://rebu.live';

// Keep in step with android/app/build.gradle versionName.
export const APP_VERSION = '1.6.1';

const TOKEN_KEY = 'rebu.token.v1';
let token = null;
let onUnauthorized = null;

export async function loadToken() {
  // A failed read throws: it must not look like "never signed in".
  token = await AsyncStorage.getItem(TOKEN_KEY);
  return token;
}
export async function setToken(t) {
  token = t;
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}
export const getToken = () => token;
/** Called when the server says the session is gone (expired, banned…). */
export const setUnauthorizedHandler = fn => {
  onUnauthorized = fn;
};

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * `auth` sends one explicit token instead of the stored session token — the
 * /signup routes run on a signup token, which must never become the session's.
 */
export async function api(method, path, body, auth) {
  const sentToken = auth || token; // a 401 only ends the session if we sent one
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-cache',
        ...(sentToken ? { authorization: `Bearer ${sentToken}` } : null),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Can’t reach REBU. Check your internet.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.error || {};
    // Only REBU's own reply ends the session. Wi-Fi login pages and proxies
    // can answer 401 too, but without our error code.
    if (
      res.status === 401 &&
      e.code === 'unauthorized' &&
      sentToken &&
      sentToken === token
    ) {
      onUnauthorized?.();
    }
    throw new ApiError(
      res.status,
      e.code || 'error',
      e.message || 'Something went wrong.',
      e.details,
    );
  }
  return json;
}

export const get = path => api('GET', path);
export const post = (path, body = {}) => api('POST', path, body);
export const patch = (path, body = {}) => api('PATCH', path, body);
export const put = (path, body = {}) => api('PUT', path, body);
export const del = path => api('DELETE', path);

/**
 * Upload a local image (file:// or content://) → public URL on the server.
 * `path` and `auth` let the sign-up form post to /signup/upload on its signup
 * token, before there is any account to own the file.
 */
export async function uploadImage(uri, { path = '/uploads', auth } = {}) {
  if (!uri || /^https?:/.test(uri)) return uri; // already hosted
  const sentToken = auth || token;
  const blob = await (await fetch(uri)).blob();
  const res = await fetch(`${API_URL}/api${path}`, {
    method: 'POST',
    headers: {
      'content-type': blob.type || 'image/jpeg',
      ...(sentToken ? { authorization: `Bearer ${sentToken}` } : null),
    },
    body: blob,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      json.error?.code || 'upload_failed',
      json.error?.message || 'Couldn’t upload the photo.',
    );
  }
  return json.url;
}

/**
 * The /signup routes, bound to one signup token: the short-lived proof that
 * this phone number passed OTP. It is deliberately not stored as the session
 * token — there is no account behind it yet, and for a host applicant there
 * won't be one until an admin approves her.
 */
export const signupApi = auth => ({
  rules: () => api('GET', '/signup', undefined, auth),
  joinAsUser: body => api('POST', '/signup/user', body, auth),
  applyAsHost: body => api('POST', '/signup/host', body, auth),
  hostStatus: () => api('GET', '/signup/host', undefined, auth),
  withdrawHost: () => api('DELETE', '/signup/host', undefined, auth),
  upload: uri => uploadImage(uri, { path: '/signup/upload', auth }),
});
