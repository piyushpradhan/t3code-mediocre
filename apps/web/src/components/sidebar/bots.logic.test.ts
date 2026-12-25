import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { BOT_THREAD_TAG, botCrewTag } from "@t3tools/contracts/threadTags";
import { describe, expect, it } from "vite-plus/test";

import { FACES, parsePixelFace, pixelFaceSeed } from "./botFaces";
import { botCrews, doingNow, moodOf, urgentPresence } from "./bots.logic";

const NOW = "2026-12-20T12:00:00.000Z";

const thread = (id: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    environmentId: "mac",
    title: id,
    lineage: { parentThreadId: null, relationshipToParent: null },
    archivedAt: null,
    deletedAt: null,
    settledOverride: null,
    snoozedUntil: null,
    snoozedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  }) as unknown as EnvironmentThreadShell;

const bot = thread("bot", { tags: [BOT_THREAD_TAG] });
const crewOf = (id: string, extra: Record<string, unknown> = {}) =>
  thread(id, { tags: [botCrewTag("bot")], ...extra });
const ids = (threads: ReadonlyArray<EnvironmentThreadShell> | undefined) =>
  threads?.map((t) => t.id);

describe("botCrews", () => {
  it("lists the open threads a Bot routed work to, oldest first", () => {
    const crews = botCrews(
      [bot],
      [
        crewOf("newer", { createdAt: "2026-12-20T11:00:00.000Z" }),
        crewOf("older", { createdAt: "2026-12-20T10:00:00.000Z" }),
        thread("loose"),
      ],
      NOW,
    );
    expect(ids(crews.get("mac:bot"))).toEqual(["older", "newer"]);
  });

  it("sends finished, snoozed and archived work back to its usual place", () => {
    const crews = botCrews(
      [bot],
      [
        crewOf("settled", { settledOverride: "settled" }),
        crewOf("snoozed", { snoozedUntil: "2026-12-21T00:00:00.000Z" }),
        crewOf("woke", { snoozedUntil: "2026-12-20T00:00:00.000Z" }),
        crewOf("archived", { archivedAt: NOW }),
      ],
      NOW,
    );
    expect(ids(crews.get("mac:bot"))).toEqual(["woke"]);
  });

  it("ignores a tag for a Bot on another machine or one that is gone", () => {
    const crews = botCrews([bot], [crewOf("elsewhere", { environmentId: "linux" })], NOW);
    expect(ids(crews.get("mac:bot"))).toEqual([]);
  });
});

describe("presence and mood", () => {
  it("shows the most urgent state of a Bot and its threads", () => {
    expect(urgentPresence(["idle", "working", "unread"])).toBe("working");
    expect(urgentPresence(["working", "attention"])).toBe("attention");
    expect(urgentPresence([])).toBe("idle");
  });

  it("dozes after half a day idle", () => {
    const now = Date.parse(NOW);
    expect(moodOf("idle", "2026-12-19T00:00:00.000Z", now)).toBe("asleep");
    expect(moodOf("idle", "2026-12-20T11:00:00.000Z", now)).toBe("awake");
    expect(moodOf("working", "2026-12-19T00:00:00.000Z", now)).toBe("working");
  });
});

describe("doingNow", () => {
  it("names T3 thread tools in plain words and passes others through", () => {
    const tool = (toolName: string) =>
      doingNow({ type: "dynamic_tool", toolName } as Parameters<typeof doingNow>[0]);
    expect(tool("mcp__t3__t3_thread_send")).toEqual({ kind: "message" });
    expect(tool("mcp__linear__list_issues")).toEqual({ kind: "tool", tool: "list issues" });
  });
});

describe("pixel faces", () => {
  it("round-trips a face through its avatar seed, and leaves Open Peeps seeds alone", () => {
    const face = { face: FACES[3]!.id, color: "teal" as const };
    expect(parsePixelFace(pixelFaceSeed(face))).toEqual(face);
    expect(parsePixelFace("x7k2m9q1")).toBeNull();
    expect(parsePixelFace("pixel:no-such-face:teal")).toBeNull();
  });

  it("draws every face on the 14-cell grid", () => {
    for (const face of FACES)
      for (const row of face.rows) expect(row.length).toBeLessThanOrEqual(14);
  });
});
