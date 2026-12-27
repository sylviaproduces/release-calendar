(function () {
  "use strict";
  const cfg = window.SITE_CONFIG || {};
  const COLORS = { "Netflix":"#e50914", "Theaters":"#ffd166", "Hulu":"#1ce783", "Disney+":"#3f7cff", "Peacock":"#f6a800",
    "Prime Video":"#00a8e1", "Apple TV":"#b9b9c2", "HBO Max":"#9b5cff", "Paramount+":"#2a9bff", "Starz":"#8aa0b8", "AMC+":"#ff7a45", "MGM+":"#d4af37" };
  const $ = (s) => document.querySelector(s);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "color") n.style.setProperty("--c", v);
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    n.append(...kids.filter((k) => k !== null && k !== undefined && k !== false));
    return n;
  };
  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => new Date(s + "T12:00:00");
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const fmt = (s, o) => parse(s).toLocaleDateString(undefined, o);
  const today = iso(new Date());
  const isDrop = (r) => /catalog additions/i.test(r.title);
  const color = (r) => COLORS[r.platforms[0]] || "#888";

  // localStorage can be blocked (private mode), so never let it break the page.
  let saved = new Set();
  try { saved = new Set(JSON.parse(localStorage.getItem("watchlist") || "[]")); } catch (e) {}
  const persist = () => { try { localStorage.setItem("watchlist", JSON.stringify([...saved])); } catch (e) {} };

  const params = new URLSearchParams(location.search);
  const state = {
    q: params.get("q") || "", type: params.get("type") || "", genre: params.get("genre") || "",
    platforms: new Set((params.get("platform") || "").split(",").filter(Boolean)),
    mine: false, drops: false,
    view: params.get("view") || (matchMedia("(max-width:700px)").matches ? "list" : "calendar"),
    month: (params.get("month") || today).slice(0, 7)
  };
  let all = [];

  function matches(r) {
    if (state.q && !r.title.toLowerCase().includes(state.q.trim().toLowerCase())) return false;
    if (state.type === "finale" ? !/finale|final season/i.test(r.title) : state.type && r.type !== state.type) return false;
    if (state.genre && !r.genres.includes(state.genre)) return false;
    if (state.platforms.size && !r.platforms.some((p) => state.platforms.has(p))) return false;
    if (state.mine && !saved.has(r.id)) return false;
    if (!state.drops && !state.q && isDrop(r)) return false;
    return true;
  }

  /* ---------- calendar reminders ---------- */
  const compact = (s) => s.replace(/-/g, "");
  const where = (r) => r.platforms.join(", ") || "TBA";
  const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
  function ics(list) {
    const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Release Calendar//EN", "CALSCALE:GREGORIAN"];
    for (const r of list) lines.push("BEGIN:VEVENT", `UID:${r.id}@release-calendar`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(r.date)}`, `DTEND;VALUE=DATE:${compact(addDays(r.date, 1))}`,
      `SUMMARY:${icsText(r.title + " (" + where(r) + ")")}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(r.title + " is out today")}`, "TRIGGER:PT9H", "END:VALARM",
      "END:VEVENT");
    lines.push("END:VCALENDAR", "");
    return lines.join("\r\n");
  }
  function download(list, name) {
    const a = el("a", { href: URL.createObjectURL(new Blob([ics(list)], { type: "text/calendar" })), download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const googleUrl = (r) => "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: `${r.title} (${where(r)})`, dates: `${compact(r.date)}/${compact(addDays(r.date, 1))}` });
  const outlookUrl = (r) => "https://outlook.live.com/calendar/0/deeplink/compose?" + new URLSearchParams({
    subject: `${r.title} (${where(r)})`, startdt: r.date, enddt: addDays(r.date, 1), allday: "true",
    path: "/calendar/action/compose", rru: "addevent" });

  /* ---------- pieces ---------- */
  function star(r) {
    return el("button", { class: "star", type: "button", "aria-pressed": String(saved.has(r.id)),
      "aria-label": (saved.has(r.id) ? "Remove from watchlist: " : "Add to watchlist: ") + r.title,
      onclick: (e) => { toggle(r); e.currentTarget.blur(); } }, saved.has(r.id) ? "★" : "☆");
  }
  function toggle(r) { saved.has(r.id) ? saved.delete(r.id) : saved.add(r.id); persist(); render(); }

  const dialog = $("#dlg");
  function show(...nodes) { $("#dlgBody").replaceChildren(...nodes.filter(Boolean)); if (!dialog.open) dialog.showModal(); }
  function detail(r) {
    const yt = r.trailer && r.trailer.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);
    const watch = el("button", { type: "button", onclick: () => { toggle(r); detail(r); } },
      saved.has(r.id) ? "★ On your watchlist" : "☆ Save to watchlist");
    const link = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);
    show(el("h2", { id: "dlgTitle" }, r.title),
      el("p", {}, `${fmt(r.date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} · ${where(r)} · ${[...new Set([r.type, ...r.genres])].filter(Boolean).join(", ")}`),
      r.overview && el("p", {}, r.overview),
      yt ? el("iframe", { class: "video", src: `https://www.youtube-nocookie.com/embed/${yt[1]}`, title: `Trailer: ${r.title}`,
             allow: "encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin" })
         : !isDrop(r) && el("p", {}, link("https://www.youtube.com/results?search_query=" + encodeURIComponent(r.title + " official trailer"), "Search YouTube for the trailer ↗")),
      el("div", { class: "actions" }, watch, link(googleUrl(r), "Google Calendar"), link(outlookUrl(r), "Outlook"),
        el("button", { type: "button", onclick: () => download([r], "reminder.ics") }, "Apple / other (.ics)")));
  }
  function dayList(date, list) {
    show(el("h2", { id: "dlgTitle" }, fmt(date, { weekday: "long", month: "long", day: "numeric" })), ...list.map(item));
  }
  const item = (r) => el("div", { class: "item", color: color(r) },
    el("button", { class: "open", type: "button", onclick: () => detail(r) }, el("strong", {}, r.title),
      el("small", {}, `${where(r)} · ${[...new Set([r.type, ...r.genres])].filter(Boolean).join(", ")}`)), star(r));

  function card(r) {
    return el("button", { class: "card", type: "button", color: color(r), onclick: () => detail(r) },
      r.poster ? el("img", { class: "art", src: r.poster, alt: "", loading: "lazy" }) : el("span", { class: "art" }, r.title),
      r.featured && el("span", { class: "flag" }, "Big release"),
      el("span", { class: "meta" }, el("b", {}, r.title), `${fmt(r.date, { weekday: "short", month: "short", day: "numeric" })} · ${where(r)}`));
  }

  /* ---------- views ---------- */
  function renderWeek() {
    const end = addDays(today, 6);
    const week = all.filter((r) => r.date >= today && r.date <= end && !isDrop(r) && matches(r))
      .sort((a, b) => (b.featured - a.featured) || a.date.localeCompare(b.date));
    $("#rail").replaceChildren(...(week.length ? week.slice(0, 16).map(card) : [el("p", { class: "empty" }, "Nothing matching in the next 7 days.")]));
  }
  function renderCalendar(list) {
    const first = parse(state.month + "-01");
    $("#month").textContent = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const start = addDays(iso(first), -first.getDay());
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const cells = Math.ceil((first.getDay() + days) / 7) * 7;
    const grid = el("div", { class: "grid" }, ...["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map((d) => el("div", { class: "dow" }, d)));
    for (let i = 0; i < cells; i++) {
      const date = addDays(start, i), inside = date.slice(0, 7) === state.month;
      const items = inside ? list.filter((r) => r.date === date).sort((a, b) => b.featured - a.featured) : [];
      grid.append(el("div", { class: `day${inside ? "" : " out"}${inside && date === today ? " today" : ""}${items.length ? " has" : ""}`,
          onclick: (e) => { if (items.length && matchMedia("(max-width:700px)").matches) { e.preventDefault(); dayList(date, items); } } },
        inside && el("span", { class: "num" }, String(parse(date).getDate())),
        ...items.slice(0, 3).map((r) => el("button", { class: "ev", type: "button", color: color(r), title: `${r.title} · ${where(r)}`,
          onclick: () => detail(r) }, (saved.has(r.id) ? "★ " : "") + r.title)),
        items.length > 3 && el("button", { class: "more", type: "button", onclick: () => dayList(date, items) }, `+${items.length - 3} more`)));
    }
    return grid;
  }
  function renderList(list) {
    const upcoming = list.filter((r) => r.date >= today);
    if (!upcoming.length) return el("p", { class: "empty" }, "No upcoming releases match these filters.");
    const groups = new Map();
    upcoming.forEach((r) => groups.set(r.date, [...(groups.get(r.date) || []), r]));
    return el("div", {}, ...[...groups].map(([date, items]) => el("div", { class: "group" },
      el("h3", {}, fmt(date, { weekday: "long", month: "long", day: "numeric" })), ...items.map(item))));
  }
  function renderAlerts() {
    if (!cfg.buttondownUsername) return;
    $("#alerts").hidden = false;
    $("#alertsForm").action = "https://buttondown.com/api/emails/embed-subscribe/" + encodeURIComponent(cfg.buttondownUsername);
    const picks = cfg.perTitleAlerts ? all.filter((r) => saved.has(r.id) && r.date >= today) : [];
    $("#alertTags").replaceChildren(...picks.map((r) => el("input", { type: "hidden", name: "tag", value: "rel-" + r.id })));
    $("#alertsText").textContent = !cfg.perTitleAlerts ? "Get the week's new releases in your inbox."
      : picks.length ? `We'll email you on release day for the ${picks.length} title(s) on your watchlist.`
      : "Star some titles first to get an email on their release day.";
  }
  function render() {
    const list = all.filter(matches).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    $("#count").textContent = all.filter((r) => saved.has(r.id)).length;
    document.querySelectorAll("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
    document.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(state.platforms.has(c.dataset.p))));
    $("#nav").style.visibility = state.view === "calendar" ? "visible" : "hidden";
    renderWeek();
    const view = state.view === "calendar" ? renderCalendar(list) : renderList(list);
    // Say so when a search has hits outside the month on screen.
    const hidden = state.view === "calendar" && (state.q || state.mine) && list.length && !list.some((r) => r.date.startsWith(state.month));
    $("#view").replaceChildren(...[hidden && el("p", { class: "empty" }, `${list.length} match(es) in other months. Next: ${fmt((list.find((r) => r.date >= today) || list[0]).date, { month: "long", day: "numeric" })}. Switch to List to see them.`), view].filter(Boolean));
    renderAlerts();
    const p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.type) p.set("type", state.type);
    if (state.genre) p.set("genre", state.genre);
    if (state.platforms.size) p.set("platform", [...state.platforms].join(","));
    if (params.has("view") || state.viewChosen) p.set("view", state.view);
    try { history.replaceState(null, "", p.size ? "?" + p : location.pathname); } catch (e) {}
  }
  const shiftMonth = (n) => { const d = parse(state.month + "-01"); d.setMonth(d.getMonth() + n); state.month = iso(d).slice(0, 7); render(); };

  function start(data) {
    all = data.releases;
    document.title = `${cfg.name} Release Calendar`;
    $("#brand").textContent = cfg.name || "";
    $("#tagline").textContent = cfg.tagline || "";
    const when = new Date(data.updatedAt);
    $("#updated").textContent = "Last updated " + when.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
    $("#updated").classList.toggle("stale", Date.now() - when > 9 * 864e5);
    $("#tmdb").hidden = !all.some((r) => r.poster || r.overview);
    const uniq = (k) => [...new Set(all.flatMap((r) => r[k]))].sort();
    $("#genre").append(...uniq("genres").map((g) => el("option", {}, g)));
    $("#platforms").replaceChildren(...uniq("platforms").map((p) => el("button", { class: "chip", type: "button", "data-p": p, color: COLORS[p] || "#888",
      onclick: () => { state.platforms.has(p) ? state.platforms.delete(p) : state.platforms.add(p); render(); } }, el("span", { class: "dot" }), p)));
    $("#q").value = state.q; $("#type").value = state.type; $("#genre").value = state.genre;
    $("#q").oninput = (e) => { state.q = e.target.value; render(); };
    $("#type").onchange = (e) => { state.type = e.target.value; render(); };
    $("#genre").onchange = (e) => { state.genre = e.target.value; render(); };
    $("#mine").onchange = (e) => { state.mine = e.target.checked; render(); };
    $("#drops").onchange = (e) => { state.drops = e.target.checked; render(); };
    $("#clear").onclick = () => { Object.assign(state, { q: "", type: "", genre: "", mine: false, drops: false }); state.platforms.clear();
      $("#q").value = $("#type").value = $("#genre").value = ""; $("#mine").checked = $("#drops").checked = false; render(); };
    document.querySelectorAll("[data-view]").forEach((b) => b.onclick = () => { state.view = b.dataset.view; state.viewChosen = true; render(); });
    $("#prev").onclick = () => shiftMonth(-1);
    $("#next").onclick = () => shiftMonth(1);
    $("#export").onclick = () => {
      const list = all.filter((r) => saved.has(r.id) && r.date >= today);
      if (list.length) return download(list, "my-watchlist.ics");
      show(el("h2", { id: "dlgTitle" }, "Your watchlist is empty"), el("p", {}, "Tap ☆ next to a title, then come back to add them all to your calendar."));
    };
    dialog.querySelector(".close").onclick = () => dialog.close();
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => $("#dlgBody").replaceChildren()); // stops the trailer
    render();
  }

  if (window.RELEASE_DATA) start(window.RELEASE_DATA);
  else fetch("data/releases.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(start).catch(() => { $("#view").textContent = "Couldn't load releases. Please refresh."; });
})();
