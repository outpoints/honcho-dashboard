export const HONCHO_31_MIN_VERSION = "3.1.0";

export type HonchoCapabilityState =
  | "checking"
  | "available"
  | "unsupported"
  | "restricted"
  | "unknown";

export function normalizeHonchoVersion(raw: string | undefined): string | null {
  const version = raw?.trim();
  if (!version || ["unknown", "undefined", "null", "n/a"].includes(version.toLowerCase())) {
    return null;
  }
  return version.replace(/^v(?=\d)/i, "");
}

function numericVersion(raw: string | undefined): [number, number, number] | null {
  const version = normalizeHonchoVersion(raw);
  const match = version?.match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
}

/** New optional features fail closed when version metadata is unavailable. */
export function capabilityAtVersion(raw: string | undefined, minimum: [number, number, number]): HonchoCapabilityState {
  const parsed = numericVersion(raw);
  if (!parsed) return "unknown";
  for (let i = 0; i < 3; i++) {
    if (parsed[i] > minimum[i]) return "available";
    if (parsed[i] < minimum[i]) return "unsupported";
  }
  // A prerelease of the minimum version need not include its final API.
  return normalizeHonchoVersion(raw)?.split("+", 1)[0].includes("-") ? "unsupported" : "available";
}

/** Return null when OpenAPI did not provide a comparable semantic version. */
export function honcho31FromVersion(
  raw: string | undefined,
): Extract<HonchoCapabilityState, "available" | "unsupported"> | null {
  const parsed = numericVersion(raw);
  if (!parsed) return null;
  const [major, minor] = parsed;
  return major > 3 || (major === 3 && minor >= 1) ? "available" : "unsupported";
}

export function shouldProbeHoncho31(input: {
  rawVersion?: string;
  openApiResolved: boolean;
  openApiErrorStatus?: number;
  hasWorkspace: boolean;
}): boolean {
  if (!input.hasWorkspace || honcho31FromVersion(input.rawVersion) !== null) return false;
  if (input.openApiResolved) return true;
  return input.openApiErrorStatus === 404 || input.openApiErrorStatus === 405;
}

export function capabilityFromProbe(input: {
  loading: boolean;
  succeeded: boolean;
  errorStatus?: number;
}): HonchoCapabilityState {
  if (input.loading) return "checking";
  if (input.succeeded) return "available";
  if (input.errorStatus === 404 || input.errorStatus === 405) return "unsupported";
  if (input.errorStatus === 401 || input.errorStatus === 403) return "restricted";
  return "unknown";
}

/**
 * Honcho 3.5.0 features, each with the OpenAPI evidence that proves a server
 * has it. A server built from Honcho's main branch reports the last tag in
 * `info.version` while already carrying some of these, so the schema decides
 * first and the version is the fallback. Absent evidence on an older or
 * unknown version fails closed.
 */
export const HONCHO_35_FEATURES = {
  /** `source_message_ids` on conclusions and its `contains` filter (#935). */
  messageCitations: { model: "Conclusion", property: "source_message_ids" },
  /** Session list `include_scopes`, `scope` and `in_no_scope` (#1477). */
  sessionScopes: { model: "WorkspaceSessionGet" },
  /** Scope list `include_session_count` and name filters (#1478). */
  scopeSessionCounts: { model: "Scope", property: "session_count" },
  /** `POST /scopes/{id}/sessions/remove`, up to 100 sessions at once (#1480). */
  scopeBulkRemove: { model: "ScopeSessionsRemove" },
  /** Workspace `PUT` replaces the stored configuration instead of merging (#1458). */
  workspaceConfigReplace: { model: "WorkspaceUpdate", property: "configuration", description: /replaces the entire workspace configuration/i },
} as const;

export type Honcho35Feature = keyof typeof HONCHO_35_FEATURES;

