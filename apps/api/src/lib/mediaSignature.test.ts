import { describe, expect, it } from "vitest";
import { WA_MEDIA } from "@nexaflow/shared";
import { matchesMediaType } from "./mediaSignature";

const b = (text: string) => Buffer.from(text, "latin1");
const office = (folder: string, extra = "") => b(`PK\x03\x04....[Content_Types].xml....${folder}document.xml${extra}`);
const docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const good: Record<string, Buffer> = {
  "image/jpeg": b("\xff\xd8\xff\xe0"), "image/png": b("\x89PNG\r\n\x1a\n"), "image/webp": b("RIFF\0\0\0\0WEBP"),
  "video/mp4": b("\0\0\0\x18ftypisom"), "video/3gpp": b("\0\0\0\x18ftyp3gp4"), "audio/mp4": b("\0\0\0\x18ftypM4A "),
  "audio/aac": b("\xff\xf1\x50\x80"), "audio/mpeg": b("ID3\x04"), "audio/amr": b("#!AMR\n"), "audio/ogg": b("OggS\0"),
  "application/pdf": b("%PDF-1.7"), "text/plain": b("Price list\nCut: 500"),
  "application/msword": b("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"), "application/vnd.ms-excel": b("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
  "application/vnd.ms-powerpoint": b("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"), [docx]: office("word/"),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": office("xl/"),
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": office("ppt/"),
};

describe("matchesMediaType", () => {
  const types = Object.values(WA_MEDIA).flatMap((spec) => [...spec.mime] as string[]);
  it.each(types)("accepts a real %s and refuses a renamed program", (type) => {
    expect(matchesMediaType(type, good[type])).toBe(true);
    for (const fake of [b("MZ\x90\0"), b("\x7fELF\x02"), b("#!/bin/sh\nrm -rf /"), b("<html><script>alert(1)</script>\0")]) {
      expect(matchesMediaType(type, fake)).toBe(false);
    }
  });
  it("refuses macros, an ordinary zip, a program with a PDF inside and unknown types", () => {
    expect(matchesMediaType(docx, office("word/", "word/vbaProject.bin"))).toBe(false);
    expect(matchesMediaType(docx, b("PK\x03\x04setup.exe"))).toBe(false);
    expect(matchesMediaType("application/pdf", b("MZ\x90\0%PDF-1.7"))).toBe(false);
    expect(matchesMediaType("text/html", b("<html>"))).toBe(false);
  });
});
