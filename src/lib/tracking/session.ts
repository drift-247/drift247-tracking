import 'server-only';

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';

const AAD = Buffer.from(
  'drift247-public-tracking-v1',
);

const TOKEN_RE = /^[a-f0-9]{64}$/;

const PROD =
  process.env.NODE_ENV === 'production';

/**
 * Unique cookie per browser-tab tracking session.
 */
export function cookieName(
  sessionId: string,
): string {
  if (!/^[a-f0-9]{32}$/.test(sessionId)) {
    throw new Error(
      'Invalid tracking session ID',
    );
  }

  return `${
    PROD
      ? '__Host-drift_tracking_'
      : 'drift_tracking_dev_'
  }${sessionId}`;
}

/**
 * Use a stable, randomly generated 32-byte key.
 */
function getKey(): Buffer {
  const raw =
    process.env.TRACKING_SESSION_KEY_HEX;

  if (
    !raw ||
    !/^[a-f0-9]{64}$/i.test(raw)
  ) {
    throw new Error(
      'TRACKING_SESSION_KEY_HEX must be a 32-byte hex key',
    );
  }

  return Buffer.from(raw, 'hex');
}

/**
 * Encrypt the original bearer token.
 *
 * AES-256-GCM provides authenticated encryption.
 */
export function sealSession(
  token: string,
  expiryEpochMs: number,
): string {
  if (
    !TOKEN_RE.test(token) ||
    !Number.isFinite(expiryEpochMs) ||
    expiryEpochMs <= Date.now()
  ) {
    throw new Error(
      'Invalid tracking session',
    );
  }

  const nonce = randomBytes(12);

  const cipher = createCipheriv(
    'aes-256-gcm',
    getKey(),
    nonce,
  );

  cipher.setAAD(AAD);

  const plaintext = Buffer.from(
    JSON.stringify({
      t: token,
      e: expiryEpochMs,
    }),
    'utf8',
  );

  const ciphertext = Buffer.concat([
    cipher.update(plaintext),
    cipher.final(),
  ]);

  const tag = cipher.getAuthTag();

  return [
    nonce,
    ciphertext,
    tag,
  ]
    .map((part) =>
      part.toString('base64url'),
    )
    .join('.');
}

/**
 * Decrypt and validate a stored tracking session.
 */
export function unsealSession(
  sealed: string | undefined,
): {
  token: string;
  expiresAtMs: number;
} | null {
  if (
    !sealed ||
    sealed.length > 512
  ) {
    return null;
  }

  const parts = sealed.split('.');

  if (parts.length !== 3) {
    return null;
  }

  try {
    const [
      nonce,
      ciphertext,
      tag,
    ] = parts.map((part) =>
      Buffer.from(part, 'base64url'),
    );

    if (
      nonce.length !== 12 ||
      tag.length !== 16
    ) {
      return null;
    }

    const decipher = createDecipheriv(
      'aes-256-gcm',
      getKey(),
      nonce,
    );

    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);

    const plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);

    const parsed: unknown =
      JSON.parse(
        plaintext.toString('utf8'),
      );

    if (
      !parsed ||
      typeof parsed !== 'object'
    ) {
      return null;
    }

    const obj = parsed as {
      t?: unknown;
      e?: unknown;
    };

    if (
      typeof obj.t !== 'string' ||
      !TOKEN_RE.test(obj.t) ||
      typeof obj.e !== 'number' ||
      obj.e <= Date.now()
    ) {
      return null;
    }

    return {
      token: obj.t,
      expiresAtMs: obj.e,
    };
  } catch {
    // Never log cryptographic errors,
    // plaintext tokens, or cookie values.
    return null;
  }
}

export const sessionCookieOptions = {
  httpOnly: true,

  secure: PROD,

  sameSite: 'strict' as const,

  path: '/',

  priority: 'high' as const,
};