"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { PageHeader } from "@/components/PageHeader";
import { Panel } from "@/components/Panel";
import { StatusBar } from "@/components/StatusBar";
import { Button, Checkbox, Chip, Field, StatTile, TextInput, RefreshButton } from "@/components/atoms";
import { Icon } from "@/components/icons";
import { Modal } from "@/components/Modal";
import { useToast } from "@/components/toast";
import { useConfirm } from "@/components/confirm";
import { useWriteActions } from "@/lib/writeActions";
import { honcho } from "@/lib/honcho/client";
import { useActiveHonchoOptions, useActiveWorkspace } from "@/lib/honcho/config";
import { formatApiError, invalidate, useHonchoQuery } from "@/lib/honcho/useQuery";
import { subscribableWebhookEvents } from "@/lib/honcho/capabilities";
import { useHonchoCapabilities, useHonchoVersion } from "@/lib/honcho/useCapabilities";
import {
  ALL_EVENTS,
  choiceOf,
  choiceProblem,
  describeChoice,
  existingEndpoint,
  webhookBody,
  type WebhookEventChoice,
} from "@/lib/honcho/webhookEvents";
import type { ApiWebhookEndpoint } from "@/lib/honcho/types";
import { useOperatorQuery } from "@/lib/operator/client";
import type { WebhookStatsResult } from "@/lib/operator/db";
import { cn } from "@/lib/utils";

