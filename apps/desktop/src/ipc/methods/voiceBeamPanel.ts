import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { VoiceBeam } from "voice-glow";

declare global {
  interface Window {
    mountVoiceBeam(host: HTMLElement, level: () => number): void;
  }
}

// Speech sits near the top of the input level, so a curve and a ceiling keep its rise and fall visible.
const beamLevel = (level: number) => 0.5 * Math.min(1, Math.max(0, level)) ** 1.5;

window.mountVoiceBeam = (host, level) => {
  createRoot(host).render(
    createElement(VoiceBeam, {
      "aria-hidden": true,
      look: "dither",
      type: "pill",
      theme: "dark",
      level: () => beamLevel(level()),
      strokeOpacity: 0,
      scale: 0.9,
      reach: 1.3,
      rangeWidth: 1,
      style: {
        width: "100%",
        height: "100%",
        maskImage:
          "linear-gradient(to top, transparent, #000 40%), linear-gradient(to right, transparent, #000 18%, #000 82%, transparent)",
        maskComposite: "intersect",
      },
      // oxlint-disable-next-line react/no-children-prop -- VoiceBeamProps requires children, so the positional form fails to typecheck.
      children: createElement("div", { style: { width: "100%", height: "100%" } }),
    }),
  );
};
