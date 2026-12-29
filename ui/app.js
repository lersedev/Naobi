const paths = [
  "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3Z M19 2v6M16 5h6",
  "M9 8h10q2 0 2 2v9q0 2-2 2H10q-2 0-2-2v-9q0-2 2-2M15 5V4q0-2-2-2H5Q3 2 3 4v10q0 2 2 2",
  "M3 13l3-9h12l3 9v5q0 2-2 2H5q-2 0-2-2zM3 13h18M7 16.5h.1M11 16.5h.1",
  "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
  "M6 18L18 6M7 6h11v11",
  "M12 2l9 4v5q0 7-9 11Q3 18 3 11V6zM8 12l3 3 5-6",
  "M3 8Q17-6 20 6T5 20Q-3 15 14 7Q25 3 18 14L8 20",
];
const icon = (i) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[i]}"/></svg>`;
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
paths.push(
  "M3 19V5q0-2 2-2h5l3 4h7q2 0 2 2v10q0 2-2 2H5q-2 0-2-2Z",
  "M4 20V10m8 10V4m8 16V8",
  "M4 6l8-4 8 4v12l-8 4-8-4ZM4 6l8 5 8-5M12 11v11",
  "M3 8V4h4M17 4h4v4M3 16v4h4m10 0h4v-4M4 12h16",
  "M9 3a9 9 0 1 0 12 12A10 10 0 0 1 9 3Z",
  "M9 6l6 6-6 6",
  "M5 5l14 14M5 19L19 5",
  "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  "M12 7a5 5 0 1 0 .01 0M12 2v1m0 18v1M2 12h1m18 0h1M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
);
const $ = (s) => document.querySelector(s),
  kinds = ["junk", "dup", "big", "install"],
  inks = ["#55dcf8", "#ae93ff", "#ffad75", "#6ae2b9", "#fc8cc1", "#889fc7"];
let lang = "ru",
  light = false,
  root = "",
  disks = [],
  mac = true,
  cache = false,
  readonly = false,
  page = "home",
  busy = "",
  report = null,
  filter = "",
  sort = 0,
  notice = "",
  progress = [0, 0, 0],
  selected = new Set(),
  t,
  x,
  labels,
  stats = null,
  visible = [],
  limit = 60,
  history = [[], []],
  loaded = false;
const glyph = {
  home: 0,
  map: 9,
  junk: 1,
  dup: 2,
  big: 8,
  install: 10,
  disks: 3,
  all: 11,
};
const post = (cmd, data = {}) =>
  window.ipc.postMessage(JSON.stringify({ cmd, ...data }));
const size = (n) => {
  let i = Math.min(4, Math.max(0, Math.floor(Math.log10(n || 1) / 3)));
  return (
    (n / 1000 ** i).toLocaleString(lang, { maximumFractionDigits: 1 }) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][i]
  );
};
const sum = (arr) => arr.reduce((a, v) => a + v.size, 0);
const short = (s) => esc((s || "").split(/[\\/]/).pop());
const btn = (id, label, i, cls = "") =>
  `<button class="${cls}" data-id="${id}">${i == null ? "" : icon(i)}${label}</button>`;
const tool = (id, i, title) =>
  `<button class="tool" data-id="${id}" title="${title}" aria-label="${title}">${icon(i)}</button>`;
const items = (k) =>
  (report?.items || []).filter((i) => k === "all" || i.kind === k);
