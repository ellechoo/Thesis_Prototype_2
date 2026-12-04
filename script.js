// Hanja Roots: Korean Hanja words, grouped by which other languages
// (Chinese, Japanese, Vietnamese) use the same characters as a word.
// Two views (a map of every word as a dot, and a card list), filters by group,
// search in any language, and a side panel comparing a word across languages.

// ---------- Data ----------

// Row fields (see words.js)
const HANGUL = 0, HANJA = 1, KO_MEANING = 2, CAT = 3, LEVEL = 4,
      ZH_PINYIN = 5, ZH_MEANING = 6, JP_FORM = 7, JP_READING = 8, JP_MEANING = 9,
      ZH_SIMPLIFIED = 10, VI_WORD = 11, VI_MEANING = 12, KO_SOURCE = 13, YUE = 14, ZH_FORM = 15;
// The Chinese traditional form: usually the same as the Korean Hanja, but Korean sometimes writes a variant (敎 for 教)
const zhForm = w => w[ZH_FORM] || w[HANJA];

// "Everyday" words: beginner and intermediate vocabulary in the Basic Korean Dictionary
const isEveryday = w => w[LEVEL] === "beginner" || w[LEVEL] === "intermediate";
const LEVEL_ORDER = { beginner: 0, intermediate: 1, advanced: 2 };

// Romanized spellings and loose search keys, worked out once (see romanize.js)
const KO_ROMAN = WORDS.map(w => romanizeKorean(w[HANGUL]));
const JP_ROMAN = WORDS.map(w => w[JP_READING] ? kanaToRomaji(w[JP_READING]) : "");
const KEY_KO = KO_ROMAN.map(looseRoman);
const KEY_JP = JP_ROMAN.map(looseRoman);
const KEY_ZH = WORDS.map(w => plainPinyin(w[ZH_PINYIN]));
const KEY_JP_KANA = WORDS.map(w => toHiragana(w[JP_READING]));
const KEY_VI = WORDS.map(w => plainVietnamese(w[VI_WORD]));
const KEY_YUE = WORDS.map(w => (w[YUE] || "").replace(/[^a-z]/g, ""));

const LANG_NAME = { z: "Chinese", j: "Japanese", v: "Vietnamese" };

// Every combination of languages, in columns by how many languages share the word
const COLUMNS = [
  { title: "In all four languages", groups: ["zjv"] },
  { title: "In three languages", groups: ["zj", "jv", "zv"] },
  { title: "In two languages", groups: ["j", "z", "v"] }
];
// Korean words not found in any of the three are left out of the site (kept in backup/words-unshared.js)
const GROUP_ORDER = ["zjv", "zj", "jv", "zv", "j", "z", "v"];

function groupName(cat) {
  if (!cat) return "Not shared";
  if (cat === "zjv") return "All three";
  const names = Array.from(cat).map(c => LANG_NAME[c]);
  return names.length === 1 ? names[0] + " only" : names.join(" + ");
}

function sharedSentence(cat) {
  if (!cat) return "These characters aren't a word in Chinese, Japanese, or Vietnamese, in the dictionaries used here.";
  const names = Array.from(cat).map(c => LANG_NAME[c]);
  const list = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + (names.length > 2 ? "," : "") + " and " + names[names.length - 1];
  return "These characters are also a word in " + list + ".";
}

// ---------- State ----------

const $ = id => document.getElementById(id);
const canvas = $("map");
const ctx = canvas.getContext("2d");

const state = {
  view: "list",      // "list" (the word cards, shown first) or "map" (the summary of every word)
  group: null,       // null = every word (no language buttons on), otherwise a category ("zjv", "zj", ...)
  query: "",
  matches: null,     // array of word indexes matching the search, best first; null = no search
  matchSet: null,
  everyday: false,
  char: null,          // a character, to show only the words built from it (from a word page's "See … in the list")
  sort: "en",         // the list's order (see "Sorting the list")
  selected: -1
};

let layout = null;   // map geometry for the current size and group

// ---------- Filtering ----------

// The words the list shows, in display order: a search keeps its best matches first; otherwise the list follows the
// chosen sort (see "Sorting the list" below)
function visibleWords() {
  const base = state.matches || sortedWords();
  return base.filter(i =>
    (state.group === null || WORDS[i][CAT] === state.group) &&
    (!state.char || WORDS[i][HANJA].includes(state.char)) &&
    (!state.everyday || isEveryday(WORDS[i])));
}

// A short line beside the filters: "480 everyday words shared only with Japanese"
function shortWhere(cat) {
  if (cat === "zjv") return "in all four languages";
  return "shared only with " + joinList(Array.from(cat).map(c => LANG_NAME[c]));
}

function updateStatus() {
  if (state.char) {
    const n = visibleWords().length, t = n.toLocaleString() + (n === 1 ? " word" : " words") + " with " + state.char;
    fitStatus(t, t);
    return;
  }
  const where = state.group === null ? "" : " " + shortWhere(state.group);
  const listOnly = state.everyday && state.view === "list";   // the list shows only everyday words
  const inGroup = i => state.group === null || WORDS[i][CAT] === state.group;
  let count, bare;   // bare: just the number, for phones ("21,838 words", "261 matches")
  if (state.matches) {
    const n = listOnly ? visibleWords().length : state.matches.filter(inGroup).length;
    bare = n.toLocaleString() + " match" + (n === 1 ? "" : "es");
    count = n.toLocaleString() + (listOnly ? " everyday" : "") + " match" + (n === 1 ? "" : "es") + " for “" + state.query + "”";
  } else {
    const n = listOnly ? visibleWords().length : state.group === null ? WORDS.length : (COUNTS[state.group] || 0);
    bare = n.toLocaleString() + (n === 1 ? " word" : " words");
    count = n.toLocaleString() + (listOnly ? " everyday" : "") + (n === 1 ? " word" : " words");
  }
  const tail = state.everyday && !listOnly ? ", everyday ones highlighted" : "";
  // Phones: the count sits at the end of the language buttons' row, so only the number fits
  if (window.matchMedia("(max-width: 640px)").matches) { fitStatus(bare, bare); $("status").title = count + where + tail; return; }
  // The full line, and a shorter one without the languages (the language buttons beside it already show them)
  fitStatus(count + where + tail, count + (tail ? " · everyday highlighted" : ""));
}

// Keeps the count on one line beside the filters: a long line first gets a little smaller (down to 11px);
// if it still doesn't fit, the shorter version is shown instead. The full line is always in the tooltip.
let statusTexts = ["", ""];
function fitStatus(full, short) {
  if (full !== undefined) statusTexts = [full, short];
  const st = $("status");
  st.title = statusTexts[0];
  const tryText = (text, min) => {
    st.textContent = text;
    st.style.fontSize = "";
    let size = 13;
    while (st.scrollWidth > st.clientWidth && size > min) { size -= 0.5; st.style.fontSize = size + "px"; }
    return st.scrollWidth <= st.clientWidth;
  };
  if (!tryText(statusTexts[0], 11) && st.clientWidth) tryText(statusTexts[1], 10);
}
window.addEventListener("resize", () => updateStatus());

// ---------- Group buttons ----------

// The filter: "All words", or a combination of languages. Korean is always on; each other language can be
// switched on or off, and the map and list show the words shared by exactly the languages that are on.
// "also a word in Chinese and Japanese, but not Vietnamese"
function comboSentence(cat) {
  const has = Array.from(cat).map(c => LANG_NAME[c]);
  const not = ["z", "j", "v"].filter(c => !cat.includes(c)).map(c => LANG_NAME[c]);
  if (!has.length) return "that aren't a word in Chinese, Japanese, or Vietnamese";
  return "that are also a word in " + joinList(has) + (not.length ? ", but not " + joinList(not).replace(" and ", " or ") : "");
}

function comboLabel(cat) {
  return cat ? "Korean + " + Array.from(cat).map(c => LANG_NAME[c]).join(" + ") : "Korean only";
}

// Korean is plain text (every word here is Korean), followed by a toggle for each other language.
// With none switched on, every word is shown.
function renderGroupButtons() {
  const box = $("groups");
  box.innerHTML = "";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Languages that share the word");
  box.appendChild(el("span", "ko-fixed", "Korean"));
  box.appendChild(el("span", "ko-plus", "+"));
  ["z", "j", "v"].forEach(c => {
    const on = state.group !== null && state.group.includes(c);
    const b = el("button", "lang-toggle lang-" + c, LANG_NAME[c]);
    b.type = "button";
    b.setAttribute("aria-pressed", String(on));
    b.dataset.lang = c;
    // Keyboard (Enter/Space) toggles one language; pointer presses are handled by the swipe below
    b.addEventListener("click", e => { if (e.detail === 0) { setPressed(b, b.getAttribute("aria-pressed") !== "true"); applyLanguageToggles(); } });
    box.appendChild(b);
  });
}

function setPressed(b, on) { b.setAttribute("aria-pressed", String(on)); }

// The filter, from whichever language buttons are pressed (none pressed = every word)
function applyLanguageToggles() {
  const cat = Array.from($("groups").querySelectorAll(".lang-toggle"))
    .filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.dataset.lang).join("");
  if ((cat || null) !== state.group) setGroup(cat); else renderGroupButtons();
}

// Press one language and swipe across the others: every button passed over is set the way the first one went
// (all on, or all off), and the filter changes once, on release.
(function languageSwipe() {
  const box = $("groups");
  let paint = null;   // true = switching on, false = switching off, null = not swiping
  const toggleAt = (x, y) => { const t = document.elementFromPoint(x, y); return t && t.closest("#groups .lang-toggle"); };
  box.addEventListener("pointerdown", e => {
    const b = e.target.closest(".lang-toggle");
    if (!b || e.button > 0) return;
    e.preventDefault();
    paint = b.getAttribute("aria-pressed") !== "true";
    setPressed(b, paint);
    box.classList.add("swiping");
  });
  window.addEventListener("pointermove", e => {
    if (paint === null) return;
    const b = toggleAt(e.clientX, e.clientY);
    if (b) setPressed(b, paint);
  });
  const end = () => {
    if (paint === null) return;
    paint = null;
    box.classList.remove("swiping");
    applyLanguageToggles();
  };
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
})();

function setGroup(cat) {
  state.group = cat || null;   // no languages chosen = every word
  renderGroupButtons();
  refresh();
}

function setView(view) {
  if (view === "map" && isPhone()) view = "list";   // the overview doesn't fit a phone, so phones don't offer it
  state.view = view;
  $("sort").hidden = view !== "list";
  if (!$("detail").classList.contains("has-word")) renderIntro();
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === view)));
  $("map-wrap").hidden = view !== "map";
  $("list-wrap").hidden = view !== "list";
  $("timeline").hidden = view !== "timeline";
  if (view !== "list") $("az").hidden = true;
  refresh();
}

function refresh() {
  updateStatus();
  if (state.view === "map") relayoutMap();
  else if (state.view === "timeline") renderTimeline();
  else renderList();
}

// ---------- Timeline: where words came from ----------
// The words whose origin Wiktionary documents (timeline.js), in five eras down a line. Each era shows a handful of
// words, with the rest a click away; the filters above apply. Clicking a word shows its story in the side panel.
let TL = null;
const TL_SHOWN = 16;
const tlOpen = new Set();   // eras showing all their words
const tlEra = new Set();    // eras opened past their summary, to show their history and words (all start folded)
function timelineData() {
  if (TL) return TL;
  const index = new Map(WORDS.map((w, i) => [w[HANGUL] + "|" + w[HANJA], i]));
  TL = { byWord: new Map(), eras: [] };
  (typeof TIMELINE_ERAS === "undefined" ? [] : TIMELINE_ERAS).forEach(era => {
    const items = [];
    era.words.split(";").forEach(entry => {
      const [hg, hj, src, page, year] = entry.split(",");
      const i = index.get(hg + "|" + hj);
      if (i === undefined || TL.byWord.has(i)) return;
      const item = { i, era, src, page, year: year ? +year : 0 };
      TL.byWord.set(i, item);
      items.push(item);
    });
    if (era.id === "written") items.sort((a, b) => a.year - b.year);
    TL.eras.push({ era, items });
  });
  return TL;
}
function renderTimeline() {
  const box = $("timeline");
  box.innerHTML = "";
  const data = timelineData();
  const shown = new Set(visibleWords());
  let total = 0;
  const line = el("div", "tl");
  data.eras.forEach(({ era, items }) => {
    const list = items.filter(it => shown.has(it.i));
    total += list.length;
    const sec = el("section", "tl-era");
    sec.dataset.era = era.id;
    sec.append(el("div", "tl-yr", era.years), el("h3", "", era.title), el("p", "tl-blurb", era.blurb));
    // Each era starts folded: dates, title and summary, with a key that opens its history and words
    const opened = tlEra.has(era.id);
    const toggle = el("button", "tl-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(opened));
    // the same thin chevron as the side panel's tab, pointing down to open and up to fold
    const chev = el("span", "tl-chev");
    chev.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (opened ? "M2.5 7.5 6 4l3.5 3.5" : "M2.5 4.5 6 8l3.5-3.5") + '"/></svg>';
    toggle.append(el("span", "", opened ? "Show less" : "Read more"), chev);
    toggle.addEventListener("click", () => {
      if (opened) { tlEra.delete(era.id); tlOpen.delete(era.id); } else tlEra.add(era.id);
      renderTimeline();
      // after folding, keep the era's card in view (its "Show less" was at the bottom of a long card)
      const s2 = document.querySelector('#timeline .tl-era[data-era="' + era.id + '"]');
      if (opened && s2) s2.scrollIntoView({ block: "nearest" });
      if (s2) s2.querySelector(".tl-toggle").focus({ preventScroll: true, focusVisible: false });
    });
    sec.classList.toggle("folded", !opened);
    if (!opened) {
      // folded: the key, with the era's word count in small text beside it
      const row = el("div", "tl-toggle-row");
      row.append(toggle, el("span", "tl-toggle-count", list.length.toLocaleString() + (list.length === 1 ? " word" : " words")));
      sec.appendChild(row); line.appendChild(sec); addEvents(era); return;
    }
    // the history behind the era, with where it comes from
    if (era.history) {
      const hist = el("div", "tl-history");
      era.history.forEach(t => hist.appendChild(el("p", "", t)));
      if (era.sources && era.sources.length) {
        const src = el("p", "tl-sources");
        src.appendChild(document.createTextNode("Sources: "));
        era.sources.forEach(([label, url], k) => {
          if (k) src.appendChild(document.createTextNode(" · "));
          src.appendChild(makeLink(url, label + " ↗"));
        });
        hist.appendChild(src);
      }
      sec.appendChild(hist);
    }
    // the era's words, at the bottom of its card under a count
    const foot = el("div", "tl-foot");
    foot.appendChild(el("p", "tl-count", list.length.toLocaleString() + (list.length === 1 ? " word" : " words")));
    const words = el("div", "tl-words");
    if (!list.length) words.appendChild(el("span", "tl-none", "No words here with these filters."));
    const all = tlOpen.has(era.id);
    list.slice(0, all ? list.length : TL_SHOWN).forEach(it => {
      const w = WORDS[it.i];
      const b = el("button", "tl-w");
      b.type = "button";
      b.dataset.index = it.i;
      b.setAttribute("aria-pressed", String(state.selected === it.i));
      const ko = el("span", "", w[HANGUL]); ko.lang = "ko";
      b.append(ko, el("small", "", meaningOf(it.i).short));
      if (era.id === "written" && it.year) b.appendChild(el("small", "tl-year", String(it.year)));
      b.title = w[HANGUL] + " " + w[HANJA] + " · " + meaningText(meaningOf(it.i));
      b.addEventListener("click", () => state.selected === it.i ? deselect() : select(it.i));
      b.addEventListener("mouseenter", () => hoverPreview(it.i));
      b.addEventListener("mouseleave", () => hoverPreview(-1));
      b.addEventListener("dblclick", () => openWord(it.i));
      words.appendChild(b);
    });
    if (list.length > TL_SHOWN) {
      const more = el("button", "tl-w tl-more", all ? "Show fewer" : "+ " + (list.length - TL_SHOWN).toLocaleString() + " more");
      more.type = "button";
      more.addEventListener("click", () => { all ? tlOpen.delete(era.id) : tlOpen.add(era.id); renderTimeline(); });
      words.appendChild(more);
    }
    foot.appendChild(words);
    sec.appendChild(foot);
    sec.appendChild(toggle);
    line.appendChild(sec);
    addEvents(era);
  });
  // events that happened after an era, as small marks on the line
  function addEvents(era) {
    (typeof TIMELINE_EVENTS === "undefined" ? [] : TIMELINE_EVENTS).filter(ev => ev.after === era.id).forEach(ev => {
      // a small black year tag on the line, and the event itself as the link to its source
      const e = el("p", "tl-event");
      e.appendChild(el("span", "tl-event-yr", ev.year));
      e.appendChild(ev.url ? makeLink(ev.url, ev.text + " ↗") : el("span", "", ev.text));
      line.appendChild(e);
    });
  }
  box.append(el("p", "tl-note", total.toLocaleString() + " words with a documented origin, by the era they came from. " +
    "Click one to see its story."), line);
  // an era opened with "+ more" folds back by itself once it has scrolled completely out of view
  if (tlObserver) tlObserver.disconnect();
  tlObserver = null;
  const open = [...line.querySelectorAll(".tl-era")].filter(sec => tlOpen.has(sec.dataset.era) || tlEra.has(sec.dataset.era));
  if (open.length && "IntersectionObserver" in window) {
    tlObserver = new IntersectionObserver(entries => entries.forEach(en => {
      // (above or below: by which half of the window it left from; on a computer the timeline scrolls inside
      // the area under the header, so an era above it can still end below the window's top edge)
      const id = en.target.dataset.era;
      if (!en.isIntersecting && (tlOpen.has(id) || tlEra.has(id))) foldEra(id, en.boundingClientRect.top < window.innerHeight / 2);
    }));
    // start watching once it has been seen, so an era opened just out of view isn't folded straight away
    requestAnimationFrame(() => open.forEach(sec => tlObserver && tlObserver.observe(sec)));
  }
}
let tlObserver = null;
// Folds an era back to its first words. If it was above the screen, the scroll moves up by the height it lost,
// so what's on screen doesn't jump.
function foldEra(id, above) {
  const find = () => document.querySelector('#timeline .tl-era[data-era="' + id + '"]');
  const before = find() ? find().offsetHeight : 0;
  // on a computer the timeline scrolls inside its own box; on a phone the whole page scrolls
  const tl = $("timeline");
  const inBox = /auto|scroll/.test(getComputedStyle(tl).overflowY);
  const y = inBox ? tl.scrollTop : window.scrollY;   // redrawing briefly empties the timeline, which can reset this
  tlOpen.delete(id);
  tlEra.delete(id);
  renderTimeline();
  const d = above ? before - (find() ? find().offsetHeight : 0) : 0;
  if (inBox) tl.scrollTop = y - d; else window.scrollTo(0, y - d);
}
// The origin story for the side panel: the etymology from the word's Wiktionary entry, fetched when it's first shown
const TL_LANG = { k: "Korean", z: "Chinese", j: "Japanese" };
const originCache = {};
function originSection(i) {
  const it = TL && TL.byWord.get(i) || (timelineData(), TL.byWord.get(i));
  if (!it) return null;
  const w = WORDS[i];
  const page = it.page || (it.src === "k" ? w[HANGUL] : it.src === "z" ? (w[ZH_FORM] || w[HANJA]) : w[JP_FORM]);
  const sec = el("section", "origin");
  sec.append(el("h3", "", "Where it came from"), el("p", "origin-era", it.era.title + " · " + it.era.years));
  const note = el("p", "origin-note", "Loading the story from Wiktionary…");
  sec.appendChild(note);
  const src = el("p", "origin-src");
  src.appendChild(makeLink("https://en.wiktionary.org/wiki/" + encodeURIComponent(page) + "#" + TL_LANG[it.src],
    "Wiktionary, " + TL_LANG[it.src] + " entry " + page + " ↗"));
  sec.appendChild(src);
  const key = page + "|" + it.src;
  const show = text => { note.textContent = text || "Wiktionary has the story, but it couldn't be shown here."; };
  if (key in originCache) show(originCache[key]);
  else fetchOrigin(page, TL_LANG[it.src], [w[HANJA], w[JP_FORM], w[ZH_FORM]]).then(t => { originCache[key] = t; show(t); })
    .catch(() => { note.textContent = "Couldn't reach Wiktionary just now."; });
  return sec;
}
async function fetchOrigin(page, lang, forms) {
  const url = "https://en.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&prop=text&redirects=1&origin=*&page=" +
    encodeURIComponent(page);
  const json = await fetch(url).then(r => r.json());
  if (json.error) return "";
  const doc = new DOMParser().parseFromString(json.parse.text, "text/html");
  doc.querySelectorAll("style, sup.reference, .mw-editsection, rt, rp").forEach(n => n.remove());
  const root = doc.querySelector(".mw-parser-output") || doc.body;
  let inLang = false, inEty = false;
  const paras = [];
  for (const b of root.children) {
    const h = b.matches(".mw-heading") ? b.querySelector("h2, h3, h4, h5") : /^H[2-5]$/.test(b.tagName) ? b : null;
    if (h) {
      if (h.tagName === "H2") { if (inLang) break; inLang = h.id === lang; inEty = false; }
      else if (inLang) inEty = /^Etymology/.test(h.id);
      continue;
    }
    if (inLang && inEty && b.tagName === "P" && b.textContent.trim()) paras.push(b.textContent.trim().replace(/\s+/g, " "));
  }
  return paras.find(p => forms.some(f => f && p.includes(f))) || paras[0] || "";
}

// ---------- Map: every word as a dot ----------
// Every word is a dot, in bands. Each band holds a set of words (for example, those shared with two languages) and has
// the same number of rows as the others, so its length shows how many words it holds. Single-language words are dots
// in that language's ink; a word shared by two or three languages carries a gradient through their inks, which slowly
// flows across its block. Hover a dot for its word, with lines to every word that shares one of its characters.
// Zoom in (pinch, or Ctrl/⌘ and scroll) and the dots become tiles with their words written on them.

const MAP_INK = ["#B8412E", "#2F4F86", "#4F8C74"], MAP_SLOT = { z: 0, j: 1, v: 2 };
const mapLevel = i => LEVEL_ORDER[WORDS[i][LEVEL]] ?? 3;
const mapEverydayFirst = (a, b) => mapLevel(a) - mapLevel(b) || a - b;
const MAP_BY_GROUP = {};
WORDS.forEach((w, i) => (MAP_BY_GROUP[w[CAT]] = MAP_BY_GROUP[w[CAT]] || []).push(i));
Object.values(MAP_BY_GROUP).forEach(a => a.sort(mapEverydayFirst));

// The gradient for each combination of languages, in steps
const MAP_STEPS = 48, MAP_GRAD = {};
["zj", "jv", "zv", "zjv"].forEach(g => {
  const rgb = Array.from(g).map(c => { const h = MAP_INK[MAP_SLOT[c]]; return [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)); });
  MAP_GRAD[g] = Array.from({ length: MAP_STEPS }, (_, b) => {
    const q = b / MAP_STEPS * rgb.length, a = Math.floor(q) % rgb.length, n = (a + 1) % rgb.length;
    const f = q - Math.floor(q), e = f * f * (3 - 2 * f);
    return "rgb(" + rgb[a].map((v, k) => Math.round(v + (rgb[n][k] - v) * e)).join(",") + ")";
  });
});
const MAP_STILL = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Space around the field, and how much taller than the canvas's own shape it is laid out (below 1 = taller and narrower)
const MAP_PAD = { left: 30, right: 80, top: 22, bottom: 44 }, MAP_ASPECT = 0.9;
// On phones the sides match the site's narrower 16px edge
const mapPad = () => window.innerWidth <= 640 ? { ...MAP_PAD, left: 16, right: 16 } : MAP_PAD;

