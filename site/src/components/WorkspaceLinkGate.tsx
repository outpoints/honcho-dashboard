"use client";

import { useEffect, type ReactNode } from "react";
import { PanelCardSkeleton } from "@/components/Skeleton";
import { useToast } from "@/components/toast";
import { honcho } from "@/lib/honcho/client";
import { useActiveHonchoOptions, useActiveWorkspace } from "@/lib/honcho/config";
import { formatApiError } from "@/lib/honcho/useQuery";
import { useHash } from "@/lib/nav";
import {
  readWorkspaceLink,
  resolveWorkspaceLink,
  withoutWorkspaceLink,
  workspaceLinkLookup,
  type WorkspaceLinkStep,
} from "@/lib/workspaceLink";

/**
 * Applies a link that names its workspace (lib/workspaceLink.ts) before the
 * page loads: the page waits while the workspace is looked up, so it never
 * reads the link's session from the workspace this browser happened to have
 * selected. Every outcome takes `ws` out of the address, which ends the wait.
 */
export function WorkspaceLinkGate({ children }: { children: ReactNode }) {
  const hash = useHash();
  const apiOpts = useActiveHonchoOptions();
  const { workspaceId, setWorkspaceId } = useActiveWorkspace();
  const { push } = useToast();
  const linked = readWorkspaceLink(hash);

  useEffect(() => {
    // Without an instance nothing can be asked; the link waits in the address.
    if (!linked || !apiOpts) return;

    const apply = (step: WorkspaceLinkStep, problem?: unknown) => {
      // Spent already (a second run of this effect, or the person navigated on).
      if (readWorkspaceLink(window.location.hash) !== linked) return;
      if (step.kind === "open" && step.workspaceId !== workspaceId) setWorkspaceId(step.workspaceId);
      if (step.kind === "missing") {
        push({ type: "error", message: `The link names workspace ${linked}, which this instance does not have.` });
      }
      if (step.kind === "failed") {
        push({ type: "error", message: `Could not look up workspace ${linked} from the link: ${formatApiError(problem)}` });
      }
      // replace(), not an assignment: Back must not return to the unspent link.
      window.location.replace(withoutWorkspaceLink(window.location.hash));
    };

    const first = resolveWorkspaceLink(linked, workspaceId, {});
    if (first.kind !== "checking") {
      apply(first);
      return;
    }
    const controller = new AbortController();
    honcho.workspaces.list({ ...apiOpts, signal: controller.signal }, workspaceLinkLookup(linked)).then(
      (data) => {
        if (!controller.signal.aborted) apply(resolveWorkspaceLink(linked, workspaceId, { data }));
      },
      (error: unknown) => {
        if (!controller.signal.aborted) apply(resolveWorkspaceLink(linked, workspaceId, { error }), error);
      },
    );
    return () => controller.abort();
  }, [linked, apiOpts, workspaceId, setWorkspaceId, push]);

  // Only a link to another workspace holds the page back.
  if (linked && linked !== workspaceId && apiOpts) return <PanelCardSkeleton />;
  return <>{children}</>;
}
