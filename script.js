const year = document.querySelector("#year");
if (year) {
  year.textContent = new Date().getFullYear();
}

const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("is-open");
    navToggle.setAttribute("aria-expanded", String(isOpen));
  });

  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("is-open");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });
}

const revealItems = document.querySelectorAll(".reveal");
const revealObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        revealObserver.unobserve(entry.target);
      }
    });
  },
  {
    threshold: 0.14,
    rootMargin: "0px 0px -32px 0px",
  },
);

revealItems.forEach((item) => revealObserver.observe(item));

if (window.location.hash) {
  window.setTimeout(() => {
    const target = document.querySelector(window.location.hash);
    target?.scrollIntoView({ block: "start" });
    target?.classList.add("is-visible");
    target?.querySelectorAll(".reveal").forEach((item) => {
      item.classList.add("is-visible");
      revealObserver.unobserve(item);
    });
  }, 120);
}

document.querySelectorAll('a[href^="#"]').forEach((link) => {
  link.addEventListener("click", () => {
    const target = document.querySelector(link.getAttribute("href"));
    window.setTimeout(() => {
      target?.querySelectorAll(".reveal").forEach((item) => {
        item.classList.add("is-visible");
        revealObserver.unobserve(item);
      });
    }, 180);
  });
});

const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const parallaxItems = document.querySelectorAll(".parallax");

const updateParallax = () => {
  if (prefersReducedMotion.matches) return;

  const viewportMid = window.innerHeight / 2;
  parallaxItems.forEach((item) => {
    const depth = Number(item.dataset.depth || 0);
    const rect = item.getBoundingClientRect();
    const itemMid = rect.top + rect.height / 2;
    const offset = (viewportMid - itemMid) * depth;
    const clampedOffset = Math.max(-50, Math.min(50, offset));
    item.style.transform = `translate3d(0, ${clampedOffset.toFixed(2)}px, 0)`;
  });
};

let ticking = false;
const requestParallax = () => {
  if (ticking) return;
  ticking = true;
  window.requestAnimationFrame(() => {
    updateParallax();
    ticking = false;
  });
};

window.addEventListener("scroll", requestParallax, { passive: true });
window.addEventListener("resize", requestParallax);
updateParallax();

// Privacy-friendly analytics ping (non-blocking)
try {
  (function sendAnalytics(){
    try {
      const visitor_id = getOrCreateVisitorId();
      const params = new URLSearchParams(location.search);
      const tracking = {};
      ['ref','utm_source','utm_medium','utm_campaign','utm_content','utm_term'].forEach(key => { if (params.has(key)) tracking[key] = params.get(key); });
      const fingerprint = window.getFingerprint?.() || null;
      const sendEvent = payload => postAnalytics({ referrer:document.referrer||null, visitor_id, fingerprint, ...payload });
      sendEvent({ event_type:'page_view', path:location.pathname, ...tracking })
        .catch(()=>{});
      document.querySelector('#contact a')?.addEventListener('click',()=>sendEvent({event_type:'contact_opened',path:`${location.pathname}#contact`}).catch(()=>{}),{once:true});
      if ('IntersectionObserver' in window) {
        const seen=new Set(); const dwellTimers=new Map();
        const targets=[['HOME',document.querySelector('main#home > .hero')],['CAPABILITIES',document.getElementById('capabilities')],['WORK',document.getElementById('work')],['ABOUT',document.getElementById('about')],['CONTACT',document.getElementById('contact')],['PUBLICATIONS',document.getElementById('publications')]].filter(([,node])=>node);
        const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
          const name=entry.target.dataset.analyticsSection;
          if(entry.isIntersecting&&entry.intersectionRatio>=0.55&&!seen.has(name)&&!dwellTimers.has(name)){
            dwellTimers.set(name,setTimeout(()=>{
              dwellTimers.delete(name);if(seen.has(name))return;seen.add(name);
              sendEvent({event_type:'section_view',section_name:name,path:`${location.pathname}#${name.toLowerCase()}`}).catch(()=>{});
            },1000));
          }else if((!entry.isIntersecting||entry.intersectionRatio<0.55)&&dwellTimers.has(name)){
            clearTimeout(dwellTimers.get(name));dwellTimers.delete(name);
          }
        }),{threshold:[0.55]});
        targets.forEach(([name,node])=>{node.dataset.analyticsSection=name;observer.observe(node);});
      }
    } catch (e) { /* ignore */ }
  })();
} catch (e) { /* ignore */ }

// Native scrolling keeps the project collection usable with touch and trackpads.
(() => {
  const track = document.querySelector('#project-track');
  if (!track) return;
  const carousel = track.closest('.project-carousel');
  const cards = [...track.querySelectorAll('.project-card')];
  const prev = carousel.querySelector('[data-project-prev]');
  const next = carousel.querySelector('[data-project-next]');
  const status = carousel.querySelector('.carousel-status');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let frame = 0;
  const positions = () => {
    const left = track.getBoundingClientRect().left;
    const limit = track.scrollWidth - track.clientWidth;
    return cards.map(card => Math.min(limit, card.getBoundingClientRect().left - left + track.scrollLeft));
  };
  const update = () => {
    frame = 0;
    const points = positions();
    current = points.reduce((best, point, index) =>
      Math.abs(point - track.scrollLeft) < Math.abs(points[best] - track.scrollLeft) ? index : best, 0);
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;
    status.textContent = `${String(current + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')}`;
  };
  const move = direction => {
    current = Math.max(0, Math.min(cards.length - 1, current + direction));
    track.scrollTo({ left: positions()[current], behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  };
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  track.addEventListener('keydown', event => {
    if (event.target !== track || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') current = 0;
    if (event.key === 'End') current = cards.length - 1;
    move(event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0);
  });
  const scheduleUpdate = () => { if (!frame) frame = requestAnimationFrame(update); };
  track.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  carousel.querySelector('.carousel-controls').hidden = false;
  update();
})();