// The ways to arrange the dots: each is a list of bands, and each band a list of blocks
const MAP_LEVELS = ["Beginner", "Intermediate", "Advanced", "No learner level"];
const mapSectionCache = {};
function mapSections(name) {
  // With a group open (a block clicked, or its languages chosen), the field holds just that group's words
  const g = name === "lang" ? state.group : null, key = name + (g ? ":" + g : "");
  if (mapSectionCache[key]) return mapSectionCache[key];
  const block = (cat, idx, label) => ({ cat, idx, label });
  const byLanguages = keep => GROUP_ORDER.map(g => block(g, (MAP_BY_GROUP[g] || []).filter(keep), groupName(g))).filter(b => b.idx.length);
  let secs;
  if (g) {
    secs = [{ title: blockName(g), blocks: [block(g, MAP_BY_GROUP[g] || [], "")] }];
  } else if (name === "length") {
    secs = [2, 3, 4, 5].map(n => ({ title: n === 5 ? "5 or more characters" : n + " characters",
      blocks: byLanguages(i => n === 5 ? WORDS[i][HANJA].length >= 5 : WORDS[i][HANJA].length === n) }));
  } else if (name === "level") {
    secs = MAP_LEVELS.map((title, n) => ({ title, blocks: byLanguages(i => mapLevel(i) === n) }));
  } else {
    secs = [
      { title: "In all four languages", blocks: [block("zjv", MAP_BY_GROUP.zjv || [], "")] },
      { title: "In three languages", blocks: ["zj", "jv", "zv"].map(g => block(g, MAP_BY_GROUP[g] || [], groupName(g))) },
      { title: "In two languages", blocks: ["j", "z", "v"].map(g => block(g, MAP_BY_GROUP[g] || [], groupName(g))) }
    ];
  }
  return (mapSectionCache[key] = secs);
}

let mapArrange = "lang";
let mapCam = { s: 1, x: 0, y: 0 }, mapFit = null, mapAnim = null, mapCamAnim = null, mapRaf = 0, mapFlowT = 0;
let mapHover = -1, mapRel = null;
const mapCur = { X: new Float32Array(WORDS.length), Y: new Float32Array(WORDS.length) };
const mapFrom = { X: new Float32Array(WORDS.length), Y: new Float32Array(WORDS.length) };
const mapDelay = new Float32Array(WORDS.length);   // dots set off at slightly different times when the arrangement changes
{ const rand = seededRandom(9); for (let i = 0; i < WORDS.length; i++) mapDelay[i] = rand(); }

function seededRandom(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

// Words that share a character with word i
let mapCharWords = null;
function mapRelatives(i) {
  if (!mapCharWords) {
    mapCharWords = new Map();
    WORDS.forEach((w, j) => new Set(w[HANJA]).forEach(c => { if (!mapCharWords.has(c)) mapCharWords.set(c, []); mapCharWords.get(c).push(j); }));
  }
  const s = new Set();
  new Set(WORDS[i][HANJA]).forEach(c => (mapCharWords.get(c) || []).forEach(j => s.add(j)));
  s.delete(i);
  return s;
}

// A word's colour: its language's ink, or, if two or three languages share it, its place in their flowing gradient
function mapColor(i) {
  const cat = WORDS[i][CAT];
  if (cat.length === 1) return MAP_INK[MAP_SLOT[cat]];
  const q = ((layout.P[i] - mapFlowT) % 1 + 1) % 1;
  return MAP_GRAD[cat][Math.floor(q * MAP_STEPS) % MAP_STEPS];
}

// In the current filter, search, and Everyday setting; other words fade
function mapStrong(i) {
  const w = WORDS[i];
  if (state.group !== null && w[CAT] !== state.group) return false;
  if (state.char && !w[HANJA].includes(state.char)) return false;
  if (state.matchSet) return state.matchSet.has(i);
  if (state.everyday) return isEveryday(w);
  return true;
}

// ---------- Map layout ----------

// Lays the words out for the canvas's size; animate = glide the dots from where they are
function buildLayout(animate) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return false;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const secs = mapSections(mapArrange), n = WORDS.length, P0 = mapPad();
  const availW = W - P0.left - P0.right, availH = H - P0.top - P0.bottom;
  // every band has R rows; each block fills down a column, then moves right
  const measure = (R, hdr) => {
    let w = 0, h = 0;
    secs.forEach(s => { w = Math.max(w, s.blocks.reduce((a, b) => a + Math.ceil(b.idx.length / R) + 2, -2)); h += hdr * 1.5 + R; });
    return { w, h: h - hdr * 0.5 };
  };
  const choose = hdr => {
    let best = null;
    for (let R = 8; R <= 600; R += 2) {
      const m = measure(R, hdr), score = Math.abs(Math.log((m.w / m.h) / (availW / availH * MAP_ASPECT)));
      if (!best || score < best.score) best = { R, score, ...m };
    }
    return best;
  };
  let hdr = 10, best = choose(hdr);
  hdr = 44 / Math.min(availW / best.w, availH / best.h);   // headings about 44px tall on screen
  best = choose(hdr);
  const R = best.R;

  const X = new Float32Array(n).fill(NaN), Y = new Float32Array(n).fill(NaN), P = new Float32Array(n), heads = [];   // words not laid out stay NaN, never drawn
  let y = 0, width = 0;
  secs.forEach(s => {
    const total = s.blocks.reduce((a, b) => a + b.idx.length, 0);
    heads.push({ kind: "band", x: 0, y, title: s.title, count: total.toLocaleString(),
      // a band with no block labels under its title (all three) puts its title down in their row, closer to its dots
      labelY: s.blocks.some(b => b.label) ? null : y + hdr * 0.62 });
    const top = y + hdr;
    let c = 0;
    s.blocks.forEach((b, bi) => {
      const cols = Math.ceil(b.idx.length / R);
      if (b.label) heads.push({ kind: "block", x: c, w: cols, last: bi === s.blocks.length - 1, y: y + hdr * 0.62, cat: b.cat,
        text: b.label + " " + b.idx.length.toLocaleString(), short: b.cat ? b.idx.length.toLocaleString() : b.label });
      b.idx.forEach((i, k) => {
        X[i] = c + Math.floor(k / R) + 0.5;
        Y[i] = top + (k % R) + 0.5;
        P[i] = (Math.floor(k / R) + (k % R) * 0.6) / (cols + R * 0.6);   // its place along the block's diagonal, for the gradient
      });
      c += cols + 2;
    });
    width = Math.max(width, c - 2);
    y = top + R + hdr * 0.5;
  });
  const height = y - hdr * 0.5;

  const grid = new Map();
  for (let i = 0; i < n; i++) {
    if (X[i] !== X[i]) continue;
    const key = Math.floor(X[i] / 4) + "," + Math.floor(Y[i] / 4);
    let g = grid.get(key); if (!g) grid.set(key, g = []); g.push(i);
  }

  // a small group isn't blown up to fill the screen: its dots stay about the size they'd be in a mid-sized group
  const s = Math.min(availW / width, availH / height, 26);
  const fit = { s, x: P0.left, y: P0.top };
  const L = { W, H, name: mapKey(), X, Y, P, heads, grid, width, height };
  if (animate && layout) {
    mapFrom.X.set(mapCur.X); mapFrom.Y.set(mapCur.Y);
    mapAnim = { t0: performance.now(), dur: 1100 };
    mapCamAnim = { from: { ...mapCam }, to: fit, t0: performance.now(), dur: 900 };
    mapHover = -1; mapRel = null;
  } else {
    mapCur.X.set(X); mapCur.Y.set(Y);
    mapCam = fit; mapAnim = null; mapCamAnim = null;
  }
  layout = L;
  mapFit = fit;
  return true;
}

const mapKey = () => mapArrange + (mapArrange === "lang" && state.group ? ":" + state.group : "");
// The overview opens as seven blocks, one per group of languages; opening one shows its words as dots
const mapBlocksMode = () => mapArrange === "lang" && state.group === null;

function relayoutMap() {
  const blocks = mapBlocksMode();
  $("map-blocks").hidden = !blocks;
  $("map-back").hidden = blocks;
  canvas.style.display = blocks ? "none" : "";
  if (blocks) { $("reset-view").hidden = true; mapHover = -1; mapRel = null; renderMapBlocks(); return; }
  if (!layout || layout.W !== canvas.clientWidth || layout.H !== canvas.clientHeight || layout.name !== mapKey()) buildLayout(false);
  mapSchedule();
}

// ---------- The blocks: the overview's first view ----------
// One block per group of languages, in the same three bands as the dots, each block as wide as its number of words.
// A block too narrow for its label has the label beside it. With a search or Everyday on, each block also says how
// many of its words that leaves. Clicking a block opens it (the same as choosing its languages above).
// Band titles count Korean too, so they agree with the block labels ("In three languages": Korean + Chinese + Japanese)
const MAP_BANDS = [["In all four languages", ["zjv"]], ["In three languages", ["zj", "jv", "zv"]], ["In two languages", ["j", "z", "v"]]];
// Every word is Korean, so each block names Korean first: "Korean + Chinese + Japanese"
function blockName(g) { return ["Korean"].concat(Array.from(g).map(c => LANG_NAME[c])).join(" + "); }
function renderMapBlocks() {
  const box = $("map-blocks");
  box.innerHTML = "";
  // the chart's title: what the blocks are and how to read them
  const total = GROUP_ORDER.reduce((a, g) => a + (MAP_BY_GROUP[g] || []).length, 0);
  const head = el("header", "mb-head");
  head.append(el("h2", "mb-h", "Which languages share each word"),
    el("p", "mb-lede", "All " + total.toLocaleString() + " Korean words, grouped by the languages they also appear in. " +
      "Each block is as long as its number of words; open one to see them."));
  box.appendChild(head);
  const side = window.innerWidth <= 640 ? 16 : 30;
  const avail = box.clientWidth - side * 2, H = box.clientHeight - head.offsetHeight - 16;
  // phones: each block is a bar on its own line, as long as its number of words
  const phone = window.innerWidth <= 640;
  const GAP = 6, MINW = 12, INSIDE = phone ? 220 : 104, LABEL = phone ? 0 : 92;
  const size = g => (MAP_BY_GROUP[g] || []).length;
  let k;
  if (phone) k = avail / Math.max(...GROUP_ORDER.map(size));
  else {
    // the widest scale at which every band fits on one line, labels beside the narrow blocks included
    k = avail / Math.max(...MAP_BANDS.map(([, gs]) => gs.reduce((a, g) => a + size(g), 0)));
    const fits = () => MAP_BANDS.every(([, gs]) => gs.reduce((a, g) => {
      const w = Math.max(MINW, size(g) * k); return a + w + GAP + (w < INSIDE ? LABEL : 0); }, -GAP) <= avail);
    for (let t = 0; t < 80 && !fits(); t++) k *= 0.96;
  }
  const bandH = Math.max(64, Math.min(160, (H - 70 - MAP_BANDS.length * 46) / MAP_BANDS.length));

  const part = g => {
    const a = MAP_BY_GROUP[g] || [];
    if (state.char) { const n = a.filter(i => WORDS[i][HANJA].includes(state.char) && (!state.matchSet || state.matchSet.has(i))).length; return [n, n.toLocaleString() + " with " + state.char]; }
    if (state.matchSet) { const n = a.filter(i => state.matchSet.has(i)).length; return [n, n.toLocaleString() + " match" + (n === 1 ? "" : "es")]; }
    if (state.everyday) { const n = a.filter(i => isEveryday(WORDS[i])).length; return [n, n.toLocaleString() + " everyday"]; }
    return null;
  };
  MAP_BANDS.forEach(([title, gs]) => {
    const band = el("div", "mb-band");
    const total = gs.reduce((a, g) => a + size(g), 0);
    const head = el("div", "mb-title", title);
    head.appendChild(el("span", "mb-total", " · " + total.toLocaleString()));
    band.appendChild(head);
    const row = el("div", "mb-row");
    if (!phone) row.style.height = bandH + "px";
    gs.forEach(g => {
      const n = size(g), w = Math.max(MINW, n * k), p = part(g);
      const b = el("button", "mb-block mb-" + g);
      b.type = "button";
      b.style.width = w + "px";
      b.setAttribute("aria-label", "Open the " + n.toLocaleString() + " words in " + blockName(g) + (p ? ", " + p[1] : ""));
      b.title = "Open these " + n.toLocaleString() + " words";
      if (p && p[0] === 0) b.classList.add("mb-empty");
      const label = [el("b", "", n.toLocaleString()), el("span", "", blockName(g))];
      if (p) label.push(el("span", "mb-sub", p[1]));
      if (w >= INSIDE) b.append(...label);
      b.addEventListener("click", () => setGroup(g));
      const line = phone ? el("div", "mb-line") : row;
      line.appendChild(b);
      if (w < INSIDE) {
        const out = el("div", "mb-out");
        out.append(...label);
        out.addEventListener("click", () => setGroup(g));
        line.appendChild(out);
      }
      if (phone) row.appendChild(line);
    });
    band.appendChild(row);
    box.appendChild(band);
  });
}
$("map-back").addEventListener("click", () => setGroup(null));
function redrawMap() { mapSchedule(); }

function setArrangement(name) {
  if (name === mapArrange) return;
  mapArrange = name;
  if ($("arrange")) $("arrange").value = name;
  if (buildLayout(true)) mapSchedule();
}
if ($("arrange")) $("arrange").addEventListener("change", e => setArrangement(e.target.value));   // the menu is hidden for now

// ---------- Map drawing ----------

const mapEase = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const mapShowing = () => state.view === "map" && !$("map-wrap").hidden && !document.body.classList.contains("on-subpage") && !mapBlocksMode();

