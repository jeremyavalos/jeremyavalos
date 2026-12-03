const chapters = require("./publication-chapters.json");
const eventTypes = ['click', 'book_open', 'book_page', 'book_active'];
const clickTypes = ['navigation', 'social', 'project', 'contact', 'publication', 'button', 'link'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanLabel(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

function parseInteraction(type, body) {

  if (type === 'click') {
    if (!clickTypes.includes(body.kind) || !cleanLabel(body.element, 140) || !cleanLabel(body.section, 64)) return null;
    return { kind: body.kind, element: body.element, section: body.section };
  }
  if (!uuid.test(body.reading_session || '')) return null;
  const data = { session: body.reading_session.toLowerCase() };
  if (type === 'book_open') return data;
  if (!Number.isInteger(body.page) || body.page < 1 || body.page > 875) return null;
  data.page = body.page;
  if (type === 'book_active') {
    if (!Number.isInteger(body.seconds) || body.seconds < 1 || body.seconds > 60) return null;
    data.seconds = body.seconds;
  }
  return data;
}

async function report(db, { days, kind }) {
  const { rows } = await db.query(`
    WITH filtered AS (
      SELECT event_type, visitor_id, created_at, interaction,
        (interaction->>'page')::integer AS page
      FROM analytics_events
      WHERE interaction IS NOT NULL
        AND created_at >= now() - make_interval(days => $1)
        AND (event_type <> 'click' OR $2::text IS NULL OR interaction->>'kind' = $2)
    ), pages AS (
      SELECT page, count(*) AS total FROM filtered WHERE event_type = 'book_page'
      GROUP BY page
    ), clicks AS (
      SELECT interaction->>'element' AS element, count(*) AS total FROM filtered
      WHERE event_type = 'click' GROUP BY element ORDER BY total DESC, element LIMIT 20
    ), daily AS (
      SELECT (created_at AT TIME ZONE 'UTC')::date AS date,
        count(*) FILTER (WHERE event_type = 'click') AS clicks,
        count(*) FILTER (WHERE event_type = 'book_open') AS opens,
        count(DISTINCT visitor_id) FILTER (WHERE event_type = 'book_page') AS readers,
        count(DISTINCT interaction->>'session') FILTER (WHERE event_type = 'book_page') AS sessions,
        coalesce(sum((interaction->>'seconds')::integer), 0) AS active_seconds
      FROM filtered GROUP BY date ORDER BY date
    )
    SELECT count(*) FILTER (WHERE event_type = 'click') AS clicks,
      count(DISTINCT visitor_id) FILTER (WHERE event_type = 'click') AS clicking_visitors,
      count(*) FILTER (WHERE event_type = 'book_open') AS opens,
      count(DISTINCT visitor_id) FILTER (WHERE event_type = 'book_page') AS readers,
      count(DISTINCT interaction->>'session') FILTER (WHERE event_type = 'book_page') AS sessions,
      coalesce(sum((interaction->>'seconds')::integer), 0) AS active_seconds,
      (SELECT count(*) FROM (
        SELECT visitor_id FROM filtered WHERE event_type = 'book_page' AND visitor_id IS NOT NULL
        GROUP BY visitor_id HAVING count(DISTINCT interaction->>'session') > 1
      ) recurring) AS recurring_readers,
      (SELECT coalesce(json_agg(daily), '[]') FROM daily) AS daily,
      (SELECT coalesce(json_agg(clicks), '[]') FROM clicks) AS ranking,
      (SELECT coalesce(json_agg(pages ORDER BY total DESC, page), '[]') FROM pages) AS pages
    FROM filtered`, [days, kind]);
  const result = rows[0];
  const totals = new Map();
  for (const { page, total } of result.pages) {
    const chapter = chapters.findLast(entry => entry.page <= page);
    totals.set(chapter.title, (totals.get(chapter.title) || 0) + Number(total));
  }
  result.chapters = [...totals].map(([title, total]) => ({ title, total })).sort((a, b) => b.total - a.total);
  result.pages = result.pages.slice(0, 20);
  return result;
}

module.exports = { eventTypes, clickTypes, parseInteraction, report };
