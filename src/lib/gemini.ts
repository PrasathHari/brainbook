import { GoogleGenerativeAI } from '@google/generative-ai';
import { getCloudflareContext } from '@opennextjs/cloudflare';

const DEFAULT_MODEL_CANDIDATES = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
];

const TOTAL_TIMEOUT_MS = 45_000;
const RETRY_BASE_DELAY_MS = 400;

function getGeminiEnv(): {
  apiKey: string;
  baseUrl?: string;
  configuredModel?: string;
} {
  let cfEnv:
    | {
        GOOGLE_AI_API_KEY?: string;
        GEMINI_BASE_URL?: string;
        GEMINI_MODEL?: string;
      }
    | undefined;
  try {
    cfEnv = getCloudflareContext()?.env as typeof cfEnv;
  } catch {
    // Not running inside a Cloudflare Worker request context (local dev, E2E, CLI)
  }

  return {
    apiKey: cfEnv?.GOOGLE_AI_API_KEY || process.env.GOOGLE_AI_API_KEY || '',
    baseUrl: cfEnv?.GEMINI_BASE_URL || process.env.GEMINI_BASE_URL || undefined,
    configuredModel: (cfEnv?.GEMINI_MODEL || process.env.GEMINI_MODEL)?.trim(),
  };
}

export interface CategoryClassification {
  category: string;
  emoji: string;
  isNew: boolean;
}

function getErrorStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const maybeStatus = (error as { status?: unknown }).status;
  return typeof maybeStatus === 'number' ? maybeStatus : undefined;
}

export function isRetryableOrFallbackGeminiError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status && [404, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }

  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('429') ||
    msg.includes('404') ||
    msg.includes('service unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('not found') ||
    msg.includes('resource exhausted') ||
    msg.includes('fetch failed')
  );
}

function isTransientCapacityError(error: unknown): boolean {
  const status = getErrorStatus(error);
  if (status && [429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('service unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded')
  );
}

async function generateWithTimeout(
  genAI: GoogleGenerativeAI,
  modelName: string,
  baseUrl: string | undefined,
  prompt: string,
  timeoutMs: number
): Promise<string> {
  const model = genAI.getGenerativeModel(
    {
      model: modelName,
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.1,
      },
    },
    baseUrl ? { baseUrl } : undefined
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`AI classification timed out after ${timeoutMs}ms`)),
      timeoutMs
    );
  });

  try {
    const result = await Promise.race([
      model.generateContent(prompt),
      timeoutPromise,
    ]);
    return result.response.text();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function classifyNoteWithGemini(
  content: string,
  existingCategories: { name: string; emoji: string }[]
): Promise<CategoryClassification> {
  const { apiKey, baseUrl, configuredModel } = getGeminiEnv();
  if (!apiKey) {
    throw new Error('GOOGLE_AI_API_KEY is not configured');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const modelCandidates = Array.from(
    new Set(
      configuredModel
        ? [configuredModel, ...DEFAULT_MODEL_CANDIDATES]
        : DEFAULT_MODEL_CANDIDATES
    )
  );

  const categoriesFormatted = existingCategories
    .map((c) => `- ${c.name} ${c.emoji}`)
    .join('\n');

  const prompt = `You are a note classifier for a quick-capture app called BrainBook.

Given a user's note and their list of existing categories, classify the note into the BEST matching category.

RULES:
1. If the note clearly fits an existing category, return that category name and its emoji. Set "isNew": false.
2. If the note does NOT fit any existing category well, suggest a NEW category name (lowercase, concise, hyphenated if multi-word) and a fitting emoji. Set "isNew": true.
3. If unsure or if it's generic, use the existing "misc" category (emoji 📝).
4. Always respond with strict JSON only.

EXISTING CATEGORIES (with emoji):
${categoriesFormatted}

USER NOTE:
"${content.replace(/"/g, '\\"')}"

Respond with exactly this JSON structure:
{
  "category": "category-name",
  "emoji": "emoji",
  "isNew": false
}`;

  const deadline = Date.now() + TOTAL_TIMEOUT_MS;
  let lastError: unknown;

  for (const modelName of modelCandidates) {
    // Retry once on transient 503/429 before moving to the next fallback model
    const maxAttemptsForModel = 2;

    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt += 1) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) break;

      try {
        const responseText = await generateWithTimeout(
          genAI,
          modelName,
          baseUrl,
          prompt,
          remainingMs
        );
        const parsed = JSON.parse(responseText.trim());

        if (!parsed.category) {
          throw new Error('Invalid classification result');
        }

        return {
          category: parsed.category.toLowerCase().trim(),
          emoji: parsed.emoji || '📝',
          isNew: Boolean(parsed.isNew),
        };
      } catch (error) {
        lastError = error;

        if (!isRetryableOrFallbackGeminiError(error)) {
          // Non-retryable parse/validation error -> fall back directly to misc
          console.error('Gemini classification error or timeout:', error);
          return {
            category: 'misc',
            emoji: '📝',
            isNew: false,
          };
        }

        // Wait briefly before retrying the same model on transient capacity overload
        if (
          attempt < maxAttemptsForModel &&
          isTransientCapacityError(error) &&
          deadline - Date.now() > RETRY_BASE_DELAY_MS * 2
        ) {
          const jitter = Math.floor(Math.random() * 250);
          await new Promise((resolve) =>
            setTimeout(resolve, RETRY_BASE_DELAY_MS + jitter)
          );
          continue;
        }

        // Otherwise break inner loop to try the next fallback model
        break;
      }
    }

    if (Date.now() >= deadline) break;
  }

  console.error('Gemini classification error or timeout:', lastError);
  return {
    category: 'misc',
    emoji: '📝',
    isNew: false,
  };
}