function mapSchedule() { if (!mapRaf) mapRaf = requestAnimationFrame(mapTick); }
function mapTick() {
  mapRaf = 0;
  if (!layout || !mapShowing()) return;
  const now = performance.now();
  if (mapAnim) {
    const T = (now - mapAnim.t0) / mapAnim.dur;
    for (let i = 0; i < WORDS.length; i++) {
      const t = mapEase(Math.max(0, Math.min(1, T * 1.4 - mapDelay[i] * 0.4)));
      mapCur.X[i] = mapFrom.X[i] + (layout.X[i] - mapFrom.X[i]) * t;
      mapCur.Y[i] = mapFrom.Y[i] + (layout.Y[i] - mapFrom.Y[i]) * t;
    }
    if (T >= 1) { mapCur.X.set(layout.X); mapCur.Y.set(layout.Y); mapAnim = null; }
  }
  if (mapCamAnim) {
    const a = mapCamAnim, t = mapEase(Math.min(1, (now - a.t0) / a.dur));
    mapCam = { s: a.from.s * Math.pow(a.to.s / a.from.s, t), x: a.from.x + (a.to.x - a.from.x) * t, y: a.from.y + (a.to.y - a.from.y) * t };
    if (t >= 1) mapCamAnim = null;
  }
  if (!MAP_STILL) mapFlowT = now / 7000;   // one full turn of the gradient every 7 seconds
  draw();
  // keep going while the gradient flows (it stops by itself when the map isn't showing)
  if (mapAnim || mapCamAnim || !MAP_STILL) mapSchedule();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A word as a pill: Hangul, Hanja, and meaning. dark = the selected word.
function mapPill(i, x, y, dark, extra) {
  const { W } = layout, w = WORDS[i], s = mapCam.s;
  const main = w[HANGUL] + "  " + w[HANJA] + "  ·  " + meaningText(meaningOf(i));
  ctx.font = '12px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif';
  const ew = extra ? ctx.measureText(extra).width : 0;
  ctx.font = '500 15px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif';
  const mw = ctx.measureText(main).width, pw = mw + ew + 28, ph = 32, off = Math.max(10, s * 0.6);
  // kept clear of the canvas's edges by the site's side padding (30px, or 16px on phones), above the dot if there's room
  const edge = window.innerWidth <= 640 ? 16 : 30, H = layout.H;
  const px = Math.max(edge, Math.min(W - pw - edge, x - pw / 2));
  // above the dot, unless that would cover the heading over the dots (then below it)
  const h0 = layout.heads[0];   // the first heading's baseline, as draw() places it
  const head = h0 ? (h0.labelY === null ? mapCam.y + h0.y * mapCam.s + 16 : mapCam.y + h0.labelY * mapCam.s + 2) + 6 : edge;
  const py = y - ph - off >= Math.max(edge, head) ? y - ph - off : Math.min(H - ph - edge, y + off);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y, Math.max(4.5, s * 0.55), 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = dark ? "#000" : "#fffdf9";
  roundRect(px, py, pw, ph, ph / 2); ctx.fill();
  ctx.lineWidth = 1; ctx.stroke();
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  ctx.fillStyle = dark ? "#fff" : "#000";
  ctx.fillText(main, px + 14, py + ph / 2 + 1);
  if (extra) { ctx.font = '12px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif'; ctx.fillStyle = dark ? "#ccc" : "#4a453d"; ctx.fillText(extra, px + 14 + mw, py + ph / 2 + 1); }
}

function draw() {
  if (!layout) return;
  const { W, H, heads } = layout, n = WORDS.length, s = mapCam.s;
  const sx = i => mapCam.x + mapCur.X[i] * s, sy = i => mapCam.y + mapCur.Y[i] * s;
  ctx.clearRect(0, 0, W, H);

  // headings: each band's title, and each block's languages and count
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  let lastEnd = -1e9;
  heads.forEach(h => {
    const x = mapCam.x + h.x * s, y = mapCam.y + h.y * s;
    if (h.kind === "band") {
      // small caps: the title in tracked capitals, then its count in grey
      const bx = Math.max(x, 8), ty = h.labelY === null ? y + 16 : mapCam.y + h.labelY * s + 2;
      ctx.letterSpacing = "0px";
      ctx.font = '600 10.5px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif'; ctx.fillStyle = "#000";
      ctx.fillText(h.title, bx, ty);
      const tw = ctx.measureText(h.title).width;
      ctx.letterSpacing = "0px";
      ctx.font = '400 10.5px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif'; ctx.fillStyle = "#4a453d";
      ctx.fillText("  ·  " + h.count, bx + tw, ty);
      lastEnd = -1e9;
      return;
    }
    // a block's label sits above it, within the room up to the next block (the last block may run to the edge);
    // a narrower block gets a shorter label (its languages' dots and its count), and one too narrow for that gets none
    ctx.font = '10.5px "LINE Seed Sans", "LINE Seed KR", "LINE Seed TW", sans-serif';
    const dotsW = h.cat.length ? h.cat.length * 6.5 + 3.5 : 0;
    const room = h.last ? W - 6 - x : (h.w + 1.5) * s;
    let text = h.text;
    if (dotsW + ctx.measureText(text).width > room) text = h.short;
    if (dotsW + ctx.measureText(text).width > room || x < lastEnd + 6) return;
    Array.from(h.cat).forEach((l, k) => { ctx.fillStyle = MAP_INK[MAP_SLOT[l]]; ctx.beginPath(); ctx.arc(x + 2.6 + k * 6.5, y + 5.4, 2.6, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = "#4a453d";
    ctx.fillText(text, x + dotsW, y + 9);
    lastEnd = x + dotsW + ctx.measureText(text).width;
  });

  // the word in focus: the hovered dot, or else the selected word (a click keeps the hover look: the other dots fade
  // and lines run to every word sharing one of its characters)
  const selOn = state.selected >= 0 && layout.X[state.selected] === layout.X[state.selected];
  const focus = mapHover >= 0 ? mapHover : selOn ? state.selected : -1;
  const rel = mapHover >= 0 ? mapRel : focus >= 0 ? mapSelRel(focus) : null;
  const tiles = false;   // the dots stay dots at any size (the word tiles are switched off)
  const onScreen = (x, y, m) => x > -m && y > -m && x < W + m && y < H + m;

  if (!tiles) {
    // dots, batched by colour: faded ones first, then the rest
    const r = Math.max(0.75, s * 0.36), faint = new Map(), strong = new Map();
    for (let i = 0; i < n; i++) {
      if (rel && (rel.has(i) || i === focus)) { if (i === focus) { const col = mapColor(i); let b = strong.get(col); if (!b) strong.set(col, b = []); b.push(i); } continue; }
      const x = sx(i), y = sy(i);
      if (!onScreen(x, y, 5)) continue;
      const m = !rel && mapStrong(i) ? strong : faint, col = mapColor(i);
      let b = m.get(col); if (!b) m.set(col, b = []); b.push(i);
    }
    const fill = (m, alpha) => {
      ctx.globalAlpha = alpha;
      m.forEach((b, col) => {
        ctx.fillStyle = col; ctx.beginPath();
        b.forEach(i => { const x = sx(i), y = sy(i); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); });
        ctx.fill();
      });
    };
    fill(faint, rel ? 0.13 : 0.14);
    fill(strong, 1);
    ctx.globalAlpha = 1;
    if (rel) {
      // lines from the hovered word to every word that shares one of its characters
      const hx = sx(focus), hy = sy(focus);
      ctx.strokeStyle = "rgba(0,0,0,0.22)"; ctx.lineWidth = 0.7; ctx.beginPath();
      let k = 0;
      for (const j of rel) { if (k++ > 1200) break; ctx.moveTo(hx, hy); ctx.lineTo(sx(j), sy(j)); }
      ctx.stroke();
      // the related words drawn on top at full strength, the same size as every other dot
      for (const j of rel) { ctx.fillStyle = mapColor(j); ctx.beginPath(); ctx.arc(sx(j), sy(j), r, 0, Math.PI * 2); ctx.fill(); }
    }
  } else {
    // zoomed in: each dot becomes a tile with its word
    const size = s * 0.88, fs = Math.min(15, s * 0.26);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = '500 ' + fs.toFixed(1) + 'px "LINE Seed KR", sans-serif';
    for (let i = 0; i < n; i++) {
      const x = sx(i), y = sy(i);
      if (!onScreen(x, y, s)) continue;
      ctx.globalAlpha = rel ? (rel.has(i) || i === focus ? 1 : 0.15) : mapStrong(i) ? 1 : 0.18;
      ctx.fillStyle = mapColor(i);
      roundRect(x - size / 2, y - size / 2, size, size, Math.min(6, size * 0.12)); ctx.fill();
      ctx.fillStyle = "#fff";
      const t = WORDS[i][HANGUL];
      ctx.fillText(s >= 46 || t.length <= 3 ? t : t.slice(0, 2) + "…", x, y);
    }
    ctx.globalAlpha = 1;
    if (rel) {
      const hx = sx(focus), hy = sy(focus);
      ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.lineWidth = 1; ctx.beginPath();
      for (const j of rel) { ctx.moveTo(hx, hy); ctx.lineTo(sx(j), sy(j)); }
      ctx.stroke();
    }
  }

  // the selected word stays labelled; the hovered word gets a pill too
  if (!mapAnim) {
    if (state.selected >= 0 && state.selected !== mapHover && layout.X[state.selected] === layout.X[state.selected]) mapPill(state.selected, sx(state.selected), sy(state.selected), true, "");
    if (mapHover >= 0) mapPill(mapHover, sx(mapHover), sy(mapHover), false,
      rel ? "    " + rel.size.toLocaleString() + (rel.size === 1 ? " word shares" : " words share") + " a character" : "");
  }

  // "Reset view" shows once the map has been zoomed or moved
  const moved = mapFit && !mapCamAnim && (Math.abs(mapCam.s / mapFit.s - 1) > 0.02 || Math.abs(mapCam.x - mapFit.x) > 4 || Math.abs(mapCam.y - mapFit.y) > 4);
  if ($("reset-view").hidden === !!moved) $("reset-view").hidden = !moved;
}

// ---------- Map interaction ----------

// The word nearest the pointer, within a few pixels
function nearestWord(mx, my) {
  if (!layout || mapAnim) return -1;
  const wx = (mx - mapCam.x) / mapCam.s, wy = (my - mapCam.y) / mapCam.s, reach = Math.max(0.75, 7 / mapCam.s);
  let best = -1, bestD = reach * reach;
  for (let gx = Math.floor((wx - reach) / 4); gx <= Math.floor((wx + reach) / 4); gx++)
    for (let gy = Math.floor((wy - reach) / 4); gy <= Math.floor((wy + reach) / 4); gy++)
      (layout.grid.get(gx + "," + gy) || []).forEach(i => {
        const d = (layout.X[i] - wx) ** 2 + (layout.Y[i] - wy) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      });
  return best;
}

// the related words for the selected word, worked out once per word and group
let mapSelRelCache = { key: "", set: null };
function mapSelRel(i) {
  const key = i + "|" + state.group;
  if (mapSelRelCache.key !== key) mapSelRelCache = { key, set: new Set(Array.from(mapRelatives(i)).filter(j => layout.X[j] === layout.X[j])) };
  return mapSelRelCache.set;
}

function mapSetHover(i) {
  if (i === mapHover) return;
  mapHover = i;
  hoverPreview(i);
  // only the related words in the group on screen
  mapRel = i >= 0 ? new Set(Array.from(mapRelatives(i)).filter(j => layout.X[j] === layout.X[j])) : null;
  canvas.style.cursor = i >= 0 ? "pointer" : "";
  mapSchedule();
}

// Keeps the field on screen: it can't be zoomed out past fitting the canvas, and its edges can't be moved past the
// canvas's edges (with a small margin). A side that fits on screen stays where it sits when the whole field is shown.
function mapClamp(c) {
  if (!layout || !mapFit) return c;
  const s = Math.max(mapFit.s, Math.min(90, c.s)), P0 = mapPad();
  const cw = layout.width * s, ch = layout.height * s;
  const x = cw <= layout.W - P0.left - P0.right + 0.5 ? mapFit.x : Math.min(P0.left, Math.max(layout.W - P0.right - cw, c.x));
  const y = ch <= layout.H - P0.top - P0.bottom + 0.5 ? mapFit.y : Math.min(P0.top, Math.max(layout.H - P0.bottom - ch, c.y));
  return { s, x, y };
}

function mapZoomAt(mx, my, k) {
  const s2 = Math.max(mapFit ? mapFit.s : 0.5, Math.min(90, mapCam.s * k)), f = s2 / mapCam.s;
  mapCamAnim = null;
  mapCam = mapClamp({ s: s2, x: mx - (mx - mapCam.x) * f, y: my - (my - mapCam.y) * f });
  mapSchedule();
}

// Glides back to the whole field
function mapResetView() {
  if (!mapFit) return;
  mapCamAnim = { from: { ...mapCam }, to: mapFit, t0: performance.now(), dur: 600 };
  mapSchedule();
}

// Moves the view so the word is on screen, if it isn't
function mapReveal(i) {
  if (!layout || layout.X[i] !== layout.X[i]) return;
  const x = mapCam.x + layout.X[i] * mapCam.s, y = mapCam.y + layout.Y[i] * mapCam.s;
  if (x > 40 && y > 40 && x < layout.W - 40 && y < layout.H - 40) return;
  mapCamAnim = { from: { ...mapCam }, to: mapClamp({ s: mapCam.s, x: layout.W / 2 - layout.X[i] * mapCam.s, y: layout.H / 2 - layout.Y[i] * mapCam.s }), t0: performance.now(), dur: 600 };
  mapSchedule();
}
function selectAndFly(i) {
  // in the overview, open the word's group first (from the blocks, or from another group)
  if (state.view === "map" && mapArrange === "lang" && state.group !== WORDS[i][CAT]) {
    state.group = WORDS[i][CAT]; renderGroupButtons(); refresh();
  }
  select(i);
  if (state.view === "map") mapReveal(i);
}

function pointer(e) {
  const rect = canvas.getBoundingClientRect();
  return [e.clientX - rect.left, e.clientY - rect.top];
}

// Click a dot to select its word. Drag or swipe with two fingers to move; pinch, or Ctrl/⌘ and scroll, to zoom;
// double-click to see the whole field again.
const mapPointers = new Map();
let mapDrag = null, mapPinch = null;
canvas.addEventListener("pointerdown", e => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  mapPointers.set(e.pointerId, pointer(e));
  if (mapPointers.size === 2) {
    const [a, b] = [...mapPointers.values()];
    mapPinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) };
    mapDrag = null;
  } else {
    mapDrag = { x: e.clientX, y: e.clientY, cx: mapCam.x, cy: mapCam.y, moved: false };
  }
});
canvas.addEventListener("pointermove", e => {
  const [mx, my] = pointer(e);
  if (mapPointers.has(e.pointerId)) mapPointers.set(e.pointerId, [mx, my]);
  if (mapPinch && mapPointers.size === 2) {
    const [a, b] = [...mapPointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    mapZoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / mapPinch.d);
    mapPinch.d = d;
    return;
  }
  if (mapDrag) {
    const dx = e.clientX - mapDrag.x, dy = e.clientY - mapDrag.y;
    if (mapDrag.moved || Math.abs(dx) + Math.abs(dy) > 4) {
      mapDrag.moved = true;
      canvas.classList.add("dragging");
      mapCamAnim = null;
      mapCam = mapClamp({ ...mapCam, x: mapDrag.cx + dx, y: mapDrag.cy + dy });
      mapSetHover(-1);
      mapSchedule();
    }
    return;
  }
  if (e.pointerType === "mouse") mapSetHover(nearestWord(mx, my));
});
const mapPointerEnd = e => {
  const tap = mapDrag && !mapDrag.moved && !mapPinch;
  mapPointers.delete(e.pointerId);
  if (mapPointers.size < 2) mapPinch = null;
  if (tap && e.type === "pointerup") {
    const [mx, my] = pointer(e), i = nearestWord(mx, my);
    if (i >= 0 && i !== state.selected) select(i);
    else if (state.selected >= 0) deselect();   // a second click on the selected dot unselects it   // a click off the dots clears the selected word
  }
  mapDrag = null;
  canvas.classList.remove("dragging");
};
canvas.addEventListener("pointerup", mapPointerEnd);
canvas.addEventListener("pointercancel", mapPointerEnd);
canvas.addEventListener("pointerleave", e => { if (!mapDrag && e.pointerType === "mouse") mapSetHover(-1); });
canvas.addEventListener("dblclick", e => { e.preventDefault(); mapResetView(); });
// Two-finger swipe (or the scroll wheel) moves the view; pinch (or Ctrl/⌘ and scroll) zooms. When the field can't
// move any further that way, the page scrolls as usual.
canvas.addEventListener("wheel", e => {
  const [mx, my] = pointer(e);
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); mapZoomAt(mx, my, Math.exp(-e.deltaY * 0.01)); return; }
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? layout.H : 1;
  const next = mapClamp({ ...mapCam, x: mapCam.x - e.deltaX * unit, y: mapCam.y - e.deltaY * unit });
  if (Math.abs(next.x - mapCam.x) < 0.01 && Math.abs(next.y - mapCam.y) < 0.01) return;
  e.preventDefault();
  mapCamAnim = null;
  mapCam = next;
  mapSetHover(-1);
  mapSchedule();
}, { passive: false });
$("reset-view").addEventListener("click", mapResetView);

// ---------- List view ----------

const LIST_CHUNK = 240;
let listItems = [], listShown = 0, listHeads = null, listLastHead;

function renderList() {
  listItems = visibleWords();
  listShown = 0;
  // headings between letters, with how many of the shown words each holds (not while searching, or in the default order)
  listHeads = null; listLastHead = undefined;
  const sk = SORTS[state.sort];
  if (sk && sk.head && !state.matches) {
    listHeads = new Map();
    listItems.forEach(i => { const h = sortHead(i); listHeads.set(h, (listHeads.get(h) || 0) + 1); });
  }
  $("list").innerHTML = "";
  appendListChunk();
  $("list-wrap").scrollTop = 0;
  renderAz();
}

