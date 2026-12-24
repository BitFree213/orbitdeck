let CHAPTERS = [];
const STORAGE_KEY = "orbitdeck_progress_v1";
const LEGACY_STORAGE_KEY = "pblock_flashcards_v1";

let state = {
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
  darkMode: false
};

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

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.progress) state.progress = parsed.progress;
      if (parsed.starred) state.starred = parsed.starred;
      if (typeof parsed.darkMode === "boolean") state.darkMode = parsed.darkMode;
      if (typeof parsed.chapterId === "string" && CHAPTERS.some(c => c.id === parsed.chapterId)) {
        state.chapterId = parsed.chapterId;
      }
      if (parsed.orders && typeof parsed.orders === "object") state.orders = parsed.orders;
      if (typeof parsed.currentIndex === "number" && parsed.currentIndex >= 0) state.currentIndex = parsed.currentIndex;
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
      orders: state.orders,
      currentIndex: state.currentIndex
    }));
  } catch (e) { /* ignore */ }
}

function applyTheme() {
  document.documentElement.classList.toggle("dark", state.darkMode);
  const icon = document.getElementById("themeIcon");
  if (icon) {
    icon.setAttribute("data-lucide", state.darkMode ? "sun" : "moon");
    if (window.lucide) lucide.createIcons();
  }
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("opacity-0", "translate-y-2");
  el.classList.add("opacity-100", "translate-y-0");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add("opacity-0", "translate-y-2");
    el.classList.remove("opacity-100", "translate-y-0");
  }, 2100);
}

function getFilteredCards() {
  const ch = getActiveChapter();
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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatMath(str) {
  let out = escapeHtml(str);
  // 1. Special thermodynamics notation (Δ_egH → Δ<sub>eg</sub>H)
  out = out.replace(/Δ_egH/g, "Δ<sub>eg</sub>H");
  out = out.replace(/Δ_hydH/g, "Δ<sub>hyd</sub>H");
  out = out.replace(/Δ_fH/g, "Δ<sub>f</sub>H");
  // 2. Braced subscripts/superscripts: _{...} and ^{...}
  out = out.replace(/_\{([^}]+)\}/g, "<sub>$1</sub>");
  out = out.replace(/\^\{([^}]+)\}/g, "<sup>$1</sup>");
  // 3. Parenthesized subscripts/superscripts: _(...) and ^(...)
  out = out.replace(/_\(([^)]+)\)/g, "<sub>$1</sub>");
  out = out.replace(/\^\(([^)]+)\)/g, "<sup>$1</sup>");
  // 4. Plain token subscripts (e.g., I_d, Φ_E, E_rms, v_X-ray, u_avg, P_rad)
  out = out.replace(/_(X-ray|[A-Za-z0-9]+)/g, "<sub>$1</sub>");
  // 5. Single-token superscripts (e.g., ^∞, ^π, ^q)
  out = out.replace(/\^([∞πA-Za-z0-9+-]+)/g, "<sup>$1</sup>");
  return out;
}

