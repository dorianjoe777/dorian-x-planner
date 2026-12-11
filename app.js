/* ============================================================
   Dorian X · Content Planner
   Calendar + Instagram grid preview with drag & drop.
   Data lives in localStorage; import/export via JSON files.
   ============================================================ */
(() => {
  "use strict";

  const STORE_KEY = "dorianx-planner-v1";
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------------- state ---------------- */
  const today = new Date();
  let state = {
    posts: [],
    gridOrder: [],
    viewYear: today.getFullYear(),
    viewMonth: today.getMonth(), // 0-based
  };
  let filters = { q: "", type: "all", status: "all" };
  let editingId = null;
  let pendingMedia = null; // {src, color}

  const uid = () => "p" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- media helpers ---------------- */
  /* quote safely for BOTH css url() and the HTML style="" attribute layer */
  function cssUrl(u) {
    return `url('${String(u).replace(/'/g, "%27").replace(/"/g, "%22")}')`;
  }
  function placeholder(post) {
    const c1 = post.color || "#7c5cff";
    const c2 = shade(c1, -45);
    const label = esc((post.title || "DX").slice(0, 2).toUpperCase());
    const svg =
      `<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600'>` +
      `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>` +
      `<stop offset='0' stop-color='${c1}'/><stop offset='1' stop-color='${c2}'/></linearGradient></defs>` +
      `<rect width='600' height='600' fill='url(#g)'/>` +
      `<text x='50%' y='54%' font-family='Arial' font-size='190' font-weight='bold' fill='rgba(255,255,255,0.82)' text-anchor='middle'>${label}</text>` +
      `</svg>`;
    return cssUrl(`data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, "%27")}`);
  }
  function shade(hex, pct) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || "");
    if (!m) return "#2b2f45";
    const adj = (v) => Math.max(0, Math.min(255, Math.round(v + (255 * pct) / 100)));
    const to = (v) => pad(adj(parseInt(v, 16)).toString(16));
    return `#${to(m[1])}${to(m[2])}${to(m[3])}`;
  }
  function bgFor(post) {
    const grad = `linear-gradient(135deg, ${post.color || "#7c5cff"}, ${shade(post.color || "#7c5cff", -45)})`;
    // gradient underneath acts as a fallback when a thumbnail URL cannot load
    return post.media ? `${cssUrl(post.media)}, ${grad}` : placeholder(post);
  }
  function shrinkImage(file) {
    // downscale to 720px so localStorage does not overflow
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const size = 720;
          const scale = Math.min(1, size / Math.max(img.width, img.height));
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const cv = document.createElement("canvas");
          cv.width = w; cv.height = h;
          cv.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL("image/jpeg", 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ---------------- persistence ---------------- */
  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ posts: state.posts, gridOrder: state.gridOrder }));
    } catch (e) {
      toast("Storage is full — try smaller images or export your data.");
    }
    mirror();
  }
  /* second copy in data/planner.json (written by server.js), so a cleared browser cannot lose the planner */
  let mirrorTimer = null;
  function mirror() {
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(() => {
      fetch("/api/planner", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ savedAt: new Date().toISOString(), posts: state.posts, gridOrder: state.gridOrder }),
      }).catch(() => {}); // no server running (file://): localStorage still has the data
    }, 300);
  }
  async function loadFromDisk() {
    try {
      const r = await fetch("/api/planner");
      if (!r.ok) return false;
      const data = await r.json();
      if (!Array.isArray(data.posts) || !data.posts.length) return false;
      state.posts = data.posts;
      state.gridOrder = Array.isArray(data.gridOrder) ? data.gridOrder : [];
      state.posts.forEach(normalizeStages);
      return true;
    } catch {
      return false;
    }
  }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      state.posts = Array.isArray(data.posts) ? data.posts : [];
      state.gridOrder = Array.isArray(data.gridOrder) ? data.gridOrder : [];
      state.posts.forEach(normalizeStages);
      return true;
    } catch {
      return false;
    }
  }

  /* ---------------- demo seed ---------------- */
  function seed() {
    const t = new Date();
    const day = (offset) => {
      const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset);
      return iso(d);
    };
    const raw = [
      { title: "Respirarte — lyric video (Opus 5.5 prompt)", type: "reel", status: "idea", date: day(2),
        caption: "Reference prompt for the lyric video. Motion ref: motionvideo.xyz/videos/anjmaxx-54da10\n#Respirarte #DorianX", color: "#7c5cff",
        stages: { idea: 100, script: 20 }, stageDue: { idea: day(-6), script: day(5) } },
      { title: "Cover art reveal", type: "carousel", status: "draft", date: day(4),
        caption: "Swipe → the cover for Respirarte. Out everywhere soon.", color: "#ff4d8d",
        stages: { idea: 100, script: 100, visual: 100, production: 45 }, stageDue: { production: day(-1) } },
      { title: "Studio snippet", type: "reel", status: "scheduled", date: day(6),
        caption: "Behind the mix. 15s cut for stories + reels.", color: "#23c9ff",
        stages: { idea: 100, script: 100, visual: 100, production: 100, editing: 100, review: 70 }, stageDue: { review: day(1) } },
      { title: "Pre-save link", type: "post", status: "scheduled", date: day(8),
        caption: "Pre-save Respirarte — link in bio.", color: "#2fd39a",
        stages: { idea: 100, script: 100, visual: 100, production: 100, editing: 100, review: 100, scheduled: 100 }, stageDue: { published: day(6) } },
      { title: "Lyric teaser #1", type: "story", status: "idea", date: day(10),
        caption: "First line of the chorus as a story teaser.", color: "#f5b544",
        stages: { idea: 100 }, stageDue: { script: day(4) } },
      { title: "Release day poster", type: "post", status: "idea", date: day(12),
        caption: "IT IS HERE. Respirarte out now.", color: "#ff7a45",
        stages: { idea: 60 }, stageDue: {} },
      { title: "Fan reaction repost", type: "carousel", status: "idea", date: null,
        caption: "Collect reactions after release.", color: "#9b6bff",
        stages: { idea: 100, script: 100, visual: 25 }, stageDue: { visual: day(9) } },
      { title: "Thank you message", type: "story", status: "idea", date: null,
        caption: "Thank-you story for day-one listeners.", color: "#45d0ff",
        stages: { idea: 100, script: 60 }, stageDue: { script: day(-2) } },
    ];
    state.posts = raw.map((r) => ({ id: uid(), media: null, ...r, stages: defaultStages(r.stages), stageDue: r.stageDue || {} }));
    state.gridOrder = state.posts.map((p) => p.id);
    save();
  }

  /* older saved posts / imported ideas get a full stage map */
  function normalizeStages(p) {
    p.stages = defaultStages(p.stages || {});
    p.stageDue = { ...(p.stageDue || {}) };
    return p;
  }

  /* ---------------- filtering ---------------- */
  function visiblePosts() {
    const q = filters.q.trim().toLowerCase();
    return state.posts.filter((p) => {
      if (filters.type !== "all" && p.type !== filters.type) return false;
      if (filters.status !== "all" && p.status !== filters.status) return false;
      if (q && !(`${p.title} ${p.caption}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }
  const postById = (id) => state.posts.find((p) => p.id === id);

  /* ============================================================
     STAGES (ids match the shared data layer, README-DATA.md)
     ============================================================ */
  const STAGES = [
    { id: "idea",       label: "Idea",           color: "#8b93a7" },
    { id: "script",     label: "Written",        color: "#4d8dff" },
    { id: "visual",     label: "Visual design",  color: "#23c9ff" },
    { id: "production", label: "Production",     color: "#ff7a45" },
    { id: "editing",    label: "Editing",        color: "#ff4d8d" },
    { id: "review",     label: "Review",         color: "#e0b0ff" },
    { id: "scheduled",  label: "Scheduled to post", color: "#7c5cff" },
    { id: "published",  label: "Posted",         color: "#2fd39a" },
  ];
  const TIMING = {
    ok:    { color: "#2fd39a", label: "On time" },
    soon:  { color: "#ffb020", label: "Close to due" },
    late:  { color: "#ff5b6b", label: "Overdue" },
    none:  { color: "#6c748c", label: "No due dates" },
  };

  function defaultStages(fill = {}) {
    const s = {};
    STAGES.forEach((st) => (s[st.id] = 0));
    return Object.assign(s, fill);
  }
  const stagePct = (p, id) => Number((p.stages || {})[id] || 0);

  /* first stage not yet at 100% = the stage the content is in right now */
  function currentStage(p) {
    for (const s of STAGES) if (stagePct(p, s.id) < 100) return s;
    return STAGES[STAGES.length - 1];
  }
  function isComplete(p) {
    return STAGES.every((s) => stagePct(p, s.id) >= 100);
  }

  /* second LED: are we still on schedule for the stage dues? */
  function timingState(p) {
    const due = p.stageDue || {};
    const today = new Date(); today.setHours(0, 0, 0, 0);
    let hasDue = false, late = false, soon = false;
    for (const s of STAGES) {
      const d = due[s.id];
      if (!d) continue;
      hasDue = true;
      if (stagePct(p, s.id) >= 100) continue; // completed stage: its date no longer counts
      const days = Math.round((new Date(d + "T00:00:00") - today) / 86400000);
      if (days < 0) late = true;
      else if (days <= 2) soon = true;
    }
    if (!hasDue) return TIMING.none;
    if (late) return TIMING.late;
    if (soon) return TIMING.soon;
    return TIMING.ok;
  }

  /* per-stage "little date" label: a completed stage is done, never late */
  function rowRel(p, sid) {
    if (stagePct(p, sid) >= 100) return { text: "done ✓", cls: "rel-ok" };
    return relLabel((p.stageDue || {})[sid] || null);
  }

  function relLabel(d) {
    if (!d) return { text: "—", cls: "rel-none" };
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const days = Math.round((new Date(d + "T00:00:00") - today) / 86400000);
    if (days < 0) return { text: `${-days}d late`, cls: "rel-late" };
    if (days === 0) return { text: "due today", cls: "rel-soon" };
    return { text: `in ${days}d`, cls: days <= 2 ? "rel-soon" : "rel-ok" };
  }

  /* ============================================================
     CALENDAR
     ============================================================ */
  function renderCalendar() {
    const y = state.viewYear, m = state.viewMonth;
    $("#monthLabel").textContent = new Date(y, m, 1).toLocaleString("en-US", { month: "long", year: "numeric" });

    const first = new Date(y, m, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday-first
    const gridStart = new Date(y, m, 1 - startOffset);
    const todayIso = iso(new Date());

    const posts = visiblePosts();
    const byDate = {};
    posts.forEach((p) => {
      if (!p.date) return;
      (byDate[p.date] ||= []).push(p);
    });

    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const key = iso(d);
      const other = d.getMonth() !== m;
      const items = (byDate[key] || []).sort((a, b) => a.title.localeCompare(b.title));
      cells.push(`
        <div class="day ${other ? "other" : ""} ${key === todayIso ? "today" : ""}" data-date="${key}">
          <div class="day-head">
            <span class="day-num">${d.getDate()}</span>
            <button class="day-add" data-add-date="${key}" title="Add post on ${key}">+</button>
          </div>
          ${items.map(chipHTML).join("")}
        </div>`);
    }
    $("#calendar").innerHTML = cells.join("");
    wireCalendarDnD();
  }

  const chipHTML = (p) => {
    const st = currentStage(p);
    const t = timingState(p);
    return `
    <div class="chip" draggable="true" data-id="${p.id}" title="${esc(p.title)} — hover 2s for stage sliders">
      <div class="chip-thumb" style="background-image:${bgFor(p)}"></div>
      <span class="chip-title">${esc(p.title)}</span>
      <span class="chip-leds">
        <i class="led led-stage" style="--led:${st.color}" title="Stage: ${st.label}"></i>
        <i class="led led-time" style="--led:${t.color}" title="Schedule: ${t.label}"></i>
      </span>
    </div>`;
  };

  /* ============================================================
     INSTAGRAM GRID PREVIEW
     ============================================================ */
  function renderGrid() {
    const ids = state.gridOrder.filter((id) => postById(id));
    const visible = new Set(visiblePosts().map((p) => p.id));
    const grid = $("#igGrid");

    if (!ids.length) {
      grid.innerHTML = `<div class="grid-empty">Your feed preview is empty.<br/>Drag posts from the calendar or the tray below into the grid.</div>`;
    } else {
      grid.innerHTML = ids.map((id) => {
        const p = postById(id);
        return `
        <div class="ig-cell ${visible.has(id) ? "" : "dim"}" draggable="true" data-id="${id}"
             style="background-image:${bgFor(p)};${visible.has(id) ? "" : "opacity:.35;"}">
          <span class="ig-badge">${typeIcon(p.type)} ${p.type.toUpperCase()}</span>
          <button class="rm" data-remove="${id}" title="Remove from grid">✕</button>
          <div class="veil"><b>${esc(p.title)}</b><span>${p.date ? esc(p.date) : "no date"} · ${p.status}</span></div>
        </div>`;
      }).join("");
    }

    // tray = posts not placed in the grid
    const trayIds = visiblePosts().map((p) => p.id).filter((id) => !ids.includes(id));
    const tray = $("#tray");
    $("#trayCount").textContent = trayIds.length;
    tray.innerHTML = trayIds.length
      ? trayIds.map((id) => {
          const p = postById(id);
          return `<div class="tray-item" draggable="true" data-id="${id}" style="background-image:${bgFor(p)}" title="${esc(p.title)}"><span class="tag">${esc(p.title)}</span></div>`;
        }).join("")
      : `<p class="tray-empty">Everything is placed in the grid. New posts land here — drag one into the grid above.</p>`;

    $("#statPosts").textContent = state.posts.length;
    wireGridDnD();
  }

  const typeIcon = (t) => ({ post: "▣", carousel: "▤", reel: "▶", story: "◎" }[t] || "▣");

  /* ============================================================
     STAGE SLIDER POPOVER — 2s hover on a calendar slot
     ============================================================ */
  let popPostId = null;
  let popCloseTimer = null;

  function updatePopLeds(p) {
    const st = currentStage(p), t = timingState(p);
    $("#popLedStage").style.setProperty("--led", st.color);
    $("#popLedTime").style.setProperty("--led", t.color);
    $("#popLedStage").title = "Stage: " + st.label;
    $("#popLedTime").title = "Schedule: " + t.label;
  }

  function refreshChipLeds(p) {
    const chip = document.querySelector(`.chip[data-id="${p.id}"]`);
    if (!chip) return;
    const st = currentStage(p), t = timingState(p);
    const l1 = chip.querySelector(".led-stage"), l2 = chip.querySelector(".led-time");
    if (l1) { l1.style.setProperty("--led", st.color); l1.title = "Stage: " + st.label; }
    if (l2) { l2.style.setProperty("--led", t.color); l2.title = "Schedule: " + t.label; }
  }

  function renderStageRows(p) {
    $("#stageRows").innerHTML = STAGES.map((s) => {
      const v = stagePct(p, s.id);
      const due = (p.stageDue || {})[s.id] || "";
      const rel = rowRel(p, s.id);
      return `
        <div class="stage-row" data-stage="${s.id}">
          <span class="stage-name"><i class="stage-dot" style="background:${s.color};color:${s.color}"></i>${s.label}</span>
          <input class="stage-slider" type="range" min="0" max="100" step="5" value="${v}" aria-label="${s.label} progress" />
          <span class="stage-pct">${v}%</span>
          <input class="stage-due" type="date" value="${due}" title="Little due date for: ${s.label}" />
          <span class="stage-rel ${rel.cls}">${rel.text}</span>
        </div>`;
    }).join("");
  }

  function openStagePop(id) {
    const p = postById(id);
    if (!p) return;
    normalizeStages(p);
    popPostId = id;
    clearTimeout(popCloseTimer);
    const pop = $("#stagePop");
    $(".pop-title", pop).textContent = p.title;
    renderStageRows(p);
    updatePopLeds(p);
    pop.hidden = false;
    const chip = document.querySelector(`.chip[data-id="${id}"]`);
    const r = chip ? chip.getBoundingClientRect() : { left: 40, top: 120, bottom: 160 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const left = Math.min(Math.max(12, r.left), Math.max(12, window.innerWidth - w - 12));
    let top = r.bottom + 10;
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 10);
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }

  function closeStagePop() {
    popPostId = null;
    clearTimeout(popCloseTimer);
    $("#stagePop").hidden = true;
  }

  /* ============================================================
     DRAG & DROP
     ============================================================ */
  function dragPayload(e, id) {
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
    e.currentTarget.classList.add("dragging");
  }
  function dragEnd(e) {
    e.currentTarget.classList.remove("dragging");
    $$(".drop-ok, .drop-before, .drop-after").forEach((el) => el.classList.remove("drop-ok", "drop-before", "drop-after"));
  }

  function wireCalendarDnD() {
    $$(".chip").forEach((chip) => {
      chip.addEventListener("dragstart", (e) => dragPayload(e, chip.dataset.id));
      chip.addEventListener("dragend", dragEnd);
      chip.addEventListener("click", () => openEditor(chip.dataset.id));
      // hover 2s on a content slot → stage sliders
      let hoverTimer;
      chip.addEventListener("mouseenter", () => {
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => openStagePop(chip.dataset.id), 2000);
      });
      chip.addEventListener("mouseleave", () => clearTimeout(hoverTimer));
    });
    $$(".day").forEach((day) => {
      day.addEventListener("dragover", (e) => { e.preventDefault(); day.classList.add("drop-ok"); });
      day.addEventListener("dragleave", () => day.classList.remove("drop-ok"));
      day.addEventListener("drop", (e) => {
        e.preventDefault();
        day.classList.remove("drop-ok");
        const p = postById(e.dataTransfer.getData("text/plain"));
        if (!p) return;
        p.date = day.dataset.date;
        save(); render();
        toast(`“${p.title}” moved to ${p.date}`);
      });
    });
    $$("[data-add-date]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openEditor(null, { date: btn.dataset.addDate });
      });
    });
  }

  function wireGridDnD() {
    // items in the grid + tray items are all draggable sources
    $$("#igGrid .ig-cell, #tray .tray-item").forEach((el) => {
      el.addEventListener("dragstart", (e) => dragPayload(e, el.dataset.id));
      el.addEventListener("dragend", dragEnd);
    });

    // click to edit (grid cells)
    $$("#igGrid .ig-cell").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest("[data-remove]")) return;
        openEditor(el.dataset.id);
      });
    });

    // remove-from-grid buttons
    $$("[data-remove]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeFromGrid(btn.dataset.remove);
      });
    });

    // drop targets inside the grid: reorder relative to a cell
    $$("#igGrid .ig-cell").forEach((cell) => {
      cell.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = cell.getBoundingClientRect();
        const after = e.clientX > rect.left + rect.width / 2;
        cell.classList.toggle("drop-after", after);
        cell.classList.toggle("drop-before", !after);
      });
      cell.addEventListener("dragleave", () => cell.classList.remove("drop-before", "drop-after"));
      cell.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = cell.getBoundingClientRect();
        const after = e.clientX > rect.left + rect.width / 2;
        cell.classList.remove("drop-before", "drop-after");
        moveIntoGrid(e.dataTransfer.getData("text/plain"), cell.dataset.id, after);
      });
    });

    const grid = $("#igGrid");
    grid.addEventListener("dragover", (e) => { e.preventDefault(); grid.classList.add("drop-ok"); });
    grid.addEventListener("dragleave", () => grid.classList.remove("drop-ok"));
    grid.addEventListener("drop", (e) => {
      e.preventDefault();
      grid.classList.remove("drop-ok");
      if (e.target.closest(".ig-cell")) return; // handled by the cell
      moveIntoGrid(e.dataTransfer.getData("text/plain"), null, true);
    });

    // dropping a grid item on the tray removes it from the grid
    const tray = $("#tray");
    tray.addEventListener("dragover", (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData("text/plain");
      if (state.gridOrder.includes(id)) tray.classList.add("drop-ok");
    });
    tray.addEventListener("dragleave", () => tray.classList.remove("drop-ok"));
    tray.addEventListener("drop", (e) => {
      e.preventDefault();
      tray.classList.remove("drop-ok");
      removeFromGrid(e.dataTransfer.getData("text/plain"));
    });
  }

  function moveIntoGrid(id, targetId, after) {
    if (!postById(id)) return;
    state.gridOrder = state.gridOrder.filter((x) => x !== id);
    if (!targetId) {
      state.gridOrder.push(id);
    } else {
      const idx = state.gridOrder.indexOf(targetId);
      state.gridOrder.splice(after ? idx + 1 : idx, 0, id);
    }
    save(); render();
  }
  function removeFromGrid(id) {
    state.gridOrder = state.gridOrder.filter((x) => x !== id);
    save(); render();
    toast("Removed from grid preview (post kept).");
  }

  /* ============================================================
     EDITOR
     ============================================================ */
  function openEditor(id, defaults = {}) {
    editingId = id;
    const p = id ? postById(id) : null;
    $("#modalTitle").textContent = p ? "Edit post" : "New post";
    $("#fTitle").value = p?.title || "";
    $("#fType").value = p?.type || "post";
    $("#fStatus").value = p?.status || "idea";
    $("#fDate").value = p?.date || defaults.date || "";
    $("#fCaption").value = p?.caption || "";
    $("#fColor").value = p?.color || "#7c5cff";
    pendingMedia = p ? { media: p.media, color: p.color } : { media: null, color: "#7c5cff" };
    $("#fMediaUrl").value = p?.media && !p.media.startsWith("data:") ? p.media : "";
    renderMediaPreview();
    $("#btnDelete").style.visibility = p ? "visible" : "hidden";
    $("#modal").hidden = false;
    setTimeout(() => $("#fTitle").focus(), 30);
  }
  function closeEditor() {
    $("#modal").hidden = true;
    editingId = null;
    pendingMedia = null;
  }
  function renderMediaPreview() {
    const c = $("#fColor").value;
    const src = pendingMedia?.media;
    const post = { media: src, color: c, title: $("#fTitle").value };
    $("#fMediaPreview").style.backgroundImage = bgFor(post);
  }

  function saveEditor() {
    const title = $("#fTitle").value.trim() || "Untitled post";
    const payload = {
      title,
      type: $("#fType").value,
      status: $("#fStatus").value,
      date: $("#fDate").value || null,
      caption: $("#fCaption").value,
      color: $("#fColor").value,
      media: pendingMedia?.media || null,
    };
    const wasEdit = Boolean(editingId);
    if (wasEdit) {
      Object.assign(postById(editingId), payload);
    } else {
      const p = normalizeStages({ id: uid(), ...payload });
      state.posts.push(p);
      state.gridOrder.push(p.id); // new posts appear at the end of the grid
    }
    save(); render(); closeEditor();
    toast(wasEdit ? "Post updated." : "Post added to the calendar and grid.");
  }

  function deletePost() {
    if (!editingId) return;
    state.posts = state.posts.filter((p) => p.id !== editingId);
    state.gridOrder = state.gridOrder.filter((x) => x !== editingId);
    save(); render(); closeEditor();
    toast("Post deleted.");
  }

  /* ============================================================
     IMPORT / EXPORT
     ============================================================ */

  /* --- interop with the shared data layer (data/ideas.json, README-DATA.md) --- */
  function mapPlanType(freeText) {
    const t = String(freeText || "").toLowerCase();
    if (/reel|video|mv|teaser|clip/.test(t)) return "reel";
    if (/carousel|swipe|gallery|album/.test(t)) return "carousel";
    if (/stor/.test(t)) return "story";
    return "post";
  }
  function mapIdeaStatus(idea) {
    const s = idea.stages || {};
    const num = (k) => Number(s[k] || 0);
    if (num("published") > 0) return "published";
    if (num("scheduled") > 0) return "scheduled";
    if (["script", "visual", "production", "editing", "review"].some((k) => num(k) > 0)) return "draft";
    const st = String(idea.status || "").toLowerCase();
    if (/publish/.test(st)) return "published";
    if (/sched/.test(st)) return "scheduled";
    if (/draft|progress|making|collect/.test(st)) return "draft";
    return "idea";
  }
  function ideaCaption(idea) {
    const parts = [];
    if (idea.referencePrompt) parts.push(idea.referencePrompt);
    (Array.isArray(idea.notes) ? idea.notes : []).forEach((n) => parts.push(typeof n === "string" ? n : n.text || ""));
    if (idea.reference && idea.reference.url) parts.push(`Ref: ${idea.reference.url}`);
    return parts.filter(Boolean).join("\n\n");
  }
  function postFromIdea(idea) {
    return {
      id: idea.id || uid(),
      title: idea.title || "Untitled",
      type: mapPlanType(idea.type),
      typeLabel: idea.type || null,
      status: mapIdeaStatus(idea),
      date: idea.date || idea.publishDate || null,
      caption: ideaCaption(idea),
      media: (idea.reference && idea.reference.thumbnail) || null,
      color: "#7c5cff",
      stages: defaultStages(idea.stages || {}), // stage sliders, same ids as the data layer
      stageDue: { ...(idea.stageDue || idea.dueDates || {}) }, // little due dates per stage
      source: idea, // original fields preserved so export round-trips
    };
  }
  function ideaFromPost(p) {
    const idea = p.source && typeof p.source === "object" ? { ...p.source } : {};
    idea.id = p.id;
    idea.title = p.title;
    idea.type = p.typeLabel || p.type;
    idea.status = p.status;
    if (p.date) idea.date = p.date;
    if (p.caption && !idea.referencePrompt) idea.referencePrompt = p.caption;
    if (p.media) idea.reference = { ...(idea.reference || {}), thumbnail: p.media };
    if (p.stages) idea.stages = { ...p.stages };
    if (p.stageDue) idea.stageDue = { ...p.stageDue };
    return idea;
  }

  function exportJSON() {
    const payload = {
      version: 1,
      artist: "Dorian X",
      updatedAt: iso(new Date()),
      posts: state.posts,
      gridOrder: state.gridOrder,
      ideas: state.posts.map(ideaFromPost), // data/ideas.json-compatible, unknown fields kept
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "dorianx-planner.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Exported dorianx-planner.json");
  }
  function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        const incoming = (Array.isArray(data.ideas)
          ? data.ideas.map(postFromIdea) // shared data layer (README-DATA.md schema)
          : Array.isArray(data.posts) ? data.posts : Array.isArray(data) ? data : [])
          .map((p) => ({ id: p.id || uid(), title: "Untitled", type: "post", status: "idea", date: null, caption: "", color: "#7c5cff", media: null, ...p }));
        if (!incoming.length) throw new Error("no posts");
        // merge (upsert by id): importing ideas.json must not wipe already-planned posts
        let added = 0, updated = 0;
        incoming.forEach((p) => {
          const existing = state.posts.find((x) => x.id === p.id);
          if (existing) {
            const gridIdx = state.gridOrder.indexOf(existing.id);
            Object.assign(existing, p);
            if (gridIdx < 0) state.gridOrder.push(existing.id);
            updated++;
          } else {
            state.posts.push(p);
            state.gridOrder.push(p.id);
            added++;
          }
        });
        save(); render();
        toast(`Imported ${added} new · updated ${updated} · existing posts kept.`);
        // if the file carries a planned grid order (planner export), apply it
        if (Array.isArray(data.gridOrder) && data.gridOrder.length) {
          const known = new Set(state.posts.map((p) => p.id));
          const ordered = data.gridOrder.filter((id) => known.has(id));
          state.gridOrder = [...ordered, ...state.gridOrder.filter((id) => !ordered.includes(id))];
          save(); render();
        }
      } catch {
        toast("Could not read that file — expected planner JSON.");
      }
    };
    reader.readAsText(file);
  }

  /* ============================================================
     IDEA LAB — Jev-powered arrangement (probabilities only)
     ============================================================ */
  const CAT = window.CONTENT_CATALOG;
  let labPlan = null;

  function openLab() {
    $("#labModal").hidden = false;
    if (!$("#labFrom").value) {
      const t = new Date();
      $("#labFrom").value = iso(t);
      $("#labTo").value = iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 28));
    }
    $("#labModel").value = localStorage.getItem("subq_model") || window.JEV.DEFAULT_MODEL;
    if (!$("#labKey").value) $("#labKey").value = localStorage.getItem("subq_api_key") || "";
  }
  function closeLab() { $("#labModal").hidden = true; }

  function renderLabCats() {
    $("#labCats").innerHTML = Object.entries(CAT.CATS)
      .map(([id, c]) => `<button type="button" class="cat-chip on" data-cat="${id}" style="--chip-color:${c.color}"><i></i>${c.name}</button>`)
      .join("");
    $$("#labCats .cat-chip").forEach((chip) =>
      chip.addEventListener("click", () => chip.classList.toggle("on"))
    );
  }

  const fmtDay = (d) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short" });

  function renderLabResults(plan) {
    const el = $("#labResults");
    el.innerHTML = plan.items.map((it) => {
      const cat = CAT.CATS[it.cat];
      const pct = Math.round(it.probability * 100);
      const conf = it.confidence;
      return `
      <div class="lab-item ${it.pinned ? "pinned" : ""}">
        <div class="lab-item-date">
          <b>${fmtDay(it.date)}</b>
          <span>${it.pinned ? "your order · #" + (it.slot + 1) : "slot " + (it.slot + 1)}</span>
        </div>
        <div class="lab-item-main">
          <div class="lab-item-title">${esc(it.typeName)}<span class="lab-cat" style="color:${cat.color}">${cat.name}</span></div>
          <div class="lab-item-vibes">
            <span class="vibe-chip">${esc(it.vibeName)}</span>
            ${(it.vibeProbs || []).slice(1, 3).map((v) => `<span class="vibe-chip alt">${esc(v.name)} ${Math.round(v.p * 100)}%</span>`).join("")}
          </div>
          ${it.signals.length ? `<div class="lab-signals"><b>matched in brief:</b> ${it.signals.join(", ")}</div>` : ""}
          <div class="lab-alts">
            ${(it.top || []).slice(1, 4).map((a) => `
              <div class="lab-alt"><span>${esc(a.name)}</span><div class="bar"><i style="width:${Math.round(a.p * 100)}%"></i></div><span class="val">${Math.round(a.p * 100)}%</span></div>`).join("")}
          </div>
        </div>
        <div class="lab-item-prob">
          <b>${pct}%</b>
          <div class="prob-bar"><i style="width:${pct}%"></i></div>
          <span class="conf ${conf >= 0.5 ? "lab-conf-hi" : "lab-conf-lo"}">${conf != null ? "confidence " + conf.toFixed(2) : ""}</span>
          <button class="btn btn-ghost lab-regen" data-slot="${it.slot}" title="Ask Jev for another option for this slot">↻ another</button>
        </div>
      </div>`;
    }).join("") + `
      <p class="lab-empty">Model ${esc(plan.model)} · ${plan.usage?.input_tokens ?? "?"} in / ${plan.usage?.output_tokens ?? "?"} out tokens
      ${plan.pins ? " · " + plan.pins + " piece(s) pinned from your own order" : ""}
      ${plan.force ? ` · <b>style forced from your brief: ${esc(CAT.vibeById(plan.force)?.name || plan.force)}</b>` : ""}.
      Placement is deterministic: your slot order is kept, and Jev's probabilities decide how hard each piece competes for its category's best days.
      Use <b>↻ another</b> on any row to get a different option for that slot.</p>`;
  }

  async function runLab() {
    const btn = $("#labGenerate");
    const from = $("#labFrom").value, to = $("#labTo").value;
    const categories = $$("#labCats .cat-chip.on").map((c) => c.dataset.cat);
    if (!from || !to) return toast("Pick a date range first.");
    if (to < from) return toast("The end date must be after the start date.");
    if (!categories.length) return toast("Select at least one category.");
    btn.disabled = true;
    btn.textContent = "Jev is scoring…";
    try {
      // content types already used in the planner → Jev avoids overusing them
      const usedTypeIds = state.posts
        .map((p) => window.JEV.matchType(`${p.title} ${p.caption}`, CAT.TYPES))
        .filter(Boolean)
        .map((t) => t.id);
      labPlan = await window.JEV.generatePlan({
        brief: $("#labBrief").value.trim(),
        count: Number($("#labCount").value) || 6,
        from, to,
        releaseDate: $("#labRelease").value || null,
        categories,
        usedTypeIds,
        existingPosts: state.posts,
        onStatus: (s) => ($("#labStatus").textContent = s),
      });
      renderLabResults(labPlan);
      $("#labAddAll").disabled = false;
      $("#labStatus").textContent = labPlan.force
        ? `Style forced from your brief: ${CAT.vibeById(labPlan.force)?.name} — ${labPlan.items.length} pieces arranged.`
        : `${labPlan.items.length} pieces arranged — review and add them below.`;
    } catch (e) {
      $("#labStatus").textContent = "";
      toast("Jev error: " + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Generate with Jev";
    }
  }

  /* regenerate one slot with a fresh Jev choice, then re-place the plan */
  async function regenSlot(slotIdx) {
    if (!labPlan) return;
    const item = labPlan.items.find((i) => i.slot === slotIdx);
    if (!item) return;
    const from = $("#labFrom").value, to = $("#labTo").value;
    const brief = $("#labBrief").value.trim();
    try {
      $("#labStatus").textContent = `Jev: finding another option for slot #${slotIdx + 1}…`;
      await window.JEV.regenerateSlot(item, {
        brief,
        categories: $$("#labCats .cat-chip.on").map((c) => c.dataset.cat),
        from, to,
        releaseDate: $("#labRelease").value || null,
        existingPosts: state.posts,
        force: labPlan.force || window.JEV.forcedVibe(brief),
        otherTypeIds: labPlan.items.filter((x) => x !== item).map((x) => x.typeId),
        otherNames: labPlan.items.filter((x) => x !== item).map((x) => x.typeName),
        onStatus: (s) => ($("#labStatus").textContent = s),
      });
      labPlan.items.sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot);
      renderLabResults(labPlan);
      $("#labStatus").textContent = `Slot #${slotIdx + 1} → ${item.typeName}. Same date kept.`;
    } catch (e) {
      $("#labStatus").textContent = "";
      toast("Jev error: " + e.message);
    }
  }

  function addPlanToPlanner() {
    if (!labPlan) return;
    const n = labPlan.items.length;
    labPlan.items.forEach((it) => {
      const cat = CAT.CATS[it.cat];
      const t = CAT.typeById(it.typeId);
      const p = normalizeStages({
        id: uid(),
        title: `${it.typeName} — ${it.vibeName}`,
        type: it.fmt || "post",
        typeLabel: it.typeName,
        typeId: it.typeId, // catalog id, so future plans space against this piece
        cat: it.cat,
        status: "idea",
        date: it.date,
        caption:
          `${t.desc}\n\nVibe: ${it.vibeName}` +
          (it.signals.length ? `\nMatched in brief: ${it.signals.join(", ")}` : "") +
          `\nPlanned in the Idea Lab (Jev fit ${Math.round(it.probability * 100)}%).`,
        color: cat.color,
        media: null,
      });
      state.posts.push(p);
      state.gridOrder.push(p.id);
    });
    save(); render(); closeLab();
    toast(`${n} pieces added to the calendar & grid.`);
    labPlan = null;
    $("#labAddAll").disabled = true;
  }

  /* ============================================================
     TOAST + MISC
     ============================================================ */
  let toastTimer;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2600);
  }

  function render() {
    renderCalendar();
    renderGrid();
  }

  /* ---------------- events ---------------- */
  function bind() {
    $("#btnPrev").addEventListener("click", () => {
      state.viewMonth--;
      if (state.viewMonth < 0) { state.viewMonth = 11; state.viewYear--; }
      renderCalendar();
    });
    $("#btnNext").addEventListener("click", () => {
      state.viewMonth++;
      if (state.viewMonth > 11) { state.viewMonth = 0; state.viewYear++; }
      renderCalendar();
    });
    $("#btnToday").addEventListener("click", () => {
      state.viewYear = today.getFullYear();
      state.viewMonth = today.getMonth();
      renderCalendar();
    });
    $("#btnAdd").addEventListener("click", () => openEditor(null, { date: iso(new Date()) }));

    $("#searchInput").addEventListener("input", (e) => { filters.q = e.target.value; render(); });
    $("#filterType").addEventListener("change", (e) => { filters.type = e.target.value; render(); });
    $("#filterStatus").addEventListener("change", (e) => { filters.status = e.target.value; render(); });

    // overflow menu
    const menu = $("#moreMenu");
    $("#btnMore").addEventListener("click", (e) => { e.stopPropagation(); menu.classList.toggle("open"); });
    document.addEventListener("click", () => menu.classList.remove("open"));
    menu.addEventListener("click", (e) => {
      const act = e.target.dataset?.act;
      if (!act) return;
      menu.classList.remove("open");
      if (act === "export") exportJSON();
      if (act === "import") $("#importFile").click();
      if (act === "sort") {
        state.gridOrder = [...state.gridOrder].sort((a, b) => {
          const pa = postById(a), pb = postById(b);
          return (pa?.date || "9999").localeCompare(pb?.date || "9999");
        });
        save(); render(); toast("Grid sorted by publish date.");
      }
      if (act === "clearGrid") { state.gridOrder = []; save(); render(); toast("Grid preview emptied — posts kept in the calendar."); }
      if (act === "reset") {
        if (!confirm("Erase ALL posts and restore the demo data? Export first if you want to keep them.")) return;
        seed(); render(); toast("Demo data restored.");
      }
    });
    $("#importFile").addEventListener("change", (e) => {
      if (e.target.files[0]) importJSON(e.target.files[0]);
      e.target.value = "";
    });
    $("#btnShuffle").addEventListener("click", () => {
      state.gridOrder = [...state.gridOrder].sort(() => Math.random() - 0.5);
      save(); render(); toast("Grid shuffled.");
    });

    // modal
    $("#btnCloseModal").addEventListener("click", closeEditor);
    $("#btnCancel").addEventListener("click", closeEditor);
    $("#btnSave").addEventListener("click", saveEditor);
    $("#btnDelete").addEventListener("click", deletePost);
    $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeEditor(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#modal").hidden) closeEditor();
      else if (e.key === "Escape" && !$("#labModal").hidden) closeLab();
      else if (e.key === "Escape" && popPostId) closeStagePop();
      if (e.key === "n" && (e.metaKey || e.ctrlKey) && $("#modal").hidden) {
        e.preventDefault();
        openEditor(null, { date: iso(new Date()) });
      }
    });

    // stage popover
    $("#popClose").addEventListener("click", closeStagePop);
    $("#stagePop").addEventListener("mouseenter", () => clearTimeout(popCloseTimer));
    $("#stagePop").addEventListener("mouseleave", () => {
      clearTimeout(popCloseTimer);
      popCloseTimer = setTimeout(closeStagePop, 350);
    });
    document.addEventListener("mousedown", (e) => {
      if (!popPostId) return;
      if (e.target.closest("#stagePop") || e.target.closest(".chip")) return;
      closeStagePop();
    });
    $("#stageRows").addEventListener("input", (e) => {
      const p = postById(popPostId);
      const row = e.target.closest(".stage-row");
      if (!p || !row || !e.target.classList.contains("stage-slider")) return;
      const v = Number(e.target.value);
      normalizeStages(p);
      p.stages[row.dataset.stage] = v;
      row.querySelector(".stage-pct").textContent = v + "%";
      const rel = rowRel(p, row.dataset.stage);
      const relEl = row.querySelector(".stage-rel");
      relEl.textContent = rel.text;
      relEl.className = "stage-rel " + rel.cls;
      save(); refreshChipLeds(p); updatePopLeds(p);
    });
    $("#stageRows").addEventListener("change", (e) => {
      const p = postById(popPostId);
      const row = e.target.closest(".stage-row");
      if (!p || !row) return;
      if (e.target.classList.contains("stage-due")) {
        normalizeStages(p);
        p.stageDue[row.dataset.stage] = e.target.value || null;
        const rel = rowRel(p, row.dataset.stage);
        const relEl = row.querySelector(".stage-rel");
        relEl.textContent = rel.text;
        relEl.className = "stage-rel " + rel.cls;
        save(); refreshChipLeds(p); updatePopLeds(p);
      }
    });

    // media
    $("#btnPickFile").addEventListener("click", () => $("#fFile").click());
    $("#fFile").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const dataUrl = await shrinkImage(file);
        pendingMedia = { ...(pendingMedia || {}), media: dataUrl };
        $("#fMediaUrl").value = "";
        renderMediaPreview();
      } catch {
        toast("Could not read that image.");
      }
      e.target.value = "";
    });
    $("#fMediaUrl").addEventListener("input", (e) => {
      pendingMedia = { ...(pendingMedia || {}), media: e.target.value.trim() || null };
      renderMediaPreview();
    });
    $("#btnClearMedia").addEventListener("click", () => {
      pendingMedia = { ...(pendingMedia || {}), media: null };
      $("#fMediaUrl").value = "";
      renderMediaPreview();
    });
    $("#fColor").addEventListener("input", renderMediaPreview);
    $("#fTitle").addEventListener("input", renderMediaPreview);

    // Idea Lab (Jev)
    $("#btnLab").addEventListener("click", openLab);
    $("#labClose").addEventListener("click", closeLab);
    $("#labCancel").addEventListener("click", closeLab);
    $("#labModal").addEventListener("click", (e) => { if (e.target.id === "labModal") closeLab(); });
    $("#labGenerate").addEventListener("click", runLab);
    $("#labAddAll").addEventListener("click", addPlanToPlanner);
    $("#labResults").addEventListener("click", (e) => {
      const b = e.target.closest(".lab-regen");
      if (b) regenSlot(Number(b.dataset.slot));
    });
    $("#labModel").addEventListener("change", (e) =>
      localStorage.setItem("subq_model", e.target.value.trim() || window.JEV.DEFAULT_MODEL));
    $("#labKey").addEventListener("change", (e) =>
      localStorage.setItem("subq_api_key", e.target.value.trim()));
    $("#labTest").addEventListener("click", async () => {
      const btn = $("#labTest");
      btn.disabled = true; btn.textContent = "Testing…";
      try {
        const r = await window.JEV.callJev({
          model: $("#labModel").value.trim() || window.JEV.DEFAULT_MODEL,
          state: "Connection test from the Dorian X planner.",
          questions: { ok: { type: "choice", instructions: "Is this a connection test?", criteria: { yes: "it is a test", no: "it is not" } } },
        });
        $("#labStatus").textContent = `Connected — model ${r.model}, answer “${r.answers?.ok?.choice}”.`;
      } catch (e) {
        $("#labStatus").textContent = "Connection failed: " + e.message;
      } finally {
        btn.disabled = false; btn.textContent = "Test connection";
      }
    });
    renderLabCats();
  }

  /* ---------------- boot ---------------- */
  (async () => {
    load();
    if (!state.posts.length) {
      if (await loadFromDisk()) save(); // restore the browser copy too
      else seed();
    }
    bind();
    render();
  })();
})();