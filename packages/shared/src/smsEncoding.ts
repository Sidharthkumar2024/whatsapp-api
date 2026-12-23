// GSM-7 extension characters use an escape plus a character (two septets).
const GSM7 = /^[A-Za-z0-9 _\r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà€[\]{}\\^|~\f]*$/;
const EXTENSION = /[€[\]{}\\^|~\f]/g;
const extensionCharacters = new Set(["€", "[", "]", "{", "}", "\\", "^", "|", "~", "\f"]);

export function isGsm7Text(body: string): boolean { return GSM7.test(body); }

/** Content estimate only; providers determine actual encoding and billing. */
export function smsSegments(body: string): number {
  if (!body) return 0;
  const gsm7 = isGsm7Text(body);
  const length = body.length + (gsm7 ? (body.match(EXTENSION)?.length ?? 0) : 0);
  const single = gsm7 ? 160 : 70;
  if (length <= single) return 1;
  if (!gsm7) return Math.ceil(length / 67);
  // An escape pair cannot be split over two multipart segments.
  let segments = 1, used = 0;
  for (const character of body) {
    const septets = extensionCharacters.has(character) ? 2 : 1;
    if (used + septets > 153) { segments += 1; used = septets; }
    else used += septets;
  }
  return segments;
}
