import type { Composio } from "@composio/core";
import chalk from "chalk";
import {
  calendarDisplayName,
  harvestCalendarPool,
  isCalendarTool,
  resolveEventId,
  tryCalendarEventBody,
} from "./calendar";
import {
  base64UrlEncodeUtf8,
  buildMinimalRfc822,
  gmailDisplayName,
  harvestGmailPool,
  isGmailTool,
  tryGmailJsonBody,
} from "./gmail";
import {
  proxyExecute,
  type ProxyExecuteArgs,
  type ProxyExecuteResult,
} from "./proxy-execute";
import type {
  EndpointDefinition,
  EndpointReport,
  EndpointStatus,
  ParameterDef,
  ResourcePool,
  TestReport,
} from "./types";

const MAX_BODY_DEPTH = 6;
const MAX_ARRAY_ITEMS = 25;
const MAX_STRING_LEN = 4000;

function defaultValueForField(f: ParameterDef, rawB64: string): unknown {
  switch (f.type) {
    case "string":
      return "probe";
    case "integer":
      return 1;
    case "boolean":
      return false;
    case "object":
      return { raw: rawB64 };
    default:
      return null;
  }
}

function buildRequestBody(
  endpoint: EndpointDefinition,
  ctx: { rawB64: string }
): unknown | undefined {
  if (!endpoint.parameters.body) return undefined;
  const fields = endpoint.parameters.body.fields;

  const gmail = tryGmailJsonBody(fields, ctx.rawB64);
  if (gmail) return gmail;

  const cal = tryCalendarEventBody(fields);
  if (cal) return cal;

  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (!f.required) continue;
    out[f.name] = defaultValueForField(f, ctx.rawB64);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function buildQueryParameters(endpoint: EndpointDefinition): Array<{
  in: "query";
  name: string;
  value: string | number | boolean;
}> {
  const params: Array<{
    in: "query";
    name: string;
    value: string | number | boolean;
  }> = [];
  const q = endpoint.parameters.query;
  const qNames = new Set(q.map((p) => p.name));

  for (const p of q) {
    if (p.required) {
      if (p.type === "integer") params.push({ in: "query", name: p.name, value: 10 });
      else if (p.type === "boolean")
        params.push({ in: "query", name: p.name, value: false });
      else params.push({ in: "query", name: p.name, value: "" });
    }
  }

  if (qNames.has("maxResults")) {
    params.push({ in: "query", name: "maxResults", value: 10 });
  }

  const pathParamNames = new Set(endpoint.parameters.path.map((p) => p.name));
  if (qNames.has("format") && pathParamNames.has("messageId")) {
    params.push({ in: "query", name: "format", value: "minimal" });
  }

  if (qNames.has("timeMin") && qNames.has("timeMax")) {
    const now = new Date();
    const min = new Date(now.getTime() - 30 * 24 * 60 * 60_000);
    const max = new Date(now.getTime() + 365 * 24 * 60 * 60_000);
    params.push({ in: "query", name: "timeMin", value: min.toISOString() });
    params.push({ in: "query", name: "timeMax", value: max.toISOString() });
  }

  if (qNames.has("singleEvents")) {
    params.push({ in: "query", name: "singleEvents", value: true });
  }

  return params;
}

function buildRequiredOnlyQuery(endpoint: EndpointDefinition): Array<{
  in: "query";
  name: string;
  value: string | number | boolean;
}> {
  const params: Array<{
    in: "query";
    name: string;
    value: string | number | boolean;
  }> = [];
  for (const p of endpoint.parameters.query) {
    if (p.required) {
      if (p.type === "integer") params.push({ in: "query", name: p.name, value: 10 });
      else if (p.type === "boolean")
        params.push({ in: "query", name: p.name, value: false });
      else params.push({ in: "query", name: p.name, value: "" });
    }
  }
  return params;
}

export function extractHttpStatus(res: ProxyExecuteResult): number | null {
  if (typeof res.status === "number" && !Number.isNaN(res.status)) {
    return res.status;
  }
  const data = res.data;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.status === "number") return d.status;
    if (typeof d.statusCode === "number") return d.statusCode;
  }
  return null;
}

export function extractProxyPayload(res: ProxyExecuteResult): unknown {
  if ("data" in res && res.data !== undefined) return res.data;
  return res;
}