function reset() {
  clearTimeout(timer);
  view = null;
  query = {};
  foldLimit = 30;
  report = null;
  selected.clear();
  notice = "";
  limit = 60;
  filter = "";
}
function receive(key, d) {
  if (key === "stats") {
    stats = d;
    [d.cpu, (d.ram / d.total) * 100].forEach((n, i) => {
      let a = history[i];
      a.push(n || 0);
      if (a.length > 36) a.shift();
    });
    metrics();
    return;
  }
  if (key === "progress") {
    progress = d;
    if ($("#progress")) $("#progress").textContent = statusText();
    return;
  }
  if (key === "view") {
    view = d;
    tree();
    return;
  }
  if (key === "moving") {
    if ($("#progress"))
      $("#progress").textContent = t[30] + " " + d[0] + " / " + d[1];
    return;
  }
  if (key === "overlap") notice = z[15];
  if (key === "saved") notice = z[13] + " · " + esc(d);
  if (key === "saveError") notice = z[14];
  if (key === "retained") {
    report.items = d;
    report.items.forEach((v, i) => (v.id = i));
    selected.clear();
  }
  if (d?.options) {
    options = d.options;
    readonly = d.readonly;
    cache = options.cache;
    root = options.roots[0] || "";
  }
  if (key === "init") {
    ({ root, disks, mac } = d);
    if (!loaded) {
      if (Object.keys(languages).includes(d.prefs?.lang)) lang = d.prefs.lang;
      light = d.prefs?.light === true;
      loaded = true;
    }
  }
  if (key === "root") {
    reset();
    if (cache && !["home", "map"].includes(page)) page = "junk";
  }
  if (key === "results") {
    if (busy !== "cancel") {
      report = d;
      report.items.forEach((i, id) => (i.id = id));
      if (d.fast) page = "map";
      else if (page === "home") page = "all";
      query.folder = options.roots.length === 1 ? root : null;
      browse(query.folder);
    }
    busy = "";
  }
  if (key === "moved") {
    let count = selected.size;
    reset();
    busy = "";
    notice =
      t[21] +
      " " +
      d.moved +
      " / " +
      count +
      " · " +
      size(d.bytes) +
      [
        [d.changed, z[16]],
        [d.failed, z[17]],
      ]
        .map(([arr, label]) =>
          arr?.length
            ? "<details><summary>" +
              label +
              " · " +
              arr.length +
              "</summary>" +
              arr.map((p) => '<p class="path">' + esc(p) + "</p>").join("") +
              "</details>"
            : "",
        )
        .join("");
    post("init");
  }
  if (key === "error" || key === "blocked") {
    busy = "";
    notice = t[26];
  }
  render();
}
function statusText() {
  return (
    (busy === "move" ? t[30] : progress[2] ? t[30] : t[12]) +
    "  " +
    progress[0].toLocaleString(lang) +
    "  ·  " +
    size(progress[1])
  );
}
function metrics() {
  if (!$("#metrics")) return;
  $("#metrics").innerHTML = ["CPU", x[22]]
    .map((label, i) => {
      const vals = history[i],
        v = vals.at(-1) || 0;
      const points = [...Array(36 - vals.length).fill(vals[0] || 0), ...vals]
        .map((n, j) => j * 4 + "," + (35 - n * 0.33))
        .join(" ");
      return `<div class="metric"><div class="row"><span>${label}</span><b>${stats ? Math.round(v) + "%" : "—"}</b></div><svg viewBox="0 0 140 38" preserveAspectRatio="none"><polygon points="0,38 ${points} 140,38" opacity=".09" fill="${inks[i]}"/><polyline points="${points}" fill="none" stroke="${inks[i]}" stroke-width="1.7"/></svg></div>`;
    })
    .join("");
}
let z,
  options = { roots: [], excluded: [] },
  mb = 100,
  days = 180,
  view = null,
  query = {},
  timer,
  foldLimit = 30;
