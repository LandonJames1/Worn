import Anthropic from '@anthropic-ai/sdk';
import type { Product } from '../shared/shop';
import { claude } from './claude';
import type { Usage } from './claude';
import { fakeShop } from './fake-shop';
import { readShopPage, webAddress } from './shop-page';

// Finds real examples of something Claude suggested buying: Claude searches the web, then the photo and price are read from each store's page.
// The cheapest model is enough, since it only has to search. If it is not allowed to, the chat's model does it.
const MODELS = [
  { model: 'claude-haiku-5-5', input: 0.1 / 1e6, output: 0.5 / 1e6 },
  { model: 'claude-sonnet-5-6', input: 2 / 1e6, output: 10 / 1e6 },
];
const DOLLARS_PER_SEARCH = 0.01;
const MOST_PAGES = 10;
const MOST_PRODUCTS = 6;
const MOST_BYTES = 3_000_000;
const HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; personal wardrobe app)', accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' };
const get: typeof fetch = process.env.CLAUDE_FAKE === 'yes' ? fakeShop : fetch;

async function search(words: string, paid: (usage: Usage) => Promise<unknown>): Promise<string[]> {
  for (const [i, { model, input, output }] of MODELS.entries()) {
    let reply: Anthropic.Message;
    try {
      reply = await claude!.messages.create({
        model, max_tokens: 2000, output_config: { effort: 'low' },
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 1, user_location: { type: 'approximate', country: 'US' } }],
        messages: [{ role: 'user', content: `Search the web once for online store pages that each sell one product matching: ${words}. Prefer the product's own page over lists, reviews, and articles. After the search, answer only "Done".` }],
      }, { timeout: 45_000, maxRetries: 0 });
    } catch (e) {
      if (i + 1 < MODELS.length && e instanceof Anthropic.APIError && e.status === 400 && !/not enabled|credit|usage limits/i.test(e.message)) {
        console.warn('Web search refused for', model, e.message);
        continue;
      }
      throw e;
    }
    const u = reply.usage;
    await paid({ model, input: u.input_tokens, output: u.output_tokens, dollars: u.input_tokens * input + u.output_tokens * output + (u.server_tool_use?.web_search_requests ?? 0) * DOLLARS_PER_SEARCH });
    return reply.content.flatMap((b) => {
      if (b.type !== 'web_search_tool_result') return [];
      if (Array.isArray(b.content)) return b.content.map((r) => r.url);
      console.warn('Web search failed:', b.content.error_code);
      return [];
    });
  }
  return [];
}

// Follows redirects one at a time, so each address is checked before it is opened.
async function open(address: string): Promise<Product | null> {
  const signal = AbortSignal.timeout(7000);
  let url: string | null = address;
  for (let hop = 0; url && hop < 5; hop++) {
    const res: Response = await get(url, { headers: HEADERS, redirect: 'manual', signal });
    if (res.status >= 300 && res.status < 400) {
      void res.body?.cancel().catch(() => {});
      url = webAddress(res.headers.get('location'), url);
      continue;
    }
    if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('html')) {
      void res.body?.cancel().catch(() => {});
      return null;
    }
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    let html = '';
    for (let size = 0; size < MOST_BYTES;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      html += decoder.decode(value, { stream: true });
    }
    void reader.cancel().catch(() => {});
    return readShopPage(html, url);
  }
  return null;
}

export async function findProducts(words: string, paid: (usage: Usage) => Promise<unknown>): Promise<Product[]> {
  const found = (await search(words, paid)).map((u) => webAddress(u)?.split('#')[0]).filter((u) => !!u) as string[];
  const pages = await Promise.all([...new Set(found)].slice(0, MOST_PAGES).map((u) => open(u).catch(() => null)));
  const products = pages.filter((p) => !!p);
  return products.filter((p, i) => products.findIndex((x) => x.photo === p.photo || x.url === p.url) === i).slice(0, MOST_PRODUCTS);
}