export function WebhooksPage() {
  const apiOpts = useActiveHonchoOptions();
  const { workspaceId } = useActiveWorkspace();
  const { push } = useToast();
  const confirm = useConfirm();
  const { enabled: canWrite } = useWriteActions();
  const { webhookEventTypes } = useHonchoCapabilities();
  const subscriptions = webhookEventTypes === "available";
  const openapi = useHonchoVersion().data;
  const eventTypes = subscriptions ? subscribableWebhookEvents(openapi) : [];
  const [open, setOpen] = useState(false);
  /** Set when the modal changes an existing endpoint's event types. */
  const [editing, setEditing] = useState<ApiWebhookEndpoint | null>(null);
  const [url, setUrl] = useState("");
  const [choice, setChoice] = useState<WebhookEventChoice>(ALL_EVENTS);
  const [busy, setBusy] = useState(false);

  const key = workspaceId ? `workspaces/${workspaceId}/webhooks` : null;
  const { data, error, isLoading, refetch } = useHonchoQuery(key, (o) =>
    honcho.webhooks.list(o, workspaceId!),
  );
  const stats = useOperatorQuery<WebhookStatsResult>(
    workspaceId ? `/api/operator/db?view=webhooks&workspace_id=${encodeURIComponent(workspaceId)}` : null,
  );

  const items = data?.items ?? [];
  const s = stats.data?.available ? stats.data : null;

  const openCreate = () => {
    setEditing(null);
    setUrl("");
    setChoice(ALL_EVENTS);
    setOpen(true);
  };

  const openEdit = (endpoint: ApiWebhookEndpoint) => {
    setEditing(endpoint);
    setUrl(endpoint.url);
    setChoice(choiceOf(endpoint.event_types));
    setOpen(true);
  };

  const create = async () => {
    if (!apiOpts || !workspaceId) return;
    const trimmed = editing ? editing.url : url.trim();
    if (!/^https?:\/\//.test(trimmed)) {
      push({ type: "error", message: "URL must start with http:// or https://" });
      return;
    }
    const problem = subscriptions ? choiceProblem(choice) : null;
    if (problem) {
      push({ type: "error", message: problem });
      return;
    }
    const existing = editing ?? existingEndpoint(items, trimmed);
    const receives = subscriptions ? describeChoice(choice) : "all Honcho events";
    const ok = await confirm({
      title: existing ? "UPDATE_WEBHOOK" : "CREATE_WEBHOOK",
      confirmLabel: existing ? "UPDATE" : "CREATE",
      body: existing ? (
        <>
          Endpoint <span className="text-accent font-mono break-all">{trimmed}</span> is already
          registered. Change what it receives on the live instance to{" "}
          <span className="text-text-primary">{receives}</span>?
        </>
      ) : (
        <>
          Register webhook endpoint <span className="text-accent font-mono break-all">{trimmed}</span>{" "}
          on the live instance? It will receive <span className="text-text-primary">{receives}</span>.
        </>
      ),
    });
    if (!ok) return;
    setBusy(true);
    try {
      await honcho.webhooks.create(apiOpts, workspaceId, webhookBody(trimmed, choice, subscriptions));
      push({ type: "success", message: existing ? "Webhook updated" : "Webhook created" });
      setOpen(false);
      setEditing(null);
      setUrl("");
      invalidate(`workspaces/${workspaceId}/webhooks`);
      refetch();
    } catch (err) {
      push({ type: "error", message: formatApiError(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!apiOpts || !workspaceId) return;
    const ok = await confirm({
      title: "REMOVE_WEBHOOK",
      destructive: true,
      confirmLabel: "REMOVE",
      body: (
        <>
          Remove webhook <span className="text-accent font-mono break-all">{id}</span> on the live
          instance? Events will no longer be delivered to this endpoint.
        </>
      ),
    });
    if (!ok) return;
    try {
      await honcho.webhooks.delete(apiOpts, workspaceId, id);
      push({ type: "success", message: "Webhook removed" });
      invalidate(`workspaces/${workspaceId}/webhooks`);
      refetch();
    } catch (err) {
      push({ type: "error", message: formatApiError(err) });
    }
  };

  const testEmit = async () => {
    if (!apiOpts || !workspaceId) return;
    const ok = await confirm({
      title: "TEST_EMIT",
      destructive: true,
      confirmLabel: "EMIT",
      body: (
        <>
          Queue a real test event for every registered endpoint in this workspace? Check your
          receiver to confirm that the POST arrives.
        </>
      ),
    });
    if (!ok) return;
    try {
      await honcho.webhooks.test(apiOpts, workspaceId);
      push({ type: "success", message: "Test event queued. Check your receiver to confirm delivery." });
      setTimeout(() => stats.refetch(), 800);
    } catch (err) {
      push({ type: "error", message: formatApiError(err) });
    }
  };

  return (
    <div className="space-y-3">
      <PageHeader
        title="WEBHOOKS"
        subtitle="webhook endpoint management for self-hosted Honcho instance"
        actions={
          <div className="flex items-center gap-2">
            {canWrite ? (
              <Button variant="ghost" onClick={testEmit} disabled={!workspaceId}>
                TEST_EMIT
              </Button>
            ) : null}
            <RefreshButton
              label="REFRESH"
              onClick={() => {
                refetch();
                stats.refetch();
              }}
            />
            {canWrite ? (
              <Button icon="plus" onClick={openCreate} disabled={!workspaceId}>
                NEW_WEBHOOK
              </Button>
            ) : (
              <Chip tone="muted" icon="key">
                read-only · enable in CONFIG
              </Chip>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-3 gap-3">
        <StatTile
          label="endpoints"
          value={items.length}
          hintTone="accent"
          hint={<span>registered endpoints</span>}
        />
        <StatTile
          label="processed"
          value={s?.processed?.toLocaleString() ?? "—"}
          hintTone="muted"
          hint={<span>queue tasks completed</span>}
        />
        <StatTile
          label="task_errors"
          value={
            <span className={s?.failed ? "text-yellow-400" : "text-text-primary"}>
              {s?.failed?.toLocaleString() ?? "—"}
            </span>
          }
          hintTone="warn"
          hint={<span>errors recorded by queue</span>}
        />
      </div>

      {error ? (
        <Panel title="ERROR" status="processing">
          <div className="text-xs text-red-400">{formatApiError(error)}</div>
        </Panel>
      ) : !workspaceId ? (
        <Panel title="NO_WORKSPACE">
          <div className="text-xs text-text-muted py-4">Select a workspace in the sidebar.</div>
        </Panel>
      ) : (
        <Panel title="WEBHOOK_ENDPOINTS">
          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-12 bg-border/40 animate-pulse" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="text-xs text-text-muted py-6 text-center">
              No webhook endpoints registered yet. Click NEW_WEBHOOK to add one.
            </div>
          ) : (
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {items.map((w, i) => (
                  <motion.div
                    key={w.id}
                    layout
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 100, transition: { duration: 0.2 } }}
                    transition={{ delay: Math.min(i * 0.04, 0.2), duration: 0.2 }}
                    className="flex items-center gap-3 px-3 py-3 bg-void/40 border border-border transition-colors duration-150 hover:border-accent/50"
                  >
                    <Icon name="check" size={14} className="text-accent shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span className="text-xs text-text-primary font-mono break-all">{w.url}</span>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[10px] text-text-muted">
                        <span className="font-mono">id: {w.id}</span>
                        <span className="flex items-center gap-1">
                          <Icon name="clock" size={10} /> created:{" "}
                          {new Date(w.created_at).toLocaleString()}
                        </span>
                        {subscriptions ? (
                          <span className="flex items-center gap-1">
                            events:{" "}
                            <span className={cn("text-text-primary", Array.isArray(w.event_types) && "font-mono")}>
                              {describeChoice(choiceOf(w.event_types))}
                            </span>
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {canWrite && subscriptions ? (
                      <Button size="sm" variant="ghost" icon="filter" className="h-8" onClick={() => openEdit(w)} aria-label={`Edit event types for ${w.url}`}>
                        EVENTS
                      </Button>
                    ) : null}
                    {canWrite ? (
                      <motion.button
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.9 }}
                        onClick={() => remove(w.id)}
                        className="w-8 h-8 border border-border-light text-text-muted hover:text-red-400 flex items-center justify-center transition-colors duration-150"
                        aria-label="Remove webhook"
                      >
                        <Icon name="trash" size={12} />
                      </motion.button>
                    ) : null}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </Panel>
      )}

      <div className="grid grid-cols-12 gap-3">
        <div className="col-span-12 lg:col-span-7">
          <Panel title="EVENT_ACTIVITY">
            {!s ? (
              <div className="text-[11px] text-text-muted py-4">
                {stats.isLoading
                  ? "loading…"
                  : `Event history needs the operator DB${
                      stats.data?.reason ? ` (${stats.data.reason})` : ""
                    }.`}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[11px] text-text-muted">
                  Queue completion does not confirm delivery. Check your receiver or Honcho logs.
                  {s.pending !== undefined ? ` ${s.pending.toLocaleString()} events pending.` : ""}
                </p>
                {(s.byEvent ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(s.byEvent ?? []).map((e) => (
                      <Chip key={e.event_type} tone="accent">
                        {e.event_type} · {e.n.toLocaleString()}
                      </Chip>
                    ))}
                  </div>
                ) : null}
                {(s.recent ?? []).length === 0 ? (
                  <div className="text-[11px] text-text-muted py-2">No webhook events recorded.</div>
                ) : (
                  <div className="space-y-1">
                    {(s.recent ?? []).map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center gap-2 px-2 py-1.5 bg-void/40 border border-border text-[11px]"
                      >
                        <Icon
                          name={r.queue_status === "failed" ? "x-circle" : "clock"}
                          size={12}
                          className={r.queue_status === "failed" ? "text-red-400" : "text-text-muted"}
                        />
                        <span className="text-text-primary font-mono truncate">{r.event_type}</span>
                        <span className="text-text-muted">{r.queue_status ?? "unknown"}</span>
                        <span className="ml-auto text-text-muted shrink-0">
                          {new Date(r.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
        <div className="col-span-12 lg:col-span-5">
          <Panel title="SELF_HOSTED_INFO">
            <div className="space-y-2 text-xs">
              <Bullet icon="external-link" label="Uses the selected instance credentials" />
              <Bullet
                icon="webhook"
                label={subscriptions ? "Endpoints registered by URL; each can pick its event types" : "Endpoints registered by URL (no per-event filter)"}
              />
              {subscriptions ? <Bullet icon="zap" label="TEST_EMIT reaches every endpoint, whatever it subscribes to" /> : null}
              <Bullet icon="warning" label="Honcho requires WEBHOOK_SECRET and a reachable public receiver" tone="warn" />
              <div className="mt-3 pt-3 border-t border-border space-y-0.5 text-[11px] text-text-muted">
                <div>
                  &gt; endpoint:{" "}
                  <span className="text-text-primary font-mono break-all">
                    {apiOpts?.baseUrl ?? "—"}
                  </span>
                </div>
                <div>
                  &gt; last_event:{" "}
                  <span className="text-text-primary">
                    {s ? (s.last_event ? new Date(s.last_event).toLocaleString() : "none") : "—"}
                  </span>
                </div>
                <div>
                  &gt; total_events:{" "}
                  <span className="text-text-primary">{(s?.total ?? 0).toLocaleString()}</span>
                </div>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <StatusBar />

      <Modal
        title={editing ? "WEBHOOK_EVENTS" : "NEW_WEBHOOK"}
        open={open}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
              CANCEL
            </Button>
            <Button variant="primary" onClick={create} disabled={busy || (subscriptions && choiceProblem(choice) !== null)}>
              {editing ? (busy ? "SAVING…" : "SAVE") : busy ? "CREATING…" : "CREATE_WEBHOOK"}
            </Button>
          </>
        }
      >
        {editing ? (
          <Field label="ENDPOINT_URL" hint="Honcho keys endpoints by URL, so saving registers this URL again with the event types below.">
            <div className="w-full bg-void border border-border px-3 py-2 text-xs font-mono text-text-muted break-all">{editing.url}</div>
          </Field>
        ) : (
          <Field
            label="ENDPOINT_URL"
            hint={
              subscriptions
                ? "HTTPS endpoint that will receive Honcho event POSTs. A URL that is already registered keeps its id and gets the event types below."
                : "HTTPS endpoint that will receive Honcho event POSTs. This server subscribes endpoints to all events (no per-event filter)."
            }
          >
            <TextInput
              placeholder="https://example.com/honcho/events"
              value={url}
              autoFocus
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !busy) create();
              }}
            />
          </Field>
        )}
        {!editing && !/^https?:\/\//.test(url.trim()) ? (
          <div className="px-3 py-2 bg-yellow-500/10 border border-yellow-500/30 text-yellow-400 text-xs flex items-center gap-2">
            <Icon name="warning" size={12} /> A valid http(s) URL is required
          </div>
        ) : null}
        {subscriptions ? (
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[10px] text-text-muted uppercase tracking-wider">EVENT_TYPES</legend>
            <Checkbox
              checked={choice.all}
              onChange={(all) => setChoice((c) => ({ all, types: all ? [] : c.types.length ? c.types : eventTypes.slice(0, 1) }))}
              disabled={busy}
              label="ALL_EVENTS"
              hint="Every event type, including ones a later Honcho adds."
            />
            {!choice.all
              ? eventTypes.map((type) => (
                  <Checkbox
                    key={type}
                    className="pl-6"
                    checked={choice.types.includes(type)}
                    disabled={busy}
                    onChange={(on) =>
                      setChoice((c) => ({ all: false, types: on ? [...c.types, type] : c.types.filter((t) => t !== type) }))
                    }
                    label={<span className="font-mono">{type}</span>}
                  />
                ))
              : null}
            {choiceProblem(choice) ? <p className="text-[11px] text-yellow-400">{choiceProblem(choice)}</p> : null}
            <p className="text-[11px] text-text-muted">Test events from TEST_EMIT reach every endpoint.</p>
          </fieldset>
        ) : null}
      </Modal>
    </div>
  );
}

function Bullet({
  icon,
  label,
  tone = "muted",
}: {
  icon: "external-link" | "webhook" | "warning" | "zap";
  label: string;
  tone?: "muted" | "warn";
}) {
  const color = tone === "warn" ? "text-yellow-400" : "text-text-muted";
  return (
    <div className="flex items-center gap-2">
      <Icon name={icon} className={cn(color, "shrink-0")} size={12} />
      <span className={color}>{label}</span>
    </div>
  );
}
