/* OrbitDeck — Supabase Authentication & Cloud Sync */
(function () {
  const SUPABASE_URL = "https://ehcqsvnaczupbmjbtmcz.supabase.co";
  const SUPABASE_KEY = "sb_publishable_jWOpbizaJ-FDwUY0jhgnxw_Sa95xbrU";
  const SYNTHETIC_DOMAIN = "users.orbitdeck.app";

  function normalizeIdentifier(raw) {
    const trimmed = String(raw || "").trim().toLowerCase();
    if (!trimmed) return { error: "Enter a username or email address." };
    if (trimmed.includes("@")) {
      return { email: trimmed, username: null, isUsername: false };
    }
    if (!/^[a-z0-9._-]{3,24}$/.test(trimmed)) {
      return { error: "Username must be 3–24 characters (letters, numbers, ., _, -)." };
    }
    return { email: `${trimmed}@${SYNTHETIC_DOMAIN}`, username: trimmed, isUsername: true };
  }

  function getDisplayName(user) {
    if (!user) return "";
    if (user.user_metadata && user.user_metadata.username) return user.user_metadata.username;
    if (user.email && user.email.endsWith(`@${SYNTHETIC_DOMAIN}`)) {
      return user.email.slice(0, -(SYNTHETIC_DOMAIN.length + 1));
    }
    return user.email || "Signed in";
  }

  let sb = null;
  let currentUser = null;
  let pushTimer = null;
  let isSyncing = false;
  let lastSyncedAt = null;
  let authMode = "signin";

  function getClient() {
    if (sb) return sb;
    if (window.supabase && typeof window.supabase.createClient === "function") {
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return sb;
  }

  function hasData(obj) {
    return obj && typeof obj === "object" && Object.keys(obj).length > 0;
  }

  function mergeFlashcardProgress(localFp, cloudFp) {
    const l = localFp || {};
    const c = cloudFp || {};
    return {
      chapterId: c.chapterId || l.chapterId || "p-block",
      progress: Object.assign({}, l.progress || {}, c.progress || {}),
      starred: Object.assign({}, l.starred || {}, c.starred || {}),
      darkMode: typeof c.darkMode === "boolean" ? c.darkMode : Boolean(l.darkMode),
      themeStyle: c.themeStyle || l.themeStyle || "editorial",
      orders: Object.assign({}, l.orders || {}, c.orders || {}),
      currentIndex: typeof c.currentIndex === "number" ? c.currentIndex : (l.currentIndex || 0)
    };
  }

  function mergeTestResults(localTests, cloudTests) {
    const out = Object.assign({}, localTests || {});
    const cloud = cloudTests || {};
    for (const testId of Object.keys(cloud)) {
      const cEntry = cloud[testId];
      const lEntry = out[testId];
      if (!lEntry) {
        out[testId] = cEntry;
      } else {
        const bestScore = Math.max(
          typeof lEntry.bestScore === "number" ? lEntry.bestScore : -Infinity,
          typeof cEntry.bestScore === "number" ? cEntry.bestScore : -Infinity
        );
        const lTime = lEntry.lastAttempt && lEntry.lastAttempt.completedAt ? Date.parse(lEntry.lastAttempt.completedAt) || 0 : 0;
        const cTime = cEntry.lastAttempt && cEntry.lastAttempt.completedAt ? Date.parse(cEntry.lastAttempt.completedAt) || 0 : 0;
        out[testId] = Object.assign({}, cEntry, {
          bestScore: Number.isFinite(bestScore) ? bestScore : cEntry.bestScore,
          maxScore: cEntry.maxScore || lEntry.maxScore,
          lastAttempt: cTime >= lTime ? cEntry.lastAttempt : lEntry.lastAttempt
        });
      }
    }
    return out;
  }

  function setSyncBadge(status, detail) {
    const badge = document.getElementById("accountSyncBadge");
    const sub = document.getElementById("accountLastSynced");
    if (badge) {
      if (status === "syncing") {
        badge.textContent = "Syncing...";
        badge.className = "px-2 py-0.5 rounded-full text-[11px] font-medium badge-neutral";
        badge.style.backgroundColor = "";
        badge.style.color = "";
      } else if (status === "synced") {
        badge.textContent = "Synced";
        badge.className = "px-2 py-0.5 rounded-full text-[11px] font-medium";
        badge.style.backgroundColor = "rgba(16, 185, 129, 0.14)";
        badge.style.color = "#10b981";
      } else if (status === "error") {
        badge.textContent = "Sync issue";
        badge.className = "px-2 py-0.5 rounded-full text-[11px] font-medium";
        badge.style.backgroundColor = "rgba(239, 68, 68, 0.14)";
        badge.style.color = "var(--danger)";
      }
    }
    if (sub && detail) sub.textContent = detail;
  }

  function updateAccountUI() {
    const dot = document.getElementById("accountStatusDot");
    const btnAccount = document.getElementById("btnAccount");
    const signedOutView = document.getElementById("accountSignedOutView");
    const signedInView = document.getElementById("accountSignedInView");
    const emailDisplay = document.getElementById("accountUserEmail");
    const lastSyncedEl = document.getElementById("accountLastSynced");

    if (currentUser) {
      if (dot) dot.classList.remove("hidden");
      if (btnAccount) btnAccount.title = `Signed in as ${getDisplayName(currentUser)}`;
      if (signedOutView) signedOutView.classList.add("hidden");
      if (signedInView) signedInView.classList.remove("hidden");
      if (emailDisplay) emailDisplay.textContent = getDisplayName(currentUser) || "Signed in";
      if (lastSyncedEl && lastSyncedAt) {
        lastSyncedEl.textContent = `Last synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
      }
    } else {
      if (dot) dot.classList.add("hidden");
      if (btnAccount) btnAccount.title = "Account & Cloud Sync";
      if (signedOutView) signedOutView.classList.remove("hidden");
      if (signedInView) signedInView.classList.add("hidden");
    }
    window.dispatchEvent(new CustomEvent("orbitdeck:authchange", { detail: { user: currentUser } }));
    if (window.lucide) lucide.createIcons();
  }

  function showModalMessage(text, isError) {
    const el = document.getElementById("accountAuthMsg");
    if (!el) return;
    if (!text) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.textContent = text;
    el.classList.remove("hidden");
    el.style.color = isError ? "var(--danger)" : "#10b981";
  }

  function setAuthMode(mode) {
    authMode = mode;
    const tabIn = document.getElementById("tabAccountSignIn");
    const tabUp = document.getElementById("tabAccountSignUp");
    const submitBtn = document.getElementById("btnAccountSubmit");
    const forgotBtn = document.getElementById("btnAccountForgot");
    if (tabIn) tabIn.classList.toggle("is-active", mode === "signin");
    if (tabUp) tabUp.classList.toggle("is-active", mode === "signup");
    if (submitBtn) submitBtn.textContent = mode === "signin" ? "Sign In" : "Create Account";
    if (forgotBtn) forgotBtn.classList.toggle("hidden", mode !== "signin");
    showModalMessage("", false);
  }

  function openAccountModal() {
    const modal = document.getElementById("accountModal");
    if (!modal) return;
    showModalMessage("", false);
    updateAccountUI();
    modal.classList.remove("hidden");
    if (!currentUser) {
      const emailInput = document.getElementById("accountEmailInput");
      if (emailInput) setTimeout(() => emailInput.focus(), 50);
    }
  }

  function closeAccountModal() {
    const modal = document.getElementById("accountModal");
    if (modal) modal.classList.add("hidden");
  }

  async function pushToCloud(silent) {
    const client = getClient();
    if (!client || !currentUser || !window.OrbitDeckApp) return false;
    isSyncing = true;
    setSyncBadge("syncing");
    try {
      const snap = window.OrbitDeckApp.getSnapshot();
      const { error } = await client
        .from("user_progress")
        .upsert(
          {
            user_id: currentUser.id,
            flashcard_progress: snap.flashcard_progress,
            test_results: snap.test_results,
            updated_at: new Date().toISOString()
          },
          { onConflict: "user_id" }
        );
      if (error) throw error;
      lastSyncedAt = new Date();
      setSyncBadge("synced", `Last synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
      if (!silent) window.OrbitDeckApp.showToast("Synced to cloud");
      return true;
    } catch (err) {
      console.error("OrbitDeck cloud push failed:", err);
      setSyncBadge("error", "Saved locally — cloud sync failed");
      return false;
    } finally {
      isSyncing = false;
    }
  }

  async function pullAndMerge(showFeedback) {
    const client = getClient();
    if (!client || !currentUser || !window.OrbitDeckApp) return;
    isSyncing = true;
    setSyncBadge("syncing");
    try {
      const { data, error } = await client
        .from("user_progress")
        .select("flashcard_progress, test_results, updated_at")
        .eq("user_id", currentUser.id)
        .maybeSingle();

      if (error) throw error;

      const localSnap = window.OrbitDeckApp.getSnapshot();
      if (data && (hasData(data.flashcard_progress) || hasData(data.test_results))) {
        const mergedFp = mergeFlashcardProgress(localSnap.flashcard_progress, data.flashcard_progress);
        const mergedTests = mergeTestResults(localSnap.test_results, data.test_results);
        window.OrbitDeckApp.applySnapshot(mergedFp, mergedTests);
        await pushToCloud(true);
      } else {
        await pushToCloud(true);
      }

      lastSyncedAt = new Date();
      setSyncBadge("synced", `Last synced ${lastSyncedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
      if (showFeedback) window.OrbitDeckApp.showToast("Cloud progress synced");
    } catch (err) {
      console.error("OrbitDeck cloud pull failed:", err);
      setSyncBadge("error", "Could not sync right now");
    } finally {
      isSyncing = false;
    }
  }

  function schedulePush() {
    if (!currentUser) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushToCloud(true);
    }, 800);
  }

  function bindModalEvents() {
    const btnAccount = document.getElementById("btnAccount");
    const btnClose = document.getElementById("btnCloseAccountModal");
    const modal = document.getElementById("accountModal");
    const tabIn = document.getElementById("tabAccountSignIn");
    const tabUp = document.getElementById("tabAccountSignUp");
    const form = document.getElementById("accountAuthForm");
    const visBtn = document.getElementById("btnToggleAccountPassVis");
    const passInput = document.getElementById("accountPasswordInput");
    const passEye = document.getElementById("accountPassEyeIcon");
    const forgotBtn = document.getElementById("btnAccountForgot");
    const syncBtn = document.getElementById("btnAccountSyncNow");
    const signOutBtn = document.getElementById("btnAccountSignOut");

    if (btnAccount) btnAccount.addEventListener("click", openAccountModal);
    if (btnClose) btnClose.addEventListener("click", closeAccountModal);
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeAccountModal();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal && !modal.classList.contains("hidden")) {
        closeAccountModal();
      }
    });

    if (tabIn) tabIn.addEventListener("click", () => setAuthMode("signin"));
    if (tabUp) tabUp.addEventListener("click", () => setAuthMode("signup"));

    if (visBtn && passInput) {
      visBtn.addEventListener("click", () => {
        const showing = passInput.type === "text";
        passInput.type = showing ? "password" : "text";
        if (passEye) {
          passEye.setAttribute("data-lucide", showing ? "eye" : "eye-off");
          if (window.lucide) lucide.createIcons();
        }
      });
    }

    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const client = getClient();
        if (!client) {
          showModalMessage("Cloud sync library failed to load. Check your internet connection.", true);
          return;
        }
        const rawIdent = (document.getElementById("accountEmailInput")?.value || "").trim();
        const ident = normalizeIdentifier(rawIdent);
        const password = document.getElementById("accountPasswordInput")?.value || "";
        const submitBtn = document.getElementById("btnAccountSubmit");

        if (ident.error) {
          showModalMessage(ident.error, true);
          return;
        }
        if (password.length < 6) {
          showModalMessage("Password must be at least 6 characters.", true);
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = authMode === "signin" ? "Signing in..." : "Creating account...";
        }
        showModalMessage("", false);

        try {
          if (authMode === "signin") {
            const { data, error } = await client.auth.signInWithPassword({ email: ident.email, password });
            if (error) throw error;
            currentUser = data.user;
            if (passInput) passInput.value = "";
            updateAccountUI();
            await pullAndMerge(true);
            closeAccountModal();
          } else {
            const { data, error } = await client.auth.signUp({
              email: ident.email,
              password,
              options: {
                data: ident.username ? { username: ident.username } : {},
                emailRedirectTo: window.location.origin + window.location.pathname
              }
            });
            if (error) throw error;
            if (data.session && data.user) {
              currentUser = data.user;
              if (passInput) passInput.value = "";
              updateAccountUI();
              await pullAndMerge(true);
              closeAccountModal();
            } else {
              showModalMessage(ident.isUsername ? "Account created! Turn off 'Confirm email' in Supabase Auth settings to sign in with usernames immediately." : "Account created! Check your email to confirm your address, then sign in.", false);
              setAuthMode("signin");
            }
          }
        } catch (err) {
          showModalMessage(err.message || "Authentication failed. Please try again.", true);
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = authMode === "signin" ? "Sign In" : "Create Account";
          }
        }
      });
    }

    if (forgotBtn) {
      forgotBtn.addEventListener("click", async () => {
        const client = getClient();
        const rawIdent = (document.getElementById("accountEmailInput")?.value || "").trim();
        const ident = normalizeIdentifier(rawIdent);
        if (ident.error) {
          showModalMessage(ident.error, true);
          return;
        }
        if (ident.isUsername) {
          showModalMessage("Password reset emails are only available for accounts created with an email address.", true);
          return;
        }
        if (!client) return;
        try {
          const { error } = await client.auth.resetPasswordForEmail(ident.email, {
            redirectTo: "https://bitfree213.github.io/orbitdeck/"
          });
          if (error) throw error;
          showModalMessage("Password reset link sent to your email.", false);
        } catch (err) {
          showModalMessage(err.message || "Could not send reset email.", true);
        }
      });
    }

    if (syncBtn) {
      syncBtn.addEventListener("click", async () => {
        if (isSyncing) return;
        await pullAndMerge(true);
      });
    }

    if (signOutBtn) {
      signOutBtn.addEventListener("click", async () => {
        const client = getClient();
        if (!client) return;
        await client.auth.signOut();
        currentUser = null;
        lastSyncedAt = null;
        updateAccountUI();
        if (window.OrbitDeckApp) window.OrbitDeckApp.showToast("Signed out");
      });
    }
  }

  async function init() {
    bindModalEvents();
    const client = getClient();
    if (!client) return;

    try {
      const { data } = await client.auth.getSession();
      if (data && data.session && data.session.user) {
        currentUser = data.session.user;
        updateAccountUI();
        await pullAndMerge(false);
      } else {
        updateAccountUI();
      }

      client.auth.onAuthStateChange((event, session) => {
        const prevId = currentUser ? currentUser.id : null;
        currentUser = session && session.user ? session.user : null;
        updateAccountUI();
        if (currentUser && currentUser.id !== prevId && event === "SIGNED_IN") {
          pullAndMerge(false);
        }
      });
    } catch (err) {
      console.error("OrbitDeck auth init error:", err);
    }
  }

  window.OrbitSync = {
    init,
    schedulePush,
    syncNow: () => pullAndMerge(true),
    openModal: openAccountModal,
    getClient,
    getUser: () => currentUser,
    normalizeIdentifier,
    getDisplayName,
  };
})();
