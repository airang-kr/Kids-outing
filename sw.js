/* 아이랑폴짝 — 서비스워커
 *
 * 정적 호스팅에서 앱을 홈 화면에 설치하면 이 파일이 정적 자산을 미리 받아 둔다.
 * - 화면(HTML) 요청: 네트워크 먼저 → 실패하면 저장해 둔 index.html
 * - 같은 주소의 정적 파일: 저장본 먼저 → 뒤에서 조용히 새 파일로 갱신
 * - 다른 주소(kakao/naver/google 지도, 외부 공식 사이트): 손대지 않고 그대로 통과
 *
 * 내용을 고칠 때는 CACHE_VERSION을 올린다. 예전 캐시는 activate에서 지운다.
 */
const CACHE_VERSION = "v28";
const CACHE_NAME = `kids-outing-${CACHE_VERSION}`;

const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/core.js?v=28",
  "./data/tourapi.js?v=28",
  "./data/benefits.js?v=28",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/favicon-32.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // 한 파일이 없어도 설치가 통째로 실패하지 않게 하나씩 담는다.
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function isStaticAsset(url) {
  return (
    url.pathname.endsWith("/") ||
    /\.(html|css|js|json|png|svg|ico|webmanifest|woff2?|txt)$/i.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 지도·공식 사이트는 그대로 둔다

  // 화면 이동: 새 배포를 먼저 보려고 네트워크를 먼저 본다. 오프라인이면 저장본.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy)).catch(() => null);
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match("./index.html")))
    );
    return;
  }

  if (!isStaticAsset(url)) return;

  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => null);
          }
          return response;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