// ---------- The jump bar: a floating pill at the bottom of the list ----------
// The letters of the sort order's alphabet that have words in the list, in that language's colour.
// Clicking one scrolls to its heading; the letter being read is highlighted as the list scrolls.
const AZ_LETTERS = {
  en: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
  ko: "ㄱㄲㄴㄷㄹㅁㅂㅅㅆㅇㅈㅊㅋㅌㅍㅎ".split(""),
  zh: "ABCDEFGHJKLMNOPQRSTWXYZ".split(""),
  ja: "あかさたなはまやらわ".split(""),
  vi: ["A", "Ă", "Â", "B", "C", "D", "Đ", "E", "Ê", "G", "H", "I", "K", "L", "M", "N", "O", "Ô", "Ơ", "P", "Q", "R", "S", "T", "U", "Ư", "V", "X", "Y"]
};
let azCurrent = null;
function renderAz() {
  const nav = $("az");
  nav.innerHTML = "";
  azCurrent = null;
  const letters = AZ_LETTERS[state.sort];
  if (!listHeads || !letters || state.view !== "list") { nav.hidden = true; return; }
  nav.hidden = false;
  nav.className = "az-" + state.sort;
  const add = (h, text, cls) => {
    const b = el("button", cls, text);
    b.type = "button";
    b.dataset.head = h;
    const n = listHeads.get(h) || 0;
    b.title = n.toLocaleString() + (n === 1 ? " word" : " words");
    if (state.sort === "ko") b.lang = "ko"; else if (state.sort === "ja") b.lang = "ja";
    b.addEventListener("click", () => { if (state.selected >= 0) deselect(); jumpToHead(h); });   // jumping clears the selected word
    nav.appendChild(b);
  };
  // only the letters that have words in the list right now
  letters.filter(l => listHeads.get(l)).forEach(l => add(l, l, "az-l"));
  updateAz();
}
function jumpToHead(h) {
  const pos = listItems.findIndex(i => sortHead(i) === h);
  if (pos < 0) return;
  while (listShown <= pos) appendListChunk();
  const d = Array.from(document.querySelectorAll("#list .list-divider")).find(x => x.dataset.head === h);
  if (!d) return;
  const wrap = $("list-wrap");
  const first = d === document.querySelector("#list .list-divider");
  if (wrap.scrollHeight > wrap.clientHeight + 1 && getComputedStyle(wrap).overflowY !== "visible") {
    // the list's own top padding sits above the first heading
    const to = () => first ? 0 : wrap.scrollTop + d.getBoundingClientRect().top - wrap.getBoundingClientRect().top - 12;
    azScroll(wrap.scrollTop, to, y => { wrap.scrollTop = y; }, h);
  } else {
    // phones: the page scrolls, under the top bar that stays at the top
    const bar = document.querySelector(".topbar"), barH = bar && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
    azScroll(window.scrollY, () => window.scrollY + d.getBoundingClientRect().top - barH - 8, y => window.scrollTo(0, y), h);
  }
}
// The jump glides: a short eased scroll. A far jump first skips most of the way, so the glide covers at most a few
// screens and always takes about half a second. While it runs, the pill keeps the chosen letter highlighted. The
// target is measured again every frame, since cards drawn on the way can turn out shorter or taller than estimated.
let azAnim = 0, azGliding = false;
const AZ_REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");
function azScroll(from, target, set, h) {
  cancelAnimationFrame(azAnim);
  setAzCurrent(h);
  const to = target();
  if (AZ_REDUCED.matches || Math.abs(to - from) < 2) { set(to); set(target()); azGliding = false; return; }
  const MAX = 3200;
  if (Math.abs(to - from) > MAX) { from = to - Math.sign(to - from) * MAX; set(from); }
  const dur = 520, t0 = performance.now(), ease = t => 1 - Math.pow(1 - t, 3);   // fast start, soft landing
  azGliding = true;
  const step = now => {
    const t = Math.min(1, (now - t0) / dur);
    set(from + (target() - from) * ease(t));
    if (t < 1) azAnim = requestAnimationFrame(step);
    else { azGliding = false; setAzCurrent(h); }
  };
  azAnim = requestAnimationFrame(step);
}
// a wheel or touch during a glide stops it where it is
["wheel", "touchstart"].forEach(ev => window.addEventListener(ev, () => { if (azGliding) { cancelAnimationFrame(azAnim); azGliding = false; } }, { passive: true }));
function setAzCurrent(h) {
  if (h === azCurrent) return;
  azCurrent = h;
  const az = $("az");
  let cur = null;
  az.querySelectorAll("button").forEach(b => { const on = b.dataset.head === h; b.classList.toggle("cur", on); if (on) cur = b; });
  // on a phone the alphabet is wider than the pill, so it slides to keep the current letter in view
  if (cur && az.scrollWidth > az.clientWidth) {
    const left = cur.offsetLeft - (az.clientWidth - cur.offsetWidth) / 2;
    az.scrollTo({ left: Math.max(0, left), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
}
// the heading nearest the top of the list is the current letter
let azFrame = 0;
function updateAz() {
  cancelAnimationFrame(azFrame);
  azFrame = requestAnimationFrame(() => {
    if ($("az").hidden || azGliding) return;
    const bar = document.querySelector(".topbar"), barH = bar && getComputedStyle(bar).position === "sticky" ? bar.offsetHeight : 0;
    const line = Math.max($("list-wrap").getBoundingClientRect().top, barH) + 60;
    let cur = null;
    for (const d of document.querySelectorAll("#list .list-divider")) {
      if (d.getBoundingClientRect().top <= line) cur = d.dataset.head; else break;
    }
    setAzCurrent(cur || (document.querySelector("#list .list-divider") || {}).dataset?.head || null);
  });
}

function appendListChunk() {
  const box = $("list");
  const frag = document.createDocumentFragment();
  listItems.slice(listShown, listShown + LIST_CHUNK).forEach(i => {
    if (listHeads) {
      const h = sortHead(i);
      if (h !== listLastHead) { frag.appendChild(sortDivider(h)); listLastHead = h; }
    }
    frag.appendChild(card(i));
  });
  box.appendChild(frag);
  listShown = Math.min(listItems.length, listShown + LIST_CHUNK);
  $("list-end").textContent = !listItems.length
    ? "No words match these filters."
    : listShown < listItems.length
      ? "Showing " + listShown.toLocaleString() + " of " + listItems.length.toLocaleString() + " · scroll for more"
      : listItems.length.toLocaleString() + (listItems.length === 1 ? " word" : " words");
}

function card(i) {
  const w = WORDS[i];
  const b = document.createElement("button");
  b.type = "button";
  b.className = "card";
  b.dataset.index = i;
  b.setAttribute("aria-pressed", String(state.selected === i || phonePicked === i));
  // The card leads with the language the list is sorted by, in large type, with everything else beneath it:
  //   English: the meaning, then the Korean word and its Hanja, then the romanization
  //   Korean: the Korean word and its Hanja, then the meaning, then the romanization
  //   Chinese / Japanese / Vietnamese: that language's word, then its reading, then the Korean word and the meaning
  // A word that language doesn't have (listed at the end, under "Other") leads with Korean instead.
  // On the right edge, a strip of three blocks (Chinese, Japanese, Vietnamese) is filled for each language that shares the word.
  const m = meaningOf(i);
  const sk = SORTS[state.sort] || SORTS.en;
  const lead = state.matches ? "en" : sk.lang && sk.has && !sk.has(i) ? "ko" : (sk.lang || state.sort);
  b.classList.add("lead-" + lead);
  const koLine = () => { const ko = el("div", "ko", w[HANGUL]); ko.lang = "ko"; ko.appendChild(el("span", "hj", w[HANJA])); return ko; };
  const meaning = cls => withMark(el("div", cls, m.short), m);
  let top, mid, low;
  if (lead === "en") {
    top = meaning("gloss"); mid = koLine(); low = el("div", "roman", KO_ROMAN[i]);
  } else if (lead === "ko") {
    top = koLine(); top.classList.add("lead-line");
    mid = meaning("gloss sub-gloss");
    low = el("div", "roman", KO_ROMAN[i]);
  } else {
    const written = lead === "z" ? (w[ZH_SIMPLIFIED] || zhForm(w)) : lead === "j" ? (w[JP_FORM] || w[HANJA]) : w[VI_WORD];
    top = el("div", "ko lead-line", written);
    top.lang = lead === "z" ? "zh" : lead === "j" ? "ja" : "vi";
    mid = el("div", "roman sort-reading ink-" + lead, lead === "v" ? w[HANJA] : sk.reading(i));
    if (lead === "v") mid.lang = "ko";
    low = el("div", "roman card-also");
    const k = el("span", "", w[HANGUL]); k.lang = "ko";
    low.append(k, document.createTextNode(" · " + m.short));
  }
  const bar = el("div", "share-bar");
  const names = Array.from(w[CAT]).map(c => LANG_NAME[c]);
  bar.title = "Also a word in " + joinList(names);
  bar.appendChild(el("span", "visually-hidden", bar.title));
  ["z", "j", "v"].forEach(c => bar.appendChild(el("i", w[CAT].includes(c) ? "on lang-" + c : "")));
  b.append(top, mid, low, bar);
  b.title = "Double-click to open this word's page";
  b.addEventListener("click", () => state.selected === i ? deselect() : select(i));   // a second click unselects it
  b.addEventListener("mouseenter", () => hoverPreview(i));
  b.addEventListener("mouseleave", () => hoverPreview(-1));
  b.addEventListener("dblclick", () => openWord(i));
  return b;
}

$("list-wrap").addEventListener("scroll", () => {
  const el = $("list-wrap");
  if (listShown < listItems.length && el.scrollTop + el.clientHeight > el.scrollHeight - 400) appendListChunk();
  updateAz();
});
// On phones the list scrolls with the page, so more words load as the page nears its end
window.addEventListener("scroll", () => {
  if (state.view === "list") updateAz();
  if (state.view !== "list" || listShown >= listItems.length) return;
  const end = $("list-end").getBoundingClientRect().top;
  if (end < window.innerHeight + 400) appendListChunk();
}, { passive: true });

// ---------- Detail panel ----------

// Converts numbered pinyin ("xue2 xiao4") to tone marks ("xué xiào")
function pinyinMarks(s) {
  const marks = { a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", "ü": "ǖǘǚǜ" };
  return s.split(" ").map(syl => {
    const m = syl.match(/^([a-zA-Zü:]+)([1-5])$/);
    if (!m) return syl;
    let [, base, tone] = m;
    base = base.replace("u:", "ü").replace("v", "ü");
    if (tone === "5") return base;
    const t = Number(tone) - 1;
    const lower = base.toLowerCase();
    let idx = lower.search(/[ae]/);
    if (idx < 0 && lower.includes("ou")) idx = lower.indexOf("o");
    if (idx < 0) {
      for (let k = lower.length - 1; k >= 0; k--) if ("aeiouü".includes(lower[k])) { idx = k; break; }
    }
    if (idx < 0) return base;
    const ch = lower[idx];
    const marked = marks[ch][t];
    return base.slice(0, idx) + (base[idx] === ch ? marked : marked.toUpperCase()) + base.slice(idx + 1);
  }).join(" ");
}

// A short English gloss for labels: "A promise" -> "promise"
function englishShort(m) {
  const first = m.split(/[;,]/)[0].replace(/\([^)]*\)/g, "").replace(/^(a|an|the|to) /i, "").trim();
  return first || m.replace(/[()]/g, "").trim();
}

// A word's English meaning, from the best source there is:
//  ko    — the Korean dictionaries (Basic Korean Dictionary or kengdic)
//  ja/zh/vi — when the Korean dictionaries have no English, the meaning of the same word in Japanese, Chinese, or Vietnamese
//  chars — otherwise, the meanings of its characters one by one (Unicode Unihan), which only hint at the meaning
// .full is for the word's own page and panel; .short is for labels (≈ marks a borrowed meaning, parentheses mark characters)
const meaningCache = new Map();
function meaningOf(i) {
  if (meaningCache.has(i)) return meaningCache.get(i);
  const w = WORDS[i];
  let m;
  if (w[KO_MEANING].trim()) m = { source: "ko", full: w[KO_MEANING], short: englishShort(w[KO_MEANING]) };
  else {
    const borrowed = [["ja", w[JP_MEANING]], ["zh", w[ZH_MEANING]], ["vi", w[VI_MEANING]]].find(([, x]) => x && x.trim());
    if (borrowed) m = { source: borrowed[0], full: borrowed[1], short: englishShort(borrowed[1]) };
    else {
      const parts = Array.from(w[HANJA]).map(c => (CHAR_MEANING[c] || "?").split(",")[0]);
      m = { source: "chars", full: Array.from(w[HANJA]).map(c => c + " " + (CHAR_MEANING[c] || "?")).join(" · "),
            short: parts.join(" + ") };
    }
  }
  m.guessed = m.source !== "ko";   // borrowed from another language, or pieced together from the characters
  meaningCache.set(i, m);
  return m;
}
// A guessed meaning looks like any other, with a small ≈ after it (hover it for where the meaning came from)
function guessMark(m) {
  const s = el("span", "guess-mark", "≈");
  s.title = m.source === "chars" ? "No English meaning in the dictionaries; these are its characters' meanings"
    : "No English meaning in the Korean dictionaries; this is the " + BORROWED_FROM[m.source] + " meaning";
  return s;
}
// The meaning with its mark, as an element's contents
function withMark(e, m) { if (m.guessed) e.appendChild(guessMark(m)); return e; }
// The meaning as plain text (titles, labels, the overview's pills): the ≈ after it
const meaningText = m => m.short + (m.guessed ? " ≈" : "");
const BORROWED_FROM = { ja: "Japanese", zh: "Chinese", vi: "Vietnamese" };
// One line explaining where a meaning came from, when it isn't from the Korean dictionaries
function meaningNote(m) {
  if (m.source === "ko") return "";
  if (m.source === "chars") return "No English meaning in the Korean dictionaries used here. These are the meanings of its characters one by one, which only hint at what the word means.";
  return "No English meaning in the Korean dictionaries used here. This is what the same word means in " + BORROWED_FROM[m.source] + ", which may differ from the Korean meaning.";
}

// "학교 學校 · school"
function wordLabel(i) {
  const g = meaningText(meaningOf(i));
  return WORDS[i][HANGUL] + " " + WORDS[i][HANJA] + (g ? " · " + g : "");
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function makeLink(href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = text;
  return a;
}

// The intro shown in the side panel when no word is selected. The map's how-to appears only in the map view.
// What each language calls the characters, and how many of the site's words it shares
const CHAR_NAMES = [
  { c: "",  lang: "Korean",     say: "hanja",   word: "한자 漢字" },
  { c: "z", lang: "Chinese",    say: "hànzì",   word: "汉字 漢字" },
  { c: "j", lang: "Japanese",   say: "kanji",   word: "漢字" },
  { c: "v", lang: "Vietnamese", say: "chữ Hán", word: "Hán tự 漢字" }
];

// The example word in the intro, read four ways
const INTRO_EXAMPLE = "가족";

function renderIntro() {
  const panel = $("detail");
  panel.classList.remove("has-word");
  document.body.classList.add("intro-showing");   // the panel shows the title, so the top bar's title steps aside
  panel.innerHTML = "";
  const box = el("div", "intro");
  box.appendChild(el("h2", "intro-title", "The roots beneath Korean words"));
  box.appendChild(el("p", "intro-lead", "More than half of Korean vocabulary is built from Chinese characters. Korean, Chinese, " +
    "Japanese, and Vietnamese were all once written with them, and each has its own name for them:"));

  // The same two characters, four names: 漢字 large, with each language's name for it beside it
  const names = el("div", "char-names");
  const glyph = el("span", "char-glyph", "漢字");
  glyph.lang = "ko";
  glyph.setAttribute("aria-hidden", "true");
  names.appendChild(glyph);
  CHAR_NAMES.forEach(n => {
    const cell = el("div", "char-name");
    cell.append(inked("span", "char-name-lang", n.lang), el("span", "char-name-say", n.say));
    cell.title = n.lang + ": " + n.say + " (" + n.word + ")";
    names.appendChild(cell);
  });
  box.appendChild(names);

  box.appendChild(el("p", "", "Hanja Roots traces " + WORDS.length.toLocaleString() + " Korean words whose characters are also a word in " +
    "Chinese, Japanese, or Vietnamese. For example:"));

  // One word, four languages; clicking it opens the word
  const i = WORDS.findIndex(w => w[HANGUL] === INTRO_EXAMPLE);
  if (i >= 0) {
    const w = WORDS[i];
    // Phones: the example stays put, and each reading is a key that says it aloud (opening the word's page here would
    // drop a newcomer into the deep end). Elsewhere the whole example opens the word in the panel.
    const listen = isPhone();
    const ex = el(listen ? "div" : "button", "intro-example" + (listen ? " ex-listen" : ""));
    if (!listen) ex.type = "button";
    const head = el("span", "ex-head");
    head.append(el("span", "ex-ko", w[HANGUL]), el("span", "ex-sub", w[HANJA] + " · " + meaningText(meaningOf(i))));
    const grid = el("span", "ex-grid");
    [["Korean", KO_ROMAN[i], { lang: "ko", text: w[HANGUL], forms: [w[HANGUL]] }],
     ["Mandarin", w[ZH_PINYIN] && pinyinMarks(w[ZH_PINYIN]).replace(/ /g, ""),
       { lang: "zh", text: w[ZH_SIMPLIFIED] || zhForm(w), forms: [w[ZH_SIMPLIFIED], zhForm(w), w[ZH_PINYIN] && pinyinMarks(w[ZH_PINYIN]).replace(/ /g, "")] }],
     ["Japanese", w[JP_READING] && romajiWithMacrons(JP_ROMAN[i]),
       { lang: "ja", text: w[JP_READING], forms: [w[JP_FORM], w[JP_READING], romajiWithMacrons(JP_ROMAN[i])] }],
     ["Vietnamese", w[VI_WORD], { lang: "vi", text: w[VI_WORD], forms: [w[VI_WORD]] }]].forEach(([lang, say, v]) => {
      if (!say) return;
      const cell = el(listen ? "button" : "span", "ex-cell");
      const sayEl = el("span", "ex-say");
      sayEl.appendChild(el("span", "ex-say-text", say));
      cell.append(inked("span", "ex-lang", lang), sayEl);
      if (listen) {
        cell.type = "button";
        sayEl.insertAdjacentHTML("beforeend", SPEAKER_SVG);
        cell.setAttribute("aria-label", "Hear " + lang + ": " + say);
        introListen(cell, v);
      }
      grid.appendChild(cell);
    });
    ex.append(head, grid);
    if (!listen) {
      ex.setAttribute("aria-label", "See " + w[HANGUL] + ", " + meaningText(meaningOf(i)));
      ex.addEventListener("click", () => selectAndFly(i));
    }
    box.appendChild(ex);
  }

  // (The ? button for the About page is gone for now; About is in the top bar's title menu.)
  if (welcomeOpen) box.appendChild(welcomeActions());
  panel.appendChild(box);
}

// A reading in the intro's example that plays when pressed: a native recording if there is one, else the device's voice
function introListen(b, v) {
  let rec = null;
  findRecording(v.lang, v.forms.filter(Boolean)).then(r => { rec = r; }).catch(() => {});
  b.addEventListener("click", () => {
    const done = () => setPlaying(b, false);
    const speakIt = () => {
      if (!speechSupported || !voiceFor(v.lang)) { b.classList.add("no-voice"); b.title = "No " + SPEECH_LANGS[v.lang].name + " voice on this device yet"; done(); return; }
      setPlaying(b, true);
      speak(v.text, v.lang, null, done);
    };
    if (rec) { setPlaying(b, true); playRecording(rec).then(() => { currentAudio.onended = done; currentAudio.onpause = done; }).catch(speakIt); }
    else speakIt();
  });
}

// ---------- Phone welcome ----------
// Phones have no side panel, so on the first visit in a tab the intro fills the screen before the tour.
let welcomeOpen = false;
function welcomeActions() {
  const row = el("div", "welcome-actions");
  const go = el("button", "welcome-go", "Take the tour"); go.type = "button";
  const skip = el("button", "welcome-skip", "Skip"); skip.type = "button";
  go.addEventListener("click", () => closeWelcome(true));
  skip.addEventListener("click", () => closeWelcome(false));
  row.append(go, skip);
  return row;
}
function onWelcomeKey(e) { if (e.key === "Escape") closeWelcome(false); }
function showWelcome() {
  welcomeOpen = true;
  if (state.selected >= 0) deselect();
  renderIntro();
  const panel = $("detail");
  panel.scrollTop = 0;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Welcome to Hanja Roots");
  document.body.classList.add("welcome");
  document.addEventListener("keydown", onWelcomeKey);
  panel.querySelector(".welcome-go")?.focus({ focusVisible: false });
}
function closeWelcome(tour) {
  if (!welcomeOpen) return;
  welcomeOpen = false;
  document.removeEventListener("keydown", onWelcomeKey);
  const panel = $("detail");
  panel.removeAttribute("role"); panel.removeAttribute("aria-modal"); panel.removeAttribute("aria-label");
  panel.querySelector(".welcome-actions")?.remove();
  document.body.classList.add("welcome-leaving");
  setTimeout(() => {
    document.body.classList.remove("welcome", "welcome-leaving");
    window.scrollTo(0, 0);
    if (tour) setTimeout(showGuide, 150);
  }, 260);
}

const isPhone = () => window.matchMedia("(max-width: 640px)").matches;
let phoneScroll = null;
var phonePicked = -1;   // a random word picked on a phone, shaded in the list
// a window narrowed to phone size while showing the overview goes back to the list
window.matchMedia("(max-width: 640px)").addEventListener("change", e => { if (e.matches && state.view === "map") setView("list"); });   // where the list was on a phone when a word was opened, to come back to the same place
function select(i, keepPanel = false) {
  phonePicked = -1;
  // Phones have no side panel: choosing a word opens its full page instead of a sheet from the bottom
  if (isPhone() && !keepPanel) { phoneScroll = window.scrollY; openWord(i); return; }
  state.selected = i;
  // choosing a word while the side panel is folded away opens it again, so the word's details are in view
  if (!keepPanel && panelCollapsed()) setPanelCollapsed(false);
  clearTimeout(previewTimer); previewShown = -1;
  const w = WORDS[i];

  // If the word isn't in the group being viewed, show all groups
  if (state.group !== null && w[CAT] !== state.group) { state.group = null; renderGroupButtons(); refresh(); }

  renderPanel(i, false);
  renderRail();

  // Keep the list and map in step with the selection
  document.querySelectorAll(".card[aria-pressed='true'], .tl-w[aria-pressed='true']").forEach(c => c.setAttribute("aria-pressed", "false"));
  document.querySelectorAll('.card[data-index="' + i + '"], .tl-w[data-index="' + i + '"]').forEach(c => c.setAttribute("aria-pressed", "true"));
  if (state.view === "map") redrawMap();
}

// Hovering a word (a dot in the overview or a card in the list) shows its details in the side panel, as a preview;
// clicking selects it. Moving off puts back the selected word (or the intro). Only with a mouse, never on touch screens.
const CAN_HOVER = window.matchMedia("(hover: hover) and (pointer: fine)");
let previewTimer = null, previewShown = -1;
function hoverPreview(i) {
  if (!CAN_HOVER.matches || panelCollapsed() || isPhone()) return;   // a narrow window has no side panel to preview in
  clearTimeout(previewTimer);
  if (i >= 0) {
    previewTimer = setTimeout(() => {
      if (i === state.selected) { endPreview(); return; }
      if (i === previewShown) return;
      previewShown = i;
      renderPanel(i, true);
    }, 140);   // a short pause, so sweeping the mouse across many words doesn't flicker the panel
  } else {
    previewTimer = setTimeout(() => { if (!$("detail").matches(":hover")) endPreview(); }, 260);
  }
}
function endPreview() {
  if (previewShown < 0) return;
  previewShown = -1;
  $("detail").classList.remove("previewing");
  if (state.selected >= 0) renderPanel(state.selected, false); else renderIntro();
}
$("detail").addEventListener("mouseleave", () => { if (previewShown >= 0) hoverPreview(-1); });

// The side panel's contents for word i: its meaning, a card per language, and the link to its own page
function renderPanel(i, preview) {
  const w = WORDS[i];
  const panel = $("detail");
  panel.innerHTML = "";
  panel.scrollTop = 0;

  panel.classList.add("has-word");
  panel.classList.toggle("previewing", !!preview);
  document.body.classList.remove("intro-showing");

  // The Korean word above the English heading, so it's clear which word this is before the cards
  const meaning = meaningOf(i);
  const head = el("div", "panel-head");
  const ko = el("p", "panel-ko", w[HANGUL] + " ");
  ko.lang = "ko";
  ko.appendChild(el("span", "hj", w[HANJA]));
  head.appendChild(ko);
  head.appendChild(withMark(el("h2", "panel-en", meaning.short), meaning));
  if (meaning.source !== "ko") head.appendChild(el("p", "panel-note", meaning.source === "chars"
    ? "No English meaning in the Korean dictionaries; these are its characters' meanings."
    : "No English meaning in the Korean dictionaries; this is the " + BORROWED_FROM[meaning.source] + " meaning."));
  panel.appendChild(head);

  langCards(i).forEach(c => panel.appendChild(c));

  // "Trace its roots": a full-width key under the heading, to the word's full page, with its characters on the right
  const open = el("button", "trace-link");
  open.type = "button";
  open.setAttribute("aria-label", "Trace the roots of " + w[HANGUL] + ": open its full breakdown");
  const chars = el("span", "trace-chars", Array.from(w[HANJA]).join(" ") + " →");
  chars.lang = "ko";
  open.append(el("span", "", "Trace its roots"), chars);
  open.addEventListener("click", () => openWord(i));
  head.appendChild(open);

  // where the word came from, when Wiktionary documents it (the timeline's words)
  const origin = originSection(i);
  if (origin) panel.appendChild(origin);
}

// One card per language, all built the same way: used by the side panel and the word page. Each whole card is a play
// button for that language. Languages that don't have the word are greyed out and go at the end, after the ones that do.
// inline: languages without the word keep their place (Chinese, Japanese, Vietnamese, the same order as the strip on
// the word cards) instead of going at the end
function langCards(i, inline = false) {
  const w = WORDS[i], meaning = meaningOf(i), cards = [];
  const missing = [];
  cards.push(soundCard({
    label: "Korean", definition: meaning.source === "ko" ? meaning.full : "",
    variants: [{ lang: "ko", word: w[HANGUL], alt: w[HANJA], reading: KO_ROMAN[i], text: w[HANGUL], forms: [w[HANGUL]] }]
  }));
  if (w[ZH_MEANING]) {
    // Mandarin (mainland China) writes simplified characters; Cantonese (Hong Kong, Macau) keeps traditional ones
    const simp = w[ZH_SIMPLIFIED] && w[ZH_SIMPLIFIED] !== zhForm(w) ? w[ZH_SIMPLIFIED] : "";
    cards.push(dualCard({
      label: "Chinese", definition: w[ZH_MEANING],
      variants: [
        { lang: "zh", name: "Mandarin", word: simp || zhForm(w), wordLang: simp ? "zh-Hans" : "zh-Hant",
          alt: simp ? zhForm(w) : "", altLang: "zh-Hant", altTitle: "Traditional form (Taiwan, Hong Kong)", reading: pinyinMarks(w[ZH_PINYIN]),
          text: w[ZH_SIMPLIFIED] || zhForm(w), forms: [w[ZH_SIMPLIFIED], zhForm(w), pinyinMarks(w[ZH_PINYIN]).replace(/ /g, "")] },
        { lang: "yue", name: "Cantonese", word: zhForm(w), reading: w[YUE] || "",
          text: zhForm(w), forms: w[YUE] ? [zhForm(w), w[YUE].replace(/ /g, "")] : [], unavailable: !w[YUE] && "No Cantonese reading found for this word" }
      ]
    }));
  } else (inline ? cards : missing).push(missingCard("Chinese", "Not a word in Chinese", inline));
  if (w[JP_MEANING]) cards.push(soundCard({
    label: "Japanese", definition: w[JP_MEANING],
    variants: [{ lang: "ja", word: w[JP_FORM] || w[HANJA], reading: romajiWithMacrons(JP_ROMAN[i]), text: w[JP_READING],
                 forms: [w[JP_FORM], w[HANJA], w[JP_READING], romajiWithMacrons(JP_ROMAN[i])] }]
  })); else (inline ? cards : missing).push(missingCard("Japanese", "Not a word in Japanese", inline));
  if (w[VI_WORD]) cards.push(soundCard({
    label: "Vietnamese", definition: w[VI_MEANING],
    variants: [{ lang: "vi", word: w[VI_WORD], reading: "", text: w[VI_WORD], forms: [w[VI_WORD]] }]
  })); else (inline ? cards : missing).push(missingCard("Vietnamese", "Not a word in Vietnamese", inline));
  return cards.concat(missing);
}

// ---------- Side panel cards ----------
// A language card in the side panel: the whole card plays the word in that language. It plays a native speaker's
// recording when Wikimedia Commons has one, otherwise the device's voice. The speaker icon fills in while playing.
const SPEAKER_SVG = '<svg class="speaker" viewBox="0 0 32 24" aria-hidden="true"><path class="cone" d="M3 8h5l7-5v18l-7-5H3z"/>' +
  '<path class="wave" d="M20 8.5c1.6 1.8 1.6 5.2 0 7"/><path class="wave" d="M24 5c3.2 3.6 3.2 10.4 0 14"/></svg>';
let playingCard = null;
function setPlaying(card, on) {
  if (on && playingCard && playingCard !== card) playingCard.classList.remove("is-playing");
  card.classList.toggle("is-playing", on);
  playingCard = on ? card : (playingCard === card ? null : playingCard);
}
// o: label, definition, variants (one per pronunciation; Chinese has Mandarin and Cantonese), remember (a key
// to remember which variant was last chosen, across words). Every card has the same parts in the same order:
// label (with the switch when there's more than one pronunciation), word, reading, meaning, speaker.
const chosenVariant = {};
function soundCard(o) {
  const card = el("div", "lang-card");
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  const labelRow = el("div", "lang-label-row");
  labelRow.appendChild(inked("span", "lang-label", o.label));
  card.appendChild(labelRow);
  const wordEl = el("div", "lang-word"), readingEl = el("div", "lang-reading");
  card.append(wordEl, readingEl);
  if (o.definition) card.appendChild(el("div", "lang-def", o.definition));
  const status = el("div", "lang-status");
  card.appendChild(status);
  card.insertAdjacentHTML("beforeend", SPEAKER_SVG);

  let current = 0;
  if (o.remember && chosenVariant[o.remember] !== undefined && !o.variants[chosenVariant[o.remember]].unavailable) current = chosenVariant[o.remember];
  const recordings = o.variants.map(() => null);
  o.variants.forEach((v, k) => {
    if (!v.forms.length) return;
    findRecording(v.lang, v.forms.filter(Boolean)).then(rec => { recordings[k] = rec; if (k === current) show(); }).catch(() => {});
  });

  // The switch between pronunciations (Chinese: Mandarin | Cantonese)
  let switchButtons = [];
  if (o.variants.length > 1) {
    const sw = el("div", "variant-switch");
    sw.setAttribute("role", "radiogroup");
    sw.setAttribute("aria-label", o.label + " pronunciation");
    switchButtons = o.variants.map((v, k) => {
      const b = el("button", "", v.name);
      b.type = "button";
      b.setAttribute("role", "radio");
      if (v.unavailable) { b.disabled = true; b.title = v.unavailable; }
      b.addEventListener("click", e => {
        e.stopPropagation();   // switching doesn't play; tapping the card does
        current = k;
        if (o.remember) chosenVariant[o.remember] = k;
        status.classList.remove("error");
        show();
      });
      b.addEventListener("keydown", e => e.stopPropagation());
      sw.appendChild(b);
      return b;
    });
    card.appendChild(sw);   // sits in the card's top right corner
  }

  function show() {
    const v = o.variants[current];
    wordEl.textContent = v.word;
    wordEl.lang = v.wordLang || FONT_LANG[v.lang] || "";
    if (v.alt) {
      const a = el("span", "lang-alt", " " + v.alt);
      a.lang = v.altLang || wordEl.lang;
      if (v.altTitle) a.title = v.altTitle;
      wordEl.appendChild(a);
    }
    readingEl.textContent = v.reading;
    readingEl.hidden = !v.reading;
    switchButtons.forEach((b, k) => b.setAttribute("aria-checked", String(k === current)));
    const rec = recordings[current];
    if (!status.classList.contains("error")) status.textContent = rec ? "Native speaker recording by " + rec.speaker : "";
    card.setAttribute("aria-label", o.label + (v.name ? " (" + v.name + ")" : "") + ": " + v.word + ". Play pronunciation");
    card.dataset.lang = v.lang;
  }
  show();

  function play() {
    const v = o.variants[current];
    const done = () => setPlaying(card, false);
    status.classList.remove("error");
    const rec = recordings[current];
    if (rec) {
      setPlaying(card, true);
      playRecording(rec).then(() => { currentAudio.onended = done; currentAudio.onpause = done; }).catch(() => speakIt());
    } else speakIt();
    function speakIt() {
      if (!speechSupported || !voiceFor(v.lang)) {
        status.textContent = "No " + SPEECH_LANGS[v.lang].name + " voice on this device yet. See About for how to add one.";
        status.classList.add("error");
        done();
        return;
      }
      setPlaying(card, true);
      speak(v.text, v.lang, null, done);
    }
  }
  card.addEventListener("click", play);
  card.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(); } });
  return card;
}
// A card for a language with two spoken forms (Chinese: Mandarin and Cantonese), shown together rather than behind a
// switch: one row each, with its own word, reading, and speaker. Mandarin writes the simplified form, Cantonese the
// traditional one. Each row is its own play button; the meaning sits underneath, shared.
function dualCard(o) {
  const card = el("div", "lang-card dual");
  card.dataset.lang = "zh";
  const labelRow = el("div", "lang-label-row");
  labelRow.appendChild(inked("span", "lang-label", o.label));
  card.appendChild(labelRow);
  o.variants.forEach(v => {
    const row = el("div", "dual-row");
    const text = el("div", "dual-text");
    // the variety (Mandarin, Cantonese) is a small note after the reading, not a second heading under "Chinese"
    const wordEl = el("div", "lang-word", v.word);
    wordEl.lang = v.wordLang || FONT_LANG[v.lang] || "";
    text.appendChild(wordEl);
    const status = el("div", "lang-status");
    row.appendChild(text);
    if (v.unavailable) {
      row.classList.add("unavailable");
      text.appendChild(el("div", "lang-status", v.name + ": " + v.unavailable));
      card.appendChild(row);
      return;
    }
    const rd = el("div", "lang-reading", v.reading || "");
    rd.appendChild(el("span", "variety", v.name));
    text.appendChild(rd);
    text.appendChild(status);
    row.insertAdjacentHTML("beforeend", SPEAKER_SVG);
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-label", o.label + " (" + v.name + "): " + v.word + ". Play pronunciation");
    let rec = null;
    findRecording(v.lang, v.forms.filter(Boolean)).then(r => { rec = r; if (r && !status.classList.contains("error")) status.textContent = "Native speaker recording by " + r.speaker; }).catch(() => {});
    const play = () => {
      const done = () => setPlaying(row, false);
      status.classList.remove("error");
      const speakIt = () => {
        if (!speechSupported || !voiceFor(v.lang)) {
          status.textContent = "No " + SPEECH_LANGS[v.lang].name + " voice on this device yet. See About for how to add one.";
          status.classList.add("error");
          done();
          return;
        }
        setPlaying(row, true);
        speak(v.text, v.lang, null, done);
      };
      if (rec) {
        setPlaying(row, true);
        playRecording(rec).then(() => { currentAudio.onended = done; currentAudio.onpause = done; }).catch(() => speakIt());
      } else speakIt();
    };
    row.addEventListener("click", play);
    row.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(); } });
    card.appendChild(row);
  });
  if (o.definition) card.appendChild(el("div", "lang-def", o.definition));
  return card;
}

