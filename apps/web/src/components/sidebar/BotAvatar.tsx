import { BotIcon } from "lucide-react";
import { Suspense, use } from "react";

import { cn } from "~/lib/utils";

interface BotAvatarProps {
  readonly seed: string;
  readonly className?: string | undefined;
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
  image.src = await avatarUri(seed);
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

/** A face picked deterministically from the seed, so each bot keeps its look everywhere. */
export function BotAvatar({ seed, className }: BotAvatarProps) {
  return (
    <Suspense fallback={<BotIcon className={cn("size-4 shrink-0", className)} />}>
      <BotAvatarImage seed={seed} className={className} />
    </Suspense>
  );
}
