/* VTES Italy Judge — service worker
 * Strategy:
 *   - HTML, app.js, styles.css: network-first, fallback to cache
 *     (so code updates reach users without needing a VERSION bump), fetched
 *     with cache: "no-cache" so the browser HTTP cache (max-age=600 on Pages)
 *     revalidates and a fresh app.js never runs against a stale core.mjs
 *   - Icons, manifest: cache-first (rarely change)
 *
 * VERSION is rewritten to a UTC timestamp by .github/workflows/deploy.yml on each
 * release, so deployed clients always get a fresh cache key. Local dev keeps "v1".
 */
// `self` is the ServiceWorkerGlobalScope at runtime; cast once so the rest
// of the file can use skipWaiting/clients without per-line annotations.
const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

const VERSION = "v1";
const SHELL_CACHE = `shell-${VERSION}`;
const RUNTIME_CACHE = `runtime-${VERSION}`;

// `vademecum.json` and `faq.json` are intentionally NOT precached: they're
// editorial data that change more often than the shell, so locking judges
// into the install-time copy until the next SW VERSION bump risks rulings on
// stale rules. The fetch handler below caches them network-first into
// RUNTIME_CACHE so they're still available offline after the first load.
const SHELL_FILES = [
  "./",
  "./index.html",
  "./judges.html",
  "./faq.html",
  "./utili.html",
  "./manifest.webmanifest",
  "./assets/styles.css",
  "./assets/app.js",
  "./assets/core.mjs",
  "./assets/judges-guide-rules.mjs",
  "./assets/shell.mjs",
  "./assets/judges.js",
  "./assets/faq.js",
  "./assets/utili.js",
  "./assets/stats.js",
  "./assets/vtes.svg",
  "./assets/favicon.ico",
  "./assets/apple-touch-icon.png",
];

sw.addEventListener("install", (e) => {
  // Don't auto-skipWaiting: we want the page to keep running with the
  // current SW until the user opts in via the "update" toast. The page
  // posts {type:"SKIP_WAITING"} when the judge accepts.
  // No catch: a failed precache must fail the install, so the browser retries
  // on the next visit instead of activating a worker without the offline
  // shell. cache: "reload" skips the HTTP cache for the same reason as no-cache.
  e.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: "reload" })))),
  );
});

sw.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") {
    sw.skipWaiting();
  }
});

sw.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => sw.clients.claim()),
  );
});

/* Network-first with a hard 12s deadline. The browser's default fetch
 * timeout is platform-dependent and can stretch to 30s+ on stalled
 * connections — long enough that a judge on flaky tournament wifi sees
 * "loading" forever instead of the cached vademecum. 12s tolerates a few
 * TCP retransmits on congested tournament wifi without giving up on a
 * still-pending request that's about to deliver. */
const NETWORK_TIMEOUT_MS = 12000;

/**
 * Cached copy for a request the network could not serve. Navigations ignore
 * the query string, so /judges.html?utm=x still finds the precached page.
 * @param {Request} req
 * @param {boolean} isHtml
 * @returns {Promise<Response | undefined>}
 */
function fromCache(req, isHtml) {
  return caches.match(req, { ignoreSearch: isHtml }).then((cached) => {
    if (cached || !isHtml) return cached;
    // An extensionless link (/faq, the old canonical) must land on its
    // own page offline, not on the vademecum.
    const path = new URL(req.url).pathname;
    const page = /\/[^/.]+$/.test(path) ? `.${path}.html` : "./index.html";
    return caches.match(page).then((hit) => hit || caches.match("./index.html"));
  });
}

/**
 * @param {Request} req
 * @param {boolean} isHtml
 */
function networkFirst(req, isHtml) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), NETWORK_TIMEOUT_MS) : null;
  /** @type {RequestInit} */
  const opts = { cache: "no-cache" };
  if (ctrl) opts.signal = ctrl.signal;

  return fetch(req, opts)
    .then((resp) => {
      if (timer) clearTimeout(timer);
      if (resp.ok) {
        const copy = resp.clone();
        caches
          .open(RUNTIME_CACHE)
          .then((c) => c.put(req, copy))
          .catch(() => {});
        return resp;
      }
      // A 5xx/404 from Pages (outage, half-done deploy) must not hide a good
      // cached copy of this same URL; otherwise the real error goes through
      // (no index.html fallback here: a mistyped URL keeps its 404).
      return caches.match(req, { ignoreSearch: isHtml }).then((cached) => cached || resp);
    })
    .catch(() => {
      if (timer) clearTimeout(timer);
      return fromCache(req, isHtml).then(
        (cached) => cached || new Response("", { status: 504, statusText: "Offline" }),
      );
    });
}

sw.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== sw.location.origin) return;

  const isHtml = req.mode === "navigate" || req.destination === "document";
  const isCode = req.destination === "script" || req.destination === "style";
  const isData =
    url.pathname.endsWith("/vademecum.json") ||
    url.pathname.endsWith("/judges.json") ||
    url.pathname.endsWith("/faq.json");

  if (isHtml || isCode || isData) {
    e.respondWith(networkFirst(req, isHtml));
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches
              .open(RUNTIME_CACHE)
              .then((c) => c.put(req, copy))
              .catch(() => {});
          }
          return resp;
        })
        .catch(() => new Response("", { status: 504, statusText: "Offline" }));
    }),
  );
});
