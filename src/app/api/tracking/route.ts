import {
  cookies,
} from 'next/headers';

import {
  NextResponse,
} from 'next/server';

import {
  cookieName,
  sessionCookieOptions,
  unsealSession,
} from '@/lib/tracking/session';

import {
  resolveBackend,
} from '@/lib/tracking/upstream';

import {
  clearTrackingCookie,
  jsonData,
  jsonError,
} from '@/lib/tracking/response';

export const runtime = 'nodejs';

export const dynamic =
  'force-dynamic';

/**
 * Return the latest limited tracking snapshot.
 *
 * Each request revalidates the original share token
 * against the NestJS backend.
 */
export async function GET(
  request: Request,
) {
  const sessionId =
    request.headers.get(
      'x-tracking-session',
    );

  if (
    !sessionId ||
    !/^[a-f0-9]{32}$/.test(sessionId)
  ) {
    return jsonError(
      'NO_SESSION',
      401,
    );
  }

  const name =
    cookieName(sessionId);

  const sealed =
    (await cookies())
      .get(name)
      ?.value;

  const session =
    unsealSession(sealed);

  if (!session) {
    return jsonError(
      'NO_SESSION',
      401,
    );
  }

  const resolved =
    await resolveBackend(
      session.token,
    );

  if (!resolved.ok) {
    const res = jsonError(
      resolved.code,
      resolved.status,
    );

    return (
      resolved.status === 404 ||
      resolved.status === 410
    )
      ? clearTrackingCookie(
          res,
          name,
          {
            secure:
              sessionCookieOptions.secure,
          },
        )
      : res;
  }

  return jsonData(
    resolved.data,
  );
}

/**
 * Forget the local recipient session.
 *
 * Rider-side share revocation happens through
 * NestJS DELETE /trips/:tripId/share-link.
 */
export async function DELETE(
  request: Request,
) {
  if (
    request.headers.get('origin') !==
    new URL(request.url).origin
  ) {
    return jsonError(
      'INVALID_REQUEST',
      403,
    );
  }

  const sessionId =
    request.headers.get(
      'x-tracking-session',
    );

  if (
    !sessionId ||
    !/^[a-f0-9]{32}$/.test(sessionId)
  ) {
    return jsonError(
      'NO_SESSION',
      401,
    );
  }

  const response =
    new NextResponse(
      null,
      {
        status: 204,

        headers: {
          'Cache-Control':
            'no-store',

          'Referrer-Policy':
            'no-referrer',
        },
      },
    );

  return clearTrackingCookie(
    response,
    cookieName(sessionId),
    {
      secure:
        sessionCookieOptions.secure,
    },
  );
}
