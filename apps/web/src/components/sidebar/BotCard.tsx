import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { botAvatarSeed } from "@t3tools/contracts/threadTags";
import { T, useGT, useMessages } from "gt-react";
import { ActivityIcon, CalendarClockIcon, MessageCircleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { useThreadVisibleTurnItems } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { ScheduledRelativeLabel } from "../settings/ScheduledRelativeLabel";
import { BotAvatar } from "./BotAvatar";
import { type BotActivity, type BotPresence, doingNow, previewText } from "./bots.logic";

type Thread = EnvironmentThreadShell;

export function BotPresenceBadge({ presence }: { readonly presence: BotPresence }) {
  const gt = useGT();
  if (presence === "idle") return null;
  const label =
    presence === "attention" ? gt`Needs you` : presence === "working" ? gt`Working` : gt`New reply`;
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "block size-2.5 shrink-0 rounded-full ring-2 ring-sidebar",
        presence === "attention" ? "bg-warning" : presence === "working" ? "bg-success" : "bg-info",
      )}
    />
  );
}

function useActivityLabel() {
  const gt = useGT();
  return (activity: BotActivity): string => {
    switch (activity.kind) {
      case "command":
        return activity.text;
      case "edit":
        return gt`Editing ${{ file: activity.file }}`;
      case "search-files":
        return gt`Looking through files`;
      case "search-web":
        return gt`Searching the web`;
      case "thinking":
        return gt`Thinking`;
      case "subagent":
        return gt`Working with a subagent`;
      case "launch":
        return gt`Starting a thread`;
      case "check":
        return gt`Checking on threads`;
      case "message":
        return gt`Messaging a thread`;
      case "wait":
        return gt`Waiting for a thread`;
      case "tool":
        return gt`Using ${{ tool: activity.tool }}`;
    }
  };
}

const fact = (icon: ReactNode, text: ReactNode) => (
  <div className="flex min-w-0 items-start gap-2">
    <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>
    <span className="min-w-0 text-foreground/80">{text}</span>
  </div>
);

const CREW_SHOWN = 5;
const ROUTINES_SHOWN = 3;

/** The Bot's next scheduled runs, soonest first. */
function BotRoutines({ bot }: { readonly bot: Thread }) {
  const tasksQuery = useEnvironmentQuery(
    serverEnvironment.scheduledTasksLive({ environmentId: bot.environmentId, input: {} }),
    useMessages(),
  );
  const upcoming = (tasksQuery.data?.tasks ?? [])
    .filter((task) => task.threadId === bot.id && task.enabled && task.nextRunAt !== null)
    .toSorted((a, b) => a.nextRunAt!.localeCompare(b.nextRunAt!));
  if (upcoming.length === 0) return null;
  return (
    <div className="grid gap-1 border-border/60 border-t pt-2">
      {upcoming.slice(0, ROUTINES_SHOWN).map((task) => (
        <div key={task.id}>
          {fact(
            <CalendarClockIcon className="size-3" />,
            <span className="flex min-w-0 gap-1.5">
              <span className="min-w-0 truncate" dir="auto">
                {task.title}
              </span>
              <span className="shrink-0 text-muted-foreground">
                <ScheduledRelativeLabel value={task.nextRunAt} />
              </span>
            </span>,
          )}
        </div>
      ))}
    </div>
  );
}

/** The hover card: what a Bot is doing, what it last said, and how its threads stand. */
export function BotCard(props: {
  readonly bot: Thread;
  readonly crew: ReadonlyArray<Thread>;
  readonly presenceOf: (thread: Thread) => BotPresence;
}) {
  const gt = useGT();
  const activityLabel = useActivityLabel();
  const { bot, crew } = props;
  const items = useThreadVisibleTurnItems(scopeThreadRef(bot.environmentId, bot.id));
  const said = items.findLast(
    ({ item }) => item.type === "assistant_message" && item.text.trim().length > 0,
  );
  const words = said?.item.type === "assistant_message" ? previewText(said.item.text) : "";
  const last = items.at(-1);
  const doing =
    props.presenceOf(bot) === "working" && last !== undefined ? doingNow(last.item) : null;
  const more = crew.length - CREW_SHOWN;
  return (
    <div className="flex w-64 min-w-0 flex-col gap-2.5 px-1 py-2 text-xs">
      <div className="flex items-center gap-3">
        <BotAvatar seed={botAvatarSeed(bot)} className="size-10" />
        <div className="min-w-0 truncate font-medium text-foreground text-sm" dir="auto">
          {bot.title}
        </div>
      </div>
      {doing !== null || words !== "" ? (
        <div className="grid gap-1.5">
          {doing !== null
            ? fact(
                <ActivityIcon className="size-3 text-success-foreground" />,
                <span className="line-clamp-2 break-words" dir="auto">
                  {activityLabel(doing)}
                </span>,
              )
            : null}
          {words !== ""
            ? fact(
                <MessageCircleIcon className="size-3" />,
                <span className="line-clamp-3" dir="auto">
                  {words}
                </span>,
              )
            : null}
        </div>
      ) : null}
      <BotRoutines bot={bot} />
      {crew.length > 0 ? (
        <div className="grid gap-1 border-border/60 border-t pt-2">
          {crew.slice(0, CREW_SHOWN).map((thread) => (
            <div
              key={scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))}
              className="flex min-w-0 items-center gap-2"
            >
              <span className="min-w-0 flex-1 truncate text-foreground/80" dir="auto">
                {thread.title}
              </span>
              <BotPresenceBadge presence={props.presenceOf(thread)} />
            </div>
          ))}
          {more > 0 ? <span className="text-muted-foreground">{gt`${{ more }} more`}</span> : null}
        </div>
      ) : doing === null && words === "" ? (
        <p className="text-muted-foreground">
          <T>Ready. Open it to give it something to do.</T>
        </p>
      ) : null}
    </div>
  );
}
