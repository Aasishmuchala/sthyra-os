// Resolves a MediaRef src against the app's base URL. blob:, data: and the Guard's own pictures (sthyra-media:, proxied
// by the Electron main process with the app secret) pass through.

const AS_IS = ['blob:', 'data:', 'sthyra-media:'];

export function mediaUrl(src: string): string {
  if (AS_IS.some((scheme) => src.startsWith(scheme))) return src;
  const base = import.meta.env.BASE_URL || '/';
  const joined = base.endsWith('/') ? base : `${base}/`;
  return `${joined}${src.replace(/^\/+/, '')}`;
}
