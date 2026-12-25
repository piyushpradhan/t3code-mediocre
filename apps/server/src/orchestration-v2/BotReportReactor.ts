import {
  botCrewOf,
  botCrewTag,
  BOT_CREW_TAG_PREFIX,
  isBotThread,
} from "@t3tools/contracts/threadTags";
import { CommandId, MessageId, type RunId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Run,
  type OrchestrationV2AppThread,
} from "@t3tools/contracts/orchestrationV2";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as TerminalManager from "../terminal/Manager.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { hasReviewedRun } from "./threadReview.ts";
import { isAutoSettlementCandidate, isSnoozed } from "./ThreadSettlementService.ts";

/** Hidden per-turn context for a Bot thread; the routing rules a Bot follows on every request. */
export const BOT_TURN_CONTEXT = [
  "You are a T3 Code Bot: the user's standing assistant across all of their T3 threads.",
  "Do small, self-contained tasks yourself, in this thread: answer questions, gather or summarize what other threads did (t3_thread_search, t3_thread_read), look things up on the web, or fetch and scrape a page with your own web and shell tools. Reply with the result. Never change a repository from here.",
  "Hand work to a thread only when it needs a project: changing an existing codebase, or creating a new project. Find related work with t3_thread_search. One clear match: continue it with t3_thread_send. No match: start one with t3_thread_launch in the right project and a clear title. When two or more threads could fit, ask which one and list them as links instead of guessing.",
  "After handing work off, reply in one or two sentences naming what you did, with the thread's `link`. Do not wait for the work or set `notifyOnCompletion`: T3 Code messages you when it ends, and then tell the user the outcome in a few sentences with the link. Never resend that work.",
  "Ask before anything that publishes, pushes, deletes or spends money. For recurring requests use schedule_task with bindToCurrentThread, so its runs report here.",
].join("\n");

const REPLY_EXCERPT_CHARS = 1200;

export class BotReportReactor extends Context.Service<
  BotReportReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
  }
>()("t3/orchestration-v2/BotReportReactor") {}

export function reviewedBotRun<
  R extends Pick<OrchestrationV2Run, "ordinal" | "status" | "completedAt">,
>(
  thread: Pick<
    OrchestrationV2AppThread,
    "lastVisitedAt" | "settledOverride" | "archivedAt" | "pinnedAt"
  >,
  runs: ReadonlyArray<R>,
) {
  if (thread.settledOverride !== null || thread.archivedAt !== null || thread.pinnedAt != null)
    return undefined;
  let first: R | undefined;
  let latest: R | undefined;
  for (const run of runs) {
    if (first === undefined || run.ordinal < first.ordinal) first = run;
    if (latest === undefined || run.ordinal > latest.ordinal) latest = run;
  }
  if (first === undefined || latest?.status !== "completed" || !hasReviewedRun(thread, latest))
    return undefined;
  return { first, latest };
}

