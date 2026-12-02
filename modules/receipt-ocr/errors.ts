/**
 * Expo wraps native exceptions as "Call to function 'X' has been rejected.\n→ Caused by: <msg>".
 * Only the cause is meaningful to users.
 */
export function friendlyNativeError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const parts = msg.split(/→\s*Caused by:\s*/);
  if (parts.length > 1) {
    const cause = parts[parts.length - 1].trim();
    if (cause) return cause;
  }
  return msg.replace(/^Call to function '[^']+' has been rejected\.?\s*/, '').trim() || 'Text recognition failed.';
}
