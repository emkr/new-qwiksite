const protocols = new Set(['http:', 'https:', 'mailto:', 'tel:']);

export function isLinkUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    return protocols.has(new URL(value, base).protocol);
  } catch {
    return false;
  }
}
