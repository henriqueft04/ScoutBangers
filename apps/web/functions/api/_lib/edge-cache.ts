/**
 * Cloudflare's cache for this data center. The standard `CacheStorage` type
 * doesn't know about `default`, and under Node (`npm run dev`) there is no
 * cache at all — callers then simply do the work every time.
 */
export function edgeCache(): Cache | undefined {
  return typeof caches === "undefined"
    ? undefined
    : (caches as unknown as { default: Cache }).default
}