const families = ["photo", "video", "audio", "archive", "doc", "other"];
function browse(folder, offset = 0) {
  if (!report) return;
  if (folder !== query.folder) foldLimit = 30;
  query = { ...query, folder, offset };
  post("browse", { query });
}
function source() {
  const paths = options.roots
    .map(
      (r, i) =>
        `<div class="rootline"><span class="path">${esc(r)}</span>${options.roots.length > 1 ? tool("remove" + i, 14, t[13]) : ""}</div>`,
    )
    .join("");
  const excluded = options.excluded
    .map(
      (r, i) =>
        `<div class="rootline"><span class="path">${z[21]} · ${esc(r)}</span>${tool("include" + i, 14, t[13])}</div>`,
    )
    .join("");
  return `<section class="source"><div class="row wrap"><div class="flex">${btn("downloads", x[3], 15, !cache && short(root) === "Downloads" ? "on" : "")}${btn("cache", x[4], 1, cache ? "on" : "")}${btn("folder", t[11], 8)}</div><div class="flex"><button data-id="quick" class="secondary" title="${z[1]}">${icon(9)}${z[0]}</button>${btn("scan", z[20], 11, "primary")}</div></div>
 <div class="row wrap tools"><div class="flex">${cache ? "" : btn("add", "＋ " + z[2])}${btn("exclude", "− " + z[3])}${cache ? "" : btn("options", z[4], null, "secondary")}</div>${readonly ? "<b>◉ " + x[11] + "</b>" : ""}</div>
 ${paths}${excluded}${cache ? "<small>" + t[8] + "</small>" : ""}
 ${report ? "<small>" + z[23] + "</small>" : ""}</section>`;
}
function settingsDialog() {
  $("dialog").innerHTML =
    `<h3>${x[1]}</h3><p>${z[4]}</p><div class="row"><label>${z[5]}<input type="number" id="mb" min="1" max="100000" value="${mb}"></label><label>${z[6]}<input type="number" id="days" min="30" max="3650" value="${days}"></label></div><p>${z[20]} · ${z[6]} ≥ 1 MB</p><div class="row">${btn("back", t[13])}${btn("apply", z[25], null, "primary")}</div>`;
  $("dialog").showModal();
}
function mapView() {
  return `<div class="row filters"><input type="search" id="find" placeholder="${x[6]}"><select id="family"><option value="">${z[11]}</option>${families.map((key, i) => `<option value="${key}" ${query.family === key ? "selected" : ""}>${x[i + 15]}</option>`).join("")}</select></div><div id="tree"></div>`;
}
function tree() {
  if (!$("#tree") || !view) return;
  const v = view,
    types = Object.entries(v.types).sort((a, b) => b[1] - a[1]),
    total = types.reduce((s, p) => s + p[1], 0);
  $("#tree").innerHTML =
    `<section><div class="row"><div class="flex">${v.folder ? btn("up", "↑ " + z[10], null, "secondary") : ""}<span class="path">${esc(v.folder) || z[19]}</span></div><b>${size(v.bytes)}</b></div><div class="segments">${types.map(([k, n]) => `<i style="width:${(100 * n) / total}%;background:${inks[families.indexOf(k)]}"></i>`).join("")}</div>
 <div class="flex">${types.map(([k, n]) => `<button class="category ${query.family === k ? "on" : ""}" data-id="family-${k}"><em style="background:${inks[families.indexOf(k)]}"></em>${x[15 + families.indexOf(k)]} · ${size(n)}</button>`).join("")}</div>
 ${v.folders.length ? '<h3 class="sub">' + x[14] + "</h3>" : ""}${v.folders
   .slice(0, foldLimit)
   .map(
     ([p, n, count], i) =>
       `<button class="branch" data-id="down${i}">${icon(8)}<div><div class="row"><span>${v.folder ? short(p) : esc(p)} · ${count}</span>${size(n)}</div><div class="bar"><i style="width:${(100 * n) / v.bytes}%"></i></div></div>${icon(13)}</button>`,
   )
   .join(
     "",
   )}${v.folders.length > foldLimit ? btn("foldMore", x[28]) : ""}</section>
 <section><div class="row"><h3>${z[9]} · ${v.count}</h3><div class="flex">${v.offset ? btn("prev", "←") : ""}${v.count > 50 ? v.offset + 1 + "–" + Math.min(v.offset + 50, v.count) : ""}${v.count > v.offset + 50 ? btn("next", "→") : ""}</div></div>${v.largest.map(([id, f]) => `<div class="file"><div style="flex:1"><b>${short(f.path)}</b><small class="path">${esc(f.path)}</small></div><div class="end">${size(f.bytes)}<small>${f.age} ${x[26]}</small></div>${tool("locate" + id, 5, x[10])}</div>`).join("") || "<p>" + t[18] + "</p>"}</section>`;
}
function home() {
  const d = disks[0],
    pct = d ? Math.round((1 - d.free / d.size) * 100) : 0;
  return `<section class="hero"><canvas></canvas><div class="drive">${icon(3)}${esc(d?.name || d?.mount || "—")}<small>${esc(d?.fs?.toUpperCase())}</small></div><div class="value">${d ? size(d.free) : "—"} <span>${t[4].toLocaleLowerCase(lang)}</span></div><div class="bar"><i style="width:${pct}%"></i></div><div class="row usage"><span>${t[5]} · ${d ? size(d.size - d.free) : "—"} (${pct}%)</span><span>${t[6]} · ${d ? size(d.size) : "—"}</span></div></section>
 <h2>${t[7]}</h2>${source()}<div class="tiles">${kinds.map((k, i) => `<button class="tile" data-id="${k}"><i style="--ink:${inks[i]}">${icon(glyph[k])}</i><div><h3>${labels[k]}</h3><small>${report && !report.fast ? size(sum(items(k))) + " · " + items(k).length : descriptions()[i]}</small></div>${icon(13)}</button>`).join("")}</div>`;
}
function descriptions() {
  return [
    x[29] + " · ≥ 30 " + x[26],
    "BLAKE3 · " + t[15] + " 1",
    "≥ " + mb + " MB / ≥ 1 MB + " + days + " " + x[26],
    (mac ? "DMG · PKG" : "MSI · MSIX") + " · ISO ≥ 7 " + x[26],
  ];
}
function diskView() {
  return (
    disks
      .map(
        (d) =>
          `<section><div class="row"><h3>${esc(d.name || d.mount)}</h3><small>${esc(d.fs)} · ${esc(d.mount)}</small></div><div class="bar"><i style="width:${100 - (d.free / d.size) * 100}%"></i></div>${t[4]} ${size(d.free)} / ${size(d.size)}</section>`,
      )
      .join("") +
    `<section><h3>${t[22]}</h3><p>${t[23]}</p><div class="row">${mac ? "APFS · exFAT · FAT" : "NTFS · exFAT · FAT32"}${btn("utility", t[24], 5, "secondary")}</div></section>`
  );
}
function render() {
  const l = Object.keys(languages).indexOf(lang);
  t = strings[l];
  x = extra[l];
  z = advanced[l];
  labels = {
    home: t[0],
    all: x[33],
    map: x[0],
    junk: t[1],
    dup: t[2],
    big: x[1],
    install: x[2],
    disks: t[3],
  };
  document.documentElement.lang = lang;
  document.body.classList.toggle("light", light);
  $("aside").innerHTML =
    `<div class="logo"><img src="${$("#brand").src}">Naobi<small>0.3</small></div><nav>${Object.keys(
      labels,
    )
      .map((k) => btn(k, labels[k], glyph[k], page === k ? "active" : ""))
      .join(
        "",
      )}</nav><div class="bottom"><div id="metrics"></div><select id="language" aria-label="Language">${Object.entries(
      languages,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${k === lang ? "selected" : ""}>${v}</option>`,
      )
      .join("")}</select><small>${icon(6)}${t[29]}</small></div>`;
  metrics();
  let html = `<header class="row"><h1>${labels[page]}</h1><div class="flex">${tool("theme", light ? 12 : 16, x[23])}${tool("refresh", 4, t[28])}</div></header>`;
  if (selected.size && ["map", "home", "disks"].includes(page))
    html += '<div class="row">' + summary() + btn("clear", x[13]) + "</div>";
  if (notice) html += '<section role="status">' + notice + "</section>";
  if (busy) {
    html += `<section class="working"><div class="spinner"></div><h3 id="progress">${statusText()}</h3><p class="path">${esc(root)}</p>${busy === "scan" ? btn("cancel", t[13], 14, "secondary") : ""}</section>`;
  } else if (page === "home") html += home();
  else if (page === "disks") html += diskView();
  else {
    html += source();
    if (!report || (report.fast && page !== "map")) {
      if (report?.fast) html += "<p>" + z[0] + " · " + z[1] + "</p>";
      const i = kinds.indexOf(page);
      html += `<section class="working">${icon(glyph[page])}<h3>${labels[page]}</h3><p>${i >= 0 ? descriptions()[i] : page === "map" ? x[14] + " · " + x[24] : kinds.map((k) => labels[k]).join(" · ")}</p></section>`;
    } else {
      html += `<div class="row wrap"><p>${report.fast ? z[0] : z[20]} · ${(report.elapsed_ms / 1000).toFixed(2)} s · ${z[18]} ${report.hashed}<br>${t[16]} ${report.checked.toLocaleString(lang)} · ${size(report.bytes)} · ${t[17]} ${report.skipped} · ${x[25]} ${report.protected} ${report.limited ? t[27] : ""}</p><button class="secondary" data-id="export" title="${z[24]}">${icon(15)}${z[12]} · JSON</button></div>`;
      if (page === "map") html += mapView();
      else
        html += `<div class="row filters"><input type="search" placeholder="${x[6]}"><select id="sort">${x
          .slice(7, 10)
          .map(
            (v, i) =>
              `<option value="${i}" ${sort === i ? "selected" : ""}>${v}</option>`,
          )
          .join(
            "",
          )}</select></div><section id="list"></section><footer></footer>`;
    }
  }
  $("main").innerHTML = html;
  if ($("canvas")) waves();
  if ($("#find")) {
    $("#find").value = query.search || "";
    tree();
  }
  if ($("#list")) {
    $("input").value = filter;
    list();
  }
  if (busy)
    document
      .querySelectorAll("aside button,aside select,header button")
      .forEach((b) => (b.disabled = true));
}
function list() {
  const rows = items(page)
    .filter((i) => i.path.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) =>
      sort === 1
        ? b.age - a.age
        : sort === 2
          ? a.path.localeCompare(b.path)
          : b.size - a.size,
    );
  visible = rows.slice(0, limit);
  $("#list").innerHTML =
    `<div class="row"><b>${rows.length} · ${size(sum(rows))}</b>${readonly ? x[11] : btn("bulk", x[27])}</div>` +
    (visible
      .map(
        (i) =>
          `<div class="file"><label>${readonly ? "" : `<input type="checkbox" value="${i.id}" ${selected.has(i.id) ? "checked" : ""}>`}<div><b>${short(i.path)}</b><small class="path">${esc(i.path)}</small>${i.keep ? `<small class="keep">${t[15]} · ${esc(i.keep)}</small>` : ""}</div></label><div class="end">${size(i.size)}<small>${labels[i.kind]} · ${i.age} ${x[26]}</small></div>${i.keep && !readonly ? btn("retain" + i.id, z[7], null, "pick") : ""}${tool("show" + i.id, 5, x[10])}</div>`,
      )
      .join("") || "<p>" + t[18] + "</p>") +
    (rows.length > limit ? btn("more", x[28]) : "");
  footer();
}
const summary = () =>
  t[19] +
  " " +
  selected.size +
  " · " +
  size(sum([...selected].map((i) => report.items[i])));
function footer() {
  if ($("footer"))
    $("footer").innerHTML = selected.size
      ? summary() +
        `<div class="flex">${btn("clear", x[13])}${btn("review", x[12], null, "primary")}</div>`
      : "";
}
document.oninput = (e) => {
  if (e.target.id === "find") {
    query.search = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => browse(query.folder), 160);
    return;
  }
  if (e.target.type === "search") {
    filter = e.target.value;
    limit = 60;
    list();
  }
};
function prefs() {
  post("prefs", { light, lang });
  notice = "";
  render();
}
document.onchange = (e) => {
  const el = e.target;
  if (el.id === "language") {
    lang = el.value;
    prefs();
  }
  if (el.id === "family") {
    query.family = el.value;
    browse(query.folder);
  }
  if (el.id === "sort") {
    sort = +el.value;
    list();
  }
  if (el.type === "checkbox") {
    selected[el.checked ? "add" : "delete"](+el.value);
    footer();
  }
};
document.onclick = (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id) return;
  if (Object.hasOwn(labels, id)) {
    page = id;
    filter = "";
    limit = 60;
    notice = "";
    render();
    $("main").scrollTop = 0;
    return;
  }
  if (id.startsWith("show")) return post("reveal", { id: +id.slice(4) });
  if (id.startsWith("retain")) {
    if (selected.size) {
      notice = z[8];
      render();
      $("main").scrollTop = 0;
      return;
    }
    notice = "";
    return post("retain", { id: +id.slice(6) });
  }
  if (id.startsWith("locate")) return post("locate", { id: +id.slice(6) });
  if (/^down[0-9]+$/.test(id)) return browse(view.folders[+id.slice(4)][0]);
  if (id.startsWith("family-")) {
    const k = id.slice(7);
    query.family = query.family === k ? "" : k;
    $("#family").value = query.family;
    return browse(query.folder);
  }
  if (
    [
      "folder",
      "add",
      "cache",
      "downloads",
      "exclude",
      "quick",
      "scan",
    ].includes(id) ||
    /^(remove|include)/.test(id)
  ) {
    if (selected.size) {
      notice = z[8];
      render();
      $("main").scrollTop = 0;
      return;
    }
  }
  if (/^(remove|include)/.test(id))
    return post("source", {
      which: id.replace(/[0-9]/g, ""),
      id: +id.match(/[0-9]+/)[0],
    });
  switch (id) {
    case "options":
      settingsDialog();
      break;
    case "apply":
      if ($("#mb").reportValidity() && $("#days").reportValidity()) {
        mb = +$("#mb").value || 100;
        days = +$("#days").value || 180;
        $("dialog").close();
        render();
      }
      break;
    case "export":
      post("export");
      break;
    case "up":
      browse(view.parent);
      break;
    case "next":
      browse(query.folder, view.offset + 50);
      break;
    case "prev":
      browse(query.folder, Math.max(0, view.offset - 50));
      break;
    case "foldMore":
      foldLimit += 30;
      tree();
      break;
    case "theme":
      light = !light;
      prefs();
      break;
    case "refresh":
      post("init");
      break;
    case "utility":
      post(id);
      break;
    case "add":
    case "exclude":
    case "folder":
    case "cache":
    case "downloads":
      post("source", { which: id });
      break;
    case "quick":
    case "scan":
      reset();
      progress = [0, 0, 0];
      busy = "scan";
      render();
      post("scan", { fast: id === "quick", mb, days });
      break;
    case "cancel":
      busy = "cancel";
      post("cancel");
      render();
      break;
    case "clear":
      selected.clear();
      notice = "";
      render();
      break;
    case "bulk":
      visible.forEach((i) => selected.add(i.id));
      list();
      break;
    case "more":
      limit += 60;
      render();
      break;
    case "review":
      $("dialog").innerHTML =
        `<h3>${summary()}</h3><p>${t[20]}</p><div class="review">${[...selected].map((id) => `<p class="path">${esc(report.items[id].path)}</p>`).join("")}</div><div class="row">${btn("back", t[13])}${btn("confirm", t[14], null, "primary")}</div>`;
      $("dialog").showModal();
      break;
    case "back":
      $("dialog").close();
      break;
    case "confirm":
      $("dialog").close();
      busy = "move";
      render();
      post("move", { ids: [...selected] });
      break;
  }
};
function waves() {
  const c = $("canvas"),
    g = c.getContext("2d"),
    w = c.clientWidth,
    h = c.clientHeight;
  c.width = w * 2;
  c.height = h * 2;
  g.scale((w / 860) * 2, (h / 240) * 2);
  for (let k = 0; k < 3; k++) {
    let a = g.createLinearGradient(240, 0, 880, 0);
    a.addColorStop(0, "transparent");
    a.addColorStop(0.43, ["#837aff", "#257bfe", "#52fafa"][k]);
    a.addColorStop(1, ["#bf72ff", "#70ebff", "#a2aaff"][k]);
    g.strokeStyle = a;
    g.globalCompositeOperation = "lighter";
    for (let j = 0; j < 105; j++) {
      let t = j / 105;
      g.globalAlpha = 0.055 + 0.26 * t ** 9;
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(190, 215);
      g.bezierCurveTo(
        400,
        200 - 200 * t,
        510,
        20 + 200 * t,
        635,
        90 + 58 * k - 80 * t,
      );
      g.bezierCurveTo(
        760,
        -40 + 88 * k + 25 * t,
        815,
        100 - 150 * t,
        920,
        55 + 38 * k - 45 * t,
      );
      g.stroke();
    }
  }
}
onresize = () => {
  if ($("canvas")) waves();
};
render();
post("init");