export function classifyStatus(
  httpStatus: number | null,
  payload: unknown
): EndpointStatus {
  if (httpStatus === null) {
    if (bodySuggestsNotFound(payload)) return "invalid_endpoint";
    return "error";
  }
  if (httpStatus >= 200 && httpStatus < 300) return "valid";
  if (httpStatus === 404 || httpStatus === 405) return "invalid_endpoint";
  if (httpStatus === 403) return "insufficient_scopes";
  if (httpStatus === 400 || httpStatus === 502 || httpStatus === 503) return "error";
  if (httpStatus >= 500) return "error";
  return "error";
}

function bodySuggestsNotFound(payload: unknown): boolean {
  if (payload === null || payload === undefined) return false;
  const s = JSON.stringify(payload).toLowerCase();
  return (
    s.includes("not found") ||
    s.includes("not_found") ||
    s.includes("does not exist")
  );
}

function redactString(s: string): string {
  return s.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    "[redacted-email]"
  );
}

function truncateValue(val: unknown, depth: number): unknown {
  if (depth > MAX_BODY_DEPTH) return "[max-depth]";
  if (val === null || val === undefined) return val;
  if (typeof val === "string") {
    const t = redactString(val);
    return t.length > MAX_STRING_LEN ? `${t.slice(0, MAX_STRING_LEN)}…` : t;
  }
  if (typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const slice = val
      .slice(0, MAX_ARRAY_ITEMS)
      .map((x) => truncateValue(x, depth + 1));
    if (val.length > MAX_ARRAY_ITEMS) {
      return [...slice, `…(+${val.length - MAX_ARRAY_ITEMS} more)`];
    }
    return slice;
  }
  const obj = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [k, v] of Object.entries(obj)) {
    if (n++ > 80) {
      out["…"] = "truncated keys";
      break;
    }
    out[k] = truncateValue(v, depth + 1);
  }
  return out;
}

function buildSummary(
  slug: string,
  status: EndpointStatus,
  httpStatus: number | null,
  res: ProxyExecuteResult
): string {
  const code = httpStatus ?? "unknown";
  if (status === "valid") {
    return `${slug}: HTTP ${code} — successful response (2xx); endpoint executed with the constructed request per readme.`;
  }
  if (status === "invalid_endpoint") {
    return `${slug}: HTTP ${code} — route not found or method not allowed (readme: invalid_endpoint).`;
  }
  if (status === "insufficient_scopes") {
    return `${slug}: HTTP ${code} — forbidden; account likely missing required OAuth scopes.`;
  }
  const err = res.error !== undefined ? ` Underlying: ${String(res.error)}` : "";
  return `${slug}: HTTP ${code} — classified as error (400/5xx/transport/malformed).${err}`;
}

function resolvePath(
  endpoint: EndpointDefinition,
  pool: ResourcePool
): { path: string; ok: true } | { ok: false; reason: string } {
  let path = endpoint.path;
  const names = [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);

  for (const name of names) {
    const value = resolvePlaceholder(name, endpoint, pool);
    if (!value) {
      return {
        ok: false,
        reason: `Could not resolve {${name}} — need a prior list/create response with that id.`,
      };
    }
    path = path.split(`{${name}}`).join(encodeURIComponent(value));
  }

  return { path, ok: true };
}

function resolvePlaceholder(
  name: string,
  endpoint: EndpointDefinition,
  pool: ResourcePool
): string | undefined {
  const key = name.replace(/_/g, "").toLowerCase();
  if (key === "messageid") return pool.messageId;
  if (key === "eventid") return resolveEventId(endpoint, pool);
  return undefined;
}

