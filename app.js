let CHAPTERS = [];
let TESTS = [];

const STORAGE_KEY = "orbitdeck_progress_v1";
const LEGACY_STORAGE_KEY = "pblock_flashcards_v1";
const TEST_STORAGE_KEY = "orbitdeck_tests_v1";
const AUTH_STORAGE_KEY = "orbitdeck_auth_v1";
const AUTH_HASH = "ff588adb85bb753f2a92f7022dbcd854184c5362cbb7cafb6f368dca9b3877bb";

let swipeAnimating = false;
let suppressNextCardClick = false;

async function sha256Hex(text) {
  if (window.crypto && window.crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  // Pure-JS SHA-256 fallback for non-secure contexts
  const K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  const bytes = Array.from(new TextEncoder().encode(text));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length % 64) !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push((bitLen / Math.pow(2, i * 8)) & 0xff);
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < bytes.length; i += 64) {
    const W = new Array(64);
    for (let t = 0; t < 16; t++) {
      W[t] = (bytes[i+t*4]<<24)|(bytes[i+t*4+1]<<16)|(bytes[i+t*4+2]<<8)|bytes[i+t*4+3];
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, W[t-15]) ^ rotr(18, W[t-15]) ^ (W[t-15] >>> 3);
      const s1 = rotr(17, W[t-2]) ^ rotr(19, W[t-2]) ^ (W[t-2] >>> 10);
      W[t] = (W[t-16] + s0 + W[t-7] + s1) >>> 0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H = [H[0]+a, H[1]+b, H[2]+c, H[3]+d, H[4]+e, H[5]+f, H[6]+g, H[7]+h].map(v => v >>> 0);
  }
  return H.map(v => v.toString(16).padStart(8, "0")).join("");
}

function isUnlocked() {
  try {
    return localStorage.getItem(AUTH_STORAGE_KEY) === AUTH_HASH;
  } catch (e) {
    return false;
  }
}

function setUnlocked(val) {
  try {
    if (val) localStorage.setItem(AUTH_STORAGE_KEY, AUTH_HASH);
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch (e) {}
  document.documentElement.classList.toggle("is-unlocked", val);
}

function initAuthGate() {
  const form = document.getElementById("authForm");
  const input = document.getElementById("authPasswordInput");
  const errEl = document.getElementById("authErrorMsg");
  const card = document.getElementById("authCard");
  const visBtn = document.getElementById("btnToggleAuthVis");
  const eyeIcon = document.getElementById("authEyeIcon");
  const lockBtn = document.getElementById("btnLockApp");

  if (isUnlocked()) {
    document.documentElement.classList.add("is-unlocked");
  }

  if (visBtn && input) {
    visBtn.addEventListener("click", () => {
      const showing = input.type === "text";
      input.type = showing ? "password" : "text";
      if (eyeIcon) {
        eyeIcon.setAttribute("data-lucide", showing ? "eye" : "eye-off");
        if (window.lucide) lucide.createIcons();
      }
    });
  }

  if (form && input) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const val = input.value;
      const hash = await sha256Hex(val);
      if (hash === AUTH_HASH) {
        errEl.classList.add("hidden");
        input.value = "";
        setUnlocked(true);
        if (window.lucide) lucide.createIcons();
      } else {
        errEl.classList.remove("hidden");
        card.classList.remove("animate-shake");
        void card.offsetWidth;
        card.classList.add("animate-shake");
        input.select();
      }
    });
  }

  if (lockBtn) {
    lockBtn.addEventListener("click", () => {
      setUnlocked(false);
      if (input) {
        input.value = "";
        setTimeout(() => input.focus(), 60);
      }
    });
  }
}

let state = {
  page: "home", // "home" | "flashcards" | "tests"
  homeSubject: "all",
  testSubject: "all",
  chapterId: "p-block",
  section: "all",
  category: "all",
  statusFilter: "all",
  search: "",
  viewMode: "deck",
  currentIndex: 0,
  isFlipped: false,
  showHint: false,
  expandAllGrid: false,
  orders: {},
  progress: {},
  starred: {},
  darkMode: false,
  themeStyle: "editorial", // "editorial" | "vibrant"
  testHistory: {} // { [testId]: { bestScore, maxScore, lastAttempt: { ... } } }
};

let activeTest = {
  test: null,
  qIndex: 0,
  answers: {}, // { [qId]: index (number) or string (numerical) }
  flagged: {},
  secondsLeft: 0,
  elapsedSeconds: 0,
  timerId: null,
  resultFilter: "all",
  lastResult: null
};

/* ---------- Utilities ---------- */

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMath(str) {
  let out = escapeHtml(str);
  out = out.replace(/Δ_egH/g, "Δ<sub>eg</sub>H");
  out = out.replace(/Δ_hydH/g, "Δ<sub>hyd</sub>H");
  out = out.replace(/Δ_fH/g, "Δ<sub>f</sub>H");
  out = out.replace(/_\{([^}]+)\}/g, "<sub>$1</sub>");
  out = out.replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>");
  out = out.replace(/_\(([^)]+)\)/g, "<sub>$1</sub>");
  out = out.replace(/\^\(([^)]+)\)/g, "<sup>$1</sup>");
  out = out.replace(/_(X-ray|[A-Za-z0-9]+)/g, "<sub>$1</sub>");
  out = out.replace(/\^([∞πA-Za-z0-9+-]+)/g, "<sup>$1</sup>");
  return out;
}

function subjectAccentClass(subject) {
  const s = (subject || "").toLowerCase();
  if (s.includes("chem")) return "accent-chem";
  if (s.includes("phys")) return "accent-phys";
  if (s.includes("math")) return "accent-math";
  return "accent-default";
}

function formatTime(totalSeconds) {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60);
  const secs = Math.max(0, totalSeconds) % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getActiveChapter() {
  return CHAPTERS.find(c => c.id === state.chapterId) || CHAPTERS[0];
}

function getSectionMeta(ch, sectionKey) {
  return ch.sections.find(s => s.key === sectionKey) || ch.sections[0];
}

function ensureOrder(ch) {
  const saved = state.orders[ch.id];
  if (!Array.isArray(saved) || saved.length !== ch.cards.length) {
    state.orders[ch.id] = ch.cards.map(c => c.id);
  }
  return state.orders[ch.id];
}

/* ---------- Persistence ---------- */

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.progress) state.progress = parsed.progress;
      if (parsed.starred) state.starred = parsed.starred;
      if (typeof parsed.darkMode === "boolean") state.darkMode = parsed.darkMode;
      if (parsed.themeStyle === "vibrant" || parsed.themeStyle === "editorial") state.themeStyle = parsed.themeStyle;
      if (typeof parsed.chapterId === "string" && CHAPTERS.some(c => c.id === parsed.chapterId)) {
        state.chapterId = parsed.chapterId;
      }
      if (parsed.orders && typeof parsed.orders === "object") state.orders = parsed.orders;
      if (typeof parsed.currentIndex === "number" && parsed.currentIndex >= 0) state.currentIndex = parsed.currentIndex;
    }
    const rawTests = localStorage.getItem(TEST_STORAGE_KEY);
    if (rawTests) {
      const parsedTests = JSON.parse(rawTests);
      if (parsedTests && typeof parsedTests === "object") state.testHistory = parsedTests;
    }
  } catch (e) { /* storage unavailable */ }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      chapterId: state.chapterId,
      progress: state.progress,
      starred: state.starred,
      darkMode: state.darkMode,
      themeStyle: state.themeStyle,
      orders: state.orders,
      currentIndex: state.currentIndex
    }));
  } catch (e) { /* ignore */ }
  if (window.OrbitSync) window.OrbitSync.schedulePush();
}

function saveTestHistory() {
  try {
    localStorage.setItem(TEST_STORAGE_KEY, JSON.stringify(state.testHistory));
  } catch (e) { /* ignore */ }
  if (window.OrbitSync) window.OrbitSync.schedulePush();
}

function applyTheme() {
  document.documentElement.classList.toggle("dark", state.darkMode);
  document.documentElement.classList.toggle("theme-vibrant", state.themeStyle === "vibrant");
  const icon = document.getElementById("themeIcon");
  if (icon) {
    icon.setAttribute("data-lucide", state.darkMode ? "sun" : "moon");
  }
  renderThemesView();
  if (window.lucide) lucide.createIcons();
}

