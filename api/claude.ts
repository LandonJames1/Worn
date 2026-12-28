import Anthropic from '@anthropic-ai/sdk';
import { CHOICES, SUGGESTED } from '../shared/lists';
import type { Suggestion } from '../shared/lists';
import { fakeClaude } from './fake-claude';

// The cheapest current model. It is enough to name a type, a color, and a pattern.
const MODEL = 'claude-haiku-5-5';
const DOLLARS_PER_TOKEN = { input: 0.1 / 1e6, output: 0.5 / 1e6 };
export const MONTHLY_LIMIT_DOLLARS = 5;

// Automated tests use made-up answers, so they never cost anything.
const fake = process.env.CLAUDE_FAKE === 'yes';
export const claudeReady = fake || !!process.env.ANTHROPIC_API_KEY;
const claude = claudeReady
  ? new Anthropic({ timeout: 30_000, maxRetries: 1, ...(fake && { apiKey: 'fake', fetch: fakeClaude }) })
  : null;

const UNSURE = 'Unsure';
const INSTRUCTIONS = `You label photos for a personal wardrobe app. Describe the one main piece of clothing in the photo.
The plain background is not part of it. If someone is wearing it, ignore them and their other clothes.
color is the main color of the fabric. Use Multicolor only when no single color stands out.
pattern is Graphic for a printed picture, large logo, or words, and Solid for plain fabric, even with a small logo.
Answer ${UNSURE} for anything you cannot see clearly. Never guess.`;
const SCHEMA = {
  type: 'object',
  properties: Object.fromEntries(SUGGESTED.map((f) => [f, { type: 'string', enum: [...CHOICES[f]!, UNSURE] }])),
  required: [...SUGGESTED],
  additionalProperties: false,
};

export type Usage = { model: string; input: number; output: number; dollars: number };

// A photo Claude cannot answer about gives blanks, so it is not paid for again.
export async function suggestDetails(jpegBase64: string): Promise<{ suggestion: Suggestion; usage: Usage }> {
  const reply = await claude!.messages.create({
    model: MODEL,
    max_tokens: 200,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: INSTRUCTIONS,
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } }] }],
  });
  const { input_tokens: input, output_tokens: output } = reply.usage;
  const usage = { model: MODEL, input, output, dollars: input * DOLLARS_PER_TOKEN.input + output * DOLLARS_PER_TOKEN.output };
  let answer: Record<string, unknown> = {};
  if (reply.stop_reason === 'end_turn') {
    const text = reply.content.find((b) => b.type === 'text')?.text ?? '';
    try { answer = JSON.parse(text) ?? {}; } catch { /* Left blank. */ }
  }
  const pick = (f: (typeof SUGGESTED)[number]) => {
    const value = answer[f];
    return typeof value === 'string' && CHOICES[f]!.includes(value) ? value : null;
  };
  return { suggestion: { type: pick('type'), color: pick('color'), pattern: pick('pattern') }, usage };
}

// Says what went wrong in plain words. "blank" means this one photo was refused, so there is no point in asking again.
export function explain(e: unknown): { error: string; blank?: boolean } {
  if (!(e instanceof Anthropic.APIError)) return { error: 'Claude could not be reached. Try again in a minute.' };
  const said = e.message.toLowerCase();
  if (e.status === 402 || said.includes('credit balance')) return { error: 'Your Claude account is out of credit. Everything else in the app still works.' };
  if (e.errorCode === 'enforced_spend_limit_reached' || said.includes('usage limits')) return { error: 'Your Claude account reached its spending limit. Everything else in the app still works.' };
  if (e.status === 401 || e.status === 403) return { error: 'Claude did not accept the key. It may have been deleted or typed wrong.' };
  if (e.status === 400 && said.includes('image')) return { error: 'Claude could not read this photo', blank: true };
  return { error: 'Claude is not responding. Try again in a minute.' };
}
