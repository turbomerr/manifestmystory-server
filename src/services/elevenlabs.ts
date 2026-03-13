import axios from 'axios';
import FormData from 'form-data';

const BASE = 'https://api.elevenlabs.io/v1';
const KEY = () => process.env.ELEVENLABS_API_KEY!;

export async function cloneVoice(
  audioBuffer: Buffer,
  fileName: string,
  voiceName: string
): Promise<string> {
  const form = new FormData();
  form.append('files', audioBuffer, {
    filename: fileName,
    contentType: 'audio/webm',
  });
  form.append('name', voiceName);
  form.append('description', 'ManifestMyStory personalized voice');

  const response = await axios.post<{ voice_id: string }>(
    `${BASE}/voices/add`,
    form,
    {
      headers: {
        'xi-api-key': KEY(),
        ...form.getHeaders(),
      },
      timeout: 60000,
    }
  );

  return response.data.voice_id;
}

export async function deleteVoice(voiceId: string): Promise<void> {
  try {
    await axios.delete(`${BASE}/voices/${voiceId}`, {
      headers: { 'xi-api-key': KEY() },
      timeout: 15000,
    });
  } catch (err) {
    console.warn(`[ElevenLabs] Could not delete voice ${voiceId}:`, err instanceof Error ? err.message : err);
  }
}

function preprocessText(text: string): string {
  return text
    .replace(/—/g, ', ')
    .replace(/–/g, ', ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/([.!?])\s+I\s+/g, '$1 I ')
    .trim();
}

async function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function generateSpeech(
  text: string,
  voiceId: string,
  retries = 2
): Promise<Buffer> {
  const cleanText = preprocessText(text);

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await axios.post(
        `${BASE}/text-to-speech/${voiceId}`,
        {
          text: cleanText,
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: 0.40,
            similarity_boost: 0.70,
            style: 0.30,
            use_speaker_boost: true,
          },
        },
        {
          headers: {
            'xi-api-key': KEY(),
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          responseType: 'arraybuffer',
          timeout: 120000,
        }
      );

      return Buffer.from(response.data as ArrayBuffer);
    } catch (err) {
      const isLast = attempt === retries;
      if (isLast) throw err;

      const status = axios.isAxiosError(err) ? err.response?.status : null;
      if (status === 401 || status === 403 || status === 404) throw err;

      console.warn(`[ElevenLabs] TTS attempt ${attempt + 1} failed, retrying...`);
      await sleep(1500 * (attempt + 1));
    }
  }

  throw new Error('generateSpeech: unexpected exit');
}