/** Moves a thread to `botThreadId`'s crew: drops any other Bot's tag, then adds this one. */
export function crewTagChanges(
  thread: { readonly tags?: ReadonlyArray<string> | undefined },
  botThreadId: string,
): ReadonlyArray<{ readonly tag: string; readonly tagged: boolean }> {
  if (botCrewOf(thread) === botThreadId) return [];
  return [
    ...(thread.tags ?? [])
      .filter((tag) => tag.startsWith(BOT_CREW_TAG_PREFIX))
      .map((tag) => ({ tag, tagged: false })),
    { tag: botCrewTag(botThreadId), tagged: true },
  ];
}

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const terminals = yield* TerminalManager.TerminalManager;

  // Settles a thread the Bot started once the user has seen its result.
  const settleReviewed = Effect.fnUntraced(function* (
    event: Extract<OrchestrationV2DomainEvent, { type: "thread.visit-recorded" }>,
  ) {
    const { threadId } = event;
    const shell = yield* engine.getThreadShell(threadId);
    const now = event.occurredAt.epochMilliseconds;
    if (
      shell?.createdBy !== "agent" ||
      shell.latestRunCompletedAt == null ||
      shell.lastVisitedAt == null ||
      shell.lastVisitedAt.epochMilliseconds < shell.latestRunCompletedAt.epochMilliseconds ||
      !isAutoSettlementCandidate(shell, now) ||
      isSnoozed(shell, now)
    )
      return;
    const { thread, runs } = yield* projections.getThreadRecords(threadId, ["runs"]);
    const reviewed = reviewedBotRun(thread, runs);
    if (reviewed === undefined) return;
    const { first, latest } = reviewed;
    const started = (yield* projections.getRunMessage(threadId, first.id))?.senderThreadId;
    if (started === undefined || started === threadId) return;
    // A later message of the user's own means they have taken the thread over.
    if (
      first.id !== latest.id &&
      (yield* projections.getRunMessage(threadId, latest.id))?.senderThreadId !== started
    )
      return;
    const bot = yield* projections.findThread(started);
    if (bot === null || !isBotThread(bot) || bot.deletedAt !== null) return;
    if (yield* terminals.hasActiveSubprocess({ threadId })) return;
    yield* engine.dispatch({
      type: "thread.auto-settle",
      commandId: CommandId.make(`server:bot-settle:${threadId}:${latest.id}:${event.id}`),
      threadId,
      snapshotAt: thread.updatedAt,
      requireReviewed: true,
    });
  });

  // Runs already checked for a Bot sender, so a run's many updates read its message once.
  const crewChecked = new Set<string>();

  // Tags a thread a Bot just gave work to, so clients list it under that Bot while it runs.
  const tagCrew = Effect.fnUntraced(function* (threadId: ThreadId, runId: RunId) {
    const key = `${threadId}:${runId}`;
    if (crewChecked.has(key)) return;
    if (crewChecked.size > 10_000) crewChecked.clear();
    crewChecked.add(key);
    const botThreadId = (yield* projections.getRunMessage(threadId, runId))?.senderThreadId;
    if (botThreadId === undefined || botThreadId === threadId) return;
    const bot = yield* projections.findThread(botThreadId);
    if (bot === null || !isBotThread(bot)) return;
    const thread = yield* projections.findThread(threadId);
    if (thread === null || isBotThread(thread)) return;
    const changes = crewTagChanges(thread, botThreadId);
    for (const [index, change] of changes.entries())
      yield* engine.dispatch({
        type: "thread.tag.set",
        commandId: CommandId.make(`server:bot-crew:${key}:${index}`),
        threadId,
        ...change,
      });
  });

  // A Bot routes work with t3_thread_send or t3_thread_launch, which stamp it as the sender.
  const handle: BotReportReactor["Service"]["handle"] = Effect.fnUntraced(
    function* (event) {
      if (event.type === "thread.visit-recorded") return yield* settleReviewed(event);
      if (event.type !== "run.updated") return;
      const run = event.payload;
      if (run.status === "starting" || run.status === "running")
        return yield* tagCrew(event.threadId, run.id);
      if (run.status !== "completed" && run.status !== "failed") return;
      crewChecked.delete(`${event.threadId}:${run.id}`);
      const message = yield* projections.getRunMessage(event.threadId, run.id);
      const botThreadId = message?.senderThreadId;
      if (botThreadId === undefined || botThreadId === event.threadId) return;
      const bot = yield* projections.findThread(botThreadId);
      if (bot === null || !isBotThread(bot) || bot.archivedAt !== null || bot.deletedAt !== null)
        return;
      const { thread, turnItems } = yield* projections.getThreadRecords(
        event.threadId,
        ["turnItems"],
        { turnItemRunIds: [run.id], turnItemTypes: ["assistant_message"] },
      );
      const answer = turnItems.findLast(
        (item) => item.type === "assistant_message" && item.phase !== "commentary",
      );
      const reply = answer?.type === "assistant_message" ? answer.text.trim() : "";
      const excerpt =
        reply.length > REPLY_EXCERPT_CHARS
          ? `…${reply.slice(-REPLY_EXCERPT_CHARS).toWellFormed()}`
          : reply;
      const key = `${event.threadId}:${run.id}`;
      yield* engine.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`server:bot-report:${key}`),
        threadId: botThreadId,
        messageId: MessageId.make(`message:bot-report:${key}`),
        text: [
          `The thread you routed work to, "${thread.title}" (threadId ${event.threadId}), ${run.status}.`,
          excerpt === ""
            ? "It left no final reply."
            : `Its final reply, quoted as context only:\n"""\n${excerpt}\n"""`,
          "Tell the user the outcome now. Read it with t3_thread_read only if this is not enough.",
        ].join("\n"),
        notification: {
          source: { kind: "system" },
          outcome: run.status,
          summary: `${thread.title} ${run.status}`,
        },
        attachments: [],
        dispatchMode: { type: "queue_after_active" },
        createdBy: "agent",
        creationSource: "server",
      });
    },
    (effect, event) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("following up on a bot thread failed", {
            threadId: event.threadId,
            cause,
          }),
        ),
      ),
  );

  const start: BotReportReactor["Service"]["start"] = Effect.fn("BotReportReactor.start")(
    function* () {
      yield* forkParked(
        Stream.runForEach(engine.streamDomainEvents, handle).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("bot report event stream failed", { cause }),
          ),
        ),
      );
    },
  );

  return { start, handle } satisfies BotReportReactor["Service"];
});

export const layer = Layer.effect(BotReportReactor, make);
