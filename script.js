/* EcoClick ESPOCH — foro ambiental del campus matriz (Riobamba) */
(() => {
  "use strict";

  // Reportes compartidos en Firebase Realtime Database (API REST)
  const DB_URL = "https://ecoclick-espoch-default-rtdb.firebaseio.com/reportes";
  const POLL_MS = 4000;
  const MODE_KEY = "espochLimpia.mode";
  const USER_KEY = "ecoclick_user_id";
  const MINE_KEY = "ecoclick_mis_reportes";

  /* ---------- Campus: plano esquemático (coordenadas del SVG 400x300) ----------
     Proyección lineal: y 20→280 = lat −1.6510→−1.6585 ; x 20→380 = lng −78.6835→−78.6755
     El centro del plano (200,150) cae en ≈ −1.6547, −78.6795. */
  const PROJ = { lat0: -1.6510, lat1: -1.6585, lng0: -78.6835, lng1: -78.6755, x0: 20, x1: 380, y0: 20, y1: 280 };
  const toLatLng = (x, y) => ({
    lat: PROJ.lat0 + ((y - PROJ.y0) / (PROJ.y1 - PROJ.y0)) * (PROJ.lat1 - PROJ.lat0),
    lng: PROJ.lng0 + ((x - PROJ.x0) / (PROJ.x1 - PROJ.x0)) * (PROJ.lng1 - PROJ.lng0),
  });
  const toXY = (lat, lng) => ({
    x: PROJ.x0 + ((lng - PROJ.lng0) / (PROJ.lng1 - PROJ.lng0)) * (PROJ.x1 - PROJ.x0),
    y: PROJ.y0 + ((lat - PROJ.lat0) / (PROJ.lat1 - PROJ.lat0)) * (PROJ.y1 - PROJ.y0),
  });

  // Perímetro del campus (polígono en coordenadas del plano)
  const PERIMETER = [[60, 36], [230, 40], [330, 100], [392, 170], [350, 262], [180, 284], [90, 200], [40, 110]];

  /* Coordenadas reales de cada facultad/sector del campus matriz (lat, lng).
     El punto del plano se calcula desde estas coordenadas; lx/ly solo desplazan
     la etiqueta para que no se monte con las vecinas (una línea la une al punto). */
  const ZONES = [
    { id: "fie", name: "Facultad de Informática y Electrónica (FIE)", short: "FIE", lat: -1.6566, lng: -78.6775, lx: 0, ly: 26 },
    { id: "mecanica", name: "Facultad de Mecánica", short: "Mecánica", lat: -1.6572, lng: -78.6792, lx: -13, ly: 27 },
    { id: "ciencias", name: "Facultad de Ciencias", short: "Ciencias", lat: -1.6554, lng: -78.6788, lx: 14, ly: -45 },
    { id: "fade", name: "Facultad de Administración de Empresas (FADE)", short: "FADE", lat: -1.6548, lng: -78.6772, lx: 42, ly: -22 },
    { id: "salud", name: "Facultad de Salud Pública (Medicina / Nutrición)", short: "Salud Pública", lat: -1.6529, lng: -78.6796, lx: 0, ly: -18 },
    { id: "naturales", name: "Facultad de Recursos Naturales", short: "Rec. Naturales", lat: -1.6538, lng: -78.6812, lx: -13, ly: 25 },
    { id: "pecuarias", name: "Facultad de Ciencias Pecuarias", short: "C. Pecuarias", lat: -1.6522, lng: -78.6820, lx: 0, ly: -16 },
    { id: "comedor", name: "Comedor Universitario / Bienestar Politécnico", short: "Comedor", lat: -1.6550, lng: -78.6795, lx: -50, ly: 21 },
    { id: "rectorado", name: "Rectorado y Administración Central", short: "Rectorado", lat: -1.6558, lng: -78.6768, lx: 29, ly: 24 },
  ].map(z => ({ ...z, ...toXY(z.lat, z.lng) }));
  // Reportes guardados con zonas que ya no existen caen en la más cercana a sus coordenadas
  const zoneById = id => ZONES.find(z => z.id === id);
  const zoneOf = r => zoneById(r.zone) || nearestZone(r.lat, r.lng);

  const mapsEmbedUrl = (lat, lng) => `https://maps.google.com/maps?q=${lat},${lng}&t=m&z=18&output=embed`;
  const mapsOpenUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

  const TYPES = [
    { id: "lleno", name: "Basurero lleno", weight: 0 },
    { id: "suelo", name: "Basura tirada en el suelo", weight: 1 },
    { id: "reciclable", name: "Desperdicios reciclables", weight: 2 },
    { id: "otros", name: "Otros", weight: 3 },
  ];
  const typeById = id => TYPES.find(t => t.id === id);

  const STATUS = {
    pendiente: { label: "Pendiente", order: 0 },
    camino: { label: "En camino", order: 1 },
    limpio: { label: "Limpio", order: 2 },
  };

  /* ---------- Utilidades ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function inPerimeter(lat, lng) {
    const { x, y } = toXY(lat, lng);
    let inside = false;
    for (let i = 0, j = PERIMETER.length - 1; i < PERIMETER.length; j = i++) {
      const [xi, yi] = PERIMETER[i], [xj, yj] = PERIMETER[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function distanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371, r = Math.PI / 180;
    const dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function nearestZone(lat, lng) {
    return ZONES.reduce((best, z) => {
      const d = distanceKm(lat, lng, z.lat, z.lng);
      return d < best.d ? { z, d } : best;
    }, { z: null, d: Infinity }).z;
  }

  const fmtTime = ts => new Date(ts).toLocaleString("es-EC", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  function fmtAgo(ts) {
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 45) return "hace un momento";
    const m = Math.round(s / 60);
    if (m < 60) return `hace ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `hace ${h} h`;
    const d = Math.round(h / 24);
    return d === 1 ? "ayer" : `hace ${d} días`;
  }
  const isToday = ts => ts && new Date(ts).toDateString() === new Date().toDateString();

  /* ---------- Fotos de ejemplo (ilustraciones SVG embebidas) ---------- */
  function samplePhoto(kind, sky) {
    const ground = "#7E8F6A";
    const bin = `
      <rect x="250" y="150" width="140" height="170" rx="8" fill="#2E6B47"/>
      <rect x="240" y="138" width="160" height="22" rx="6" fill="#24563A"/>
      <rect x="275" y="190" width="90" height="34" rx="4" fill="#fff" opacity=".85"/>
      <text x="320" y="213" font-family="Arial" font-size="15" font-weight="700" text-anchor="middle" fill="#24563A">ESPOCH</text>`;
    const overflow = `
      <ellipse cx="320" cy="136" rx="92" ry="26" fill="#D9D4C7"/>
      <circle cx="270" cy="122" r="20" fill="#3A3A3A"/><circle cx="312" cy="112" r="24" fill="#5C5C5C"/>
      <circle cx="356" cy="122" r="19" fill="#2D2D2D"/><rect x="330" y="94" width="18" height="34" rx="3" fill="#C9302C" transform="rotate(18 339 111)"/>
      <rect x="282" y="96" width="14" height="30" rx="2" fill="#E8E8E8" transform="rotate(-20 289 111)"/>`;
    const litter = `
      <rect x="120" y="300" width="40" height="16" rx="3" fill="#E9E9E9" transform="rotate(-12 140 308)"/>
      <circle cx="210" cy="318" r="12" fill="#C9302C"/><rect x="430" y="296" width="22" height="44" rx="5" fill="#9ED0E6" transform="rotate(70 441 318)"/>
      <path d="M60 330 l40 -14 l12 20 z" fill="#F2C94C"/><circle cx="500" cy="330" r="16" fill="#4A4A4A"/>`;
    const recycl = `
      <rect x="90" y="262" width="26" height="58" rx="6" fill="#9ED0E6" opacity=".9"/>
      <rect x="124" y="270" width="26" height="50" rx="6" fill="#B6E0EE" opacity=".9"/>
      <rect x="430" y="250" width="110" height="70" fill="#C49A6C"/><path d="M430 250 l55 -20 l55 20" fill="#B48A5C"/>
      <rect x="160" y="290" width="30" height="30" rx="4" fill="#D0D0D0"/>`;
    const scene = { lleno: bin + overflow, suelo: bin + litter, reciclable: bin + recycl }[kind];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
      <rect width="640" height="480" fill="${sky}"/>
      <path d="M0 230 L150 120 L230 170 L330 60 L470 190 L640 140 L640 260 L0 260 Z" fill="#B8C4C9"/>
      <path d="M300 88 L330 60 L362 92 L340 84 Z" fill="#fff"/>
      <rect x="0" y="210" width="640" height="60" fill="#A8746A"/><rect x="0" y="222" width="640" height="6" fill="#8E5E55"/>
      <rect y="300" width="640" height="180" fill="${ground}"/><rect y="290" width="640" height="24" fill="#9AA58D"/>
      ${scene}</svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }

  function seedReports() {
    const now = Date.now(), min = 60000;
    // Cada ejemplo usa las coordenadas exactas de su facultad
    const at = id => { const z = zoneById(id); return { lat: z.lat, lng: z.lng }; };
    // Claves fijas: si dos dispositivos siembran a la vez, escriben los mismos 4 reportes
    return [
      { id: "ejemplo-fie", zone: "fie", type: "lleno", status: "pendiente", createdAt: now - 18 * min,
        comment: "El basurero junto a los laboratorios de la FIE está lleno, ya se riega la basura. Por favor vengan a vaciarlo.",
        ...at("fie"), photo: samplePhoto("lleno", "#CFE0EE"), simulated: true },
      { id: "ejemplo-comedor", zone: "comedor", type: "suelo", status: "camino", createdAt: now - 47 * min, updatedAt: now - 9 * min,
        comment: "Después del almuerzo quedaron fundas y vasos tirados en la entrada del comedor.",
        ...at("comedor"), photo: samplePhoto("suelo", "#DDE6EC"), simulated: true },
      { id: "ejemplo-mecanica", zone: "mecanica", type: "reciclable", status: "pendiente", createdAt: now - 95 * min,
        comment: "Hay botellas plásticas y cartones acumulados atrás del taller de Mecánica. Se pueden llevar a reciclaje.",
        ...at("mecanica"), photo: samplePhoto("reciclable", "#D6E4E9"), simulated: true },
      { id: "ejemplo-salud", zone: "salud", type: "lleno", status: "limpio", createdAt: now - 3 * 60 * min, updatedAt: now - 70 * min, cleanedAt: now - 70 * min,
        comment: "Se encuentra sucio el basurero de aquí, por favor venir a limpiar.",
        ...at("salud"), photo: samplePhoto("lleno", "#E3EAEE"), simulated: true },
    ];
  }

  /* ---------- Estado ---------- */
  let reports = [];
  let loaded = false; // true tras la primera respuesta de Firebase
  let filter = { zone: "all", status: "all" };
  let mode = "foro";
  try { const m = localStorage.getItem(MODE_KEY); if (m === "personal" || m === "mis") mode = m; } catch (_) { /* sin acceso */ }
  let lastRenderedIds = new Set();

  /* ---------- Autor local: ID del navegador y reportes creados desde este dispositivo ---------- */
  const randomId = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const localUserId = (() => {
    try {
      let id = localStorage.getItem(USER_KEY);
      if (!id) { id = randomId(); localStorage.setItem(USER_KEY, id); }
      return id;
    } catch (_) { return randomId(); } // sin almacenamiento: vale solo para esta sesión
  })();
  let myReports = [];
  try {
    const saved = JSON.parse(localStorage.getItem(MINE_KEY) || "[]");
    if (Array.isArray(saved)) myReports = saved.filter(x => typeof x === "string");
  } catch (_) { /* sin acceso o dato corrupto */ }
  function setMine(list) {
    myReports = list;
    try { localStorage.setItem(MINE_KEY, JSON.stringify(myReports)); } catch (_) { /* sin acceso */ }
  }
  const addMine = id => { if (!myReports.includes(id)) setMine([...myReports, id]); };
  const removeMine = id => setMine(myReports.filter(x => x !== id));
  // Los reportes de ejemplo nunca muestran el botón de eliminar
  const canDelete = r => !String(r.id).startsWith("ejemplo-") &&
    (r.authorId === localUserId || myReports.includes(r.id));
  const isMine = canDelete;

  /* ---------- Firebase (REST) ----------
     Sin cabecera Content-Type: el cuerpo va como texto plano y Firebase lo lee como JSON. */
  async function api(path, method = "GET", body) {
    const res = await fetch(`${DB_URL}${path}.json`, {
      method, cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Firebase respondió ${res.status}`);
    return res;
  }
  const stripId = ({ id, ...rest }) => rest;

  // Solo se aceptan reportes bien formados: la base es pública
  function validReport(r) {
    return r && typeof r === "object" && typeById(r.type) && STATUS[r.status] &&
      Number.isFinite(r.lat) && Number.isFinite(r.lng) && Number.isFinite(r.createdAt) &&
      typeof r.comment === "string" && typeof r.photo === "string" && r.photo.startsWith("data:image/");
  }
  const parseReports = data =>
    Object.entries(data && typeof data === "object" ? data : {})
      .map(([id, r]) => ({ ...r, id }))
      .filter(validReport);

  /* Mientras haya una escritura en curso se descartan las lecturas que empezaron antes,
     así el sondeo no devuelve por un instante el estado viejo. */
  let pendingWrites = 0, writeVersion = 0;
  async function write(fn) {
    pendingWrites++; writeVersion++;
    try { return await fn(); } finally { pendingWrites--; writeVersion++; }
  }

  let lastPayload = null, syncing = false, online = true;
  async function sync() {
    if (syncing) return;
    syncing = true;
    const v = writeVersion;
    try {
      const text = await (await api("")).text();
      if (pendingWrites || v !== writeVersion) return;
      setOnline(true);
      if (text === lastPayload) return;
      const data = JSON.parse(text);
      if (data === null) { await seedRemote(); return; }
      lastPayload = text;
      // Olvida las claves propias que ya no existen en Firebase (eliminadas desde otro dispositivo)
      const alive = new Set(Object.keys(data));
      if (myReports.some(id => !alive.has(id))) setMine(myReports.filter(id => alive.has(id)));
      setReports(parseReports(data));
    } catch (_) {
      setOnline(false);
    } finally {
      syncing = false;
    }
  }

  // Base vacía: se cargan los 4 reportes de ejemplo (PATCH con claves fijas)
  async function seedRemote() {
    const seeds = seedReports();
    await write(() => api("", "PATCH", Object.fromEntries(seeds.map(r => [r.id, stripId(r)]))));
    setReports(seeds);
  }

  function setReports(list) {
    // En la primera carga no se animan las tarjetas como "nuevas"
    if (!loaded) lastRenderedIds = new Set(list.map(r => r.id));
    loaded = true;
    reports = list;
    render();
  }

  function setOnline(ok) {
    if (ok === online) return;
    online = ok;
    $("#liveText").textContent = ok ? "En vivo" : "Sin conexión · reintentando";
    $(".live").classList.toggle("is-offline", !ok);
  }

  /* ---------- Plano del campus ---------- */
  function renderMap() {
    const svg = $("#campusMap");
    const pending = id => reports.filter(r => zoneOf(r).id === id && r.status !== "limpio").length;
    const peaks = `<path class="map-peak" d="M250 22 l14 -10 l8 6 l12 -12 l18 16"/>`;
    const roads = `
      <path class="map-road" d="M60 100 C150 120 250 150 370 190"/>
      <path class="map-road" d="M170 50 C180 130 200 210 190 280"/>`;
    const greens = `<ellipse class="map-green" cx="110" cy="80" rx="42" ry="22"/><ellipse class="map-green" cx="255" cy="200" rx="30" ry="16"/>`;
    const zones = ZONES.map(z => {
      const n = pending(z.id);
      const w = Math.round(z.short.length * 6 + 14), h = 21;
      const cx = Math.round(z.x + z.lx), cy = Math.round(z.y + z.ly);
      return `<g class="map-zone ${n ? "" : "is-clean"} ${filter.zone === z.id ? "is-active" : ""}" data-zone="${z.id}" tabindex="0" role="button"
        aria-label="${esc(z.name)}: ${n ? n + " reportes sin limpiar" : "sin reportes pendientes"}">
        <line class="leader" x1="${z.x.toFixed(1)}" y1="${z.y.toFixed(1)}" x2="${cx}" y2="${cy}"/>
        <circle class="pin" cx="${z.x.toFixed(1)}" cy="${z.y.toFixed(1)}" r="3.6"/>
        <rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="3"/>
        <text x="${cx}" y="${cy + 3.6}" text-anchor="middle">${esc(z.short)}</text>
        <circle class="badge" cx="${cx + w / 2}" cy="${cy - h / 2}" r="8.5"/>
        <text class="badge-n" x="${cx + w / 2}" y="${cy - h / 2 + 3.5}">${n || "✓"}</text>
      </g>`;
    }).join("");
    svg.innerHTML = `
      <polygon class="map-perimeter" points="${PERIMETER.map(p => p.join(",")).join(" ")}"/>
      ${greens}${roads}${peaks}
      <text class="map-label" x="30" y="296">Av. Canónigo Ramos · Panamericana Sur</text>
      <text class="map-label" x="300" y="16">N ↑ Chimborazo</text>
      ${zones}`;
    const total = reports.filter(r => r.status !== "limpio").length;
    $("#mapSummary").textContent = !loaded ? "Cargando reportes…"
      : total ? `${total} ${total === 1 ? "punto espera" : "puntos esperan"} limpieza. Toca una zona para filtrar.`
      : "Todo el campus está limpio ahora mismo.";
  }

  $("#campusMap").addEventListener("click", e => {
    const g = e.target.closest(".map-zone");
    if (g) selectZoneFilter(g.dataset.zone);
  });
  $("#campusMap").addEventListener("keydown", e => {
    const g = e.target.closest(".map-zone");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectZoneFilter(g.dataset.zone); }
  });
  function selectZoneFilter(id) {
    filter.zone = filter.zone === id ? "all" : id;
    $("#filterZone").value = filter.zone;
    render();
    $("#feed").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  /* ---------- Feed ---------- */
  function sortedReports() {
    const list = reports.filter(r =>
      (mode !== "mis" || isMine(r)) &&
      (filter.zone === "all" || zoneOf(r).id === filter.zone) &&
      (filter.status === "all" || r.status === filter.status));
    if (mode === "personal") {
      return list.sort((a, b) =>
        STATUS[a.status].order - STATUS[b.status].order ||
        typeById(a.type).weight - typeById(b.type).weight ||
        a.createdAt - b.createdAt);
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }

  function postHTML(r, idx) {
    const z = zoneOf(r), t = typeById(r.type), st = STATUS[r.status];
    const outside = !inPerimeter(r.lat, r.lng);
    const isNew = !lastRenderedIds.has(r.id);
    const prio = mode === "personal" && r.status !== "limpio" ? `<span class="priority">Prioridad ${idx + 1}</span>` : "";
    return `
      <li class="post ${isNew ? "is-new" : ""}" data-status="${r.status}" data-id="${esc(r.id)}">
        <div class="post-photo">
          <img src="${esc(r.photo)}" alt="Foto del reporte: ${esc(t.name.toLowerCase())} en ${esc(z.short)}" loading="lazy">
          <span class="post-type">${esc(t.name)}</span>
        </div>
        <div class="post-body">
          <div class="post-top">
            <h3 class="post-zone">${esc(z.name)}</h3>
            <span class="status" data-s="${r.status}">${st.label}</span>
          </div>
          ${prio}
          ${r.comment ? `<p class="post-comment">${esc(r.comment)}</p>` : ""}
          ${mapHTML(r.lat, r.lng, z, r.simulated)}
          <p class="post-meta">
            <time datetime="${new Date(r.createdAt).toISOString()}" data-ts="${r.createdAt}">${fmtTime(r.createdAt)} (${fmtAgo(r.createdAt)})</time>
            ${outside ? '<span class="outside">Fuera del perímetro ESPOCH</span>' : ""}
            ${r.status === "limpio" && r.cleanedAt ? `<span>Limpiado ${fmtAgo(r.cleanedAt)}</span>` : ""}
            ${canDelete(r) ? `<button type="button" class="btn-delete" data-delete aria-label="Eliminar este reporte">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
              Eliminar</button>` : ""}
          </p>
          <div class="post-actions">
            <button type="button" class="btn btn-going" data-act="camino" ${r.status !== "pendiente" ? "disabled" : ""}>En atención</button>
            <button type="button" class="btn btn-done" data-act="limpio" ${r.status === "limpio" ? "disabled" : ""}>Limpio / Vaciado</button>
          </div>
        </div>
      </li>`;
  }

  /* Mapa de Google Maps incrustado: encabezado con el sitio + botón para abrirlo */
  function mapHTML(lat, lng, z, simulated) {
    return `
      <figure class="post-map">
        <figcaption class="post-map-head">
          <span class="post-map-place">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" fill="currentColor"/><circle cx="12" cy="10" r="2.6" fill="#fff"/></svg>
            <span><strong>${esc(z.name)}</strong><small>ESPOCH · ${simulated ? "ubicación de la facultad" : "GPS del reporte"}</small></span>
          </span>
          <a class="btn btn-ghost btn-xs" href="${mapsOpenUrl(lat, lng)}" target="_blank" rel="noopener">Abrir en Google Maps</a>
        </figcaption>
        <iframe src="${mapsEmbedUrl(lat, lng)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"
          title="Mapa de Google: ${esc(z.name)}, ESPOCH" allowfullscreen></iframe>
      </figure>`;
  }

  /* El feed se reconcilia por id en vez de reconstruirse: así los iframes de Google Maps
     nunca se recargan (ni parpadean) cuando llega una actualización cada 4 s.
     El orden visual se da con CSS `order` porque mover un iframe en el DOM lo recarga. */
  const prioLabel = (r, idx) => (mode === "personal" && r.status !== "limpio" ? idx + 1 : 0);
  const postSig = (r, idx) => JSON.stringify({ ...r, photo: r.photo.length, prio: prioLabel(r, idx), del: canDelete(r) });

  function renderFeed() {
    const ul = $("#feedList");
    const list = sortedReports();
    const existing = new Map($$(":scope > li.post", ul).map(li => [li.dataset.id, li]));
    const wanted = new Set(list.map(r => r.id));
    existing.forEach((li, id) => { if (!wanted.has(id)) li.remove(); });
    list.forEach((r, idx) => {
      let li = existing.get(r.id);
      const sig = postSig(r, idx);
      if (!li) {
        ul.insertAdjacentHTML("beforeend", postHTML(r, idx));
        li = ul.lastElementChild;
      } else if (li.dataset.sig !== sig) {
        updatePost(li, r, idx);
      }
      li.dataset.sig = sig;
      li.style.order = idx;
    });
    $("#emptyState").hidden = !loaded || list.length > 0;
    $("#emptyText").textContent = mode === "mis" && !reports.some(isMine)
      ? "Aún no tienes reportes registrados desde este dispositivo."
      : "No hay reportes con estos filtros.";
    lastRenderedIds = new Set(reports.map(r => r.id));
  }

  // Actualiza una tarjeta existente sin tocar su mapa (salvo que cambien las coordenadas)
  function updatePost(li, r, idx) {
    const tpl = document.createElement("template");
    tpl.innerHTML = postHTML(r, idx).trim();
    const fresh = tpl.content.firstElementChild;
    li.dataset.status = r.status;
    const oldPhoto = $(".post-photo", li), newPhoto = $(".post-photo", fresh);
    if ($("img", oldPhoto).getAttribute("src") !== $("img", newPhoto).getAttribute("src")) li.replaceChild(newPhoto, oldPhoto);
    else oldPhoto.replaceChild($(".post-type", newPhoto), $(".post-type", oldPhoto));

    const oldBody = $(".post-body", li), newBody = $(".post-body", fresh);
    const oldMap = $(".post-map", oldBody), newMap = $(".post-map", newBody);
    if ($("iframe", oldMap).getAttribute("src") !== $("iframe", newMap).getAttribute("src")) {
      li.replaceChild(newBody, oldBody);
      return;
    }
    [...oldBody.children].forEach(c => { if (c !== oldMap) c.remove(); });
    let beforeMap = true;
    [...newBody.children].forEach(c => {
      if (c === newMap) { beforeMap = false; return; }
      if (beforeMap) oldBody.insertBefore(c, oldMap); else oldBody.appendChild(c);
    });
  }
  // Refresca solo los textos de hora: reconstruir el feed recargaría todos los mapas
  function refreshTimes() {
    $$("#feedList time[data-ts]").forEach(el => {
      const ts = Number(el.dataset.ts);
      el.textContent = `${fmtTime(ts)} (${fmtAgo(ts)})`;
    });
  }

  function renderTally() {
    const done = reports.filter(r => r.status === "limpio" && isToday(r.cleanedAt)).length;
    setCount("#countDone", done);
    setCount("#countGoing", reports.filter(r => r.status === "camino").length);
    setCount("#countPending", reports.filter(r => r.status === "pendiente").length);
  }
  function setCount(sel, n) {
    const el = $(sel);
    if (el.textContent !== String(n)) {
      const grew = Number(el.textContent) < n;
      el.textContent = n;
      if (grew) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
    }
  }

  function renderMine() {
    const mine = reports.filter(isMine);
    $("#minePending").textContent = mine.filter(r => r.status === "pendiente").length;
    $("#mineGoing").textContent = mine.filter(r => r.status === "camino").length;
    $("#mineDone").textContent = mine.filter(r => r.status === "limpio").length;
  }

  function render() {
    renderMap();
    renderFeed();
    renderTally();
    renderMine();
    $$(".status-filter button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.status === filter.status)));
  }

  // Cambio de estado: se muestra al instante y se envía con PATCH; si falla, se revierte
  $("#feedList").addEventListener("click", async e => {
    const del = e.target.closest("[data-delete]");
    if (del) { deleteReport(del.closest(".post").dataset.id); return; }
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = btn.closest(".post").dataset.id;
    const r = reports.find(x => x.id === id);
    if (!r) return;
    const before = { status: r.status, updatedAt: r.updatedAt, cleanedAt: r.cleanedAt };
    const now = Date.now();
    const patch = { status: btn.dataset.act, updatedAt: now };
    if (patch.status === "limpio") patch.cleanedAt = now;
    Object.assign(r, patch);
    render();
    try {
      await write(() => api(`/${encodeURIComponent(id)}`, "PATCH", patch));
      toast(r.status === "limpio"
        ? `Marcado como limpio: ${zoneOf(r).short}.`
        : `Marcado en atención: ${zoneOf(r).short}. El foro ya lo muestra “En camino”.`);
    } catch (_) {
      Object.assign(r, before);
      if (before.cleanedAt === undefined) delete r.cleanedAt;
      if (before.updatedAt === undefined) delete r.updatedAt;
      render();
      toast("No se pudo guardar el cambio. Revisa tu conexión e inténtalo otra vez.");
    }
  });

  /* Eliminar: solo reportes propios. Se quita de la vista al instante y se borra en Firebase
     con DELETE; los demás dispositivos lo dejan de ver en su próximo sondeo. Si falla, vuelve. */
  async function deleteReport(id) {
    const idx = reports.findIndex(x => x.id === id);
    const r = reports[idx];
    if (!r || !canDelete(r)) return;
    if (!confirm("¿Eliminar este reporte?")) return;
    reports.splice(idx, 1);
    render();
    try {
      await write(() => api(`/${encodeURIComponent(id)}`, "DELETE"));
      removeMine(id);
      lastPayload = null; // fuerza a releer el muro en el siguiente sondeo
      toast("Reporte eliminado.");
      sync();
    } catch (_) {
      if (!reports.some(x => x.id === id)) reports.splice(Math.min(idx, reports.length), 0, r);
      render();
      toast("No se pudo eliminar el reporte. Revisa tu conexión e inténtalo otra vez.");
    }
  }

  /* ---------- Filtros ---------- */
  function fillZoneSelects() {
    const opts = ZONES.map(z => `<option value="${z.id}">${esc(z.name)}</option>`).join("");
    $("#filterZone").insertAdjacentHTML("beforeend", opts);
    $("#zoneSelect").innerHTML = `<option value="">Elige dónde está</option>` + opts;
    $("#typeOptions").innerHTML = TYPES.map((t, i) => `
      <label class="type-opt"><input type="radio" name="type" value="${t.id}" ${i === 0 ? "checked" : ""}><span>${esc(t.name)}</span></label>`).join("");
  }
  // El comentario solo se pide cuando el tipo es "Otros"
  function syncCommentField() {
    const isOtros = $("#reportForm").elements.type.value === "otros";
    $("#commentField").hidden = !isOtros;
    $("#comment").required = isOtros;
  }
  $("#filterZone").addEventListener("change", e => { filter.zone = e.target.value; render(); });
  $(".status-filter").addEventListener("click", e => {
    const b = e.target.closest("button[data-status]");
    if (!b) return;
    filter.status = b.dataset.status;
    render();
  });

  /* ---------- Modo de vista ---------- */
  function applyMode() {
    document.body.dataset.mode = mode;
    $(".staff-panel").hidden = mode !== "personal";
    $(".mine-panel").hidden = mode !== "mis";
    $$(".mode-switch button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.setMode === mode)));
    $("#feed-title").textContent = { personal: "Tachos por atender", mis: "Mis reportes publicados" }[mode] || "Reportes del campus";
    try { localStorage.setItem(MODE_KEY, mode); } catch (_) { /* sin acceso */ }
    render();
  }
  $(".mode-switch").addEventListener("click", e => {
    const b = e.target.closest("[data-set-mode]");
    if (!b || b.dataset.setMode === mode) return;
    mode = b.dataset.setMode;
    applyMode();
    window.scrollTo({ top: 0 });
  });

  /* ---------- Formulario de reporte ---------- */
  const dialog = $("#reportDialog");
  const form = $("#reportForm");
  let draft = null;

  function openReport() {
    draft = { photo: null, lat: null, lng: null, simulated: false };
    form.reset();
    $("#photoPreview").hidden = true;
    $("#photoPreview").removeAttribute("src");
    $("#photoDrop").classList.remove("has-photo");
    $("#photoHint strong").textContent = "Tomar foto";
    $("#formError").textContent = "";
    $("#formMap").hidden = true;
    $("#formMap").innerHTML = "";
    if (filter.zone !== "all") $("#zoneSelect").value = filter.zone;
    syncCommentField();
    dialog.showModal();
    requestGPS();
  }
  $$("[data-open-report]").forEach(b => b.addEventListener("click", openReport));
  $$("[data-close]").forEach(b => b.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener("close", () => { gpsToken++; });

  function setGPS(state, text, coords = "") {
    $("#gpsBox").dataset.state = state;
    $("#gpsText").textContent = text;
    $("#gpsCoords").textContent = coords;
  }

  // Muestra en el formulario el mismo mapa de Google que tendrá el reporte publicado
  function showFormMap() {
    const z = zoneById($("#zoneSelect").value) || nearestZone(draft.lat, draft.lng);
    $("#formMap").innerHTML = mapHTML(draft.lat, draft.lng, z, draft.simulated);
    $("#formMap").hidden = false;
  }

  // La ubicación siempre viene del GPS real del dispositivo
  function applyLocation(lat, lng, accuracy) {
    draft.lat = lat; draft.lng = lng; draft.accuracy = accuracy; draft.simulated = false;
    if (inPerimeter(lat, lng) && !$("#zoneSelect").value) $("#zoneSelect").value = nearestZone(lat, lng).id;
    updateLocationText();
    showFormMap();
  }

  // Texto de ubicación: coordenadas GPS + facultad o sector elegido
  function updateLocationText() {
    const z = zoneById($("#zoneSelect").value);
    if (draft.lat == null) {
      if (z) setGPS("idle", `Facultad o sector: ${z.name}. Usa tu GPS para marcar la ubicación.`);
      return;
    }
    const coords = `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}${draft.accuracy ? ` · precisión ±${Math.round(draft.accuracy)} m` : ""}`;
    const place = z ? ` · ${z.short}` : "";
    if (inPerimeter(draft.lat, draft.lng)) {
      setGPS("ok", `GPS real: estás dentro del campus ESPOCH${place}.`, coords);
    } else {
      const km = distanceKm(draft.lat, draft.lng, -1.655, -78.678);
      setGPS("warn", `GPS real: estás a ${km < 10 ? km.toFixed(1) : Math.round(km)} km del campus ESPOCH${place}.`, coords);
    }
  }

  // Cada pedido de GPS lleva un número: si el usuario elige una facultad mientras
  // el GPS sigue buscando, la respuesta tardía ya no pisa su elección.
  let gpsToken = 0;
  function requestGPS() {
    const token = ++gpsToken;
    if (!("geolocation" in navigator)) {
      setGPS("error", "Este navegador no permite leer el GPS.");
      return;
    }
    setGPS("idle", "Buscando tu ubicación…");
    navigator.geolocation.getCurrentPosition(
      pos => { if (token === gpsToken) applyLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy); },
      err => {
        if (token !== gpsToken) return;
        const msg = err.code === 1
          ? "No diste permiso de ubicación. Actívalo en el navegador y pulsa “Usar mi GPS”."
          : "No se pudo obtener el GPS. Sal a un lugar abierto y pulsa “Usar mi GPS”.";
        setGPS("error", msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }
  $("#gpsRetry").addEventListener("click", requestGPS);
  // Elegir una facultad solo actualiza el texto y la etiqueta del mapa; las coordenadas siguen siendo las del GPS
  $("#zoneSelect").addEventListener("change", () => {
    updateLocationText();
    if (draft.lat != null) showFormMap();
  });
  $("#typeOptions").addEventListener("change", syncCommentField);

  function readPhoto(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { $("#formError").textContent = "El archivo elegido no es una imagen."; return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      // Compresión antes de subir: máximo 800 px de ancho, JPEG calidad 0.7
      const scale = Math.min(1, 800 / img.width);
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      draft.photo = c.toDataURL("image/jpeg", 0.7);
      URL.revokeObjectURL(url);
      const prev = $("#photoPreview");
      prev.src = draft.photo; prev.hidden = false; prev.alt = "Vista previa de la foto";
      $("#photoDrop").classList.add("has-photo");
      $("#photoHint strong").textContent = "Cambiar foto";
      $("#formError").textContent = "";
    };
    img.onerror = () => { $("#formError").textContent = "No se pudo leer la imagen. Prueba con otra foto."; };
    img.src = url;
  }
  $("#photoInput").addEventListener("change", e => readPhoto(e.target.files[0]));
  $("#galleryInput").addEventListener("change", e => readPhoto(e.target.files[0]));

  let submitting = false;
  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (submitting) return;
    const zone = $("#zoneSelect").value;
    const type = form.elements.type.value;
    const comment = type === "otros" ? $("#comment").value.trim() : "";
    const err = !draft.photo ? "Agrega una foto del basurero o la basura."
      : draft.lat == null ? "Falta la ubicación. Pulsa “Usar mi GPS”."
      : !zone ? "Elige la facultad o sector."
      : type === "otros" && comment.length < 5 ? "Escribe un comentario corto sobre lo que pasó."
      : "";
    if (err) { $("#formError").textContent = err; return; }

    const r = { zone, type, comment, status: "pendiente", createdAt: Date.now(),
      lat: draft.lat, lng: draft.lng, simulated: draft.simulated, photo: draft.photo, authorId: localUserId };
    const submitBtn = $('button[type="submit"]', form);
    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Publicando…";
    $("#formError").textContent = "";
    try {
      const res = await write(() => api("", "POST", r));
      r.id = (await res.json()).name; // clave generada por Firebase
      addMine(r.id);
    } catch (_) {
      $("#formError").textContent = "No se pudo publicar el reporte. Revisa tu conexión e inténtalo otra vez.";
      return;
    } finally {
      submitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = "Publicar reporte";
    }
    reports.unshift(r);
    dialog.close();
    filter.status = "all";
    render();
    toast("Reporte publicado. El personal de limpieza ya lo ve.");
    document.querySelector(`[data-id="${CSS.escape(r.id)}"]`)?.scrollIntoView({ block: "center" });
  });

  /* ---------- Toast ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3200);
  }

  /* ---------- Tiempo real: sondeo a Firebase cada 4 s y refresco de horas ---------- */
  setInterval(() => { if (!document.hidden) sync(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  setInterval(refreshTimes, 30000);

  /* ---------- Inicio ---------- */
  fillZoneSelects();
  applyMode();
  sync();
})();