function missingCard(lang, text, named = false) {
  const card = el("div", "lang-card missing" + (named ? " in-place" : ""));
  const def = el("div", "lang-def");
  if (named) def.append(el("b", "", lang), document.createTextNode(" · " + text.charAt(0).toLowerCase() + text.slice(1)));
  else def.textContent = text;   // "Not a word in Japanese" says it all
  card.appendChild(def);
  return card;
}

// The Korean, Chinese, Japanese, and Vietnamese sections for a word, used by the side panel and the word page
function appendLangSections(box, i) {
  const w = WORDS[i];
  const meaning = meaningOf(i);
  box.appendChild(langSection("Korean", w[HANGUL] + " " + w[HANJA], KO_ROMAN[i],
    meaning.source === "ko" ? meaning.full
      : meaning.source === "chars" ? "Its characters: " + meaning.full + "."
      : "In " + BORROWED_FROM[meaning.source] + ": " + meaning.full,
    meaning.source !== "ko" ? meaningNote(meaning)
      : w[KO_SOURCE].includes("k") ? "From the Basic Korean Dictionary." : "From kengdic only, a community dictionary.",
    [{ text: w[HANGUL], lang: "ko", forms: [w[HANGUL]] }]));

  box.appendChild(w[ZH_MEANING]
    ? langSection("Chinese",
        zhForm(w) + (w[ZH_SIMPLIFIED] && w[ZH_SIMPLIFIED] !== zhForm(w) ? " · simplified " + w[ZH_SIMPLIFIED] : ""),
        "Mandarin " + pinyinMarks(w[ZH_PINYIN]) + (w[YUE] ? " · Cantonese " + w[YUE] : ""), w[ZH_MEANING],
        w[ZH_FORM] ? "Chinese writes " + w[HANJA] + " with a different form of the same character" + (Array.from(w[HANJA]).filter((c, k) => c !== Array.from(w[ZH_FORM])[k]).length > 1 ? "s" : "") + ": " + w[ZH_FORM] + "." : "",
        [{ text: w[ZH_SIMPLIFIED] || zhForm(w), lang: "zh", label: "Mandarin",
           forms: [w[ZH_SIMPLIFIED], zhForm(w), pinyinMarks(w[ZH_PINYIN]).replace(/ /g, "")] },
         { text: w[YUE] ? zhForm(w) : "", lang: "yue", label: "Cantonese",
           forms: w[YUE] ? [zhForm(w), w[YUE].replace(/ /g, "")] : [] }])
    : missingSection("Chinese", "Not a word in the Chinese dictionary used here (CC-CEDICT)."));

  box.appendChild(w[JP_MEANING]
    ? langSection("Japanese", w[JP_FORM], w[JP_READING] + " · " + JP_ROMAN[i], w[JP_MEANING],
        w[JP_FORM] !== w[HANJA] ? "Japan writes some of these characters in a simpler modern form." : "",
        [{ text: w[JP_READING], lang: "ja", forms: [w[JP_FORM], w[JP_READING], romajiWithMacrons(JP_ROMAN[i])] }])
    : missingSection("Japanese", "Not a word in the Japanese dictionary used here (JMdict)."));

  if (w[VI_MEANING]) {
    const vi = langSection("Vietnamese", w[VI_WORD], "", w[VI_MEANING], "Matched by its Sino-Vietnamese reading.",
      [{ text: w[VI_WORD], lang: "vi", forms: [w[VI_WORD]] }]);
    box.appendChild(vi);
    checkVietnamese(i, vi);
  } else {
    box.appendChild(missingSection("Vietnamese", "No Vietnamese word with this reading was found in the dictionary used here."));
  }
}

function deselect() {
  state.selected = -1;
  clearTimeout(previewTimer); previewShown = -1; $("detail").classList.remove("previewing");
  document.querySelectorAll(".card[aria-pressed='true'], .tl-w[aria-pressed='true']").forEach(c => c.setAttribute("aria-pressed", "false"));
  renderIntro();
  renderRail();
  if (state.view === "map") redrawMap();
}

// ---------- Phones: the word sheet ----------
// On phones a selected word's panel slides up from the bottom (style.css). A tap on the dimmed page behind it, Escape, or
// pulling the sheet down from its top closes it.
const sheetIsOpen = () => window.matchMedia("(max-width: 640px)").matches && $("detail").classList.contains("has-word");
$("sheet-backdrop").addEventListener("click", () => deselect());
// A click on empty space beside the words (in the list, around the overview's blocks, or the filter row's blank
// stretches) clears the selected word, and the side panel goes back to the intro. Clicks on a card, a dot, or any
// button, link, or field keep it. (The overview's dots handle their own clicks.)
$("view").addEventListener("click", e => {
  if (state.selected < 0 || onSubpage) return;
  if (e.target.closest(".card, canvas, button, a, input, select, label, [role='button'], #suggestions, .mb-out, .char-chip")) return;
  const sel = window.getSelection && window.getSelection();
  if (sel && !sel.isCollapsed) return;
  deselect();
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && sheetIsOpen() && !onSubpage) deselect(); });
(() => {
  const sheet = $("detail");
  let startY = null, dy = 0;
  sheet.addEventListener("touchstart", e => {
    if (!sheetIsOpen() || sheet.scrollTop > 0) { startY = null; return; }
    startY = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  sheet.addEventListener("touchmove", e => {
    if (startY === null) return;
    dy = Math.max(0, e.touches[0].clientY - startY);
    if (dy > 0) { sheet.style.transition = "none"; sheet.style.transform = "translateY(" + dy + "px)"; }
  }, { passive: true });
  sheet.addEventListener("touchend", () => {
    if (startY === null) return;
    startY = null;
    sheet.style.transition = "transform 0.2s ease";
    if (dy > 90) { sheet.style.transform = "translateY(100%)"; setTimeout(() => { sheet.style.transform = ""; sheet.style.transition = ""; deselect(); }, 200); }
    else { sheet.style.transform = ""; setTimeout(() => { sheet.style.transition = ""; }, 200); }
  });
})();

// Language names are written in their language's ink colour (Chinese, Mandarin, and Cantonese all in the Chinese colour)
const INK = { Chinese: "z", Mandarin: "z", Cantonese: "z", Japanese: "j", Vietnamese: "v" };
function inked(tag, cls, name) { const e = el(tag, cls, name); if (INK[name]) e.classList.add("ink-" + INK[name]); return e; }

// The language tag for each language's text, so its characters use that language's font (see :lang in style.css)
const FONT_LANG = { ko: "ko", zh: "zh-Hant", yue: "zh-Hant", ja: "ja", vi: "vi", Korean: "ko", Chinese: "zh-Hant", Japanese: "ja", Vietnamese: "vi" };

function langSection(lang, word, reading, meaning, note, say) {
  const sec = el("section", "lang");
  sec.appendChild(inked("h3", "", lang));
  const wordEl = el("div", "word", word);
  wordEl.lang = FONT_LANG[lang] || "";
  sec.appendChild(wordEl);
  if (reading) sec.appendChild(el("div", "reading", reading));
  sec.appendChild(el("p", "meaning", meaning));
  say.forEach(x => { if (x.text) sec.appendChild(speakButton(x.text, x.lang, x.label, x.forms)); });
  if (note) sec.appendChild(el("small", "note", note));
  return sec;
}

function missingSection(lang, text) {
  const sec = el("section", "lang missing");
  sec.appendChild(el("h3", "", lang));
  sec.appendChild(el("span", "missing-text", text));
  return sec;
}

// Vietnamese words are matched by sound, so check Wiktionary live to see which
// characters it lists for the Vietnamese word, and say if they differ.
const viCheckCache = {};
async function checkVietnamese(i, section) {
  const w = WORDS[i];
  const status = el("small", "note", "Checking Wiktionary…");
  section.appendChild(status);
  try {
    if (!(w[VI_WORD] in viCheckCache)) {
      const url = "https://en.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&prop=text&redirects=1&origin=*&page=" +
        encodeURIComponent(w[VI_WORD]);
      const json = await fetch(url).then(r => r.json());
      let han = [];
      if (!json.error) {
        const doc = new DOMParser().parseFromString(json.parse.text, "text/html");
        doc.querySelectorAll("style").forEach(s => s.remove());
        const text = doc.body.textContent;
        const start = text.indexOf("Vietnamese");
        const part = start >= 0 ? text.slice(start, start + 4000) : "";
        han = Array.from(new Set(part.match(/[一-鿿㐀-䶿]{2,}/g) || []));
      }
      viCheckCache[w[VI_WORD]] = han;
    }
    if (state.selected !== i) return;
    const han = viCheckCache[w[VI_WORD]];
    const forms = [w[HANJA], w[JP_FORM], w[ZH_SIMPLIFIED], w[ZH_FORM]].filter(Boolean);
    status.textContent = "";
    if (han.some(h => forms.includes(h))) {
      status.appendChild(document.createTextNode("Wiktionary confirms it's written " + w[HANJA] + ". "));
    } else if (han.length) {
      status.appendChild(document.createTextNode("Wiktionary writes this word " + han.slice(0, 3).join(", ") +
        ", so it may be a different word that sounds the same, or a variant spelling. "));
    } else {
      status.appendChild(document.createTextNode("Wiktionary doesn't list characters for this word. "));
    }
    status.appendChild(makeLink("https://en.wiktionary.org/wiki/" + encodeURIComponent(w[VI_WORD]), "See it on Wiktionary"));
  } catch (e) {
    if (state.selected === i) status.textContent = "Couldn't reach Wiktionary to check this match.";
  }
}

// ---------- Search ----------

// Words matching a search in any of the languages, in romanized spelling, or in English.
// Exact matches come first, then words that start with the search, then others; everyday words first in each.
function findMatches(q) {
  const isHangul = /[가-힣]/.test(q);
  const isKana = /[぀-ヿ]/.test(q);
  const isHan = /[一-鿿]/.test(q);
  const lower = q.toLowerCase();
  const loose = looseRoman(q);
  const pin = plainPinyin(q);
  const viKey = plainVietnamese(q);
  const hasViMarks = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(q);
  const wordRe = new RegExp("\\b" + lower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const kana = toHiragana(q);
  const ranked = [[], [], []];

  WORDS.forEach((w, i) => {
    let rank = -1;
    const test = (value, key) => {
      if (!value) return;
      if (value === key) rank = 0;
      else if (value.startsWith(key)) rank = rank < 0 || rank > 1 ? 1 : rank;
      else if (value.includes(key)) rank = rank < 0 ? 2 : rank;
    };
    if (isHangul) test(w[HANGUL], q);
    else if (isKana) test(KEY_JP_KANA[i], kana);
    else if (isHan) { test(w[HANJA], q); test(w[JP_FORM], q); test(w[ZH_SIMPLIFIED], q); test(w[ZH_FORM], q); }
    else if (hasViMarks) {
      if (w[VI_WORD] && w[VI_WORD].toLowerCase() === lower) rank = 0;
      else if (w[VI_WORD] && w[VI_WORD].toLowerCase().startsWith(lower)) rank = 1;
    } else {
      [[KEY_KO[i], loose], [KEY_JP[i], loose], [KEY_ZH[i], pin], [KEY_VI[i], viKey], [KEY_YUE[i], pin]].forEach(([value, key]) => {
        if (!key || key.length < 2 || !value) return;
        if (value === key) rank = 0;
        else if (value.startsWith(key) && key.length >= 3 && rank !== 0) rank = 1;
      });
      if (rank < 0) {
        const meanings = [w[KO_MEANING], w[ZH_MEANING], w[JP_MEANING], w[VI_MEANING]].map(m => m.toLowerCase());
        if (meanings[0] === lower || englishShort(meanings[0]).toLowerCase() === lower) rank = 0;
        else if (meanings.some(m => wordRe.test(m))) rank = 2;
      }
    }
    if (rank >= 0) ranked[rank].push(i);
  });

  const byLevel = (a, b) => (LEVEL_ORDER[WORDS[a][LEVEL]] ?? 3) - (LEVEL_ORDER[WORDS[b][LEVEL]] ?? 3);
  return { list: ranked.flatMap(r => r.sort(byLevel)), exact: ranked[0].length };
}

// Runs a search: highlights matches in the map, filters the list, and shows suggestions.
// pick = select the best match right away (for example after pressing Enter)
function runSearch(q, pick) {
  q = q.trim();
  state.query = q;
  if (!q) {
    state.matches = null;
    state.matchSet = null;
    hideSuggestions();
    refresh();
    return;
  }
  const { list, exact } = findMatches(q);
  state.matches = list;
  state.matchSet = new Set(list);
  refresh();
  if (pick || exact === 1) {
    hideSuggestions();
    if (list.length) selectAndFly(list[0]);
  } else {
    showSuggestions(list, q);
  }
}

let suggestionIndex = -1;

function showSuggestions(list, q) {
  const box = $("suggestions");
  box.innerHTML = "";
  suggestionIndex = -1;
  if (!list.length) {
    box.appendChild(el("div", "more", "No words match “" + q + "”. Try another spelling or an English word."));
  } else {
    list.slice(0, 8).forEach((i, n) => {
      const b = el("button", "", wordLabel(i));
      b.type = "button";
      b.setAttribute("role", "option");
      b.addEventListener("mousedown", e => e.preventDefault());   // keep focus in the search box
      b.addEventListener("click", () => { hideSuggestions(); selectAndFly(i); });
      box.appendChild(b);
    });
    if (list.length > 8) {
      box.appendChild(el("div", "more", list.length.toLocaleString() + " matches · all are highlighted in the map and shown in the list"));
    }
  }
  box.hidden = false;
  $("search").setAttribute("aria-expanded", "true");
}

function hideSuggestions() {
  $("suggestions").hidden = true;
  $("search").setAttribute("aria-expanded", "false");
}

let searchTimer = null;
$("search").addEventListener("input", e => {
  delete e.target.dataset.random;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(e.target.value, false), 200);
});
$("search").addEventListener("keydown", e => {
  const options = Array.from($("suggestions").querySelectorAll("button"));
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if ($("suggestions").hidden || !options.length) return;
    e.preventDefault();
    suggestionIndex = (suggestionIndex + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    options.forEach((o, n) => o.setAttribute("aria-selected", String(n === suggestionIndex)));
  } else if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(searchTimer);
    if (suggestionIndex >= 0 && options[suggestionIndex]) options[suggestionIndex].click();
    else runSearch(e.target.value, true);
  } else if (e.key === "Escape") {
    hideSuggestions();
  }
});
$("search").addEventListener("blur", () => setTimeout(hideSuggestions, 150));
$("search").addEventListener("focus", () => { if (state.matches && state.query) showSuggestions(state.matches, state.query); });

// ---------- Other controls ----------

$("everyday").addEventListener("click", e => {
  state.everyday = !state.everyday;
  e.currentTarget.setAttribute("aria-checked", String(state.everyday));
  refresh();
});
// Random word: like a slot machine, English meanings flicker through the search box, slowing down, and land on a
// random word, which is then selected; the list scrolls to its card, the map moves to it. The landed word sits in the
// search box as a label (it isn't searched); clicking into the box clears it so you can type straight away.
let rolling = false;
$("random").addEventListener("click", () => {
  if (rolling) return;
  if (state.query) { $("search").value = ""; runSearch(""); }   // roll from all the words shown, not a search
  const pool = visibleWords();
  const from = pool.length ? pool : WORDS.map((_, i) => i);
  const pick = () => from[Math.floor(Math.random() * from.length)];
  const i = pick();
  const box = $("search"), dice = $("random");
  const land = () => {
    rolling = false;
    box.classList.remove("rolling");
    dice.classList.remove("rolling");
    box.value = meaningOf(i).short;
    box.dataset.random = "1";
    // Phones: the list glides to the word and shades it, rather than opening its page; tapping it then opens it
    if (isPhone()) { pickOnPhone(i); return; }
    selectAndFly(i);
    if (state.view === "list") revealInList(i);
  };
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { land(); return; }
  rolling = true;
  box.classList.add("rolling");
  dice.classList.remove("rolling"); void dice.offsetWidth; dice.classList.add("rolling");
  const delays = [40, 40, 45, 50, 55, 60, 70, 80, 95, 110, 130, 160];   // speeding past, then slowing down
  let k = 0;
  const step = () => {
    if (k >= delays.length) { land(); return; }
    box.value = meaningOf(pick()).short;
    setTimeout(step, delays[k++]);
  };
  step();
});
// The random word picked on a phone: shaded in the list until another word is picked or opened (phonePicked, near select)
function pickOnPhone(i) {
  if (state.view !== "list") setView("list");
  phonePicked = i;
  document.querySelectorAll(".card[aria-pressed='true']").forEach(c => c.setAttribute("aria-pressed", "false"));
  const pos = listItems.indexOf(i);
  if (pos < 0) return;
  while (listShown <= pos) appendListChunk();
  const c = document.querySelector('.card[data-index="' + i + '"]');
  if (!c) return;
  c.setAttribute("aria-pressed", "true");
  // Off-screen cards are only estimated until they're drawn, so jump to just short of the word, then glide the rest of
  // the way, and once the scroll settles check it's centred (the estimates can shift it on the way)
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const centre = how => c.scrollIntoView({ block: "center", behavior: how });
  centre("auto");
  requestAnimationFrame(() => {
    centre("auto");
    if (!reduce) {
      const dir = Math.random() < 0.5 ? -1 : 1;
      window.scrollBy(0, dir * window.innerHeight * 0.9);
      requestAnimationFrame(() => centre("smooth"));
    }
    let settle;
    const done = () => {
      clearTimeout(settle);
      settle = setTimeout(() => {
        window.removeEventListener("scroll", done);
        // nudge it into the middle until the cards around it are drawn and it stays put
        let tries = 0;
        const fix = () => {
          const r = c.getBoundingClientRect();
          if (Math.abs(r.top + r.height / 2 - window.innerHeight / 2) > 30 && tries++ < 8) { centre("auto"); requestAnimationFrame(fix); return; }
          c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash");
        };
        fix();
      }, 140);
    };
    window.addEventListener("scroll", done);
    done();
  });
}
// A landed random word clears as soon as you click or tab into the search box
function clearRandomLabel() {
  const box = $("search");
  if (box.dataset.random) { box.value = ""; delete box.dataset.random; }
}
$("search").addEventListener("pointerdown", clearRandomLabel);
$("search").addEventListener("focus", clearRandomLabel);

// Scrolls the list to a word's card, loading more of the list first if the card isn't there yet
function revealInList(i) {
  const pos = listItems.indexOf(i);
  if (pos < 0) return;
  while (listShown <= pos) appendListChunk();
  const c = document.querySelector('.card[data-index="' + i + '"]');
  if (!c) return;
  const wrap = $("list-wrap");
  if (wrap.scrollHeight <= wrap.clientHeight + 1) {   // phones: the page scrolls, not the list
    // just under the pinned top bar, so the word sheet that opens over the bottom doesn't hide it
    const bar = document.querySelector(".topbar").getBoundingClientRect().height;
    window.scrollTo({ top: Math.max(0, c.getBoundingClientRect().top + window.scrollY - bar - 12) });
    c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash");
    return;
  }
  const top = c.getBoundingClientRect().top - wrap.getBoundingClientRect().top + wrap.scrollTop;
  const target = Math.max(0, top - wrap.clientHeight / 2 + c.offsetHeight / 2);
  // Glide for short distances; jump straight there for long ones (a long glide would load the whole list on the way)
  wrap.scrollTo({ top: target, behavior: Math.abs(target - wrap.scrollTop) > wrap.clientHeight * 3 ? "auto" : "smooth" });
  // A brief flash, so it's easy to see where the list landed
  c.classList.remove("flash");
  void c.offsetWidth;
  c.classList.add("flash");
}
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));

