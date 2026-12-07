import {
  NextResponse,
} from 'next/server';

import type {
  TrackingErrorCode,
  TrackingSnapshot,
} from './types';

const HEADERS = {
  'Cache-Control':
    'no-store, no-cache, must-revalidate, private, max-age=0',

  Pragma: 'no-cache',

  'Referrer-Policy':
    'no-referrer',

  'X-Robots-Tag':
    'noindex, nofollow, noarchive',

  'Content-Type':
    'application/json; charset=utf-8',
};

export function jsonData(
  data: TrackingSnapshot,
): NextResponse {
  return NextResponse.json(
    data,
    {
      status: 200,
      headers: HEADERS,
    },
  );
}

export function jsonError(
  code: TrackingErrorCode,
  status: number,
): NextResponse {
  return NextResponse.json(
    {
      code,
    },
    {
      status,
      headers: HEADERS,
    },
  );
}

/**
 * Forget a browser's local tracking session.
 *
 * This does not revoke the original share link.
 */
export function clearTrackingCookie(
  res: NextResponse,
  name: string,
  options: {
    secure: boolean;
  },
) {
  res.cookies.set(
    name,
    '',
    {
      httpOnly: true,

      secure: options.secure,

      sameSite: 'strict',

      path: '/',

      maxAge: 0,
    },
  );

  return res;
}