function renderThemesView() {
  const isVib = state.themeStyle === "vibrant";
  const bEd = document.getElementById("badgeStyleEditorial");
  const bVb = document.getElementById("badgeStyleVibrant");
  const btnEd = document.getElementById("btnStyleEditorial");
  const btnVb = document.getElementById("btnStyleVibrant");
  if (bEd && bVb) {
    bEd.textContent = isVib ? "Select" : "Active";
    bEd.className = `px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 ${isVib ? "badge-neutral" : "badge-accent"}`;
    bVb.textContent = isVib ? "Active" : "Select";
    bVb.className = `px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 ${isVib ? "badge-accent" : "badge-neutral"}`;
  }
  if (btnEd && btnVb) {
    btnEd.style.borderColor = isVib ? "" : "var(--accent)";
    btnVb.style.borderColor = isVib ? "var(--accent)" : "";
  }
  const mLight = document.getElementById("btnModeLight");
  const mDark = document.getElementById("btnModeDark");
  if (mLight && mDark) {
    mLight.classList.toggle("is-active", !state.darkMode);
    mDark.classList.toggle("is-active", state.darkMode);
  }
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("opacity-0", "translate-y-2");
  el.classList.add("opacity-100", "translate-y-0");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add("opacity-0", "translate-y-2");
    el.classList.remove("opacity-100", "translate-y-0");
  }, 2000);
}

/* ---------- Navigation ---------- */

