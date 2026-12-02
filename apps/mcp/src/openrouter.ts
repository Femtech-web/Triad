import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// One chat completion through OpenRouter, held to a JSON schema, for any model. A provider can be pinned with no fallback,
// so every answer is served by that provider. Reasoning is off and the schema also goes in the prompt: constrained
// decoding alone does not show the model the field descriptions.

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

// `temperature: false` for models that take no sampling settings; `reasoning` for models that cannot answer without it.
export interface ModelSpec { id: string; provider?: string; temperature?: false; reasoning?: 'low' }
export interface ModelReply<T> {
  value: T; id: string; model: string; provider: string; rejected: string[]; attempts: number; latencyMs: number;
  usage: { promptTokens: number; completionTokens: number; costUsd: number | null };
}

async function apiKey(): Promise<string> {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  try { return (await readFile(resolve(import.meta.dirname, '../../../.secrets/openrouter.key'), 'utf8')).trim(); }
  catch { throw new Error('Set OPENROUTER_API_KEY or put the key in .secrets/openrouter.key.'); }
}

// Constrained decoding can run into a stream of blank lines until the token limit, which leaves broken JSON. Such a
// reply, or one that `validate` rejects, is asked again, at most twice, as a plain JSON object with a little
// temperature, since the same request at temperature 0 would fail the same way. Usage and time add up. A rate limit is
// the account's, not the model's: it is waited out, and the wait is not counted as the model's time.
export async function askModel<T>(spec: ModelSpec, system: string, user: string, schema: { name: string; schema: Record<string, unknown> }, validate: (value: T) => string | null = () => null, maxTokens = 2000): Promise<ModelReply<T>> {
  const key = await apiKey();
  let latencyMs = 0;
  const post = async (body: string) => {
    for (let waits = 0; ; waits++) {
      const started = Date.now();
      const response = await fetch(ENDPOINT, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', 'x-title': 'Triad' }, body });
      if (response.status !== 429 || waits >= 8) { latencyMs += Date.now() - started; return response; }
      await sleep(Math.max(Number(response.headers.get('retry-after')) || 0, 15) * 1000);
    }
  };
  const usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 as number | null };
  const problems: string[] = [];
  for (const attempt of [0, 1, 2]) {
    const strict = attempt === 0;
    const response = await post(JSON.stringify({
      model: spec.id, ...(spec.temperature === false ? {} : { temperature: strict ? 0 : 0.3 }), max_tokens: maxTokens,
      provider: spec.provider ? { order: [spec.provider], allow_fallbacks: false, require_parameters: true } : { require_parameters: true },
      reasoning: spec.reasoning ? { effort: spec.reasoning } : { enabled: false },
      response_format: strict ? { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } } : { type: 'json_object' },
      usage: { include: true },
      messages: [
        { role: 'system', content: `${system}\nReply with one compact JSON object, no blank lines, matching this JSON schema:\n${JSON.stringify(schema.schema)}` },
        { role: 'user', content: user },
      ],
    }));
    const data = await response.json().catch(() => ({})) as {
      id?: string; model?: string; provider?: string; error?: { message?: string };
      choices?: { message?: { content?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
    };
    const content = data.choices?.[0]?.message?.content;
    if (!response.ok || !content) throw new Error(`${spec.id}: ${data.error?.message ?? `HTTP ${response.status}, no answer`}`);
    if (spec.provider && data.provider !== spec.provider) throw new Error(`${spec.id} was served by ${data.provider ?? 'an unknown provider'}, not ${spec.provider}.`);
    usage.promptTokens += data.usage?.prompt_tokens ?? 0;
    usage.completionTokens += data.usage?.completion_tokens ?? 0;
    usage.costUsd = usage.costUsd !== null && data.usage?.cost !== undefined ? usage.costUsd + data.usage.cost : null;
    let value: T;
    try { value = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T; } catch {
      problems.push(`broken JSON, ${content.length} characters, finish ${data.choices?.[0]?.finish_reason ?? 'unknown'}`);
      continue;
    }
    const problem = validate(value);
    if (!problem) {
      return { value, id: data.id ?? '', model: data.model ?? spec.id, provider: data.provider ?? 'unknown', rejected: problems, attempts: attempt + 1, latencyMs, usage };
    }
    problems.push(problem);
  }
  throw new Error(`${spec.id} gave no usable answer in three attempts: ${problems.join('; ')}.`);
}
