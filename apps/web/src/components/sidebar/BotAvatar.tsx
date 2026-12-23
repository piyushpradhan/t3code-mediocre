import { BotIcon } from "lucide-react";
import { type CSSProperties, Suspense, use } from "react";

import { cn } from "~/lib/utils";
import type { BotMood } from "./bots.logic";
import { FACE_COLORS, FACE_GRID, FACE_PATHS, parsePixelFace, pixelFaceSvg } from "./botFaces";

interface BotAvatarProps {
  readonly seed: string;
  readonly className?: string | undefined;
  /** What a pixel face acts out. Without one it stands still. */
  readonly mood?: BotMood | undefined;
}

const avatarUris = new Map<string, Promise<string>>();
// Light chips because the black ink art disappears on dark sidebars.
const AVATAR_BACKGROUNDS = ["b6e3f4", "c0aede", "d1d4f9", "ffd5dc", "ffdfbf", "c1f0c1"];

// Open Peeps art (CC0, Pablo Stanley) via DiceBear; loaded on first use to keep it out of the main bundle.
const avatarUri = (seed: string) => {
  let uri = avatarUris.get(seed);
  if (uri === undefined) {
    uri = Promise.all([import("@dicebear/core"), import("@dicebear/open-peeps")]).then(
      ([{ createAvatar }, openPeeps]) =>
        createAvatar(openPeeps, { seed, backgroundColor: AVATAR_BACKGROUNDS }).toDataUri(),
    );
    avatarUris.set(seed, uri);
  }
  return uri;
};

/** The avatar as a PNG data URI, the only image the desktop reply panel accepts. */
export async function botAvatarPng(seed: string) {
  const image = new Image();
  const pixel = parsePixelFace(seed);
  image.src =
    pixel === null
      ? await avatarUri(seed)
      : `data:image/svg+xml,${encodeURIComponent(pixelFaceSvg(pixel))}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  canvas.getContext("2d")?.drawImage(image, 0, 0, 128, 128);
  return canvas.toDataURL("image/png");
}

function BotAvatarImage({ seed, className }: BotAvatarProps) {
  return (
    <img
      src={use(avatarUri(seed))}
      alt=""
      draggable={false}
      className={cn("size-5 shrink-0 rounded-full", className)}
    />
  );
}

function PixelBotAvatar({ seed, className, mood }: BotAvatarProps & { readonly seed: string }) {
  const face = parsePixelFace(seed)!;
  const paths = FACE_PATHS.get(face.face)!;
  // Different faces blink at different times.
  const delay = -((face.face.length * 7 + face.color.length * 11) % 60) / 10;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${FACE_GRID} ${FACE_GRID}`}
      shapeRendering="crispEdges"
      data-bot-mood={mood}
      className={cn("size-5 shrink-0", className)}
      style={{ "--bot-blink-delay": `${delay}s` } as CSSProperties}
    >
      <path d={paths.body} fill={FACE_COLORS[face.color]} />
      <path className="bot-face-eyes" d={paths.eyes} fill="var(--color-zinc-25)" />
    </svg>
  );
}

/** A face picked deterministically from the seed, so each bot keeps its look everywhere. */
export function BotAvatar({ seed, className, mood }: BotAvatarProps) {
  if (parsePixelFace(seed) !== null)
    return <PixelBotAvatar seed={seed} className={className} mood={mood} />;
  return (
    <Suspense fallback={<BotIcon className={cn("size-4 shrink-0", className)} />}>
      <BotAvatarImage seed={seed} className={className} />
    </Suspense>
  );
}
