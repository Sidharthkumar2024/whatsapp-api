/**
 * Does a file really hold what its type says? The type comes from the sender's
 * browser, so a program renamed to .pdf would otherwise be stored and shared
 * from our own address.
 */
export function matchesMediaType(mimeType: string, bytes: Buffer): boolean {
  const ascii = (start: number, end: number) => bytes.toString("latin1", start, end);
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value);
  switch (mimeType) {
    case "image/jpeg": return starts(0xff, 0xd8, 0xff);
    case "image/png": return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/webp": return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
    case "video/mp4":
    case "video/3gpp":
    case "audio/mp4": return bytes.length >= 12 && ascii(4, 8) === "ftyp";
    case "audio/aac": return ascii(0, 4) === "ADIF" || (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0);
    case "audio/mpeg": return ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && (bytes[1] & 0x06) !== 0);
    case "audio/amr": return ascii(0, 5) === "#!AMR";
    case "audio/ogg": return ascii(0, 4) === "OggS";
    case "application/pdf": return ascii(0, 1024).includes("%PDF-") && !isProgram(bytes);
    case "application/msword":
    case "application/vnd.ms-excel":
    case "application/vnd.ms-powerpoint": return starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": return isOfficeZip(bytes, "word/");
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": return isOfficeZip(bytes, "xl/");
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation": return isOfficeZip(bytes, "ppt/");
    // UTF-16 text from Windows starts with a byte-order mark and holds zero bytes.
    case "text/plain": return starts(0xff, 0xfe) || starts(0xfe, 0xff) || (!bytes.includes(0) && !isProgram(bytes));
    default: return false;
  }
}

/** Windows, Linux and macOS programs, and scripts that name an interpreter. */
function isProgram(bytes: Buffer): boolean {
  const head = bytes.toString("latin1", 0, 4);
  return head.startsWith("MZ") || head === "\x7fELF" || head.startsWith("#!") ||
    ["cffaedfe", "cefaedfe", "cafebabe"].includes(bytes.toString("hex", 0, 4));
}

/** A real Office file is a zip that lists its content types and its own folder, without macros. */
function isOfficeZip(bytes: Buffer, folder: string): boolean {
  return bytes.toString("latin1", 0, 4) === "PK\x03\x04" && bytes.includes("[Content_Types].xml") &&
    bytes.includes(folder) && !bytes.includes("vbaProject.bin");
}
