const CACHE_NAME = 'bo-wander-v171';
// Bumped to v2 in v162 so stale Carto "API KEY REQUIRED" placeholder tiles get purged.
// Bumped to v3 in v168 when Carto Voyager returned as the preferred provider (keyed) —
// forces OSM/MapTiler cached tiles to clear so users see Carto load immediately.
// Bump this version any time the tile provider changes.
const TILE_CACHE = 'bo-wander-tiles-v3';
const MAX_TILE_CACHE = 2000;

// Scope-relative URLs. The app is hosted under /bo-wander/, not the site root,
// so the SW must address the app shell via its scope — not absolute paths that
// resolve to taleesita.github.io/index.html (404).
const SCOPE_URL = new URL('./', self.location.href).href;
const SHELL_URL = new URL('index.html', self.location.href).href;

// Critical CDN resources — app won't render without these.
// NOTE: cdn.tailwindcss.com does NOT send CORS headers, so cache.add() always
// fails with a CORS error. It's handled separately below with no-cors mode.
const CRITICAL_CDN = [
  'https://unpkg.com/react@18/umd/react.production.min.js',
  'https://unpkg.com/react-dom@18/umd/react-dom.production.min.js',
  'https://unpkg.com/@babel/standalone/babel.min.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];
const NO_CORS_CDN = [
  'https://cdn.tailwindcss.com',
];

// Optional CDN resources — nice to have offline but not essential
const OPTIONAL_CDN = [
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
  'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
  'https://cdn.jsdelivr.net/npm/cropperjs@1.6.1/dist/cropper.min.css',
  'https://cdn.jsdelivr.net/npm/cropperjs@1.6.1/dist/cropper.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
];

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      let appShellCached = false;

      // 1. Cache the app shell — MUST succeed
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const resp = await fetch(SHELL_URL, { cache: 'no-cache' });
          if (resp.ok) {
            await cache.put(SHELL_URL, resp.clone());
            await cache.put(SCOPE_URL, resp.clone());
            appShellCached = true;
            console.log('[SW] App shell cached (attempt ' + (attempt + 1) + ')');
            break;
          }
        } catch (e) {
          console.warn('[SW] App shell cache attempt ' + (attempt + 1) + ' failed:', e);
          if (attempt < 2) await new Promise(r => setTimeout(r, 1000));
        }
      }

      // If app shell failed, try to copy from an old cache
      if (!appShellCached) {
        console.warn('[SW] App shell caching failed, checking old caches...');
        const names = await caches.keys();
        for (const name of names) {
          if (name.startsWith('bo-wander-v') && name !== CACHE_NAME) {
            const oldCache = await caches.open(name);
            const oldResp = (await oldCache.match(SHELL_URL)) || (await oldCache.match(SCOPE_URL));
            if (oldResp) {
              await cache.put(SHELL_URL, oldResp.clone());
              await cache.put(SCOPE_URL, oldResp.clone());
              appShellCached = true;
              console.log('[SW] Copied app shell from old cache:', name);
              break;
            }
          }
        }
      }

      // 2. Cache critical CDN resources
      for (const url of CRITICAL_CDN) {
        const existing = await caches.match(url);
        if (existing) {
          await cache.put(new Request(url), existing.clone());
          continue;
        }
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await cache.add(url);
            break;
          } catch (e) {
            if (attempt === 0) await new Promise(r => setTimeout(r, 500));
            else console.warn('[SW] Critical cache failed:', url.split('/').pop());
          }
        }
      }

      // 3. Cache optional CDN resources — don't block
      await Promise.allSettled(
        OPTIONAL_CDN.map(async url => {
          const existing = await caches.match(url);
          if (existing) {
            await cache.put(new Request(url), existing.clone());
            return;
          }
          return cache.add(url).catch(() => {});
        })
      );

      // 4. Cache no-cors CDN (e.g. Tailwind) as opaque responses — don't block
      await Promise.allSettled(
        NO_CORS_CDN.map(async url => {
          try {
            const req = new Request(url, { mode: 'no-cors' });
            const resp = await fetch(req);
            await cache.put(req, resp);
          } catch (e) {}
        })
      );

      console.log('[SW] Install complete, app shell cached:', appShellCached);
      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      let hasAppShell = !!(await cache.match(SHELL_URL));

      if (!hasAppShell) {
        console.warn('[SW] New cache missing app shell at activation!');
        try {
          const resp = await fetch(SHELL_URL, { cache: 'no-cache' });
          if (resp.ok) {
            await cache.put(SHELL_URL, resp.clone());
            await cache.put(SCOPE_URL, resp.clone());
            hasAppShell = true;
          }
        } catch (e) {
          const names = await caches.keys();
          for (const name of names) {
            if (name.startsWith('bo-wander-v') && name !== CACHE_NAME) {
              const oldCache = await caches.open(name);
              const oldResp = (await oldCache.match(SHELL_URL)) || (await oldCache.match(SCOPE_URL));
              if (oldResp) {
                await cache.put(SHELL_URL, oldResp.clone());
                await cache.put(SCOPE_URL, oldResp.clone());
                hasAppShell = true;
                console.log('[SW] Rescued app shell from:', name);
                break;
              }
            }
          }
        }
      }

      // Only delete old caches AFTER we've confirmed we have the app shell
      if (hasAppShell) {
        const names = await caches.keys();
        await Promise.all(names.map(n => {
          if (n !== CACHE_NAME && n !== TILE_CACHE) return caches.delete(n);
        }));
      } else {
        console.error('[SW] Cannot verify app shell — keeping old caches as fallback');
      }

      // Verify critical CDN resources
      for (const url of CRITICAL_CDN) {
        const cached = await cache.match(url);
        if (!cached) {
          try { await cache.add(url); } catch (e) {}
        }
      }

      self.clients.claim();
    })()
  );
});