interface SchemaEvidence {
  model: string;
  property?: string;
  description?: RegExp;
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** A behavior named in an operation's description, for changes no model carries. */
interface PathEvidence {
  path: string;
  method: "get" | "post" | "put" | "delete";
  description: RegExp;
}

/** True when `/openapi.json` declares the model (and property, and description), or the operation describes the behavior. */
export function schemaHas(openapi: unknown, evidence: SchemaEvidence | PathEvidence): boolean {
  if ("path" in evidence) {
    const operation = record(record(record(record(openapi)?.paths)?.[evidence.path])?.[evidence.method]);
    return typeof operation?.description === "string" && evidence.description.test(operation.description);
  }
  const model = record(record(record(record(openapi)?.components)?.schemas)?.[evidence.model]);
  if (!model) return false;
  if (!evidence.property) return true;
  const property = record(record(model.properties)?.[evidence.property]);
  if (!property) return false;
  if (!evidence.description) return true;
  return typeof property.description === "string" && evidence.description.test(property.description);
}

export function honcho35Capability(openapi: unknown, rawVersion: string | undefined, feature: Honcho35Feature): HonchoCapabilityState {
  if (schemaHas(openapi, HONCHO_35_FEATURES[feature])) return "available";
  return capabilityAtVersion(rawVersion, [3, 5, 0]);
}

/**
 * Honcho 3.6.0 features, detected the same way as HONCHO_35_FEATURES: schema
 * evidence first (a main-branch build reports the last tag), then a released
 * 3.6.0 or later. 3.6.1 changes no API.
 */
export const HONCHO_36_FEATURES = {
  /** Representation History: `POST /dreams/list` and `GET /dreams/{run_id}` (#1542). */
  dreamHistory: { model: "DreamRunDetail" },
  /** List totals counted up to `PAGINATION_COUNT_LIMIT`, then reported as that limit plus one (#1500). */
  cappedListTotals: { model: "Page_Conclusion_", property: "total", description: /PAGINATION_COUNT_LIMIT/ },
} as const;

export type Honcho36Feature = keyof typeof HONCHO_36_FEATURES;

export function honcho36Capability(openapi: unknown, rawVersion: string | undefined, feature: Honcho36Feature): HonchoCapabilityState {
  if (schemaHas(openapi, HONCHO_36_FEATURES[feature])) return "available";
  return capabilityAtVersion(rawVersion, [3, 6, 0]);
}

/**
 * Honcho 3.7.0 features, detected the same way: schema evidence first (a
 * main-branch build reports the last tag and may carry only some of these),
 * then a released 3.7.0 or later.
 */
export const HONCHO_37_FEATURES = {
  /** Webhook endpoints subscribe to event types (#1581). */
  webhookEventTypes: { model: "WebhookEndpoint", property: "event_types" },
  /** Write-only `joined_at` on a session-peer configuration (#1613). */
  sessionJoinedAt: { model: "SessionPeerConfigInput", property: "joined_at" },
  /** `filters` on `POST /dreams/list`, such as a `started_at` range (#1604). */
  dreamListFilters: { model: "DreamRunList", property: "filters" },
  /** Representation History is kept until a retention window is set (#1590). */
  dreamHistoryKept: { model: "DreamRun", property: "pruned_at", description: /unset by default/i },
  /** Setting a peer card deletes the cards dreams recorded for that pair (#1590). */
  peerCardClearsHistory: {
    path: "/v3/workspaces/{workspace_id}/peers/{peer_id}/card",
    method: "put",
    description: /Representation History/,
  },
} as const satisfies Record<string, SchemaEvidence | PathEvidence>;

export type Honcho37Feature = keyof typeof HONCHO_37_FEATURES;

export function honcho37Capability(openapi: unknown, rawVersion: string | undefined, feature: Honcho37Feature): HonchoCapabilityState {
  if (schemaHas(openapi, HONCHO_37_FEATURES[feature])) return "available";
  return capabilityAtVersion(rawVersion, [3, 7, 0]);
}

/** The only event type 3.7.0 lets an endpoint subscribe to. `test.event` reaches every endpoint. */
const WEBHOOK_EVENT_TYPES_370 = ["queue.empty"] as const;

/**
 * Event types a webhook endpoint can subscribe to, as the server's
 * `WebhookEndpointCreate.event_types` declares them (`const` or `enum` on the
 * array items). Falls back to 3.7.0's list when the schema does not say.
 */
export function subscribableWebhookEvents(openapi: unknown): string[] {
  const property = record(record(record(record(record(openapi)?.components)?.schemas)?.WebhookEndpointCreate)?.properties)?.event_types;
  const variants = Array.isArray(record(property)?.anyOf) ? (record(property)!.anyOf as unknown[]) : [property];
  const found = new Set<string>();
  for (const variant of variants) {
    const items = record(record(variant)?.items);
    if (!items) continue;
    if (typeof items.const === "string") found.add(items.const);
    if (Array.isArray(items.enum)) for (const value of items.enum) if (typeof value === "string") found.add(value);
  }
  return found.size ? [...found] : [...WEBHOOK_EVENT_TYPES_370];
}

/**
 * Honcho 3.8.0 features, detected the same way. 3.8's other additions (ingest
 * suggestions and live sync, the conclusion graph, the list of experimental
 * features) are experimental, and Plastic Labs asks clients not to build on
 * them until they are announced stable, so they have no capability here.
 */
export const HONCHO_38_FEATURES = {
  /** `total_kind` on every offset page says how to read `total`: exact, estimate, at least or at most (#1619). */
  listTotalKinds: { model: "Page_Conclusion_", property: "total_kind" },
} as const;

export type Honcho38Feature = keyof typeof HONCHO_38_FEATURES;

export function honcho38Capability(openapi: unknown, rawVersion: string | undefined, feature: Honcho38Feature): HonchoCapabilityState {
  if (schemaHas(openapi, HONCHO_38_FEATURES[feature])) return "available";
  return capabilityAtVersion(rawVersion, [3, 8, 0]);
}
