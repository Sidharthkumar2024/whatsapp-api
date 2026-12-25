/** Black or white, whichever reads better on a hex background color. */
export function readableTextOn(hex: string): string {
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return "#17171f";
  const digits = hex.slice(1);
  const pairs = digits.length === 3
    ? Array.from(digits, (digit) => digit.repeat(2))
    : [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)];
  const [r, g, b] = pairs.map((pair) => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = r * 0.2126 + g * 0.7152 + b * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}
