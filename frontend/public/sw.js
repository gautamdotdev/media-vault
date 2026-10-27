const CACHE_NAME = 'media-vault-cache-v2';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
];

const API_CACHE_NAME = 'media-vault-api-v1';
const MAX_API_CACHE_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('Caching static assets');
      return cache.addAll(STATIC_ASSETS);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME && cacheName !== API_CACHE_NAME) {
            console.log('Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET') {
    return;
  }

  // Admin pages and admin APIs are memory-only: never serve them from cache and
  // never write them to cache.
  if (
    url.pathname === '/admin' ||
    url.pathname.startsWith('/admin/') ||
    url.pathname.startsWith('/api/admin')
  ) {
    event.respondWith(fetch(request));
    return;
  }

  // Cloudinary authenticated delivery and private download URLs are signed and
  // short-lived. Caching them would outlive the grant.
  if (
    /cloudinary\.com$/i.test(url.hostname) &&
    (url.pathname.includes('/authenticated/') || /\/download(?:[?#]|$)/i.test(url.pathname))
  ) {
    event.respondWith(fetch(request));
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(handleApiRequest(request));
    return;
  }

  event.respondWith(handleStaticRequest(request));
});

async function handleStaticRequest(request) {
  const cachedResponse = await caches.match(request);
  
  const fetchPromise = fetch(request).then((networkResponse) => {
    if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
      const responseToCache = networkResponse.clone();
      caches.open(CACHE_NAME).then((cache) => {
        cache.put(request, responseToCache);
      });
    }
    return networkResponse;
  }).catch(() => {
    return cachedResponse;
  });

  return cachedResponse || fetchPromise;
}

async function handleApiRequest(request) {
  const url = new URL(request.url);
  
  if (url.pathname.includes('/vaults/') && url.pathname.includes('/media')) {
    return handleMediaRequest(request);
  }

  if (url.pathname.includes('/public/vault/')) {
    return handlePublicVaultRequest(request);
  }

  const cachedResponse = await caches.match(request);
  
  if (navigator.onLine) {
    try {
      const networkResponse = await fetch(request);
      
      if (networkResponse.ok) {
        const responseToCache = networkResponse.clone();
        const apiCache = await caches.open(API_CACHE_NAME);
        const headers = new Headers(responseToCache.headers);
        headers.set('sw-cached-at', Date.now().toString());
        const cachedResponse = new Response(await responseToCache.blob(), {
          status: responseToCache.status,
          statusText: responseToCache.statusText,
          headers,
        });
        await apiCache.put(request, cachedResponse);
      }
      
      return networkResponse;
    } catch (error) {
      console.log('Network request failed, serving from cache:', error);
      if (cachedResponse) {
        return cachedResponse;
      }
      return new Response(JSON.stringify({ message: 'Offline - no cached data available' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  if (cachedResponse) {
    const cachedAt = cachedResponse.headers.get('sw-cached-at');
    if (cachedAt && Date.now() - parseInt(cachedAt) > MAX_API_CACHE_AGE) {
      console.log('Cached API response expired');
      return new Response(JSON.stringify({ message: 'Offline - cached data expired' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return cachedResponse;
  }

  return new Response(JSON.stringify({ message: 'Offline - no cached data available' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function handleMediaRequest(request) {
  const cachedResponse = await caches.match(request);
  
  if (cachedResponse) {
    return cachedResponse;
  }

  if (!navigator.onLine) {
    return new Response('Offline - media not cached', { status: 503 });
  }

  try {
    const networkResponse = await fetch(request);
    
    if (networkResponse.ok) {
      const mediaCache = await caches.open('media-vault-media-v1');
      mediaCache.put(request, networkResponse.clone());
    }
    
    return networkResponse;
  } catch (error) {
    return new Response('Media unavailable offline', { status: 503 });
  }
}

async function handlePublicVaultRequest(request) {
  const cachedResponse = await caches.match(request);
  
  if (navigator.onLine) {
    try {
      const networkResponse = await fetch(request);
      
      if (networkResponse.ok) {
        const responseToCache = networkResponse.clone();
        const apiCache = await caches.open(API_CACHE_NAME);
        await apiCache.put(request, responseToCache);
      }
      
      return networkResponse;
    } catch (error) {
      if (cachedResponse) {
        return cachedResponse;
      }
      return new Response(JSON.stringify({ message: 'Offline - shared vault not available' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  if (cachedResponse) {
    return cachedResponse;
  }

  return new Response(JSON.stringify({ message: 'Offline - shared vault not cached' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  });
}

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
  
  if (event.data === 'clearCache') {
    caches.keys().then((cacheNames) => {
      cacheNames.forEach((cacheName) => caches.delete(cacheName));
    });
  }
});