$("about-open").addEventListener("click", () => openAbout());
$("page-about").addEventListener("click", () => { if (location.hash === "#about") window.scrollTo({ top: 0, behavior: "smooth" }); else openAbout(); });   // on word pages, About sits beside the title

// The title in the top bar resets the gallery to how it looks on arrival: no search, no filters,
// Everyday off, no word selected, the summary view
function resetGallery() {
  $("search").value = "";
  delete $("search").dataset.random;
  state.query = ""; state.matches = null; state.matchSet = null;
  hideSuggestions();
  state.group = null;
  state.char = null; renderCharChip();
  renderGroupButtons();
  state.everyday = false;
  $("everyday").setAttribute("aria-checked", "false");
  state.selected = -1;
  document.querySelectorAll(".card[aria-pressed='true']").forEach(c => c.setAttribute("aria-pressed", "false"));
  $("detail").classList.remove("has-word");
  setView("list");   // back to the landing view; also redraws the list and the intro
  $("list-wrap").scrollTop = 0;
  $("detail").scrollTop = 0;
  window.scrollTo(0, 0);
}
$("home").addEventListener("click", resetGallery);
// Contents links on the About page scroll to their section (the address bar's # is used for routing, so no plain anchors)
document.querySelectorAll("[data-jump]").forEach(a => a.addEventListener("click", e => {
  e.preventDefault();
  $(a.dataset.jump).scrollIntoView({ behavior: "smooth", block: "start" });
}));

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.view === "map") relayoutMap(); }, 150);
});

// ---------- Sound history ----------
// Explains, for one character, the regular sound changes that separate the languages, starting from its
// Tang-era reading (TANG, from characters.js). Only rules that the readings actually show are mentioned.

// Final and initial consonants of a Hangul syllable, romanized
function koParts(syl) {
  const code = syl ? syl.charCodeAt(0) - 0xAC00 : -1;
  if (code < 0 || code > 11171) return null;
  const f = code % 28, ini = Math.floor(code / 588);
  const FINAL = { 1: "k", 8: "l", 16: "m", 17: "p", 4: "n", 21: "ng" };
  const INITIAL = { 0: "g", 1: "kk", 15: "k", 18: "h" };
  return { final: FINAL[f] || "", initial: INITIAL[ini] || "", roman: romanizeKorean(syl) };
}

const plain = s => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[0-9*]/g, "").toLowerCase();
const joinList = a => a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + ", and " + a[a.length - 1];

function soundNotes(c, koSyl, vi, yue, zh) {
  const notes = [];
  const tang = plain(TANG[c]);
  if (!tang) return notes;
  const ko = koParts(koSyl);
  const v = plain(vi), y = plain(yue), z = plain(zh);
  const end = (tang.match(/(p|t|k|m)$/) || [])[1];
  const VI_END = { p: /p$/, t: /t$/, k: /(c|ch)$/, m: /m$/ };

  if (end && "ptk".includes(end)) {
    const kept = [], examples = [];
    if (ko && ko.final === end) { kept.push("Korean"); examples.push(ko.roman); }
    if (y && y.endsWith(end)) { kept.push("Cantonese"); examples.push(y); }
    if (v && VI_END[end].test(v)) { kept.push("Vietnamese"); examples.push(vi); }
    notes.push("The Tang-era reading ends in a short, clipped -" + end + "." +
      (kept.length ? " " + joinList(kept) + (kept.length > 1 ? " keep" : " keeps") + " it (" + examples.join(", ") + ")." : ""));
    if (end === "t" && ko && ko.final === "l") notes.push("Korean regularly turned this -t into -l: " + ko.roman + ". The same change gives " +
      joinList([["日", "il"], ["月", "wol"], ["八", "pal"], ["一", "il"]].filter(([ch]) => ch !== c).slice(0, 3).map(([ch, r]) => ch + " " + r)) + ".");
    if (z && !/[ptk]$/.test(z)) notes.push("Mandarin lost these endings entirely, which is a big reason it often sounds the least like the others: " + pinyinMarks(zh) + ".");
    notes.push(end === "p"
      ? "Japanese can't end a syllable in -p, so it became a vowel and later merged into a long vowel (十: Tang zhip, Japanese jū)."
      : "Japanese can't end a syllable in -" + end + ", so it usually adds a vowel: " +
        (end === "k" ? "-ku or -ki (" + (c === "學" ? "國: koku" : "學: gaku") + ")." : "-tsu or -chi (" + (c === "日" ? "八: hachi" : "日: nichi, jitsu") + ")."));
  } else if (end === "m") {
    const kept = [], examples = [];
    if (ko && ko.final === "m") { kept.push("Korean"); examples.push(ko.roman); }
    if (y && y.endsWith("m")) { kept.push("Cantonese"); examples.push(y); }
    if (v && v.endsWith("m")) { kept.push("Vietnamese"); examples.push(vi); }
    notes.push("The Tang-era reading ends in -m." + (kept.length ? " " + joinList(kept) + (kept.length > 1 ? " keep" : " keeps") + " it (" + examples.join(", ") + ")." : ""));
    if (z && z.endsWith("n")) notes.push("Mandarin and Japanese merged this -m into -n: Mandarin " + pinyinMarks(zh) + ".");
  }

  if (z && /^[jqx]/.test(z) && ko && ["g", "k", "kk", "h"].includes(ko.initial)) {
    notes.push("Mandarin's j, q, and x sounds grew out of older g, k, and h sounds before i and ü. Korean keeps the older sound (" + ko.roman + ")" +
      (y && /^[gkh]/.test(y) ? ", and so does Cantonese (" + y + ")." : "."));
  }
  return notes;
}

// ---------- Word pages ----------
// Each word has its own page at #word/<hangul>_<hanja>, so it can be bookmarked or shared,
// and the browser's back button returns to the gallery as it was left.

let pageIndex = -1;        // word shown on its own page, or -1
let onSubpage = false;     // a word page or the About page is showing, instead of the gallery
let lastWord = -1;         // the last word page seen, to keep it selected back in the gallery
let listScroll = 0;
let galleryDirty = false;   // the group was changed from a word page, so redraw on return

function wordHash(i) { return "#word/" + encodeURIComponent(WORDS[i][HANGUL] + "_" + WORDS[i][HANJA]); }

function wordFromHash() {
  const m = location.hash.match(/^#word\/(.+)$/);
  if (!m) return -1;
  const [h, hj] = decodeURIComponent(m[1]).split("_");
  return WORDS.findIndex(w => w[HANGUL] === h && w[HANJA] === hj);
}

// history.state.depth counts the word pages opened since leaving the gallery,
// so Back can return straight to the gallery, while the browser's back button steps back one page
function openSubpage(hash) {
  if (location.hash === hash) return;
  let depth = 1;
  if (!onSubpage) listScroll = $("list-wrap").scrollTop;
  else depth = ((history.state && history.state.depth) || 0) + 1;
  history.pushState({ depth }, "", hash);
  route();
}
function openWord(i) { openSubpage(wordHash(i)); }
function openAbout() { openSubpage("#about"); }

function backToGallery() {
  const depth = (history.state && history.state.depth) || 0;
  if (depth > 0) history.go(-depth);   // route() runs on popstate
  else { history.replaceState(null, "", location.pathname + location.search); route(); }
}

// Shows the gallery, a word page (#word/...), or the About page (#about), depending on the address
function route() {
  const i = wordFromHash();
  const about = location.hash === "#about";
  const sub = i >= 0 || about;
  document.body.classList.toggle("on-subpage", sub);
  $("word-page").hidden = !sub;
  $("word-content").hidden = !(i >= 0);
  $("about-content").hidden = !about;
  // the ? is on every page; on the About page itself it shows as the page you're on
  $("page-about").classList.toggle("is-here", about);
  if (about) $("page-about").setAttribute("aria-current", "page"); else $("page-about").removeAttribute("aria-current");
  if (!(i >= 0)) document.querySelectorAll(".page-bar .share-corner").forEach(e => e.remove());   // a word's dots leave with the word
  [document.querySelector(".topbar"), document.querySelector(".layout")].forEach(e => { e.hidden = sub; });
  pageIndex = i;

  if (sub) {
    onSubpage = true;
    if (i >= 0) { lastWord = i; renderWordPage(i); }
    else document.title = "About · Hanja Roots";
    $("word-page").scrollTop = 0;
    window.scrollTo(0, 0);
    $(i >= 0 ? "page-title" : "about-title").focus({ preventScroll: true });
    return;
  }

  // Back in the gallery: keep the last word selected, and restore the view as it was
  const wasSub = onSubpage, last = lastWord;
  onSubpage = false;
  lastWord = -1;
  document.title = "Hanja Roots";
  if (!wasSub) return;
  if (galleryDirty) { galleryDirty = false; refresh(); }
  if (last >= 0 && !isPhone()) select(last, true);   // coming back from a page leaves the panel as it was (phones have none)
  if (isPhone()) state.selected = -1;   // nothing stays selected on a phone, so tapping the same word again opens it again
  if (isPhone() && phoneScroll !== null) {
    const y = phoneScroll; phoneScroll = null;
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
  }
  if (state.view === "map") relayoutMap();
  else {
    $("list-wrap").scrollTop = listScroll;
    const c = last >= 0 && document.querySelector('.card[data-index="' + last + '"]');
    if (c) c.focus({ preventScroll: true });
  }
}

// Words containing each character, built the first time it's needed
let charIndex = null;
function wordsWithChar(c) {
  if (!charIndex) {
    charIndex = new Map();
    WORDS.forEach((w, i) => new Set(w[HANJA]).forEach(ch => {
      if (!charIndex.has(ch)) charIndex.set(ch, []);
      charIndex.get(ch).push(i);
    }));
  }
  return charIndex.get(c) || [];
}

// The syllable at position k of a spaced reading ("xue2 xiao4" → "xue2"), if it lines up with the characters
function syllableAt(reading, k, n) {
  const parts = (reading || "").trim().split(/\s+/);
  return parts.length === n ? parts[k] : "";
}

// A coloured dot for each language that shares the word (colours set in style.css: Chinese, Japanese, Vietnamese)
function langDots(cat, className) {
  const box = el("span", className);
  const names = Array.from(cat).map(c => LANG_NAME[c]);
  box.title = "Also a word in " + joinList(names);
  box.appendChild(el("span", "visually-hidden", box.title));
  Array.from(cat).forEach(c => box.appendChild(el("span", "lang-dot lang-" + c)));
  return box;
}

// ch (optional): the character this word was listed for; it's set in bold in the Hanja, with its Korean syllable
function wordButton(i, ch) {
  const b = el("button", "word-chip");
  b.type = "button";
  const ko = el("span", "chip-ko");
  const hj = Array.from(WORDS[i][HANJA]), hg = Array.from(WORDS[i][HANGUL]);
  const hits = ch ? hj.map((c, k) => c === ch ? k : -1).filter(k => k >= 0) : [];
  const mark = (chars, lang) => {
    const span = el("span");
    span.lang = lang;
    chars.forEach((c, k) => span.appendChild(hits.includes(k) ? el("b", "chip-hit", c) : document.createTextNode(c)));
    return span;
  };
  if (hits.length) ko.classList.add("has-hit");
  if (hits.length && hg.length === hj.length) ko.append(mark(hg, "ko"), document.createTextNode(" "), mark(hj, "ko"));
  else if (hits.length) ko.append(document.createTextNode(WORDS[i][HANGUL] + " "), mark(hj, "ko"));
  else ko.textContent = WORDS[i][HANGUL] + " " + WORDS[i][HANJA];
  b.append(ko, withMark(el("span", "chip-en", meaningOf(i).short), meaningOf(i)));
  const dots = el("span", "share-bar");   // the list's column of dots: Chinese, Japanese, Vietnamese
  ["z", "j", "v"].forEach(c => dots.appendChild(el("i", WORDS[i][CAT].includes(c) ? "on lang-" + c : "")));
  dots.title = "Also a word in " + joinList(Array.from(WORDS[i][CAT]).map(c => LANG_NAME[c]));
  b.appendChild(dots);
  b.addEventListener("click", () => openWord(i));
  return b;
}

// What "Tang era" means, shown when the label is hovered on a word page
const TANG_TIP = "Roughly how the character sounded in Tang-dynasty China (618–907), when much of this vocabulary spread across " +
  "East Asia. Korean, Chinese, Japanese, and Vietnamese each reshaped that older sound in their own way, which is why the readings " +
  "below differ. It's a scholar's reconstruction, so treat it as approximate.";

// Everyday words first, then shorter words, then 가나다
const commonFirst = (a, b) => ((LEVEL_ORDER[WORDS[a][LEVEL]] ?? 3) - (LEVEL_ORDER[WORDS[b][LEVEL]] ?? 3)) ||
  (WORDS[a][HANJA].length - WORDS[b][HANJA].length) || WORDS[a][HANGUL].localeCompare(WORDS[b][HANGUL], "ko");

// A speaker button that plays the word in one language: a native speaker's recording when Wikimedia Commons has one,
// otherwise the device's voice. v: { lang, text, forms }
function playButton(label, word, v) {
  const b = el("button", "wl-play");
  b.type = "button";
  b.setAttribute("aria-label", "Play " + label + ": " + word);
  b.innerHTML = SPEAKER_SVG;
  let rec = null, status = null;
  findRecording(v.lang, v.forms.filter(Boolean)).then(r => { rec = r; if (r) b.title = "Native speaker recording by " + r.speaker; }).catch(() => {});
  b.addEventListener("click", () => {
    const done = () => setPlaying(b, false);
    const speakIt = () => {
      if (!speechSupported || !voiceFor(v.lang)) { b.title = "No " + SPEECH_LANGS[v.lang].name + " voice on this device yet"; b.classList.add("no-voice"); done(); return; }
      setPlaying(b, true);
      speak(v.text, v.lang, null, done);
    };
    if (rec) { setPlaying(b, true); playRecording(rec).then(() => { currentAudio.onended = done; currentAudio.onpause = done; }).catch(speakIt); }
    else speakIt();
  });
  return b;
}

// ---------- Every word with a character: a drawer from the right ----------
// Opened from a word page's "All … words with 家". The words are grouped by where the character sits (starts with,
// in the middle, ends with: 家 at the end usually means a person who does something), everyday words first, and can
// be narrowed to everyday words. "See them in the list" shows the same words in the list view.
function charDrawerEl() {
  let d = $("char-drawer");
  if (d) return d;
  d = el("div", "char-drawer");
  d.id = "char-drawer";
  d.hidden = true;
  d.innerHTML = '<div class="cd-dim"></div><aside class="cd-panel" role="dialog" aria-modal="true" aria-labelledby="cd-title"></aside>';
  document.body.appendChild(d);
  d.querySelector(".cd-dim").addEventListener("click", closeCharDrawer);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !d.hidden) { e.stopImmediatePropagation(); closeCharDrawer(); } }, true);
  return d;
}
let charDrawerReturn = null;
function closeCharDrawer() {
  const d = $("char-drawer");
  if (!d || d.hidden) return;
  d.hidden = true;
  document.body.classList.remove("drawer-open");
  if (charDrawerReturn) { charDrawerReturn.focus({ preventScroll: true }); charDrawerReturn = null; }
}
function openCharDrawer(c, self, everyday = false) {
  const d = charDrawerEl(), panel = d.querySelector(".cd-panel");
  if (d.hidden) charDrawerReturn = document.activeElement;
  panel.innerHTML = "";
  const all = wordsWithChar(c).filter(j => j !== self);
  const shown = (everyday ? all.filter(j => isEveryday(WORDS[j])) : all).slice().sort(commonFirst);

  const close = el("button", "cd-close", "✕");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", closeCharDrawer);
  const head = el("div", "cd-head");
  const big = el("span", "cd-big", c); big.lang = "ko";
  const ht = el("div");
  const t = el("h2", "cd-title", CHAR_MEANING[c] || c); t.id = "cd-title";
  const ko = WORDS[self] && Array.from(WORDS[self][HANJA]).indexOf(c) >= 0 && Array.from(WORDS[self][HANGUL]).length === Array.from(WORDS[self][HANJA]).length
    ? Array.from(WORDS[self][HANGUL])[Array.from(WORDS[self][HANJA]).indexOf(c)] : "";
  ht.append(t, el("p", "cd-sub", (all.length + 1).toLocaleString() + " Korean words use " + c + (ko ? " · " + ko + " " + romanizeKorean(ko) : "")));
  head.append(big, ht);
  panel.append(close, head);

  const bar = el("div", "cd-bar");
  const seg = el("div", "cd-seg");
  seg.setAttribute("role", "group");
  [["All", false], ["Everyday", true]].forEach(([label, on]) => {
    const b = el("button", "", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(on === everyday));
    b.addEventListener("click", () => { if (on !== everyday) openCharDrawer(c, self, on); });
    seg.appendChild(b);
  });
  bar.append(seg, el("span", "cd-sort", "Everyday words first"));
  panel.appendChild(bar);

  const body = el("div", "cd-body");
  const where = j => { const a = Array.from(WORDS[j][HANJA]), k = a.indexOf(c); return k === 0 ? 0 : k === a.length - 1 ? 2 : 1; };
  const groups = [[0, "Starts with " + c], [1, c + " in the middle"], [2, "Ends with " + c]];
  groups.forEach(([g, label]) => {
    const words = shown.filter(j => where(j) === g);
    if (!words.length) return;
    const h = el("h3", "cd-group");
    h.append(document.createTextNode(label), el("span", "", " · " + words.length.toLocaleString()));
    body.appendChild(h);
    const list = el("div", "chip-list cd-list");
    words.forEach(j => list.appendChild(wordButton(j, c)));
    body.appendChild(list);
  });
  if (!shown.length) body.appendChild(el("p", "cd-empty", "No everyday words with " + c + " besides this one."));
  panel.appendChild(body);

  const foot = el("div", "cd-foot");
  const inList = el("button", "cd-inlist", "See all " + (all.length + 1).toLocaleString() + " in the list →");
  inList.type = "button";
  inList.addEventListener("click", () => showCharInList(c));
  foot.append(inList, makeLink("https://en.wiktionary.org/wiki/" + encodeURIComponent(c), c + " on Wiktionary"));
  panel.appendChild(foot);

  d.hidden = false;
  document.body.classList.add("drawer-open");
  body.scrollTop = 0;
  close.focus({ preventScroll: true });
}

