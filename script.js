/* ESPOCH Limpia — foro ambiental del campus matriz (Riobamba) */
(() => {
  "use strict";

  const STORE_KEY = "espochLimpia.reports.v1";
  const MODE_KEY = "espochLimpia.mode";

  /* ---------- Campus: plano esquemático (coordenadas del SVG 400x300) ----------
     Proyección lineal: y 20→280 = lat −1.6505→−1.6600 ; x 20→380 = lng −78.6825→−78.6735
     El centro del plano (200,150) cae en ≈ −1.6552, −78.6780. */
  const PROJ = { lat0: -1.6505, lat1: -1.6600, lng0: -78.6825, lng1: -78.6735, x0: 20, x1: 380, y0: 20, y1: 280 };
  const toLatLng = (x, y) => ({
    lat: PROJ.lat0 + ((y - PROJ.y0) / (PROJ.y1 - PROJ.y0)) * (PROJ.lat1 - PROJ.lat0),
    lng: PROJ.lng0 + ((x - PROJ.x0) / (PROJ.x1 - PROJ.x0)) * (PROJ.lng1 - PROJ.lng0),
  });
  const toXY = (lat, lng) => ({
    x: PROJ.x0 + ((lng - PROJ.lng0) / (PROJ.lng1 - PROJ.lng0)) * (PROJ.x1 - PROJ.x0),
    y: PROJ.y0 + ((lat - PROJ.lat0) / (PROJ.lat1 - PROJ.lat0)) * (PROJ.y1 - PROJ.y0),
  });

  // Perímetro del campus (polígono en coordenadas del plano)
  const PERIMETER = [[34, 40], [250, 26], [372, 58], [380, 214], [338, 282], [150, 286], [28, 250], [22, 130]];

  const ZONES = [
    { id: "rectorado", name: "Rectorado", x: 205, y: 62 },
    { id: "ciencias", name: "Facultad de Ciencias", short: "Ciencias", x: 105, y: 82 },
    { id: "fie", name: "Facultad de Informática y Electrónica (FIE)", short: "FIE", x: 305, y: 92 },
    { id: "admin", name: "Facultad de Administración de Empresas", short: "Adm. de Empresas", x: 95, y: 150 },
    { id: "salud", name: "Facultad de Salud Pública", short: "Salud Pública", x: 208, y: 132 },
    { id: "mecanica", name: "Facultad de Mecánica", short: "Mecánica", x: 310, y: 168 },
    { id: "canchas", name: "Canchas deportivas", short: "Canchas", x: 205, y: 196 },
    { id: "naturales", name: "Facultad de Recursos Naturales", short: "Rec. Naturales", x: 105, y: 228 },
    { id: "pecuarias", name: "Facultad de Ciencias Pecuarias", short: "C. Pecuarias", x: 225, y: 252 },
    { id: "comedor", name: "Comedor Universitario", short: "Comedor", x: 322, y: 236 },
  ].map(z => ({ ...z, short: z.short || z.name, ...toLatLng(z.x, z.y) }));
  const zoneById = id => ZONES.find(z => z.id === id);

  const TYPES = [
    { id: "lleno", name: "Basurero lleno", weight: 0 },
    { id: "suelo", name: "Basura tirada en el suelo", weight: 1 },
    { id: "reciclable", name: "Desperdicios reciclables", weight: 2 },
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
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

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
    const at = (id, dx = 0, dy = 0) => { const z = zoneById(id); return toLatLng(z.x + dx, z.y + dy); };
    return [
      { id: uid(), zone: "fie", type: "lleno", status: "pendiente", createdAt: now - 18 * min,
        comment: "El basurero junto a los laboratorios de la FIE está lleno, ya se riega la basura. Por favor vengan a vaciarlo.",
        ...at("fie", 6, 4), photo: samplePhoto("lleno", "#CFE0EE"), simulated: false },
      { id: uid(), zone: "comedor", type: "suelo", status: "camino", createdAt: now - 47 * min, updatedAt: now - 9 * min,
        comment: "Después del almuerzo quedaron fundas y vasos tirados en la entrada del comedor.",
        ...at("comedor", -5, 3), photo: samplePhoto("suelo", "#DDE6EC"), simulated: false },
      { id: uid(), zone: "mecanica", type: "reciclable", status: "pendiente", createdAt: now - 95 * min,
        comment: "Hay botellas plásticas y cartones acumulados atrás del taller de Mecánica. Se pueden llevar a reciclaje.",
        ...at("mecanica", 4, -6), photo: samplePhoto("reciclable", "#D6E4E9"), simulated: false },
      { id: uid(), zone: "canchas", type: "lleno", status: "limpio", createdAt: now - 3 * 60 * min, updatedAt: now - 70 * min, cleanedAt: now - 70 * min,
        comment: "Se encuentra sucio el basurero de aquí, por favor venir a limpiar.",
        ...at("canchas", -8, 2), photo: samplePhoto("lleno", "#E3EAEE"), simulated: false },
    ];
  }

  /* ---------- Estado ---------- */
  let reports = load();
  let filter = { zone: "all", status: "all" };
  let mode = localStorage.getItem(MODE_KEY) === "personal" ? "personal" : "foro";
  let lastRenderedIds = new Set(reports.map(r => r.id));

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) { const data = JSON.parse(raw); if (Array.isArray(data)) return data; }
    } catch (_) { /* datos corruptos: se recrean */ }
    const seeded = seedReports();
    localStorage.setItem(STORE_KEY, JSON.stringify(seeded));
    return seeded;
  }
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(reports));
      return true;
    } catch (_) {
      toast("El almacenamiento del navegador está lleno. Borra reportes limpios antiguos o restaura los de ejemplo.");
      return false;
    }
  }

  /* ---------- Plano del campus ---------- */
  function renderMap() {
    const svg = $("#campusMap");
    const pending = id => reports.filter(r => r.zone === id && r.status !== "limpio").length;
    const peaks = `<path class="map-peak" d="M250 22 l14 -10 l8 6 l12 -12 l18 16"/>`;
    const roads = `
      <path class="map-road" d="M40 112 C140 104 260 108 360 120"/>
      <path class="map-road" d="M160 40 C168 120 160 200 170 282"/>
      <path class="map-road" d="M260 30 C262 120 270 210 262 282"/>`;
    const greens = `<ellipse class="map-green" cx="200" cy="196" rx="44" ry="20"/><ellipse class="map-green" cx="80" cy="200" rx="40" ry="22"/>`;
    const zones = ZONES.map(z => {
      const n = pending(z.id);
      const w = Math.round(z.short.length * 6 + 14), h = 21;
      return `<g class="map-zone ${n ? "" : "is-clean"} ${filter.zone === z.id ? "is-active" : ""}" data-zone="${z.id}" tabindex="0" role="button"
        aria-label="${esc(z.name)}: ${n ? n + " reportes sin limpiar" : "sin reportes pendientes"}">
        <rect x="${z.x - w / 2}" y="${z.y - h / 2}" width="${w}" height="${h}" rx="3"/>
        <text x="${z.x}" y="${z.y + 3.6}" text-anchor="middle">${esc(z.short)}</text>
        <circle class="badge" cx="${z.x + w / 2}" cy="${z.y - h / 2}" r="8.5"/>
        <text class="badge-n" x="${z.x + w / 2}" y="${z.y - h / 2 + 3.5}">${n || "✓"}</text>
      </g>`;
    }).join("");
    svg.innerHTML = `
      <polygon class="map-perimeter" points="${PERIMETER.map(p => p.join(",")).join(" ")}"/>
      ${greens}${roads}${peaks}
      <text class="map-label" x="30" y="296">Av. Pedro Vicente Maldonado · Panamericana Sur</text>
      <text class="map-label" x="300" y="16">N ↑ Chimborazo</text>
      ${zones}`;
    const total = reports.filter(r => r.status !== "limpio").length;
    $("#mapSummary").textContent = total
      ? `${total} ${total === 1 ? "punto espera" : "puntos esperan"} limpieza. Toca una zona para filtrar.`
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
      (filter.zone === "all" || r.zone === filter.zone) &&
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
    const z = zoneById(r.zone), t = typeById(r.type), st = STATUS[r.status];
    const coords = `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`;
    const mapUrl = `https://www.google.com/maps?q=${r.lat},${r.lng}`;
    const outside = !inPerimeter(r.lat, r.lng);
    const isNew = !lastRenderedIds.has(r.id);
    const prio = mode === "personal" && r.status !== "limpio" ? `<span class="priority">Prioridad ${idx + 1}</span>` : "";
    return `
      <li class="post ${isNew ? "is-new" : ""}" data-status="${r.status}" data-id="${r.id}">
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
          <p class="post-comment">${esc(r.comment)}</p>
          <p class="post-meta">
            <time datetime="${new Date(r.createdAt).toISOString()}" title="${fmtAgo(r.createdAt)}">${fmtTime(r.createdAt)} (${fmtAgo(r.createdAt)})</time>
            <a href="${mapUrl}" target="_blank" rel="noopener">${coords}</a>
            ${r.simulated ? "<span>Ubicación simulada</span>" : ""}
            ${outside ? '<span class="outside">Fuera del perímetro ESPOCH</span>' : ""}
            ${r.status === "limpio" && r.cleanedAt ? `<span>Limpiado ${fmtAgo(r.cleanedAt)}</span>` : ""}
          </p>
          <div class="post-actions">
            <button type="button" class="btn btn-going" data-act="camino" ${r.status !== "pendiente" ? "disabled" : ""}>En atención</button>
            <button type="button" class="btn btn-done" data-act="limpio" ${r.status === "limpio" ? "disabled" : ""}>Limpio / Vaciado</button>
          </div>
        </div>
      </li>`;
  }

  function renderFeed() {
    const list = sortedReports();
    $("#feedList").innerHTML = list.map(postHTML).join("");
    $("#emptyState").hidden = list.length > 0;
    lastRenderedIds = new Set(reports.map(r => r.id));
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

  function render() {
    renderMap();
    renderFeed();
    renderTally();
    $$(".status-filter button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.status === filter.status)));
  }

  $("#feedList").addEventListener("click", e => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = btn.closest(".post").dataset.id;
    const r = reports.find(x => x.id === id);
    if (!r) return;
    r.status = btn.dataset.act;
    r.updatedAt = Date.now();
    if (r.status === "limpio") r.cleanedAt = Date.now();
    save();
    render();
    toast(r.status === "limpio"
      ? `Marcado como limpio: ${zoneById(r.zone).short}.`
      : `Marcado en atención: ${zoneById(r.zone).short}. El foro ya lo muestra “En camino”.`);
  });

  /* ---------- Filtros ---------- */
  function fillZoneSelects() {
    const opts = ZONES.map(z => `<option value="${z.id}">${esc(z.name)}</option>`).join("");
    $("#filterZone").insertAdjacentHTML("beforeend", opts);
    $("#zoneSelect").innerHTML = `<option value="">Elige dónde está</option>` + opts;
    $("#typeOptions").innerHTML = TYPES.map((t, i) => `
      <label class="type-opt"><input type="radio" name="type" value="${t.id}" ${i === 0 ? "checked" : ""}><span>${esc(t.name)}</span></label>`).join("");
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
    $$(".mode-switch button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.setMode === mode)));
    $("#feed-title").textContent = mode === "personal" ? "Tachos por atender" : "Reportes del campus";
    localStorage.setItem(MODE_KEY, mode);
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
    if (filter.zone !== "all") $("#zoneSelect").value = filter.zone;
    dialog.showModal();
    requestGPS();
  }
  $$("[data-open-report]").forEach(b => b.addEventListener("click", openReport));
  $$("[data-close]").forEach(b => b.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });

  function setGPS(state, text, coords = "") {
    $("#gpsBox").dataset.state = state;
    $("#gpsText").textContent = text;
    $("#gpsCoords").textContent = coords;
  }

  function applyLocation(lat, lng, simulated, accuracy) {
    draft.lat = lat; draft.lng = lng; draft.simulated = simulated;
    const coords = `${lat.toFixed(5)}, ${lng.toFixed(5)}${accuracy ? ` · precisión ±${Math.round(accuracy)} m` : ""}`;
    if (inPerimeter(lat, lng)) {
      const near = nearestZone(lat, lng);
      if (!simulated && !$("#zoneSelect").value) $("#zoneSelect").value = near.id;
      setGPS("ok", simulated
        ? `Ubicación simulada dentro de ${near.short}, campus ESPOCH.`
        : `Estás dentro del campus ESPOCH, cerca de ${near.short}.`, coords);
    } else {
      const km = distanceKm(lat, lng, -1.655, -78.678);
      setGPS("warn", `Tu ubicación está a ${km < 10 ? km.toFixed(1) : Math.round(km)} km del campus ESPOCH. Si estás probando desde una PC, usa “Simular ubicación”.`, coords);
    }
  }

  function requestGPS() {
    if (!("geolocation" in navigator)) {
      setGPS("error", "Este navegador no permite leer el GPS. Usa “Simular ubicación en la zona elegida”.");
      return;
    }
    setGPS("idle", "Buscando tu ubicación…");
    navigator.geolocation.getCurrentPosition(
      pos => applyLocation(pos.coords.latitude, pos.coords.longitude, false, pos.coords.accuracy),
      err => {
        const msg = err.code === 1
          ? "No diste permiso de ubicación. Actívalo en el navegador o usa “Simular ubicación”."
          : "No se pudo obtener el GPS. Sal a un lugar abierto o usa “Simular ubicación”.";
        setGPS("error", msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
    );
  }
  $("#gpsRetry").addEventListener("click", requestGPS);
  $("#gpsSimulate").addEventListener("click", () => {
    let id = $("#zoneSelect").value;
    if (!id) { id = ZONES[Math.floor(Math.random() * ZONES.length)].id; $("#zoneSelect").value = id; }
    const z = zoneById(id);
    const jitter = () => (Math.random() - 0.5) * 0.00025;
    applyLocation(z.lat + jitter(), z.lng + jitter(), true);
  });

  function readPhoto(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { $("#formError").textContent = "El archivo elegido no es una imagen."; return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 900, scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      draft.photo = c.toDataURL("image/jpeg", 0.72);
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

  form.addEventListener("submit", e => {
    e.preventDefault();
    const zone = $("#zoneSelect").value;
    const type = form.elements.type.value;
    const comment = $("#comment").value.trim();
    const err = !draft.photo ? "Agrega una foto del basurero o la basura."
      : draft.lat == null ? "Falta la ubicación. Usa tu GPS o simula una ubicación en la zona."
      : !zone ? "Elige la facultad o sector."
      : comment.length < 5 ? "Escribe un comentario corto sobre lo que encontraste."
      : "";
    if (err) { $("#formError").textContent = err; return; }

    const r = { id: uid(), zone, type, comment, status: "pendiente", createdAt: Date.now(),
      lat: draft.lat, lng: draft.lng, simulated: draft.simulated, photo: draft.photo };
    reports.unshift(r);
    if (!save()) { reports.shift(); return; }
    dialog.close();
    filter.status = "all";
    render();
    toast("Reporte publicado. El personal de limpieza ya lo ve.");
    document.querySelector(`[data-id="${r.id}"]`)?.scrollIntoView({ block: "center" });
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

  /* ---------- Tiempo real: sincroniza pestañas y refresca horas ---------- */
  window.addEventListener("storage", e => {
    if (e.key !== STORE_KEY) return;
    reports = load();
    render();
    $("#liveText").textContent = "Actualizado " + new Date().toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" });
  });
  setInterval(renderFeed, 30000);

  $("#resetData").addEventListener("click", () => {
    if (!confirm("Esto reemplaza todos los reportes guardados en este dispositivo por los 4 de ejemplo. ¿Continuar?")) return;
    reports = seedReports();
    save();
    filter = { zone: "all", status: "all" };
    $("#filterZone").value = "all";
    render();
    toast("Reportes de ejemplo restaurados.");
  });

  /* ---------- Inicio ---------- */
  fillZoneSelects();
  applyMode();
})();