async function callProxy(
  composio: Composio,
  connectedAccountId: string,
  endpoint: EndpointDefinition,
  path: string,
  body: unknown | undefined,
  queryParams: ReturnType<typeof buildQueryParameters>
): Promise<ProxyExecuteResult> {
  const method = endpoint.method.toUpperCase() as ProxyExecuteArgs["method"];
  const parameters = queryParams.length > 0 ? queryParams : undefined;

  try {
    if (body !== undefined && ["POST", "PUT", "PATCH"].includes(method)) {
      return await proxyExecute(composio, {
        endpoint: path,
        method,
        connectedAccountId,
        body,
        ...(parameters ? { parameters } : {}),
      });
    }
    return await proxyExecute(composio, {
      endpoint: path,
      method,
      connectedAccountId,
      ...(parameters ? { parameters } : {}),
    });
  } catch (e) {
    return {
      status: undefined,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

function stripOptionalBodyFields(
  body: Record<string, unknown>,
  endpoint: EndpointDefinition
): Record<string, unknown> {
  if (!endpoint.parameters.body) return body;
  const optional = new Set(
    endpoint.parameters.body.fields.filter((f) => !f.required).map((f) => f.name)
  );
  const next = { ...body };
  for (const k of optional) delete next[k];
  return next;
}

function harvestFromPayload(pool: ResourcePool, payload: unknown): void {
  if (payload === null || typeof payload !== "object") return;
  const o = payload as Record<string, unknown>;
  harvestGmailPool(pool, o);
  harvestCalendarPool(pool, o);
}

export async function testSingleEndpoint(
  composio: Composio,
  connectedAccountId: string,
  endpoint: EndpointDefinition,
  pool: ResourcePool
): Promise<EndpointReport> {
  const rawB64 = base64UrlEncodeUtf8(
    buildMinimalRfc822(pool.selfEmail || "me")
  );

  let path = endpoint.path;
  let preskip: EndpointStatus | null = null;
  let preskipSummary = "";

  if (endpoint.parameters.path.length > 0) {
    const resolved = resolvePath(endpoint, pool);
    if (!resolved.ok) {
      preskip = "error";
      preskipSummary = `${endpoint.tool_slug}: ${resolved.reason}`;
    } else {
      path = resolved.path;
    }
  }

  let body = buildRequestBody(endpoint, { rawB64 });
  let extraQuery = buildQueryParameters(endpoint);

  let res: ProxyExecuteResult =
    preskip !== null
      ? ({ status: undefined, error: preskipSummary } as ProxyExecuteResult)
      : await callProxy(composio, connectedAccountId, endpoint, path, body, extraQuery);

  let httpStatus = extractHttpStatus(res);
  let data = extractProxyPayload(res);

  const method = endpoint.method.toUpperCase();

  if (preskip === null && method === "GET" && httpStatus === 400) {
    const retryQ = buildRequiredOnlyQuery(endpoint);
    const retry = await callProxy(
      composio,
      connectedAccountId,
      endpoint,
      path,
      undefined,
      retryQ
    );
    if (typeof extractHttpStatus(retry) === "number") {
      res = retry;
      httpStatus = extractHttpStatus(retry);
      data = extractProxyPayload(retry);
    }
  }

  if (
    preskip === null &&
    httpStatus === 400 &&
    ["POST", "PUT", "PATCH"].includes(method) &&
    body &&
    typeof body === "object" &&
    endpoint.parameters.body
  ) {
    const minimal = stripOptionalBodyFields(body as Record<string, unknown>, endpoint);
    if (JSON.stringify(minimal) !== JSON.stringify(body)) {
      const retry = await callProxy(
        composio,
        connectedAccountId,
        endpoint,
        path,
        minimal,
        extraQuery
      );
      if (typeof extractHttpStatus(retry) === "number") {
        res = retry;
        httpStatus = extractHttpStatus(retry);
        data = extractProxyPayload(retry);
        body = minimal;
      }
    }
  }

  const status = preskip ?? classifyStatus(httpStatus, data);
  const response_body = truncateValue(
    data !== undefined
      ? data
      : res.error !== undefined
        ? { error: res.error }
        : res,
    0
  );

  if (status === "valid" && data !== undefined) {
    harvestFromPayload(pool, data);
  }

  return {
    tool_slug: endpoint.tool_slug,
    method: endpoint.method,
    path: endpoint.path,
    status,
    http_status_code: httpStatus,
    response_summary: preskip
      ? preskipSummary
      : buildSummary(endpoint.tool_slug, status, httpStatus, res),
    response_body,
    required_scopes: endpoint.required_scopes,
    available_scopes: [],
  };
}

// --- CLI ---

function cliFailureHint(r: EndpointReport): string {
  switch (r.status) {
    case "insufficient_scopes":
      return "Permission / scope error";
    case "invalid_endpoint":
      return "Not found or invalid route";
    case "error":
      return shortErrorFromBody(r.response_body);
    default:
      return r.response_summary.slice(0, 100);
  }
}

function shortErrorFromBody(body: unknown): string {
  if (body === null || body === undefined) return "Request error";
  if (typeof body === "string") return body.slice(0, 120);
  if (typeof body === "object") {
    const o = body as Record<string, unknown>;
    if (typeof o.message === "string") return o.message.slice(0, 120);
    const err = o.error;
    if (typeof err === "string") return err.slice(0, 120);
    if (err && typeof err === "object" && typeof (err as { message?: string }).message === "string") {
      return String((err as { message: string }).message).slice(0, 120);
    }
  }
  return "Request error";
}

function cliSuccessExtra(r: EndpointReport): string {
  if (r.status !== "valid") return "";
  const body = r.response_body;
  if (body === null || typeof body !== "object") return "";
  const o = body as Record<string, unknown>;
  if (Array.isArray(o.messages)) {
    const est = o.resultSizeEstimate;
    const estStr = typeof est === "number" ? `, ~${est} total` : "";
    return ` (${o.messages.length} in page${estStr})`;
  }
  if (Array.isArray(o.threads)) return ` (${o.threads.length} threads)`;
  if (Array.isArray(o.items)) return ` (${o.items.length} items)`;
  if (Array.isArray(o.labels)) return ` (${o.labels.length} labels)`;
  return "";
}

/** One-line intro for the runner. */
export function printIntroLine(endpointCount: number): void {
  console.log(
    chalk.bold("Endpoint tester") +
      chalk.dim(
        ` — ${endpointCount} APIs (Gmail + Google Calendar) via Composio proxyExecute.\n`
      )
  );
}

export function printRichReport(report: TestReport): void {
  const gmail = report.results.filter((r) => isGmailTool(r.tool_slug));
  const cal = report.results.filter((r) => isCalendarTool(r.tool_slug));

  console.log(chalk.bold("Gmail"));
  for (const r of gmail) {
    const ok = r.status === "valid";
    const icon = ok ? chalk.green("✓") : chalk.red("✗");
    const label = gmailDisplayName(r.tool_slug);
    const tail = ok ? chalk.dim(cliSuccessExtra(r)) : chalk.dim(` (${cliFailureHint(r)})`);
    console.log(
      `  ${icon} ${label}  ${ok ? chalk.green("ok") : chalk.red("fail")}${tail}`
    );
  }

  console.log(chalk.bold("\nCalendar"));
  for (const r of cal) {
    const ok = r.status === "valid";
    const icon = ok ? chalk.green("✓") : chalk.red("✗");
    const label = calendarDisplayName(r.tool_slug);
    const tail = ok ? chalk.dim(cliSuccessExtra(r)) : chalk.dim(` (${cliFailureHint(r)})`);
    console.log(
      `  ${icon} ${label}  ${ok ? chalk.green("ok") : chalk.red("fail")}${tail}`
    );
  }

  const total = report.results.length;
  const passed = report.summary.valid;
  const pct = total ? Math.round((passed / total) * 100) : 0;

  const extra =
    report.summary.invalid_endpoint +
      report.summary.insufficient_scopes +
      report.summary.error >
    0
      ? chalk.dim(
          ` · inv ${report.summary.invalid_endpoint} · scope ${report.summary.insufficient_scopes} · err ${report.summary.error}`
        )
      : "";

  console.log(
    `\n${chalk.green(`${passed}/${total}`)} ${chalk.dim(`(${pct}%)`)}${extra}\n`
  );
}

export function buildGroupedReport(report: TestReport): {
  gmail: Record<string, "pass" | "fail">;
  googlecalendar: Record<string, "pass" | "fail">;
} {
  const gmail: Record<string, "pass" | "fail"> = {};
  const googlecalendar: Record<string, "pass" | "fail"> = {};
  for (const r of report.results) {
    const v: "pass" | "fail" = r.status === "valid" ? "pass" : "fail";
    if (isGmailTool(r.tool_slug)) gmail[r.tool_slug] = v;
    else if (isCalendarTool(r.tool_slug)) googlecalendar[r.tool_slug] = v;
  }
  return { gmail, googlecalendar };
}
