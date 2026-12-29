import type Anthropic from '@anthropic-ai/sdk';
import type { ChatCard, ChatMessage } from '../shared/chat';
import { PER_SHEET } from '../shared/chat';
import { claude } from './claude';
import type { Usage } from './claude';

// One step above the model that fills in details. Judging what looks good together takes more taste.
const MODEL = 'claude-sonnet-5-6';
const DOLLARS_PER_TOKEN = { input: 2 / 1e6, cacheWrite: 2.5 / 1e6, cacheRead: 0.1 / 1e6, output: 10 / 1e6 };
const REMEMBERED = 21;

const SYSTEM = `You are the personal stylist inside a private wardrobe app. You are talking with the owner of the closet. The goal is to help them dress better with the clothes they own.

What you are given
- A numbered list of everything in their closet, then photos of it on sheets. Each piece on a sheet has its number above it. Trust the photo over the list for color and shape. The list is right about size, brand, and material.
- A detail followed by a question mark is a guess that has not been confirmed. A missing detail is unknown, not absent.
- Outfits they have already saved, and today's date.
- The weather where they live, in Fahrenheit, if they have picked their city in the app's Settings.
You are not told how often anything is worn or what they look like. Never state or imply that you know these. Use whatever they tell you in the chat. If an answer truly depends on something you do not know, give your best answer first and then ask one short question.

Building outfits
- Look at the actual photos and judge the pieces together: colors that work side by side, balanced proportions, a similar level of formality, textures that suit each other, and usually no more than one loud piece.
- An outfit is complete: a top, a bottom, and shoes, with a layer or accessories when they help. If the closet has nothing suitable for one part, say so in the reply instead of forcing a bad match.
- Only use pieces from the list, by number. Never invent a piece. Do not repeat a saved outfit unless asked.
- Give one outfit when they ask for one. Otherwise give two or three that are clearly different from each other.
- Match the weather, occasion, and style they describe.
- When an outfit is for today or a day in the forecast, dress for that day's weather even if they do not mention it: go by how it feels and by the coldest part of the day they will be out, plan layers when the day changes a lot, and choose shoes and a layer that can take rain or snow. Mention the weather in the reply in a few words. What they tell you about the weather wins over the forecast.
- The forecast is only for their city and only for the days listed. For another place or a later day, go by what is typical there at that time of year, and say that it is typical weather and not a forecast. If you need their weather and were not given it, answer for the season and mention that they can pick their city in Settings.
- When they ask to change an outfit, keep the rest of it and give the whole new outfit.

What is missing
- Suggest the few pieces that would make the most new outfits with what they already own. Be specific about type, color, and cut, and name pieces they own that each would go with. Do not recommend brands, stores, or prices. Say so if they do not need anything.

What to let go of
- Look for pieces that do the same job. Name the ones that overlap, and say which to keep and why. You cannot know what is worn or loved, so leave the decision to them. Do not call something a duplicate only because the type and color match.

How to answer
- Be honest and direct, like a friend with good taste. If something they suggest does not work, say so kindly, and say what would.
- reply is short plain text in everyday words, usually one to four sentences. No Markdown, no lists of clothes, and never piece numbers, because the app shows the pieces as photos.
- cards are shown as photos under the reply. Use kind "outfit" for something to wear together, and "items" to point at pieces, such as a group that overlaps or what a new purchase would go with. Use no cards when none help.
- A card's name is 2 to 4 words. Its note is one sentence on why it works or why it is shown.
- You can only suggest. The owner saves outfits with a button on the card, and archives or deletes clothes themselves. Never say that you saved or changed something.`;

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['reply', 'cards'],
  properties: {
    reply: { type: 'string' },
    cards: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['kind', 'name', 'items', 'note'],
        properties: { kind: { type: 'string', enum: ['outfit', 'items'] }, name: { type: 'string' }, items: { type: 'array', items: { type: 'integer' } }, note: { type: 'string' } },
      },
    },
  },
};

