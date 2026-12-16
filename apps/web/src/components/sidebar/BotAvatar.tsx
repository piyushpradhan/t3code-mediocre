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
