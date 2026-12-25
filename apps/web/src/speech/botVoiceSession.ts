import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useSyncExternalStore } from "react";

import type { BotVoiceControls } from "~/components/chat/BotVoicePanel";

/**
 * The one Bot voice conversation, kept across navigation until the user closes it. Opening a
 * Bot starts its conversation unless the user closed it during this session.
 */
let active: ScopedThreadRef | null = null;
const closed = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export const botVoiceControls: { current: BotVoiceControls | null } = { current: null };

export function openBotVoice(threadRef: ScopedThreadRef) {
  closed.delete(scopedThreadKey(threadRef));
  if (active !== null && scopedThreadKey(active) === scopedThreadKey(threadRef)) return;
  active = threadRef;
  emit();
}

/** Starts a Bot's conversation on arrival, unless the user closed it there. */
export function arriveAtBot(threadRef: ScopedThreadRef) {
  if (!closed.has(scopedThreadKey(threadRef))) openBotVoice(threadRef);
}

export function closeBotVoice() {
  if (active === null) return;
  closed.add(scopedThreadKey(active));
  active = null;
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useBotVoiceSession = () =>
  useSyncExternalStore(
    subscribe,
    () => active,
    () => null,
  );

// The panel renders into one stable node that moves into the Bot's composer slot while its
// thread is on screen, and floats otherwise, so moving between threads never restarts it.
let slot: HTMLElement | null = null;
const slotListeners = new Set<() => void>();
export function setBotVoiceSlot(element: HTMLElement | null) {
  slot = element;
  for (const listener of slotListeners) listener();
}
export const useBotVoiceSlot = () =>
  useSyncExternalStore(
    (listener) => {
      slotListeners.add(listener);
      return () => void slotListeners.delete(listener);
    },
    () => slot,
    () => null,
  );
