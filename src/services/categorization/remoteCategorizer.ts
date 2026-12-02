import { CATEGORIES, isValidCategory } from '../../constants/categories';
import type { CategorySuggestion } from './categorizer';

/**
 * OPTIONAL LLM-assisted categorisation for ambiguous items.
 *
 * An LLM API key must never be shipped inside a mobile app (anything in the bundle can
 * be extracted). The app therefore talks to a small proxy you run yourself
 * (server/categorizer-proxy.mjs) which holds the key in ITS environment. The app only
 * knows the proxy URL, set at build time with EXPO_PUBLIC_CATEGORIZER_URL.
 *
 * If the variable is unset, the request fails, times out, or returns anything that is
 * not one of our predefined categories, the rule-based result is kept. OCR never
 * depends on this service.
 */

const URL_ = process.env.EXPO_PUBLIC_CATEGORIZER_URL?.trim() || '';

export const remoteCategorizerConfigured = URL_.length > 0;

export const ALLOWED_CATEGORY_LIST = CATEGORIES.map((c) => ({
  id: c.id,
  name: c.name,
  subcategories: c.subcategories.map((s) => ({ id: s.id, name: s.name })),
}));

interface RemoteResult {
  index: number;
  categoryId: string;
  subcategoryId: string | null;
  confidence: number;
}

export async function categorizeRemotely(
  merchant: string | null,
  itemNames: string[],
): Promise<Map<number, CategorySuggestion>> {
  const out = new Map<number, CategorySuggestion>();
  if (!remoteCategorizerConfigured || !itemNames.length) return out;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(URL_, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchant, items: itemNames, categories: ALLOWED_CATEGORY_LIST }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { results?: RemoteResult[] };
    for (const r of body.results ?? []) {
      // Accept only known category ids – the model must not invent categories.
      if (typeof r.index !== 'number' || r.index < 0 || r.index >= itemNames.length) continue;
      const sub = r.subcategoryId || null;
      if (!isValidCategory(r.categoryId, sub)) continue;
      const needsSub = CATEGORIES.find((c) => c.id === r.categoryId)!.subcategories.length > 0;
      out.set(r.index, {
        categoryId: r.categoryId,
        subcategoryId: needsSub ? sub ?? CATEGORIES.find((c) => c.id === r.categoryId)!.subcategories.slice(-1)[0].id : null,
        confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0.5)),
        source: 'llm',
      });
    }
  } catch (e) {
    console.warn('Remote categorisation unavailable, using rules only:', (e as Error).message);
  } finally {
    clearTimeout(timer);
  }
  return out;
}
