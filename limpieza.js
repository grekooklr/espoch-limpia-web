/* EcoClick ESPOCH — Panel del personal de limpieza */
(() => {
  "use strict";

  const DB_BASE = "https://ecoclick-espoch-default-rtdb.firebaseio.com";
  const POLL_MS = 4000;

  // Mismas facultades/sectores que la app de estudiantes (script.js)
  const ZONES = [
    { id: "fie", name: "Facultad de Informática y Electrónica (FIE)", lat: -1.6566, lng: -78.6775 },
    { id: "mecanica", name: "Facultad de Mecánica", lat: -1.6572, lng: -78.6792 },
    { id: "ciencias", name: "Facultad de Ciencias", lat: -1.6554, lng: -78.6788 },
    { id: "fade", name: "Facultad de Administración de Empresas (FADE)", lat: -1.6548, lng: -78.6772 },
    { id: "salud", name: "Facultad de Salud Pública (Medicina / Nutrición)", lat: -1.6529, lng: -78.6796 },
    { id: "naturales", name: "Facultad de Recursos Naturales", lat: -1.6538, lng: -78.6812 },
    { id: "pecuarias", name: "Facultad de Ciencias Pecuarias", lat: -1.6522, lng: -78.6820 },
    { id: "comedor", name: "Comedor Universitario / Bienestar Politécnico", lat: -1.6550, lng: -78.6795 },
    { id: "rectorado", name: "Rectorado y Administración Central", lat: -1.6558, lng: -78.6768 },
  ];
  const TYPES = {
    lleno: { name: "Basurero lleno", weight: 0 },
    suelo: { name: "Basura tirada en el suelo", weight: 1 },
    reciclable: { name: "Desperdicios reciclables", weight: 2 },
    otros: { name: "Otros", weight: 3 },
  };
  const STATUS = {
    pendiente: { label: "Pendiente", order: 0 },
    camino: { label: "En camino", order: 1 },
    limpio: { label: "Limpio", order: 2 },
  };

  /* ---------- Utilidades ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const own = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

  const zoneById = id => ZONES.find(z => z.id === id);
  function nearestZone(lat, lng) {
    let best = ZONES[0], d = Infinity;
    ZONES.forEach(z => {
      const dz = (z.lat - lat) ** 2 + (z.lng - lng) ** 2;
      if (dz < d) { d = dz; best = z; }
    });
    return best;
  }
  const zoneOf = r => zoneById(r.zone) || nearestZone(r.lat, r.lng);
  const mapsUrl = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

  const fmtTime = ts => new Date(ts).toLocaleString("es-EC", {
    weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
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

  /* ---------- Firebase (REST) ----------
     Sin cabecera Content-Type: el cuerpo va como texto plano y Firebase lo lee como JSON. */
  async function fetchReports() {
    const res = await fetch(`${DB_BASE}/reportes.json`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Firebase respondió ${res.status}`);
    return res.text();
  }
  async function patchReport(firebaseKey, patch) {
    const res = await fetch(`${DB_BASE}/reportes/${encodeURIComponent(firebaseKey)}.json`, {
      method: "PATCH", cache: "no-store", body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`Firebase respondió ${res.status}`);
  }

  // La base es pública: solo se muestran reportes bien formados
  function validReport(r) {
    return r && typeof r === "object" && own(TYPES, r.type) && own(STATUS, r.status) &&
      Number.isFinite(r.lat) && Number.isFinite(r.lng) && Number.isFinite(r.createdAt) &&
      typeof r.photo === "string" && r.photo.startsWith("data:image/");
  }

  /* ---------- Estado ---------- */
  let reports = [];
  let loaded = false;
  const filter = { zone: "all", status: "all" };

  /* Mientras haya un PATCH en curso se descartan las lecturas que empezaron antes,
     así el sondeo no devuelve por un instante el estado viejo. */
  let pendingWrites = 0, writeVersion = 0;
  let lastPayload = null, syncing = false, online = null;

  async function sync() {
    if (syncing) return;
    syncing = true;
    const v = writeVersion;
    try {
      const text = await fetchReports();
      if (pendingWrites || v !== writeVersion) return;
      setOnline(true);
      if (text === lastPayload && loaded) return;
      lastPayload = text;
      const data = JSON.parse(text);
      reports = Object.entries(data && typeof data === "object" ? data : {})
        .map(([key, r]) => ({ ...r, key }))
        .filter(validReport);
      loaded = true;
      render();
    } catch (_) {
      setOnline(false);
    } finally {
      syncing = false;
    }
  }

  function setOnline(ok) {
    if (ok === online) return;
    online = ok;
    $("#liveText").textContent = ok ? "En vivo" : "Sin conexión · reintentando";
    $(".live").classList.toggle("is-offline", !ok);
  }

  /* ---------- Render ---------- */
  function visibleReports() {
    return reports
      .filter(r => (filter.zone === "all" || zoneOf(r).id === filter.zone) &&
        (filter.status === "all" || r.status === filter.status))
      .sort((a, b) =>
        STATUS[a.status].order - STATUS[b.status].order ||
        TYPES[a.type].weight - TYPES[b.type].weight ||
        a.createdAt - b.createdAt);
  }

  const pinIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" fill="currentColor"/><circle cx="12" cy="10" r="2.6" fill="#fff"/></svg>`;

  function cardHTML(r) {
    const z = zoneOf(r), t = TYPES[r.type], st = STATUS[r.status];
    const coords = `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`;
    const comment = typeof r.comment === "string" ? r.comment.trim() : "";
    const stateBtn = (s, label) => {
      const on = r.status === s;
      return `<button type="button" class="btn" data-set="${s}" aria-pressed="${on}">${label}</button>`;
    };
    return `
      <li class="post" data-status="${r.status}" data-key="${esc(r.key)}">
        <div class="post-photo">
          <img src="${esc(r.photo)}" alt="Foto del reporte: ${esc(t.name.toLowerCase())} en ${esc(z.name)}" loading="lazy">
          <span class="post-type">${esc(t.name)}</span>
        </div>
        <div class="post-body">
          <div class="post-top">
            <div>
              <p class="post-title">${esc(t.name)}</p>
              <h2 class="post-zone">${esc(z.name)}</h2>
            </div>
            <span class="status" data-s="${r.status}">${st.label}</span>
          </div>
          ${comment ? `<p class="post-comment">${esc(comment)}</p>` : ""}
          <p class="post-meta">
            <time datetime="${new Date(r.createdAt).toISOString()}" data-ts="${r.createdAt}">${fmtTime(r.createdAt)} · ${fmtAgo(r.createdAt)}</time>
            <span class="post-coords">GPS ${coords}</span>
          </p>
          <a class="btn btn-ghost btn-sm btn-maps" href="${mapsUrl(r.lat, r.lng)}" target="_blank" rel="noopener">
            ${pinIcon} Ver ubicación en Google Maps
          </a>
          <div class="state-actions" role="group" aria-label="Cambiar estado del reporte">
            ${stateBtn("pendiente", "Pendiente")}
            ${stateBtn("camino", "En camino")}
            ${stateBtn("limpio", "Limpio")}
          </div>
        </div>
      </li>`;
  }

  /* Reconciliación por clave: solo se reemplazan las tarjetas que cambiaron,
     así las fotos no se recargan en cada sondeo. El orden va con CSS `order`. */
  const cardSig = r => JSON.stringify([r.status, r.zone, r.type, r.comment, r.lat, r.lng, r.createdAt, r.photo.length]);

  function renderList() {
    const ul = $("#feedList");
    const list = visibleReports();
    const existing = new Map($$(":scope > li.post", ul).map(li => [li.dataset.key, li]));
    const wanted = new Set(list.map(r => r.key));
    existing.forEach((li, key) => { if (!wanted.has(key)) li.remove(); });
    list.forEach((r, idx) => {
      const sig = cardSig(r);
      let li = existing.get(r.key);
      if (!li || li.dataset.sig !== sig) {
        const tpl = document.createElement("template");
        tpl.innerHTML = cardHTML(r).trim();
        const fresh = tpl.content.firstElementChild;
        if (li) li.replaceWith(fresh); else ul.appendChild(fresh);
        li = fresh;
        li.dataset.sig = sig;
      }
      li.style.order = idx;
    });
    const empty = $("#emptyState");
    empty.hidden = loaded && list.length > 0;
    empty.textContent = !loaded ? "Cargando reportes…"
      : reports.length ? "No hay reportes con estos filtros." : "Aún no se ha recibido ningún reporte.";
  }

  function renderTally() {
    setCount("#countPending", reports.filter(r => r.status === "pendiente").length);
    setCount("#countGoing", reports.filter(r => r.status === "camino").length);
    setCount("#countDone", reports.filter(r => r.status === "limpio").length);
  }
  function setCount(sel, n) {
    const el = $(sel);
    if (el.textContent === String(n)) return;
    const grew = Number(el.textContent) < n;
    el.textContent = n;
    if (grew && loaded) { el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); }
  }

  function render() {
    renderTally();
    renderList();
    $$(".status-filter button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.status === filter.status)));
  }

  function refreshTimes() {
    $$("#feedList time[data-ts]").forEach(el => {
      const ts = Number(el.dataset.ts);
      el.textContent = `${fmtTime(ts)} · ${fmtAgo(ts)}`;
    });
  }

  /* ---------- Cambio de estado: PATCH inmediato a Firebase ----------
     La tarjeta se actualiza al instante; si Firebase falla, vuelve a su estado anterior. */
  $("#feedList").addEventListener("click", async e => {
    const btn = e.target.closest("button[data-set]");
    if (!btn) return;
    const key = btn.closest(".post").dataset.key;
    const r = reports.find(x => x.key === key);
    const next = btn.dataset.set;
    if (!r || r.status === next) return;

    const before = { status: r.status, updatedAt: r.updatedAt, cleanedAt: r.cleanedAt };
    const now = Date.now();
    // null borra el campo en Firebase: "cleanedAt" solo existe mientras está limpio
    const patch = { status: next, updatedAt: now, cleanedAt: next === "limpio" ? now : null };
    r.status = next; r.updatedAt = now;
    if (next === "limpio") r.cleanedAt = now; else delete r.cleanedAt;
    render();

    pendingWrites++; writeVersion++;
    try {
      await patchReport(key, patch);
      lastPayload = null; // fuerza a releer en el siguiente sondeo
      toast(`${zoneOf(r).name}: ${STATUS[next].label}.`);
    } catch (_) {
      Object.assign(r, before);
      if (before.cleanedAt === undefined) delete r.cleanedAt;
      if (before.updatedAt === undefined) delete r.updatedAt;
      render();
      toast("No se pudo guardar el cambio. Revisa tu conexión e inténtalo otra vez.");
    } finally {
      pendingWrites--; writeVersion++;
    }
  });

  /* ---------- Filtros ---------- */
  $("#filterZone").insertAdjacentHTML("beforeend",
    ZONES.map(z => `<option value="${z.id}">${esc(z.name)}</option>`).join(""));
  $("#filterZone").addEventListener("change", e => { filter.zone = e.target.value; render(); });
  $(".status-filter").addEventListener("click", e => {
    const b = e.target.closest("button[data-status]");
    if (!b) return;
    filter.status = b.dataset.status;
    render();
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

  /* ---------- Tiempo real: sondeo a Firebase cada 4 s ---------- */
  setInterval(() => { if (!document.hidden) sync(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });
  setInterval(refreshTimes, 30000);

  render();
  sync();
})();