function renderChapterControls() {
  const ch = getActiveChapter();
  const totalAll = CHAPTERS.reduce((acc, c) => acc + c.cards.length, 0);
  document.getElementById("headerChapterSubtitle").textContent = ch.subtitle;
  document.getElementById("chapterCountLabel").textContent = `${CHAPTERS.length} Chapters Live • ${totalAll} Cards`;
  document.getElementById("searchInput").placeholder = ch.searchPlaceholder;
  document.getElementById("backFormulaTitle").textContent = ch.formulaTitle;

  const select = document.getElementById("chapterSelect");
  select.innerHTML = CHAPTERS.map(c =>
    `<option value="${c.id}" ${c.id === ch.id ? "selected" : ""}>${c.subject} — ${c.title} • ${c.cards.length} Cards</option>`
  ).join("");

  const catSelect = document.getElementById("categoryFilter");
  catSelect.innerHTML = `<option value="all">All Topics</option>` +
    ch.categories.map(cat => `<option value="${escapeHtml(cat)}" ${cat === state.category ? "selected" : ""}>${escapeHtml(cat)}</option>`).join("");

  const hub = document.getElementById("chapterHubList");
  hub.innerHTML = CHAPTERS.map(c => {
    const done = c.cards.filter(card => state.progress[card.id] === "mastered").length;
    const active = c.id === ch.id;
    return `
      <button type="button" data-switch-chapter="${c.id}" class="w-full text-left flex items-center justify-between p-3 rounded-xl transition ${active ? "bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-500/40" : "surface-soft hover:border-indigo-400"}">
        <div>
          <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(c.subject)} • ${escapeHtml(c.title)}</div>
          <div class="text-[11px] text-muted">${done}/${c.cards.length} mastered</div>
        </div>
        <span class="px-2.5 py-0.5 rounded-full ${active ? "bg-indigo-600 text-white" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"} font-bold shrink-0">
          ${active ? "Active" : `${c.cards.length} Cards`}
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
  document.getElementById("statTotalBadge").innerHTML = `<i data-lucide="sparkles" class="w-3.5 h-3.5"></i> ${total} High-Yield Cards`;
  document.getElementById("statMastered").innerHTML = `<i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> ${mastered} Mastered`;
  document.getElementById("statReview").innerHTML = `<i data-lucide="clock" class="w-3.5 h-3.5"></i> ${review} Needs Review`;
  document.getElementById("statStarred").innerHTML = `<i data-lucide="star" class="w-3.5 h-3.5"></i> ${starred} Starred`;
  document.getElementById("masteryPercentText").textContent = `${pct}% Mastered (${mastered}/${total})`;
  document.getElementById("barMastered").style.width = `${total ? (mastered / total) * 100 : 0}%`;
  document.getElementById("barReview").style.width = `${total ? (review / total) * 100 : 0}%`;
}

function renderSectionPills() {
  const ch = getActiveChapter();
  const container = document.getElementById("sectionPills");
  const allActive = state.section === "all";

  const pillsHtml = [
    `<button data-section="all" class="section-pill shrink-0 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 ${allActive ? "grad-all text-white shadow-md scale-[1.02]" : "surface-card hover:border-indigo-400"}">
      <span>${escapeHtml(ch.allLabel)}</span>
      <span class="text-[11px] px-1.5 py-0.5 rounded-md ${allActive ? "bg-white/20" : "opacity-75"}">${ch.cards.length}</span>
    </button>`
  ];

  ch.sections.forEach(sec => {
    const count = ch.cards.filter(c => c.section === sec.key).length;
    const active = state.section === sec.key;
    pillsHtml.push(`
      <button data-section="${sec.key}" class="section-pill shrink-0 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition flex items-center gap-2 ${active ? `${sec.grad} text-white shadow-md scale-[1.02]` : "surface-card hover:border-indigo-400"}">
        <span class="w-2.5 h-2.5 rounded-full ${active ? "bg-white" : sec.dot}"></span>
        <span>${escapeHtml(sec.short)}</span>
        <span class="text-[11px] ${active ? "bg-white/20 px-1.5 py-0.5 rounded-md" : "opacity-75"}">${count}</span>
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

  if (state.viewMode === "deck") {
    btnDeck.className = "px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold grad-all text-white shadow-sm transition flex items-center gap-1.5";
    btnGrid.className = "px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-muted hover:text-slate-900 dark:hover:text-white transition flex items-center gap-1.5";
    deckView.classList.remove("hidden");
    gridView.classList.add("hidden");
  } else {
    btnGrid.className = "px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold grad-all text-white shadow-sm transition flex items-center gap-1.5";
    btnDeck.className = "px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold text-muted hover:text-slate-900 dark:hover:text-white transition flex items-center gap-1.5";
    gridView.classList.remove("hidden");
    deckView.classList.add("hidden");
  }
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

  document.getElementById("deckCounter").textContent = `Card ${state.currentIndex + 1} of ${filtered.length}`;

  const starBtn = document.getElementById("btnStarCurrent");
  const starLabel = document.getElementById("starCurrentLabel");
  if (isStarred) {
    starBtn.classList.add("border-amber-400", "text-amber-600", "dark:text-amber-300", "bg-amber-50", "dark:bg-amber-500/15");
    starLabel.textContent = "Starred";
  } else {
    starBtn.classList.remove("border-amber-400", "text-amber-600", "dark:text-amber-300", "bg-amber-50", "dark:bg-amber-500/15");
    starLabel.textContent = "Star";
  }

  document.getElementById("flashcardInner").classList.toggle("is-flipped", state.isFlipped);

  const frontFace = document.getElementById("cardFrontFace");
  frontFace.className = `flashcard-face flashcard-front ${meta.grad} card-dots text-white p-6 sm:p-9 shadow-xl flex flex-col justify-between`;

  document.getElementById("frontGroupBadge").textContent = meta.name;
  document.getElementById("frontCatBadge").textContent = card.category;
  document.getElementById("frontDiffBadge").textContent = card.difficulty;
  document.getElementById("frontQuestion").innerHTML = formatMath(card.front);

  const hintBox = document.getElementById("frontHintBox");
  document.getElementById("frontHintText").innerHTML = formatMath(card.hint);
  hintBox.classList.toggle("hidden", !state.showHint);
  document.getElementById("hintBtnLabel").textContent = state.showHint ? "Hide Hint" : "Show Hint";

  const backStrip = document.getElementById("backAccentStrip");
  backStrip.className = `${meta.grad} px-6 py-3.5 text-white flex items-center justify-between gap-2`;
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
  if (imgWrap && imgEl && imgCap) {
    if (card.image) {
      imgEl.src = card.image;
      imgCap.innerHTML = formatMath(card.imageCaption || "Laboratory reaction observation");
      imgWrap.classList.remove("hidden");
    } else {
      imgEl.src = "";
      imgWrap.classList.add("hidden");
    }
  }

  const statusPill = document.getElementById("backStatusPill");
  if (status === "mastered") {
    statusPill.textContent = "✓ Mastered";
    statusPill.className = "px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 font-bold";
  } else if (status === "review") {
    statusPill.textContent = "↻ Needs Review";
    statusPill.className = "px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 font-bold";
  } else {
    statusPill.textContent = "Unrated";
    statusPill.className = "px-2.5 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold";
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
        <p class="font-bold">No flashcards match these filters.</p>
        <p class="text-sm text-muted">Clear your search or switch sections to view all cards.</p>
      </div>`;
    return;
  }

  grid.innerHTML = filtered.map((card, idx) => {
    const meta = getSectionMeta(ch, card.section);
    const st = state.progress[card.id];
    const star = !!state.starred[card.id];
    const statusBadge = st === "mastered"
      ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">Mastered</span>`
      : st === "review"
        ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">Review</span>`
        : "";

    return `
      <article class="surface-card rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col">
        <div class="${meta.grad} px-4 py-2.5 text-white flex items-center justify-between gap-2">
          <span class="text-xs font-extrabold tracking-wide">${escapeHtml(meta.short)}</span>
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] font-semibold bg-white/20 px-2 py-0.5 rounded-full">${escapeHtml(card.difficulty)}</span>
            <button type="button" data-action="star-grid" data-id="${card.id}" class="p-1 rounded-lg hover:bg-white/20 transition" title="Bookmark">
              <i data-lucide="star" class="w-3.5 h-3.5 ${star ? "fill-amber-300 text-amber-300" : "text-white/80"}"></i>
            </button>
          </div>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between space-y-3">
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-semibold text-muted">${escapeHtml(card.category)}</span>
              ${statusBadge}
            </div>
            <h3 class="font-bold text-sm sm:text-[15px] leading-snug">${formatMath(card.front)}</h3>
            <div class="grid-answer ${state.expandAllGrid ? "" : "hidden"} pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs leading-relaxed">
              <p class="font-bold text-indigo-600 dark:text-indigo-300">${formatMath(card.headline)}</p>
              <p class="text-slate-700 dark:text-slate-300">${formatMath(card.explanation)}</p>
              <div class="p-2.5 rounded-lg surface-soft font-chem text-[11px] whitespace-pre-line">${formatMath(card.formula)}</div>
              ${card.image ? `<figure class="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700"><img src="${escapeHtml(card.image)}" alt="Lab observation" class="w-full h-36 object-cover" loading="lazy" /><figcaption class="px-2.5 py-1.5 text-[11px] text-muted">${formatMath(card.imageCaption || "")}</figcaption></figure>` : ""}
              <p class="p-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200"><strong>Trap:</strong> ${formatMath(card.exception)}</p>
            </div>
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <button type="button" data-action="toggle-grid-ans" class="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline">
              ${state.expandAllGrid ? "Hide Explanation" : "Show Explanation"}
            </button>
            <button type="button" data-action="open-in-deck" data-idx="${idx}" class="px-2.5 py-1 rounded-lg surface-soft text-xs font-semibold hover:border-indigo-400 transition">
              Study in Deck →
            </button>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function renderAll() {
  if (!CHAPTERS.length) return;
  renderChapterControls();
  const filtered = getFilteredCards();
  renderStats();
  renderSectionPills();
  renderOrderButton();
  renderViewToggle();
  if (state.viewMode === "deck") {
    renderDeck(filtered);
  } else {
    renderGrid(filtered);
  }
  if (window.lucide) lucide.createIcons();
}

function switchChapter(newId) {
  if (!CHAPTERS.some(c => c.id === newId)) return;
  state.chapterId = newId;
  state.section = "all";
  state.category = "all";
  state.statusFilter = "all";
  state.search = "";
  state.currentIndex = 0;
  state.isFlipped = false;
  state.showHint = false;
  document.getElementById("searchInput").value = "";
  document.getElementById("btnClearSearch").classList.add("hidden");
  document.getElementById("statusFilter").value = "all";
  saveState();
  const ch = getActiveChapter();
  showToast(`Loaded ${ch.title} (${ch.cards.length} cards)`);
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

function checkSectionCelebration(sectionKey) {
  const ch = getActiveChapter();
  const secCards = ch.cards.filter(c => c.section === sectionKey);
  if (secCards.length && secCards.every(c => state.progress[c.id] === "mastered")) {
    if (typeof window.confetti === "function") {
      confetti({ particleCount: 70, spread: 65, origin: { y: 0.7 } });
    }
    const meta = getSectionMeta(ch, sectionKey);
    showToast(`${meta.short} 100% Mastered!`);
  }
}

function rateCurrent(status) {
  const filtered = getFilteredCards();
  if (!filtered.length) return;
  const card = filtered[state.currentIndex];
  const wasMastered = state.progress[card.id] === "mastered";
  state.progress[card.id] = status;
  saveState();

  if (status === "mastered" && !wasMastered) {
    checkSectionCelebration(card.section);
  } else {
    showToast(status === "mastered" ? "Marked as Mastered ✓" : "Added to Needs Review ↻");
  }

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

function toggleStar(cardId) {
  if (state.starred[cardId]) {
    delete state.starred[cardId];
    showToast("Removed from Starred");
  } else {
    state.starred[cardId] = true;
    showToast("Saved to Starred ★");
  }
  saveState();
  renderAll();
}

function isChapterShuffled(ch) {
  const order = ensureOrder(ch);
  return ch.cards.some((c, i) => order[i] !== c.id);
}

function renderOrderButton() {
  const btn = document.getElementById("btnUnshuffle");
  if (!btn) return;
  const shuffled = isChapterShuffled(getActiveChapter());
  if (shuffled) {
    btn.className = "px-3.5 py-2.5 rounded-xl bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-400/70 text-xs sm:text-sm font-bold hover:bg-teal-600 hover:text-white transition flex items-center gap-1.5";
  } else {
    btn.className = "px-3.5 py-2.5 rounded-xl surface-card text-xs sm:text-sm font-semibold hover:border-indigo-400 transition flex items-center gap-1.5 opacity-80";
  }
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
  showToast("Deck shuffled!");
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
  showToast(wasShuffled ? "Cards rearranged to original order!" : "Cards are already in original order");
  renderAll();
}

function bindEvents() {
  document.getElementById("chapterSelect").addEventListener("change", (e) => {
    switchChapter(e.target.value);
  });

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

  document.getElementById("btnViewDeck").addEventListener("click", () => {
    state.viewMode = "deck";
    renderAll();
  });
  document.getElementById("btnViewGrid").addEventListener("click", () => {
    state.viewMode = "grid";
    renderAll();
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
  document.getElementById("btnMarkReview").addEventListener("click", () => rateCurrent("review"));
  document.getElementById("btnMarkMastered").addEventListener("click", () => rateCurrent("mastered"));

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

  const modal = document.getElementById("resetModal");
  document.getElementById("btnResetModal").addEventListener("click", () => modal.classList.remove("hidden"));
  document.getElementById("btnCancelReset").addEventListener("click", () => modal.classList.add("hidden"));
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
  document.getElementById("btnConfirmReset").addEventListener("click", () => {
    const ch = getActiveChapter();
    ch.cards.forEach(c => {
      delete state.progress[c.id];
      delete state.starred[c.id];
    });
    saveState();
    modal.classList.add("hidden");
    showToast(`Reset progress for ${ch.title}`);
    renderAll();
  });

  document.addEventListener("keydown", (e) => {
    if (state.viewMode !== "deck") return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (!modal.classList.contains("hidden") || !chapterModal.classList.contains("hidden")) return;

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
      rateCurrent("review");
    } else if (e.key === "2") {
      rateCurrent("mastered");
    } else if (e.key.toLowerCase() === "s") {
      const filtered = getFilteredCards();
      if (filtered.length) toggleStar(filtered[state.currentIndex].id);
    }
  });
}

async function initApp() {
  bindEvents();
  try {
    const res = await fetch("./data/chapters.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    CHAPTERS = Array.isArray(data.chapters) ? data.chapters : [];
    loadState();
    applyTheme();
    renderAll();
  } catch (err) {
    console.error("Failed to load chapters.json:", err);
    const q = document.getElementById("frontQuestion");
    if (q) q.textContent = "Could not load data/chapters.json. Please open via GitHub Pages or a local web server.";
  }
}

document.addEventListener("DOMContentLoaded", initApp);
