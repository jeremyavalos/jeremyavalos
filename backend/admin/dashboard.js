(() => {
  'use strict';
  const csrf = document.querySelector('meta[name="csrf-token"]')?.content || '';
  let visitorPage = 1;

  async function api(path, options = {}) {
    const response = await fetch(path, { credentials: 'same-origin', ...options });
    const type = response.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('Session expired or access denied');
      throw new Error(data?.error || `Request failed (${response.status})`);
    }
    if (!data) throw new Error('Server returned an invalid response');
    return data;
  }
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const relative = value => { if (!value) return 'Unknown'; const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000); if (seconds < 60) return 'just now'; if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`; if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`; return `${Math.floor(seconds / 86400)} days ago`; };
  const networkParts = value => {
    const raw = String(value || '').trim();
    const match = raw.match(/^(AS\d+)(?:(?:\s*·\s*|\s+)(.+))?$/i);
    return { raw:raw || null, asn:match?.[1]?.toUpperCase() || null, provider:match?.[2]?.trim() || (match ? null : raw || null) };
  };
  const explicitNetworkType = value => ['isp','hosting','business'].includes(String(value || '').toLowerCase()) ? String(value).charAt(0).toUpperCase()+String(value).slice(1).toLowerCase() : null;
  const shortVisitorId = value => String(value || '').replaceAll('-', '').slice(0, 6).toUpperCase() || '—';
  const referrerText = event => event.referrer ? `${event.referrer_label || event.referrer} · ${event.referrer}` : 'Direct';
  const pathname = raw => { try { return new URL(raw || '/', location.origin).pathname || '/'; } catch { return String(raw || '/').split(/[?#]/, 1)[0] || '/'; } };
  const hasTracking = event => ['ref','utm_source','utm_medium','utm_campaign','utm_content','utm_term'].some(key=>event?.[key]);
  const sourceText = event => { const label=event?.referrer_label && event.referrer_label !== 'Direct' ? event.referrer_label : null; return [...new Set([label,event?.utm_source||event?.source].filter(Boolean))].join(' / ') || 'Direct'; };
  const clipped = value => { const node=el('span','truncate',value || '—');node.title=value || '';return node; };
  const known = value => value && value.toLowerCase() !== 'unknown';
  const withVersion = (name, version) => `${name || 'Unknown'}${known(name) && known(version) ? ` ${version}` : ''}`;
  const identification = event => event?.identification || event || {};
  const deviceText = event => identification(event).device_name || identification(event).device_category || 'Unknown';
  const deviceTypeText = event => identification(event).device_type || identification(event).device_category || 'Unknown';
  const osText = event => withVersion(identification(event).operating_system, identification(event).operating_system_version);
  const browserText = event => withVersion(identification(event).browser || identification(event).browser_family, identification(event).browser_version);
  const trafficFields = event => {
    const { traffic = 'Unknown', confidence = 'Insufficient', why = 'No classification available.' } = event?.traffic || {};
    return [['Traffic', traffic], ['Confidence', confidence], ['Why', why]];
  };
  const noteLabels = {
    device: 'Device', device_type: 'Device type', browser: 'Browser',
    browser_version: 'Browser version', operating_system_version: 'OS version'
  };
  const identificationNotes = event => {
    const reasons = identification(event).reasons || {};
    return Object.entries(reasons)
      .filter(([field, reason]) => field !== 'device_type' || reason !== reasons.device)
      .map(([field, reason]) => [`${noteLabels[field] || field} note`, reason]);
  };
  function identificationChanged(previous, current) {
    return ['device_name', 'browser'].some(field => (
      known(previous?.[field]) && known(current[field]) && previous[field] !== current[field]
    ));
  }
  const localTime = timestamp => timestamp ? new Date(timestamp).toLocaleString() : '—';
  function recognitionSummary(profile, latest) {
    const device = profile.last_device_recognized;
    const browser = profile.last_browser_recognized;
    const panel = el('div', 'recognition-summary');
    panel.append(el('h3', 'detail-heading', 'LATEST EVENT / TRAFFIC'));
    const fields = el('dl', 'event-detail-grid');
    const entries = [
      ['Last Event', localTime(latest.created_at || profile.last_seen)],
      ...trafficFields(latest),
      ['Last Device Recognized', device?.value || 'Unknown'],
      ['Device Event Date', localTime(device?.created_at)],
      ['Last Browser Recognized', withVersion(browser?.value, browser?.version)],
      ['Browser Event Date', localTime(browser?.created_at)]
    ];
    for (const [label, value] of entries) {
      fields.append(el('dt', '', label), el('dd', '', value));
    }
    panel.append(fields);
    return panel;
  }
  const trackingBlock = event => { const block=el('dl','tracking-block');[['SOURCE',sourceText(event)],['MEDIUM',event?.utm_medium||'—'],['CAMPAIGN',event?.utm_campaign||'—'],['CONTENT',event?.utm_content||'—'],['TERM',event?.utm_term||'—'],['REF',event?.ref||'—']].forEach(([label,value])=>{block.append(el('dt','',label));const dd=el('dd');dd.append(clipped(value));block.append(dd);});return block; };
  function interactionText(event) {
    const data = event.interaction;
    if (!data) return null;
    if (event.event_type === 'click') return `Clicked ${data.element} · ${data.kind} · ${data.section}`;
    if (event.event_type === 'book_open') return 'Opened Herencia e interpretación';
    if (event.event_type === 'book_active') return `Read page ${data.page} · ${data.seconds}s active`;
    return `Read page ${data.page}`;
  }
  function eventDetails(event) {
    const details = el('details', 'event-details');
    const summary = el('summary', '', 'DETAILS');
    const dialog = el('dialog', 'event-dialog');
    dialog.setAttribute('aria-label', 'Event details');
    const close = el('button', '', 'Close');
    close.addEventListener('click', () => dialog.close());
    summary.addEventListener('click', event => {
      event.preventDefault();
      details.open = true;
      dialog.showModal();
    });
    dialog.addEventListener('close', () => {
      details.open = false;
      summary.focus();
    });
    const net = networkParts(event.asn_org);
    const networkType = explicitNetworkType(event.network_type || event.asn_type);
    const values = [...(event.interaction ? [['INTERACTION', interactionText(event)]] : []), ...trafficFields(event),...identificationNotes(event),['DEVICE',deviceText(event)],['DEVICE TYPE',deviceTypeText(event)],['OS',osText(event)],['BROWSER',browserText(event)],['IP',event.ip||'—'],['LOCATION (APPROX. / IP-DERIVED)',[event.city,event.region,event.country].filter(Boolean).join(', ')||'Unknown'],['ASN',net.asn||'—'],['NETWORK PROVIDER',net.provider||'—'],...(networkType?[['NETWORK TYPE',networkType]]:[]),['RAW NETWORK / ASN',net.raw||'—'],['RAW USER-AGENT',event.user_agent||'—'],['FULL URL / PATH',event.path||'/'],['RAW REFERRER',event.referrer||'—'],['UTM SOURCE',event.utm_source||'—'],['UTM MEDIUM',event.utm_medium||'—'],['UTM CAMPAIGN',event.utm_campaign||'—'],['UTM CONTENT',event.utm_content||'—'],['UTM TERM',event.utm_term||'—'],['REF',event.ref||'—']];
    const fields = el('dl', 'event-detail-grid');
    for (const [label, value] of values) {
      const entry = el('dd');
      entry.append(clipped(value));
      fields.append(el('dt', '', label), entry);
    }
    dialog.append(close, fields);
    details.append(summary, dialog);
    return details;
  }

  const normalizedPaths = rows => { const counts=new Map();rows.forEach(row=>{const path=pathname(row.path);counts.set(path,(counts.get(path)||0)+Number(row.count));});return [...counts].map(([path,count])=>({path,count})).sort((a,b)=>b.count-a.count||a.path.localeCompare(b.path)); };
  const state = (id, message, error = false) => { const target = document.getElementById(id); target.replaceChildren(el('div', error ? 'error' : 'empty', message)); };

  function metric(label, value) { const node = el('div', 'metric'); node.append(el('b', '', String(value ?? 0)), el('span', '', label)); return node; }
  async function loadOverview() {
    try {
      const { overview: o } = await api('/api/admin/overview');
      document.getElementById('overview-content').replaceChildren(metric('Visitors', o.visitors), metric('Visits', o.total_visits), metric('Visits today', o.visits_today), metric('IPs observed', o.ips_observed), metric('Unidentified events', o.unidentified_visits));
      document.getElementById('updated').textContent = `Updated ${relative(new Date())}`;
    } catch (error) { state('overview-content', `Unable to load overview — ${error.message}`, true); }
  }

  async function showVisitor(visitorId, historyPage = 1) {
    const target = document.getElementById('visitor-detail'); target.hidden = false; target.replaceChildren(el('div', 'state', 'Loading visitor details…'));
    try {
      const { visitor:v }=await api(`/api/admin/visitors/${encodeURIComponent(visitorId)}?history_page=${historyPage}`);const box=el('div','detail visitor-profile');box.append(el('h3','detail-title',`VISITOR / ${shortVisitorId(v.visitor_id)}`),el('p','state','Anonymous first-party browser profile. This does not identify a real person.'));
      const latest=v.latest_device||{};const latestNet=networkParts(latest.asn_org);const latestType=explicitNetworkType(latest.network_type||latest.asn_type);const connection=el('div','connection-summary');[['DEVICE',deviceText(latest)],['DEVICE TYPE',deviceTypeText(latest)],['OS',osText(latest)],['BROWSER',browserText(latest)],['IP',latest.ip||'—'],['ASN',latestNet.asn||'—'],['NETWORK PROVIDER',latestNet.provider||'—'],...(latestType?[['NETWORK TYPE',latestType]]:[]),['LOCATION (APPROX. / IP-DERIVED)',[latest.city,latest.region,latest.country].filter(Boolean).join(', ')||'Unknown']].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),clipped(value));connection.append(item);});box.append(recognitionSummary(v, latest), el('h3','detail-heading','DEVICE / CONNECTION AT LAST EVENT'), connection);
      for (const [label, reason] of identificationNotes(latest)) {
        box.append(el('p', 'state', `${label} · ${reason}`));
      }
      const fingerprints = v.fingerprints || [];
      const fingerprintDetails = el('div', 'state');
      fingerprintDetails.append(el('span', '', 'Device fingerprints: '));
      if (!fingerprints.length) fingerprintDetails.append(el('span', '', 'Unknown'));
      fingerprints.forEach(fingerprint => {
        const link = el('a', 'text-link', fingerprint);
        link.href = `/api/admin/fingerprint/${encodeURIComponent(fingerprint)}`;
        fingerprintDetails.append(link, document.createTextNode(' '));
      });
      box.append(fingerprintDetails, el('p', 'state', 'Fingerprints can change or be shared by different devices; they do not identify a person.'));
      const nav=el('nav','profile-nav');['OVERVIEW','TIMELINE','SESSIONS','PAGES','NETWORK','ACQUISITION'].forEach(name=>{const link=el('a','',name);link.href=`#visitor-${name.toLowerCase()}`;nav.append(link);});box.append(nav);
      const history = v.history_pagination;
      const historyPager = el('div', 'pagination');
      if (history?.pages > 1) {
        const go = direction => {
          const button = el('button', '', direction < 0 ? 'Newer events' : 'Older events');
          button.addEventListener('click', () => showVisitor(v.visitor_id, history.page + direction));
          return button;
        };
        if (history.page > 1) historyPager.append(go(-1));
        historyPager.append(el('span', 'state', `Timeline, sessions and activity · Page ${history.page} of ${history.pages}`));
        if (history.page < history.pages) historyPager.append(go(1));
        box.append(historyPager);
      }
      const heading=(id,title)=>{const h=el('h3','detail-heading',title);h.id=id;return h;};const grid=el('div','detail-grid');[['First seen',new Date(v.first_seen).toLocaleString()],['Last seen',new Date(v.last_seen).toLocaleString()],['Total visits / events',v.total_visits],['Last book page',v.last_book_page??'—'],['Active days',v.active_days],['Sessions',v.session_count],['IPs observed',(v.observed_ips||[]).length],['First acquisition source',sourceText(v.acquisition)],['Most recent source',sourceText(v.recent_source)],['Primary device',v.primary_device||'Unknown'],['Primary browser',v.primary_browser||'Unknown']].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),clipped(String(value)));grid.append(item);});box.append(heading('visitor-overview','OVERVIEW'),grid);
      const timeline=el('ul','timeline');let lastDay=null,lastIp=null,lastPlace=null;[...v.recent_visits].reverse().forEach(event=>{const date=new Date(event.created_at);const day=date.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});if(day!==lastDay){timeline.append(el('li','timeline-day',day.toUpperCase()));lastDay=day;}const place=[event.city,event.region,event.country].filter(Boolean).join(', ')||'Unknown';if(lastIp&&event.ip&&lastIp!==event.ip){const changed=el('li','ip-change');changed.append(el('time','',date.toLocaleTimeString()),el('b','','IP changed'),el('span','state',`${lastPlace} → ${place} (approx.)`));timeline.append(changed);}const li=el('li');const action=interactionText(event) ?? (event.event_type==='section_view'?`Viewed ${event.page_name}`:event.created_at===v.first_seen?'First visit':event.event_type==='contact_opened'?'Opened Contact':`Viewed ${event.page_name}`);li.append(el('time','',date.toLocaleTimeString()),el('b','',action),el('span','state',`${sourceText(event)} · ${pathname(event.path)}`));timeline.append(li);if(event.ip){lastIp=event.ip;lastPlace=place;}});box.append(heading('visitor-timeline','TIMELINE'),timeline);
      const sessions=el('div','session-list');[...(v.sessions||[])].reverse().forEach(session=>{const card=el('article','session-card');card.append(el('h4','',`SESSION ${String(session.number).padStart(2,'0')}`),el('p','state',`${new Date(session.first_seen).toLocaleString()}–${new Date(session.last_seen).toLocaleTimeString()} · ${session.duration_minutes} min · ${session.event_count} pages/sections · ${session.ip_count} IPs`));const flow=el('ol','session-flow');let priorIp=null,priorDevice=null;session.events.forEach(event=>{const currentDevice=`${deviceText(event)} / ${browserText(event)}`;if(priorIp&&event.ip&&priorIp!==event.ip)flow.append(el('li','ip-change',`IP CHANGED  ${priorIp} → ${event.ip}`));if(identificationChanged(identification(priorDevice),identification(event)))flow.append(el('li','device-change',`DEVICE / BROWSER CHANGED  ${deviceText(priorDevice)} / ${browserText(priorDevice)} → ${currentDevice}`));flow.append(el('li','',`${new Date(event.created_at).toLocaleTimeString()}  ${event.page_name} · ${currentDevice}${event.ip?' · '+event.ip:''}`));if(event.ip)priorIp=event.ip;priorDevice=event;});card.append(flow);sessions.append(card);});box.append(heading('visitor-sessions','SESSIONS'),sessions);
      const pages=el('div','profile-columns');const most=el('ul','aggregate-list');(v.page_summary?.pages||[]).forEach(item=>{const li=el('li');li.append(el('span','',item.name),el('b','',item.count));most.append(li);});const pageStats=el('div','detail-grid');[['First section',v.page_summary?.first_section||'—'],['Last section',v.page_summary?.last_section||'—'],['Most viewed',v.page_summary?.most_viewed||'—'],['Contact visits',v.page_summary?.contact_visits||0]].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),el('span','',value));pageStats.append(item);});pages.append(most,pageStats);box.append(heading('visitor-pages','PAGES / SECTIONS'),pages);
      const activity=el('table','history-table compact-history');const ah=el('tr');['TIMESTAMP','PAGE / SECTION','PATH','SOURCE','ATTRIBUTION','IP','LOCATION (APPROX.)','ASN','NETWORK PROVIDER','DEVICE','TYPE','OS','BROWSER',''].forEach(x=>ah.append(el('th','',x)));const ab=el('tbody');v.recent_visits.forEach(event=>{const row=el('tr');const location=[event.city,event.region,event.country].filter(Boolean).join(', ')||'Unknown';const net=networkParts(event.asn_org);[new Date(event.created_at).toLocaleString(),interactionText(event) || event.page_name,pathname(event.path),sourceText(event),[event.utm_content,event.ref].filter(Boolean).join(' · ')||'—',event.ip||'—',location,net.asn||'—',net.provider||'—',deviceText(event),deviceTypeText(event),osText(event),browserText(event)].forEach(value=>{const cell=el('td');cell.append(clipped(value));row.append(cell);});const dc=el('td');dc.append(eventDetails(event));row.append(dc);ab.append(row);});activity.append(el('thead','').appendChild(ah).parentNode,ab);box.append(heading('visitor-page-activity','PAGE ACTIVITY'),activity);
      const ips=el('div','network-cards');(v.observed_ips||[]).forEach(item=>{const card=el('article','session-card');const link=el('button','text-link',item.proxy_legacy ? `${item.ip} · proxy` : item.ip);const net=networkParts(item.asn_org);link.addEventListener('click',()=>{document.getElementById('ips').scrollIntoView();showIp(item.ip);});card.append(link,el('p','',`${[item.city,item.region,item.country].filter(Boolean).join(', ')||'Unknown'} (approx.)`),el('p','state',`ASN ${net.asn||'—'} · PROVIDER ${net.provider||'—'}`),el('p','state',`${new Date(item.first_seen).toLocaleString()}–${new Date(item.last_seen).toLocaleString()}`));ips.append(card);});box.append(heading('visitor-network','NETWORK HISTORY'),ips);
      const a=v.acquisition;box.append(heading('visitor-acquisition','FIRST ACQUISITION'),...(hasTracking(a)?[trackingBlock(a)]:[]));const acquisition=el('div','detail-grid');[['Raw referrer',a?.referrer||'—'],['Landing page',a?pathname(a.path):'—'],['First seen',a?.created_at?new Date(a.created_at).toLocaleString():'—']].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),clipped(value));acquisition.append(item);});box.append(acquisition);
