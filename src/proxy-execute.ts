import type { Composio } from "@composio/core";

export type ProxyExecuteArgs = {
  endpoint: string;
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  connectedAccountId: string;
  parameters?: Array<{
    in: "query" | "header";
    name: string;
    value: string | number | boolean;
  }>;
  body?: unknown;
};

/** Response shape used by setup.sh sanity check and readme examples */
export type ProxyExecuteResult = {
  status?: number;
  data?: unknown;
  headers?: Record<string, string>;
  error?: unknown;
};

/**
 * Composio `proxyExecute` expects a real connected-account id (`ca_...`), not the
 * link user id (`candidate`). After OAuth, `connect.ts` writes
 * GMAIL_CONNECTED_ACCOUNT_ID and GOOGLECALENDAR_CONNECTED_ACCOUNT_ID to `.env`.
 */
function isGoogleCalendarProxyPath(endpoint: string): boolean {
  return (
    endpoint.includes("/calendar/v3") ||
    endpoint.startsWith("/calendars/") ||
    endpoint.startsWith("/users/me/calendarList") ||
    endpoint.startsWith("/colors")
  );
}

export function resolveConnectedAccountForEndpoint(
  endpoint: string,
  fallbackConnectedAccountId: string
): string {
  const g = process.env.GMAIL_CONNECTED_ACCOUNT_ID?.trim();
  const c = process.env.GOOGLECALENDAR_CONNECTED_ACCOUNT_ID?.trim();
  if (endpoint.includes("/gmail/") && g) return g;
  if (isGoogleCalendarProxyPath(endpoint) && c) return c;
  const single = process.env.COMPOSIO_CONNECTED_ACCOUNT_ID?.trim();
  if (single) return single;
  return fallbackConnectedAccountId;
}

/**
 * Google Calendar toolkit proxy already targets `.../calendar/v3`. Passing full
 * paths like `/calendar/v3/calendars/...` produces `/calendar/v3/calendar/v3/...` → 404.
 * Strip the prefix so the request path is e.g. `/calendars/primary/events`.
 */
export function normalizeEndpointForComposioProxy(endpoint: string): string {
  if (endpoint.startsWith("/calendar/v3/")) {
    return endpoint.slice("/calendar/v3".length);
  }
  return endpoint;
}

/**
 * Calls composio.tools.proxyExecute (see readme / setup.sh).
 * Typed loosely because @composio/core exports vary by version.
 */
export async function proxyExecute(
  composio: Composio,
  args: ProxyExecuteArgs
): Promise<ProxyExecuteResult> {
  const endpoint = normalizeEndpointForComposioProxy(args.endpoint);
  const resolvedId = resolveConnectedAccountForEndpoint(
    endpoint,
    args.connectedAccountId
  );
  const tools = composio as unknown as {
    tools: {
      proxyExecute: (a: ProxyExecuteArgs) => Promise<ProxyExecuteResult>;
    };
  };
  return tools.tools.proxyExecute({
    ...args,
    endpoint,
    connectedAccountId: resolvedId,
  });
}
