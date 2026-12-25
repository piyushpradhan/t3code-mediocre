// Pixel faces and colors from Captains (github.com/SoulSniper-V2/captains), MIT, © 2026 SoulSniper-V2.
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { msg } from "gt-react";

interface Face {
  readonly id: string;
  readonly label: string;
  /** 14 cells wide. "#" is body, "o" is an eye. */
  readonly rows: ReadonlyArray<string>;
}

export const FACES: ReadonlyArray<Face> = [
  {
    id: "hard-hat",
    label: msg("Hat"),
    rows: [
      "....######....",
      "...########...",
      "...########...",
      ".############.",
      "..............",
      "..##########..",
      "##oo######oo##",
      "##############",
      "..##########..",
      "..###....###..",
      "..##########..",
      "...##....##...",
      "...##....##...",
    ],
  },
  {
    id: "video",
    label: msg("Camera"),
    rows: [
      "...#####......",
      "...#####......",
      "..............",
      "##########...#",
      "##########..##",
      "#oo###oo##.###",
      "#oo###oo##.###",
      "##########.###",
      "##########..##",
      "..######.....#",
      "...#..#.......",
      "..##..##......",
      ".##....##.....",
    ],
  },
  {
    id: "package",
    label: msg("Crab"),
    rows: [
      "..###....###..",
      ".##.##..##.##.",
      "##..######..##",
      "###..####..###",
      ".####....####.",
      "..............",
      ".############.",
      ".##oo####oo##.",
      ".##oo####oo##.",
      ".############.",
      ".#####..#####.",
      ".##.######.##.",
      ".#..##..##..#.",
    ],
  },
  {
    id: "clapperboard",
    label: msg("Clapper"),
    rows: [
      "..........##..",
      ".....##..###..",
      "..##.###..##..",
      "#.###.##......",
      "#..##.........",
      "##.##.##.##.##",
      "##############",
      "###oo####oo###",
      "###oo####oo###",
      "##############",
      "##############",
      ".############.",
      "..............",
    ],
  },
  {
    id: "megaphone",
    label: msg("Megaphone"),
    rows: [
      "........###...",
      "......#####.#.",
      "....#######...",
      "..#########.#.",
      "###########...",
      "#oo##oo####.#.",
      "#oo##oo####...",
      "###########.#.",
      "..#########...",
      "...########.#.",
      "...###.####...",
      "...###..###...",
      "....##........",
    ],
  },
  {
    id: "graduation-cap",
    label: msg("Scholar"),
    rows: [
      "..........####",
      "......########",
      "..##########..",
      "##########.#..",
      "..######...#..",
      "...########...",
      "...#oo##oo#...",
      "...#oo##oo#...",
      "...########...",
      "....#######...",
      "....##.##.....",
      "....#...#.....",
      "..............",
    ],
  },
  {
    id: "handshake",
    label: msg("Buddy"),
    rows: [
      "....######....",
      "..##########..",
      ".############.",
      ".##oo####oo##.",
      "###oo####oo###",
      "##############",
      ".############.",
      ".#####..#####.",
      "...########...",
      "..##.####.##..",
      ".##..#..#..##.",
      ".##.##..##.##.",
      "..............",
    ],
  },
  {
    id: "compass",
    label: msg("Compass"),
    rows: [
      "....######....",
      "..###....###..",
      ".##......####.",
      ".#......##..#.",
      "##.....##...##",
      "#oo###oo#....#",
      "#oo###oo#....#",
      "##########..##",
      ".#..........#.",
      ".##........##.",
      "..###....###..",
      "....######....",
      "..............",
    ],
  },
  {
    id: "bot",
    label: msg("Robot"),
    rows: [
      "......##......",
      "......##......",
      "..##########..",
      "..##########..",
      "#.#oo####oo#.#",
      "#.#oo####oo#.#",
      "#.##########.#",
      "..###....###..",
      "..##########..",
      ".....####.....",
      "...########...",
      "...##....##...",
      "..###....###..",
    ],
  },
  {
    id: "ghost",
    label: msg("Ghost"),
    rows: [
      "....######....",
      "..##########..",
      ".############.",
      ".############.",
      ".##oo####oo##.",
      ".##oo####oo##.",
      ".############.",
      ".############.",
      ".############.",
      ".############.",
      ".############.",
      ".###.####.###.",
      "..#...##...#..",
    ],
  },
  {
    id: "cat",
    label: msg("Cat"),
    rows: [
      ".#..........#.",
      ".##........##.",
      ".####....####.",
      ".############.",
      ".############.",
      "###oo####oo###",
      ".##oo####oo##.",
      "######..######",
      ".############.",
      "..##########..",
      "...########..#",
      "...##....##.##",
      "...##....####.",
    ],
  },
  {
    id: "rocket",
    label: msg("Rocket"),
    rows: [
      "......##......",
      ".....####.....",
      "....######....",
      "...########...",
      "...#oo##oo#...",
      "...#oo##oo#...",
      "...########...",
      ".#.########.#.",
      "##.########.##",
      "##############",
      "##..######..##",
      ".....#..#.....",
      "....#.##.#....",
    ],
  },
  {
    id: "flask-conical",
    label: msg("Flask"),
    rows: [
      "....######....",
      ".....#..#.....",
      ".....#..#.....",
      ".....#..#.....",
      "....##..##....",
      "...##....##...",
      "..##########..",
      "..#oo####oo#..",
      ".##oo####oo##.",
      ".############.",
      "##############",
      "##############",
      ".############.",
    ],
  },
  {
    id: "mail",
    label: msg("Letter"),
    rows: [
      "..............",
      "##############",
      "#.##########.#",
      "##..######..##",
      "####..##..####",
      "##############",
      "###oo####oo###",
      "###oo####oo###",
      "##############",
      "##############",
      "...##....##...",
      "...##....##...",
      "..###....###..",
    ],
  },
  {
    id: "shield",
    label: msg("Guard"),
    rows: [
      "......##......",
      "##..######..##",
      "##############",
      "##############",
      "###oo####oo###",
      "###oo####oo###",
      "##############",
      ".############.",
      ".#####..#####.",
      "..##########..",
      "...########...",
      ".....####.....",
      "......##......",
    ],
  },
  {
    id: "bug",
    label: msg("Bug"),
    rows: [
      "..#........#..",
      "...#......#...",
      "....######....",
      "...########...",
      "#..#oo##oo#..#",
      ".###oo##oo###.",
      "...########...",
      ".####.##.####.",
      "#..###..###..#",
      "...########...",
      ".####.##.####.",
      "#...######...#",
      "..............",
    ],
  },
  {
    id: "coffee",
    label: msg("Mug"),
    rows: [
      "...#..#..#....",
      "....#..#..#...",
      "...#..#..#....",
      "..............",
      "###########...",
      "##############",
      "#oo###oo###..#",
      "#oo###oo###..#",
      "##############",
      "###########...",
      ".#########....",
      "..#######.....",
      "..............",
    ],
  },
  {
    id: "chart-column",
    label: msg("Charts"),
    rows: [
      "..........###.",
      "..........###.",
      "......###.###.",
      "......###.###.",
      "..###.###.###.",
      "..###.###.###.",
      ".############.",
      ".#oo####oo###.",
      ".#oo####oo###.",
      ".############.",
      ".############.",
      "...##....##...",
      "..###....###..",
    ],
  },
];

