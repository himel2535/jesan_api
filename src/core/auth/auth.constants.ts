export const ACCESS_COOKIE = 'jesan_at';
export const REFRESH_COOKIE = 'jesan_rt';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long a device stays signed in. A session has two limits: it ends after this much time
 * without use (`idleMs`, renewed on every refresh) and never lasts beyond `absoluteMs` from the
 * sign-in, however often it is used, so a forgotten device cannot stay signed in for ever.
 * "Remember this device" (the default) keeps the browser signed in for weeks; without it the
 * refresh cookie is a browser-session cookie and the server also ends it after a working day.
 */
export const SESSION_LIFETIME = {
  remembered: { idleMs: 30 * DAY_MS, absoluteMs: 90 * DAY_MS },
  temporary: { idleMs: 12 * HOUR_MS, absoluteMs: 24 * HOUR_MS },
} as const;

export const sessionLifetime = (remember: boolean) =>
  remember ? SESSION_LIFETIME.remembered : SESSION_LIFETIME.temporary;

/** A signed-in user can list and end their own sessions, a page at a time. */
export const SESSIONS_PAGE_SIZE = 10;

/**
 * A just-rotated refresh token that shows up again within this window is
 * rejected without ending the session (two tabs refreshing at once). After
 * the window it is treated as a stolen copy and the session is revoked.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

/**
 * Wrong passwords for one account from one address: that address is locked out of
 * that account only, so a stranger cannot lock the real owner out from elsewhere.
 */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;
/** Wrong passwords for one account from all addresses together (a spread-out guessing attack). */
export const MAX_FAILED_LOGINS_ACCOUNT = 50;
/** Wrong current passwords at change-password for one user. */
export const MAX_FAILED_PASSWORD_CHANGES = 5;

/** The refresh cookie is only sent to the auth endpoints. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/** Revoked session ids are remembered a little longer than an access token lives. */
export const REVOCATION_TTL_MS = (ACCESS_TOKEN_TTL_SECONDS + 60) * 1000;

export const GENERIC_LOGIN_ERROR = 'Invalid credentials';
