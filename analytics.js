// Random first-party browser installation ID for private analytics association.
// It contains no user attributes and is never derived from device or network data.
function getOrCreateVisitorId() {
  try {
    const existing = document.cookie.split('; ').find(part => part.startsWith('visitor_id='))?.split('=')[1];
    const decoded = existing ? decodeURIComponent(existing) : '';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(decoded)) return decoded;
    if (typeof window.crypto?.randomUUID !== 'function') return null;
    const visitorId = window.crypto.randomUUID();
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `visitor_id=${encodeURIComponent(visitorId)}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
    return visitorId;
  } catch (e) {
    return null;
  }
}

async function postAnalytics(event) {
  const body = JSON.stringify({ ...event, event_id: window.crypto.randomUUID() });
  // A recovered request reuses its event ID. The gateway uses a fresh nonce per attempt.
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch('/api/analytics', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        credentials: 'same-origin', keepalive: true, signal: controller.signal
      });
      if (response.status < 500 || attempt === 2) return response;
    } catch (error) {
      if (attempt === 2) throw error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
}


function trackPortfolioEvent(type, fields = {}) {
  return postAnalytics({
    event_type: type,
    path: location.pathname,
    visitor_id: getOrCreateVisitorId(),
    fingerprint: window.getFingerprint?.() || null,
    ...fields
  }).catch(() => {});
}

// Snapshot authored controls before processing any interaction. Forms, editable
// elements, user-entered destinations and query strings never enter the payload.
(function trackClicks() {
  const controls = new WeakMap();
  const selector = 'a[href], button, summary, [role="button"]';
  for (const target of document.querySelectorAll(selector)) {
    const href = target.getAttribute('href');
    const label = (target.dataset.track || target.getAttribute('aria-label') ||
      target.textContent).trim().replace(/\s+/g, ' ').slice(0, 95);
    const container = target.closest('nav, header, footer, section, dialog, main');
    const section = (container?.id || container?.classList[0] || container?.localName || 'page').slice(0, 64);
    const link = href ? new URL(href, location.href) : null;
    let kind = link ? 'link' : 'button';
    let element = label;
    if (link && /^(mailto:|tel:)$/.test(link.protocol)) {
      kind = 'contact';
      element = link.protocol === 'mailto:' ? 'Email' : 'Phone';
    } else if (link && /^(https?:)$/.test(link.protocol)) {
      const host = link.hostname.toLowerCase().replace(/^www\./, '');
      if (['github.com', 'instagram.com', 'threads.net', 'threads.com'].includes(host)) kind = 'social';
      else if (/^\/project-/.test(link.pathname) || target.closest('#work, #labs')) kind = 'project';
      else if (link.pathname.startsWith('/publications') || link.hash === '#publications') kind = 'publication';
      else if (link.hash === '#contact' || target.closest('#contact')) kind = 'contact';
      else if (target.closest('nav, header') || link.hash) kind = 'navigation';
      const destination = link.origin === location.origin ? link.pathname + link.hash : host + link.pathname;
      element = [label, destination].filter(Boolean).join(' · ').slice(0, 140);
    }
    if (element) controls.set(target, { kind, element, section });
  }

  function capture(event) {
    if (!event.isTrusted || (event.type === 'auxclick' && event.button !== 1)) return;
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (!target || target.matches(':disabled, [aria-disabled="true"]') || target.closest('[contenteditable]')) return;
    const details = controls.get(target) ||
      (target.dataset.track === 'Certificate carousel page' ? {
        kind: 'button', element: 'Certificate carousel page', section: 'certifications'
      } : null);
    if (details) void trackPortfolioEvent('click', details);
  }

  document.addEventListener('click', capture, true);
  document.addEventListener('auxclick', capture, true);
})();

// A Vercel preview must use the companion Railway staging service for admin
// and leads. The canonical production portfolio keeps its existing API URL.
if (window.API_BASE && location.hostname === 'jeremyavalos-analytics-staging.vercel.app') {
  window.API_BASE = '';
  const adminLink = document.getElementById('admin-console-link');
  if (adminLink) adminLink.hidden = true;
  window.portfolioApiReady = fetch('/api/publication-config').then(async response => {
    if (!response.ok) return;
    const { origin } = await response.json();
    window.API_BASE = origin;
    if (adminLink) {
      adminLink.href = origin + '/admin';
      adminLink.hidden = false;
    }
    return origin;
  }).catch(() => {});
}
