import Anthropic from '@anthropic-ai/sdk';
import { CHOICES, FROM_GARMENT, FROM_LABEL, SUGGESTED, TEXT_LIMIT, VISIBLE_MATERIALS, suits } from '../shared/lists';
import type { Suggestion } from '../shared/lists';
import { fakeClaude } from './fake-claude';

// The cheapest current model. It is enough to describe one piece of clothing or read a label.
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
const GARMENT = `You label photos for a personal wardrobe app. Describe the one main piece of clothing in the photo.
The plain background is not part of it. If someone is wearing it, ignore them and their other clothes.
fit is the cut of the piece, judged from its shape. Boxy is wide, straight, and short. Baggy is oversized all over. Tight, Regular, and Boxy are only for tops and layers. Skinny, Straight, Wide leg, and Flared are only for jeans, pants, and shorts.
sleeves is only for tops.
color is the main color of the fabric. Use Multicolor only when no single color stands out.
pattern is Graphic for a printed picture, large logo, or words, and Solid for plain fabric, even with a small logo.
brand only counts if its name is readable or its logo is unmistakable in the photo. Never work it out from the style.
material only counts if it is plain to see. Never guess what a fabric is made of.
Answer ${UNSURE} for anything that does not apply or that you cannot see clearly.`;
const LABEL = `You read clothing labels for a personal wardrobe app. Copy only what is printed on the label in the photo.
size is the size as printed. If several countries are listed, give the US one.
material is the fabric content in English, such as 80% cotton, 20% polyester. If parts differ, name each, such as Shell: 100% nylon, Lining: 100% polyester. Keep it under ${TEXT_LIMIT} characters.
Answer ${UNSURE} for anything that is missing or that you cannot read with certainty. Never guess.`;
const word = { type: 'string' };
const oneOf = (list: readonly string[]) => ({ type: 'string', enum: [...list, UNSURE] });
const schema = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const ASK = {
  garment: {
    system: GARMENT, fields: FROM_GARMENT,
    schema: schema(Object.fromEntries(FROM_GARMENT.map((f) => [f, f === 'material' ? oneOf(VISIBLE_MATERIALS) : f === 'brand' ? word : oneOf(CHOICES[f]!)]))),
  },
  label: { system: LABEL, fields: FROM_LABEL, schema: schema(Object.fromEntries(FROM_LABEL.map((f) => [f, word]))) },
};
export type PhotoKind = keyof typeof ASK;
export const NOTHING = Object.fromEntries(SUGGESTED.map((f) => [f, null])) as Suggestion;

export type Usage = { model: string; input: number; output: number; dollars: number };

// A photo Claude cannot answer about gives blanks, so it is not paid for again.
export async function suggestDetails(jpegBase64: string, kind: PhotoKind): Promise<{ suggestion: Suggestion; usage: Usage }> {
  const ask = ASK[kind];
  const reply = await claude!.messages.create({
    model: MODEL,
    max_tokens: 300,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low', format: { type: 'json_schema', schema: ask.schema } },
    system: ask.system,
    messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } }] }],
  });
  const { input_tokens: input, output_tokens: output } = reply.usage;
  const usage = { model: MODEL, input, output, dollars: input * DOLLARS_PER_TOKEN.input + output * DOLLARS_PER_TOKEN.output };
  let answer: Record<string, unknown> = {};
  if (reply.stop_reason === 'end_turn') {
    const text = reply.content.find((b) => b.type === 'text')?.text ?? '';
    try { answer = JSON.parse(text) ?? {}; } catch { /* Left blank. */ }
  }
  const suggestion = { ...NOTHING };
  // The type comes first, because it decides which fits and sleeves make sense.
  for (const f of ask.fields) {
    const raw = answer[f];
    const value = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
    const choices = kind === 'garment' && f === 'material' ? VISIBLE_MATERIALS : CHOICES[f];
    const good = choices ? choices.includes(value) : value.length <= TEXT_LIMIT && !/^(unsure|unknown|none|n\/a)?\.?$/i.test(value);
    if (good && suits(f, value, suggestion.type)) suggestion[f] = value;
  }
  return { suggestion, usage };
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
