// OPTIONAL categorisation proxy for PrudenceMoney.
//
// The mobile app never holds an LLM API key. When EXPO_PUBLIC_CATEGORIZER_URL is set at
// build time, the app POSTs ambiguous receipt item names here; this process holds the
// key in ITS OWN environment (ANTHROPIC_API_KEY) and asks Claude to pick one of the
// app's predefined categories for each item. The app validates every id it gets back
// and falls back to its rule-based categoriser on any failure.
//
// Run (CMD):
//   cd server
//   npm install
//   set ANTHROPIC_API_KEY=your-key
//   node categorizer-proxy.mjs
//
// Request:  { merchant: string|null, items: string[], categories: [{id,name,subcategories:[{id,name}]}] }
// Response: { results: [{ index, categoryId, subcategoryId, confidence }] }

import Anthropic from '@anthropic-ai/sdk';
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const MODEL = process.env.CATEGORIZER_MODEL || 'claude-opus-5-5';
const MAX_ITEMS = 60;
const MAX_BODY = 64 * 1024;

const client = new Anthropic(); // reads ANTHROPIC_API_KEY (or an `ant auth login` profile)

const OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          categoryId: { type: 'string' },
          subcategoryId: { type: ['string', 'null'] },
          confidence: { type: 'number' },
        },
        required: ['index', 'categoryId', 'subcategoryId', 'confidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['results'],
  additionalProperties: false,
};

function validRequest(body) {
  if (!body || !Array.isArray(body.items) || !Array.isArray(body.categories)) return false;
  if (body.items.length === 0 || body.items.length > MAX_ITEMS) return false;
  return body.items.every((s) => typeof s === 'string' && s.length <= 200);
}

async function categorise({ merchant, items, categories }) {
  const allowed = new Map(categories.map((c) => [c.id, new Set((c.subcategories || []).map((s) => s.id))]));
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4096,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
    system:
      'You categorise line items from Indian shop receipts for a personal finance app. ' +
      'Use ONLY the category and subcategory ids provided. If a category has subcategories, choose one of them; ' +
      'otherwise subcategoryId must be null. Give one result per item, using its zero-based index. ' +
      'confidence is between 0 and 1; use a low value when the item name is unclear.',
    messages: [
      {
        role: 'user',
        content: JSON.stringify({ merchant: merchant ?? null, categories, items: items.map((name, index) => ({ index, name })) }),
      },
    ],
  });
  if (response.stop_reason === 'refusal') return [];
  const text = response.content.find((b) => b.type === 'text')?.text ?? '{}';
  const parsed = JSON.parse(text);
  // Re-validate here too; the app also validates.
  return (parsed.results ?? []).filter((r) => {
    const subs = allowed.get(r.categoryId);
    if (!subs || !Number.isInteger(r.index) || r.index < 0 || r.index >= items.length) return false;
    return subs.size ? subs.has(r.subcategoryId) : r.subcategoryId == null;
  });
}

createServer((req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  if (req.method !== 'POST') return send(405, { error: 'POST only' });
  let raw = '';
  req.on('data', (c) => {
    raw += c;
    if (raw.length > MAX_BODY) req.destroy();
  });
  req.on('end', async () => {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { error: 'invalid JSON' });
    }
    if (!validRequest(body)) return send(400, { error: 'invalid request' });
    try {
      send(200, { results: await categorise(body) });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) return send(429, { error: 'rate limited' });
      if (e instanceof Anthropic.APIError) return send(502, { error: `upstream ${e.status}` });
      console.error(e);
      send(500, { error: 'categorisation failed' });
    }
  });
}).listen(PORT, () => console.log(`PrudenceMoney categoriser proxy on http://0.0.0.0:${PORT} (model ${MODEL})`));
