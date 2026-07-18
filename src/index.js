/**
 * Module Registry — catalog of ship-log-search add-on modules.
 *
 * Browse, search, submit, and install modular extensions.
 * Anyone can register a module. Modules are just GitHub repos with a module.json.
 *
 * Endpoints:
 *   GET  /                    — browse dashboard
 *   GET  /api/modules         — list all registered modules (filter by type)
 *   GET  /api/modules/:name   — get module details
 *   POST /api/modules         — register a new module
 *   GET  /health              — health check
 */

const SEED_MODULES = [
  {
    name: "map-view",
    type: "widget",
    description: "Interactive Leaflet map showing log entries as colored pins. Filter by category and date. Clustering when zoomed out.",
    repo: "SuperInstance/ship-log-modules",
    path: "/map-view/",
    author: "SuperInstance",
    tags: ["map", "leaflet", "visualization", "spatial"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "catch-analytics",
    type: "widget",
    description: "Charts and stats for catch data. Volume over time, by location, by day of week. Parse quantities from text. Export CSV.",
    repo: "SuperInstance/ship-log-modules",
    path: "/catch-analytics/",
    author: "SuperInstance",
    tags: ["analytics", "charts", "catch", "stats"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "export-csv",
    type: "export",
    description: "Export filtered log entries to CSV or TSV. Date range and category filters. Excel-compatible.",
    repo: "SuperInstance/ship-log-modules",
    path: "/export-csv/",
    author: "SuperInstance",
    tags: ["export", "csv", "excel", "data"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "ais-tracker",
    type: "data-source",
    description: "Auto-log nearby AIS vessel contacts. Tracks arrivals and departures within configurable radius. Includes simulator for testing.",
    repo: "SuperInstance/ship-log-modules",
    path: "/ais-tracker/",
    author: "SuperInstance",
    tags: ["ais", "vessel-tracking", "safety", "automation"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "weather-feed",
    type: "data-source",
    description: "Auto-log NOAA marine weather every 6 hours. Gale/small craft warnings logged immediately. NDBC buoy fallback.",
    repo: "SuperInstance/ship-log-modules",
    path: "/weather-feed/",
    author: "SuperInstance",
    tags: ["weather", "noaa", "forecast", "safety", "automation"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "signalk-bridge",
    type: "data-source",
    description: "Connects Signal K marine data to the cloud. Auto-logs course changes, depth anomalies, thermal fronts, engine status.",
    repo: "SuperInstance/signalk-bridge",
    path: "/",
    author: "SuperInstance",
    tags: ["signal-k", "nmea", "sensors", "automation", "instruments"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "offline-sync",
    type: "integration",
    description: "Local SQLite database for offline operation. Syncs to ship-log-search when connectivity returns. CLI tool.",
    repo: "SuperInstance/ship-log-sync",
    path: "/",
    author: "SuperInstance",
    tags: ["offline", "sync", "sqlite", "local-first"],
    status: "stable",
    version: "0.1.0",
  },
  {
    name: "engine-hours",
    type: "widget",
    description: "Track engine hours and maintenance intervals. Alerts when oil changes and service intervals are due. (Planned)",
    repo: "",
    author: "SuperInstance",
    tags: ["engine", "maintenance", "scheduling"],
    status: "planned",
    version: "0.0.1",
  },
  {
    name: "photo-log",
    type: "widget",
    description: "Attach photos to log entries. Stored in Cloudflare R2. Thumbnail gallery view. (Planned)",
    repo: "",
    author: "SuperInstance",
    tags: ["photos", "r2", "media", "gallery"],
    status: "planned",
    version: "0.0.1",
  },
  {
    name: "noaa-logbook",
    type: "export",
    description: "Export entries to NOAA compliance logbook format. State and federal fisheries requirements. (Planned)",
    repo: "",
    author: "SuperInstance",
    tags: ["noaa", "compliance", "regulatory", "export"],
    status: "planned",
    version: "0.0.1",
  },
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    if (url.pathname === "/health") {
      return json({ ok: true, service: "module-registry", version: "0.1.0" }, cors);
    }

    // List modules
    if (url.pathname === "/api/modules" && request.method === "GET") {
      let modules = await getAllModules(env);
      const typeFilter = url.searchParams.get("type");
      const tagFilter = url.searchParams.get("tag");
      const q = url.searchParams.get("q");

      if (typeFilter) modules = modules.filter(m => m.type === typeFilter);
      if (tagFilter) modules = modules.filter(m => (m.tags || []).includes(tagFilter));
      if (q) {
        const ql = q.toLowerCase();
        modules = modules.filter(m =>
          m.name.toLowerCase().includes(ql) ||
          (m.description || "").toLowerCase().includes(ql) ||
          (m.tags || []).some(t => t.includes(ql))
        );
      }

      return json({ modules, count: modules.length }, cors);
    }

    // Register a module
    if (url.pathname === "/api/modules" && request.method === "POST") {
      if (!env.MODULES) return json({ error: "KV not configured — module registration unavailable" }, cors, 503);
      const body = await request.json().catch(() => null);
      if (!body?.name) return json({ error: "Missing 'name'" }, cors, 400);

      const mod = {
        name: body.name,
        type: body.type || "widget",
        description: body.description || "",
        repo: body.repo || "",
        path: body.path || "/",
        author: body.author || "anonymous",
        tags: body.tags || [],
        status: body.status || "experimental",
        version: body.version || "0.0.1",
        registeredAt: Date.now(),
      };

      await env.MODULES.put(`module:${mod.name}`, JSON.stringify(mod));

      const index = JSON.parse(await env.MODULES.get("index") || "[]");
      if (!index.includes(mod.name)) {
        index.push(mod.name);
        await env.MODULES.put("index", JSON.stringify(index));
      }

      return json({ ok: true, module: mod }, cors);
    }

    // Get specific module
    const modMatch = url.pathname.match(/^\/api\/modules\/([^/]+)$/);
    if (modMatch && request.method === "GET") {
      const raw = await env.MODULES.get(`module:${modMatch[1]}`);
      if (!raw) return json({ error: "Not found" }, cors, 404);
      return json({ module: JSON.parse(raw) }, cors);
    }

    // Dashboard
    if (url.pathname === "/") {
      return new Response(renderDashboard(), {
        headers: { "Content-Type": "text/html; charset=utf-8", ...cors },
      });
    }

    return json({ error: "Not found" }, cors, 404);
  },
};

async function getAllModules(env) {
  // If KV is available, merge with seed
  if (env.MODULES) {
    const index = JSON.parse(await env.MODULES.get("index") || "[]");
    const k8sModules = [];
    for (const name of index) {
      const raw = await env.MODULES.get(`module:${name}`);
      if (raw) k8sModules.push(JSON.parse(raw));
    }
    const k8sNames = k8sModules.map(m => m.name);
    const merged = [...k8sModules];
    for (const seed of SEED_MODULES) {
      if (!k8sNames.includes(seed.name)) merged.push(seed);
    }
    return merged;
  }
  // No KV — return seed data
  return SEED_MODULES;
}

function json(data, extraHeaders = {}, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json", ...extraHeaders },
  });
}

function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Ship Log Modules</title>
<style>
* { margin:0; padding:0; box-sizing:border-box; }
body { background:#0a0a0f; color:#c0c0d0; font-family:-apple-system,sans-serif; padding:2rem; max-width:1000px; margin:0 auto; }
h1 { color:#e0e0f0; margin-bottom:0.25rem; }
.subtitle { color:#707080; margin-bottom:2rem; }
.filters { display:flex; gap:0.5rem; margin-bottom:1.5rem; flex-wrap:wrap; }
.filter { background:#13131a; border:1px solid #2a2a35; color:#c0c0d0; padding:0.4rem 1rem; border-radius:999px; cursor:pointer; font-size:0.875rem; }
.filter:hover, .filter.active { border-color:#2563eb; color:#79c0ff; }
.grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:1rem; }
.module { background:#13131a; border:1px solid #2a2a35; border-radius:10px; padding:1.25rem; transition:border-color 0.2s; }
.module:hover { border-color:#344c66; }
.module h3 { color:#e0e0f0; font-size:1rem; margin-bottom:0.25rem; }
.module .type { font-size:0.7rem; text-transform:uppercase; letter-spacing:0.05em; color:#79c0ff; font-weight:600; }
.module .desc { font-size:0.875rem; color:#8a9aac; margin-top:0.5rem; line-height:1.4; }
.module .tags { margin-top:0.75rem; display:flex; flex-wrap:wrap; gap:4px; }
.tag { background:#0a0a0f; border:1px solid #2a2a35; border-radius:4px; padding:2px 8px; font-size:0.7rem; color:#707080; }
.badge-stable { background:#0d2818; color:#7ee787; padding:2px 8px; border-radius:4px; font-size:0.7rem; }
.badge-planned { background:#2a1a00; color:#d29922; padding:2px 8px; border-radius:4px; font-size:0.7rem; }
.badge-experimental { background:#2a0a00; color:#f0883e; padding:2px 8px; border-radius:4px; font-size:0.7rem; }
.search { width:100%; background:#13131a; border:1px solid #2a2a35; border-radius:8px; padding:0.75rem 1rem; color:#e0e0f0; font-size:0.9rem; margin-bottom:1rem; }
.search:focus { outline:none; border-color:#2563eb; }
a { color:#79c0ff; text-decoration:none; }
a:hover { text-decoration:underline; }
</style>
</head>
<body>
<h1>🧩 Ship Log Modules</h1>
<p class="subtitle">Browse and install add-ons for ship-log-search</p>
<input class="search" id="search" placeholder="Search modules..." oninput="filter()">
<div class="filters" id="filters">
  <button class="filter active" data-type="" onclick="setType('')">All</button>
  <button class="filter" data-type="widget" onclick="setType('widget')">Widgets</button>
  <button class="filter" data-type="data-source" onclick="setType('data-source')">Data Sources</button>
  <button class="filter" data-type="export" onclick="setType('export')">Export</button>
  <button class="filter" data-type="integration" onclick="setType('integration')">Integrations</button>
</div>
<div class="grid" id="grid"></div>
<script>
let allModules = [];
let currentType = '';
async function load() {
  const res = await fetch('/api/modules');
  const data = await res.json();
  allModules = data.modules;
  render(allModules);
}
function filter() {
  const q = document.getElementById('search').value.toLowerCase();
  let filtered = allModules.filter(m => {
    if (currentType && m.type !== currentType) return false;
    if (!q) return true;
    return m.name.toLowerCase().includes(q) || (m.description||'').toLowerCase().includes(q) || (m.tags||[]).some(t => t.includes(q));
  });
  render(filtered);
}
function setType(t) {
  currentType = t;
  document.querySelectorAll('.filter').forEach(f => f.classList.toggle('active', f.dataset.type === t));
  filter();
}
function render(modules) {
  const el = document.getElementById('grid');
  if (!modules.length) { el.innerHTML = '<p style="color:#707080;text-align:center;padding:2rem;">No modules found</p>'; return; }
  el.innerHTML = modules.map(m => {
    const statusBadge = '<span class="badge-' + m.status + '">' + m.status + '</span>';
    const tags = (m.tags||[]).map(t => '<span class="tag">' + t + '</span>').join('');
    const repoLink = m.repo ? '<a href="https://github.com/' + m.repo + '">→ GitHub</a>' : '';
    return '<div class="module"><div style="display:flex;justify-content:space-between;align-items:start"><h3>' + m.name + '</h3>' + statusBadge + '</div><div class="type">' + m.type + ' · v' + m.version + '</div><p class="desc">' + (m.description||'') + '</p><div class="tags">' + tags + '</div><div style="margin-top:0.75rem;font-size:0.8rem;">' + repoLink + '</div></div>';
  }).join('');
}
load();
</script>
</body>
</html>`;
}
