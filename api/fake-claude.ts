// Stands in for Claude in automated tests only. The photo's own bytes choose the answer: "fake:credit" inside a photo
// gives the error for an account without credit, and so on. Any other garment is a boxy navy and white striped shirt.
const errors: Record<string, [number, string, string]> = {
  credit: [402, 'billing_error', 'Your credit balance is too low to access the Anthropic API.'],
  key: [401, 'authentication_error', 'invalid x-api-key'],
  image: [400, 'invalid_request_error', 'Could not process image'],
};
const json = (status: number, value: unknown) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });

// In the chat, the words of the last message choose the answer. The reply says what Claude was given, so tests can check it.
type Block = { type: string; text?: string; cache_control?: object };
async function fakeChat(body: { model: string; messages: { role: string; content: string | Block[] }[] }) {
  const first = body.messages[0].content as Block[];
  const last = body.messages.at(-1)!.content as Block[];
  const usage = { input_tokens: 100, cache_creation_input_tokens: 1000, cache_read_input_tokens: 10000, output_tokens: 200 };
  // "fake:trip Rome Italy 2027-05-03 2027-05-09" looks up the weather there first, as Claude would.
  const looked = last[0]?.type === 'tool_result' ? (last[0] as Block & { content: string }).content : '';
  const said = (body.messages.findLast((m) => m.role === 'user' && (m.content as Block[]).at(-1)!.type === 'text')!.content as Block[]).at(-1)!.text!;
  const asked = said.match(/fake:(\w+)/)?.[1] ?? '';
  if (errors[asked]) {
    const [status, type, message] = errors[asked];
    return json(status, { type: 'error', error: { type, message } });
  }
  if (asked === 'slow') await new Promise((r) => setTimeout(r, 12_000));
  const [, city, region, start, end] = said.match(/fake:(?:trip|loop) (\S+) (\S+) (\S+) (\S+)/) ?? [];
  if ((asked === 'trip' && !looked) || asked === 'loop') {
    return json(200, {
      id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, stop_reason: 'tool_use', stop_sequence: null, usage,
      content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'tool_use', id: 'toolu_1', name: 'weather', input: { city, region, start, end } }],
    });
  }
  const saved = last.at(-2)?.text?.match(/(\d+)\. Rome,/)?.[1] ?? (body.messages.at(-3)?.content as Block[] | undefined)?.at(-2)?.text?.match(/(\d+)\. Rome,/)?.[1];
  const turns = body.messages.map((m) => m.role[0]).join('');
  const pieces = first[0].text!.split('\n').slice(1);
  const answer = {
    reply: asked === 'echo' ? JSON.stringify({ turns, pieces, sheets: first.filter((b) => b.type === 'image').length, looks: first.filter((b) => b.text?.startsWith('Outfits I like')).map((b) => b.text), cached: first.findIndex((b) => b.cache_control), now: last.at(-2)!.text, before: body.messages.at(-2)?.content }) : looked || `You said: ${said}`,
    cards: [
      { kind: 'outfit', name: 'Easy Weekend', items: [2, 1, 1, 999, 0], note: 'The colors sit well together.' },
      { kind: 'items', name: 'Nearly The Same', items: [1], note: 'These do the same job.' },
      { kind: 'items', name: 'Not Real', items: [999], note: 'Made up.' },
    ].filter((c) => !looked || c.kind === 'outfit'),
    trip: looked ? { saved: saved ? Number(saved) : null, destination: city, start, end, extras: [3, 1, 999] } : null,
    remember: asked === 'remember' ? ' I never  wear yellow ' : null,
  };
  return json(200, {
    id: 'msg_fake', type: 'message', role: 'assistant', model: body.model,
    content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: asked === 'broken' ? '{"reply":' : JSON.stringify(answer) }],
    stop_reason: asked === 'refusal' ? 'refusal' : asked === 'schema' ? 'schema_enforcement_failed' : 'end_turn', stop_sequence: null,
    usage,
  });
}

export const fakeClaude: typeof fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body));
  if (body.model !== 'claude-haiku-5-5') return fakeChat(body);
  const image = Buffer.from(body.messages[0].content[0].source.data, 'base64').toString('latin1');
  const asked = image.match(/fake:(\w+)/)?.[1] ?? '';
  if (errors[asked]) {
    const [status, type, message] = errors[asked];
    return json(status, { type: 'error', error: { type, message } });
  }
  const unsure = Object.fromEntries(Object.keys(body.output_config.format.schema.properties).map((f) => [f, f === 'color' ? ['Unsure'] : 'Unsure']));
  const answers: Record<string, object> = {
    unsure: { color: ['Purplish', 'Unsure'] },
    // Things that do not go together, or do not fit, must be left out.
    odd: { type: 'Jeans', fit: 'Boxy', sleeves: 'Long sleeve', brand: 'x'.repeat(200), material: '100% cotton', name: 'Jeans' },
    '': 'size' in unsure ? { brand: 'Gap', size: 'M', material: '80% cotton, 20%\n polyester' }
      : { type: 'Shirt', fit: 'Boxy', sleeves: 'Short sleeve', color: ['Navy', 'White', 'Navy', 'Purplish'], pattern: 'Striped', material: 'Nylon, water resistant', name: 'Navy Rain Shirt' },
  };
  const answer = { ...unsure, ...(answers[asked] ?? {}) };
  return json(200, {
    id: 'msg_fake', type: 'message', role: 'assistant', model: body.model,
    content: [{ type: 'text', text: asked === 'broken' ? '{"type":' : JSON.stringify(answer) }],
    stop_reason: asked === 'refusal' ? 'refusal' : 'end_turn', stop_sequence: null,
    usage: { input_tokens: 600, output_tokens: 30 },
  });
};
