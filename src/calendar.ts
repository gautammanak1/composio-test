import type { EndpointDefinition, ParameterDef, ResourcePool } from "./types";

export const CALENDAR_LABELS: Record<string, string> = {
  GOOGLECALENDAR_LIST_EVENTS: "List events",
  GOOGLECALENDAR_CREATE_EVENT: "Create event",
  GOOGLECALENDAR_GET_EVENT: "Get event",
  GOOGLECALENDAR_LIST_CALENDARS: "List calendars",
  GOOGLECALENDAR_DELETE_EVENT: "Delete event",
  GOOGLECALENDAR_LIST_REMINDERS: "Get primary calendar",
};

export function isCalendarTool(slug: string): boolean {
  return slug.startsWith("GOOGLECALENDAR_");
}

export function calendarDisplayName(slug: string): string {
  return CALENDAR_LABELS[slug] ?? slug;
}

export function isoProbeWindow(): { start: string; end: string } {
  const start = new Date(Date.now() + 120_000);
  const end = new Date(start.getTime() + 60 * 60_000);
  return {
    start: start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    end: end.toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}

/** Calendar event insert body (summary + start + end). */
export function tryCalendarEventBody(
  fields: ParameterDef[]
): Record<string, unknown> | null {
  const names = new Set(fields.map((f) => f.name));
  if (!names.has("summary") || !names.has("start") || !names.has("end")) {
    return null;
  }
  const { start, end } = isoProbeWindow();
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.name === "summary") body.summary = "endpoint-tester probe event";
    if (f.name === "start")
      body.start = { dateTime: start, timeZone: "UTC" };
    if (f.name === "end") body.end = { dateTime: end, timeZone: "UTC" };
    if (f.name === "description" && f.required)
      body.description = "Created by automated endpoint validation.";
  }
  return body;
}

export function resolveEventId(
  endpoint: EndpointDefinition,
  pool: ResourcePool
): string | undefined {
  const method = endpoint.method.toUpperCase();
  if (method === "DELETE") return pool.createdEventId ?? pool.eventIdFromList;
  return pool.createdEventId ?? pool.eventIdFromList;
}

export function harvestCalendarPool(
  pool: ResourcePool,
  o: Record<string, unknown>
): void {
  const items = o.items;
  if (Array.isArray(items) && items.length > 0) {
    const first = items[0];
    if (first && typeof first === "object") {
      const id = (first as { id?: string }).id;
      if (typeof id === "string") pool.eventIdFromList = id;
    }
  }

  if (
    typeof o.id === "string" &&
    !Array.isArray(o.items) &&
    (o.start !== undefined || o.htmlLink !== undefined)
  ) {
    pool.createdEventId = o.id;
  }
}
