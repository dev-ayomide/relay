import "server-only";
import { env } from "@/lib/env";
import { RelayError } from "@/lib/errors";
import { fetchOrThrow } from "@/lib/errors";

/**
 * ElevenLabs text-to-speech with timestamps: the MP3 plus when each word is spoken, so captions
 * land on the words. Docs: elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps
 */
export type Word = { text: string; start: number; end: number };

export const voiceAvailable = () => !!env.elevenlabsKey;

export async function speak(text: string, signal?: AbortSignal): Promise<{ audio: Uint8Array; words: Word[] }> {
  if (!env.elevenlabsKey) throw new RelayError("not_configured", "Voiceovers aren't set up on this server (no ElevenLabs key).", { retryable: false });
  const res = await fetchOrThrow("ElevenLabs", `https://api.elevenlabs.io/v1/text-to-speech/${env.elevenlabsVoice}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": env.elevenlabsKey, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2 } }),
    timeoutMs: 45_000,
    signal,
  });
  const j = (await res.json()) as { audio_base64?: string; alignment?: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] } };
  if (!j.audio_base64 || !j.alignment) throw new RelayError("upstream", "ElevenLabs didn't return the voiceover.");
  return { audio: Buffer.from(j.audio_base64, "base64"), words: toWords(j.alignment) };
}

/** Character timings → word timings. */
export function toWords(a: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): Word[] {
  const words: Word[] = [];
  let cur: Word | null = null;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) words.push(cur);
      cur = null;
      return;
    }
    if (!cur) cur = { text: "", start: a.character_start_times_seconds[i], end: a.character_end_times_seconds[i] };
    cur.text += ch;
    cur.end = a.character_end_times_seconds[i];
  });
  if (cur) words.push(cur);
  return words.map((w) => ({ ...w, start: Math.round(w.start * 1000) / 1000, end: Math.round(w.end * 1000) / 1000 }));
}