// The list, narrowed to the words with one character (a chip beside the language buttons clears it)
function showCharInList(c) {
  closeCharDrawer();
  state.char = c;
  state.group = null; renderGroupButtons();
  state.query = ""; state.matches = null; state.matchSet = null; $("search").value = "";
  renderCharChip();
  listScroll = 0;
  galleryDirty = true;
  state.view = "list";
  document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === "list")));
  $("map-wrap").hidden = true; $("list-wrap").hidden = false; $("sort").hidden = false;
  backToGallery();
}
function renderCharChip() {
  let chip = $("char-chip");
  if (!chip) {
    chip = el("span", "char-chip");
    chip.id = "char-chip";
    $("groups").after(chip);
  }
  chip.hidden = !state.char;
  chip.innerHTML = "";
  if (!state.char) return;
  const big = el("span", "char-chip-c", state.char); big.lang = "ko";
  chip.append(document.createTextNode("Words with "), big, el("span", "char-chip-m", (CHAR_MEANING[state.char] || "").split(",")[0]));
  const x = el("button", "char-chip-x", "✕");
  x.type = "button";
  x.setAttribute("aria-label", "Show every word again");
  x.addEventListener("click", () => { state.char = null; renderCharChip(); refresh(); });
  chip.appendChild(x);
}

function renderWordPage(i) {
  closeCharDrawer();
  const w = WORDS[i];
  state.selected = i;   // lets the Vietnamese check finish for this word
  const page = $("word-content");
  page.innerHTML = "";
  document.title = w[HANGUL] + " " + w[HANJA] + " · " + meaningText(meaningOf(i)) + " · Hanja Roots";

  // Heading: the word and its Hanja and its meaning; which languages share it shows as dots in the top right
  const hero = el("header", "hero");
  const title = el("h1", "hero-word");
  title.id = "page-title";
  title.tabIndex = -1;
  title.append(el("span", "hero-ko", w[HANGUL]), el("span", "hero-hanja", w[HANJA]));
  hero.appendChild(title);
  const meaning = meaningOf(i);
  hero.appendChild(withMark(el("p", "hero-meaning", meaning.source === "chars" ? meaning.short : meaning.full), meaning));
  if (meaning.source !== "ko") hero.appendChild(el("p", "hero-note", meaningNote(meaning)));
  // Which languages share the word: their dots in the page's top right corner. Hovering (or focusing) them shows a
  // small card naming the group, with a link to every word in it; on touch screens a tap opens the card.
  const seeGroup = () => { state.group = w[CAT]; renderGroupButtons(); listScroll = 0; galleryDirty = true; backToGallery(); };
  const share = el("div", "share-corner");
  const dotsBtn = el("button", "share-dots");
  dotsBtn.type = "button";
  dotsBtn.setAttribute("aria-label", comboLabel(w[CAT]) + ". Show the group");
  dotsBtn.setAttribute("aria-expanded", "false");
  [["k", true], ["z", w[CAT].includes("z")], ["j", w[CAT].includes("j")], ["v", w[CAT].includes("v")]].forEach(([c, on]) =>
    dotsBtn.appendChild(el("span", "sd sd-" + c + (on ? " on" : ""))));
  const pop = el("div", "share-pop");
  pop.id = "share-pop";
  dotsBtn.setAttribute("aria-controls", pop.id);
  const inGroup = (MAP_BY_GROUP[w[CAT]] || []).length;
  pop.append(el("p", "share-pop-title", comboLabel(w[CAT])),
    el("p", "share-pop-sub", inGroup.toLocaleString() + " Korean word" + (inGroup === 1 ? " is" : "s are") + " shared with exactly " +
      (w[CAT].length === 3 ? "all three other languages" : w[CAT].length === 1 ? "this language" : "these languages")));
  const go = el("button", "share-pop-go", "See them all →");
  go.type = "button";
  go.addEventListener("click", seeGroup);
  pop.appendChild(go);
  dotsBtn.addEventListener("click", () => { const open = !share.classList.contains("open"); share.classList.toggle("open", open); dotsBtn.setAttribute("aria-expanded", String(open)); });
  share.addEventListener("mouseleave", () => { share.classList.remove("open"); dotsBtn.setAttribute("aria-expanded", "false"); });
  share.append(dotsBtn, pop);
  // phones: the dots sit in the page's top bar, level with the Hanja Roots title, and stay there as the page scrolls
  document.querySelectorAll(".page-bar .share-corner").forEach(e => e.remove());
  if (isPhone()) document.querySelector(".page-bar").appendChild(share); else page.appendChild(share);
  page.appendChild(hero);

  // One table in the languages' colours: a column each for Korean, Chinese, Japanese, and Vietnamese, running from the
  // whole word (how it's written, how it sounds, what it means there) down through each of its characters (how that
  // character is read in each language). The characters themselves sit in a white column on the left, with their
  // meaning, their Tang-era sound, and a link to every word built from them.
  const chars = Array.from(w[HANJA]);
  const hangul = Array.from(w[HANGUL]);
  const n = chars.length;
  const COLS = [["k", "Korean"], ["z", "Chinese"], ["j", "Japanese"], ["v", "Vietnamese"]];
  const has = { k: true, z: !!w[ZH_MEANING], j: !!w[JP_MEANING], v: !!w[VI_WORD] };
  const sec = el("section", "wa-section");
  sec.appendChild(el("h2", "visually-hidden", "In each language, and character by character"));
  const wa = el("div", "wa");
  wa.style.setProperty("--rows", n);
  const cell = (c, cls) => { const d = el("div", "wa-c wa-" + c + (has[c] ? "" : " off") + (cls ? " " + cls : "")); wa.appendChild(d); return d; };
  const gut = cls => { const d = el("div", "wa-g" + (cls ? " " + cls : "")); wa.appendChild(d); return d; };

  // header row
  gut("wa-corner");
  COLS.forEach(([c, name]) => cell(c, "wa-head").appendChild(el("span", "wa-lab", name)));

  // the whole word in each language
  gut("wa-corner");
  // each reading is one key: the reading, its label and the speaker together, pressed to hear it
  const line = (text, play, label, small) => {
    const r = play ? playButton(label, text, play) : el("div", "wa-read");
    if (play) r.classList.add("wa-read", "wa-key");
    const speaker = play ? r.firstChild : null;
    const bits = [];
    if (text) bits.push(document.createTextNode(text));
    if (small) { const s = el("small", "", small.text); if (small.lang) s.lang = small.lang; bits.push(s); }
    if (speaker) r.insertBefore(el("span", "wa-key-text"), speaker).append(...bits);
    else r.append(...bits);
    return r;
  };
  const top = (c, written, lang, reads, mean) => {
    const d = cell(c, "wa-word");
    if (!has[c]) { d.appendChild(el("p", "wa-none", "Not a word in " + COLS.find(x => x[0] === c)[1])); return d; }
    const wr = el("div", "wa-written", written); if (lang) wr.lang = lang;
    d.appendChild(wr);
    reads.forEach(r => d.appendChild(r));
    if (mean) { const m = typeof mean === "string" ? el("p", "wa-mean", mean) : mean; m.title = m.textContent; d.appendChild(m); }
    return d;
  };
  top("k", w[HANGUL], "ko", [line(KO_ROMAN[i], { lang: "ko", text: w[HANGUL], forms: [w[HANGUL]] }, "Korean")],
    withMark(el("p", "wa-mean", meaning.short), meaning));
  const simp = w[ZH_SIMPLIFIED] && w[ZH_SIMPLIFIED] !== zhForm(w) ? w[ZH_SIMPLIFIED] : "";
  top("z", simp || zhForm(w), simp ? "zh-Hans" : "zh-Hant", has.z ? [
      line(pinyinMarks(w[ZH_PINYIN]), { lang: "zh", text: w[ZH_SIMPLIFIED] || zhForm(w), forms: [w[ZH_SIMPLIFIED], zhForm(w), pinyinMarks(w[ZH_PINYIN]).replace(/ /g, "")] }, "Mandarin", { text: "Mandarin" }),
      ...(w[YUE] ? [line(w[YUE], { lang: "yue", text: zhForm(w), forms: [zhForm(w), w[YUE].replace(/ /g, "")] }, "Cantonese",
        { text: "Cantonese" + (simp ? " · " + zhForm(w) : ""), lang: simp ? "zh-Hant" : "" })] : [])] : [], w[ZH_MEANING]);
  top("j", w[JP_FORM] || w[HANJA], "ja", has.j ? [line(romajiWithMacrons(JP_ROMAN[i]),
      { lang: "ja", text: w[JP_READING], forms: [w[JP_FORM], w[HANJA], w[JP_READING], romajiWithMacrons(JP_ROMAN[i])] }, "Japanese", { text: w[JP_READING], lang: "ja" })] : [], w[JP_MEANING]);
  const viTop = top("v", w[VI_WORD], "vi", has.v ? [line("", { lang: "vi", text: w[VI_WORD], forms: [w[VI_WORD]] }, "Vietnamese")] : [], w[VI_MEANING]);
  if (has.v) {
    // Vietnamese is matched by sound, so it notes whether Wiktionary writes it with the same characters
    const vi = el("div", "vi-check");
    viTop.appendChild(vi);
    checkVietnamese(i, vi);
  }

  // one row per character
  const why = [];
  chars.forEach((c, k) => {
    const last = k === n - 1 ? " wa-last" : "";
    const g = gut("wa-char" + last);
    const big = el("span", "wa-big", c); big.lang = "ko";
    g.appendChild(big);
    if (CHAR_MEANING[c]) g.appendChild(el("p", "wa-cmean", CHAR_MEANING[c]));
    const tang = el("p", "wa-tang");
    const term = el("span", "tang-term", "Tang era");
    term.tabIndex = 0;
    const tip = el("span", "tang-tip", TANG_TIP);
    tip.id = "tang-tip-" + k;
    tip.setAttribute("role", "tooltip");
    term.setAttribute("aria-describedby", tip.id);
    term.appendChild(tip);
    tang.append(term, document.createTextNode(" "), el("b", "", TANG[c] || "—"));
    g.appendChild(tang);
    const others = wordsWithChar(c).filter(j => j !== i);
    if (others.length) {
      const all = el("button", "wa-all", "in " + (others.length + 1).toLocaleString() + " words →");
      all.type = "button";
      all.title = "Every Korean word with " + c;
      all.addEventListener("click", () => openCharDrawer(c, i));
      g.appendChild(all);
    }

    const same = s => s && Array.from(s).length === n;
    const zh = syllableAt(w[ZH_PINYIN], k, n).toLowerCase();
    const yue = syllableAt(w[YUE], k, n);
    const vi = syllableAt(w[VI_WORD], k, n);
    const rd = (c2, text, sub, lang) => {
      const d = cell(c2, "wa-row" + last + (k === 0 ? " wa-first" : ""));
      d.dataset.ch = c;   // phones stack the table by language, so each reading is labelled with its character
      const t = el("div", "wa-r", text || "—"); if (lang) t.lang = lang;
      d.appendChild(t);
      if (sub) d.appendChild(el("div", "wa-sub", sub));
    };
    rd("k", hangul.length === n ? hangul[k] + " " + romanizeKorean(hangul[k]) : "");
    const zform = same(w[ZH_SIMPLIFIED]) && Array.from(w[ZH_SIMPLIFIED])[k] !== c ? Array.from(w[ZH_SIMPLIFIED])[k] : "";
    rd("z", [zh && pinyinMarks(zh), yue].filter(Boolean).join(" · "), zform ? "written " + zform : "");
    // per-character Japanese readings aren't in the data yet; the Japanese column shows how Japan writes the character
    const jform = same(w[JP_FORM]) ? Array.from(w[JP_FORM])[k] : "";
    rd("j", has.j ? (jform || c) : "", has.j && jform && jform !== c ? "a simpler form" : "", "ja");
    rd("v", vi);
    const notes = soundNotes(c, hangul.length === n ? hangul[k] : "", vi, yue, zh);
    if (notes.length) why.push([c, notes]);
  });
  sec.appendChild(wa);
  // Under the table, two cards lined up with the coloured columns: why the sounds differ, and where the sounds and
  // facts come from (with Wiktionary links for the word and each character)
  const notes = el("div", "wa-notes");
  if (why.length) {
    const card = el("div", "wa-note-card wa-why");
    card.appendChild(el("h3", "", "Why these sounds differ"));
    why.forEach(([c, list]) => {
      const row = el("div", "wa-why-row");
      const big = el("b", "", c); big.lang = "ko";
      row.append(big, el("span", "", list.join(" ")));
      card.appendChild(row);
    });
    notes.appendChild(card);
  }
  const src = el("div", "wa-note-card wa-src");
  src.appendChild(el("h3", "", "Listening and sources"));
  src.appendChild(el("p", "", "The speaker buttons play a native speaker's recording from Lingua Libre or Wikimedia Commons when there is one. " +
    "Otherwise your device reads the word aloud, which may sound robotic (Japanese is read from its kana). A grayed-out speaker means " +
    "there's no voice for that language on this device."));
  const links = el("p", "wa-src-links");
  const wk = t => "https://en.wiktionary.org/wiki/" + encodeURIComponent(t);
  links.appendChild(makeLink(wk(w[HANJA]), w[HANJA] + " on Wiktionary ↗"));
  if (n > 1) [...new Set(chars)].forEach(c => links.appendChild(makeLink(wk(c), c + " ↗")));
  src.appendChild(links);
  notes.appendChild(src);
  sec.appendChild(notes);
  page.appendChild(sec);
}

$("back").addEventListener("click", backToGallery);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && onSubpage) backToGallery();
});
window.addEventListener("popstate", route);

// ---------- Start ----------

renderGroupButtons();
renderIntro();
// the list is the landing view; it is drawn at the end of this file, once the sort orders are set up
if (state.view === "map") refresh(); else updateStatus();
if (wordFromHash() >= 0 || location.hash === "#about") route();

