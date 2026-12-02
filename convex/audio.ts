import { Mp3Encoder } from "@breezystack/lamejs";

// Converts the raw audio returned by Gemini text-to-speech into MP3.
// Gemini returns 16-bit PCM either as "audio/L16;codec=pcm;rate=24000" (little-endian,
// no header) or as a WAV file ("audio/wav"), depending on the model.

export interface PcmAudio {
  samples: Int16Array; // interleaved when channels > 1
  sampleRate: number;
  channels: number;
}

const DEFAULT_SAMPLE_RATE = 24000;
const MP3_BITRATE_KBPS = 64; // clear speech at Gemini's 24 kHz mono output
const MP3_FRAME_SAMPLES = 1152;

// Reads little-endian 16-bit samples (also from unaligned offsets).
const readPcm16 = (bytes: Uint8Array, offset: number, length: number): Int16Array => {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, length);
  const samples = new Int16Array(Math.floor(length / 2));
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true);
  }
  return samples;
};

const readAscii = (bytes: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...Array.from(bytes.subarray(offset, offset + length)));

const parseWav = (bytes: Uint8Array): PcmAudio => {
  if (bytes.length < 12 || readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    throw new Error("Not a WAV file");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format: { channels: number; sampleRate: number } | null = null;
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;

    if (id === "fmt ") {
      const audioFormat = view.getUint16(body, true);
      const bitsPerSample = view.getUint16(body + 14, true);
      if (audioFormat !== 1 || bitsPerSample !== 16) {
        throw new Error(`Unsupported WAV format ${audioFormat}/${bitsPerSample}-bit`);
      }
      format = {
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
      };
    } else if (id === "data") {
      if (!format) throw new Error("WAV data chunk before fmt chunk");
      // Streamed WAVs may declare a placeholder size; never read past the end.
      const length = Math.min(size, bytes.length - body);
      return { ...format, samples: readPcm16(bytes, body, length) };
    }

    offset = body + size + (size % 2); // chunks are word-aligned
  }

  throw new Error("WAV file has no audio data");
};

const parseRawPcm = (bytes: Uint8Array, mimeType: string): PcmAudio => {
  const param = (name: string) => {
    const match = mimeType.match(new RegExp(`(?:^|;)\\s*${name}=(\\d+)`, "i"));
    return match ? Number(match[1]) : undefined;
  };
  return {
    samples: readPcm16(bytes, 0, bytes.length),
    sampleRate: param("rate") ?? DEFAULT_SAMPLE_RATE,
    channels: param("channels") ?? 1,
  };
};

export const decodeGeminiAudio = (bytes: Uint8Array, mimeType: string): PcmAudio => {
  const type = mimeType.toLowerCase();
  if (type.includes("wav")) return parseWav(bytes);
  if (type.startsWith("audio/l16") || type.includes("pcm")) return parseRawPcm(bytes, type);
  throw new Error(`Unsupported audio type: ${mimeType}`);
};

export const encodeMp3 = ({ samples, sampleRate, channels }: PcmAudio): Uint8Array => {
  if (channels !== 1 && channels !== 2) {
    throw new Error(`Unsupported channel count: ${channels}`);
  }

  // The encoder takes separate left/right channels.
  let left = samples;
  let right: Int16Array | undefined;
  if (channels === 2) {
    const frames = Math.floor(samples.length / 2);
    left = new Int16Array(frames);
    right = new Int16Array(frames);
    for (let i = 0; i < frames; i++) {
      left[i] = samples[i * 2];
      right[i] = samples[i * 2 + 1];
    }
  }

  const encoder = new Mp3Encoder(channels, sampleRate, MP3_BITRATE_KBPS);
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < left.length; i += MP3_FRAME_SAMPLES) {
    const chunk = encoder.encodeBuffer(
      left.subarray(i, i + MP3_FRAME_SAMPLES),
      right?.subarray(i, i + MP3_FRAME_SAMPLES)
    );
    if (chunk.length) chunks.push(chunk);
  }
  const last = encoder.flush();
  if (last.length) chunks.push(last);

  const mp3 = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let position = 0;
  for (const chunk of chunks) {
    mp3.set(chunk, position);
    position += chunk.length;
  }
  return mp3;
};