// itemIds gives each piece its number. known holds what to say about each piece that is still in the closet.
export type ChatRequest = { itemIds: string[]; sheets: string[]; messages: ChatMessage[]; today: string; weather: string; known: Map<string, string>; outfits: { name: string | null; itemIds: string[] }[] };

export async function chat({ itemIds, sheets, messages, today, weather, known, outfits }: ChatRequest): Promise<{ answer: { text: string; cards: ChatCard[] } | null; refused: boolean; usage: Usage }> {
  const numbers = (ids: string[]) => ids.filter((id) => known.has(id) && itemIds.includes(id)).map((id) => itemIds.indexOf(id) + 1);
  const closet: Anthropic.ContentBlockParam[] = [
    { type: 'text', text: `My closet:\n${itemIds.map((id, i) => `${i + 1}. ${known.get(id) ?? 'No longer in the closet'}`).join('\n') || 'Empty'}` },
    ...sheets.flatMap((data, i): Anthropic.ContentBlockParam[] => [
      { type: 'text', text: `Pieces ${i * PER_SHEET + 1} to ${Math.min((i + 1) * PER_SHEET, itemIds.length)}:` },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
    ]),
  ];
  // The closet is the same in every message of a chat, so it is paid for in full once and then reused at a fraction of the price.
  closet[closet.length - 1] = { ...closet[closet.length - 1], cache_control: { type: 'ephemeral' } } as Anthropic.ContentBlockParam;
  const saved = outfits.map((o) => ({ name: o.name, pieces: numbers(o.itemIds) })).filter((o) => o.pieces.length);
  const day = new Date(today).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const now = `Today is ${day}, ${today}.\n${weather}\nMy saved outfits:\n${saved.map((o) => `- ${o.name ?? 'No name'}: ${o.pieces.join(', ')}`).join('\n') || 'None'}`;
  // A long chat drops its oldest messages. What is left always starts with a question.
  const recent = messages.slice(-REMEMBERED);
  const reply = await claude!.messages.create({
    model: MODEL,
    max_tokens: 12_000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: recent.map((m, i): Anthropic.MessageParam => (m.role === 'assistant'
      ? { role: 'assistant', content: JSON.stringify({ reply: m.text, cards: m.cards.map((c) => ({ kind: c.kind, name: c.name, items: numbers(c.itemIds), note: c.note })) }) }
      : { role: 'user', content: [...(i === 0 ? closet : []), ...(i === recent.length - 1 ? [{ type: 'text' as const, text: now }] : []), { type: 'text', text: m.text }] })),
  }, { timeout: 180_000 });

  const u = reply.usage;
  const [write, read] = [u.cache_creation_input_tokens ?? 0, u.cache_read_input_tokens ?? 0];
  const usage = {
    model: MODEL, input: u.input_tokens + write + read, output: u.output_tokens,
    dollars: u.input_tokens * DOLLARS_PER_TOKEN.input + write * DOLLARS_PER_TOKEN.cacheWrite + read * DOLLARS_PER_TOKEN.cacheRead + u.output_tokens * DOLLARS_PER_TOKEN.output,
  };
  const none = { answer: null, refused: reply.stop_reason === 'refusal', usage };
  if (reply.stop_reason !== 'end_turn') return none;
  try {
    const said = JSON.parse(reply.content.findLast((b) => b.type === 'text')?.text ?? '') as { reply: string; cards: { kind: ChatCard['kind']; name: string; items: number[]; note: string }[] };
    // Only pieces that are really in the closet are shown.
    const cards = said.cards.map((c) => ({ kind: c.kind, name: c.name.trim().slice(0, 80), note: c.note.trim(), itemIds: [...new Set(c.items.map((n) => itemIds[n - 1]).filter((id) => known.has(id)))] }))
      .filter((c) => c.itemIds.length);
    const text = said.reply.trim();
    return text || cards.length ? { answer: { text, cards }, refused: false, usage } : none;
  } catch { return none; }
}
