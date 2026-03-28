import chalk from "chalk";
import { Composio } from "@composio/core";
import { runAgent } from "./agent";
import endpoints from "./endpoints.json";
import type { EndpointDefinition, TestReport } from "./types";
import {
  buildGroupedReport,
  printIntroLine,
  printRichReport,
} from "./utils";

const CONNECTED_ACCOUNT_ID = "candidate";

function flattenEndpoints(data: typeof endpoints): EndpointDefinition[] {
  const all: EndpointDefinition[] = [];
  for (const app of Object.values(data)) {
    for (const ep of (app as { endpoints: EndpointDefinition[] }).endpoints) {
      all.push(ep);
    }
  }
  return all;
}

function validateReport(
  report: TestReport,
  inputEndpoints: EndpointDefinition[]
): string[] {
  const errors: string[] = [];

  if (!report.timestamp) {
    errors.push("Missing timestamp");
  }

  if (report.total_endpoints !== inputEndpoints.length) {
    errors.push(
      `total_endpoints is ${report.total_endpoints}, expected ${inputEndpoints.length}`
    );
  }

  const inputSlugs = new Set(inputEndpoints.map((e) => e.tool_slug));
  const reportSlugs = new Set(report.results.map((r) => r.tool_slug));

  for (const slug of inputSlugs) {
    if (!reportSlugs.has(slug)) {
      errors.push(`Missing result for endpoint: ${slug}`);
    }
  }

  for (const result of report.results) {
    const validStatuses = [
      "valid",
      "invalid_endpoint",
      "insufficient_scopes",
      "error",
    ];
    if (!validStatuses.includes(result.status)) {
      errors.push(
        `Invalid status "${result.status}" for ${result.tool_slug}. Must be one of: ${validStatuses.join(", ")}`
      );
    }
  }

  const summaryTotal =
    report.summary.valid +
    report.summary.invalid_endpoint +
    report.summary.insufficient_scopes +
    report.summary.error;
  if (summaryTotal !== report.results.length) {
    errors.push(
      `Summary counts (${summaryTotal}) don't match results length (${report.results.length})`
    );
  }

  return errors;
}

async function main() {
  const allEndpoints = flattenEndpoints(endpoints);
  printIntroLine(allEndpoints.length);

  const composio = new Composio();
  const startTime = Date.now();

  const report = await runAgent({
    composio,
    connectedAccountId: CONNECTED_ACCOUNT_ID,
    endpoints: allEndpoints,
  });

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  const validationErrors = validateReport(report, allEndpoints);
  if (validationErrors.length > 0) {
    console.error(chalk.red("\nReport errors:"));
    for (const err of validationErrors) {
      console.error(chalk.red(`  · ${err}`));
    }
    console.error(chalk.yellow("\nFix before submitting.\n"));
  }

  printRichReport(report);

  const reportPath = "report.json";
  await Bun.write(reportPath, JSON.stringify(report, null, 2) + "\n");
  const groupedPath = "report-by-app.json";
  await Bun.write(
    groupedPath,
    JSON.stringify(buildGroupedReport(report), null, 2) + "\n"
  );

  const ok = validationErrors.length === 0;
  console.log(
    chalk.dim(`${elapsed}s`) +
      (ok ? chalk.green(" · OK ") : chalk.red(" · check errors ")) +
      chalk.dim(`→ ${reportPath}, ${groupedPath}`)
  );
}

main().catch((err) => {
  console.error(chalk.red("Fatal:"), err);
  process.exit(1);
});
