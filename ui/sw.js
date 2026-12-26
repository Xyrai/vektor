const CACHE = "vektor-pwa-v3";
const ASSETS = [
  "/",
  "/index.html",
  "/styles.css",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/js/program_data.js",
  "/js/skeleton_anim.js",
  "/js/qr_mini.js",
  "/js/nutrition_coach.js",
  "/js/app.js",
  "/meals/b_kwark.jpg",
  "/meals/b_eggs.jpg",
  "/meals/b_overnight.jpg",
  "/meals/l_chicken_rice.jpg",
  "/meals/l_tuna_wraps.jpg",
  "/meals/l_lentil_egg.jpg",
  "/meals/s_kwark_pot.jpg",
  "/meals/s_shake.jpg",
  "/meals/s_nuts_eggs.jpg",
  "/meals/d_beef_potato.jpg",
  "/meals/d_salmon_rice.jpg",
  "/meals/d_chicken_pasta.jpg"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.url.includes("/api/")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, clone)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