function setPage(pageName) {
  if (activeTest.timerId && pageName !== "tests") {
    clearInterval(activeTest.timerId);
    activeTest.timerId = null;
  }
  state.page = pageName;
  ["home", "flashcards", "tests", "duel", "themes"].forEach(p => {
    const view = document.getElementById(`${p}View`);
    const nav = document.getElementById(`nav${p.charAt(0).toUpperCase() + p.slice(1)}`);
    if (view) view.classList.toggle("hidden", p !== pageName);
    if (nav) nav.classList.toggle("is-active", p === pageName);
  });

  const resetBtn = document.getElementById("btnResetModal");
  if (resetBtn) resetBtn.classList.toggle("hidden", pageName !== "flashcards");

  renderAll();
  if (pageName === "duel" && window.OrbitDuel) window.OrbitDuel.onOpen();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
window.setPage = setPage;

/* ---------- Home Page Rendering ---------- */

function renderHome() {
  const hr = new Date().getHours();
  const greeting = hr < 12 ? "Good morning — ready to study?" : hr < 18 ? "Good afternoon — ready to study?" : "Good evening — ready to study?";
  document.getElementById("homeGreeting").textContent = greeting;

  const activeCh = getActiveChapter();
  if (activeCh) {
    document.getElementById("btnHomeContinueLabel").textContent = `Continue ${activeCh.title}`;
  }

  const totalCards = CHAPTERS.reduce((s, c) => s + c.cards.length, 0);
  let mastered = 0, review = 0, starred = 0;
  CHAPTERS.forEach(ch => {
    ch.cards.forEach(c => {
      if (state.progress[c.id] === "mastered") mastered++;
      else if (state.progress[c.id] === "review") review++;
      if (state.starred[c.id]) starred++;
    });
  });

  document.getElementById("homeStatMastered").textContent = `${mastered} / ${totalCards}`;
  document.getElementById("homeMasteryBar").style.width = `${totalCards ? (mastered / totalCards) * 100 : 0}%`;
  document.getElementById("homeStatReview").textContent = String(review);
  document.getElementById("homeStatStarred").textContent = String(starred);

  const attemptedIds = Object.keys(state.testHistory);
  document.getElementById("homeStatTests").textContent = String(attemptedIds.length);
  if (attemptedIds.length) {
    const avgAcc = Math.round(
      attemptedIds.reduce((sum, id) => sum + (state.testHistory[id].lastAttempt?.accuracy || 0), 0) / attemptedIds.length
    );
    document.getElementById("homeStatTestsSub").textContent = `Avg. accuracy ${avgAcc}%`;
  } else {
    document.getElementById("homeStatTestsSub").textContent = `${TESTS.length} quiz${TESTS.length === 1 ? "" : "zes"} ready`;
  }

  document.getElementById("homeLibrarySubtitle").textContent = `${CHAPTERS.length} chapters • ${totalCards} high-yield cards`;

  // Subject filter button styles
  document.querySelectorAll("#homeSubjectFilters button[data-home-subject]").forEach(btn => {
    const isSelected = btn.getAttribute("data-home-subject") === state.homeSubject;
    btn.className = `px-3 py-1 rounded-lg text-xs font-medium ${isSelected ? "btn-primary" : "btn-secondary"}`;
  });

  const filteredChapters = state.homeSubject === "all"
    ? CHAPTERS
    : CHAPTERS.filter(c => c.subject === state.homeSubject);

  const grid = document.getElementById("homeChaptersGrid");
  grid.innerHTML = filteredChapters.map(ch => {
    const done = ch.cards.filter(c => state.progress[c.id] === "mastered").length;
    const pct = ch.cards.length ? Math.round((done / ch.cards.length) * 100) : 0;
    const accent = subjectAccentClass(ch.subject);
    return `
      <button type="button" data-open-chapter="${ch.id}" class="surface-interactive rounded-2xl overflow-hidden text-left flex flex-col justify-between">
        <div class="accent-bar ${accent}"></div>
        <div class="p-5 space-y-4 flex-1 flex flex-col justify-between w-full">
          <div class="space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-medium uppercase tracking-wider text-subtle">${escapeHtml(ch.subject)}</span>
              <span class="text-xs text-muted">${ch.cards.length} cards</span>
            </div>
            <h3 class="font-serif-editorial text-lg font-medium leading-snug">${escapeHtml(ch.title)}</h3>
          </div>
          <div class="space-y-1.5 w-full">
            <div class="flex items-center justify-between text-xs text-muted">
              <span>${done} / ${ch.cards.length} mastered</span>
              <span>${pct}%</span>
            </div>
            <div class="w-full h-1 rounded-full overflow-hidden" style="background-color: var(--bg-surface-soft);">
              <div class="h-full transition-all duration-500" style="width: ${pct}%; background-color: var(--success);"></div>
            </div>
          </div>
        </div>
      </button>
    `;
  }).join("");

  // Tests Preview on Home
  const preview = document.getElementById("homeTestsPreview");
  if (!TESTS.length) {
    preview.innerHTML = `
      <div class="col-span-full surface-soft rounded-2xl p-6 text-center text-sm text-muted">
        No quizzes added yet. Ask Gemini to add a JEE quiz on any topic.
      </div>`;
  } else {
    preview.innerHTML = TESTS.slice(0, 2).map(t => renderTestCardHtml(t)).join("");
  }
}

/* ---------- Flashcards Logic & Rendering ---------- */

function getFilteredCards() {
  const ch = getActiveChapter();
  if (!ch) return [];
  const order = ensureOrder(ch);
  const cardMap = new Map(ch.cards.map(c => [c.id, c]));
  const ordered = order.map(id => cardMap.get(id)).filter(Boolean);
  const q = state.search.trim().toLowerCase();

  return ordered.filter(card => {
    if (state.section !== "all" && card.section !== state.section) return false;
    if (state.category !== "all" && card.category !== state.category) return false;

    const st = state.progress[card.id] || "unseen";
    if (state.statusFilter === "unseen" && st !== "unseen") return false;
    if (state.statusFilter === "review" && st !== "review") return false;
    if (state.statusFilter === "mastered" && st !== "mastered") return false;
    if (state.statusFilter === "starred" && !state.starred[card.id]) return false;

    if (q) {
      const sec = getSectionMeta(ch, card.section);
      const hay = [
        card.front, card.headline, card.explanation,
        card.formula, card.exception, card.hook,
        sec.name, card.category
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderChapterControls() {
  const ch = getActiveChapter();
  document.getElementById("searchInput").placeholder = ch.searchPlaceholder || "Search cards, formulas, exceptions...";
  document.getElementById("backFormulaTitle").textContent = ch.formulaTitle || "Key Formula / Equation";

  const select = document.getElementById("chapterSelect");
  select.innerHTML = CHAPTERS.map(c =>
    `<option value="${c.id}" ${c.id === ch.id ? "selected" : ""}>${escapeHtml(c.subject)} — ${escapeHtml(c.title)} (${c.cards.length})</option>`
  ).join("");

  const catSelect = document.getElementById("categoryFilter");
  catSelect.innerHTML = `<option value="all">All Topics</option>` +
    ch.categories.map(cat => `<option value="${escapeHtml(cat)}" ${cat === state.category ? "selected" : ""}>${escapeHtml(cat)}</option>`).join("");

  const hub = document.getElementById("chapterHubList");
  hub.innerHTML = CHAPTERS.map(c => {
    const done = c.cards.filter(card => state.progress[card.id] === "mastered").length;
    const active = c.id === ch.id;
    return `
      <button type="button" data-switch-chapter="${c.id}" class="w-full text-left flex items-center justify-between p-3 rounded-xl transition ${active ? "badge-accent" : "surface-soft hover:opacity-90"}">
        <div class="min-w-0 pr-2">
          <div class="font-medium truncate" style="color: var(--text-primary);">${escapeHtml(c.title)}</div>
          <div class="text-[11px] text-muted">${escapeHtml(c.subject)} &middot; ${done}/${c.cards.length} mastered</div>
        </div>
        <span class="text-[11px] font-medium shrink-0 ${active ? "" : "text-muted"}">
          ${active ? "Active" : `${c.cards.length} cards`}
        </span>
      </button>`;
  }).join("");
}

function renderStats() {
  const ch = getActiveChapter();
  const total = ch.cards.length;
  let mastered = 0, review = 0, starred = 0;
  ch.cards.forEach(c => {
    if (state.progress[c.id] === "mastered") mastered++;
    else if (state.progress[c.id] === "review") review++;
    if (state.starred[c.id]) starred++;
  });

  const pct = total ? Math.round((mastered / total) * 100) : 0;
  document.getElementById("statTotalBadge").textContent = `${total} Cards`;
  document.getElementById("statMastered").textContent = `${mastered} Mastered`;
  document.getElementById("statReview").textContent = `${review} Review`;
  document.getElementById("statStarred").textContent = `${starred} Starred`;
  document.getElementById("masteryPercentText").textContent = `${pct}% mastered`;
  document.getElementById("barMastered").style.width = `${total ? (mastered / total) * 100 : 0}%`;
  document.getElementById("barReview").style.width = `${total ? (review / total) * 100 : 0}%`;
}

function renderSectionPills() {
  const ch = getActiveChapter();
  const container = document.getElementById("sectionPills");
  const allActive = state.section === "all";

  const pillsHtml = [
    `<button data-section="all" class="px-3 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${allActive ? "btn-primary" : "btn-secondary"}">
      <span>${escapeHtml(ch.allLabel || "All Sections")}</span>
      <span class="opacity-70">${ch.cards.length}</span>
    </button>`
  ];

  ch.sections.forEach(sec => {
    const count = ch.cards.filter(c => c.section === sec.key).length;
    const active = state.section === sec.key;
    pillsHtml.push(`
      <button data-section="${sec.key}" class="px-3 py-1.5 rounded-lg text-xs font-medium transition inline-flex items-center gap-1.5 ${active ? "btn-primary" : "btn-secondary"}">
        <span>${escapeHtml(sec.short)}</span>
        <span class="opacity-70">${count}</span>
      </button>
    `);
  });

  container.innerHTML = pillsHtml.join("");
}

function renderViewToggle() {
  const btnDeck = document.getElementById("btnViewDeck");
  const btnGrid = document.getElementById("btnViewGrid");
  const deckView = document.getElementById("deckView");
  const gridView = document.getElementById("gridView");

  const isDeck = state.viewMode === "deck";
  btnDeck.classList.toggle("is-active", isDeck);
  btnGrid.classList.toggle("is-active", !isDeck);
  deckView.classList.toggle("hidden", !isDeck);
  gridView.classList.toggle("hidden", isDeck);
}

function renderDeck(filtered) {
  const ch = getActiveChapter();
  const emptyEl = document.getElementById("emptyDeckState");
  const stageEl = document.getElementById("cardStage");

  if (filtered.length === 0) {
    emptyEl.classList.remove("hidden");
    stageEl.classList.add("hidden");
    return;
  }

  emptyEl.classList.add("hidden");
  stageEl.classList.remove("hidden");

  if (state.currentIndex >= filtered.length) state.currentIndex = 0;
  if (state.currentIndex < 0) state.currentIndex = filtered.length - 1;

  const card = filtered[state.currentIndex];
  const meta = getSectionMeta(ch, card.section);
  const status = state.progress[card.id] || "unseen";
  const isStarred = !!state.starred[card.id];
  const accent = subjectAccentClass(ch.subject);

  document.getElementById("deckCounter").textContent = `Card ${state.currentIndex + 1} of ${filtered.length}`;

  const starBtn = document.getElementById("btnStarCurrent");
  const starLabel = document.getElementById("starCurrentLabel");
  if (isStarred) {
    starBtn.classList.add("badge-accent");
    starLabel.textContent = "Starred";
  } else {
    starBtn.classList.remove("badge-accent");
    starLabel.textContent = "Star";
  }

  document.getElementById("flashcardInner").classList.toggle("is-flipped", state.isFlipped);
  const frontFaceEl = document.getElementById("cardFrontFace");
  const secGrad = meta.grad || "grad-all";
  if (state.themeStyle === "vibrant") {
    frontFaceEl.className = `flashcard-face flashcard-front surface-card overflow-hidden flex flex-col justify-between vibrant-face ${secGrad}`;
    document.getElementById("frontAccentBar").className = `card-top-bar ${secGrad}`;
    document.getElementById("backAccentStrip").className = `card-top-bar ${secGrad}`;
  } else {
    frontFaceEl.className = "flashcard-face flashcard-front surface-card overflow-hidden flex flex-col justify-between";
    document.getElementById("frontAccentBar").className = `card-top-bar ${secGrad}`;
    document.getElementById("backAccentStrip").className = `card-top-bar ${secGrad}`;
  }

  document.getElementById("frontGroupBadge").textContent = meta.name;
  document.getElementById("frontCatBadge").textContent = card.category;
  document.getElementById("frontDiffBadge").textContent = card.difficulty;
  document.getElementById("frontQuestion").innerHTML = formatMath(card.front);

  const hintBox = document.getElementById("frontHintBox");
  document.getElementById("frontHintText").innerHTML = formatMath(card.hint);
  hintBox.classList.toggle("hidden", !state.showHint);
  document.getElementById("hintBtnLabel").textContent = state.showHint ? "Hide Hint" : "Show Hint";

  document.getElementById("backGroupLabel").textContent = meta.name;
  document.getElementById("backCatLabel").textContent = card.category;
  document.getElementById("backHeadline").innerHTML = formatMath(card.headline);
  document.getElementById("backExplanation").innerHTML = formatMath(card.explanation);
  document.getElementById("backFormula").innerHTML = formatMath(card.formula);
  document.getElementById("backException").innerHTML = formatMath(card.exception);
  document.getElementById("backHook").innerHTML = formatMath(card.hook);

  const imgWrap = document.getElementById("backImageWrap");
  const imgEl = document.getElementById("backImage");
  const imgCap = document.getElementById("backImageCaption");
  const imgBadge = document.getElementById("backImageBadge");
  if (imgWrap && imgEl && imgCap) {
    if (card.image) {
      imgEl.src = card.image;
      const isDiagram = (card.imageBadge || "").toLowerCase().includes("diagram") || card.image.includes("ray_");
      imgEl.className = isDiagram
        ? "w-full max-h-72 object-contain block bg-[#FCFBF8]"
        : "w-full max-h-60 object-cover block";
      if (imgBadge) imgBadge.textContent = card.imageBadge || "Lab Observation";
      imgCap.innerHTML = formatMath(card.imageCaption || "Visual reference");
      imgWrap.classList.remove("hidden");
    } else {
      imgEl.src = "";
      imgWrap.classList.add("hidden");
    }
  }

  const statusPill = document.getElementById("backStatusPill");
  if (status === "mastered") {
    statusPill.textContent = "Mastered";
    statusPill.className = "px-2.5 py-0.5 rounded-md text-xs font-medium badge-success shrink-0";
  } else if (status === "review") {
    statusPill.textContent = "Needs Review";
    statusPill.className = "px-2.5 py-0.5 rounded-md text-xs font-medium badge-warning shrink-0";
  } else {
    statusPill.textContent = "Unrated";
    statusPill.className = "px-2.5 py-0.5 rounded-md text-xs font-medium badge-neutral shrink-0";
  }

  // Populate next card peeking underneath the active card
  const underlay = document.getElementById("nextCardUnderlay");
  if (underlay) {
    if (filtered.length > 1) {
      const nextCard = filtered[(state.currentIndex + 1) % filtered.length];
      const nextMeta = getSectionMeta(ch, nextCard.section);
      underlay.classList.remove("hidden");
      document.getElementById("underlayAccentBar").className = `accent-bar ${accent}`;
      document.getElementById("underlayGroupBadge").textContent = nextMeta.name;
      document.getElementById("underlayDiffBadge").textContent = nextCard.difficulty;
      document.getElementById("underlayQuestion").innerHTML = formatMath(nextCard.front);
      underlay.style.transform = "";
      underlay.style.opacity = "";
    } else {
      underlay.classList.add("hidden");
    }
  }
}

function renderGrid(filtered) {
  const ch = getActiveChapter();
  document.getElementById("gridCountTitle").textContent = `Showing ${filtered.length} flashcard${filtered.length === 1 ? "" : "s"}`;
  document.getElementById("btnExpandAll").textContent = state.expandAllGrid ? "Collapse All" : "Expand All Explanations";
  const grid = document.getElementById("cardsGrid");

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full surface-card rounded-2xl p-10 text-center space-y-2">
        <p class="font-medium">No flashcards match these filters.</p>
        <p class="text-sm text-muted">Clear your search or switch sections to view all cards.</p>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((card, idx) => {
    const meta = getSectionMeta(ch, card.section);
    const st = state.progress[card.id];
    const star = !!state.starred[card.id];
    const statusBadge = st === "mastered"
      ? `<span class="px-2 py-0.5 rounded text-[11px] font-medium badge-success">Mastered</span>`
      : st === "review"
        ? `<span class="px-2 py-0.5 rounded text-[11px] font-medium badge-warning">Review</span>`
        : "";

    const secGrad = meta.grad || "grad-all";
    return `
      <article class="surface-card rounded-2xl overflow-hidden flex flex-col justify-between">
        <div class="card-top-bar ${secGrad}"></div>
        <div class="p-4 flex-1 flex flex-col justify-between space-y-3">
        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-medium text-subtle">${escapeHtml(meta.short)} &middot; ${escapeHtml(card.category)}</span>
            <div class="flex items-center gap-1.5 shrink-0">
              ${statusBadge}
              <button type="button" data-action="star-grid" data-id="${card.id}" class="p-1 rounded-md btn-ghost" title="Bookmark">
                <i data-lucide="star" class="w-3.5 h-3.5" style="${star ? "color: var(--accent); fill: var(--accent);" : ""}"></i>
              </button>
            </div>
          </div>

          <h3 class="font-serif-editorial text-base font-medium leading-snug">${formatMath(card.front)}</h3>

          <div class="grid-answer ${state.expandAllGrid ? "" : "hidden"} pt-3 border-t border-subtle space-y-2.5 text-xs leading-relaxed">
            <p class="font-medium" style="color: var(--accent);">${formatMath(card.headline)}</p>
            <p class="text-muted">${formatMath(card.explanation)}</p>
            <div class="p-2.5 rounded-lg surface-soft font-chem text-[11px] whitespace-pre-line">${formatMath(card.formula)}</div>
            ${card.image ? `<figure class="rounded-lg overflow-hidden border border-subtle"><img src="${escapeHtml(card.image)}" alt="${escapeHtml(card.imageBadge || "Visual reference")}" class="w-full ${card.image.includes("ray_") ? "h-44 object-contain bg-[#FCFBF8]" : "h-36 object-cover"}" loading="lazy" /><figcaption class="px-2.5 py-1.5 text-[11px] text-muted">${formatMath(card.imageCaption || "")}</figcaption></figure>` : ""}
            <p class="p-2.5 rounded-lg" style="background-color: var(--warning-soft);"><strong style="color: var(--warning);">Trap:</strong> ${formatMath(card.exception)}</p>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-2.5 border-t border-subtle">
          <button type="button" data-action="toggle-grid-ans" class="text-xs font-medium hover:underline" style="color: var(--accent);">
            ${state.expandAllGrid ? "Hide Explanation" : "Show Explanation"}
          </button>
          <button type="button" data-action="open-in-deck" data-idx="${idx}" class="btn-secondary px-2.5 py-1 rounded-lg text-xs font-medium">
            Study &rarr;
          </button>
        </div>
        </div>
      </article>
    `;
  }).join("");
}

function isChapterShuffled(ch) {
  const order = ensureOrder(ch);
  return ch.cards.some((c, i) => order[i] !== c.id);
}

function renderOrderButton() {
  const btn = document.getElementById("btnUnshuffle");
  if (!btn) return;
  const shuffled = isChapterShuffled(getActiveChapter());
  btn.classList.toggle("badge-accent", shuffled);
}

function switchChapter(newId, keepFilter = false) {
  if (!CHAPTERS.some(c => c.id === newId)) return;
  state.chapterId = newId;
  state.section = "all";
  state.category = "all";
  if (!keepFilter) state.statusFilter = "all";
  state.search = "";
  state.currentIndex = 0;
  state.isFlipped = false;
  state.showHint = false;
  document.getElementById("searchInput").value = "";
  document.getElementById("btnClearSearch").classList.add("hidden");
  document.getElementById("statusFilter").value = state.statusFilter;
  saveState();
  renderAll();
}

function flipCard() {
  state.isFlipped = !state.isFlipped;
  renderAll();
}

function navigate(delta) {
  const filtered = getFilteredCards();
  if (!filtered.length) return;
  state.currentIndex = (state.currentIndex + delta + filtered.length) % filtered.length;
  state.isFlipped = false;
  state.showHint = false;
  saveState();
  renderAll();
}

function rateCurrent(status) {
  const filtered = getFilteredCards();
  if (!filtered.length) return;
  const card = filtered[state.currentIndex];
  state.progress[card.id] = status;
  saveState();
  showToast(status === "mastered" ? "Marked as Mastered" : "Added to Needs Review");

  const nextFiltered = getFilteredCards();
  if (nextFiltered.length > 0) {
    if (state.statusFilter === "all") {
      state.currentIndex = (state.currentIndex + 1) % nextFiltered.length;
    } else if (state.currentIndex >= nextFiltered.length) {
      state.currentIndex = 0;
    }
  }
  state.isFlipped = false;
  state.showHint = false;
  saveState();
  renderAll();
}


function resetSwipeVisuals() {
  const shell = document.getElementById("swipeCardShell");
  const badgeR = document.getElementById("swipeBadgeRight");
  const badgeL = document.getElementById("swipeBadgeLeft");
  const underlay = document.getElementById("nextCardUnderlay");
  if (shell) {
    shell.classList.remove("is-dragging", "is-returning", "is-flying-right", "is-flying-left");
    shell.style.transform = "";
    shell.style.opacity = "";
  }
  if (badgeR) badgeR.style.opacity = "0";
  if (badgeL) badgeL.style.opacity = "0";
  if (underlay) {
    underlay.style.transform = "";
    underlay.style.opacity = "";
  }
}

function triggerSwipeRate(direction) {
  if (swipeAnimating) return;
  const filtered = getFilteredCards();
  if (!filtered.length) return;

  const shell = document.getElementById("swipeCardShell");
  const badgeR = document.getElementById("swipeBadgeRight");
  const badgeL = document.getElementById("swipeBadgeLeft");
  const underlay = document.getElementById("nextCardUnderlay");

  if (!shell) {
    rateCurrent(direction === "right" ? "mastered" : "review");
    return;
  }

  swipeAnimating = true;
  shell.classList.remove("is-dragging", "is-returning");
  if (direction === "right") {
    if (badgeR) badgeR.style.opacity = "1";
    if (badgeL) badgeL.style.opacity = "0";
    shell.classList.add("is-flying-right");
  } else {
    if (badgeL) badgeL.style.opacity = "1";
    if (badgeR) badgeR.style.opacity = "0";
    shell.classList.add("is-flying-left");
  }

  if (underlay && !underlay.classList.contains("hidden")) {
    underlay.style.transform = "translateY(0px) scale(1)";
    underlay.style.opacity = "1";
  }

  setTimeout(() => {
    rateCurrent(direction === "right" ? "mastered" : "review");
    resetSwipeVisuals();
    swipeAnimating = false;
  }, 270);
}

function initSwipeDeck() {
  const shell = document.getElementById("swipeCardShell");
  const badgeR = document.getElementById("swipeBadgeRight");
  const badgeL = document.getElementById("swipeBadgeLeft");
  const underlay = document.getElementById("nextCardUnderlay");
  if (!shell) return;

  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let dx = 0;
  let dragging = false;
  let axisLocked = null; // "x" | "y" | null

  shell.addEventListener("pointerdown", (e) => {
    if (swipeAnimating || state.page !== "flashcards" || state.viewMode !== "deck") return;
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest("button")) return;

    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = Date.now();
    dx = 0;
    dragging = false;
    axisLocked = null;
  });

  shell.addEventListener("pointermove", (e) => {
    if (pointerId === null || e.pointerId !== pointerId) return;
    const curDx = e.clientX - startX;
    const curDy = e.clientY - startY;

    if (!axisLocked) {
      if (Math.abs(curDx) < 8 && Math.abs(curDy) < 8) return;
      if (Math.abs(curDx) > Math.abs(curDy)) {
        axisLocked = "x";
        dragging = true;
        shell.classList.add("is-dragging");
        shell.classList.remove("is-returning");
        try { shell.setPointerCapture(pointerId); } catch (_) {}
      } else {
        axisLocked = "y";
        pointerId = null;
        return;
      }
    }

    if (!dragging) return;
    dx = curDx;
    const rot = Math.max(-16, Math.min(16, dx * 0.045));
    shell.style.transform = `translateX(${dx}px) rotate(${rot}deg)`;

    const progress = Math.min(1, Math.abs(dx) / 115);
    if (dx > 16) {
      if (badgeR) badgeR.style.opacity = String(progress);
      if (badgeL) badgeL.style.opacity = "0";
    } else if (dx < -16) {
      if (badgeL) badgeL.style.opacity = String(progress);
      if (badgeR) badgeR.style.opacity = "0";
    } else {
      if (badgeR) badgeR.style.opacity = "0";
      if (badgeL) badgeL.style.opacity = "0";
    }

    if (underlay && !underlay.classList.contains("hidden")) {
      const scale = 0.955 + 0.045 * progress;
      const ty = 12 * (1 - progress);
      const op = 0.58 + 0.42 * progress;
      underlay.style.transition = "none";
      underlay.style.transform = `translateY(${ty}px) scale(${scale})`;
      underlay.style.opacity = String(op);
    }
  });

  const finishDrag = (e) => {
    if (pointerId === null || (e && e.pointerId !== undefined && e.pointerId !== pointerId)) return;
    const wasDragging = dragging;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = Math.abs(dx) / elapsed;
    const finalDx = dx;

    pointerId = null;
    dragging = false;
    axisLocked = null;

    if (!wasDragging) return;

    suppressNextCardClick = true;
    setTimeout(() => { suppressNextCardClick = false; }, 120);

    if (underlay) underlay.style.transition = "";

    const passedThreshold = Math.abs(finalDx) >= 95 || (Math.abs(finalDx) >= 48 && velocity > 0.45);
    if (passedThreshold) {
      triggerSwipeRate(finalDx > 0 ? "right" : "left");
    } else {
      shell.classList.remove("is-dragging");
      shell.classList.add("is-returning");
      shell.style.transform = "";
      if (badgeR) badgeR.style.opacity = "0";
      if (badgeL) badgeL.style.opacity = "0";
      if (underlay) {
        underlay.style.transform = "";
        underlay.style.opacity = "";
      }
      setTimeout(() => shell.classList.remove("is-returning"), 330);
    }
  };

  shell.addEventListener("pointerup", finishDrag);
  shell.addEventListener("pointercancel", finishDrag);
}

function toggleStar(cardId) {
  if (state.starred[cardId]) {
    delete state.starred[cardId];
    showToast("Removed from Starred");
  } else {
    state.starred[cardId] = true;
    showToast("Saved to Starred");
  }
  saveState();
  renderAll();
}

function shuffleDeck() {
  const ch = getActiveChapter();
  const arr = [...ensureOrder(ch)];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  state.orders[ch.id] = arr;
  state.currentIndex = 0;
  state.isFlipped = false;
  state.showHint = false;
  saveState();
  showToast("Deck shuffled");
  renderAll();
}

function unshuffleDeck() {
  const ch = getActiveChapter();
  const wasShuffled = isChapterShuffled(ch);
  state.orders[ch.id] = ch.cards.map(c => c.id);
  state.currentIndex = 0;
  state.isFlipped = false;
  state.showHint = false;
  saveState();
  showToast(wasShuffled ? "Restored original order" : "Already in original order");
  renderAll();
}

/* ---------- Tests Section Logic & Rendering ---------- */

function renderTestCardHtml(t) {
  const hist = state.testHistory[t.id];
  const accent = subjectAccentClass(t.subject);
  const marking = t.marking || { correct: 4, wrong: -1 };
  const maxScore = t.questions.length * marking.correct;

  return `
    <article class="surface-interactive rounded-2xl overflow-hidden flex flex-col justify-between">
      <div class="accent-bar ${accent}"></div>
      <div class="p-5 flex-1 flex flex-col justify-between space-y-4">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="flex items-center gap-1.5">
              <span class="px-2 py-0.5 rounded text-[11px] font-medium badge-neutral">${escapeHtml(t.exam || "JEE Main")}</span>
              <span class="text-xs text-muted">${escapeHtml(t.subject)}</span>
            </div>
            ${hist
              ? `<span class="px-2 py-0.5 rounded text-[11px] font-medium badge-success">Best: ${hist.bestScore}/${maxScore}</span>`
              : `<span class="text-[11px] text-subtle">${escapeHtml(t.difficulty || "Standard")}</span>`}
          </div>
          <h3 class="font-serif-editorial text-lg font-medium leading-snug">${escapeHtml(t.title)}</h3>
          <p class="text-xs sm:text-sm text-muted leading-relaxed">${escapeHtml(t.description || "")}</p>
        </div>

        <div class="space-y-3 pt-2 border-t border-subtle">
          <div class="flex items-center gap-3 text-xs text-subtle">
            <span>${t.questions.length} questions</span>
            <span>&middot;</span>
            <span>${t.durationMinutes || 15} min</span>
            <span>&middot;</span>
            <span class="font-chem">+${marking.correct}/${marking.wrong}</span>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" data-start-test="${t.id}" class="btn-primary px-3.5 py-1.5 rounded-xl text-xs font-medium">
              ${hist ? "Retake Test" : "Start Test"}
            </button>
            ${hist && hist.lastAttempt
              ? `<button type="button" data-review-test="${t.id}" class="btn-secondary px-3.5 py-1.5 rounded-xl text-xs font-medium">Review Last</button>`
              : ""}
          </div>
        </div>
      </div>
    </article>
  `;
}

function showTestSubView(mode) {
  document.getElementById("testsLibraryView").classList.toggle("hidden", mode !== "library");
  document.getElementById("testRunnerView").classList.toggle("hidden", mode !== "runner");
  document.getElementById("testResultView").classList.toggle("hidden", mode !== "result");
}

function renderTestsLibrary() {
  document.querySelectorAll("#testSubjectFilters button[data-test-subject]").forEach(btn => {
    const selected = btn.getAttribute("data-test-subject") === state.testSubject;
    btn.className = `px-3 py-1 rounded-lg text-xs font-medium ${selected ? "btn-primary" : "btn-secondary"}`;
  });

  const filtered = state.testSubject === "all"
    ? TESTS
    : TESTS.filter(t => t.subject === state.testSubject);

  const grid = document.getElementById("testsGrid");
  if (!filtered.length) {
    grid.innerHTML = `
      <div class="col-span-full surface-card rounded-2xl p-10 text-center space-y-2">
        <h3 class="font-serif-editorial text-lg font-medium">No tests in this category yet</h3>
        <p class="text-sm text-muted">Ask Gemini to add a quiz on any JEE chapter and it will appear here.</p>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map(t => renderTestCardHtml(t)).join("");
}

function startTest(testId) {
  const test = TESTS.find(t => t.id === testId);
  if (!test) return;

  if (state.page !== "tests") setPage("tests");

  if (activeTest.timerId) clearInterval(activeTest.timerId);
  activeTest = {
    test,
    qIndex: 0,
    answers: {},
    flagged: {},
    secondsLeft: (test.durationMinutes || 15) * 60,
    elapsedSeconds: 0,
    timerId: null,
    resultFilter: "all",
    lastResult: null
  };

  showTestSubView("runner");
  renderTestRunner();

  activeTest.timerId = setInterval(() => {
    activeTest.secondsLeft = Math.max(0, activeTest.secondsLeft - 1);
    activeTest.elapsedSeconds += 1;
    const timerEl = document.getElementById("runnerTimer");
    if (timerEl) timerEl.textContent = formatTime(activeTest.secondsLeft);
    if (activeTest.secondsLeft <= 0) {
      submitTest(true);
    }
  }, 1000);
}

function renderTestRunner() {
  const t = activeTest.test;
  if (!t) return;
  const q = t.questions[activeTest.qIndex];
  const marking = t.marking || { correct: 4, wrong: -1 };

  document.getElementById("runnerTestTitle").textContent = t.title;
  document.getElementById("runnerTestMeta").textContent = `${t.exam || "JEE Main"} • ${t.subject}`;
  document.getElementById("runnerTimer").textContent = formatTime(activeTest.secondsLeft);
  document.getElementById("runnerQNumber").textContent = `Question ${activeTest.qIndex + 1} of ${t.questions.length}`;
  document.getElementById("runnerQTopic").textContent = q.topic || t.subject;
  document.getElementById("runnerQMarking").textContent = `+${marking.correct} / ${marking.wrong}`;
  document.getElementById("runnerQPrompt").innerHTML = formatMath(q.prompt);

  const optionsList = document.getElementById("runnerOptionsList");
  const numWrap = document.getElementById("runnerNumericalWrap");
  const numInput = document.getElementById("runnerNumericalInput");

  if (q.type === "numerical") {
    optionsList.classList.add("hidden");
    numWrap.classList.remove("hidden");
    numInput.value = activeTest.answers[q.id] ?? "";
  } else {
    numWrap.classList.add("hidden");
    optionsList.classList.remove("hidden");
    const letters = ["A", "B", "C", "D", "E"];
    const selectedIdx = activeTest.answers[q.id];
    optionsList.innerHTML = (q.options || []).map((opt, idx) => {
      const isSel = selectedIdx === idx;
      return `
        <button type="button" data-select-opt="${idx}" class="quiz-option ${isSel ? "is-selected" : ""} w-full text-left px-4 py-3.5 rounded-xl flex items-start gap-3 text-sm">
          <span class="w-6 h-6 rounded-md text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 ${isSel ? "btn-accent" : "surface-soft text-muted"}">
            ${letters[idx] || idx + 1}
          </span>
          <span class="leading-relaxed">${formatMath(opt)}</span>
        </button>`;
    }).join("");
  }

  const isFlagged = !!activeTest.flagged[q.id];
  document.getElementById("flagBtnLabel").textContent = isFlagged ? "Marked" : "Mark for Review";
  document.getElementById("btnFlagQuestion").classList.toggle("badge-warning", isFlagged);

  document.getElementById("btnTestPrev").disabled = activeTest.qIndex === 0;
  document.getElementById("btnTestPrev").style.opacity = activeTest.qIndex === 0 ? "0.45" : "1";
  document.getElementById("btnTestNext").textContent = activeTest.qIndex === t.questions.length - 1 ? "Review & Submit" : "Next";

  const answeredCount = t.questions.filter(item => {
    const v = activeTest.answers[item.id];
    return v !== undefined && v !== "";
  }).length;
  document.getElementById("runnerAnsweredCount").textContent = `${answeredCount} / ${t.questions.length} answered`;

  const palette = document.getElementById("runnerPalette");
  palette.innerHTML = t.questions.map((item, idx) => {
    const val = activeTest.answers[item.id];
    const hasAns = val !== undefined && val !== "";
    const flagged = !!activeTest.flagged[item.id];
    const isCurrent = idx === activeTest.qIndex;

    let style = "background-color: var(--bg-surface-soft); color: var(--text-secondary);";
    if (flagged) style = "background-color: var(--warning-soft); color: var(--warning);";
    else if (hasAns) style = "background-color: var(--text-primary); color: var(--bg-page);";

    const ring = isCurrent ? "outline: 2px solid var(--accent); outline-offset: 1px;" : "";
    return `
      <button type="button" data-jump-q="${idx}" class="h-9 rounded-lg text-xs font-medium transition" style="${style} ${ring}">
        ${idx + 1}
      </button>`;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

function submitTest(autoSubmitted = false) {
  const t = activeTest.test;
  if (!t) return;
  if (activeTest.timerId) {
    clearInterval(activeTest.timerId);
    activeTest.timerId = null;
  }

  const marking = t.marking || { correct: 4, wrong: -1 };
  let score = 0, correct = 0, wrong = 0, unattempted = 0;

  const details = t.questions.map(q => {
    const userAns = activeTest.answers[q.id];
    const isUnattempted = userAns === undefined || userAns === "";
    let isCorrect = false;

    if (isUnattempted) {
      unattempted++;
    } else if (q.type === "numerical") {
      const numU = parseFloat(String(userAns).trim());
      const numC = parseFloat(String(q.answer).trim());
      const tol = typeof q.tolerance === "number" ? q.tolerance : 0.01;
      isCorrect = !Number.isNaN(numU) && Math.abs(numU - numC) <= tol;
      if (isCorrect) { correct++; score += marking.correct; }
      else { wrong++; score += marking.wrong; }
    } else {
      isCorrect = userAns === q.answerIndex;
      if (isCorrect) { correct++; score += marking.correct; }
      else { wrong++; score += marking.wrong; }
    }

    return {
      qId: q.id,
      userAns,
      status: isUnattempted ? "unattempted" : isCorrect ? "correct" : "wrong"
    };
  });

  const attempted = correct + wrong;
  const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;
  const maxScore = t.questions.length * marking.correct;

  const result = {
    testId: t.id,
    score,
    maxScore,
    correct,
    wrong,
    unattempted,
    accuracy,
    elapsedSeconds: activeTest.elapsedSeconds,
    details,
    completedAt: new Date().toISOString()
  };

  const prev = state.testHistory[t.id];
  state.testHistory[t.id] = {
    bestScore: prev ? Math.max(prev.bestScore, score) : score,
    maxScore,
    lastAttempt: result
  };
  saveTestHistory();

  activeTest.lastResult = result;
  activeTest.resultFilter = "all";
  showTestSubView("result");
  renderTestResult();
  showToast(autoSubmitted ? "Time's up — test submitted" : "Test submitted");
}

function openLastAttempt(testId) {
  const test = TESTS.find(t => t.id === testId);
  const hist = state.testHistory[testId];
  if (!test || !hist || !hist.lastAttempt) return;
  if (state.page !== "tests") setPage("tests");
  activeTest.test = test;
  activeTest.lastResult = hist.lastAttempt;
  activeTest.resultFilter = "all";
  showTestSubView("result");
  renderTestResult();
}

function renderTestResult() {
  const t = activeTest.test;
  const res = activeTest.lastResult;
  if (!t || !res) return;

  document.getElementById("resultTestTitle").textContent = t.title;
  document.getElementById("resScore").textContent = `${res.score} / ${res.maxScore}`;
  document.getElementById("resAccuracy").textContent = `${res.accuracy}%`;
  document.getElementById("resCorrect").textContent = String(res.correct);
  document.getElementById("resWrong").textContent = String(res.wrong);
  document.getElementById("resTime").textContent = formatTime(res.elapsedSeconds);

  document.querySelectorAll("#resultFilterPills button[data-res-filter]").forEach(btn => {
    const active = btn.getAttribute("data-res-filter") === activeTest.resultFilter;
    btn.className = `px-3 py-1 rounded-lg text-xs font-medium ${active ? "btn-primary" : "btn-secondary"}`;
  });

  const letters = ["A", "B", "C", "D", "E"];
  const reviewList = document.getElementById("resultReviewList");

  const rows = t.questions.map((q, idx) => ({
    q,
    idx,
    detail: res.details.find(d => d.qId === q.id) || { status: "unattempted" }
  })).filter(r => activeTest.resultFilter === "all" || r.detail.status === activeTest.resultFilter);

  if (!rows.length) {
    reviewList.innerHTML = `<div class="surface-soft rounded-2xl p-6 text-center text-sm text-muted">No questions in this filter.</div>`;
    return;
  }

  reviewList.innerHTML = rows.map(({ q, idx, detail }) => {
    const badge = detail.status === "correct"
      ? `<span class="px-2 py-0.5 rounded text-xs font-medium badge-success">Correct</span>`
      : detail.status === "wrong"
        ? `<span class="px-2 py-0.5 rounded text-xs font-medium badge-danger">Incorrect</span>`
        : `<span class="px-2 py-0.5 rounded text-xs font-medium badge-neutral">Unattempted</span>`;

    let answerHtml = "";
    if (q.type === "numerical") {
      answerHtml = `
        <div class="flex flex-wrap gap-4 text-xs">
          <span><strong class="text-muted">Your Answer:</strong> <span class="font-chem">${detail.userAns !== undefined && detail.userAns !== "" ? escapeHtml(detail.userAns) : "—"}</span></span>
          <span><strong style="color: var(--success);">Correct Answer:</strong> <span class="font-chem">${escapeHtml(q.answer)}</span></span>
        </div>`;
    } else {
      answerHtml = `<div class="space-y-1.5">` + (q.options || []).map((opt, oi) => {
        const isCorrectOpt = oi === q.answerIndex;
        const isUserOpt = oi === detail.userAns;
        let cls = "surface-soft";
        if (isCorrectOpt) cls = "quiz-option is-correct";
        else if (isUserOpt && !isCorrectOpt) cls = "quiz-option is-wrong";
        return `
          <div class="px-3.5 py-2.5 rounded-xl text-xs sm:text-sm flex items-start gap-2.5 ${cls}">
            <span class="font-semibold shrink-0">${letters[oi]}.</span>
            <span class="flex-1">${formatMath(opt)}</span>
            ${isCorrectOpt ? `<span class="text-[11px] font-medium shrink-0" style="color: var(--success);">Correct</span>` : ""}
            ${isUserOpt && !isCorrectOpt ? `<span class="text-[11px] font-medium shrink-0" style="color: var(--danger);">Your choice</span>` : ""}
          </div>`;
      }).join("") + `</div>`;
    }

    return `
      <article class="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-xs font-medium text-muted">Question ${idx + 1} &middot; ${escapeHtml(q.topic || t.subject)}</span>
          ${badge}
        </div>
        <h4 class="font-serif-editorial text-lg font-medium leading-snug">${formatMath(q.prompt)}</h4>
        ${answerHtml}
        <div class="p-3.5 rounded-xl surface-soft text-xs sm:text-sm text-muted leading-relaxed">
          <span class="font-semibold" style="color: var(--text-primary);">Explanation:</span> ${formatMath(q.explanation || "")}
        </div>
      </article>
    `;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

/* ---------- Master Render ---------- */

function renderAll() {
  if (!CHAPTERS.length) return;

  if (state.page === "home") {
    renderHome();
  } else if (state.page === "flashcards") {
    renderChapterControls();
    const filtered = getFilteredCards();
    renderStats();
    renderSectionPills();
    renderOrderButton();
    renderViewToggle();
    if (state.viewMode === "deck") renderDeck(filtered);
    else renderGrid(filtered);
  } else if (state.page === "tests") {
    if (!activeTest.test) {
      showTestSubView("library");
      renderTestsLibrary();
    }
  } else if (state.page === "themes") {
    renderThemesView();
  }

  if (window.lucide) lucide.createIcons();
}

/* ---------- Events ---------- */

function bindEvents() {
  // Top nav
  document.getElementById("btnBrandHome").addEventListener("click", () => {
    activeTest.test = null;
    setPage("home");
  });
  document.querySelectorAll("nav button[data-nav]").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-nav");
      if (target === "tests") {
        activeTest.test = null;
        showTestSubView("library");
      }
      setPage(target);
    });
  });

  // Home CTAs
  document.getElementById("btnHomeContinue").addEventListener("click", () => setPage("flashcards"));
  document.getElementById("btnHomeOpenTests").addEventListener("click", () => {
    activeTest.test = null;
    showTestSubView("library");
    setPage("tests");
  });
  document.getElementById("btnHomeSeeAllTests").addEventListener("click", () => {
    activeTest.test = null;
    showTestSubView("library");
    setPage("tests");
  });
  document.getElementById("btnHomeTestsMetric").addEventListener("click", () => {
    activeTest.test = null;
    showTestSubView("library");
    setPage("tests");
  });

  document.getElementById("btnHomeReviewQueue").addEventListener("click", () => {
    const chWithReview = CHAPTERS.find(ch => ch.cards.some(c => state.progress[c.id] === "review")) || getActiveChapter();
    state.statusFilter = "review";
    switchChapter(chWithReview.id, true);
    setPage("flashcards");
  });

  document.getElementById("btnHomeStarredQueue").addEventListener("click", () => {
    const chWithStar = CHAPTERS.find(ch => ch.cards.some(c => state.starred[c.id])) || getActiveChapter();
    state.statusFilter = "starred";
    switchChapter(chWithStar.id, true);
    setPage("flashcards");
  });

  document.getElementById("homeSubjectFilters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-home-subject]");
    if (!btn) return;
    state.homeSubject = btn.getAttribute("data-home-subject");
    renderHome();
  });

  document.getElementById("homeChaptersGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-open-chapter]");
    if (!btn) return;
    switchChapter(btn.getAttribute("data-open-chapter"));
    setPage("flashcards");
  });

  // Shared test card click handler (Home preview + Tests library)
  const handleTestCardClick = (e) => {
    const startBtn = e.target.closest("button[data-start-test]");
    if (startBtn) {
      startTest(startBtn.getAttribute("data-start-test"));
      return;
    }
    const reviewBtn = e.target.closest("button[data-review-test]");
    if (reviewBtn) {
      openLastAttempt(reviewBtn.getAttribute("data-review-test"));
    }
  };
  document.getElementById("homeTestsPreview").addEventListener("click", handleTestCardClick);
  document.getElementById("testsGrid").addEventListener("click", handleTestCardClick);

  document.getElementById("testSubjectFilters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-test-subject]");
    if (!btn) return;
    state.testSubject = btn.getAttribute("data-test-subject");
    renderTestsLibrary();
  });

  // Test Runner Controls
  document.getElementById("btnExitTest").addEventListener("click", () => {
    if (activeTest.timerId) {
      clearInterval(activeTest.timerId);
      activeTest.timerId = null;
    }
    activeTest.test = null;
    showTestSubView("library");
    renderTestsLibrary();
  });

  document.getElementById("runnerOptionsList").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-select-opt]");
    if (!btn || !activeTest.test) return;
    const q = activeTest.test.questions[activeTest.qIndex];
    activeTest.answers[q.id] = Number(btn.getAttribute("data-select-opt"));
    renderTestRunner();
  });

  document.getElementById("runnerNumericalInput").addEventListener("input", (e) => {
    if (!activeTest.test) return;
    const q = activeTest.test.questions[activeTest.qIndex];
    activeTest.answers[q.id] = e.target.value;
    const answeredCount = activeTest.test.questions.filter(item => {
      const v = activeTest.answers[item.id];
      return v !== undefined && v !== "";
    }).length;
    document.getElementById("runnerAnsweredCount").textContent = `${answeredCount} / ${activeTest.test.questions.length} answered`;
  });

  document.getElementById("btnClearResponse").addEventListener("click", () => {
    if (!activeTest.test) return;
    const q = activeTest.test.questions[activeTest.qIndex];
    delete activeTest.answers[q.id];
    renderTestRunner();
  });

  document.getElementById("btnFlagQuestion").addEventListener("click", () => {
    if (!activeTest.test) return;
    const q = activeTest.test.questions[activeTest.qIndex];
    if (activeTest.flagged[q.id]) delete activeTest.flagged[q.id];
    else activeTest.flagged[q.id] = true;
    renderTestRunner();
  });

  document.getElementById("btnTestPrev").addEventListener("click", () => {
    if (!activeTest.test || activeTest.qIndex === 0) return;
    activeTest.qIndex--;
    renderTestRunner();
  });

  document.getElementById("btnTestNext").addEventListener("click", () => {
    if (!activeTest.test) return;
    if (activeTest.qIndex < activeTest.test.questions.length - 1) {
      activeTest.qIndex++;
      renderTestRunner();
    } else {
      submitTest(false);
    }
  });

  document.getElementById("btnSubmitTest").addEventListener("click", () => submitTest(false));

  document.getElementById("runnerPalette").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-jump-q]");
    if (!btn || !activeTest.test) return;
    activeTest.qIndex = Number(btn.getAttribute("data-jump-q"));
    renderTestRunner();
  });

  // Result Controls
  document.getElementById("btnBackToTests").addEventListener("click", () => {
    activeTest.test = null;
    showTestSubView("library");
    renderTestsLibrary();
  });

  document.getElementById("btnRetakeTest").addEventListener("click", () => {
    if (activeTest.test) startTest(activeTest.test.id);
  });

  document.getElementById("resultFilterPills").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-res-filter]");
    if (!btn) return;
    activeTest.resultFilter = btn.getAttribute("data-res-filter");
    renderTestResult();
  });

  // Flashcards Controls
  document.getElementById("chapterSelect").addEventListener("change", (e) => switchChapter(e.target.value));

  const chapterModal = document.getElementById("chapterModal");
  document.getElementById("btnChapterRoadmap").addEventListener("click", () => chapterModal.classList.remove("hidden"));
  document.getElementById("btnCloseChapterModal").addEventListener("click", () => chapterModal.classList.add("hidden"));
  chapterModal.addEventListener("click", (e) => {
    if (e.target === chapterModal) chapterModal.classList.add("hidden");
    const btn = e.target.closest("button[data-switch-chapter]");
    if (btn) {
      switchChapter(btn.getAttribute("data-switch-chapter"));
      chapterModal.classList.add("hidden");
    }
  });

  document.getElementById("btnViewDeck").addEventListener("click", () => { state.viewMode = "deck"; renderAll(); });
  document.getElementById("btnViewGrid").addEventListener("click", () => { state.viewMode = "grid"; renderAll(); });


  // Themes view controls
  document.querySelectorAll("button[data-theme-style]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.themeStyle = btn.getAttribute("data-theme-style");
      saveState();
      applyTheme();
      renderAll();
      showToast(state.themeStyle === "vibrant" ? "Switched to Vibrant Classic" : "Switched to Minimal Editorial");
    });
  });

  document.getElementById("btnModeLight").addEventListener("click", () => {
    state.darkMode = false;
    saveState();
    applyTheme();
  });

  document.getElementById("btnModeDark").addEventListener("click", () => {
    state.darkMode = true;
    saveState();
    applyTheme();
  });

  document.getElementById("btnTheme").addEventListener("click", () => {
    state.darkMode = !state.darkMode;
    saveState();
    applyTheme();
  });

  document.getElementById("sectionPills").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-section]");
    if (!btn) return;
    state.section = btn.getAttribute("data-section");
    state.currentIndex = 0;
    state.isFlipped = false;
    state.showHint = false;
    renderAll();
  });

  const searchInput = document.getElementById("searchInput");
  const clearBtn = document.getElementById("btnClearSearch");
  searchInput.addEventListener("input", (e) => {
    state.search = e.target.value;
    state.currentIndex = 0;
    state.isFlipped = false;
    clearBtn.classList.toggle("hidden", !state.search);
    renderAll();
  });
  clearBtn.addEventListener("click", () => {
    state.search = "";
    searchInput.value = "";
    clearBtn.classList.add("hidden");
    state.currentIndex = 0;
    renderAll();
  });

  document.getElementById("categoryFilter").addEventListener("change", (e) => {
    state.category = e.target.value;
    state.currentIndex = 0;
    state.isFlipped = false;
    renderAll();
  });

  document.getElementById("statusFilter").addEventListener("change", (e) => {
    state.statusFilter = e.target.value;
    state.currentIndex = 0;
    state.isFlipped = false;
    renderAll();
  });

  document.getElementById("btnShuffle").addEventListener("click", shuffleDeck);
  document.getElementById("btnUnshuffle").addEventListener("click", unshuffleDeck);

  document.getElementById("btnResetFilters").addEventListener("click", () => {
    state.section = "all";
    state.category = "all";
    state.statusFilter = "all";
    state.search = "";
    searchInput.value = "";
    clearBtn.classList.add("hidden");
    document.getElementById("statusFilter").value = "all";
    state.currentIndex = 0;
    state.isFlipped = false;
    renderAll();
  });

  document.getElementById("flashcardInner").addEventListener("click", (e) => {
    if (suppressNextCardClick) return;
    if (e.target.closest("#btnToggleHint")) return;
    flipCard();
  });
  document.getElementById("btnToggleHint").addEventListener("click", (e) => {
    e.stopPropagation();
    state.showHint = !state.showHint;
    renderAll();
  });

  document.getElementById("btnPrev").addEventListener("click", () => navigate(-1));
  document.getElementById("btnNext").addEventListener("click", () => navigate(1));
  document.getElementById("btnFlip").addEventListener("click", flipCard);

  document.getElementById("btnStarCurrent").addEventListener("click", () => {
    const filtered = getFilteredCards();
    if (filtered.length) toggleStar(filtered[state.currentIndex].id);
  });

  document.getElementById("btnExpandAll").addEventListener("click", () => {
    state.expandAllGrid = !state.expandAllGrid;
    renderAll();
  });

  document.getElementById("cardsGrid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");
    if (action === "toggle-grid-ans") {
      const cardEl = btn.closest("article");
      const ansEl = cardEl.querySelector(".grid-answer");
      const hidden = ansEl.classList.toggle("hidden");
      btn.textContent = hidden ? "Show Explanation" : "Hide Explanation";
    } else if (action === "open-in-deck") {
      state.currentIndex = Number(btn.getAttribute("data-idx")) || 0;
      state.viewMode = "deck";
      state.isFlipped = false;
      state.showHint = false;
      renderAll();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (action === "star-grid") {
      toggleStar(btn.getAttribute("data-id"));
    }
  });

  const resetModal = document.getElementById("resetModal");
  document.getElementById("btnResetModal").addEventListener("click", () => resetModal.classList.remove("hidden"));
  document.getElementById("btnCancelReset").addEventListener("click", () => resetModal.classList.add("hidden"));
  resetModal.addEventListener("click", (e) => {
    if (e.target === resetModal) resetModal.classList.add("hidden");
  });
  document.getElementById("btnConfirmReset").addEventListener("click", () => {
    const ch = getActiveChapter();
    ch.cards.forEach(c => {
      delete state.progress[c.id];
      delete state.starred[c.id];
    });
    saveState();
    resetModal.classList.add("hidden");
    showToast(`Reset progress for ${ch.title}`);
    renderAll();
  });

  document.addEventListener("keydown", (e) => {
    if (state.page !== "flashcards" || state.viewMode !== "deck") return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (!resetModal.classList.contains("hidden") || !chapterModal.classList.contains("hidden")) return;

    if (e.code === "Space") {
      e.preventDefault();
      flipCard();
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      navigate(1);
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      navigate(-1);
    } else if (e.key === "1") {
      triggerSwipeRate("left");
    } else if (e.key === "2") {
      triggerSwipeRate("right");
    } else if (e.key.toLowerCase() === "s") {
      const filtered = getFilteredCards();
      if (filtered.length) toggleStar(filtered[state.currentIndex].id);
    }
  });
}

