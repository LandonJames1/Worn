// Stands in for online stores in automated tests only.
export const FAKE_PAGES = ['https://shop.example/blazer', 'https://shop.example/moved', 'https://blocked.example/x', 'https://shop.example/list', 'https://127.0.0.1/secret', 'https://shop.example/blazer#again', 'https://other.example/coat', 'https://slow.example/x', 'https://third.example/jacket', 'https://fourth.example/jacket'];
const page = (name: string, photo: string, price?: number) => `<html><head><meta property="og:type" content="product"><meta property="og:image" content="${photo}">
  <script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name, offers: price ? { price, priceCurrency: 'USD' } : undefined })}</script></head></html>`;
export const fakeShop: typeof fetch = async (input) => {
  const url = String(input);
  const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (url === 'https://shop.example/blazer') return html(page('Navy Blazer', '/photos/1.jpg', 120));
  if (url === 'https://shop.example/moved') return new Response(null, { status: 302, headers: { location: 'https://169.254.1.1/inside' } });
  if (url === 'https://shop.example/list') return html('<title>All blazers</title>');
  if (url === 'https://other.example/coat') return html(page('Broken Photo Blazer', 'https://other.example/photos/broken.jpg'));
  if (url === 'https://third.example/jacket') return html(page('Knit Blazer', 'https://third.example/photos/3.jpg', 89.5));
  if (url === 'https://fourth.example/jacket') return html(page('Wool Blazer', 'https://fourth.example/photos/4.jpg'));
  if (url === 'https://slow.example/x') throw new DOMException('Too slow', 'TimeoutError');
  return new Response('No', { status: 403 });
};
