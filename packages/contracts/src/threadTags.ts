import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Tags match by exact spelling and case after trimming. */
export const ThreadTag = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.makeFilter((value) =>
    /[\p{Cc}]/u.test(value) ? "A thread tag must be a single line of text." : true,
  ),
);
export type ThreadTag = typeof ThreadTag.Type;

/** Tags read back from storage or a peer. Lenient so a later tag rule never fails a whole thread. */
export const StoredThreadTags = Schema.Array(Schema.String).pipe(
  Schema.catchDecoding(() => Effect.succeedSome([])),
);

/** Marks a thread as a Bot: a standing conversation that routes work to other threads. */
export const BOT_THREAD_TAG = "t3-bot";

export const isBotThread = (thread: { readonly tags?: ReadonlyArray<string> | undefined }) =>
  thread.tags?.includes(BOT_THREAD_TAG) === true;

/** A Bot's chosen avatar, as a tag so every device shows the same face. */
export const BOT_AVATAR_TAG_PREFIX = "t3-bot-avatar:";

export const botAvatarTag = (thread: { readonly tags?: ReadonlyArray<string> | undefined }) =>
  thread.tags?.find((tag) => tag.startsWith(BOT_AVATAR_TAG_PREFIX));

/** The seed a Bot's generated avatar is drawn from: its chosen one, else its id. */
export const botAvatarSeed = (thread: {
  readonly id: string;
  readonly tags?: ReadonlyArray<string> | undefined;
}) => botAvatarTag(thread)?.slice(BOT_AVATAR_TAG_PREFIX.length) || thread.id;

/** Marks a thread a Bot routed work to, with the Bot's thread id, so it shows under that Bot. */
export const BOT_CREW_TAG_PREFIX = "t3-bot-crew:";

export const botCrewTag = (botThreadId: string) => `${BOT_CREW_TAG_PREFIX}${botThreadId}`;

/** The Bot a thread works for, if any. */
export const botCrewOf = (thread: { readonly tags?: ReadonlyArray<string> | undefined }) =>
  thread.tags
    ?.find((tag) => tag.startsWith(BOT_CREW_TAG_PREFIX))
    ?.slice(BOT_CREW_TAG_PREFIX.length);