function isTileRequest(url) {
  return url.includes('tile.openstreetmap.org') || url.includes('tile.') || url.match(/\/\d+\/\d+\/\d+\.png/);
}

function isApiCall(url) {
  return url.includes('googleapis.com') || url.includes('firestore.googleapis.com')
      || url.includes('firebase') || url.includes('photon.komoot.io')
      || url.includes('allorigins') || url.includes('corsproxy');
}

// Offline fallback page
const OFFLINE_HTML = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Bo Wander - Offline</title>
<style>body{font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#1e293b;color:#e2e8f0;text-align:center}
.c{max-width:320px;padding:20px}h1{font-size:48px;margin:0}h2{font-size:18px;margin:8px 0 16px}p{font-size:14px;color:#94a3b8;line-height:1.5}
button{margin-top:16px;padding:10px 24px;border:none;border-radius:8px;background:#3b82f6;color:white;font-size:14px;cursor:pointer}</style></head>
<body><div class="c"><h1>🗺️</h1><h2>Bo Wander is offline</h2><p>Open the app while connected to the internet first, then it'll work offline on future visits.</p>
<button onclick="location.reload()">Try Again</button></div></body></html>`;

// Helper: find cached response across all bo-wander caches
async function findInAnyCacheByPath(path) {
  // Try current cache first
  const cache = await caches.open(CACHE_NAME);
  let result = await cache.match(path);
  if (result) return result;

  // Search all bo-wander caches
  const names = await caches.keys();
  for (const name of names) {
    if (name.startsWith('bo-wander-v')) {
      const c = await caches.open(name);
      result = await c.match(path);
      if (result) return result;
    }
  }
  return null;
}

// Legacy path fallback — old caches may still key under /index.html and /
async function findAppShell() {
  return (await findInAnyCacheByPath(SHELL_URL))
      || (await findInAnyCacheByPath(SCOPE_URL))
      || (await findInAnyCacheByPath('/index.html'))
      || (await findInAnyCacheByPath('/'));
}

// Helper: find cached response across all caches (for CDN resources)
async function findInAnyCache(request) {
  return await caches.match(request) || null;
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = event.request.url;

  // Never intercept API calls
  if (isApiCall(url)) return;

  // ─── NAVIGATION: Pure cache-first, fire-and-forget background update ───
  if (event.request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        // 1. Try cache IMMEDIATELY — no network wait
        const cached = await findAppShell();

        if (cached) {
          // Fire-and-forget background update — does NOT block response
          fetch(SHELL_URL, { cache: 'no-cache' }).then(resp => {
            if (resp && resp.ok) {
              caches.open(CACHE_NAME).then(cache => {
                cache.put(SCOPE_URL, resp.clone());
                cache.put(SHELL_URL, resp.clone());
              });
            }
          }).catch(() => {}); // silently ignore — we're serving cached

          return cached;
        }

        // 2. Nothing cached — must go to network
        try {
          const resp = await fetch(event.request);
          if (resp.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(SCOPE_URL, resp.clone());
            await cache.put(SHELL_URL, resp.clone());
          }
          return resp;
        } catch (e) {
          return new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html' },
          });
        }
      })()
    );
    return;
  }

  // ─── MAP TILES: cache-first with LRU eviction ───
  if (isTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then(cache =>
        cache.match(event.request).then(cached => {
          if (cached) return cached;
          return fetch(event.request).then(resp => {
            if (resp.ok) {
              cache.put(event.request, resp.clone());
              cache.keys().then(keys => {
                if (keys.length > MAX_TILE_CACHE) {
                  keys.slice(0, keys.length - MAX_TILE_CACHE).forEach(k => cache.delete(k));
                }
              });
            }
            return resp;
          }).catch(() => cached || new Response('', { status: 408 }));
        })
      )
    );
    return;
  }

  // ─── CDN + OTHER: cache-first, fire-and-forget revalidate ───
  event.respondWith(
    (async () => {
      const cached = await findInAnyCache(event.request);

      if (cached) {
        // Fire-and-forget background update
        fetch(event.request).then(resp => {
          if (resp && resp.ok) {
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, resp.clone()));
          }
        }).catch(() => {});

        return cached;
      }

      // Not cached — go to network
      try {
        const resp = await fetch(event.request);
        if (resp.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(event.request, resp.clone());
        }
        return resp;
      } catch (e) {
        return new Response('', { status: 408 });
      }
    })()
  );
});
