import {
  NextResponse,
  type NextRequest,
} from 'next/server';

import { randomUUID } from 'node:crypto';

/**
 * Next.js 16 Proxy.
 *
 * Generate a per-request CSP nonce to protect the
 * public tracking page and its scripts.
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(
    randomUUID(),
  ).toString('base64');

  const dev = process.env.NODE_ENV !== 'production';

  const csp = [
    "default-src 'self'",

    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-eval' blob:`,

    `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,

    "style-src-attr 'unsafe-inline'",

    "img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com",

    `connect-src 'self' https://*.googleapis.com https://*.google.com https://*.gstatic.com${dev ? ' ws://localhost:* ws://127.0.0.1:*' : ''}`,

    "font-src 'self' data: https://fonts.gstatic.com",

    "frame-src https://*.google.com",

    "worker-src 'self' blob:",

    "object-src 'none'",

    "base-uri 'none'",

    "form-action 'none'",

    "frame-ancestors 'none'",
  ].join('; ');

  const requestHeaders = new Headers(
    request.headers,
  );

  requestHeaders.set('x-nonce', nonce);

  // Required so Next.js can discover the nonce
  // while rendering its scripts and styles.
  requestHeaders.set(
    'Content-Security-Policy',
    csp,
  );

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  response.headers.set(
    'Content-Security-Policy',
    csp,
  );

  response.headers.set(
    'Referrer-Policy',
    'no-referrer',
  );

  response.headers.set(
    'X-Robots-Tag',
    'noindex, nofollow, noarchive',
  );

  response.headers.set(
    'Cache-Control',
    'no-store',
  );

  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!api|_next/static|_next/image|favicon.ico|robots.txt).*)',
    },
  ],
};
