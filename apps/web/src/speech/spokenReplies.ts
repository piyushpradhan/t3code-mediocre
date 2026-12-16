import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  getEnvironmentSpokenReply,
  synthesizeEnvironmentSpeech,
} from "@t3tools/client-runtime/voice-input";
import {
  type EnvironmentId,
  type ThreadId,
  type EnvironmentSpeechSynthesisRequest,
  SpokenReplyError,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { readThreadShell } from "../state/entities";
import { readPreparedConnection } from "../state/session";
import { unlockedAudioContext } from "../threadNotifications";
import { runEnvironmentSpeech } from "./runEnvironmentSpeech";
import { readVoiceReplyAvatar } from "./voiceReplyAvatar";

const isSynthesisError = Schema.is(SpokenReplyError);
let playing: AudioBufferSourceNode | undefined;
let lastReply: { environmentId: EnvironmentId; threadId: ThreadId; at: number } | undefined;
const REPLY_WINDOW_MS = 60_000;

/**
 * The thread whose reply was read aloud within `maxAgeMs`, which the reply shortcut answers. The
 * desktop panel decides itself while it shows the reply, so it asks without a limit.
 */
export function recentSpokenReply(maxAgeMs = REPLY_WINDOW_MS) {
  return lastReply && Date.now() - lastReply.at <= maxAgeMs ? lastReply : undefined;
}
// Bumped by every stop, so audio that arrives for a superseded request is dropped.
let generation = 0;

// Threads whose replies an open voice conversation speaks itself, so completion notices stay quiet.
const conversations = new Set<string>();
const conversationKey = (environmentId: EnvironmentId, threadId: ThreadId) =>
  `${environmentId}\0${threadId}`;

export function holdSpokenReplies(environmentId: EnvironmentId, threadId: ThreadId) {
  const key = conversationKey(environmentId, threadId);
  conversations.add(key);
  return () => void conversations.delete(key);
}

export const spokenRepliesHeld = (environmentId: EnvironmentId, threadId: ThreadId) =>
  conversations.has(conversationKey(environmentId, threadId));

export function stopSpeaking() {
  generation += 1;
  playing?.stop();
  playing = undefined;
  void window.desktopBridge?.stopVoiceReply?.().catch(() => undefined);
}

/**
 * Reads text, or a run's reply, aloud through the environment's speech server, replacing whatever
 * is playing. Rejects when the audio cannot be produced or played.
 */
export async function speak(
  environmentId: EnvironmentId,
  request: typeof EnvironmentSpeechSynthesisRequest.Type,
  /** Plays in this window instead of the desktop panel or a toast, reporting levels until it ends. */
  inApp?: { readonly onLevel: (level: number) => void },
): Promise<void> {
  stopSpeaking();
  const mine = generation;
  const floating = inApp ? undefined : window.desktopBridge?.playVoiceReply;
  const context = floating ? null : unlockedAudioContext();
  const prepared = readPreparedConnection(environmentId);
  if (!floating && !context)
    throw new Error("This browser hasn’t allowed audio yet. Click the page first.");
  if (!prepared) throw new Error("The environment isn’t connected.");
  // Fetched apart from the audio so the panel can show what it says.
  const text =
    "threadId" in request
      ? (await runEnvironmentSpeech(getEnvironmentSpokenReply(prepared, request))).text
      : request.text;
  if (mine !== generation) return;
  const audio = await runEnvironmentSpeech(synthesizeEnvironmentSpeech(prepared, { text }));
  if (mine !== generation) return;
  const title =
    "threadId" in request
      ? (readThreadShell(scopeThreadRef(environmentId, request.threadId))?.title ?? "")
      : "";
  if ("threadId" in request)
    lastReply = { environmentId, threadId: request.threadId, at: Date.now() };
  if (floating) return floating({ audio, avatar: readVoiceReplyAvatar(), text, title });
  if (!context) return;
  const buffer = await context.decodeAudioData(audio.slice().buffer);
  if (mine !== generation) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  if (inApp) return playWithLevels(context, source, inApp.onLevel);
  source.connect(context.destination);
  const m = await getMessages();
  if (mine !== generation) return;
  const toastId = toastManager.add({
    type: "info",
    title: m(msg("Reading reply aloud")),
    description: text,
    timeout: 0,
    actionProps: {
      children: m(msg({ context: "verb, stops audio playback" })`Stop`),
      onClick: stopSpeaking,
    },
    data: { hideCopyButton: true },
  });
  source.addEventListener("ended", () => {
    toastManager.close(toastId);
    if (playing === source) playing = undefined;
  });
  playing = source;
  source.start();
}

function playWithLevels(
  context: AudioContext,
  source: AudioBufferSourceNode,
  onLevel: (level: number) => void,
) {
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser).connect(context.destination);
  const samples = new Float32Array(analyser.fftSize);
  // Runs only while this reply plays; same scale as the microphone meter (RMS × 4).
  const measure = () => {
    if (playing !== source) return;
    analyser.getFloatTimeDomainData(samples);
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    onLevel(Math.min(1, Math.sqrt(energy / samples.length) * 4));
    requestAnimationFrame(measure);
  };
  playing = source;
  return new Promise<void>((resolve) => {
    source.addEventListener("ended", () => {
      if (playing === source) playing = undefined;
      onLevel(0);
      resolve();
    });
    source.start();
    requestAnimationFrame(measure);
  });
}

/** A reply with nothing to say stays silent; every other failure is shown. */
export async function reportSpeechFailure(error: unknown) {
  if (isSynthesisError(error) && error.reason === "nothing-to-say") return;
  const m = await getMessages();
  toastManager.add({
    type: "error",
    title: m(msg("Couldn’t read the reply aloud")),
    description:
      error instanceof Error ? error.message : m(msg("The speech server didn’t respond.")),
  });
}
