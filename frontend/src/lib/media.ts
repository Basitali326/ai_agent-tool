"use client";
// Shared media logic: file URLs, the review actions (approve, reject, main, edit, regenerate,
// delete, unpublish) with their confirm steps, and polling of items still being made.
import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { Asset } from "./types";
import { useConfirm } from "@/components/ConfirmDialog";

export const fileUrl = (a: Pick<Asset, "id">) => `/api/assets/${a.id}/file`;
export const isMaking = (a: Pick<Asset, "status">) => a.status === "QUEUED" || a.status === "GENERATING";
export const noun = (a: Pick<Asset, "kind">) => (a.kind === "VIDEO" ? "video" : "image");

export type Edit = { title?: string; prompt?: string; reviewNote?: string };
export type AssetActions = ReturnType<typeof useAssetActions>;

/**
 * Review actions for media items. Each returns the changed item (or null when cancelled or failed);
 * `busy` is the id being worked on and `message` the last result for an Alert.
 */
export function useAssetActions(onChanged: () => unknown) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState({ text: "", ok: false });

  const run = useCallback(
    async (a: Asset, fn: () => Promise<Asset | null>, ok: string) => {
      setBusy(a.id);
      setMessage({ text: "", ok: false });
      try {
        const out = await fn();
        setMessage({ text: ok, ok: true });
        await onChanged();
        return out;
      } catch (e) {
        setMessage({ text: (e as Error).message, ok: false });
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
    message,
    clearMessage: () => setMessage({ text: "", ok: false }),
    approve: (a: Asset, note?: string) =>
      run(a, () => post(`/assets/${a.id}/approve`, { note }), a.needId ? `Approved for "${a.need?.label ?? "its need"}". Noor can show it now.` : "Approved and published to Shopify and the chat."),
    reject: (a: Asset, note?: string) => run(a, () => post(`/assets/${a.id}/reject`, { note }), "Rejected."),
    makeMain: (a: Asset) => run(a, () => post(`/assets/${a.id}/main`), `This is now the main ${noun(a)} Noor shows.`),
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
      const ok = await confirm({
        title: `Make a new ${noun(a)}?`,
        body: `A new take is made${prompt && prompt !== a.prompt ? " with your edited prompt" : ""} and waits for approval. This one stays until you delete it. It uses AI credits and counts towards today's limit.`,
        confirmLabel: "Regenerate",
      });
      return ok ? run(a, () => post(`/generate/${a.id}/regenerate`, prompt ? { prompt } : {}), `New ${noun(a)} queued. It shows here when it is ready.`) : null;
    },
  };
}

/**
 * Polls items being made (every 5 s, 10 s when a video is among them) and calls `onDone`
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
      if (fresh.some((a) => !isMaking(a))) await onDone();
      return fresh;
    },
  });
  return new Map((q.data ?? []).map((a) => [a.id, a]));
}
