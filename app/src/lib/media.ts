// Resolves a MediaRef src against the app's base URL. blob: and data: pass through.

export function mediaUrl(src: string): string {
  if (src.startsWith('blob:') || src.startsWith('data:')) return src;
  const base = import.meta.env.BASE_URL || '/';
  const joined = base.endsWith('/') ? base : `${base}/`;
  return `${joined}${src.replace(/^\/+/, '')}`;
}
