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
paths.push(
  "M5 12h14M12 5v14",
  "M3 6h5m4 0h9M3 18h9m4 0h5M8 3v6h4V3zM12 15v6h4v-6z",
  "M4 12h16",
  "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  "M5 12h15M12 5l-7 7 7 7",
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
    "\u00a0" +
    (lang === "ru"
      ? ["Б", "КБ", "МБ", "ГБ", "ТБ"]
      : ["B", "KB", "MB", "GB", "TB"])[i]
  );
};
const sum = (arr) => arr.reduce((a, v) => a + v.size, 0);
const basename = (s) => (s || "").split(mac ? "/" : /[/\\]/).pop();
const short = (s) => esc(basename(s));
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
    if (busy === "scan" && $("#progress"))
      $("#progress").textContent = statusText();
    return;
  }
  if (key === "view") {
    if (!report) return;
    view = d;
    tree();
    return;
  }
  if (key === "moving") {
    if ($("#progress"))
      $("#progress").textContent = w[18] + " " + d[0] + " / " + d[1];
    return;
  }
  if (key === "overlap") notice = z[15];
  if (key === "saved") notice = z[13] + " · " + esc(d);
  if (key === "saveError") notice = z[14];
  if (key === "retained") {
    if (!report) return;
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
    downloadRoot = d.downloads || "";
    ({ root, disks, mac } = d);
    if (!loaded) {
      if (Object.keys(languages).includes(d.prefs?.lang)) lang = d.prefs.lang;
      light = d.prefs?.light === true;
      loaded = true;
    }
  }
  if (key === "root") {
    reset();
    expanded = options.roots.length > 1 || options.excluded.length > 0;
    if (cache && !["home", "map"].includes(page)) page = "junk";
  }
  if (key === "cancelled") {
    busy = "";
    notice = w[8];
    if (report && page === "map") browse(query.folder, query.offset);
  }
  if (key === "results") {
    reset();
    expanded = false;
    report = d;
    report.items.forEach((i, id) => (i.id = id));
    if (d.fast) page = "map";
    else if (page === "home") page = "all";
    query.folder = options.roots.length === 1 ? root : null;
    browse(query.folder);
    busy = "";
  }
  if (key === "moved") {
    let count = selected.size;
    expanded = false;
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
    (progress[2] ? t[30] : t[12]) +
    " " +
    (progress[2] ? numeral(progress[2]) + " / " : "") +
    numeral(progress[0]) +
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
  clearTimeout(timer);
  if (folder !== query.folder) foldLimit = 30;
  query = { ...query, folder, offset };
  post("browse", { query });
}
let w,
  downloadRoot = "",
  expanded = false,
  scanKind = "";
const attr = (s) => esc(s).replaceAll('"', "&quot;");
const numeral = (n) => n.toLocaleString(lang);
const pill = (key, name, i, active) =>
  `<button data-id="${key}" aria-pressed="${active}">${icon(i)}${name}</button>`;
const toggle = () =>
  `<button class="toggle" data-id="expand" aria-expanded="${expanded}">${expanded ? w[2] : report ? w[13] : w[1]}${icon(13)}</button>`;