target.replaceChildren(box);target.scrollIntoView({block:'start'});
    } catch (error) { target.replaceChildren(el('div','error',`Unable to load visitor — ${error.message}`)); }
  }
  async function loadVisitors(page = visitorPage) {
    visitorPage = page;
    try {
      const { visitors, pagination } = await api(`/api/admin/visitors?page=${page}&page_size=25`); if (!visitors.length) { state('visitors-content','No visitor data yet.'); return; }
      const columns = [
        ['VISITOR', v => shortVisitorId(v.visitor_id)],
        ['IP COUNT', v => v.ip_count],
        ['RECENT IP', v => v.most_recent_ip || '—'],
        ['COUNTRY', v => v.country || 'Unknown', 'hide-mobile'],
        ['REGION', v => v.region || 'Unknown', 'hide-mobile'],
        ['CITY', v => v.city || 'Unknown', 'hide-mobile'],
        ['ASN', (_, net) => net.asn || '—', 'hide-mobile'],
        ['NETWORK PROVIDER', (_, net) => net.provider || '—', 'hide-mobile'],
        ['DEVICE', deviceText, 'hide-mobile'],
        ['TRAFFIC AT LAST EVENT', v => v.traffic?.traffic || 'Unknown'],
        ['VISITS', v => v.visits],
        ['LAST SEEN', v => relative(v.last_seen)]
      ];
      const table = el('table');
      const head = el('thead');
      const headers = el('tr');
      columns.forEach(([label, , className]) => headers.append(el('th', className, label)));
      head.append(headers);
      const body = el('tbody');
      visitors.forEach(visitor => {
        const row = el('tr');
        const net = networkParts(visitor.asn_org);
        columns.forEach(([, value, className]) => row.append(el('td', className, value(visitor, net))));
        row.addEventListener('click', () => showVisitor(visitor.visitor_id));
        body.append(row);
      });
      table.append(head, body);
      document.getElementById('visitors-content').replaceChildren(table);
      const pager = document.getElementById('visitor-pagination'); pager.replaceChildren(); if (pagination.page > 1) { const prev = el('button','','← PREV'); prev.addEventListener('click',()=>loadVisitors(page-1)); pager.append(prev); } pager.append(el('span','state',`PAGE ${pagination.page} / ${Math.max(1,pagination.pages)}`)); if (pagination.page < pagination.pages) { const next = el('button','','NEXT →'); next.addEventListener('click',()=>loadVisitors(page+1)); pager.append(next); }
    } catch (error) { state('visitors-content',`Unable to load visitors — ${error.message}`,true); }
  }
  let ipPage = 1;
  async function showIp(ip, historyPage = 1) {
    const target = document.getElementById('ip-detail'); target.hidden = false; target.replaceChildren(el('div','state','Loading IP details…'));
    try {
      const { ip: detail, pagination } = await api(`/api/admin/ips/${encodeURIComponent(ip)}?page=${historyPage}&page_size=25`); const box=el('div','detail');
      const back=el('button','','← BACK TO IPS'); back.addEventListener('click',()=>{ target.hidden=true; target.replaceChildren(); document.getElementById('ips-content').scrollIntoView(); });
      box.append(back,el('h3','detail-title',`IP ${detail.address}`),el('p','state','An IP is a network address, not a human visitor. One IP may be used by multiple Visitor IDs. Geolocation below is approximate and is not the visitor’s physical location.'));
      const section = title => el('h3','detail-heading',title);
      const grid=el('div','detail-grid'); [['IP address',detail.address],['First seen',new Date(detail.first_seen).toLocaleString()],['Last seen',new Date(detail.last_seen).toLocaleString()],['Total visits / events',detail.total_visits],['Distinct Visitor IDs',detail.distinct_visitor_ids],['Devices',(detail.device_names||detail.device_categories||[]).join(', ')||'Unknown'],['Operating systems',(detail.operating_systems||[]).join(', ')||'Unknown'],['Browsers',(detail.browsers||[]).join(', ')||'Unknown']].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),el('span','',value));grid.append(item);});
      const detailNet=networkParts(detail.asn_org);const detailType=explicitNetworkType(detail.network_type||detail.asn_type);const location=el('div','detail-grid'); [['IP',detail.address],['ASN',detailNet.asn||'—'],['Network Provider',detailNet.provider||'—'],...(detailType?[['Network Type',detailType]]:[]),['Country (approx.)',detail.country||'Unknown'],['Region (approx.)',detail.region||'Unknown'],['City (approx.)',detail.city||'Unknown'],['Timezone',detail.timezone||'Unknown']].forEach(([label,value])=>{const item=el('div');item.append(el('label','',label),el('span','',value));location.append(item);});
      const visitorTable=el('table'); const vh=el('tr'); ['VISITOR ID','FIRST SEEN FROM IP','LAST SEEN FROM IP','EVENTS'].forEach(x=>vh.append(el('th','',x))); const vb=el('tbody'); (detail.visitors||[]).forEach(v=>{const row=el('tr'); const link=el('button','text-link',shortVisitorId(v.visitor_id)); link.title=v.visitor_id; link.addEventListener('click',()=>{document.getElementById('visitors').scrollIntoView();showVisitor(v.visitor_id);}); const first=el('td');first.append(link);row.append(first,el('td','',new Date(v.first_seen).toLocaleString()),el('td','',new Date(v.last_seen).toLocaleString()),el('td','',v.visits));vb.append(row);}); if(detail.legacy_events){const row=el('tr');row.append(el('td','','Legacy / unidentified'),el('td','',new Date(detail.legacy_first_seen).toLocaleString()),el('td','',new Date(detail.legacy_last_seen).toLocaleString()),el('td','',detail.legacy_events),el('td','','—'));vb.append(row);} visitorTable.append(el('thead','').appendChild(vh).parentNode,vb);
      const aggregateTable=(heading,rows,labelKey)=>{const wrap=el('div');wrap.append(section(heading));const list=el('ul','aggregate-list');rows.forEach(row=>{const li=el('li');li.append(el('span','',row[labelKey]),el('b','',row.count));list.append(li);});wrap.append(list);return wrap;};
      const history=el('table','history-table compact-history'); const hh=el('tr'); ['TIMESTAMP','VISITOR ID','PATH','SOURCE','MEDIUM','REF','DEVICE','TYPE','OS','BROWSER','LOCATION (APPROX.)','ASN','NETWORK PROVIDER',''].forEach(x=>hh.append(el('th','',x))); const hb=el('tbody'); detail.events.forEach(event=>{const row=el('tr');const visitorCell=el('td');if(event.visitor_id){const link=el('button','text-link',shortVisitorId(event.visitor_id));link.title=event.visitor_id;link.addEventListener('click',()=>{document.getElementById('visitors').scrollIntoView();showVisitor(event.visitor_id);});visitorCell.append(link);}else visitorCell.textContent='Legacy / unidentified';const location=[event.city,event.region,event.country].filter(Boolean).join(', ')||'Unknown';const net=networkParts(event.asn_org);const cells=[new Date(event.created_at).toLocaleString(),visitorCell,pathname(event.path),sourceText(event),event.utm_medium||'—',event.ref||'—',deviceText(event),deviceTypeText(event),osText(event),browserText(event),location,net.asn||'—',net.provider||'—'];cells.forEach((value,index)=>{if(index===1)row.append(value);else{const cell=el('td');cell.append(clipped(value));row.append(cell);}});const detailCell=el('td');detailCell.append(eventDetails(event));row.append(detailCell);hb.append(row);});history.append(el('thead','').appendChild(hh).parentNode,hb);
      const historyPager=el('div','pagination');if(pagination.page>1){const prev=el('button','','← NEWER');prev.addEventListener('click',()=>showIp(ip,historyPage-1));historyPager.append(prev);}historyPager.append(el('span','state',`PAGE ${pagination.page} / ${Math.max(1,pagination.pages)}`));if(pagination.page<pagination.pages){const next=el('button','','OLDER →');next.addEventListener('click',()=>showIp(ip,historyPage+1));historyPager.append(next);}
      const trackedEvent=detail.events.find(hasTracking);box.append(section('SUMMARY'),grid,section('NETWORK / APPROXIMATE LOCATION'),location,section('VISITOR IDs USING THIS IP'),visitorTable,aggregateTable('REFERRERS',detail.referrers,'source'),...(trackedEvent?[section('TRACKING SUMMARY'),trackingBlock(trackedEvent)]:[]),aggregateTable('PATHS',normalizedPaths(detail.paths),'path'),section('VISIT HISTORY'),history,historyPager); target.replaceChildren(box); target.scrollIntoView({block:'start'});
    }
    catch(error){ target.replaceChildren(el('div','error',`Unable to load IP — ${error.message}`)); }
  }
  async function loadIps(page = ipPage) {
    ipPage=page;
    try { const { ips, pagination }=await api(`/api/admin/ips?page=${page}&page_size=25`); if(!ips.length){state('ips-content','No IP data yet.');return;} const table = el('table'); const head=el('thead'); const hr=el('tr'); ['IP','COUNTRY','REGION','CITY','ASN','NETWORK PROVIDER','VISITS','LAST SEEN'].forEach(x=>hr.append(el('th','',x))); head.append(hr); const body=el('tbody'); ips.forEach(item=>{const row=el('tr'); const ipCell=el('td');const link=el('button','text-link',item.ip);const net=networkParts(item.asn_org);link.addEventListener('click',()=>showIp(item.ip));ipCell.append(link);row.append(ipCell); [[item.country||'Unknown','hide-mobile'],[item.region||'Unknown','hide-mobile'],[item.city||'Unknown','hide-mobile'],[net.asn||'—','hide-mobile'],[net.provider||'—','hide-mobile'],[item.visits,''],[relative(item.last_seen),'']].forEach(([value,className])=>row.append(el('td',className,value))); body.append(row);}); table.append(head,body); document.getElementById('ips-content').replaceChildren(table); const pager=document.getElementById('ip-pagination'); pager.replaceChildren(); if(pagination.page>1){const prev=el('button','','← PREV');prev.addEventListener('click',()=>loadIps(page-1));pager.append(prev);} pager.append(el('span','state',`PAGE ${pagination.page} / ${Math.max(1,pagination.pages)}`)); if(pagination.page<pagination.pages){const next=el('button','','NEXT →');next.addEventListener('click',()=>loadIps(page+1));pager.append(next);} }
    catch(error){state('ips-content',`Unable to load IPs — ${error.message}`,true);}
  }
  let trackingPage=1;
  async function showTracking(ref, page=1) {
    const target=document.getElementById('tracking-detail');target.hidden=false;target.replaceChildren(el('div','state','Loading referral details…'));
    try { const { referral, pagination }=await api(`/api/admin/tracking/${encodeURIComponent(ref)}?page=${page}&page_size=25`);const box=el('div','detail');box.append(el('h3','detail-title',`REF ${ref}`),el('p','state','Visitor IDs and IPs are analytics attributes, not proof of a real person’s identity.'));
      const visitors=el('table');const vh=el('tr');['VISITOR ID','EVENTS','FIRST SEEN','LAST SEEN'].forEach(x=>vh.append(el('th','',x)));const vb=el('tbody');referral.visitors.forEach(v=>{const row=el('tr');const cell=el('td');const link=el('button','text-link',shortVisitorId(v.visitor_id));link.title=v.visitor_id;link.addEventListener('click',()=>{document.getElementById('visitors').scrollIntoView();showVisitor(v.visitor_id);});cell.append(link);row.append(cell,el('td','',v.visits),el('td','',new Date(v.first_seen).toLocaleString()),el('td','',new Date(v.last_seen).toLocaleString()));vb.append(row);});visitors.append(el('thead','').appendChild(vh).parentNode,vb);
      const events=el('table','history-table compact-history');const eh=el('tr');['TIMESTAMP','VISITOR ID','IP','PATH','SOURCE','MEDIUM','REF',''].forEach(x=>eh.append(el('th','',x)));const eb=el('tbody');referral.events.forEach(event=>{const row=el('tr');[new Date(event.created_at).toLocaleString(),event.visitor_id?shortVisitorId(event.visitor_id):'Legacy / unidentified',event.ip||'—',pathname(event.path),sourceText(event),event.utm_medium||'—',event.ref||'—'].forEach(value=>{const cell=el('td');cell.append(clipped(value));row.append(cell);});const detailCell=el('td');detailCell.append(eventDetails(event));row.append(detailCell);eb.append(row);});events.append(el('thead','').appendChild(eh).parentNode,eb);const pager=el('div','pagination');if(page>1){const prev=el('button','','← NEWER');prev.addEventListener('click',()=>showTracking(ref,page-1));pager.append(prev);}pager.append(el('span','state',`PAGE ${pagination.page} / ${Math.max(1,pagination.pages)}`));if(page<pagination.pages){const next=el('button','','OLDER →');next.addEventListener('click',()=>showTracking(ref,page+1));pager.append(next);}box.append(...(referral.events.some(hasTracking)?[el('h3','detail-heading','TRACKING SUMMARY'),trackingBlock(referral.events.find(hasTracking))]:[]),el('h3','detail-heading','ASSOCIATED VISITOR IDs'),visitors,el('h3','detail-heading','EVENT HISTORY'),events,pager);target.replaceChildren(box);target.scrollIntoView({block:'start'});
    } catch(error){target.replaceChildren(el('div','error',`Unable to load referral — ${error.message}`));}
  }
  async function loadTracking(page=trackingPage){trackingPage=page;try{const { tracking,pagination }=await api(`/api/admin/tracking?page=${page}&page_size=25`);if(!tracking.length){state('tracking-content','No tracked links recorded yet.');return;}const table=el('table');const head=el('tr');['REF','SOURCE','MEDIUM','CAMPAIGN','VISITS / EVENTS','VISITOR IDS','FIRST SEEN','LAST SEEN'].forEach(x=>head.append(el('th','',x)));const body=el('tbody');tracking.forEach(item=>{const row=el('tr');const refCell=el('td');if(item.ref){const link=el('button','text-link truncate',item.ref);link.title=item.ref;link.addEventListener('click',()=>showTracking(item.ref));refCell.append(link);}else refCell.textContent='—';row.append(refCell);[item.source||'—',item.medium||'—',item.campaign||'—'].forEach(value=>{const cell=el('td');cell.append(clipped(value));row.append(cell);});row.append(el('td','',item.visits),el('td','',item.distinct_visitor_ids),el('td','',new Date(item.first_seen).toLocaleString()),el('td','',new Date(item.last_seen).toLocaleString()));body.append(row);});table.append(el('thead','').appendChild(head).parentNode,body);document.getElementById('tracking-content').replaceChildren(table);const pager=document.getElementById('tracking-pagination');pager.replaceChildren();if(page>1){const prev=el('button','','← PREV');prev.addEventListener('click',()=>loadTracking(page-1));pager.append(prev);}pager.append(el('span','state',`PAGE ${pagination.page} / ${Math.max(1,pagination.pages)}`));if(page<pagination.pages){const next=el('button','','NEXT →');next.addEventListener('click',()=>loadTracking(page+1));pager.append(next);}}catch(error){state('tracking-content',`Unable to load tracking — ${error.message}`,true);}}
  const engagementForm = document.getElementById('engagement-filters');
  let engagementRequest;
  async function loadEngagement() {
    const target = document.getElementById('engagement-content');
    engagementRequest?.abort();
    const request = new AbortController();
    engagementRequest = request;
    const filters = new URLSearchParams(new FormData(engagementForm));
    target.textContent = 'Loading statistics…';
    try {
      const data = await api(`/api/admin/interactions?${filters}`, { signal: request.signal });
      if (request.signal.aborted) return;
      const metrics = el('div', 'detail-grid');
      for (const [label, value] of [
        ['Clicks', data.clicks], ['Visitors who clicked', data.clicking_visitors],
        ['Book opens', data.opens], ['Unique readers', data.readers],
        ['Reading sessions', data.sessions], ['Recurring readers', data.recurring_readers],
        ['Active reading minutes', Math.round(data.active_seconds / 6) / 10]
      ]) {
        const metric = el('div');
        metric.append(el('label', '', label), el('strong', '', value));
        metrics.append(metric);
      }
      target.replaceChildren(metrics);
      for (const [title, entries] of [
        ['Most clicked', data.ranking.map(row => [row.element, row.total])],
        ['Most viewed pages', data.pages.map(row => [`Page ${row.page}`, row.total])],
        ['Most viewed chapters', data.chapters.map(row => [row.title, row.total])],
        ['By date (UTC)', data.daily.map(row => [row.date,
          `${row.clicks} clicks · ${row.opens} opens · ${row.readers} readers · ${row.sessions} sessions · ${row.active_seconds}s active`])]
      ]) {
        const list = el('ul', 'aggregate-list');
        for (const [label, value] of entries) {
          const item = el('li');
          item.append(el('span', '', label), el('b', '', value));
          list.append(item);
        }
        target.append(el('h3', 'detail-heading', title), entries.length ? list : el('p', 'state', 'No activity for this period.'));
      }
    } catch (error) {
      if (!request.signal.aborted) target.textContent = error.message;
    }
  }
  engagementForm.addEventListener('submit', event => {
    event.preventDefault();
    void loadEngagement();
  });

  async function loadChallenges() {
    const list = document.getElementById('challenge-list');
    if (!list) return;
    try {
      const { challenges } = await api('/api/admin/challenges');
      list.replaceChildren();
      for (const challenge of challenges) {
        const row = el('li');
        const link = el('a', 'button', challenge.gamertag);
        link.href = '/admin/open/' + encodeURIComponent(challenge.id);
        row.append(link, el('span', 'state', `${challenge.player_wins}–${challenge.jeremy_wins} · ${challenge.admin_turn ? 'Your turn' : challenge.status}`));
        list.append(row);
      }
      if (!challenges.length) list.append(el('li', 'state', 'No challenges yet.'));
    } catch (error) { list.replaceChildren(el('li', 'state', error.message)); }
  }

  async function refresh() { document.getElementById('refresh').disabled = true; await Promise.allSettled([loadOverview(),loadVisitors(visitorPage),loadIps(ipPage),loadTracking(trackingPage),loadEngagement(),loadChallenges()]); document.getElementById('refresh').disabled = false; }
  document.getElementById('refresh').addEventListener('click',refresh);
  document.getElementById('logout').addEventListener('click',async()=>{ try { await api('/admin/logout',{method:'POST',headers:{'x-csrf-token':csrf}}); location.reload(); } catch (error) { alert(`Unable to log out — ${error.message}`); } });
  refresh(); setInterval(loadOverview, 30000);
})();
