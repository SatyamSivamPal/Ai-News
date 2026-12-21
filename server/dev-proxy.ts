/**
 * Origin to send to the API for a request that came through the Vite dev server.
 * Only the Vite server's own origins are rewritten; any other Origin is passed on unchanged, so the API rejects it.
 */
export function rewriteOrigin(origin: string | undefined, vitePort: number, apiPort: number): string | undefined {
  if (origin === `http://localhost:${vitePort}` || origin === `http://127.0.0.1:${vitePort}`) {
    return `http://127.0.0.1:${apiPort}`
  }
  return origin
}
