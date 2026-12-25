/* OrbitDeck — Live 1v1 Theoretical Quiz Duel (Supabase Realtime) */
(function () {
  let DUEL_QUIZZES = [];
  let activeDuel = null;
  let duelChannel = null;
  let tickTimer = null;
  let pollTimer = null;
  let advanceTimeout = null;
  let pendingInviteCode = null;
  let incomingChallenges = [];
  let recentDuels = [];
  let selectedQuizId = null;
  let revealForQuestion = -1;
  let advancingQuestion = -1;

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shortName(email) {
    if (!email) return "Waiting...";
    const name = email.split("@")[0];
    return name.length > 18 ? name.slice(0, 16) + "…" : name;
  }

  function genCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let out = "";
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function getSb() {
    return window.OrbitSync && window.OrbitSync.getClient ? window.OrbitSync.getClient() : null;
  }

  function getUser() {
    return window.OrbitSync && window.OrbitSync.getUser ? window.OrbitSync.getUser() : null;
  }

  function toast(msg) {
    if (window.OrbitDeckApp && window.OrbitDeckApp.showToast) window.OrbitDeckApp.showToast(msg);
  }

  function getQuiz(quizId) {
    return DUEL_QUIZZES.find(q => q.id === quizId) || DUEL_QUIZZES[0] || null;
  }

  function clearTimers() {
    if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (advanceTimeout) { clearTimeout(advanceTimeout); advanceTimeout = null; }
  }

  function unsubscribeDuel() {
    clearTimers();
    const sb = getSb();
    if (sb && duelChannel) {
      sb.removeChannel(duelChannel);
      duelChannel = null;
    }
    revealForQuestion = -1;
    advancingQuestion = -1;
  }

  async function loadQuizzes() {
    try {
      const res = await fetch("./data/duels.json", { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      DUEL_QUIZZES = Array.isArray(data.duels) ? data.duels : [];
      if (!selectedQuizId && DUEL_QUIZZES.length) selectedQuizId = DUEL_QUIZZES[0].id;
    } catch (err) {
      console.error("Failed to load duel quizzes:", err);
      DUEL_QUIZZES = [];
    }
  }

  async function loadHubData() {
    const sb = getSb();
    const user = getUser();
    if (!sb || !user) {
      incomingChallenges = [];
      recentDuels = [];
      return;
    }
    try {
      const { data: incoming } = await sb
        .from("duels")
        .select("*")
        .eq("status", "waiting")
        .is("guest_id", null)
        .ilike("invited_email", user.email)
        .neq("host_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10);
      incomingChallenges = incoming || [];

      const { data: history } = await sb
        .from("duels")
        .select("*")
        .or(`host_id.eq.${user.id},guest_id.eq.${user.id}`)
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(10);
      recentDuels = history || [];
    } catch (err) {
      console.error("Failed to load duel hub data:", err);
    }
  }

  function subscribeToDuel(duelId) {
    unsubscribeDuel();
    const sb = getSb();
    if (!sb || !duelId) return;

    duelChannel = sb
      .channel(`duel-room-${duelId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "duels", filter: `id=eq.${duelId}` },
        (payload) => {
          if (payload && payload.new) handleDuelUpdate(payload.new);
        }
      )
      .subscribe();

    pollTimer = setInterval(async () => {
      if (!activeDuel || activeDuel.status === "finished" || activeDuel.status === "cancelled") {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        return;
      }
      const client = getSb();
      if (!client) return;
      const { data } = await client.from("duels").select("*").eq("id", duelId).maybeSingle();
      if (data) handleDuelUpdate(data);
    }, 2500);
  }

  function handleDuelUpdate(updated) {
    const prevQ = activeDuel ? activeDuel.current_question : -1;
    const prevStatus = activeDuel ? activeDuel.status : null;
    activeDuel = updated;

    if (activeDuel.status === "cancelled") {
      toast("Duel challenge was cancelled");
      leaveDuel();
      return;
    }

    if (activeDuel.status === "finished") {
      clearTimers();
      render();
      return;
    }

    if (activeDuel.status === "active") {
      if (prevStatus !== "active" || prevQ !== activeDuel.current_question) {
        revealForQuestion = -1;
        advancingQuestion = -1;
        if (advanceTimeout) { clearTimeout(advanceTimeout); advanceTimeout = null; }
        startQuestionTick();
      }
      checkAutoRevealAndAdvance();
    }

    render();
  }

  function getQuestionRemainingMs(duel, quiz) {
    const totalMs = ((quiz && quiz.secondsPerQuestion) || 20) * 1000;
    if (!duel || !duel.question_started_at) return totalMs;
    const elapsed = Date.now() - Date.parse(duel.question_started_at);
    return Math.max(0, Math.min(totalMs, totalMs - elapsed));
  }

  function startQuestionTick() {
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      if (!activeDuel || activeDuel.status !== "active") {
        clearInterval(tickTimer);
        tickTimer = null;
        return;
      }
      const quiz = getQuiz(activeDuel.quiz_id);
      if (!quiz) return;
      const totalMs = (quiz.secondsPerQuestion || 20) * 1000;
      const remMs = getQuestionRemainingMs(activeDuel, quiz);
      const sec = Math.ceil(remMs / 1000);
      const pct = (remMs / totalMs) * 100;

      const bar = document.getElementById("duelTimerBar");
      const label = document.getElementById("duelTimerText");
      const bonusEl = document.getElementById("duelPotentialPts");
      if (bar) {
        bar.style.width = `${pct}%`;
        bar.style.backgroundColor = sec <= 5 ? "var(--danger)" : "var(--accent)";
      }
      if (label) label.textContent = `${sec}s`;
      if (bonusEl) {
        const sc = quiz.scoring || { baseCorrect: 100, maxSpeedBonus: 100 };
        const pts = sc.baseCorrect + Math.round(sc.maxSpeedBonus * (remMs / totalMs));
        bonusEl.textContent = `+${pts} pts`;
      }

      if (remMs <= 0) checkAutoRevealAndAdvance();
    }, 120);
  }

  function checkAutoRevealAndAdvance() {
    if (!activeDuel || activeDuel.status !== "active") return;
    const quiz = getQuiz(activeDuel.quiz_id);
    if (!quiz) return;
    const qIdx = activeDuel.current_question;
    const key = String(qIdx);
    const hostAns = activeDuel.host_answers && activeDuel.host_answers[key];
    const guestAns = activeDuel.guest_answers && activeDuel.guest_answers[key];
    const remMs = getQuestionRemainingMs(activeDuel, quiz);

    const bothDone = Boolean(hostAns && guestAns);
    const timedOut = remMs <= 0;

    if ((bothDone || timedOut) && revealForQuestion !== qIdx) {
      revealForQuestion = qIdx;
      render();

      const user = getUser();
      const isHost = user && activeDuel.host_id === user.id;
      if (advanceTimeout) clearTimeout(advanceTimeout);
      advanceTimeout = setTimeout(() => {
        advanceQuestion(qIdx);
      }, isHost ? 3800 : 6000);
    }
  }

  async function advanceQuestion(expectedQIdx) {
    if (!activeDuel || activeDuel.status !== "active") return;
    if (activeDuel.current_question !== expectedQIdx || advancingQuestion === expectedQIdx) return;
    advancingQuestion = expectedQIdx;

    const sb = getSb();
    const quiz = getQuiz(activeDuel.quiz_id);
    if (!sb || !quiz) return;

    const nextIdx = expectedQIdx + 1;
    if (nextIdx >= quiz.questions.length) {
      let winnerId = null;
      if (activeDuel.host_score > activeDuel.guest_score) winnerId = activeDuel.host_id;
      else if (activeDuel.guest_score > activeDuel.host_score) winnerId = activeDuel.guest_id;

      const { data } = await sb
        .from("duels")
        .update({ status: "finished", winner_id: winnerId, updated_at: new Date().toISOString() })
        .eq("id", activeDuel.id)
        .eq("current_question", expectedQIdx)
        .select()
        .maybeSingle();

      if (data) handleDuelUpdate(data);
    } else {
      const { data } = await sb
        .from("duels")
        .update({ current_question: nextIdx, question_started_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", activeDuel.id)
        .eq("current_question", expectedQIdx)
        .select()
        .maybeSingle();

      if (data) handleDuelUpdate(data);
    }
  }

  async function createDuel(quizId, invitedEmail) {
    const sb = getSb();
    const user = getUser();
    if (!sb || !user) {
      if (window.OrbitSync) window.OrbitSync.openModal();
      return;
    }
    const quiz = getQuiz(quizId);
    if (!quiz) return;

    const code = genCode();
    let cleanInvite = (invitedEmail || "").trim().toLowerCase() || null;
    if (cleanInvite && !cleanInvite.includes("@")) {
      cleanInvite = `${cleanInvite}@users.orbitdeck.app`;
    }

    const { data, error } = await sb
      .from("duels")
      .insert({
        code,
        quiz_id: quiz.id,
        quiz_title: quiz.title,
        status: "waiting",
        host_id: user.id,
        host_email: user.email,
        invited_email: cleanInvite
      })
      .select()
      .single();

    if (error) {
      console.error("Create duel error:", error);
      toast("Could not create duel challenge");
      return;
    }

    activeDuel = data;
    subscribeToDuel(data.id);
    render();
    toast(cleanInvite ? `Challenge sent to ${cleanInvite}` : `Duel room ${code} created`);
  }

  async function joinDuelByCode(rawCode) {
    const sb = getSb();
    const user = getUser();
    if (!sb || !user) {
      if (window.OrbitSync) window.OrbitSync.openModal();
      return;
    }
    const code = (rawCode || "").trim().toUpperCase();
    if (code.length < 4) {
      toast("Enter a valid 6-character duel code");
      return;
    }

    const { data: duel, error } = await sb.from("duels").select("*").eq("code", code).maybeSingle();
    if (error || !duel) {
      toast("Duel room not found");
      return;
    }

    if (duel.host_id === user.id || duel.guest_id === user.id) {
      activeDuel = duel;
      subscribeToDuel(duel.id);
      if (duel.status === "active") startQuestionTick();
      render();
      return;
    }

    if (duel.status !== "waiting" || duel.guest_id) {
      toast("This duel is already full or finished");
      return;
    }

    const { data: updated, error: joinErr } = await sb
      .from("duels")
      .update({ guest_id: user.id, guest_email: user.email, updated_at: new Date().toISOString() })
      .eq("id", duel.id)
      .is("guest_id", null)
      .select()
      .single();

    if (joinErr || !updated) {
      toast("Could not join duel — it may have already been taken");
      return;
    }

    activeDuel = updated;
    pendingInviteCode = null;
    if (window.history && window.history.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.delete("duel");
      window.history.replaceState({}, "", url.toString());
    }
    subscribeToDuel(updated.id);
    render();
    toast(`Joined ${shortName(updated.host_email)}'s duel!`);
  }

  async function startLiveDuel() {
    const sb = getSb();
    if (!sb || !activeDuel || !activeDuel.guest_id) return;

    const { data, error } = await sb
      .from("duels")
      .update({ status: "active", current_question: 0, question_started_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", activeDuel.id)
      .select()
      .single();

    if (error) { toast("Failed to start duel"); return; }
    handleDuelUpdate(data);
  }

  async function cancelDuel() {
    const sb = getSb();
    if (sb && activeDuel && activeDuel.status === "waiting") {
      await sb.from("duels").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", activeDuel.id);
    }
    leaveDuel();
  }

  async function submitAnswer(optionIndex) {
    const sb = getSb();
    const user = getUser();
    if (!sb || !user || !activeDuel || activeDuel.status !== "active") return;

    const quiz = getQuiz(activeDuel.quiz_id);
    if (!quiz) return;
    const qIdx = activeDuel.current_question;
    const key = String(qIdx);
    const isHost = activeDuel.host_id === user.id;
    const myAnswers = Object.assign({}, isHost ? activeDuel.host_answers : activeDuel.guest_answers);

    if (myAnswers[key] || revealForQuestion === qIdx) return;

    const q = quiz.questions[qIdx];
    const totalMs = (quiz.secondsPerQuestion || 20) * 1000;
    const remMs = getQuestionRemainingMs(activeDuel, quiz);
    const elapsedMs = Math.max(0, totalMs - remMs);
    const sc = quiz.scoring || { baseCorrect: 100, maxSpeedBonus: 100, wrongPenalty: -50 };

    const isCorrect = optionIndex === q.correctIndex;
    const points = isCorrect
      ? sc.baseCorrect + Math.round(sc.maxSpeedBonus * (remMs / totalMs))
      : sc.wrongPenalty;

    myAnswers[key] = { choice: optionIndex, correct: isCorrect, points, timeMs: elapsedMs };
    const newScore = Object.values(myAnswers).reduce((sum, a) => sum + (a.points || 0), 0);

    if (isHost) { activeDuel.host_answers = myAnswers; activeDuel.host_score = newScore; }
    else { activeDuel.guest_answers = myAnswers; activeDuel.guest_score = newScore; }
    render();
    checkAutoRevealAndAdvance();

    const patch = isHost
      ? { host_answers: myAnswers, host_score: newScore, updated_at: new Date().toISOString() }
      : { guest_answers: myAnswers, guest_score: newScore, updated_at: new Date().toISOString() };

    const { data, error } = await sb.from("duels").update(patch).eq("id", activeDuel.id).select().maybeSingle();
    if (!error && data) handleDuelUpdate(data);
  }

  function leaveDuel() {
    unsubscribeDuel();
    activeDuel = null;
    loadHubData().then(render);
  }

  function copyInviteLink(code) {
    const url = new URL(window.location.href);
    url.searchParams.set("duel", code);
    const link = url.toString();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(() => toast("Challenge link copied!"));
    } else {
      toast(`Share code: ${code}`);
    }
  }

  function renderSignedOut() {
    return `
      <div class="surface-card rounded-2xl p-8 max-w-lg mx-auto text-center space-y-5">
        <div class="w-12 h-12 rounded-2xl surface-soft mx-auto flex items-center justify-center">
          <i data-lucide="swords" class="w-6 h-6" style="color: var(--accent);"></i>
        </div>
        <div class="space-y-2">
          <h2 class="font-serif-editorial text-2xl font-medium">Live 1v1 Concept Duels</h2>
          <p class="text-sm text-muted leading-relaxed">
            Challenge a friend to a real-time theoretical JEE quiz. Faster correct answers earn up to <strong>+200 pts</strong>, while wrong answers cost <strong>−50 pts</strong>.
          </p>
        </div>
        ${pendingInviteCode ? `<div class="p-3 rounded-xl surface-soft text-xs font-medium">You have a pending duel invite: <span class="font-mono font-semibold">${esc(pendingInviteCode)}</span></div>` : ""}
        <button id="btnDuelSignInPrompt" type="button" class="btn-primary px-6 py-2.5 rounded-xl text-sm font-medium inline-flex items-center gap-2">
          <i data-lucide="user" class="w-4 h-4"></i>
          <span>Sign In to Start Dueling</span>
        </button>
      </div>
    `;
  }

  function renderHub(user) {
    const incomingHtml = incomingChallenges.length
      ? incomingChallenges.map(d => `
          <div class="p-3.5 rounded-xl surface-soft flex flex-wrap items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="text-sm font-medium truncate">${esc(d.quiz_title)}</div>
              <div class="text-xs text-muted">From <strong>${esc(shortName(d.host_email))}</strong> · Code <span class="font-mono">${esc(d.code)}</span></div>
            </div>
            <button type="button" data-accept-code="${esc(d.code)}" class="btn-primary px-3.5 py-1.5 rounded-lg text-xs font-medium shrink-0">Accept &amp; Join</button>
          </div>
        `).join("")
      : `<p class="text-xs text-subtle">No pending challenges right now. Share a code or challenge someone by email below.</p>`;

    const quizzesHtml = DUEL_QUIZZES.map(q => {
      const isSelected = q.id === selectedQuizId;
      return `
        <div data-select-duel-quiz="${esc(q.id)}" class="surface-card rounded-2xl p-5 cursor-pointer transition-all space-y-3" style="${isSelected ? "border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent);" : ""}">
          <div class="flex items-start justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 rounded-md text-[11px] font-medium badge-accent">${esc(q.subject)}</span>
              <span class="px-2 py-0.5 rounded-md text-[11px] font-medium badge-neutral">${esc(q.format || "Theoretical")}</span>
            </div>
            <span class="text-xs text-subtle shrink-0">${q.questions.length} Qs · ${q.secondsPerQuestion || 20}s/Q</span>
          </div>
          <div class="space-y-1">
            <h4 class="font-serif-editorial text-base font-medium leading-snug">${esc(q.title)}</h4>
            <p class="text-xs text-muted leading-relaxed">${esc(q.description)}</p>
          </div>
        </div>
      `;
    }).join("");

    const historyHtml = recentDuels.length
      ? recentDuels.map(d => {
          const isHost = d.host_id === user.id;
          const myScore = isHost ? d.host_score : d.guest_score;
          const oppScore = isHost ? d.guest_score : d.host_score;
          const oppEmail = isHost ? (d.guest_email || d.invited_email || "Open room") : d.host_email;
          let badge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium badge-neutral">${esc(d.status)}</span>`;
          if (d.status === "finished") {
            if (d.winner_id === user.id) badge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium" style="background:rgba(16,185,129,0.14);color:#10b981;">Won</span>`;
            else if (!d.winner_id) badge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium badge-neutral">Draw</span>`;
            else badge = `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium" style="background:rgba(239,68,68,0.14);color:var(--danger);">Lost</span>`;
          }
          return `
            <div class="p-3.5 rounded-xl surface-soft flex flex-wrap items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="text-xs sm:text-sm font-medium truncate">${esc(d.quiz_title)}</div>
                <div class="text-[11px] text-muted">vs ${esc(shortName(oppEmail))} · Score: <strong>${myScore}</strong> – ${oppScore}</div>
              </div>
              <div class="flex items-center gap-2">
                ${badge}
                <button type="button" data-reopen-code="${esc(d.code)}" class="btn-secondary px-2.5 py-1 rounded-lg text-xs font-medium">${d.status === "finished" ? "Review" : "Open"}</button>
              </div>
            </div>
          `;
        }).join("")
      : `<p class="text-xs text-subtle">No duels played yet. Start your first Semiconductors duel above!</p>`;

    return `
      <div class="space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div class="space-y-1">
            <h1 class="font-serif-editorial text-2xl sm:text-3xl font-medium tracking-tight">Live Duel Arena</h1>
            <p class="text-xs sm:text-sm text-muted">Real-time theoretical JEE battles. Speed multiplies your points; wrong answers deduct points.</p>
          </div>
          <div class="inline-flex flex-wrap items-center gap-2 text-[11px] font-medium">
            <span class="px-2.5 py-1 rounded-lg surface-soft" style="color:#10b981;">Correct: +100 to +200</span>
            <span class="px-2.5 py-1 rounded-lg surface-soft" style="color:var(--danger);">Wrong: −50</span>
            <span class="px-2.5 py-1 rounded-lg surface-soft text-muted">20s / Q</span>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="surface-card rounded-2xl p-5 space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="text-xs font-semibold uppercase tracking-wider text-subtle flex items-center gap-1.5"><i data-lucide="bell" class="w-3.5 h-3.5"></i> Incoming Challenges</h3>
              <button id="btnRefreshDuels" type="button" class="btn-ghost p-1 rounded-lg" title="Refresh challenges"><i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i></button>
            </div>
            <div class="space-y-2">${incomingHtml}</div>
          </div>

          <div class="surface-card rounded-2xl p-5 space-y-3">
            <h3 class="text-xs font-semibold uppercase tracking-wider text-subtle flex items-center gap-1.5"><i data-lucide="hash" class="w-3.5 h-3.5"></i> Join by Room Code</h3>
            <form id="duelJoinForm" class="flex items-center gap-2">
              <input id="duelJoinCodeInput" type="text" maxlength="6" placeholder="e.g. K7M9QX" value="${esc(pendingInviteCode || "")}" class="input-clean flex-1 px-3.5 py-2 rounded-xl text-sm font-mono uppercase tracking-widest" />
              <button type="submit" class="btn-primary px-4 py-2 rounded-xl text-xs sm:text-sm font-medium shrink-0">Join Duel</button>
            </form>
            <p class="text-[11px] text-subtle">Enter a friend's 6-character code or open their direct invite link.</p>
          </div>
        </div>

        <div class="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="font-serif-editorial text-lg font-medium">Send a New Challenge</h3>
            <span class="text-xs text-subtle">Theoretical MCQs only</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${quizzesHtml || '<p class="text-xs text-muted">Loading duel quizzes...</p>'}</div>
          <form id="duelCreateForm" class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
            <input id="duelOpponentEmail" type="text" placeholder="Opponent's username or email (optional)" class="input-clean flex-1 px-3.5 py-2.5 rounded-xl text-sm" />
            <button type="submit" class="btn-primary px-5 py-2.5 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 shrink-0">
              <i data-lucide="swords" class="w-4 h-4"></i>
              <span>Create Challenge</span>
            </button>
          </form>
        </div>

        <div class="surface-card rounded-2xl p-5 space-y-3">
          <h3 class="text-xs font-semibold uppercase tracking-wider text-subtle">Recent Duels</h3>
          <div class="space-y-2">${historyHtml}</div>
        </div>
      </div>
    `;
  }

  function renderLobby(duel, user) {
    const isHost = duel.host_id === user.id;
    const ready = Boolean(duel.guest_id);
    return `
      <div class="surface-card rounded-2xl p-6 sm:p-8 max-w-xl mx-auto space-y-6">
        <div class="flex items-start justify-between gap-3">
          <div class="space-y-1">
            <span class="px-2 py-0.5 rounded-md text-[11px] font-medium badge-accent">Live Duel Lobby</span>
            <h2 class="font-serif-editorial text-xl sm:text-2xl font-medium">${esc(duel.quiz_title)}</h2>
          </div>
          <button id="btnDuelBackHub" type="button" class="btn-ghost px-2.5 py-1.5 rounded-lg text-xs">Exit</button>
        </div>

        <div class="p-4 rounded-xl surface-soft flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div class="text-[11px] uppercase tracking-wider font-semibold text-subtle">Room Code</div>
            <div class="font-mono text-2xl font-bold tracking-widest">${esc(duel.code)}</div>
          </div>
          <button id="btnCopyDuelLink" type="button" class="btn-secondary px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5">
            <i data-lucide="link" class="w-3.5 h-3.5"></i>
            <span>Copy Invite Link</span>
          </button>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="p-4 rounded-xl surface-soft space-y-1">
            <div class="text-[11px] uppercase tracking-wider font-semibold text-subtle">Host</div>
            <div class="text-sm font-medium truncate">${esc(shortName(duel.host_email))}</div>
            <div class="text-[11px]" style="color:#10b981;">Ready</div>
          </div>
          <div class="p-4 rounded-xl surface-soft space-y-1">
            <div class="text-[11px] uppercase tracking-wider font-semibold text-subtle">Challenger</div>
            <div class="text-sm font-medium truncate">${ready ? esc(shortName(duel.guest_email)) : (duel.invited_email ? `Invited ${esc(shortName(duel.invited_email))}` : "Waiting for opponent...")}</div>
            <div class="text-[11px] ${ready ? "" : "text-subtle"}" style="${ready ? "color:#10b981;" : ""}">${ready ? "Joined & Ready" : "Share link or code"}</div>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          ${isHost ? `
            <button id="btnCancelDuel" type="button" class="btn-secondary px-4 py-2.5 rounded-xl text-xs font-medium" style="color:var(--danger);">Cancel Challenge</button>
            <button id="btnStartLiveDuel" type="button" ${ready ? "" : "disabled"} class="btn-primary px-6 py-2.5 rounded-xl text-sm font-medium inline-flex items-center gap-2 ${ready ? "" : "opacity-50 cursor-not-allowed"}">
              <i data-lucide="play" class="w-4 h-4"></i>
              <span>${ready ? "Start Live Duel" : "Waiting for Opponent..."}</span>
            </button>
          ` : `<p class="text-xs text-muted">Connected! Waiting for <strong>${esc(shortName(duel.host_email))}</strong> to start the duel...</p>`}
        </div>
      </div>
    `;
  }

  function renderArena(duel, user) {
    const quiz = getQuiz(duel.quiz_id);
    if (!quiz) return `<p class="text-sm text-muted">Quiz data not found.</p>`;

    const qIdx = duel.current_question;
    const q = quiz.questions[qIdx];
    if (!q) return "";

    const isHost = duel.host_id === user.id;
    const key = String(qIdx);
    const myAns = isHost ? (duel.host_answers || {})[key] : (duel.guest_answers || {})[key];
    const oppAns = isHost ? (duel.guest_answers || {})[key] : (duel.host_answers || {})[key];
    const myScore = isHost ? duel.host_score : duel.guest_score;
    const oppScore = isHost ? duel.guest_score : duel.host_score;
    const oppEmail = isHost ? duel.guest_email : duel.host_email;

    const totalMs = (quiz.secondsPerQuestion || 20) * 1000;
    const remMs = getQuestionRemainingMs(duel, quiz);
    const sec = Math.ceil(remMs / 1000);
    const pct = (remMs / totalMs) * 100;
    const sc = quiz.scoring || { baseCorrect: 100, maxSpeedBonus: 100, wrongPenalty: -50 };
    const potPts = sc.baseCorrect + Math.round(sc.maxSpeedBonus * (remMs / totalMs));

    const isRevealed = revealForQuestion === qIdx || Boolean(myAns && oppAns) || remMs <= 0;
    const letters = ["A", "B", "C", "D"];

    const optionsHtml = q.options.map((opt, idx) => {
      let style = "";
      let badge = "";
      if (isRevealed) {
        if (idx === q.correctIndex) style = "border-color:#10b981; background:rgba(16,185,129,0.12);";
        else if (myAns && myAns.choice === idx) style = "border-color:var(--danger); background:rgba(239,68,68,0.12);";
        const tags = [];
        if (myAns && myAns.choice === idx) tags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold badge-accent">You</span>`);
        if (oppAns && oppAns.choice === idx) tags.push(`<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold badge-neutral">${esc(shortName(oppEmail))}</span>`);
        badge = tags.length ? `<div class="flex items-center gap-1 shrink-0">${tags.join("")}</div>` : "";
      } else if (myAns && myAns.choice === idx) {
        style = "border-color:var(--accent); background:rgba(217,119,87,0.12);";
        badge = `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold badge-accent shrink-0">Locked</span>`;
      }

      return `
        <button type="button" data-duel-opt="${idx}" ${myAns || isRevealed ? "disabled" : ""} class="w-full text-left p-4 rounded-xl surface-card transition-all flex items-start justify-between gap-3 ${myAns || isRevealed ? "" : "hover:border-[var(--accent)]"}" style="${style}">
          <div class="flex items-start gap-3">
            <span class="w-6 h-6 rounded-lg surface-soft text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">${letters[idx]}</span>
            <span class="text-sm leading-relaxed">${esc(opt)}</span>
          </div>
          ${badge}
        </button>
      `;
    }).join("");

    return `
      <div class="max-w-2xl mx-auto space-y-5">
        <div class="grid grid-cols-2 gap-3">
          <div class="surface-card rounded-2xl p-4 flex items-center justify-between gap-2" style="border-color:var(--accent);">
            <div class="min-w-0">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-subtle">You</div>
              <div class="text-xs font-medium truncate">${esc(shortName(user.email))}</div>
              <div class="text-[11px] ${myAns ? "" : "text-subtle"}" style="${myAns ? "color:#10b981;" : ""}">${myAns ? `Answered (${myAns.points >= 0 ? "+" : ""}${myAns.points})` : "Answering..."}</div>
            </div>
            <div class="font-mono text-2xl font-bold">${myScore}</div>
          </div>

          <div class="surface-card rounded-2xl p-4 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="text-[11px] font-semibold uppercase tracking-wider text-subtle">Opponent</div>
              <div class="text-xs font-medium truncate">${esc(shortName(oppEmail))}</div>
              <div class="text-[11px] ${oppAns ? "" : "text-subtle"}" style="${oppAns ? "color:#10b981;" : ""}">${oppAns ? "Answered ✓" : "Thinking..."}</div>
            </div>
            <div class="font-mono text-2xl font-bold">${oppScore}</div>
          </div>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between text-xs font-medium">
            <span class="text-muted">Question ${qIdx + 1} of ${quiz.questions.length}</span>
            <div class="flex items-center gap-3">
              ${!myAns && !isRevealed ? `<span id="duelPotentialPts" class="font-mono" style="color:#10b981;">+${potPts} pts</span>` : ""}
              <span id="duelTimerText" class="font-mono font-semibold">${isRevealed ? "0s" : `${sec}s`}</span>
            </div>
          </div>
          <div class="w-full h-2 rounded-full surface-soft overflow-hidden">
            <div id="duelTimerBar" class="h-full rounded-full transition-all duration-100" style="width:${isRevealed ? 0 : pct}%; background-color:${sec <= 5 ? "var(--danger)" : "var(--accent)"};"></div>
          </div>
        </div>

        <div class="surface-card rounded-2xl p-5 sm:p-6 space-y-5">
          <h3 class="font-serif-editorial text-lg sm:text-xl font-medium leading-snug">${esc(q.question)}</h3>
          <div class="space-y-2.5">${optionsHtml}</div>

          ${isRevealed ? `
            <div class="p-4 rounded-xl surface-soft space-y-2 animate-fade">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold uppercase tracking-wider" style="color:#10b981;">Concept Explanation</span>
                <span class="text-[11px] text-subtle">Next question loading...</span>
              </div>
              <p class="text-xs sm:text-sm text-muted leading-relaxed">${esc(q.explanation)}</p>
              ${isHost ? `
                <div class="pt-1 flex justify-end">
                  <button id="btnDuelNextNow" type="button" class="btn-primary px-4 py-1.5 rounded-lg text-xs font-medium">
                    ${qIdx + 1 >= quiz.questions.length ? "View Final Results" : "Next Question →"}
                  </button>
                </div>
              ` : ""}
            </div>
          ` : (myAns ? `<p class="text-xs text-center text-subtle">Answer locked in! Waiting for ${esc(shortName(oppEmail))}...</p>` : "")}
        </div>
      </div>
    `;
  }

  function renderResults(duel, user) {
    const quiz = getQuiz(duel.quiz_id);
    const isHost = duel.host_id === user.id;
    const myScore = isHost ? duel.host_score : duel.guest_score;
    const oppScore = isHost ? duel.guest_score : duel.host_score;
    const oppEmail = isHost ? duel.guest_email : duel.host_email;
    const myMap = (isHost ? duel.host_answers : duel.guest_answers) || {};
    const oppMap = (isHost ? duel.guest_answers : duel.host_answers) || {};

    let headline = "It's a Draw!";
    let subline = "Neck-and-neck conceptual battle.";
    if (myScore > oppScore) { headline = "Victory!"; subline = "Faster and sharper on the concepts."; }
    else if (myScore < oppScore) { headline = "Defeat"; subline = "Review the explanations below and run it back."; }

    const calcStats = (map) => {
      const vals = Object.values(map);
      const correct = vals.filter(v => v.correct).length;
      const avgSec = vals.length ? (vals.reduce((s, v) => s + (v.timeMs || 0), 0) / vals.length / 1000).toFixed(1) : "—";
      return { correct, avgSec };
    };
    const mySt = calcStats(myMap);
    const oppSt = calcStats(oppMap);
    const totalQ = quiz ? quiz.questions.length : 0;
    const letters = ["A", "B", "C", "D"];

    const reviewHtml = quiz ? quiz.questions.map((q, idx) => {
      const m = myMap[String(idx)];
      const o = oppMap[String(idx)];
      return `
        <div class="p-4 rounded-xl surface-soft space-y-2">
          <div class="flex items-start justify-between gap-2">
            <div class="text-xs sm:text-sm font-medium leading-snug">Q${idx + 1}. ${esc(q.question)}</div>
            <span class="font-mono text-xs font-semibold shrink-0" style="color:${!m ? "var(--text-subtle)" : (m.correct ? "#10b981" : "var(--danger)")};">
              ${!m ? "0" : `${m.points >= 0 ? "+" : ""}${m.points}`}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-3 text-[11px] text-muted">
            <span>Correct: <strong style="color:#10b981;">${letters[q.correctIndex]}</strong></span>
            <span>You: <strong>${m ? letters[m.choice] : "Timeout"}</strong>${m ? ` (${(m.timeMs / 1000).toFixed(1)}s)` : ""}</span>
            <span>${esc(shortName(oppEmail))}: <strong>${o ? letters[o.choice] : "Timeout"}</strong>${o ? ` (${(o.timeMs / 1000).toFixed(1)}s)` : ""}</span>
          </div>
          <p class="text-xs text-muted leading-relaxed">${esc(q.explanation)}</p>
        </div>
      `;
    }).join("") : "";

    return `
      <div class="max-w-2xl mx-auto space-y-6">
        <div class="surface-card rounded-2xl p-6 sm:p-8 text-center space-y-5">
          <div class="space-y-1">
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium badge-accent">${esc(duel.quiz_title)}</span>
            <h2 class="font-serif-editorial text-3xl font-medium pt-1">${headline}</h2>
            <p class="text-xs sm:text-sm text-muted">${subline}</p>
          </div>

          <div class="grid grid-cols-2 gap-3 text-left">
            <div class="p-4 rounded-xl surface-soft space-y-1">
              <div class="text-[11px] uppercase tracking-wider font-semibold text-subtle">You (${esc(shortName(user.email))})</div>
              <div class="font-mono text-3xl font-bold">${myScore}</div>
              <div class="text-xs text-muted">${mySt.correct}/${totalQ} correct · avg ${mySt.avgSec}s</div>
            </div>
            <div class="p-4 rounded-xl surface-soft space-y-1">
              <div class="text-[11px] uppercase tracking-wider font-semibold text-subtle">${esc(shortName(oppEmail))}</div>
              <div class="font-mono text-3xl font-bold">${oppScore}</div>
              <div class="text-xs text-muted">${oppSt.correct}/${totalQ} correct · avg ${oppSt.avgSec}s</div>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button id="btnDuelRematch" type="button" class="btn-primary px-5 py-2.5 rounded-xl text-sm font-medium inline-flex items-center gap-2">
              <i data-lucide="swords" class="w-4 h-4"></i>
              <span>Rematch</span>
            </button>
            <button id="btnDuelBackHub" type="button" class="btn-secondary px-5 py-2.5 rounded-xl text-sm font-medium">Back to Duel Hub</button>
          </div>
        </div>

        <div class="surface-card rounded-2xl p-5 sm:p-6 space-y-3">
          <h3 class="font-serif-editorial text-lg font-medium">Question-by-Question Review</h3>
          <div class="space-y-3">${reviewHtml}</div>
        </div>
      </div>
    `;
  }

  function render() {
    const container = document.getElementById("duelView");
    if (!container) return;

    const user = getUser();
    if (!user) container.innerHTML = renderSignedOut();
    else if (!activeDuel) container.innerHTML = renderHub(user);
    else if (activeDuel.status === "waiting") container.innerHTML = renderLobby(activeDuel, user);
    else if (activeDuel.status === "active") container.innerHTML = renderArena(activeDuel, user);
    else container.innerHTML = renderResults(activeDuel, user);

    bindRenderedEvents();
    if (window.lucide) lucide.createIcons();
  }

  function bindRenderedEvents() {
    const container = document.getElementById("duelView");
    if (!container) return;

    const signInBtn = container.querySelector("#btnDuelSignInPrompt");
    if (signInBtn) signInBtn.addEventListener("click", () => window.OrbitSync && window.OrbitSync.openModal());

    const refreshBtn = container.querySelector("#btnRefreshDuels");
    if (refreshBtn) refreshBtn.addEventListener("click", () => loadHubData().then(render));

    const joinForm = container.querySelector("#duelJoinForm");
    if (joinForm) {
      joinForm.addEventListener("submit", (e) => {
        e.preventDefault();
        joinDuelByCode(container.querySelector("#duelJoinCodeInput")?.value || "");
      });
    }

    const createForm = container.querySelector("#duelCreateForm");
    if (createForm) {
      createForm.addEventListener("submit", (e) => {
        e.preventDefault();
        createDuel(selectedQuizId, container.querySelector("#duelOpponentEmail")?.value || "");
      });
    }

    container.querySelectorAll("[data-select-duel-quiz]").forEach(el => {
      el.addEventListener("click", () => {
        selectedQuizId = el.getAttribute("data-select-duel-quiz");
        render();
      });
    });

    container.querySelectorAll("[data-accept-code], [data-reopen-code]").forEach(btn => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-accept-code") || btn.getAttribute("data-reopen-code");
        joinDuelByCode(code);
      });
    });

    const copyBtn = container.querySelector("#btnCopyDuelLink");
    if (copyBtn && activeDuel) copyBtn.addEventListener("click", () => copyInviteLink(activeDuel.code));

    const startBtn = container.querySelector("#btnStartLiveDuel");
    if (startBtn) startBtn.addEventListener("click", startLiveDuel);

    const cancelBtn = container.querySelector("#btnCancelDuel");
    if (cancelBtn) cancelBtn.addEventListener("click", cancelDuel);

    const backBtn = container.querySelector("#btnDuelBackHub");
    if (backBtn) backBtn.addEventListener("click", leaveDuel);

    const nextNowBtn = container.querySelector("#btnDuelNextNow");
    if (nextNowBtn && activeDuel) nextNowBtn.addEventListener("click", () => advanceQuestion(activeDuel.current_question));

    const rematchBtn = container.querySelector("#btnDuelRematch");
    if (rematchBtn && activeDuel) {
      rematchBtn.addEventListener("click", () => {
        const user = getUser();
        const oppEmail = user && activeDuel.host_id === user.id ? activeDuel.guest_email : activeDuel.host_email;
        const quizId = activeDuel.quiz_id;
        unsubscribeDuel();
        activeDuel = null;
        createDuel(quizId, oppEmail);
      });
    }

    container.querySelectorAll("[data-duel-opt]").forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = parseInt(btn.getAttribute("data-duel-opt"), 10);
        if (!Number.isNaN(idx)) submitAnswer(idx);
      });
    });
  }

  async function onOpen() {
    if (!DUEL_QUIZZES.length) await loadQuizzes();
    if (!activeDuel) await loadHubData();
    render();
    if (pendingInviteCode && getUser() && !activeDuel) {
      const code = pendingInviteCode;
      pendingInviteCode = null;
      joinDuelByCode(code);
    }
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("duel");
    if (invite) pendingInviteCode = invite.trim().toUpperCase();

    await loadQuizzes();

    window.addEventListener("orbitdeck:authchange", () => {
      if (!getUser()) {
        unsubscribeDuel();
        activeDuel = null;
        render();
      } else if (pendingInviteCode && !activeDuel) {
        const code = pendingInviteCode;
        pendingInviteCode = null;
        joinDuelByCode(code);
      } else if (!activeDuel) {
        loadHubData().then(render);
      }
    });

    if (pendingInviteCode && typeof window.setPage === "function") {
      window.setPage("duel");
    }
  }

  window.OrbitDuel = { init, onOpen };
})();
