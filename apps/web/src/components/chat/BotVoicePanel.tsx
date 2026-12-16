import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ThreadRunSummary } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ArrowUpIcon, MicIcon, SquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import {
  reportSpeechFailure,
  holdSpokenReplies,
  speak,
  stopSpeaking,
} from "~/speech/spokenReplies";
import { useEnvironmentSpeechInput } from "~/speech/useEnvironmentSpeechInput";
import { requestVoiceAutoSend } from "~/speech/voiceAssistant.logic";
import { BotAvatar } from "../sidebar/BotAvatar";
import { Button } from "../ui/button";
import { ComposerDictationLevel } from "./ComposerSpeechButton";
import { VoiceInputSetup } from "./VoiceInputSetup";
import { VoiceLevelLine } from "./VoiceLevelLine";

// ponytail: fixed level thresholds on the RMS×4 meter; make them a setting if rooms vary too much.
const SPEECH_LEVEL = 0.08;
const END_OF_TURN_MS = 1300;
const LEVEL_HISTORY = 512;

type Phase = "listening" | "thinking" | "speaking";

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
  onExit,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly avatarSeed: string;
  readonly latestRun: ThreadRunSummary | null;
  readonly onExit: () => void;
}) {
  const gt = useGT();
  const threadKey = scopedThreadKey(threadRef);
  const ownerKey = `bot-voice:${threadKey}`;
  const [phase, setPhase] = useState<Phase>("listening");
  // Runs that ended before the conversation opened stay silent.
  const [answeredRunId, setAnsweredRunId] = useState(latestRun?.runId ?? null);
  const [replyLevels] = useState(createLevelFeed);
  const turn = useRef({ heard: false, lastHeardAt: 0 });

  const send = (text: string) => {
    if (!text.trim()) return;
    const drafts = useComposerDraftStore.getState();
    const typed = drafts.getComposerDraft(threadRef)?.prompt.trim() ?? "";
    drafts.setPrompt(threadRef, typed ? `${typed}\n\n${text}` : text);
    requestVoiceAutoSend(threadKey);
    setPhase("thinking");
  };
  const speech = useEnvironmentSpeechInput({
    environmentId: threadRef.environmentId,
    ownerKey,
    readsLevel: true,
    readDraft: () => ({ text: "", selection: { start: 0, end: 0 } }),
    commitDraft: (text) => send(text),
  });
  const recording = speech.state.phase === "recording";

  // One start per turn: a start that only opens setup, or fails, must not retry in a loop.
  const mic = useRef({ started: false, phase: phase, speechPhase: speech.state.phase });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the microphone open while it is your turn, and closes it while the Bot thinks or speaks
  useEffect(() => {
    const previous = mic.current;
    const turnBegan = phase === "listening" && previous.phase !== "listening";
    const recordingEnded =
      speech.state.phase === "idle" &&
      (previous.speechPhase === "recording" || previous.speechPhase === "transcribing");
    if (turnBegan || recordingEnded) previous.started = false;
    previous.phase = phase;
    previous.speechPhase = speech.state.phase;
    if (phase === "listening" && speech.state.phase === "idle" && speech.available) {
      if (previous.started) return;
      previous.started = true;
      turn.current = { heard: false, lastHeardAt: 0 };
      void speech.start();
    } else if (phase !== "listening" && recording) speech.cancel();
  }, [phase, recording, speech]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ends your turn after a pause in the microphone level
  useEffect(() => {
    if (phase !== "listening" || !recording) return;
    const now = performance.now();
    if (speech.level > SPEECH_LEVEL) turn.current = { heard: true, lastHeardAt: now };
    else if (turn.current.heard && now - turn.current.lastHeardAt > END_OF_TURN_MS) {
      turn.current.heard = false;
      void speech.stop();
    }
  }, [phase, recording, speech]);

  const runId = latestRun?.runId ?? null;
  const runStatus = latestRun?.status;
  const midSentence = Boolean(speech.preview?.committed || speech.preview?.tentative);
  const canAnswer =
    phase === "thinking" ||
    (phase === "listening" && !midSentence && speech.state.phase !== "transcribing");
  const ended =
    runStatus === "completed" ||
    runStatus === "failed" ||
    runStatus === "interrupted" ||
    runStatus === "cancelled";
  if (runId !== null && runId !== answeredRunId && ended && canAnswer) {
    setAnsweredRunId(runId);
    setPhase(runStatus === "completed" ? "speaking" : "listening");
  }
  const speakingRunId = phase === "speaking" ? answeredRunId : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the finished Bot reply aloud through the audio output, then hands the turn back
  useEffect(() => {
    if (speakingRunId === null) return;
    void speak(
      threadRef.environmentId,
      { threadId: threadRef.threadId, runId: speakingRunId },
      { onLevel: replyLevels.push },
    )
      .catch(reportSpeechFailure)
      .then(() => setPhase("listening"));
  }, [replyLevels, speakingRunId, threadRef.environmentId, threadRef.threadId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns this thread's spoken replies while open, and releases the microphone and audio on close
  useEffect(() => {
    const release = holdSpokenReplies(threadRef.environmentId, threadRef.threadId);
    return () => {
      release();
      stopSpeaking();
    };
  }, [threadRef.environmentId, threadRef.threadId]);

  const preview = speech.preview;
  const exit = () => {
    speech.cancel();
    onExit();
  };
  const status =
    phase === "speaking"
      ? gt`Speaking`
      : phase === "thinking" || speech.state.phase === "transcribing"
        ? gt`Thinking…`
        : recording
          ? gt`Listening`
          : speech.state.phase === "error"
            ? (speech.state.error ?? gt`Voice input stopped.`)
            : speech.state.phase === "preparing"
              ? gt`Starting microphone…`
              : gt`Tap the mic to talk`;

  return (
    <div
      role="region"
      aria-label={gt`Voice conversation`}
      className="flex flex-col items-center gap-2 pb-1"
    >
      {preview && midSentence ? (
        <p className="chat-bubble chat-bubble-sent chat-bubble-tail me-2 max-w-[80%] self-end text-sm">
          {preview.committed}
          <span className="opacity-70">{preview.tentative}</span>
        </p>
      ) : null}
      <div className="flex h-9 items-center gap-2 rounded-full border bg-popover ps-1 pe-1 shadow-xs">
        <BotAvatar seed={avatarSeed} className="size-7" />
        {phase === "speaking" ? (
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
            phase === "speaking" || recording
              ? "sr-only"
              : "max-w-56 truncate px-1 text-xs text-muted-foreground"
          }
        >
          {status}
        </span>
        {phase === "speaking" ? (
          <Button variant="ghost" size="icon-xs-pill" aria-label={gt`Skip`} onClick={stopSpeaking}>
            <SquareIcon className="fill-current" />
          </Button>
        ) : recording ? (
          <Button size="icon-xs-pill" aria-label={gt`Send now`} onClick={() => void speech.stop()}>
            <ArrowUpIcon />
          </Button>
        ) : phase === "listening" &&
          (speech.state.phase === "idle" || speech.state.phase === "error") ? (
          <Button
            variant="ghost"
            size="icon-xs-pill"
            aria-label={gt`Start talking`}
            onClick={() => void speech.start()}
          >
            <MicIcon />
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs-pill"
          aria-label={gt`End voice conversation`}
          onClick={exit}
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
