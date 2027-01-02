/**
 * Strict URL and phone sanitizers to prevent XSS (javascript:, data:text/html,
 * data:image/svg+xml) from untrusted AI output, shared URLs, or imported files.
 */

export function safeHttpUrl(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function safeImageUrl(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed) return undefined;
  // Allow only raster data URIs (never image/svg+xml which can embed scripts)
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return trimmed;
  }
  return safeHttpUrl(trimmed);
}

export function safeTelHref(phone: unknown): string | undefined {
  if (typeof phone !== 'string') return undefined;
  const cleaned = phone.replace(/[^0-9+#*()-]/g, '');
  return cleaned.length >= 3 ? `tel:${cleaned}` : undefined;
}
