import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ThreadRunSummary } from "@t3tools/client-runtime/state/models";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { useGT } from "gt-react";
import { ArrowUpIcon, MicIcon, MicOffIcon, RepeatIcon, SquareIcon, XIcon } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from "react";

import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { shortcutLabelForCommand } from "~/keybindings";
import { getDocumentActivity, subscribeDocumentActivity } from "~/lib/documentActivity";
import { isDesktopAppFocused, subscribeDesktopAppFocus } from "~/lib/desktopAppFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  holdSpokenReplies,
  pauseSpeaking,
  reportSpeechFailure,
  resumeSpeaking,
  speak,
} from "~/speech/spokenReplies";
import { useEnvironmentSpeechInput } from "~/speech/useEnvironmentSpeechInput";
import { unlockNotificationAudio } from "~/threadNotifications";
import { BotAvatar } from "../sidebar/BotAvatar";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerDictationLevel } from "./ComposerSpeechButton";
import { VoiceInputSetup } from "./VoiceInputSetup";
import { VoiceLevelLine } from "./VoiceLevelLine";

const SPEECH_LEVEL = 0.08;
const END_OF_TURN_MS = 700;
const UNCONFIRMED_END_OF_TURN_MS = 950;
const INTERRUPT_MS = 160;
// Matches the dictation shortcut: a press held this long ends the recording on release.
const HOLD_MS = 300;
const LEVEL_HISTORY = 512;

export interface BotVoiceControls {
  readonly toggleMicrophone: () => boolean;
  readonly stopResponse: () => boolean;
}

const emptyUtterance = () => ({
  firstHeardAt: null as number | null,
  lastHeardAt: null as number | null,
  speaking: false,
});

function isViewingWindow(view: Window) {
  const { visible, focused } = getDocumentActivity(view);
  return visible && focused && isDesktopAppFocused();
}

function isFinished(run: ThreadRunSummary | null) {
  return run?.completedAt != null;
}

function createLevelFeed() {
  const history = new Float32Array(LEVEL_HISTORY);
  const listeners = new Set<() => void>();
  return {
    history,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    push: (level: number) => {
      history.copyWithin(0, 1);
      history[LEVEL_HISTORY - 1] = level;
      for (const listener of listeners) listener();
    },
  };
}

/**
 * A spoken conversation with a Bot in place of its composer: it listens and shows your words as
 * you speak, sends them after a pause, then reads the Bot's reply aloud and listens again.
 */