function source() {
  const multiple = options.roots.length > 1;
  const scope = options.roots
    .map(
      (r, i) =>
        `<div class="rootline">${icon(8)}<span class="path">${esc(r)}</span>${multiple ? tool("remove" + i, 14, w[9]) : ""}</div>`,
    )
    .join("");
  const excluded = options.excluded
    .map(
      (r, i) =>
        `<div class="rootline dim">${icon(14)}<span class="path">${z[21]} · ${esc(r)}</span>${tool("include" + i, 17, w[10])}</div>`,
    )
    .join("");
  const quick = `<button data-id="quick" class="secondary" title="${z[1]}">${icon(9)}${z[0]}</button>`;
  const scan = btn("scan", z[20], 11, "primary");
  const actions =
    !root || (cache && ["dup", "big", "install"].includes(page))
      ? ""
      : `<div class="actions">${quick}${scan}</div>`;
  const title = `<div class="scope">${icon(8)}<span class="sourcePath" title="${attr(options.roots.join("\n"))}">${esc(root) || w[19]}</span>${multiple ? "<b>+" + (options.roots.length - 1) + "</b>" : ""}${options.excluded.length ? "<small>" + z[21] + " " + options.excluded.length + "</small>" : ""}</div>`;
  const read = readonly
    ? `<span class="readonly">${icon(6)}${x[11]}</span>`
    : "";
  if (
    report &&
    !expanded &&
    !(cache && ["dup", "big", "install"].includes(page))
  )
    return `<section class="source collapsed"><div class="row">${title}${read}${toggle()}${btn(report.fast && page === "map" ? "quick" : "scan", report.fast && page !== "map" ? z[20] : x[30], 4, "secondary")}</div></section>`;
  const isDownloads = Boolean(
    root && root === downloadRoot && !multiple && !cache,
  );
  return `<section class="source"><div class="row wrap"><div class="tabs">${pill("downloads", x[3], 15, isDownloads)}${pill("cache", x[4], 1, cache)}${pill("folder", t[11], 8, Boolean(root && !isDownloads && !cache))}</div><div class="flex">${cache ? "" : tool("options", 18, w[24])}${toggle()}</div></div>
 ${expanded ? `<div class="editor">${scope}${excluded}<div class="flex">${cache ? "" : btn("add", z[2], 17, "minor")}${btn("exclude", z[3], 19, "minor")}</div>${report ? "<small>" + z[23] + "</small>" : ""}</div>` : ""}
 <div class="row run"><div class="location">${expanded ? "<small>" + x[31] + " · " + options.roots.length + "</small>" : title}${read}${cache ? "<small>" + w[21] + "</small>" : ""}</div>${actions}</div></section>`;
}
function settingsDialog() {
  $("dialog").innerHTML =
    `<h3 id="modalTitle">${w[24]}</h3><p>${w[6]}</p><div class="fields"><label>${z[5]}<input required type="number" id="mb" min="1" max="100000" value="${mb}"></label><label>${z[6]}<input required type="number" id="days" min="30" max="3650" value="${days}"></label></div><div class="row modalActions">${btn("back", t[13], null, "secondary")}${btn("apply", z[25], null, "primary")}</div>`;
  $("dialog").showModal();
}
function searchField(id) {
  return `<div class="search">${icon(20)}<input type="search" id="${id}" aria-label="${x[6]}" placeholder="${x[6]}"></div>`;
}
function mapView() {
  return `<div class="filters">${searchField("find")}<select id="family" aria-label="${x[24]}"><option value="">${z[11]}</option>${families.map((key, i) => `<option value="${key}" ${query.family === key ? "selected" : ""}>${x[i + 15]}</option>`).join("")}</select></div><div id="tree"></div>`;
}
function empty() {
  return `<div class="empty">${icon(20)}<b>${t[18]}</b></div>`;
}
function tree() {
  if (!$("#tree") || !view) return;
  const v = view,
    types = Object.entries(v.types).sort((a, b) => b[1] - a[1]),
    total = types.reduce((s, p) => s + p[1], 0);
  const up = v.folder && (v.parent || options.roots.length > 1);
  const heading = `<div class="row">${up ? btn("up", z[10], 21, "secondary") : icon(8)}<span class="path current">${v.folder === root && options.roots.length === 1 ? x[24] : esc(v.folder) || z[19]}</span><b>${query.family ? size(v.bytes) + " / " : ""}${size(total)}</b></div>`;
  const segments = types
    .map(
      ([k, n]) =>
        `<i style="opacity:${query.family && k !== query.family ? 0.25 : 1};width:${(100 * n) / total}%;background:${inks[families.indexOf(k)]}"></i>`,
    )
    .join("");
  const legend = types
    .map(
      ([k, n]) =>
        `<button class="category" aria-pressed="${query.family === k}" data-id="family-${k}"><em style="background:${inks[families.indexOf(k)]}"></em>${x[15 + families.indexOf(k)]} <small>${size(n)}</small></button>`,
    )
    .join("");
  const groups = v.folders
    .slice(0, foldLimit)
    .map(
      ([p, n, count], i) =>
        `<button class="branch" data-id="down${i}">${icon(8)}<div><div class="row"><span>${v.folder ? short(p) : esc(p)} <small>· ${numeral(count)}</small></span><b>${size(n)}</b></div><div class="bar"><i style="width:${(100 * n) / v.bytes}%"></i></div></div>${icon(13)}</button>`,
    )
    .join("");
  const pager =
    v.count > 50
      ? `<div class="flex pager">${v.offset ? btn("prev", "←") : ""}${v.offset + 1}–${Math.min(v.offset + 50, v.count)}${v.count > v.offset + 50 ? btn("next", "→") : ""}</div>`
      : "";
  const files = v.largest
    .map(
      ([id, f]) =>
        `<div class="file">${fileText(f)}<div class="end">${size(f.bytes)}<small>${f.age} ${x[26]}</small></div>${tool("locate" + id, 5, x[10])}</div>`,
    )
    .join("");
  $("#tree").innerHTML =
    `<section>${heading}${total ? '<div class="segments">' + segments + '</div><div class="legend">' + legend + "</div>" : ""}${groups ? '<h3 class="sub">' + x[14] + "</h3>" + groups : ""}${v.folders.length > foldLimit ? btn("foldMore", x[28]) : ""}</section><section class="files"><div class="row listHead"><h3>${z[9]} · ${numeral(v.count)}</h3>${pager}</div>${files || empty()}</section>`;
}
function storageCard(d, showMount = false) {
  if (!d || !(d.size > 0) || !Number.isFinite(d.free))
    return "<section><h3>" + w[22] + "</h3></section>";
  const free = Math.max(0, Math.min(d.size, d.free));
  const used = d.size - free;
  const pct = Math.round((100 * used) / d.size);
  const ticks = Array.from(
    { length: 100 },
    (_, i) =>
      '<path transform="rotate(' +
      i * 3.6 +
      ' 70 70)" d="M70 3v12" stroke="' +
      (i < pct ? "currentColor" : "var(--tick)") +
      '"/>',
  ).join("");
  return `<section class="hero">
  <div class="dial">
   <svg aria-hidden="true" viewBox="0 0 140 140" stroke-width="2.4" stroke-linecap="round">${ticks}</svg>
   <b>${pct}%</b><small>${t[5]}</small>
  </div>
  <div class="driveInfo">
    <div class="drive">${icon(3)}<span>${esc(d.name || d.mount)}</span>${d.fs ? "<small>" + esc(d.fs.toUpperCase()) + "</small>" : ""}</div>
    <div class="value">${size(free).replace(/\u00a0([^\s]+)$/, "<i>$1</i>")}</div>
    <small>${t[4]}</small>
  </div>
  <dl class="capacity">
    <div><dt>${t[5]}</dt><dd>${size(used)}</dd></div>
    <div><dt>${t[6]}</dt><dd>${size(d.size)}</dd></div>
  </dl>
  ${showMount ? '<div class="mount path">' + esc(d.mount) + "</div>" : ""}
  </section>`;
}
function home() {
  return `${storageCard(disks[0])}
 <h2>${w[0]}</h2>${source()}<h2>${t[7]}</h2><div class="tiles">${kinds.map((k, i) => `<button class="tile" data-id="${k}"><i style="--ink:${inks[i]}">${icon(glyph[k])}</i><div><h3>${labels[k]}</h3><small>${report && !report.fast && (!cache || k === "junk") ? size(sum(items(k))) + " · " + w[23] + " " + numeral(items(k).length) : descriptions()[i]}</small></div>${icon(13)}</button>`).join("")}</div>`;
}
function descriptions() {
  return [
    x[29] + " · " + w[4],
    w[3],
    size(mb * 1e6) + "+  ·  " + days + " " + x[26] + " (≥ " + size(1e6) + ")",
    (mac ? "DMG, PKG, ISO" : "MSI, MSIX, ISO") + " · " + w[5],
  ];
}
function diskView() {
  return (
    (disks.map((d) => storageCard(d, true)).join("") ||
      "<section>" + w[22] + "</section>") +
    `<section class="utility"><h3>${t[22]}</h3><p>${t[23]}</p><div class="row wrap"><small>${mac ? "APFS · exFAT · FAT" : "NTFS · exFAT · FAT32"}</small>${btn("utility", t[24], 5, "secondary")}</div></section>`
  );
}
function results() {
  const mode = report.fast ? z[0] : z[20];
  const summary = [
    t[16] + " " + numeral(report.checked),
    size(report.bytes),
    new Intl.NumberFormat(lang, {
      style: "unit",
      unit: "second",
      maximumFractionDigits: 2,
    }).format(report.elapsed_ms / 1000),
  ];
  if (report.hashed) summary.push(z[18] + " " + numeral(report.hashed));
  if (report.skipped) summary.push(t[17] + " " + numeral(report.skipped));
  if (report.protected) summary.push(x[25] + " " + report.protected);
  let out = `<div class="resultInfo row wrap"><div><b>${mode}</b><small>${summary.join(" · ")}</small></div><button class="secondary" data-id="export" title="${z[24]}">${icon(15)}${z[12]} · JSON</button></div>`;
  if (report.limited) out += '<p class="warning">' + t[27] + "</p>";
  return (
    out +
    (page === "map"
      ? mapView()
      : `<div class="filters">${searchField("filter")}<select id="sort" aria-label="${x[7]}">${x
          .slice(7, 10)
          .map(
            (v, i) =>
              `<option value="${i}" ${sort === i ? "selected" : ""}>${v}</option>`,
          )
          .join("")}</select></div><section class="files" id="list"></section>`)
  );
}
function render() {
  const l = Object.keys(languages).indexOf(lang);
  t = strings[l];
  x = extra[l];
  z = advanced[l];
  w = polish[l];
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
  const nav = (keys) =>
    `<div class="navGroup">${keys.map((k) => `<button data-id="${k}" ${page === k ? 'aria-current="page"' : ""}>${icon(glyph[k])}<span>${labels[k]}</span></button>`).join("")}</div>`;
  $("aside").innerHTML =
    `<div class="logo"><img alt="" src="${$("#brand").src}">Naobi<small>0.5</small></div><nav>${nav(["home", "all", "map"])}${nav(kinds)}${nav(["disks"])}</nav><div class="bottom"><div id="metrics"></div><select id="language" aria-label="Language">${Object.entries(
      languages,
    )
      .map(
        ([k, v]) =>
          `<option value="${k}" ${k === lang ? "selected" : ""}>${v}</option>`,
      )
      .join("")}</select><small>${icon(6)}${t[29]}</small></div>`;
  metrics();
  let html = `<header class="row"><h1>${labels[page]}</h1><div class="actions">${tool("theme", light ? 12 : 16, x[23])}${["home", "disks"].includes(page) ? tool("refresh", 4, t[28]) : ""}</div></header>`;
  if (notice) html += '<section role="status">' + notice + "</section>";
  if (busy) {
    html += `<section class="working"><div class="spinner"></div><h3 id="progress" role="status">${busy === "cancel" ? w[7] : busy === "move" ? w[18] : statusText()}</h3><p class="path">${busy === "move" ? summary() : (scanKind === "quick" ? z[0] : z[20]) + " · " + esc(root) + (options.roots.length > 1 ? " +" + (options.roots.length - 1) : "")}</p>${busy === "scan" ? btn("cancel", t[13], 14, "secondary") : ""}</section>`;
  } else if (page === "home") html += home();
  else if (page === "disks") html += diskView();
  else {
    const wrongSource = cache && ["dup", "big", "install"].includes(page);
    html += source();
    if (wrongSource || !report || (report.fast && page !== "map")) {
      const i = kinds.indexOf(page),
        description =
          i >= 0
            ? descriptions()[i]
            : page === "map"
              ? x[14] + " · " + x[24]
              : kinds.map((k) => labels[k]).join(" · ");
      html += `<section class="working">${icon(glyph[page])}<h3>${labels[page]}</h3><p>${wrongSource ? w[11] : description}</p>${wrongSource ? "" : report?.fast ? "<p>" + w[12] + "</p>" : ""}</section>`;
    } else html += results();
  }
  $("main").innerHTML = html;
  if ($("#find")) {
    $("#find").value = query.search || "";
    tree();
  }
  if ($("#list")) {
    $("#filter").value = filter;
    list();
  } else footer();
  if (busy)
    document
      .querySelectorAll("aside button,aside select,header button")
      .forEach((b) => (b.disabled = true));
}
function fileText(i) {
  const name = short(i.path);
  const dir = i.path.slice(
    0,
    Math.max(0, i.path.lastIndexOf("/"), mac ? -1 : i.path.lastIndexOf("\\")),
  );
  return `<div class="fileText"><bdi title="${attr(i.path)}">${name}</bdi><small class="path">${esc(dir)}</small>${i.keep ? `<small class="path keep">${icon(6)}${t[15]} · ${esc(i.keep)}</small>` : ""}</div>`;
}
function bulkText() {
  return (
    (visible.every((i) => selected.has(i.id)) ? x[13] : x[27]) +
    " (" +
    visible.length +
    ")"
  );
}
function list() {
  const rows = items(page)
    .filter((i) => i.path.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) =>
      sort === 1
        ? b.age - a.age
        : sort === 2
          ? basename(a.path).localeCompare(basename(b.path), lang, {
              numeric: true,
            }) || a.path.localeCompare(b.path, lang)
          : b.size - a.size,
    );
  visible = rows.slice(0, limit);

  const bulk =
    readonly || !visible.length ? "" : btn("bulk", bulkText(), null, "minor");
  $("#list").innerHTML =
    `<div class="row listHead"><b>${w[23]} · ${numeral(rows.length)} · ${size(sum(rows))}</b>${bulk}</div>` +
    (visible
      .map(
        (i) =>
          `<div class="file"><label>${readonly ? "" : `<input type="checkbox" value="${i.id}" ${selected.has(i.id) ? "checked" : ""}>`}${fileText(i)}</label><div class="end"><b>${size(i.size)}</b><small>${labels[i.kind]} · ${i.age} ${x[26]}</small>${i.keep && !readonly ? btn("retain" + i.id, z[7], null, "pick") : ""}</div>${tool("show" + i.id, 5, x[10])}</div>`,
      )
      .join("") || empty()) +
    (rows.length > limit ? btn("more", x[28], null, "secondary more") : "");
  footer();
}
const summary = () =>
  t[19] +
  " " +
  numeral(selected.size) +
  " · " +
  size(sum([...selected].map((i) => report.items[i])));
