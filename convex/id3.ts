// Minimal ID3v2.3 tag writer (no dependencies) used by the /download endpoint to
// embed podcast metadata and the thumbnail as cover art in the MP3 file.
// Spec: https://id3.org/id3v2.3.0

export interface Id3Metadata {
  title: string;
  artist: string;
  album: string;
  genre: string;
  comment?: string;
  cover?: { mimeType: "image/jpeg" | "image/png"; data: Uint8Array };
}

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const ascii = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0x7f);

// UTF-16 with BOM (ID3 encoding 0x01) so non-Latin titles (e.g. Sinhala) are preserved.
const utf16WithBom = (text: string) => {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[3 + i * 2] = code >> 8;
  }
  return out;
};

const uint32 = (n: number) =>
  Uint8Array.of((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);

// The tag size in the ID3 header is "synchsafe": 7 bits per byte.
const synchsafe = (n: number) =>
  Uint8Array.of((n >>> 21) & 0x7f, (n >>> 14) & 0x7f, (n >>> 7) & 0x7f, n & 0x7f);

const readSynchsafe = (b: Uint8Array, offset: number) =>
  (b[offset] << 21) | (b[offset + 1] << 14) | (b[offset + 2] << 7) | b[offset + 3];

const frame = (id: string, body: Uint8Array) =>
  concat([ascii(id), uint32(body.length), Uint8Array.of(0, 0), body]);

const textFrame = (id: string, text: string) =>
  frame(id, concat([Uint8Array.of(0x01), utf16WithBom(text)]));

// COMM: encoding, language, empty short description (BOM + terminator), text.
const commentFrame = (text: string) =>
  frame(
    "COMM",
    concat([Uint8Array.of(0x01), ascii("eng"), utf16WithBom(""), Uint8Array.of(0, 0), utf16WithBom(text)])
  );

// APIC: encoding, MIME type, picture type 0x03 (front cover), empty description, image bytes.
const coverFrame = (cover: NonNullable<Id3Metadata["cover"]>) =>
  frame(
    "APIC",
    concat([Uint8Array.of(0x00), ascii(cover.mimeType), Uint8Array.of(0x00, 0x03, 0x00), cover.data])
  );

// Detects JPEG/PNG from the file's magic bytes (stored content types are not reliable).
export const detectImageMimeType = (data: Uint8Array): "image/jpeg" | "image/png" | null => {
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return "image/png";
  return null;
};

// Removes an existing ID3v2 tag from the start of the file, if any.
const stripId3v2 = (mp3: Uint8Array) => {
  if (mp3.length < 10 || mp3[0] !== 0x49 || mp3[1] !== 0x44 || mp3[2] !== 0x33) return mp3;
  const hasFooter = (mp3[5] & 0x10) !== 0;
  const tagLength = 10 + readSynchsafe(mp3, 6) + (hasFooter ? 10 : 0);
  return mp3.subarray(Math.min(tagLength, mp3.length));
};

// Returns a copy of the MP3 with a fresh ID3v2.3 tag containing the metadata.
export const writeId3Tag = (mp3: Uint8Array, meta: Id3Metadata) => {
  const frames = [
    textFrame("TIT2", meta.title),
    textFrame("TPE1", meta.artist),
    textFrame("TALB", meta.album),
    textFrame("TCON", meta.genre),
    ...(meta.comment ? [commentFrame(meta.comment)] : []),
    ...(meta.cover ? [coverFrame(meta.cover)] : []),
  ];
  const body = concat(frames);
  const header = concat([ascii("ID3"), Uint8Array.of(0x03, 0x00, 0x00), synchsafe(body.length)]);

  return concat([header, body, stripId3v2(mp3)]);
};
