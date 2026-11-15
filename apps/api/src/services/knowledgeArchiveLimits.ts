import { fromBuffer } from "yauzl";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const MAX_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 2_000;

export function validateKnowledgeArchive(buffer: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid or oversized document archive."));
    fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) return fail();
      let expanded = 0;
      const abort = () => { zip.close(); fail(); };
      zip.once("error", abort);
      zip.once("end", resolve);
      if (zip.entryCount > MAX_ENTRIES) return abort();
      zip.on("entry", (entry) => {
        if (entry.uncompressedSize > MAX_EXPANDED_BYTES - expanded) return abort();
        if (entry.fileName.endsWith("/") && entry.uncompressedSize === 0 && entry.compressedSize === 0) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return abort();
          stream.once("error", abort);
          stream.on("data", (chunk: Buffer) => {
            expanded += chunk.length;
            if (expanded > MAX_EXPANDED_BYTES) {
              stream.destroy();
              abort();
            }
          });
          stream.once("end", () => zip.readEntry());
        });
      });
      zip.readEntry();
    });
  });
}
