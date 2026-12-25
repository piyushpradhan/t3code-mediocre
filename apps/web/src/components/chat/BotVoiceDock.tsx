import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { botAvatarSeed } from "@t3tools/contracts/threadTags";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { type RunId } from "@t3tools/contracts/baseSchemas";
import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { newMessageId } from "~/lib/utils";
import {
  botVoiceControls,
  closeBotVoice,
  useBotVoiceSession,
  useBotVoiceSlot,
} from "~/speech/botVoiceSession";
import { useThreadShell } from "~/state/entities";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { BotVoicePanel } from "./BotVoicePanel";

/**
 * Hosts the open Bot voice conversation for the whole app. It sits in the Bot's composer slot
 * while that thread is shown and floats in the corner elsewhere, without remounting.
 */
export function BotVoiceDock({ hidden }: { readonly hidden: boolean }) {
  const threadRef = useBotVoiceSession();
  const slot = useBotVoiceSlot();
  const [host] = useState(() => document.createElement("div"));
  const [floating, setFloating] = useState<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the panel's DOM node between the Bot's composer slot and the floating corner
  useLayoutEffect(() => {
    const parent = slot ?? floating;
    if (parent && host.parentElement !== parent) parent.append(host);
  }, [floating, host, slot]);
  return (
    <>
      <div
        ref={setFloating}
        className={
          slot !== null || threadRef === null || hidden
            ? "hidden"
            : "pointer-events-auto fixed top-14 left-1/2 z-40 -translate-x-1/2"
        }
      />
      {threadRef
        ? createPortal(
            <BotVoiceSession key={scopedThreadKey(threadRef)} threadRef={threadRef} />,
            host,
          )
        : null}
    </>
  );
}

function BotVoiceSession({
  threadRef,
}: {
  readonly threadRef: NonNullable<ReturnType<typeof useBotVoiceSession>>;
}) {
  const shell = useThreadShell(threadRef);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  if (shell === null) return null;
  const activeRunId = shell.runtime?.activeRunId ?? null;
  return (
    <BotVoicePanel
      threadRef={threadRef}
      avatarSeed={botAvatarSeed(shell)}
      latestRun={shell.latestRun}
      activeRunId={activeRunId}
      canSpeak={canOperate && shell.archivedAt === null}
      controlsRef={botVoiceControls}
      keybindings={keybindings}
      onSend={(text) =>
        void startTurn({
          environmentId: threadRef.environmentId,
          input: {
            threadId: threadRef.threadId,
            message: { messageId: newMessageId(), role: "user", text, attachments: [] },
            runtimeMode: shell.runtimeMode,
            interactionMode: shell.interactionMode,
            // Steers a running turn; with none left (it finished meanwhile) it starts a follow-up.
            dispatchMode: "steer",
          },
        })
      }
      onInterrupt={async (runId: RunId) =>
        (
          await interruptTurn({
            environmentId: threadRef.environmentId,
            input: { threadId: threadRef.threadId, runId },
          })
        )._tag === "Success"
      }
      onExit={closeBotVoice}
    />
  );
}