function footer() {
  const el = $("footer");
  if (!el) return;
  const hidden =
    selected.size -
    ($("#list") ? visible.filter((i) => selected.has(i.id)).length : 0);
  el.innerHTML =
    selected.size && !busy
      ? `<div class="row"><div><b>${summary()}</b>${hidden ? "<small>" + w[15] + " · " + hidden + "</small>" : ""}</div><div class="actions">${btn("clear", x[13])}${btn("review", x[12], null, "primary")}</div></div>`
      : "";
}
function review() {
  const entries = [...selected].map((id) => report.items[id]);
  $("dialog").innerHTML =
    `<h3 id="modalTitle">${summary()}</h3><p>${t[20]}</p><div class="review">${entries.map((i) => `<div class="reviewRow"><div class="row"><b>${labels[i.kind]}</b><small>${size(i.size)}</small></div><div class="path">${esc(i.path)}</div>${i.keep ? `<small class="path keep">${t[15]} · ${esc(i.keep)}</small>` : ""}</div>`).join("")}</div><div class="row modalActions">${btn("back", t[13], null, "secondary")}${btn("confirm", t[14], null, "danger")}</div>`;
  $("dialog").showModal();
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
  if (el.type === "checkbox" && !readonly && !busy) {
    selected[el.checked ? "add" : "delete"](+el.value);
    const bulk = $('#list button[data-id="bulk"]');
    if (bulk) bulk.textContent = bulkText();
    footer();
  }
};
document.onclick = (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id || (busy && !(id === "cancel" && busy === "scan"))) return;
  if (Object.hasOwn(labels, id)) {
    page = id;
    expanded = false;
    filter = "";
    limit = 60;
    notice = "";
    render();
    $("main").scrollTop = 0;
    return;
  }
  if (id.startsWith("show")) return post("reveal", { id: +id.slice(4) });
  if (id.startsWith("retain")) {
    if (readonly) return;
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
    case "expand":
      expanded = !expanded;
      render();
      break;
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
      clearTimeout(timer);
      notice = "";
      scanKind = id;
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
    case "bulk": {
      if (readonly) break;
      const remove = visible.every((i) => selected.has(i.id));
      visible.forEach((i) => selected[remove ? "delete" : "add"](i.id));
      list();
      break;
    }
    case "more":
      limit += 60;
      render();
      break;
    case "review":
      if (selected.size && !readonly) review();
      break;
    case "back":
      $("dialog").close();
      break;
    case "confirm":
      if (
        !selected.size ||
        readonly ||
        !report ||
        report.fast ||
        $("dialog").open === false
      )
        break;
      $("dialog").close();
      notice = "";
      busy = "move";
      render();
      post("move", { ids: [...selected] });
      break;
  }
};
render();
post("init");
