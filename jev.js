/* ============================================================
   Jev engine — Idea Lab
   Talks to Jev (TypeSafe System One) for probabilistic content
   classification, then places the results deterministically.
   No LLM text generation anywhere: probabilities in, plan out.
   ============================================================ */
(() => {
  "use strict";

  const C = window.CONTENT_CATALOG;
  const API_URL = "https://api.subq.ai/v1/systemone";
  const DEFAULT_MODEL = "subq-snap-1.3";

  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => new Date(s + "T00:00:00");
  const dayDiff = (a, b) => Math.round((parseISO(a) - parseISO(b)) / 86400000);

  const model = () => (localStorage.getItem("subq_model") || DEFAULT_MODEL).trim();
  const apiKey = () =>
    (window.SUBQ_API_KEY || localStorage.getItem("subq_api_key") || "").trim();

  /* ---------------- transport ---------------- */
  /* Jev rejects requests that are too large (max_tokens_exceeded), and every
     choice question carries the whole criteria list. So each question goes in its
     own request and the answers are merged back together. */
  async function callJev(req) {
    const names = Object.keys(req.questions || {});
    if (names.length <= 1) return callJevOnce(req);
    const merged = { model: req.model, answers: {}, usage: { input_tokens: 0, output_tokens: 0 } };
    for (const name of names) {
      const r = await callJevOnce({ ...req, questions: { [name]: req.questions[name] } });
      Object.assign(merged.answers, r.answers || {});
      merged.usage.input_tokens += (r.usage && r.usage.input_tokens) || 0;
      merged.usage.output_tokens += (r.usage && r.usage.output_tokens) || 0;
    }
    return merged;
  }

  async function callJevOnce(req) {
    const errors = [];
    // 1) local proxy (server.js) — keeps the key server-side and avoids CORS
    try {
      const r = await fetch("/api/jev", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      const text = await r.text();
      if (r.ok) return JSON.parse(text);
      // The proxy answered: surface its real error (quota, auth, bad request) instead of falling back.
      let msg = text;
      try { const j = JSON.parse(text); msg = j.message || j.error || text; } catch {}
      throw new Error(`Jev API ${r.status}: ${String(msg).slice(0, 300)}`);
    } catch (e) {
      if (e.message.startsWith("Jev API ")) throw e;
      errors.push("proxy: unreachable");
    }
    // 2) direct call to Jev
    const key = apiKey();
    if (!key) throw new Error("No SubQ API key set. " + errors.join(" | "));
    let r2;
    try {
      r2 = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify(req),
      });
    } catch (e) {
      throw new Error("SubQ unreachable: " + e.message);
    }
    if (!r2.ok) throw new Error(`Jev API ${r2.status}: ${(await r2.text()).slice(0, 200)}`);
    return await r2.json();
  }

  /* ---------------- catalog → Jev criteria ---------------- */
  function typeCriteria(pool) {
    const c = {};
    pool.forEach((t) => {
      const styles = t.vibes.map((v) => C.vibeById(v).name).join(", ");
      c[t.name] = `${t.desc}. Styles: ${styles}.`;
    });
    return c;
  }
  function vibeCriteria(vibeIds) {
    const c = {};
    vibeIds.forEach((v) => {
      const vv = C.vibeById(v);
      if (vv) c[vv.name] = vv.desc;
    });
    return c;
  }

  /* ---------------- deterministic helpers ---------------- */
  const ORDINALS = {
    first: 1, "1st": 1, "1.": 1, "1)": 1,
    second: 2, "2nd": 2, "2.": 2, "2)": 2,
    third: 3, "3rd": 3, "3.": 3, "3)": 3,
    fourth: 4, "4th": 4, "4.": 4, "4)": 4,
    fifth: 5, "5th": 5, "5.": 5, "5)": 5,
    sixth: 6, "6th": 6, "6.": 6, "6)": 6,
    seventh: 7, "7th": 7, "7.": 7, "7)": 7,
    eighth: 8, "8th": 8, "8.": 8, "8)": 8,
    ninth: 9, "9th": 9, "9.": 9, "9)": 9,
    tenth: 10, "10th": 10, "10.": 10, "10)": 10,
    eleventh: 11, "11th": 11, "11.": 11,
    twelfth: 12, "12th": 12, "12.": 12,
    thirteenth: 13, "13th": 13, "13.": 13,
    fourteenth: 14, "14th": 14, "14.": 14,
    fifteenth: 15, "15th": 15, "15.": 15,
  };

  /* match a text fragment to the most likely content type (deterministic) */
  function matchType(text, pool) {
    const t = text.toLowerCase();
    let best = null, bestScore = 0;
    pool.forEach((ty) => {
      let s = 0;
      if (t.includes(ty.name.toLowerCase())) s += 12;
      ty.tags.forEach((tag) => {
        if (tag.includes(" ") && t.includes(tag)) s += 4;
        else if (tag.length > 3 && t.includes(tag)) s += 2;
      });
      ty.name.toLowerCase().split(/[^a-z]+/).forEach((w) => {
        if (w.length > 3 && t.includes(w)) s += 1;
      });
      if (s > bestScore) { bestScore = s; best = ty; }
    });
    return bestScore >= 3 ? best : null;
  }

  /* if the brief states an explicit order ("first clips, second …"), honour it */
  function explicitPins(brief, pool) {
    const pins = [];
    const lines = String(brief || "").split(/[\n\r]+|(?<=\.)\s+(?=[A-Za-z])/);
    lines.forEach((line) => {
      const m = line.trim().match(/^([\w.\)#]{1,10})[\s:,\)\-.]+(.+)$/);
      if (!m) return;
      const ord = ORDINALS[m[1].toLowerCase().replace(/^\W+|\W+$/g, "")] ||
        ORDINALS[m[1].toLowerCase()];
      if (!ord) return;
      const type = matchType(m[2], pool);
      if (type && !pins.some((p) => p.type.id === type.id)) {
        pins.push({ slot: ord - 1, type });
      }
    });
    return pins.sort((a, b) => a.slot - b.slot);
  }

  /* deterministic "why" signals: brief words that hit this type */
  function signalsFor(briefText, t) {
    const words = new Set(
      String(briefText).toLowerCase().match(/[a-zà-ÿ]{4,}/g) || []
    );
    const hits = new Set();
    const check = (w) => { if (w.length > 3 && words.has(w)) hits.add(w); };
    t.tags.forEach((tag) => tag.split(/\s+/).forEach(check));
    t.vibes.forEach((v) => (C.vibeById(v)?.tags || []).forEach(check));
    return [...hits].slice(0, 6);
  }

  /* deterministic vibe forcing from the brief:
     "all retro-pixel", "everything dreamy", "keep it surreal", "style: elegant", …
     (theme language like "vibes of love" is NOT a style force) */
  function forcedVibe(brief) {
    const text = String(brief || "").toLowerCase().replace(/[_\-/]+/g, " ").replace(/\s+/g, " ");
    let best = null, bestLen = 0;
    Object.entries(C.VIBES).forEach(([id, v]) => {
      const nameWords = v.name.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4);
      const keys = [id, v.name, ...nameWords, ...(v.tags || [])]
        .map((k) => k.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim())
        .filter((k) => k.length >= 4)
        .sort((a, b) => b.length - a.length);
      keys.forEach((k) => {
        const re = new RegExp(
          `\\b(?:all|everything|only|force\\w*|make\\s+it|must\\s+be|keep\\s+it|entirely|style|vibes?)\\b[\\s:,]{1,3}` +
          `(?:it\\s+|in\\s+)?(?!about\\b|of\\b|for\\b|to\\b|i\\b|want\\b|is\\b)[^.!?]{0,12}?\\b${k.replace(/ /g, "\\s+")}\\b`,
          "i"
        );
        if (re.test(text) && k.length > bestLen) { best = id; bestLen = k.length; }
      });
    });
    return best;
  }

  /* ---------------- deterministic placement ----------------
     Jev probabilities decide how strongly each piece competes for
     its category's best days; slot order (your order) stays monotone.
     No randomness anywhere.                                        */
  function place(items, range, existingPosts, only) {
    const from = parseISO(range.from), to = parseISO(range.to);
    const release = range.release ? parseISO(range.release) : null;
    const days = [];
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    const total = Math.max(1, days.length - 1);

    // `only` = the pieces to re-place; every other piece keeps its date
    const keep = only ? new Set(items.filter((x) => !only.includes(x) && x.date)) : new Set();
    items.forEach((it) => { if (!keep.has(it)) { delete it.date; delete it.dayScore; } });
    const load = {}; // iso → posts already there (existing + kept + placed)
    (existingPosts || []).forEach((p) => { if (p.date) load[p.date] = (load[p.date] || 0) + 1; });
    keep.forEach((x) => { load[x.date] = (load[x.date] || 0) + 1; });

    const typeKeyOf = (p) =>
      p.typeId || (C.TYPES.find((t) => t.name === p.typeLabel) || {}).id || null;

    let prevISO = range.from;
    items.forEach((it) => {
      if (keep.has(it)) { prevISO = it.date; return; }
      const t = C.typeById(it.typeId) || { cat: it.cat, cadence: 3 };
      const cat = C.CATS[t.cat] || C.CATS[it.cat];
      const strength = 0.75 + 0.75 * (it.probability ?? 0.5); // Jev score → day competition
      const gap = Math.max(1, Math.floor(t.cadence / 2));
      let best = null, bestScore = -Infinity;

      days.forEach((d, idx) => {
        const di = iso(d);
        const n = load[di] || 0;
        if (n >= 2) return;                                 // never overload a day (hard)

        let score = 0;
        // your order is a strong preference, not a wall: pieces may land earlier
        // only when the calendar has no room left after them
        if (dayDiff(di, prevISO) < gap) score -= 12; // your order first; broken only if the days are full
        score += cat.dayBias.includes(d.getDay()) ? 3 : -1;
        // shaping: release/promo → the release date; performance → late; process → middle
        if (cat.shaping === "release") {
          const anchor = release ? Math.abs(dayDiff(di, iso(release))) : total - idx;
          score += 4 * Math.exp(-anchor / 3);
        } else if (cat.shaping === "late") {
          score += (idx / total) * 2.5;
        } else if (cat.shaping === "middle") {
          score -= Math.abs(idx - total / 2) / total * 2.5;
        }
        // spacing vs. existing + already placed pieces (same type or category)
        const others = [...(existingPosts || []), ...items.filter((x) => x.date && x !== it)];
        others.forEach((p) => {
          if (!p.date) return;
          const key = typeKeyOf(p);
          const sameType = key === it.typeId;
          const pcat = key ? (C.typeById(key) || {}).cat : null;
          const sameCat = pcat === t.cat;
          if (!sameType && !sameCat) return;
          const gapDays = Math.abs(dayDiff(di, p.date));
          const need = sameType ? t.cadence : Math.ceil(t.cadence / 2);
          if (gapDays < need) score -= (need - gapDays) * (sameType ? 1.6 : 0.8);
        });
        score -= n * 1.5; // busy days lose
        score *= strength; // Jev probability decides how hard it competes

        if (score > bestScore) { bestScore = score; best = di; }
      });

      if (!best) {
        // every day is full: take the least crowded one
        best = days.map((d) => ({ d, n: load[iso(d)] || 0 }))
          .sort((a, b) => a.n - b.n)[0].d;
        best = iso(best);
      }
      it.date = best;
      load[it.date] = (load[it.date] || 0) + 1;
      it.dayScore = Math.round(bestScore * 100) / 100;
      prevISO = it.date;
    });
    return items;
  }

  /* ---------------- plan generation ---------------- */
  async function generatePlan(opts) {
    const {
      brief, count, from, to, releaseDate, categories,
      usedTypeIds = [], existingPosts = [], onStatus = () => {},
    } = opts;

    const fullPool = C.TYPES.filter((t) => categories.includes(t.cat));
    if (!fullPool.length) throw new Error("No content types in the selected categories.");
    const n = Math.max(1, Math.min(30, Number(count) || 6));

    /* forced vibe from the brief ("all retro-pixel", "keep it dreamy") →
       only conforming types compete, and every piece gets that style */
    const force = forcedVibe(brief);
    const conforming = force ? fullPool.filter((t) => t.vibes.includes(force)) : [];
    const pool = conforming.length >= Math.min(3, n) ? conforming : fullPool;

    const pins = explicitPins(brief, fullPool); // your own order always wins
    onStatus(`Jev: classifying ${pool.length} content types into ${n} slots…`);

    /* slots: explicit order wins, the rest are filled by Jev */
    const slots = Array.from({ length: n }, (_, i) => null);
    pins.forEach((p) => { if (p.slot < n) slots[p.slot] = p.type; });

    const state =
      `Artist: Dorian X, preparing social media content around a music release.\n` +
      `Brief from the artist (emotional core, vibes, any explicit preferences or ordering):\n` +
      `${String(brief || "").trim() || "(no brief given — suggest a balanced mix)"}\n` +
      `Already created / planned content types to avoid overusing: ` +
      `${usedTypeIds.map((id) => C.typeById(id)?.name || id).join("; ") || "none yet"}.\n` +
      `Plan size: ${n} pieces of content.`;

    /* request 1 — one atomic Choice per open slot, full probabilities over the list */
    const questions = {};
    const openSlots = [];
    slots.forEach((t, k) => {
      if (t) return;
      openSlots.push(k);
      questions["slot_" + k] = {
        type: "choice",
        instructions:
          `This is piece #${k + 1} of ${n} in the content plan. Which single content type would best ` +
          `carry the brief's feeling to an audience on this slot? Respect any explicit ordering or ` +
          `preferences in the brief. Prefer variety across the plan over repeating a type.`,
        criteria: typeCriteria(pool),
      };
    });

    let usage = { input_tokens: 0, output_tokens: 0 };
    const assigned = slots.map((t, k) => (t ? { slot: k, type: t, pinned: true } : null));

    if (openSlots.length) {
      const resp = await callJev({ model: model(), state, questions });
      usage = resp.usage || usage;
      const byName = Object.fromEntries(pool.map((t) => [t.name, t]));
      const used = new Set(slots.filter(Boolean).map((t) => t.id));
      // deterministic assignment: each slot takes its argmax among unused types
      openSlots.forEach((k) => {
        const a = resp.answers["slot_" + k];
        if (!a || !a.probabilities) return;
        const dist = Object.entries(a.probabilities)
          .map(([name, p]) => ({ type: byName[name], p }))
          .filter((x) => x.type)
          .sort((x, y) => y.p - x.p);
        const pick = dist.find((x) => !used.has(x.type.id)) || dist[0];
        if (!pick) return;
        used.add(pick.type.id);
        assigned[k] = {
          slot: k, type: pick.type,
          probability: pick.p,
          confidence: a.confidence ?? null,
          top: dist.slice(0, 5).map((x) => ({ name: x.type.name, p: x.p })),
          pinned: false,
        };
      });
    }
    assigned.forEach((a) => {
      if (a && a.probability === undefined) { a.probability = 1; a.confidence = 1; a.top = [{ name: a.type.name, p: 1 }]; }
    });

    /* request 2 — one atomic Choice per piece: which style / vibe (skipped when forced) */
    const vq = {};
    assigned.forEach((a) => {
      if (!a) return;
      if (force) { a.vibe = force; a.vibeProbs = null; return; }
      vq["vibe_" + a.slot] = {
        type: "choice",
        instructions:
          `Piece #${a.slot + 1} of ${n} is "${a.type.name}" (${a.type.desc}). ` +
          `Which style fits this piece for the brief best?`,
        criteria: vibeCriteria(a.type.vibes),
      };
    });
    if (Object.keys(vq).length) {
      onStatus("Jev: choosing the style for each piece…");
      const vresp = await callJev({ model: model(), state, questions: vq });
      const u = vresp.usage || {};
      usage = { input_tokens: usage.input_tokens + (u.input_tokens || 0), output_tokens: usage.output_tokens + (u.output_tokens || 0) };
      assigned.forEach((a) => {
        if (!a) return;
        const va = vresp.answers["vibe_" + a.slot];
        if (!va || !va.probabilities) { a.vibe = a.type.vibes[0]; a.vibeProbs = null; return; }
        const nameToId = Object.fromEntries(a.type.vibes.map((v) => [C.vibeById(v).name, v]));
        const dist = Object.entries(va.probabilities)
          .map(([name, p]) => ({ id: nameToId[name], name, p }))
          .filter((x) => x.id)
          .sort((x, y) => y.p - x.p);
        a.vibe = dist[0]?.id || a.type.vibes[0];
        a.vibeConfidence = va.confidence ?? null;
        a.vibeProbs = dist.slice(0, 4).map((x) => ({ name: x.name, p: x.p }));
      });
    }

    /* deterministic placement on the best days */
    onStatus("Placing pieces on the best days…");
    const items = assigned.filter(Boolean).map((a) => ({
      slot: a.slot,
      typeId: a.type.id,
      typeName: a.type.name,
      cat: a.type.cat,
      fmt: a.type.fmt,
      vibe: a.vibe,
      vibeName: C.vibeById(a.vibe)?.name || "",
      probability: a.probability,
      confidence: a.confidence,
      top: a.top,
      vibeProbs: a.vibeProbs || null,
      pinned: Boolean(a.pinned),
      forced: force || null,
      signals: signalsFor(brief, a.type),
    }));
    place(items, { from, to, release: releaseDate }, existingPosts);

    return {
      items: [...items].sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot),
      model: model(),
      usage,
      pins: pins.length,
      force,
    };
  }

  /* regenerate ONE slot: a fresh Jev choice among alternatives, then re-place */
  async function regenerateSlot(item, opts) {
    const { brief, categories, from, to, releaseDate, existingPosts = [], force } = opts;
    const fullPool = C.TYPES.filter((t) => categories.includes(t.cat));
    item.history = item.history || [];
    const excluded = new Set([item.typeId, ...item.history, ...(opts.otherTypeIds || [])]);
    const free = fullPool.filter((t) => !excluded.has(t.id));
    const pool = force ? free.filter((t) => t.vibes.includes(force)) : free;
    if (!pool.length) throw new Error("No other content types left in these categories.");

    opts.onStatus && opts.onStatus(`Jev: looking for another option for slot #${item.slot + 1}…`);
    const state =
      `Artist: Dorian X, preparing social media content around a music release.\n` +
      `Brief from the artist:\n${String(brief || "").trim() || "(no brief)"}\n` +
      `Already used in this plan: ${(opts.otherNames || []).join("; ") || "none"}.`;
    const resp = await callJev({
      model: model(), state,
      questions: {
        pick: {
          type: "choice",
          instructions:
            `This is piece #${item.slot + 1}. The previous suggestion was "${item.typeName}". ` +
            `Suggest the single best ALTERNATIVE content type for this slot from the options.`,
          criteria: typeCriteria(pool),
        },
      },
    });
    const a = resp.answers && resp.answers.pick;
    if (!a || !a.probabilities) throw new Error("Jev returned no answer for this slot.");
    const byName = Object.fromEntries(pool.map((t) => [t.name, t]));
    const dist = Object.entries(a.probabilities)
      .map(([name, p]) => ({ type: byName[name], p }))
      .filter((x) => x.type)
      .sort((x, y) => y.p - x.p);
    const pick = dist.find((x) => x.type.id !== item.typeId) || dist[0];
    if (!pick) throw new Error("No alternative found for this slot.");

    item.history.push(item.typeId);
    item.typeId = pick.type.id;
    item.typeName = pick.type.name;
    item.cat = pick.type.cat;
    item.fmt = pick.type.fmt;
    item.pinned = false;
    item.probability = pick.p;
    item.confidence = a.confidence ?? null;
    item.top = dist.slice(0, 5).map((x) => ({ name: x.type.name, p: x.p }));
    item.signals = signalsFor(brief, pick.type);

    if (force) {
      item.vibe = force;
      item.vibeName = C.vibeById(force)?.name || "";
      item.vibeProbs = null;
    } else {
      const vresp = await callJev({
        model: model(), state,
        questions: {
          vibe: {
            type: "choice",
            instructions: `Piece #${item.slot + 1} is "${pick.type.name}" (${pick.type.desc}). Which style fits this piece for the brief best?`,
            criteria: vibeCriteria(pick.type.vibes),
          },
        },
      });
      const va = vresp.answers && vresp.answers.vibe;
      const nameToId = Object.fromEntries(pick.type.vibes.map((v) => [C.vibeById(v).name, v]));
      const vdist = Object.entries((va && va.probabilities) || {})
        .map(([name, p]) => ({ id: nameToId[name], name, p }))
        .filter((x) => x.id)
        .sort((x, y) => y.p - x.p);
      item.vibe = vdist[0] ? vdist[0].id : pick.type.vibes[0];
      item.vibeName = C.vibeById(item.vibe)?.name || "";
      item.vibeConfidence = va ? va.confidence ?? null : null;
      item.vibeProbs = vdist.slice(0, 4).map((x) => ({ name: x.name, p: x.p }));
    }
    return item;
  }

  window.JEV = { generatePlan, regenerateSlot, forcedVibe, callJev, explicitPins, matchType, place, apiKey, model, DEFAULT_MODEL };
})();