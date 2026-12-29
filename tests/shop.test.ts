import { expect, test } from 'vitest';
import { readShopPage, webAddress } from '../api/shop-page';

const at = 'https://www.store.com/p/blazer';
const ld = (o: unknown) => `<script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script>`;

test('only ordinary public addresses are opened', () => {
  for (const bad of ['http://localhost/x', 'https://127.0.0.1/', 'https://2130706433/', 'https://0x7f.1/', 'https://[::1]/', 'https://169.254.169.254/latest', 'https://db.internal/', 'https://printer.local/', 'https://intranet/', 'https://a.com:8080/', 'https://me:pw@a.com/', 'file:///etc/passwd', 'javascript:alert(1)', 'data:image/png;base64,x', '', null, undefined, {}]) expect(webAddress(bad), String(bad)).toBeNull();
  expect(webAddress('http://a.com/x?a=1&amp;b=2')).toBe('https://a.com/x?a=1&b=2');
  expect(webAddress('//cdn.a.com/1.jpg', at)).toBe('https://cdn.a.com/1.jpg');
  expect(webAddress('/1.jpg', at)).toBe('https://www.store.com/1.jpg');
});

test('reads name, store, price, and photo however the store writes them', () => {
  expect(readShopPage(`<meta content='Mr &amp; Co' property='og:site_name'><meta property="og:image" content="//cdn.store.com/a.jpg?w=1&amp;h=2">${ld('{broken')}${ld({ '@graph': [{ '@type': 'WebPage' }, { '@type': ['Product'], name: 'Men&#39;s  Blazer', offers: [{ price: '1,120.00', priceCurrency: 'USD' }] }] })}`, at))
    .toEqual({ name: "Men's Blazer", store: 'Mr & Co', price: '$1,120', url: at, photo: 'https://cdn.store.com/a.jpg?w=1&h=2' });
  expect(readShopPage(ld([{ '@type': 'ProductGroup', name: 'Coat', hasVariant: [{ image: [{ url: '/b.jpg' }], offers: { '@type': 'AggregateOffer', lowPrice: 89.5, priceCurrency: 'GBP' } }] }]), at))
    .toEqual({ name: 'Coat', store: 'store.com', price: '£89.50', url: at, photo: 'https://www.store.com/b.jpg' });
  expect(readShopPage(`<meta property="og:type" content="og:product"><meta property="og:title" content="Men's Jacket"><meta property="og:image" content="https://x.com/c.jpg"><meta property="product:price:amount" content="60"><meta property="product:price:currency" content="USD">`, at))
    .toMatchObject({ name: "Men's Jacket", price: '$60' });
});

test('a missing price stays blank, and pages that are not one product are left out', () => {
  const page = (offers: unknown) => readShopPage(ld({ '@type': 'Product', name: 'Coat', image: 'https://x.com/a.jpg', offers }), at);
  for (const offers of [undefined, null, { price: 0 }, { price: 'call us' }, { price: 5, priceCurrency: '??' }]) expect(page(offers)).toMatchObject({ name: 'Coat', price: null });
  for (const html of ['', '<title>x</title>', '<meta property="og:type" content="website"><meta property="og:title" content="Blazers"><meta property="og:image" content="https://x.com/a.jpg">', ld({ '@type': 'Product', name: 'No photo' }), ld({ '@type': 'Product', image: 'https://x.com/a.jpg' }), ld({ '@type': 'ItemList' }), ld('null')]) expect(readShopPage(html, at)).toBeNull();
});