export function BotVoicePanel({
  threadRef,
  avatarSeed,
  latestRun,
  activeRunId,
  canSpeak,
  controlsRef,
  keybindings,
  onSend,
  onInterrupt,
  onExit,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly avatarSeed: string;
  readonly latestRun: ThreadRunSummary | null;
  readonly activeRunId: RunId | null;
  readonly canSpeak: boolean;
  readonly controlsRef: { current: BotVoiceControls | null };
  readonly keybindings: ResolvedKeybindingsConfig;
  readonly onSend: (text: string) => void;
  readonly onInterrupt: (runId: RunId) => Promise<boolean>;
  readonly onExit: () => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const viewing = useSyncExternalStore(
    (listener) => {
      const unsubscribeDocument = subscribeDocumentActivity(listener, view);
      const unsubscribeDesktop = subscribeDesktopAppFocus(listener);
      return () => {
        unsubscribeDocument();
        unsubscribeDesktop();
      };
    },
    () => isViewingWindow(view),
    () => false,
  );
  const threadKey = scopedThreadKey(threadRef);
  const ownerKey = `bot-voice:${threadKey}`;
  const [micEnabled, setMicEnabled] = useState(false);
  const [seenRunId, setSeenRunId] = useState(
    isFinished(latestRun) ? (latestRun?.runId ?? null) : null,
  );
  const [replyRunId, setReplyRunId] = useState<RunId | null>(null);
  const [interruptedRunId, setInterruptedRunId] = useState<RunId | null>(null);
  const [floatingReply, setFloatingReply] = useState(false);
  const [replyLevels] = useState(createLevelFeed);
  const playback = useRef(false);
  const turn = useRef(emptyUtterance());
  const attemptedMic = useRef(false);
  const releasePress = useRef<(() => void) | null>(null);
  const continuous = useClientSettings((settings) => settings.botVoiceContinuous);
  const pressMode = useClientSettings((settings) => settings.voiceShortcutMode);
  const recordingAllowed = canSpeak && (micEnabled || !continuous) && viewing && !floatingReply;

  const send = (text: string) => {
    if (!text.trim() || !canSpeak) return resumeSpeaking();
    // The reply held while they spoke is superseded by what they said.
    setReplyRunId(null);
    setFloatingReply(false);
    onSend(text);
  };
  const speech = useEnvironmentSpeechInput({
    environmentId: threadRef.environmentId,
    ownerKey,
    presented: true,
    readsLevel: true,
    keepReplyPlayback: true,
    readDraft: () => ({ text: "", selection: { start: 0, end: 0 } }),
    commitDraft: send,
  });
  const { start, cancel, stop, level, preview, bindRecording } = speech;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases this exact capture when the panel is removed by shortcuts or navigation
  useEffect(() => bindRecording().cancel, [bindRecording]);
  const speechPhase = speech.state.phase;
  const recording = speechPhase === "recording";
  const midSentence = Boolean(preview?.committed || preview?.tentative);

  const startMicrophone = () => {
    attemptedMic.current = true;
    turn.current = emptyUtterance();
    void start();
  };
  const toggleMicrophone = () => {
    if (!canSpeak || !viewing) return false;
    if (micEnabled && (speech.blocksSubmission || speech.setup.open)) {
      setMicEnabled(false);
      attemptedMic.current = false;
      cancel();
      return true;
    }
    if (!speech.available || floatingReply) return false;
    unlockNotificationAudio();
    setMicEnabled(true);
    startMicrophone();
    return true;
  };
  // Manual mode: a tap starts or stops (and sends) a recording; a hold records until release,
  // following the dictation shortcut setting. Returns the release, or null when nothing started.
  const pressMicrophone = () => {
    if (!canSpeak || !viewing || !speech.available) return null;
    if (recording) {
      void stop();
      return null;
    }
    if (speechPhase !== "idle" && speechPhase !== "error") return null;
    unlockNotificationAudio();
    if (playback.current) pauseSpeaking();
    attemptedMic.current = true;
    // A deliberate press holds the floor, so a reply ending meanwhile keeps this recording.
    turn.current = { ...emptyUtterance(), speaking: true };
    const startedAt = performance.now();
    const starting = start();
    const capture = bindRecording();
    return () => {
      const held = performance.now() - startedAt >= HOLD_MS;
      if (pressMode === "hold" || (pressMode === "auto" && held))
        void starting.then(() => capture.stop());
    };
  };
  const pressMicrophoneKey = () => {
    if (!canSpeak || !viewing) return false;
    const release = pressMicrophone();
    if (release === null) return true;
    // macOS can drop the letter's keyup while Command is held, so any key or blur releases.
    const end = () => {
      view.removeEventListener("keyup", end, true);
      view.removeEventListener("blur", end);
      release();
    };
    view.addEventListener("keyup", end, true);
    view.addEventListener("blur", end);
    return true;
  };
  const setContinuous = (next: boolean) => {
    attemptedMic.current = false;
    turn.current = emptyUtterance();
    cancel();
    resumeSpeaking();
    setMicEnabled(next);
    void updateClientSettings({ botVoiceContinuous: next });
  };
  const stopResponse = () => {
    if (replyRunId !== null) {
      if (playback.current && attemptedMic.current && !turn.current.speaking) {
        attemptedMic.current = false;
        turn.current = emptyUtterance();
        cancel();
      }
      setReplyRunId(null);
      setFloatingReply(false);
      return true;
    }
    if (activeRunId === null || interruptedRunId === activeRunId) return false;
    setInterruptedRunId(activeRunId);
    void onInterrupt(activeRunId).then((interrupted) => {
      if (!interrupted)
        setInterruptedRunId((current) => (current === activeRunId ? null : current));
    });
    return true;
  };
  useImperativeHandle(controlsRef, () => ({
    toggleMicrophone: continuous ? toggleMicrophone : pressMicrophoneKey,
    stopResponse,
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- manages mic capture across focus and finished utterances without retrying a setup or permission failure
  useEffect(() => {
    if (!recordingAllowed) {
      if (attemptedMic.current) {
        attemptedMic.current = false;
        turn.current = emptyUtterance();
        cancel();
      }
      return;
    }
    if (continuous && !attemptedMic.current && speech.available && speechPhase === "idle") {
      attemptedMic.current = true;
      turn.current = emptyUtterance();
      void start();
    }
  }, [cancel, continuous, recordingAllowed, speech.available, speechPhase, start]);

  const speaking = replyRunId !== null;
  const generating = activeRunId !== null && activeRunId !== interruptedRunId;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mic level drives interruption and end of utterance, including when batch transcription has no preview
  useEffect(() => {
    if (!continuous || !recording || !recordingAllowed) return;
    if (playback.current && !speech.echoCancelled) return;
    const now = performance.now();
    const current = turn.current;
    const replyLevel = replyLevels.history[LEVEL_HISTORY - 1] ?? 0;
    // Chromium cancels speaker echo before metering. During playback also require sustained input
    // above the remaining echo so a short leak from a loud syllable can't take the floor.
    const threshold = playback.current ? Math.max(0.14, replyLevel * 0.55) : SPEECH_LEVEL;
    if (level > threshold) {
      current.firstHeardAt = current.firstHeardAt ?? now;
      current.lastHeardAt = now;
      // Talking over the bot holds its reply and leaves its turn running: what they say steers it.
      if (!current.speaking && now - current.firstHeardAt >= INTERRUPT_MS) current.speaking = true;
      // Also catches a reply whose audio only started once they were already talking.
      if (current.speaking && playback.current) pauseSpeaking();
      return;
    }
    current.firstHeardAt = null;
    if (current.lastHeardAt === null || (!current.speaking && (speaking || generating))) return;
    const pause =
      preview?.committed.trim() && !preview.tentative.trim()
        ? END_OF_TURN_MS
        : UNCONFIRMED_END_OF_TURN_MS;
    const timer = view.setTimeout(
      () => {
        turn.current = emptyUtterance();
        attemptedMic.current = false;
        void stop();
      },
      Math.max(0, pause - (now - current.lastHeardAt)),
    );
    return () => view.clearTimeout(timer);
  });

  // A capture that failed lets the held reply finish; one that held no words also keeps listening.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- recovers the capture loop from a transient no-speech result instead of stopping on it
  useEffect(() => {
    if (speechPhase !== "error") return;
    resumeSpeaking();
    if (speech.state.errorCode !== "no-speech") return;
    turn.current = emptyUtterance();
    attemptedMic.current = false;
    cancel();
  }, [cancel, speech.state.errorCode, speechPhase]);

  if (latestRun !== null && latestRun.runId !== seenRunId && isFinished(latestRun)) {
    setSeenRunId(latestRun.runId);
    if (latestRun.status === "completed" && latestRun.runId !== interruptedRunId && !midSentence) {
      setReplyRunId(latestRun.runId);
      setFloatingReply(!viewing && window.desktopBridge?.playVoiceReply !== undefined);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- plays the completed reply locally, or in the desktop overlay when the bot window is out of focus
  useEffect(() => {
    if (replyRunId === null) return;
    const request = new AbortController();
    const audio = speak(
      threadRef.environmentId,
      { threadId: threadRef.threadId, runId: replyRunId },
      {
        signal: request.signal,
        isForeground: () => isViewingWindow(view),
        onLevel: replyLevels.push,
        onPlayback: (destination) => {
          playback.current = destination === "inline";
          setFloatingReply(destination === "floating");
        },
      },
    );
    void audio
      .catch((error) => {
        if (!request.signal.aborted) return reportSpeechFailure(error);
      })
      .then(() => {
        if (request.signal.aborted) return;
        if (playback.current && attemptedMic.current && !turn.current.speaking) {
          attemptedMic.current = false;
          turn.current = emptyUtterance();
          cancel();
        }
        playback.current = false;
        setFloatingReply(false);
        setReplyRunId(null);
      });
    return () => {
      playback.current = false;
      request.abort();
    };
  }, [cancel, replyLevels, replyRunId, threadRef.environmentId, threadRef.threadId, view]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns this bot's playback while the voice panel is mounted
  useEffect(
    () => holdSpokenReplies(threadRef.environmentId, threadRef.threadId),
    [threadRef.environmentId, threadRef.threadId],
  );

  const microphoneLabel =
    micEnabled && (speech.blocksSubmission || speech.setup.open)
      ? gt`Turn microphone off`
      : gt`Start talking`;
  const stopLabel = speaking ? gt`Skip` : gt`Stop response`;
  const status = speaking
    ? gt`Speaking`
    : generating || speechPhase === "transcribing"
      ? gt`Thinking…`
      : speechPhase === "error"
        ? (speech.state.error ?? gt`Voice input stopped.`)
        : speechPhase === "preparing"
          ? gt`Starting microphone…`
          : recording
            ? continuous
              ? gt`Listening`
              : gt`Recording`
            : continuous
              ? gt`Tap the mic to talk`
              : gt`Hold or tap the mic to talk`;
  const manualMicLabel = recording ? gt`Stop and send` : gt`Hold or tap to talk`;
  // A held reply gives way to the mic meter while they record over it.
  const showReplyLevel = speaking && (continuous || !recording);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape discards a manual recording before the window's own Escape shortcuts see it
  useEffect(() => {
    if (continuous || !recording) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
      resumeSpeaking();
    };
    view.addEventListener("keydown", onKeyDown, true);
    return () => view.removeEventListener("keydown", onKeyDown, true);
  }, [cancel, continuous, recording, view]);

  return (
    <div
      role="region"
      aria-label={gt`Voice conversation`}
      className="flex flex-col items-center gap-2 pb-1"
    >
      {preview && midSentence && !speaking ? (
        <p className="chat-bubble chat-bubble-sent chat-bubble-tail me-2 max-w-[80%] self-end text-sm">
          {preview.committed}
          <span className="opacity-70">{preview.tentative}</span>
        </p>
      ) : null}
      <div className="flex h-9 items-center gap-2 rounded-full border bg-popover ps-1 pe-1 shadow-xs">
        <BotAvatar seed={avatarSeed} className="size-7" />
        {showReplyLevel ? (
          <VoiceLevelLine
            subscribe={replyLevels.subscribe}
            history={replyLevels.history}
            fadeEdges
            className="h-5 w-40 shrink-0 text-foreground"
          />
        ) : recording ? (
          <ComposerDictationLevel ownerKey={ownerKey} live size="pill" />
        ) : null}
        <span
          role="status"
          className={
            showReplyLevel || recording
              ? "sr-only"
              : "max-w-56 truncate px-1 text-xs text-muted-foreground"
          }
        >
          {status}
        </span>
        {speaking || generating ? (
          <SharedTooltipTrigger
            label={
              <>
                {stopLabel} {shortcutLabelForCommand(keybindings, "bot.voice.stop")}
              </>
            }
            render={
              <Button
                variant="ghost"
                size="icon-xs-pill"
                aria-label={stopLabel}
                onClick={() => stopResponse()}
              />
            }
          >
            <SquareIcon className="fill-current" />
          </SharedTooltipTrigger>
        ) : null}
        {continuous && recording && !speaking && !generating ? (
          <Button
            size="icon-xs-pill"
            aria-label={gt`Send now`}
            onClick={() => {
              attemptedMic.current = false;
              void stop();
            }}
          >
            <ArrowUpIcon />
          </Button>
        ) : null}
        {continuous ? (
          <SharedTooltipTrigger
            label={
              <>
                {microphoneLabel} {shortcutLabelForCommand(keybindings, "bot.voice.microphone")}
              </>
            }
            render={
              <Button
                variant="ghost"
                size="icon-xs-pill"
                aria-label={microphoneLabel}
                aria-pressed={micEnabled && speech.blocksSubmission}
                disabled={!canSpeak || floatingReply || !speech.available}
                onClick={toggleMicrophone}
              />
            }
          >
            {micEnabled && speech.blocksSubmission ? <MicOffIcon /> : <MicIcon />}
          </SharedTooltipTrigger>
        ) : (
          <SharedTooltipTrigger
            label={
              <>
                {manualMicLabel} {shortcutLabelForCommand(keybindings, "bot.voice.microphone")}
                {recording ? <> · {gt`Esc to discard`}</> : null}
              </>
            }
            render={
              <Button
                variant={recording ? "destructive" : "ghost"}
                size="icon-xs-pill"
                aria-label={manualMicLabel}
                aria-pressed={recording}
                disabled={!canSpeak || floatingReply || !speech.available}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  releasePress.current = pressMicrophone();
                }}
                onPointerUp={() => {
                  releasePress.current?.();
                  releasePress.current = null;
                }}
                onPointerCancel={() => {
                  releasePress.current?.();
                  releasePress.current = null;
                }}
                // Keyboard activation (Enter or Space) has no pointer: treat it as a tap.
                onClick={(event) => {
                  if (event.detail === 0) pressMicrophone();
                }}
              />
            }
          >
            <MicIcon />
          </SharedTooltipTrigger>
        )}
        <SharedTooltipTrigger
          label={continuous ? gt`Continuous listening: on` : gt`Continuous listening: off`}
          render={
            <Button
              variant={continuous ? "ghost" : "ghost-muted"}
              size="icon-xs-pill"
              aria-label={gt`Continuous listening`}
              aria-pressed={continuous}
              disabled={!canSpeak}
              onClick={() => setContinuous(!continuous)}
            />
          }
        >
          <RepeatIcon />
        </SharedTooltipTrigger>
        <Button
          variant="ghost"
          size="icon-xs-pill"
          aria-label={gt`End voice conversation`}
          onClick={() => {
            cancel();
            onExit();
          }}
        >
          <XIcon />
        </Button>
      </div>
      <VoiceInputSetup
        environmentId={speech.transcriptionEnvironmentId}
        open={speech.setup.open}
        step={speech.setup.step}
        status={speech.status}
        model={speech.setup.model}
        language={speech.setup.language}
        downloading={speech.setup.downloading}
        error={speech.setup.error}
        onOpenChange={speech.setup.setOpen}
        onRetryCatalog={speech.setup.retryCatalog}
        onDownload={() => void speech.setup.download()}
        onCancelDownload={() => void speech.setup.cancelDownload()}
        onStartRecording={() => void speech.setup.startRecording()}
      />
    </div>
  );
}
