/**
 * Webhook event subscriptions (Honcho 3.7, #1581). An endpoint with
 * `event_types: null` receives every type, which is how every endpoint behaves
 * before 3.7. Registering a URL again with `event_types` set replaces its
 * list, `null` resets it to every type, and leaving the field out keeps it.
 * `test.event` reaches every endpoint and cannot be subscribed to.
 */

export interface WebhookEventChoice {
  /** Every event type, including ones a later Honcho adds. */
  all: boolean;
  /** The subscribed types when `all` is off. */
  types: string[];
}

export const ALL_EVENTS: WebhookEventChoice = { all: true, types: [] };

/** The choice an endpoint's stored list stands for; absent and null both mean every type. */
export function choiceOf(eventTypes: string[] | null | undefined): WebhookEventChoice {
  return Array.isArray(eventTypes) ? { all: false, types: [...eventTypes] } : ALL_EVENTS;
}

/** Null when the choice can be sent; otherwise why not. Honcho answers 422 for an empty list. */
export function choiceProblem(choice: WebhookEventChoice): string | null {
  return !choice.all && choice.types.length === 0 ? "Pick at least one event type, or ALL_EVENTS." : null;
}

/**
 * The `POST /webhooks` body. With subscriptions available the choice is always
 * sent, `null` for every type, so re-registering an existing URL sets exactly
 * what was chosen. Older servers get the URL alone.
 */
export function webhookBody(url: string, choice: WebhookEventChoice, subscriptions: boolean): { url: string; event_types?: string[] | null } {
  if (!subscriptions) return { url };
  return { url, event_types: choice.all ? null : [...new Set(choice.types)] };
}

/** Short text for a list row: what the endpoint receives. */
export function describeChoice(choice: WebhookEventChoice): string {
  return choice.all ? "all events" : choice.types.join(", ");
}

/** Endpoints are keyed by URL: re-registering one changes it in place. */
export function existingEndpoint<T extends { url: string }>(endpoints: T[], url: string): T | undefined {
  const wanted = url.trim();
  return endpoints.find((endpoint) => endpoint.url === wanted);
}