// ---------- First-visit guide ----------
// A short guided tour the first time the site opens in a tab (sessionStorage lasts as long as the tab, so a reload
// doesn't bring it back, but a new tab does). Each step dims the page except the part it talks about, with a note
// beside it. Not shown when the tab opens straight onto a word page or About.
const GUIDE_KEY = "hanja-roots-guide-seen";
const GUIDE_STEPS = [
  { title: "Every card is a Korean word",
    text: () => "Each one is built from Chinese characters. The strip down its right edge shows which other languages share it: " +
      "Chinese, Japanese and Vietnamese, top to bottom. " + (isPhone() ? "Tap a card to open the word." : "Click a card to see it in each language."),
    target: () => document.querySelector("#list .card") },
  { title: "Hear it and trace its roots", text: "Here's a word up close. Press a language’s card to hear it, or “Trace its roots” to open the word character by character.",
    // shows the first card's word in the panel (not on phones, or when the panel is folded away)
    skip: () => isPhone() || panelCollapsed(),
    enter: g => { const c = document.querySelector("#list .card"); if (c && state.selected < 0) { select(+c.dataset.index, true); g.selectedByGuide = true; } },
    target: () => $("detail") },
  { title: "Narrow it down", text: "Turn on languages to see only the words they share. Sort by any language, and every card leads with that language’s word.",
    target: () => document.querySelector(".filter-row") },
  { title: "Jump through the alphabet", text: "Click a letter to skip straight to it. The letters follow whichever language you sort by.",
    skip: () => $("az").hidden, target: () => $("az") },
  { title: "See the whole picture", text: () => isPhone()
      ? "Switch views here. The timeline shows when words came into Korean."
      : "Switch views here. The overview groups every word by the languages it’s found in, and the timeline shows when words came into Korean.",
    target: () => document.querySelector(".view-switch") }
];
function showGuide() {
  const steps = GUIDE_STEPS.filter(st => !(st.skip && st.skip()));
  const g = { selectedByGuide: false };
  let k = 0;
  const catcher = el("div", "guide-catch");   // keeps clicks off the page while the tour runs
  const hole = el("div", "guide-hole");
  const box = el("div", "guide-tip");
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.setAttribute("aria-labelledby", "guide-title");
  const count = el("p", "guide-count");
  const title = el("h2"); title.id = "guide-title";
  const text = el("p", "guide-text");
  const skip = el("button", "guide-skip", "Skip tour"); skip.type = "button";
  const prev = el("button", "guide-prev", "Back"); prev.type = "button";
  const next = el("button", "guide-next", "Next"); next.type = "button";
  const btns = el("div", "guide-btns"); btns.append(prev, next);
  const row = el("div", "guide-row"); row.append(skip, btns);
  box.append(count, title, text, row);
  const was = document.activeElement;
  // put the bright hole over the step's target and the note beside it: below, else above, else to its left
  const place = () => {
    const t = steps[k].target();
    if (!t) return;
    const r = t.getBoundingClientRect(), pad = 6, gap = 16, W = window.innerWidth, H = window.innerHeight;
    Object.assign(hole.style, { left: (r.left - pad) + "px", top: (r.top - pad) + "px", width: (r.width + pad * 2) + "px", height: (r.height + pad * 2) + "px" });
    const bw = box.offsetWidth, bh = box.offsetHeight;
    let side, x, y;
    if (r.bottom + pad + gap + bh < H - 8) { side = "below"; y = r.bottom + pad + gap; x = r.left; }
    else if (r.top - pad - gap - bh > 8) { side = "above"; y = r.top - pad - gap - bh; x = r.left; }
    else { side = "left"; x = r.left - pad - gap - bw; y = r.top + 40; }
    x = Math.max(12, Math.min(x, W - bw - 12));
    y = Math.max(12, Math.min(y, H - bh - 12));
    box.className = "guide-tip " + side;
    box.style.left = x + "px"; box.style.top = y + "px";
    // the little pointer lines up with the target
    if (side === "left") box.style.setProperty("--arrow", Math.min(bh - 24, Math.max(16, r.top + 40 - y)) + "px");
    else box.style.setProperty("--arrow", Math.min(bw - 30, Math.max(16, r.left + Math.min(r.width / 2, 40) - x)) + "px");
  };
  const show = () => {
    const st = steps[k];
    // the word the tour opened only stays up for its own step
    if (!st.enter && g.selectedByGuide) { g.selectedByGuide = false; deselect(); }
    if (st.enter) st.enter(g);
    count.textContent = (k + 1) + " of " + steps.length;
    title.textContent = st.title;
    text.textContent = typeof st.text === "function" ? st.text() : st.text;
    prev.hidden = k === 0;
    next.textContent = k === steps.length - 1 ? "Start exploring" : "Next";
    const t = st.target();
    if (t && t.scrollIntoView) t.scrollIntoView({ block: "nearest" });
    requestAnimationFrame(place);
    // focus goes to Next so Enter moves on, without drawing the focus ring (tabbing to a button still shows it)
    next.focus({ focusVisible: false });
  };
  const close = () => {
    document.removeEventListener("keydown", onKey, true);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    catcher.remove(); hole.remove(); box.remove();
    if (g.selectedByGuide) deselect();   // put the panel back to the intro
    if (was && was.focus) was.focus();
  };
  const onKey = e => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); next.click(); }
    else if (e.key === "ArrowLeft" && k > 0) { e.preventDefault(); prev.click(); }
    else if (e.key === "Tab") {   // keep the keyboard inside the note
      const f = [...box.querySelectorAll("button:not([hidden])")];
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  };
  next.addEventListener("click", () => { if (k < steps.length - 1) { k++; show(); } else close(); });
  prev.addEventListener("click", () => { if (k > 0) { k--; show(); } });
  skip.addEventListener("click", close);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  document.body.append(catcher, hole, box);
  show();
}
try {
  if (!sessionStorage.getItem(GUIDE_KEY) && wordFromHash() < 0 && location.hash !== "#about") {
    sessionStorage.setItem(GUIDE_KEY, "1");
    // phones open on a full-screen welcome first (the intro panel has no place on a phone); the tour follows from it
    setTimeout(isPhone() ? showWelcome : showGuide, 350);   // once the list has drawn
  }
} catch (e) {}

// ---------- No orphans ----------
// Keeps the last two words of every paragraph, list item, and heading together, so a line never ends with one
// word on its own. CSS text-wrap: pretty does this in newer browsers; this covers the rest, including text
// added later (word pages, the side panel).
const ORPHAN_SELECTOR = "p, li, h1, h2, h3, dd, figcaption, .lang-def, .hero-meaning, .hero-summary";
function joinLastWords(root) {
  const els = root.matches && root.matches(ORPHAN_SELECTOR) ? [root] : [];
  if (root.querySelectorAll) els.push(...root.querySelectorAll(ORPHAN_SELECTOR));
  els.forEach(e => {
    // Text nodes from the end: find the last space (it may sit before a link or bold word) and make it non-breaking,
    // as long as what follows it is short
    const nodes = [];
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n);
    let tail = 0;
    for (let k = nodes.length - 1; k >= 0; k--) {
      const v = nodes[k].nodeValue;
      const t = k === nodes.length - 1 ? v.trimEnd() : v;
      const m = /[ \t\n\r]+(?=[^ \t\n\r]*$)/.exec(t);   // the last run of breakable spaces
      if (!m) { tail += t.length; continue; }
      const before = t.slice(0, m.index) + nodes.slice(0, k).map(n => n.nodeValue).join("");
      // only when two or more words come before the pair: in "a respectable distance" it would leave "a" alone
      if (tail + t.length - m.index - m[0].length <= 20 && before.trim().split(/\s+/).length >= 3)
        nodes[k].nodeValue = v.slice(0, m.index) + "\u00A0" + v.slice(m.index + m[0].length);
      return;
    }
  });
}
joinLastWords(document.body);
new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1) joinLastWords(n); })))
  .observe(document.body, { childList: true, subtree: true });


// ---------- The side panel, folded away ----------
// On larger screens the side panel can fold to a narrow strip (the › tab on its edge), giving the overview and the list
// more room (the list goes to five cards a row). The strip shows the selected word: its English meaning large, running
// down the strip, then a thin line, then the Korean word and its Hanja and its language dots. With nothing selected it
// shows just the ? for the About page. Anywhere on the strip opens the panel again. The choice is remembered.
// Phones keep their bottom sheet instead.
const PANEL_KEY = "hanja-roots-panel";
const panelCollapsed = () => document.body.classList.contains("panel-collapsed") && window.innerWidth > 640;
// Folding and opening glide: the panel narrows to the strip's width (its contents fading first) or widens back to its
// full size, with the round button riding its edge, and the words beside it filling the new room as it moves.
let panelAnim = null;
function animatePanel(on, done) {
  const d = $("detail"), t = $("panel-toggle"), RAIL = 72, full = panelMax();
  if (panelAnim) { cancelAnimationFrame(panelAnim.raf); panelAnim.finish(); }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || window.innerWidth <= 640) { done(); return; }
  const from = on ? d.offsetWidth : RAIL, to = on ? RAIL : full, t0 = performance.now(), dur = 340;
  if (!on) { done(); }   // opening: show the panel (empty-looking) at the strip's width, then widen it
  d.classList.add("panel-anim");
  d.style.display = "block";
  d.style.width = from + "px";
  let last = 0;
  const finish = () => {
    panelAnim = null;
    d.classList.remove("panel-anim");
    d.style.display = ""; d.style.width = ""; t.style.right = "";
    if (on) done();
    refresh();
  };
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const w = from + (to - from) * e;
    d.style.width = w + "px";
    t.style.right = (w - 12) + "px";   // half the button's 24px width, so it stays centred on the edge
    if (now - last > 50) { last = now; refresh(); }   // the overview and the list follow along
    if (k < 1) panelAnim.raf = requestAnimationFrame(step); else finish();
  };
  panelAnim = { raf: requestAnimationFrame(step), finish };
}
function setPanelCollapsed(on, remember = true, animate = remember) {
  if (animate) { animatePanel(on, () => setPanelCollapsed(on, remember, false)); if (remember) { try { localStorage.setItem(PANEL_KEY, on ? "collapsed" : "open"); } catch (e) {} } return; }
  document.body.classList.toggle("panel-collapsed", on);
  $("rail").hidden = !on;
  // the same tab, in the same place halfway down the edge, folds the panel and opens it again
  const t = $("panel-toggle");
  t.setAttribute("aria-expanded", String(!on));
  t.innerHTML = on ? CHEVRON_LEFT : CHEVRON_RIGHT;
  t.title = on ? "Show panel" : "Hide panel";
  t.setAttribute("aria-label", on ? "Show the side panel" : "Hide the side panel");
  if (remember) { try { localStorage.setItem(PANEL_KEY, on ? "collapsed" : "open"); } catch (e) {} }
  if (on) { clearTimeout(previewTimer); endPreview(); }
  renderRail();
  requestAnimationFrame(() => refresh());   // the overview and the list fill the new width
}
function renderRail() {
  const rail = $("rail");
  if (!rail || rail.hidden) return;
  rail.innerHTML = "";
  const i = state.selected;
  rail.classList.toggle("is-intro", i < 0);   // with no word selected, the folded strip is black like the intro
  if (i >= 0) {
    const w = WORDS[i];
    rail.appendChild(withMark(el("span", "rail-en", meaningOf(i).short), meaningOf(i)));
    const rest = el("span", "rail-rest");
    const ko = el("span", "rail-ko", w[HANGUL] + " " + w[HANJA]);
    ko.lang = "ko";
    const dots = el("span", "rail-dots");
    ["z", "j", "v"].forEach(c => dots.appendChild(el("i", w[CAT].includes(c) ? "on lang-" + c : "")));
    rest.append(ko, dots);
    rail.appendChild(rest);
    rail.title = meaningText(meaningOf(i)) + " · " + w[HANGUL] + " " + w[HANJA] + ". Show panel";
  } else rail.title = "Show panel";
}
const CHEVRON = d => '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
const CHEVRON_LEFT = CHEVRON("M7.5 2.5 4 6l3.5 3.5"), CHEVRON_RIGHT = CHEVRON("M4.5 2.5 8 6l-3.5 3.5");
$("panel-toggle").innerHTML = CHEVRON_RIGHT;

// The panel is always its full size (420px, or 300px on tablets) when open. Pressing the round button, or pulling it
// toward the side it points (right to fold, left to open), folds or opens the panel. While pulled, the button follows
// the pointer a little; past a short distance the panel glides shut or open.
const panelMax = () => window.innerWidth <= 900 ? 300 : 420;
document.body.style.removeProperty("--panel-w");
try { localStorage.removeItem("hanja-roots-panel-width"); } catch (e) {}
let panelDrag = null;
$("panel-toggle").addEventListener("pointerdown", e => {
  if (e.button > 0) return;
  $("panel-toggle").setPointerCapture(e.pointerId);
  panelDrag = { x0: e.clientX, moved: false, done: false };
});
$("panel-toggle").addEventListener("pointermove", e => {
  if (!panelDrag || panelDrag.done) return;
  const dx = e.clientX - panelDrag.x0;
  if (!panelDrag.moved && Math.abs(dx) < 4) return;
  panelDrag.moved = true;
  const folded = document.body.classList.contains("panel-collapsed");
  const pull = folded ? Math.min(0, dx) : Math.max(0, dx);   // only toward the side it would go
  $("panel-toggle").style.translate = Math.max(-24, Math.min(24, pull)) + "px 0";
  if (Math.abs(pull) > 30) { panelDrag.done = true; $("panel-toggle").style.translate = ""; setPanelCollapsed(!folded); }
});
const endPanelDrag = () => {
  if (!panelDrag) return;
  const { moved, done } = panelDrag;
  panelDrag = null;
  $("panel-toggle").style.translate = "";
  if (!moved && !done) setPanelCollapsed(!document.body.classList.contains("panel-collapsed"));
};
// Clicking the panel's background (anywhere that isn't a button, link, or language card) folds it too; not after
// selecting text, and not on phones, where the panel is a sheet
$("detail").addEventListener("click", e => {
  if (window.innerWidth <= 640 || document.body.classList.contains("panel-collapsed")) return;
  if (e.target.closest("button, a, input, select, [role='button'], [tabindex], .lang-card, .dual-row, .tang-term")) return;
  const sel = window.getSelection && window.getSelection();
  if (sel && !sel.isCollapsed && $("detail").contains(sel.anchorNode)) return;
  setPanelCollapsed(true);
});
$("panel-toggle").addEventListener("pointerup", endPanelDrag);
$("panel-toggle").addEventListener("pointercancel", endPanelDrag);
$("panel-toggle").addEventListener("keydown", e => {   // keyboard: Enter or Space folds or opens
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPanelCollapsed(!document.body.classList.contains("panel-collapsed")); }
});
$("rail").addEventListener("click", () => setPanelCollapsed(false));
try { if (localStorage.getItem(PANEL_KEY) === "collapsed") setPanelCollapsed(true, false, false); } catch (e) {}


// ---------- Sorting the list ----------
// The list follows English (A–Z by meaning, the default), Korean (가나다), Chinese (pinyin), Japanese (kana, in dictionary
// order), or Vietnamese (its own alphabet: a ă â b c d đ e ê …). A heading starts each letter. Sorted by another language, each card shows that language's reading, and the
// words that language doesn't share come last, under "Not a word in …", in 가나다 order. A search keeps its own order
// (best matches first). The choice is remembered.
const SORT_KEY = "hanja-roots-sort";
const KO_INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const KANA_ROWS = ["あいうえおぁぃぅぇぉゔ", "かきくけこゕゖ", "さしすせそ", "たちつてとっ", "なにぬねの", "はひふへほ", "まみむめも", "やゆよゃゅょ", "らりるれろ", "わゐゑをんゎ"];
const plainKana = t => toHiragana(t).normalize("NFD").replace(/[\u3099\u309A]/g, "").normalize("NFC");
const firstHangul = t => (t.match(/[\uAC00-\uD7A3]/) || [""])[0];
const SORTS = {
  en: { label: "English", hint: "A–Z", locale: "en", notLabel: "Other meanings",
        // meanings that don't start with a Latin letter (a few rare ones) come last
        has: i => /[A-Za-z]/.test(meaningOf(i).short.replace(/^[\s(\-'"“]+/, "").charAt(0)),
        key: i => meaningOf(i).short.replace(/^[^A-Za-z0-9]+/, ""),
        head: i => { const c = meaningOf(i).short.replace(/^[^A-Za-z0-9]+/, "").charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : "#"; } },
  ko: { label: "Korean", hint: "가나다", locale: "ko",
        key: i => WORDS[i][HANGUL].replace(/^[^\uAC00-\uD7A3]+/, ""),
        head: i => { const c = firstHangul(WORDS[i][HANGUL]); return c ? KO_INITIALS[Math.floor((c.charCodeAt(0) - 0xAC00) / 588)] : "#"; } },
  zh: { label: "Chinese", hint: "pinyin", locale: "en", lang: "z", ink: "z", name: "Chinese",
        has: i => !!WORDS[i][ZH_PINYIN],
        key: i => WORDS[i][ZH_PINYIN].toLowerCase().replace(/u:/g, "v").replace(/\d/g, "") + "\u0000" + WORDS[i][ZH_PINYIN].replace(/[^1-5]/g, ""),
        head: i => WORDS[i][ZH_PINYIN].charAt(0).toUpperCase(),
        reading: i => pinyinMarks(WORDS[i][ZH_PINYIN]) },
  ja: { label: "Japanese", hint: "あいうえお", locale: "ja", lang: "j", ink: "j", name: "Japanese",
        has: i => !!WORDS[i][JP_READING],
        key: i => toHiragana(WORDS[i][JP_READING]),
        head: i => { const c = plainKana(WORDS[i][JP_READING]).charAt(0), r = KANA_ROWS.find(x => x.includes(c)); return r ? r[0] : c; },
        reading: i => WORDS[i][JP_READING] + " · " + romajiWithMacrons(JP_ROMAN[i]) },
  vi: { label: "Vietnamese", hint: "a ă â b…", locale: "vi", lang: "v", ink: "v", name: "Vietnamese",
        has: i => !!WORDS[i][VI_WORD],
        key: i => WORDS[i][VI_WORD].toLowerCase(),
        // the first letter without its tone mark (keeping ă, â, đ, ê, ô, ơ, ư, which are letters of their own)
        head: i => WORDS[i][VI_WORD].normalize("NFD").replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "").normalize("NFC").charAt(0).toUpperCase(),
        reading: i => WORDS[i][VI_WORD] }
};
const sortCache = {};
function sortedWords() {
  const name = state.sort;
  if (sortCache[name]) return sortCache[name];
  const all = WORDS.map((_, i) => i), o = SORTS[name];
  if (!o || !o.key) return (sortCache[name] = all);
  const koColl = new Intl.Collator("ko"), coll = new Intl.Collator(o.locale, { sensitivity: "base", numeric: true });
  const has = o.has ? all.filter(o.has) : all, not = o.has ? all.filter(i => !o.has(i)) : [];
  const keys = new Map(has.map(i => [i, o.key(i)]));
  has.sort((a, b) => coll.compare(keys.get(a), keys.get(b)) || koColl.compare(WORDS[a][HANGUL], WORDS[b][HANGUL]));
  not.sort((a, b) => koColl.compare(WORDS[a][HANGUL], WORDS[b][HANGUL]));
  return (sortCache[name] = has.concat(not));
}
const sortHead = i => { const o = SORTS[state.sort]; return o.has && !o.has(i) ? "\u0000not" : o.head(i); };
function sortDivider(h) {
  const o = SORTS[state.sort], n = listHeads.get(h) || 0;
  const d = el("div", "list-divider" + (h === "\u0000not" ? " not" : ""));
  d.dataset.head = h;
  d.setAttribute("role", "heading");
  d.setAttribute("aria-level", "3");
  if (h === "\u0000not") d.append(document.createTextNode(o.notLabel || "Not a word in " + o.name), el("small", "", n.toLocaleString() + (n === 1 ? " word" : " words") + ", in 가나다 order"));
  else {
    const t = el("span", "", h);
    if (state.sort === "ko") t.lang = "ko"; else if (state.sort === "ja") t.lang = "ja";
    d.append(t, el("small", "", n.toLocaleString() + (n === 1 ? " word" : " words")));
  }
  return d;
}
function setSort(name) {
  if (!SORTS[name]) name = "en";
  state.sort = name;
  try { localStorage.setItem(SORT_KEY, name); } catch (e) {}
  renderSortMenu();
  if (state.view === "list") renderList();
}
function renderSortMenu() {
  const o = SORTS[state.sort];
  $("sort-button").textContent = o.label + " ";
  $("sort-button").insertAdjacentHTML("beforeend", '<svg width="10" height="7" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>');
  const pop = $("sort-pop");
  pop.innerHTML = "";
  ["en", "ko", "zh", "ja", "vi"].forEach(k => {
    const b = el("button", "sort-opt" + (k === state.sort ? " on" : ""));
    b.type = "button";
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(k === state.sort));
    const hint = el("small", "", SORTS[k].hint);
    if (k === "ko") hint.lang = "ko"; else if (k === "ja") hint.lang = "ja"; else if (k === "vi") hint.lang = "vi";
    b.append(el("span", "", SORTS[k].label), hint);
    b.addEventListener("click", () => { closeSortMenu(); setSort(k); $("sort-button").focus(); });
    pop.appendChild(b);
  });
}
function openSortMenu() {
  $("sort-pop").hidden = false;
  $("sort-button").setAttribute("aria-expanded", "true");
  const on = document.querySelector(".sort-opt.on");
  if (on) on.focus();
}
function closeSortMenu() { $("sort-pop").hidden = true; $("sort-button").setAttribute("aria-expanded", "false"); }
$("sort-button").addEventListener("click", e => { e.stopPropagation(); $("sort-pop").hidden ? openSortMenu() : closeSortMenu(); });
document.addEventListener("click", e => { if (!e.target.closest("#sort")) closeSortMenu(); });
$("sort").addEventListener("keydown", e => {
  if ($("sort-pop").hidden) return;
  const opts = Array.from(document.querySelectorAll(".sort-opt")), k = opts.indexOf(document.activeElement);
  if (e.key === "Escape") { e.preventDefault(); closeSortMenu(); $("sort-button").focus(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); opts[(k + 1) % opts.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); opts[(k - 1 + opts.length) % opts.length].focus(); }
});
try { state.sort = SORTS[localStorage.getItem(SORT_KEY)] ? localStorage.getItem(SORT_KEY) : "en"; } catch (e) { state.sort = "en"; }
renderSortMenu();
$("sort").hidden = state.view !== "list";
if (state.view === "list") renderList();
// the summary's labels are drawn on a canvas, which can't swap fonts itself: redraw once LINE Seed has loaded
if (document.fonts) Promise.all(["12px \"LINE Seed Sans\"", "12px \"LINE Seed KR\""].map(f => document.fonts.load(f)))
  .then(() => { if (state.view === "map") redrawMap(); }).catch(() => {});
// sort the words ahead of time, once the page is idle, so the first visit to the list doesn't wait
(window.requestIdleCallback || (f => setTimeout(f, 1500)))(() => sortedWords());
