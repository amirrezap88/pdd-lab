import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildBatchQ1UserPrompt,
  formatGeminiApiError,
  GEMINI_Q1_MODEL,
  GEMINI_Q1_SYSTEM_INSTRUCTION,
  isGeminiApiKeyConfigured,
  parseAndValidateAiQ1Response,
  type ParticipantQ1Context,
} from './src/utils/aiQ1Prompts';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function assertGeminiKeyConfigured(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!isGeminiApiKeyConfigured(key)) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return String(key).trim();
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isRetryableError(err: unknown): boolean {
  const status = Number((err as any)?.status || (err as any)?.code || 0);
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toUpperCase();
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  return msg.includes('RESOURCE_EXHAUSTED') || msg.includes('UNAVAILABLE') || msg.includes('ETIMEDOUT');
}

async function generateForParticipantGroup(
  ai: GoogleGenAI,
  participants: ParticipantQ1Context[]
): Promise<Array<{ response_id: number; free_text_raw: string }>> {
  const userPrompt = buildBatchQ1UserPrompt(participants);
  const expectedTrials = participants.flatMap((p) => p.trials);
  const maxAttempts = 2;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const apiPromise = ai.models.generateContent({
        model: GEMINI_Q1_MODEL,
        contents: userPrompt,
        config: {
          systemInstruction: GEMINI_Q1_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                response_id: {
                  type: Type.INTEGER,
                  description: 'Exact response_id of the Q1 trial row.',
                },
                free_text_raw: {
                  type: Type.STRING,
                  description: 'Natural 1-2 sentence Persian description matching participant clinical/cognitive profile and Q2-Q5 perception.',
                },
              },
              required: ['response_id', 'free_text_raw'],
            },
          },
        },
      });

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('ETIMEDOUT_VPN_OR_NETWORK')), 18000)
      );

      const response = await Promise.race([apiPromise, timeoutPromise]);
      return parseAndValidateAiQ1Response(response.text, expectedTrials);
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRetryableError(err) && !String(err).includes('ETIMEDOUT')) {
        await sleep(1500 * attempt);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function getGeminiConfigurationSummary(): {
  keyConfigured: boolean;
  model: string;
} {
  return {
    keyConfigured: isGeminiApiKeyConfigured(process.env.GEMINI_API_KEY),
    model: GEMINI_Q1_MODEL,
  };
}

export async function generateQ1ResponsesViaGemini(
  participants: ParticipantQ1Context[],
  participantsPerRequest = 5,
  concurrency = 2
): Promise<{
  model: string;
  items: Array<{ response_id: number; free_text_raw: string }>;
  participantCount: number;
}> {
  const apiKey = assertGeminiKeyConfigured();
  const ai = createGeminiClient(apiKey);
  const validParticipants = participants.filter((p) => p.trials && p.trials.length > 0);
  const groups: ParticipantQ1Context[][] = [];

  for (let i = 0; i < validParticipants.length; i += participantsPerRequest) {
    groups.push(validParticipants.slice(i, i + participantsPerRequest));
  }

  const allItems: Array<{ response_id: number; free_text_raw: string }> = [];
  for (let i = 0; i < groups.length; i += concurrency) {
    const wave = groups.slice(i, i + concurrency);
    const waveResults = await Promise.all(
      wave.map((grp) => generateForParticipantGroup(ai, grp))
    );
    for (const rows of waveResults) {
      allItems.push(...rows);
    }
    if (i + concurrency < groups.length) {
      await sleep(400);
    }
  }

  return {
    model: GEMINI_Q1_MODEL,
    items: allItems,
    participantCount: validParticipants.length,
  };
}

export { formatGeminiApiError };
