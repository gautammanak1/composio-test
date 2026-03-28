import type { Composio } from "@composio/core";
import type {
  EndpointDefinition,
  ResourcePool,
  TestReport,
} from "./types";
import { testSingleEndpoint } from "./utils";

export async function runAgent(params: {
  composio: Composio;
  connectedAccountId: string;
  endpoints: EndpointDefinition[];
}): Promise<TestReport> {
  const { composio, connectedAccountId, endpoints } = params;

  const pool: ResourcePool = { selfEmail: "" };

  const noPath = endpoints.filter((e) => e.parameters.path.length === 0);
  const withPath = endpoints.filter((e) => e.parameters.path.length > 0);

  const profileEp = noPath.find(
    (e) =>
      e.method.toUpperCase() === "GET" &&
      /\/profile\b/i.test(e.path)
  );

  let phase1: Awaited<ReturnType<typeof testSingleEndpoint>>[];

  if (profileEp) {
    const rest = noPath.filter((e) => e !== profileEp);
    const profReport = await testSingleEndpoint(
      composio,
      connectedAccountId,
      profileEp,
      pool
    );
    const restReports = await Promise.all(
      rest.map((ep) =>
        testSingleEndpoint(composio, connectedAccountId, ep, pool)
      )
    );
    phase1 = [profReport, ...restReports];
  } else {
    phase1 = await Promise.all(
      noPath.map((ep) =>
        testSingleEndpoint(composio, connectedAccountId, ep, pool)
      )
    );
  }

  // Path endpoints share one pool; run in definition order so GET runs before DELETE on the same id.
  const phase2: Awaited<ReturnType<typeof testSingleEndpoint>>[] = [];
  for (const ep of withPath) {
    phase2.push(
      await testSingleEndpoint(composio, connectedAccountId, ep, pool)
    );
  }

  const bySlug = new Map<string, (typeof phase1)[0]>();
  for (const r of [...phase1, ...phase2]) {
    bySlug.set(r.tool_slug, r);
  }

  const results = endpoints.map((e) => {
    const row = bySlug.get(e.tool_slug);
    if (!row) {
      throw new Error(`Internal error: missing report for ${e.tool_slug}`);
    }
    return row;
  });

  const summary = {
    valid: results.filter((r) => r.status === "valid").length,
    invalid_endpoint: results.filter((r) => r.status === "invalid_endpoint")
      .length,
    insufficient_scopes: results.filter(
      (r) => r.status === "insufficient_scopes"
    ).length,
    error: results.filter((r) => r.status === "error").length,
  };

  return {
    timestamp: new Date().toISOString(),
    total_endpoints: endpoints.length,
    results,
    summary,
  };
}