/** T3 Code's icon colors, tuned to sit on a dark sidebar. Order is the picker's order. */
export const FACE_COLORS: Readonly<Record<ProjectIconColor, string>> = {
  violet: "#7a5ce0",
  indigo: "#5b67e8",
  blue: "#4a78dc",
  sky: "#3f9fdc",
  cyan: "#35adbd",
  teal: "#3f9e96",
  emerald: "#35a878",
  green: "#4fae5a",
  lime: "#8db33f",
  yellow: "#d3b03a",
  amber: "#d99a35",
  orange: "#dd8135",
  red: "#db5a52",
  rose: "#de5878",
  pink: "#d6518f",
  fuchsia: "#c052cf",
  purple: "#9a5ad8",
  gray: "#8a8f98",
};

export interface PixelFace {
  readonly face: string;
  readonly color: ProjectIconColor;
}

const PIXEL_SEED_PREFIX = "pixel:";
const GRID = 14;

const isFaceColor = (color: string): color is ProjectIconColor => Object.hasOwn(FACE_COLORS, color);

/** A Bot's avatar seed for a pixel face, stored after the avatar tag's prefix. */
export const pixelFaceSeed = ({ face, color }: PixelFace) => `${PIXEL_SEED_PREFIX}${face}:${color}`;

/** The pixel face a seed names, or null for an Open Peeps seed. */
export function parsePixelFace(seed: string): PixelFace | null {
  if (!seed.startsWith(PIXEL_SEED_PREFIX)) return null;
  const [face = "", color = ""] = seed.slice(PIXEL_SEED_PREFIX.length).split(":");
  if (!FACES.some((entry) => entry.id === face)) return null;
  return { face, color: isFaceColor(color) ? color : "indigo" };
}

export function randomPixelFace(random = Math.random): PixelFace {
  const colors = Object.keys(FACE_COLORS).filter(isFaceColor);
  return {
    face: FACES[Math.floor(random() * FACES.length)]!.id,
    color: colors[Math.floor(random() * colors.length)]!,
  };
}

function pixelPath(rows: ReadonlyArray<string>, mark: string): string {
  let path = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== mark) continue;
      const start = x;
      while (row[x + 1] === mark) x++;
      path += `M${start} ${y}h${x - start + 1}v1h-${x - start + 1}z`;
    }
  });
  return path;
}

export const FACE_PATHS: ReadonlyMap<string, { readonly body: string; readonly eyes: string }> =
  new Map(
    FACES.map(({ id, rows }) => [id, { body: pixelPath(rows, "#"), eyes: pixelPath(rows, "o") }]),
  );

export const FACE_GRID = GRID;

/** The face as a standalone SVG, for places that take an image rather than markup. */
export function pixelFaceSvg({ face, color }: PixelFace): string {
  const paths = FACE_PATHS.get(face)!;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${GRID + 2} ${GRID + 2}" shape-rendering="crispEdges"><path d="${paths.body}" fill="${FACE_COLORS[color]}"/><path d="${paths.eyes}" fill="#fff"/></svg>`;
}
