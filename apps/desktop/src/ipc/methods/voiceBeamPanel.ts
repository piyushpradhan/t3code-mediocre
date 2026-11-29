import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { VoiceBeam } from "voice-glow";

declare global {
  interface Window {
    mountVoiceBeam(host: HTMLElement, level: () => number): void;
  }
}

window.mountVoiceBeam = (host, level) => {
  createRoot(host).render(
    createElement(VoiceBeam, {
      "aria-hidden": true,
      look: "dither",
      type: "pill",
      theme: "dark",
      level,
      strokeOpacity: 0,
      scale: 0.9,
      reach: 2,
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
