import { Composio } from "@composio/core";

const composio = new Composio();

const gmailAuthConfigId = process.env.GMAIL_AUTH_CONFIG_ID;
const calendarAuthConfigId = process.env.GOOGLECALENDAR_AUTH_CONFIG_ID;

if (!gmailAuthConfigId || !calendarAuthConfigId) {
  throw new Error(
    "Auth config IDs not set. Run `COMPOSIO_API_KEY=<key> sh scaffold.sh` first."
  );
}

const USER_ID = "candidate";

/** Merge keys into `.env` without dropping existing COMPOSIO_API_KEY / auth config ids. */
async function mergeEnv(updates: Record<string, string>): Promise<void> {
  const path = ".env";
  let raw = "";
  try {
    raw = await Bun.file(path).text();
  } catch {
    /* no file */
  }
  const map = new Map<string, string>();
  for (const line of raw.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i > 0) map.set(t.slice(0, i).trim(), t.slice(i + 1).trim());
  }
  for (const [k, v] of Object.entries(updates)) {
    map.set(k, v);
  }
  const out = [...map.entries()].map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  await Bun.write(path, out);
}

console.log("Connecting Gmail account...");
const gmailLink = await composio.connectedAccounts.link(
  USER_ID,
  gmailAuthConfigId
);
const gmailRedirect =
  typeof gmailLink === "object" &&
  gmailLink !== null &&
  "redirectUrl" in gmailLink
    ? String((gmailLink as { redirectUrl: string }).redirectUrl)
    : String(gmailLink);
console.log("Open this URL to connect Gmail:", gmailRedirect);
await gmailLink.waitForConnection();
const gmailConnectedAccountId =
  typeof gmailLink === "object" &&
  gmailLink !== null &&
  "id" in gmailLink &&
  typeof (gmailLink as { id: unknown }).id === "string"
    ? (gmailLink as { id: string }).id
    : "";
console.log("Gmail connected!\n");

console.log("Connecting Google Calendar account...");
const calendarLink = await composio.connectedAccounts.link(
  USER_ID,
  calendarAuthConfigId
);
const calRedirect =
  typeof calendarLink === "object" &&
  calendarLink !== null &&
  "redirectUrl" in calendarLink
    ? String((calendarLink as { redirectUrl: string }).redirectUrl)
    : String(calendarLink);
console.log("Open this URL to connect Calendar:", calRedirect);
await calendarLink.waitForConnection();
const calendarConnectedAccountId =
  typeof calendarLink === "object" &&
  calendarLink !== null &&
  "id" in calendarLink &&
  typeof (calendarLink as { id: unknown }).id === "string"
    ? (calendarLink as { id: string }).id
    : "";
console.log("Google Calendar connected!\n");

if (!gmailConnectedAccountId || !calendarConnectedAccountId) {
  console.warn(
    "Warning: could not read connected account ids from link objects; proxy calls may fail until .env is set manually."
  );
} else {
  await mergeEnv({
    GMAIL_CONNECTED_ACCOUNT_ID: gmailConnectedAccountId,
    GOOGLECALENDAR_CONNECTED_ACCOUNT_ID: calendarConnectedAccountId,
  });
  console.log("Wrote to .env:");
  console.log("  GMAIL_CONNECTED_ACCOUNT_ID=", gmailConnectedAccountId);
  console.log(
    "  GOOGLECALENDAR_CONNECTED_ACCOUNT_ID=",
    calendarConnectedAccountId
  );
}

console.log(
  "Both accounts connected. You can now build and run your endpoint tester agent."
);
