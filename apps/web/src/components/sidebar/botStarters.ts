import type { ProjectIconColor } from "@t3tools/contracts/project";
import { msg, type Msg } from "gt-react";

/** A Bot that is ready to create: the dialog fills these in, and the user can change them. */
export interface BotStarter {
  readonly id: string;
  readonly label: string | Msg;
  readonly name: string;
  readonly face: string;
  readonly color: ProjectIconColor;
  /** Sent to the Bot as its first message, so it stays in English. */
  readonly job: string;
}

export const BOT_STARTERS: ReadonlyArray<BotStarter> = [
  {
    id: "chief",
    label: msg("Chief of staff"),
    name: "Chief",
    face: "compass",
    color: "indigo",
    job: "Be my one point of contact. When I ask for something, route it to the thread that owns it, follow up until it is done, and bring me the result. Only bring me decisions that need me. Every weekday at 9 AM, tell me in a few lines what got done, what is running and what needs my answer.",
  },
  {
    id: "bugs",
    label: msg("Bug fixer"),
    name: "Bugs",
    face: "bug",
    color: "red",
    job: "Own the bugs I report. Reproduce each one first, then fix it in its own thread with a test that fails without the fix. Keep a list of open bugs, worst first.",
  },
  {
    id: "review",
    label: msg("Reviewer"),
    name: "Review",
    face: "cat",
    color: "violet",
    job: "Review the open pull requests in my projects. Look for real bugs, missing tests and risky changes, not style. Tell me which are good to merge and what is wrong with the rest. Do not merge or comment on GitHub unless I ask. Check for new ones every weekday at 10 AM.",
  },
  {
    id: "changelog",
    label: msg({ context: "a bot that writes release notes" })`Changelog`,
    name: "Changelog",
    face: "megaphone",
    color: "orange",
    job: "Keep track of what ships in my projects and write it up for the people who use them: short, plain, what they can do now that they could not before. Show me drafts and publish nothing unless I ask. Draft one every Friday at 3 PM.",
  },
];

/** The Bot's first message: its job, and the one-time setup the job may need. */
export const botJobMessage = (job: string) =>
  [
    "Your standing job:",
    job.trim(),
    "",
    "If the job includes a schedule, set it up now with schedule_task and bindToCurrentThread. Then introduce yourself in one or two sentences and wait for me.",
  ].join("\n");
