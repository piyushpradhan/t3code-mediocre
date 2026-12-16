import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { reviewedBotRun } from "./BotReportReactor.ts";

const at = (minute: number) => DateTime.makeUnsafe(`2026-01-01T00:0${minute}:00Z`);
const finished = { ordinal: 1, status: "completed" as const, completedAt: at(2) };
const thread = { lastVisitedAt: at(2), settledOverride: null, archivedAt: null };

describe("reviewedBotRun", () => {
  it("waits for the user to see the finished result", () => {
    expect(reviewedBotRun({ ...thread, lastVisitedAt: null }, [finished])).toBeUndefined();
    expect(reviewedBotRun({ ...thread, lastVisitedAt: at(1) }, [finished])).toBeUndefined();
    expect(reviewedBotRun(thread, [finished])?.latest).toBe(finished);
  });

  it("leaves a thread the user unsettled, or one still working", () => {
    expect(reviewedBotRun({ ...thread, settledOverride: "active" }, [finished])).toBeUndefined();
    const running = { ordinal: 2, status: "running" as const, completedAt: null };
    expect(reviewedBotRun(thread, [finished, running])).toBeUndefined();
  });
});
