(() => {
  // background.ts
  var GEMINI_URL = "https://gemini.google.com/app/af95396b62a28aa6";
  var GEMINI_URL_PATTERN = "https://gemini.google.com/*";
  var STORE_KEY = "geminiWindowState";
  var SCHEMA_VERSION = 1;
  var INSTRUCTION = "H\xE3y l\xE0m s\u1EA1ch v\xE0 bi\xEAn t\u1EADp l\u1EA1i \u0111o\u1EA1n v\u0103n b\u1EA3n chuy\u1EC3n t\u1EEB gi\u1ECDng n\xF3i sau \u0111\xE2y theo phong c\xE1ch c\u1EE7a Google Rambler: lo\u1EA1i b\u1ECF ho\xE0n to\xE0n c\xE1c t\u1EEB th\u1EEBa, t\u1EEB \u0111\u1EC7m (nh\u01B0 \xE0, \u1EDD, th\xEC, l\xE0, ki\u1EC3u nh\u01B0, \u1EEBm...), s\u1EEDa l\u1ED7i ch\xEDnh t\u1EA3, s\u1EAFp x\u1EBFp l\u1EA1i c\xE2u ch\u1EEF cho m\u1EA1ch l\u1EA1c, r\xF5 ngh\u0129a v\xE0 th\xEAm \u0111\u1EA7y \u0111\u1EE7 d\u1EA5u ch\u1EA5m, d\u1EA5u ph\u1EA9y ph\xF9 h\u1EE3p. Tuy\u1EC7t \u0111\u1ED1i KH\xD4NG th\xEAm b\u1EA5t k\u1EF3 c\xE2u m\u1EDF \u0111\u1EA7u, gi\u1EA3i th\xEDch, b\xECnh lu\u1EADn hay g\u1EE3i m\u1EDF n\xE0o kh\xE1c; h\u1EA1n ch\u1EBF t\u1ED1i \u0111a \u0111\u1ECBnh d\u1EA1ng Markdown, ch\u1EC9 tr\u1EA3 v\u1EC1 duy nh\u1EA5t \u0111o\u1EA1n v\u0103n b\u1EA3n \u0111\xE3 \u0111\u01B0\u1EE3c l\xE0m s\u1EA1ch:";
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function buildPrompt(raw) {
    return `${INSTRUCTION}

${raw.trim()}`;
  }
  async function readState() {
    const stored = await chrome.storage.local.get(STORE_KEY);
    const raw = stored[STORE_KEY];
    const state = { schemaVersion: SCHEMA_VERSION, windowId: null, tabId: null };
    if (raw && typeof raw === "object") {
      if (typeof raw.windowId === "number")
        state.windowId = raw.windowId;
      if (typeof raw.tabId === "number")
        state.tabId = raw.tabId;
    }
    return state;
  }
  async function saveState(windowId, tabId) {
    const state = { schemaVersion: SCHEMA_VERSION, windowId, tabId };
    await chrome.storage.local.set({ [STORE_KEY]: state });
  }
  async function forgetWindow(windowId) {
    const state = await readState();
    if (state.windowId === windowId) {
      await chrome.storage.local.set({
        [STORE_KEY]: { schemaVersion: SCHEMA_VERSION, windowId: null, tabId: null }
      });
    }
  }
  async function ensureGeminiTab() {
    const state = await readState();
    if (state.windowId !== null) {
      try {
        const win = await chrome.windows.get(state.windowId);
        const windowId2 = win.id;
        const tabs = await chrome.tabs.query({ windowId: windowId2 });
        const geminiTab = tabs.find((tab) => (tab.url ?? "").indexOf("https://gemini.google.com/") === 0);
        const chosen = geminiTab ?? tabs[0];
        if (chosen?.id !== void 0) {
          await saveState(windowId2, chosen.id);
          return { windowId: windowId2, tabId: chosen.id };
        }
      } catch {
      }
    }
    const existing = await chrome.tabs.query({ url: GEMINI_URL_PATTERN });
    const reused = existing[0];
    if (reused?.id !== void 0) {
      await saveState(reused.windowId, reused.id);
      return { windowId: reused.windowId, tabId: reused.id };
    }
    const created = await chrome.windows.create({
      url: GEMINI_URL,
      type: "popup",
      width: 460,
      height: 660,
      focused: false
    });
    const windowId = created.id;
    const openedTabs = await chrome.tabs.query({ windowId });
    const tabId = created.tabs?.[0]?.id ?? openedTabs[0].id;
    await saveState(windowId, tabId);
    try {
      await chrome.windows.update(windowId, { state: "minimized" });
    } catch {
    }
    return { windowId, tabId };
  }
  async function waitForBridge(tabId) {
    const started = Date.now();
    while (Date.now() - started < 3e4) {
      try {
        const reply = await chrome.tabs.sendMessage(tabId, { type: "GEMINI_PING" });
        if (reply?.ready)
          return true;
      } catch {
      }
      await sleep(700);
    }
    return false;
  }
  async function askGemini(raw) {
    const target = await ensureGeminiTab();
    const ready = await waitForBridge(target.tabId);
    if (!ready) {
      return {
        ok: false,
        message: "C\u1EEDa s\u1ED5 Gemini ch\u01B0a t\u1EA3i xong. H\xE3y b\u1EA5m bi\u1EC3u t\u01B0\u1EE3ng extension \u0111\u1EC3 m\u1EDF c\u1EEDa s\u1ED5 \u0111\xF3 r\u1ED3i th\u1EED l\u1EA1i."
      };
    }
    try {
      const reply = await chrome.tabs.sendMessage(target.tabId, {
        type: "GEMINI_ASK",
        prompt: buildPrompt(raw)
      });
      const text = typeof reply?.text === "string" ? reply.text.trim() : "";
      if (reply?.ok && text)
        return { ok: true, text };
      return {
        ok: false,
        message: reply?.message ?? "Gemini ch\u01B0a tr\u1EA3 v\u1EC1 n\u1ED9i dung n\xE0o. H\xE3y th\u1EED l\u1EA1i nh\xE9."
      };
    } catch {
      return {
        ok: false,
        message: "C\u1EEDa s\u1ED5 Gemini ch\u01B0a s\u1EB5n s\xE0ng. H\xE3y b\u1EA5m bi\u1EC3u t\u01B0\u1EE3ng extension \u0111\u1EC3 m\u1EDF n\xF3 r\u1ED3i th\u1EED l\u1EA1i."
      };
    }
  }
  async function showGeminiWindow() {
    try {
      const { windowId, tabId } = await ensureGeminiTab();
      await chrome.windows.update(windowId, { focused: true, state: "normal" });
      await chrome.tabs.update(tabId, { active: true });
    } catch (issue) {
      console.warn("Rambler Voice: could not bring the Gemini window forward", issue);
    }
  }
  function scriptIdFor(origin) {
    return `dictation-${origin.replace(/[^a-zA-Z0-9]/g, "-")}`;
  }
  async function registerDictation(origin) {
    const id = scriptIdFor(origin);
    const spec = {
      id,
      matches: [`${origin}/*`],
      js: ["content.js"],
      css: ["styles.css"],
      runAt: "document_idle",
      allFrames: true
    };
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length > 0) {
      await chrome.scripting.updateContentScripts([spec]);
      return;
    }
    await chrome.scripting.registerContentScripts([spec]);
  }
  async function injectDictation(tabId) {
    const check = () => globalThis.__ramblerVoiceWatching === true;
    let alreadyThere = false;
    try {
      const checks = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: check });
      alreadyThere = checks.some((item) => item.result === true);
    } catch {
      const top = await chrome.scripting.executeScript({ target: { tabId }, func: check });
      alreadyThere = top.some((item) => item.result === true);
    }
    if (alreadyThere)
      return;
    try {
      await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: ["styles.css"] });
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
    } catch {
      await chrome.scripting.insertCSS({ target: { tabId }, files: ["styles.css"] });
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    }
  }
  async function pingDictation(tabId, attempts) {
    for (let tries = 0; tries < attempts; tries += 1) {
      try {
        const reply = await chrome.tabs.sendMessage(tabId, { type: "DICTATION_PING" });
        if (reply?.ready)
          return true;
      } catch {
      }
      await sleep(250);
    }
    return false;
  }
  async function enableSite(site) {
    const origin = site.origin ?? "";
    const tabId = site.tabId;
    if (!origin || tabId === void 0) {
      return { ok: false, message: "H\xE3y m\u1EDF trang b\u1EA1n mu\u1ED1n nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i r\u1ED3i th\u1EED l\u1EA1i." };
    }
    try {
      await registerDictation(origin);
    } catch (issue) {
      console.warn("Rambler Voice: could not remember this site", issue);
    }
    try {
      await injectDictation(tabId);
    } catch (issue) {
      console.warn("Rambler Voice: could not start dictation on this page", issue);
      return {
        ok: false,
        message: "Chrome kh\xF4ng cho ph\xE9p d\xF9ng tr\xEAn trang n\xE0y. H\xE3y t\u1EA3i l\u1EA1i trang r\u1ED3i th\u1EED l\u1EA1i nh\xE9."
      };
    }
    const listening = await pingDictation(tabId, 8);
    if (!listening) {
      return {
        ok: false,
        message: "Trang n\xE0y ch\u01B0a nh\u1EADn \u0111\u01B0\u1EE3c ph\u1EA7n nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i. H\xE3y t\u1EA3i l\u1EA1i trang r\u1ED3i b\u1EA5m b\u1EADt l\u1EA1i nh\xE9."
      };
    }
    return { ok: true };
  }
  async function startGemini() {
    try {
      await ensureGeminiTab();
    } catch (issue) {
      console.warn("Rambler Voice: could not open the Gemini window", issue);
    }
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const kind = message?.type;
    if (kind === "GEMINI_REQUEST") {
      const text = message.text ?? "";
      askGemini(String(text)).then((reply) => sendResponse(reply)).catch(
        () => sendResponse({
          ok: false,
          message: "Kh\xF4ng k\u1EBFt n\u1ED1i \u0111\u01B0\u1EE3c v\u1EDBi c\u1EEDa s\u1ED5 Gemini. H\xE3y b\u1EA5m bi\u1EC3u t\u01B0\u1EE3ng extension r\u1ED3i th\u1EED l\u1EA1i."
        })
      );
      return true;
    }
    if (kind === "ENABLE_SITE") {
      enableSite(message).then((reply) => sendResponse(reply)).catch(
        () => sendResponse({ ok: false, message: "Ch\u01B0a b\u1EADt \u0111\u01B0\u1EE3c nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i tr\xEAn trang n\xE0y. H\xE3y th\u1EED l\u1EA1i nh\xE9." })
      );
      return true;
    }
    if (kind === "DICTATION_CHECK") {
      const tabId = message.tabId;
      if (typeof tabId !== "number") {
        sendResponse({ ok: false });
        return false;
      }
      pingDictation(tabId, 4).then((ready) => sendResponse({ ok: ready })).catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (kind === "SHOW_GEMINI") {
      showGeminiWindow().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false, message: "Ch\u01B0a m\u1EDF \u0111\u01B0\u1EE3c c\u1EEDa s\u1ED5 Gemini. H\xE3y th\u1EED l\u1EA1i nh\xE9." }));
      return true;
    }
    return false;
  });
  chrome.runtime.onInstalled.addListener(() => {
    void startGemini();
  });
  chrome.runtime.onStartup.addListener(() => {
    void startGemini();
  });
  chrome.windows.onRemoved.addListener((windowId) => {
    void forgetWindow(windowId);
  });
})();
