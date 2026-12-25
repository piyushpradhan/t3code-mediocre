import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { botCrewOf } from "@t3tools/contracts/threadTags";
import {
  isListedThreadLineage,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";

type Thread = EnvironmentThreadShell;

export type BotPresence = "attention" | "working" | "unread" | "idle";
export type BotMood = "awake" | "working" | "attention" | "asleep";

export const threadKeyOf = (thread: Pick<Thread, "environmentId" | "id">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/**
 * The open threads each Bot routed work to, oldest first, by the Bot's key. A finished, snoozed or
 * archived thread goes back to its usual place in the sidebar.
 */
export function botCrews(
  bots: ReadonlyArray<Thread>,
  threads: ReadonlyArray<Thread>,
  now: string,
): ReadonlyMap<string, ReadonlyArray<Thread>> {
  const botKeyById = new Map(
    bots.map((bot) => [`${bot.environmentId}:${bot.id}`, threadKeyOf(bot)]),
  );
  const crews = new Map<string, Thread[]>(bots.map((bot) => [threadKeyOf(bot), []]));
  for (const thread of threads) {
    const botId = botCrewOf(thread);
    if (botId === undefined) continue;
    const botKey = botKeyById.get(`${thread.environmentId}:${botId}`);
    if (
      botKey === undefined ||
      thread.archivedAt !== null ||
      thread.deletedAt !== null ||
      !isListedThreadLineage(thread.lineage) ||
      thread.settledOverride === "settled" ||
      effectiveSnoozed(thread, { now })
    )
      continue;
    crews.get(botKey)!.push(thread);
  }
  for (const crew of crews.values()) crew.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return crews;
}

/** `lastVisitedAt` folds in this device's visit, which the shell may not have yet. */
export function threadPresence(thread: Thread, lastVisitedAt: string | undefined): BotPresence {
  const seen = { ...thread, lastVisitedAt };
  const unread = hasUnseenCompletion(seen);
  switch (resolveThreadListStatus(seen)) {
    case "approval":
    case "input":
    case "action":
    case "request":
    case "limited":
      return "attention";
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    case "failed":
      return unread ? "attention" : "idle";
    default:
      return unread ? "unread" : "idle";
  }
}

const URGENCY: ReadonlyArray<BotPresence> = ["attention", "working", "unread", "idle"];

/** The most urgent of several: what a Bot shows for itself and its crew together. */
export const urgentPresence = (presences: ReadonlyArray<BotPresence>): BotPresence =>
  URGENCY.find((presence) => presences.includes(presence)) ?? "idle";

const ASLEEP_AFTER_MS = 12 * 60 * 60 * 1000;

export const lastActivityOf = (thread: Thread) =>
  thread.latestRun?.completedAt ?? thread.latestUserMessageAt ?? thread.createdAt;

export function moodOf(presence: BotPresence, lastActive: string, now: number): BotMood {
  if (presence === "attention" || presence === "working") return presence;
  return presence === "idle" && now - Date.parse(lastActive) > ASLEEP_AFTER_MS ? "asleep" : "awake";
}

/** The first lines of a message as plain text, for a short preview. */
export function previewText(markdown: string): string {
  return markdown
    .slice(0, 600)
    .replace(/```[\s\S]*?(```|$)/gu, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/^\s*(#{1,6}|[-*>]|\d+\.)\s+/gmu, "")
    .replace(/[*_`~|]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

const fileNameOf = (path: string) => path.split(/[\\/]/u).findLast((part) => part !== "") ?? path;

export type BotActivity =
  | { readonly kind: "command"; readonly text: string }
  | { readonly kind: "edit"; readonly file: string }
  | { readonly kind: "search-files" | "search-web" | "thinking" | "subagent" }
  | { readonly kind: "launch" | "check" | "message" | "wait" }
  | { readonly kind: "tool"; readonly tool: string };

const THREAD_TOOLS: Readonly<Record<string, BotActivity["kind"]>> = {
  t3_thread_launch: "launch",
  t3_thread_list: "check",
  t3_thread_read: "check",
  t3_thread_search: "check",
  t3_thread_send: "message",
  t3_thread_wait: "wait",
};

/** What an agent is doing, from the newest thing it did. Null when that says nothing useful. */
export function doingNow(item: OrchestrationV2TurnItem): BotActivity | null {
  switch (item.type) {
    case "command_execution": {
      const text = (item.description || item.input).replace(/\s+/gu, " ").trim().slice(0, 120);
      return text === "" ? null : { kind: "command", text };
    }
    case "file_change":
      return { kind: "edit", file: fileNameOf(item.fileName) };
    case "file_search":
      return { kind: "search-files" };
    case "web_search":
      return { kind: "search-web" };
    case "reasoning":
      return { kind: "thinking" };
    case "subagent":
      return { kind: "subagent" };
    case "dynamic_tool": {
      // "mcp__t3__t3_thread_send" is the tool "t3_thread_send" from a server.
      const tool = item.toolName?.split("__").at(-1);
      if (!tool) return null;
      const kind = THREAD_TOOLS[tool];
      return kind === undefined
        ? { kind: "tool", tool: tool.replaceAll("_", " ") }
        : ({ kind } as BotActivity);
    }
    default:
      return null;
  }
}
