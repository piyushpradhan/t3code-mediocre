import { expect, it } from "vite-plus/test";

import { panelWindowOptions } from "./voiceReply.ts";

it.each(["darwin", "win32", "linux"] as const)(
  "keeps the voice panel from activating %s, in the bottom right corner",
  (platform) => {
    const options = panelWindowOptions(platform, { x: 0, y: 0, width: 1200, height: 800 });
    expect(options).toMatchObject({
      focusable: false,
      show: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      x: 1200 - 340 - 16,
      y: 800 - 64 - 16,
    });
    expect(options.type).toBe(platform === "darwin" ? "panel" : undefined);
  },
);
