import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  getEnvironmentSpokenReply,
  synthesizeEnvironmentSpeech,
} from "@t3tools/client-runtime/voice-input";
import { type EnvironmentId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type EnvironmentSpeechSynthesisRequest,
  SpokenReplyError,
} from "@t3tools/contracts/speech";
import * as Schema from "effect/Schema";
import { getMessages, msg } from "gt-react";

import { botAvatarPng } from "../components/sidebar/BotAvatar";
import { toastManager } from "../components/ui/toast";
import { botAvatarSeed, isBotThread } from "@t3tools/contracts/threadTags";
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
  resumeSpeaking();
  void window.desktopBridge?.stopVoiceReply?.().catch(() => undefined);
}

// Held apart from unlockedAudioContext, which reports a suspended context as locked.
let paused: AudioContext | undefined;

/** Holds the reply playing in the app while the user talks over it. */
export function pauseSpeaking() {
  const context = unlockedAudioContext();
  if (!playing || !context) return;
  paused = context;
  void context.suspend().catch(() => undefined);
}

/** Continues a held reply; a stopped one ends as it resumes. */
export function resumeSpeaking() {
  void paused?.resume().catch(() => undefined);
  paused = undefined;
}

// Replies take turns: one that arrives while another plays waits for it instead of cutting it off.
// stopSpeaking (Stop, or talking over a reply) drops the waiting ones too.
let queue: Promise<unknown> = Promise.resolve();

/** A short, quiet tone before each reply: higher for a Bot, lower for a thread it routed to. */
function playSourceCue(context: AudioContext, bot: boolean) {
  const tone = context.createOscillator();
  const gain = context.createGain();
  tone.frequency.value = bot ? 880 : 520;
  gain.gain.setValueAtTime(0.03, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.09);
  tone.connect(gain).connect(context.destination);
  tone.start();
  tone.stop(context.currentTime + 0.09);
  return new Promise<void>((resolve) => tone.addEventListener("ended", () => resolve()));
}

/**
 * Reads text, or a run's reply, aloud through the environment's speech server, replacing whatever
 * is playing. Rejects when the audio cannot be produced or played.
 */
export async function speak(
  environmentId: EnvironmentId,
  request: typeof EnvironmentSpeechSynthesisRequest.Type,
  inApp?: {
    readonly onLevel: (level: number) => void;
    readonly isForeground: () => boolean;
    readonly signal: AbortSignal;
    readonly onPlayback: (destination: "inline" | "floating") => void;
  },
): Promise<void> {
  if (inApp?.signal.aborted) return;
  const mine = generation;
  const superseded = () => mine !== generation || inApp?.signal.aborted === true;
  const desktop = window.desktopBridge;
  if (!desktop?.playVoiceReply && !unlockedAudioContext())
    throw new Error("This browser hasn’t allowed audio yet. Click the page first.");
  const prepared = readPreparedConnection(environmentId);
  const options = inApp ? { signal: inApp.signal } : undefined;
  if (!prepared) throw new Error("The environment isn’t connected.");
  // Fetched apart from the audio so the panel can show what it says.
  const text =
    "threadId" in request
      ? (await runEnvironmentSpeech(getEnvironmentSpokenReply(prepared, request), options)).text
      : request.text;
  if (superseded()) return;
  const audio = await runEnvironmentSpeech(
    synthesizeEnvironmentSpeech(prepared, { text }),
    options,
  );
  if (superseded()) return;
  const shell =
    "threadId" in request ? readThreadShell(scopeThreadRef(environmentId, request.threadId)) : null;
  const bot = shell != null && isBotThread(shell);
  const avatar = bot
    ? await botAvatarPng(botAvatarSeed(shell)).catch(() => null)
    : readVoiceReplyAvatar();
  const turn = queue.then(() => play());
  queue = turn.catch(() => undefined);
  return turn;

  async function play(): Promise<void> {
    if (superseded()) return;
    const title = shell?.title ?? "";
    if ("threadId" in request)
      lastReply = { environmentId, threadId: request.threadId, at: Date.now() };
    const nativeFocused = inApp
      ? await desktop?.isAppFocused?.().catch(() => undefined)
      : undefined;
    if (superseded()) return;
    const context = unlockedAudioContext();
    if (context) await playSourceCue(context, bot);
    if (superseded()) return;
    const floating =
      inApp?.isForeground() && nativeFocused !== false && context
        ? undefined
        : desktop?.playVoiceReply;
    if (floating) {
      const stop = () => {
        if (mine === generation) stopSpeaking();
      };
      inApp?.signal.addEventListener("abort", stop, { once: true });
      inApp?.onPlayback("floating");
      return floating({ audio, avatar, text, title }).finally(() =>
        inApp?.signal.removeEventListener("abort", stop),
      );
    }
    if (!context) throw new Error("This browser hasn’t allowed audio yet. Click the page first.");
    const buffer = await context.decodeAudioData(audio.slice().buffer);
    if (superseded()) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (inApp) {
      inApp.onPlayback("inline");
      return playWithLevels(context, source, inApp.onLevel, inApp.signal);
    }
    source.connect(context.destination);
    const m = await getMessages();
    if (superseded()) return;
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
    return new Promise<void>((resolve) => {
      source.addEventListener("ended", () => resolve());
      source.start();
    });
  }
}

function playWithLevels(
  context: AudioContext,
  source: AudioBufferSourceNode,
  onLevel: (level: number) => void,
  signal: AbortSignal,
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
    const stop = () => {
      if (playing === source) stopSpeaking();
    };
    signal.addEventListener("abort", stop, { once: true });
    source.addEventListener("ended", () => {
      signal.removeEventListener("abort", stop);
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
