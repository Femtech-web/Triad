import { askModel } from './openrouter.js';
import type { ModelReply } from './openrouter.js';

// Tencent Hunyuan (hy4) through OpenRouter, pinned to Tencent as the provider with no fallback to another host, so every
// answer is served by Tencent. Reasoning is off (hy4 can otherwise spend its whole budget thinking and return nothing).

export const HUNYUAN_MODEL = 'tencent/hy4';
export const HUNYUAN = { id: HUNYUAN_MODEL, provider: 'Tencent' };

export type HunyuanReply<T> = ModelReply<T>;

export async function askHunyuan<T>(system: string, user: string, schema: { name: string; schema: Record<string, unknown> }, validate: (value: T) => string | null = () => null): Promise<HunyuanReply<T>> {
  return askModel(HUNYUAN, system, user, schema, validate);
}
