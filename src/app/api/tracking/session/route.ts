import {
  NextRequest,
} from 'next/server';

import {
  cookieName,
  sealSession,
  sessionCookieOptions,
} from '@/lib/tracking/session';

import {
  resolveBackend,
} from '@/lib/tracking/upstream';

import {
  jsonData,
  jsonError,
} from '@/lib/tracking/response';

export const runtime = 'nodejs';

export const dynamic =
  'force-dynamic';

const TOKEN_RE = /^[a-f0-9]{64}$/;

/**
 * Browser token exchange.
 *
 * The token arrives in a JSON POST body,
 * not in a URL or query parameter.
 */
export async function POST(
  request: NextRequest,
) {
  // Only the tracking website itself may
  // establish a browser tracking session.
  if (
    request.headers.get('origin') !==
    request.nextUrl.origin
  ) {
    return jsonError(
      'INVALID_REQUEST',
      403,
    );
  }

  if (
    !request.headers
      .get('content-type')
      ?.startsWith('application/json')
  ) {
    return jsonError(
      'INVALID_REQUEST',
      415,
    );
  }

  const raw = await request.text();

  if (raw.length > 256) {
    return jsonError(
      'INVALID_REQUEST',
      413,
    );
  }

  let body: unknown;

  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError(
      'INVALID_REQUEST',
      400,
    );
  }

  if (
    !body ||
    typeof body !== 'object' ||

    !('token' in body) ||
    typeof body.token !== 'string' ||
    !TOKEN_RE.test(body.token) ||

    !('session_id' in body) ||
    typeof body.session_id !== 'string' ||
    !/^[a-f0-9]{32}$/.test(
      body.session_id,
    )
  ) {
    return jsonError(
      'INVALID_LINK',
      404,
    );
  }

  const resolved =
    await resolveBackend(
      body.token,
    );

  if (!resolved.ok) {
    return jsonError(
      resolved.code,
      resolved.status,
    );
  }

  const expiryMs = Date.parse(
    resolved.data.expires_at,
  );

  const maxAge = Math.min(
    12 * 60 * 60,

    Math.floor(
      (expiryMs - Date.now()) / 1000,
    ),
  );

  if (maxAge <= 0) {
    return jsonError(
      'LINK_ENDED',
      410,
    );
  }

  // Missing or invalid encryption configuration
  // must not create an insecure session.
  let encrypted: string;

  try {
    encrypted = sealSession(
      body.token,
      expiryMs,
    );
  } catch {
    return jsonError(
      'TEMP_UNAVAILABLE',
      503,
    );
  }

  const result =
    jsonData(resolved.data);

  result.cookies.set(
    cookieName(body.session_id),
    encrypted,
    {
      ...sessionCookieOptions,
      maxAge,
    },
  );

  return result;
}