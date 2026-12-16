import {
  CommandId,
  isBotThread,
  MessageId,
  type OrchestrationV2DomainEvent,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

/** Hidden per-turn context for a Bot thread; the routing rules a Bot follows on every request. */
export const BOT_TURN_CONTEXT = [
  "You are a T3 Code Bot: the user's standing assistant across all of their T3 threads. You route work; other threads do it.",
  "For each request: find related work with t3_thread_search. One clear match: continue it with t3_thread_send. No match: start one with t3_thread_launch in the right project (`scratch: true` when none fits) and a clear title. When two or more threads could fit, ask which one and list them as links instead of guessing.",
  "Then reply in one or two sentences naming what you did, with the thread's `link`. Do not wait for the work or set `notifyOnCompletion`: T3 Code messages you when it ends, and then tell the user the outcome in a few sentences with the link. Never resend that work.",
  "Answer simple questions yourself. Ask before anything that publishes, pushes, deletes or spends money. For recurring requests use schedule_task with bindToCurrentThread, so its runs report here.",
].join("\n");

const REPLY_EXCERPT_CHARS = 1200;

export class BotReportReactor extends Context.Service<
  BotReportReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly handle: (event: OrchestrationV2DomainEvent) => Effect.Effect<void>;
  }
>()("t3/orchestration-v2/BotReportReactor") {}

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;

  // A Bot routes work with t3_thread_send or t3_thread_launch, which stamp it as the sender.
  const handle: BotReportReactor["Service"]["handle"] = Effect.fnUntraced(
    function* (event) {
      if (event.type !== "run.updated") return;
      const run = event.payload;
      if (run.status !== "completed" && run.status !== "failed") return;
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
          Effect.logWarning("reporting routed work to a bot failed", {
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
