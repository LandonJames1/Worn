// Stands in for Claude in automated tests only. The photo's own bytes choose the answer: "fake:credit" inside a photo
// gives the error for an account without credit, and so on. Any other garment is a boxy navy and white striped shirt.
const errors: Record<string, [number, string, string]> = {
  credit: [402, 'billing_error', 'Your credit balance is too low to access the Anthropic API.'],
  key: [401, 'authentication_error', 'invalid x-api-key'],
  image: [400, 'invalid_request_error', 'Could not process image'],
};
export const fakeClaude: typeof fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body));
  const image = Buffer.from(body.messages[0].content[0].source.data, 'base64').toString('latin1');
  const asked = image.match(/fake:(\w+)/)?.[1] ?? '';
  const json = (status: number, value: unknown) =>
    new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });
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
