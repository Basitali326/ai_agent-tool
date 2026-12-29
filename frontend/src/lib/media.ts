"use client";
// Shared media logic: file URLs, the review actions (approve, reject, main, edit, regenerate,
// delete, unpublish) with their confirm steps, and polling of items still being made.
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { toast } from "@/lib/toast";
import type { Asset } from "./types";
import { useConfirm } from "@/components/ConfirmDialog";
import { useRejectBox } from "@/components/media/RejectDialog";

export const fileUrl = (a: Pick<Asset, "id">) => `/api/assets/${a.id}/file`;
export const isMaking = (a: Pick<Asset, "status">) => a.status === "QUEUED" || a.status === "GENERATING";
export const noun = (a: Pick<Asset, "kind">) => (a.kind === "VIDEO" ? "video" : "image");

/** Whether AI videos can be made now (VIDEO_GENERATION on the API). False until known, so no button shows by mistake. */
export function useVideoOn() {
  const q = useQuery({ queryKey: ["generate-options"], queryFn: () => api<{ video: boolean }>("/generate/options"), staleTime: 5 * 60_000 });
  return q.data?.video ?? false;
}

export type Edit = { title?: string; nextPrompt?: string; reviewNote?: string };

/** The prompt a new version starts from. An upload's own `prompt` is only its title or file name. */
export const promptOf = (a: Pick<Asset, "source" | "prompt" | "nextPrompt">) => a.nextPrompt || (a.source === "AI" ? a.prompt : "");

/** A need item's version number, from its keyword (`…-image` is v1, `…-image-3` is v3). */
export function versionOf(a: Pick<Asset, "keyword">) {
  const m = a.keyword?.match(/-(?:image|video)(?:-(\d+))?$/);
  return m ? Number(m[2] ?? 1) : null;
}
export type AssetActions = ReturnType<typeof useAssetActions>;

/**
 * Review actions for media items. Each returns the changed item (or null when cancelled or failed);
 * `busy` is the id being worked on; the result shows as a toast.
 */
export function useAssetActions(onChanged: () => unknown) {
  const confirm = useConfirm();
  const rejectBox = useRejectBox();
  const [busy, setBusy] = useState("");

  const run = useCallback(
    async (a: Asset, fn: () => Promise<Asset | null>, ok: string) => {
      setBusy(a.id);
      try {
        const out = await fn();
        toast.ok(ok);
        await onChanged();
        return out;
      } catch (e) {
        toast.error((e as Error).message);
        return null;
      } finally {
        setBusy("");
      }
    },
    [onChanged],
  );

  const post = (path: string, json?: unknown) => api<Asset>(path, { method: "POST", json: json ?? {} });

  return {
    busy,
    /** `main`: also make it the version shoppers see for its need. */
    approve: (a: Asset, note?: string, main?: boolean) =>
      run(
        a,
        () => post(`/assets/${a.id}/approve`, { note, main }),
        a.needId ? (main ? "Approved. Shoppers now see this version." : `Approved for "${a.need?.label ?? "its need"}".`) : "Approved and published to Shopify and the chat.",
      ),
    /** Opens the reject box (reason, comment, improved prompt); a note already typed is carried into it. */
    async reject(a: Asset, note?: string) {
      const out = await rejectBox(a, note !== a.reviewNote ? note : "");
      return out ? run(a, async () => out, out.nextPrompt ? "Rejected. The improved prompt is saved with it." : "Rejected.") : null;
    },
    /** Rewrites a rejected item's prompt from its review note (when that failed on reject). */
    improve: (a: Asset) => run(a, () => post(`/assets/${a.id}/improve-prompt`), "The prompt is improved from the comment."),
    makeMain: (a: Asset) => run(a, () => post(`/assets/${a.id}/main`), `Shoppers now see this ${noun(a)}.`),
    save: (a: Asset, edit: Edit) => run(a, () => api<Asset>(`/assets/${a.id}`, { method: "PATCH", json: edit }), "Saved."),
    async unpublish(a: Asset) {
      const ok = await confirm({
        title: a.shopifyMediaId ? "Remove from Shopify and the chat?" : "Take it back to review?",
        body: a.shopifyMediaId ? "It goes back to waiting for approval and leaves the Shopify product." : "Noor stops showing it until it is approved again.",
        confirmLabel: "Unpublish",
        danger: true,
      });
      return ok ? run(a, () => post(`/assets/${a.id}/unpublish`), "Taken back to review.") : null;
    },
    async remove(a: Asset) {
      const ok = await confirm({
        title: `Delete this ${noun(a)}?`,
        body: `${a.isMain ? "It is the main one: the next approved one takes its place. " : ""}The file stays in the Library.`,
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return false;
      const done = await run(a, async () => (await api(`/assets/${a.id}`, { method: "DELETE" }), a), "Deleted.");
      return !!done;
    },
    async regenerate(a: Asset, prompt?: string) {
      // A rejected image is not edited: its mistakes would stay. It starts again from the product photo.
      const edit = a.kind === "IMAGE" && a.status !== "REJECTED";
      const ok = await confirm({
        title: `Make a new version of this ${noun(a)}?`,
        body: `${edit ? "The AI edits this image" : `A new ${noun(a)} is made`}${prompt && prompt !== a.prompt ? " with your prompt" : ""}${edit ? "" : ", starting from the product photo"}, and the new version waits for approval. This one is kept. It uses AI credits and counts towards today's limit.`,
        confirmLabel: "Make new version",
      });
      return ok ? run(a, () => post(`/generate/${a.id}/regenerate`, { edit, ...(prompt && { prompt }) }), `New version queued. It shows here when it is ready.`) : null;
    },
  };
}

/** Items already announced, so a finished one is never announced twice. */
const announced = new Set<string>();

function announce(a: Asset) {
  if (isMaking(a) || announced.has(a.id)) return;
  announced.add(a.id);
  if (a.status === "FAILED") toast.error(`The new ${noun(a)} could not be made${a.error ? `: ${a.error}` : "."}`);
  else toast.ok(`The new ${noun(a)} is ready. It waits for approval.`);
}

/**
 * Polls items being made (every 5 s, 10 s when a video is among them), says so and calls `onDone`
 * when any of them finishes. Returns the latest state, e.g. video progress.
 */
export function useMakingPoll(items: Asset[], onDone: () => unknown) {
  const making = items.filter(isMaking);
  const ids = making.map((a) => a.id).sort();
  const slow = making.some((a) => a.kind === "VIDEO");
  const q = useQuery({
    queryKey: ["media-status", ids],
    enabled: ids.length > 0,
    refetchInterval: slow ? 10_000 : 5_000,
    staleTime: 0,
    queryFn: async () => {
      const fresh = await api<Asset[]>("/generate/status", { method: "POST", json: { ids } });
      fresh.forEach(announce);
      if (fresh.some((a) => !isMaking(a))) await onDone();
      return fresh;
    },
  });
  return new Map((q.data ?? []).map((a) => [a.id, a]));
}
