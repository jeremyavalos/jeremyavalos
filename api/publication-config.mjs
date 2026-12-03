// Only the public reader API origin is sent to the browser.
export default {
  fetch(request) {
    const headers = { 'Cache-Control': 'no-store' };
    if (request.method !== 'GET') return new Response(null, { status: 405, headers });
    try {
      const publicOrigin = process.env.ANALYTICS_PUBLIC_ORIGIN || 'https://www.jeremyavalos.xyz';
      if (new URL(request.url).origin !== publicOrigin) return new Response(null, { status: 403, headers });
      const backend = new URL(process.env.ANALYTICS_RAILWAY_ORIGIN);
      if (backend.protocol !== 'https:' || backend.origin !== process.env.ANALYTICS_RAILWAY_ORIGIN) throw new Error();
      return Response.json({ origin: backend.origin }, { headers });
    } catch {
      return Response.json({ error: 'publication unavailable' }, { status: 503, headers });
    }
  }
};
