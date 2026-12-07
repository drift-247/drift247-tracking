import { headers } from "next/headers";

import TrackingClient from "@/components/tracking/tracking-client";

/**
 * Dynamic rendering is required for nonce-based CSP.
 *
 * The client handles session exchange and polling.
 */
export default async function TrackingPage() {
  await headers();

  return <TrackingClient />;
}