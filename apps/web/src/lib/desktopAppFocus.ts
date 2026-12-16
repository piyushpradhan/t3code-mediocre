const listeners = new Set<() => void>();
let focused = false;
let unsubscribe: (() => void) | undefined;

export function isDesktopAppFocused(): boolean {
  const bridge = typeof window === "undefined" ? undefined : window.desktopBridge;
  return !bridge?.isAppFocused || !bridge.onAppFocusChanged || focused;
}

// On macOS Chromium may keep document focus after another application takes native focus.
export function subscribeDesktopAppFocus(listener: () => void): () => void {
  const bridge = window.desktopBridge;
  if (!bridge?.isAppFocused || !bridge.onAppFocusChanged) return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    let received = false;
    let listening = true;
    const publish = (next: boolean) => {
      received = true;
      if (focused === next) return;
      focused = next;
      for (const notify of listeners) notify();
    };
    const off = bridge.onAppFocusChanged(publish);
    void bridge
      .isAppFocused()
      .then((initial) => {
        if (listening && !received) publish(initial);
      })
      .catch(() => undefined);
    unsubscribe = () => {
      listening = false;
      off();
      focused = false;
    };
  }
  return () => {
    if (!listeners.delete(listener) || listeners.size > 0) return;
    unsubscribe?.();
    unsubscribe = undefined;
  };
}
