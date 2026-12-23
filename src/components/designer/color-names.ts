/** Standard CSS/X11 color keywords, used to label arbitrary swatches with a readable name on hover. */
const NAMED_COLORS: Record<string, string> = {
  "#000000": "Black",
  "#696969": "Dim Gray",
  "#808080": "Gray",
  "#a9a9a9": "Dark Gray",
  "#c0c0c0": "Silver",
  "#d3d3d3": "Light Gray",
  "#dcdcdc": "Gainsboro",
  "#f5f5f5": "White Smoke",
  "#ffffff": "White",
  "#bebebe": "Gray",
  "#2f4f4f": "Dark Slate Gray",
  "#708090": "Slate Gray",
  "#778899": "Light Slate Gray",
  "#b0c4de": "Light Steel Blue",
  "#000080": "Navy",
  "#00008b": "Dark Blue",
  "#0000cd": "Medium Blue",
  "#0000ff": "Blue",
  "#4169e1": "Royal Blue",
  "#1e90ff": "Dodger Blue",
  "#00bfff": "Deep Sky Blue",
  "#6495ed": "Cornflower Blue",
  "#4682b4": "Steel Blue",
  "#87ceeb": "Sky Blue",
  "#87cefa": "Light Sky Blue",
  "#afeeee": "Pale Turquoise",
  "#00ffff": "Cyan",
  "#00ced1": "Dark Turquoise",
  "#40e0d0": "Turquoise",
  "#48d1cc": "Medium Turquoise",
  "#20b2aa": "Light Sea Green",
  "#008080": "Teal",
  "#008b8b": "Dark Cyan",
  "#5f9ea0": "Cadet Blue",
  "#66cdaa": "Medium Aquamarine",
  "#7fffd4": "Aquamarine",
  "#006400": "Dark Green",
  "#008000": "Green",
  "#228b22": "Forest Green",
  "#2e8b57": "Sea Green",
  "#3cb371": "Medium Sea Green",
  "#00ff00": "Lime Green",
  "#32cd32": "Lime Green",
  "#90ee90": "Light Green",
  "#98fb98": "Pale Green",
  "#9acd32": "Yellow Green",
  "#6b8e23": "Olive Drab",
  "#808000": "Olive",
  "#556b2f": "Dark Olive Green",
  "#8fbc8f": "Dark Sea Green",
  "#bdb76b": "Dark Khaki",
  "#f0e68c": "Khaki",
  "#ffff00": "Yellow",
  "#ffd700": "Gold",
  "#daa520": "Goldenrod",
  "#b8860b": "Dark Goldenrod",
  "#eee8aa": "Pale Goldenrod",
  "#f0ead6": "Antique White",
  "#ffdead": "Navajo White",
  "#ffdab9": "Peach Puff",
  "#ffe4b5": "Moccasin",
  "#deb887": "Burlywood",
  "#d2b48c": "Tan",
  "#bc8f8f": "Rosy Brown",
  "#cd853f": "Peru",
  "#d2691e": "Chocolate",
  "#8b4513": "Saddle Brown",
  "#a0522d": "Sienna",
  "#a52a2a": "Brown",
  "#800000": "Maroon",
  "#b22222": "Firebrick",
  "#ff0000": "Red",
  "#dc143c": "Crimson",
  "#cd5c5c": "Indian Red",
  "#e9967a": "Dark Salmon",
  "#fa8072": "Salmon",
  "#ff6347": "Tomato",
  "#ff7f50": "Coral",
  "#ff4500": "Orange Red",
  "#ff8c00": "Dark Orange",
  "#ffa500": "Orange",
  "#f4a460": "Sandy Brown",
  "#ffc0cb": "Pink",
  "#ffb6c1": "Light Pink",
  "#ff69b4": "Hot Pink",
  "#ff1493": "Deep Pink",
  "#db7093": "Pale Violet Red",
  "#c71585": "Medium Violet Red",
  "#da70d6": "Orchid",
  "#ee82ee": "Violet",
  "#d8bfd8": "Thistle",
  "#dda0dd": "Plum",
  "#9370db": "Medium Purple",
  "#8a2be2": "Blue Violet",
  "#9400d3": "Dark Violet",
  "#9932cc": "Dark Orchid",
  "#8b008b": "Dark Magenta",
  "#800080": "Purple",
  "#4b0082": "Indigo",
  "#6a5acd": "Slate Blue",
  "#483d8b": "Dark Slate Blue",
  "#7b68ee": "Medium Slate Blue",
  "#ff00ff": "Magenta",
};

const CACHE = new Map<string, string>();

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The closest standard color name for an arbitrary hex value, by Euclidean distance in RGB space. */
export function nearestColorName(hex: string): string {
  const key = hex.toLowerCase();
  const cached = CACHE.get(key);
  if (cached) return cached;

  const rgb = hexToRgb(key);
  if (!rgb) return hex;
  const [r, g, b] = rgb;

  let best = hex;
  let bestDist = Infinity;
  for (const [namedHex, name] of Object.entries(NAMED_COLORS)) {
    const [nr, ng, nb] = hexToRgb(namedHex)!;
    const dist = (r - nr) ** 2 + (g - ng) ** 2 + (b - nb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = name;
    }
  }
  CACHE.set(key, best);
  return best;
}
