import 'server-only';

import {
  isTrackingSnapshot,
  toPublicSnapshot,
  type TrackingErrorCode,
  type TrackingSnapshot,
} from './types';

export type BackendResult =
  | {
      ok: true;
      data: TrackingSnapshot;
    }
  | {
      ok: false;
      status: number;
      code: TrackingErrorCode;
    };

function getApiEndpoint(): string {
  const raw =
    process.env.DRIFT_API_BASE_URL?.trim();

  if (!raw) {
    throw new Error(
      'DRIFT_API_BASE_URL is required',
    );
  }

  const url = new URL(raw);

  const isLocal =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1';

  if (
    url.protocol !== 'https:' &&
    !(
      process.env.NODE_ENV ===
        'development' &&
      isLocal &&
      url.protocol === 'http:'
    )
  ) {
    throw new Error(
      'Backend tracking API must use HTTPS',
    );
  }

  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Invalid DRIFT_API_BASE_URL',
    );
  }

  return `${
    raw.replace(/\/+$/, '')
  }/public/trip-shares/resolve`;
}

/**
 * Revalidate the trip-sharing bearer token with NestJS.
 *
 * This is called during initial session exchange and
 * on every subsequent tracking refresh.
 */
export async function resolveBackend(
  token: string,
): Promise<BackendResult> {
  let response: Response;


  const proxySecret =
    process.env.TRACKING_PROXY_SECRET?.trim();

  if (
    !proxySecret ||
    !/^[a-f0-9]{64}$/.test(proxySecret)
  ) {
    return {
      ok: false,
      status: 503,
      code: 'TEMP_UNAVAILABLE',
    };
  }

  try {
    response = await fetch(
      getApiEndpoint(),
      {
        method: 'POST',


    headers: {
      'Content-Type': 'application/json',
       Accept: 'application/json',

       // Server-to-server authentication only.
       // Never expose this header to the browser.
       'X-Drift-Tracking-Proxy': proxySecret,
    },
        body: JSON.stringify({
          token,
        }),

        cache: 'no-store',

        redirect: 'error',

        signal:
          AbortSignal.timeout(8000),
      },
    );
  } catch {
    // Never expose secrets or full backend
    // response bodies in public errors.
    return {
      ok: false,
      status: 503,
      code: 'TEMP_UNAVAILABLE',
    };
  }

  if (
    response.status === 404 ||
    response.status === 400
  ) {
    return {
      ok: false,
      status: 404,
      code: 'INVALID_LINK',
    };
  }

  if (response.status === 410) {
    return {
      ok: false,
      status: 410,
      code: 'LINK_ENDED',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: 503,
      code: 'TEMP_UNAVAILABLE',
    };
  }

  try {
    const payload: unknown =
      await response.json();

    // Drift247 normally uses a response envelope:
    // { success, data, error, meta }.
    const wrapped =
      payload &&
      typeof payload === 'object' &&
      'data' in payload
        ? (
            payload as {
              data: unknown;
            }
          ).data
        : payload;

    if (!isTrackingSnapshot(wrapped)) {
      return {
        ok: false,
        status: 502,
        code: 'TEMP_UNAVAILABLE',
      };
    }

    return {
      ok: true,
      data: toPublicSnapshot(wrapped),
    };
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'TEMP_UNAVAILABLE',
    };
  }
}