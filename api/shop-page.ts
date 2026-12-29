import type { Product } from '../shared/shop';

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', reg: '®', trade: '™', eacute: 'é' };
const decode = (s: string) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, word) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? (code < 0x110000 ? String.fromCodePoint(code) : '') : ENTITIES[word] ?? all;
});
const clean = (v: unknown, most = 120) => (typeof v === 'string' || typeof v === 'number' ? decode(String(v)).replace(/\s+/g, ' ').trim().slice(0, most) : '');

// Only ordinary public web addresses. Pages come from a search, so an address could be anything.
export function webAddress(v: unknown, base?: string): string | null {
  try {
    const url = new URL(decode(String(v ?? '')).trim(), base);
    if (url.protocol === 'http:') url.protocol = 'https:';
    const host = url.hostname;
    const named = /^([a-z\d-]+\.)+[a-z][a-z\d-]*$/i.test(host) && !/\.(local|internal|localhost|home|lan|arpa)$/i.test(host);
    return v && url.protocol === 'https:' && named && !url.port && !url.username ? url.href : null;
  } catch { return null; }
}

type Thing = Record<string, unknown>;
const isThing = (v: unknown): v is Thing => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
const isA = (t: Thing, kind: RegExp) => list(t['@type']).some((x) => typeof x === 'string' && kind.test(x));

function money(amount: unknown, currency: unknown): string | null {
  const n = Number(clean(amount).replace(/,/g, ''));
  if (!(n > 0)) return null;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: clean(currency) || 'USD', minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  } catch { return null; }
}

// Reads what a store says about a product for search engines and link previews. Gives null if the page is not one product.
export function readShopPage(html: string, address: string): Product | null {
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const part = (name: RegExp) => { const m = tag.match(name); return m ? m[1] ?? m[2] : undefined; };
    const key = part(/\s(?:property|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/i)?.toLowerCase();
    const value = part(/\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (key && value && !meta.has(key)) meta.set(key, value);
  }
  const things: Thing[] = [];
  for (const [, body] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      for (const t of list(JSON.parse(body))) if (isThing(t)) things.push(t, ...list(t['@graph']).filter(isThing), ...list(t.mainEntity).filter(isThing));
    } catch { /* Some stores write this badly. The link preview may still be enough. */ }
  }
  const product = things.find((t) => isA(t, /^(https?:\/\/schema\.org\/)?(Product|ProductGroup|IndividualProduct)$/));
  if (!product && !/product/i.test(meta.get('og:type') ?? '')) return null;

  const variant = list(product?.hasVariant).find(isThing);
  const pictured = [product?.image, variant?.image].flatMap(list).map((i) => (isThing(i) ? i.url ?? i.contentUrl : i));
  const photo = [meta.get('og:image:secure_url'), meta.get('og:image'), ...pictured].map((p) => webAddress(p, address)).find((p) => !!p);
  const name = clean(product?.name) || clean(meta.get('og:title'));
  if (!photo || !name) return null;

  const offers = [product?.offers, variant?.offers].flatMap(list).filter(isThing).flatMap((o) => [o, ...list(o.offers).filter(isThing)]);
  const prices = offers.map((o) => {
    const spec = list(o.priceSpecification).find(isThing);
    return money(o.price ?? o.lowPrice ?? spec?.price, o.priceCurrency ?? spec?.priceCurrency);
  });
  const price = prices.find((p) => !!p) ?? money(meta.get('product:price:amount') ?? meta.get('og:price:amount'), meta.get('product:price:currency') ?? meta.get('og:price:currency'));
  const store = clean(meta.get('og:site_name'), 40) || new URL(address).hostname.replace(/^www\./, '');
  return { name, store, price: price ?? null, url: address, photo };
}
