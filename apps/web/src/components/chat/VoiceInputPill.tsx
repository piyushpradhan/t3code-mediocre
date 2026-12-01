import { memo, useState, type ReactNode } from "react";
import { VoiceBeam } from "voice-glow";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";

// Fades the clipped edges so the pixels dissolve into the pill instead of ending on a hard line.
const BEAM_EDGE_FADE = {
  maskImage:
    "linear-gradient(to bottom, transparent, #000 35%, #000 70%, transparent), linear-gradient(to right, transparent, #000 18%, #000 82%, transparent)",
  maskComposite: "intersect",
} as const;

// Speech sits near the top of the input level, so a curve and a ceiling keep its rise and fall visible.
const beamLevel = (level: number) => 0.5 * Math.min(1, Math.max(0, level)) ** 1.5;

const THEME_BEAM_VARIABLES = ["--primary", "--ring", "--info", "--primary"];

/** The beam paints on a canvas, which needs concrete colors rather than the theme's CSS variables. */
function readThemeBeamColors(): string[] {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!context) return [];
  const style = getComputedStyle(document.documentElement);
  return THEME_BEAM_VARIABLES.map((variable) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = style.getPropertyValue(variable).trim() || "#808080";
    context.fillRect(0, 0, 1, 1);
    const [r = 128, g = 128, b = 128] = context.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  });
}

export const VoiceWaveform = memo(function VoiceWaveform(props: {
  level: number;
  themeColors?: boolean | undefined;
}) {
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  // Read once per recording; the theme rarely changes mid-dictation.
  const [colors] = useState(() => (props.themeColors ? readThemeBeamColors() : undefined));
  return (
    <VoiceBeam
      aria-hidden
      look="dither"
      type="pill"
      theme={useRenderedAppearance()}
      level={beamLevel(props.level)}
      paused={prefersReducedMotion}
      strokeOpacity={0}
      borderRadius={0}
      scale={0.9}
      reach={1.3}
      rangeWidth={1}
      {...(colors ? { colors, staticColors: true } : {})}
      className="min-h-4 min-w-0 flex-1 self-stretch"
      style={BEAM_EDGE_FADE}
    >
      <div className="size-full" />
    </VoiceBeam>
  );
});

/**
 * The capsule every dictation state renders in. Default matches the composer's send button
 * and insets its pill buttons; compact matches the `xs` buttons in text-field action rows.
 */
export function VoiceInputPill({
  children,
  tone = "default",
  size = "default",
}: {
  children: ReactNode;
  tone?: "default" | "error";
  size?: "default" | "compact" | undefined;
}) {
  return (
    <div
      data-slot="voice-input-pill"
      className={cn(
        "isolate flex min-w-0 items-center gap-1.5 ring-1 ring-inset",
        size === "compact"
          ? // Phones give the capsule its own row so the field's buttons stay together below it.
            "h-7 rounded-md max-sm:order-first max-sm:basis-full sm:h-6"
          : "h-9 max-w-fit grow-[1.5] basis-0 rounded-full p-0.5 sm:h-8",
        tone === "error"
          ? "bg-destructive/6 text-destructive ring-destructive/24"
          : "bg-muted/48 ring-border",
      )}
    >
      {children}
    </div>
  );
}
