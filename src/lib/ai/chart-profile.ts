// Relative distribution only. No inference of price, date, symbol or direction from colour.
export function chartProfile(pixels: Uint8ClampedArray, w: number, h: number) {
  const bins = Array.from({ length: 24 }, () => Array<number>());
  const luminance = (i: number) =>
    (pixels[i]! + 2 * pixels[i + 1]! + pixels[i + 2]!) / 4;
  for (let x = 1; x < w - 1; x++) {
    const edges: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      const i = 4 * (y * w + x);
      if (Math.abs(luminance(i) - luminance(i - 4)) > 34) edges.push(y);
    }
    if (edges.length > 1 && edges.length < h * 0.35)
      bins[Math.floor((x * 24) / w)]!.push(...edges);
  }
  const levels = bins.map((a) =>
    a.length < 6
      ? null
      : Math.round(
          100 * (1 - a.sort((x, y) => x - y)[Math.floor(a.length / 2)]! / h),
        ),
  );
  return levels.filter((v) => v !== null).length >= 16 ? levels : null;
}
