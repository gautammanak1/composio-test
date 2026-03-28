import type { ParameterDef, ResourcePool } from "./types";

export const GMAIL_LABELS: Record<string, string> = {
  GMAIL_LIST_MESSAGES: "List messages",
  GMAIL_GET_MESSAGE: "Get message",
  GMAIL_SEND_MESSAGE: "Send message",
  GMAIL_LIST_LABELS: "List labels",
  GMAIL_GET_PROFILE: "Get profile",
  GMAIL_CREATE_DRAFT: "Create draft",
  GMAIL_LIST_THREADS: "List threads",
  GMAIL_TRASH_MESSAGE: "Trash message",
  GMAIL_LIST_FOLDERS: "List labels (folders)",
  GMAIL_ARCHIVE_MESSAGE: "Archive message",
};

export function isGmailTool(slug: string): boolean {
  return slug.startsWith("GMAIL_");
}

export function gmailDisplayName(slug: string): string {
  return GMAIL_LABELS[slug] ?? slug;
}

export function base64UrlEncodeUtf8(text: string): string {
  const b = Buffer.from(text, "utf8").toString("base64");
  return b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildMinimalRfc822(to: string): string {
  return [
    `To: ${to}`,
    `Subject: endpoint-tester validation`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=UTF-8`,
    ``,
    `Automated probe from endpoint-tester (safe to delete).`,
  ].join("\r\n");
}

/** Returns a body object if this matches Gmail send/draft/modify patterns. */
export function tryGmailJsonBody(
  fields: ParameterDef[],
  rawB64: string
): Record<string, unknown> | null {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const names = new Set(fields.map((f) => f.name));

  if (
    names.size === 1 &&
    byName.get("raw")?.required &&
    byName.get("raw")?.type === "string"
  ) {
    return { raw: rawB64 };
  }

  if (
    names.size === 1 &&
    byName.get("message")?.required &&
    byName.get("message")?.type === "object"
  ) {
    return { message: { raw: rawB64 } };
  }

  if (names.has("removeLabelIds") && byName.get("removeLabelIds")?.required) {
    return { removeLabelIds: ["INBOX"] };
  }

  return null;
}

export function harvestGmailPool(
  pool: ResourcePool,
  o: Record<string, unknown>
): void {
  if (typeof o.emailAddress === "string" && o.emailAddress.length > 0) {
    pool.selfEmail = o.emailAddress;
  }

  const messages = o.messages;
  if (Array.isArray(messages) && messages.length > 0) {
    const first = messages[0];
    if (first && typeof first === "object") {
      const id = (first as { id?: string }).id;
      if (typeof id === "string") pool.messageId = id;
    }
  }
}
