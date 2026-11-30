import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Tencent Hunyuan (hy4) through OpenRouter, pinned to Tencent as the provider with no fallback to another host, so every
// answer is served by Tencent. Reasoning is off (hy4 can otherwise spend its whole budget thinking and return nothing)
// and replies are held to a JSON schema. The schema also goes in the prompt: constrained decoding alone does not show
// the model the field descriptions.

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
export const HUNYUAN_MODEL = 'tencent/hy4';

export interface HunyuanReply<T> {
  value: T; id: string; model: string; provider: string; rejected: string[];
  usage: { promptTokens: number; completionTokens: number; costUsd: number | null };
}

async function apiKey(): Promise<string> {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  try { return (await readFile(resolve(import.meta.dirname, '../../../.secrets/openrouter.key'), 'utf8')).trim(); }
  catch { throw new Error('Set OPENROUTER_API_KEY or put the key in .secrets/openrouter.key.'); }
}

// Constrained decoding can run into a stream of blank lines until the token limit, which leaves broken JSON. Such a
// reply, or one that `validate` rejects, is asked again, at most twice, as a plain JSON object with a little
// temperature, since the same request at temperature 0 would fail the same way. Usage adds up.
export async function askHunyuan<T>(system: string, user: string, schema: { name: string; schema: Record<string, unknown> }, validate: (value: T) => string | null = () => null): Promise<HunyuanReply<T>> {
  const key = await apiKey();
  const usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 as number | null };
  const problems: string[] = [];
  for (const attempt of [0, 1, 2]) {
    const strict = attempt === 0;
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Triad' },
      body: JSON.stringify({
        model: HUNYUAN_MODEL, temperature: strict ? 0 : 0.3, max_tokens: 2000,
        provider: { order: ['Tencent'], allow_fallbacks: false, require_parameters: true },
        reasoning: { enabled: false },
        response_format: strict ? { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } } : { type: 'json_object' },
        usage: { include: true },
        messages: [
          { role: 'system', content: `${system}\nReply with one compact JSON object, no blank lines, matching this JSON schema:\n${JSON.stringify(schema.schema)}` },
          { role: 'user', content: user },
        ],
      }),
    });
    const data = await response.json() as {
      id?: string; model?: string; provider?: string; error?: { message?: string };
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const content = data.choices?.[0]?.message?.content;
    if (!response.ok || !content) throw new Error(`Hunyuan: ${data.error?.message ?? `HTTP ${response.status}, no answer`}`);
    if (data.provider !== 'Tencent') throw new Error(`Hunyuan was served by ${data.provider ?? 'an unknown provider'}, not Tencent.`);
    usage.promptTokens += data.usage?.prompt_tokens ?? 0;
    usage.completionTokens += data.usage?.completion_tokens ?? 0;
    usage.costUsd = usage.costUsd !== null && data.usage?.cost !== undefined ? usage.costUsd + data.usage.cost : null;
    let value: T;
    try { value = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T; } catch {
      problems.push(`broken JSON, ${content.length} characters, finish ${data.choices?.[0]?.finish_reason ?? 'unknown'}`);
      continue;
    }
    const problem = validate(value);
    if (!problem) return { value, id: data.id ?? '', model: data.model ?? HUNYUAN_MODEL, provider: data.provider, rejected: problems, usage };
    problems.push(problem);
  }
  throw new Error(`Hunyuan gave no usable answer in three attempts: ${problems.join('; ')}.`);
}