/* ---------- Init ---------- */

async function initApp() {
  initAuthGate();
  initSwipeDeck();
  bindEvents();
  try {
    const [chRes, testRes] = await Promise.all([
      fetch("./data/chapters.json", { cache: "no-cache" }),
      fetch("./data/tests.json", { cache: "no-cache" }).catch(() => null)
    ]);

    if (!chRes.ok) throw new Error(`HTTP ${chRes.status}`);
    const chData = await chRes.json();
    CHAPTERS = Array.isArray(chData.chapters) ? chData.chapters : [];

    if (testRes && testRes.ok) {
      const tData = await testRes.json();
      TESTS = Array.isArray(tData.tests) ? tData.tests : [];
    }

    loadState();
    applyTheme();
    setPage("home");
    if (window.OrbitSync) window.OrbitSync.init();
  if (window.OrbitDuel) window.OrbitDuel.init();
  } catch (err) {
    console.error("Failed to initialize OrbitDeck:", err);
    const homeGreet = document.getElementById("homeGreeting");
    if (homeGreet) homeGreet.textContent = "Could not load study data.";
  }
}

document.addEventListener("DOMContentLoaded", initApp);
window.OrbitDeckApp = {
  getSnapshot() {
    return {
      flashcard_progress: {
        chapterId: state.chapterId,
        progress: state.progress,
        starred: state.starred,
        darkMode: state.darkMode,
        themeStyle: state.themeStyle,
        orders: state.orders,
        currentIndex: state.currentIndex
      },
      test_results: state.testHistory
    };
  },
  applySnapshot(flashcardProgress, testResults) {
    if (flashcardProgress && typeof flashcardProgress === "object") {
      if (flashcardProgress.progress) state.progress = flashcardProgress.progress;
      if (flashcardProgress.starred) state.starred = flashcardProgress.starred;
      if (typeof flashcardProgress.darkMode === "boolean") state.darkMode = flashcardProgress.darkMode;
      if (flashcardProgress.themeStyle === "vibrant" || flashcardProgress.themeStyle === "editorial") {
        state.themeStyle = flashcardProgress.themeStyle;
      }
      if (typeof flashcardProgress.chapterId === "string" && CHAPTERS.some(c => c.id === flashcardProgress.chapterId)) {
        state.chapterId = flashcardProgress.chapterId;
      }
      if (flashcardProgress.orders && typeof flashcardProgress.orders === "object") {
        state.orders = flashcardProgress.orders;
      }
      if (typeof flashcardProgress.currentIndex === "number" && flashcardProgress.currentIndex >= 0) {
        state.currentIndex = flashcardProgress.currentIndex;
      }
    }
    if (testResults && typeof testResults === "object") {
      state.testHistory = testResults;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        chapterId: state.chapterId,
        progress: state.progress,
        starred: state.starred,
        darkMode: state.darkMode,
        themeStyle: state.themeStyle,
        orders: state.orders,
        currentIndex: state.currentIndex
      }));
      localStorage.setItem(TEST_STORAGE_KEY, JSON.stringify(state.testHistory));
    } catch (e) {}
    applyTheme();
    setPage(state.page || "home");
  },
  showToast(msg) {
    if (typeof showToast === "function") showToast(msg);
  }
};
