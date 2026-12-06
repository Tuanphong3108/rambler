(() => {
  // popup.ts
  var stateLine = document.getElementById("site-state");
  var enableButton = document.getElementById("enable");
  var siteNote = document.getElementById("site-note");
  var geminiButton = document.getElementById("open-gemini");
  var geminiNote = document.getElementById("gemini-note");
  var languageSelect = document.getElementById("language");
  var languageNote = document.getElementById("language-note");
  var SETTINGS_KEY = "dictationSettings";
  var SETTINGS_VERSION = 1;
  var LANGUAGE_LABELS = {
    "vi-VN": "Ti\u1EBFng Vi\u1EC7t",
    "en-US": "Ti\u1EBFng Anh",
    auto: "ng\xF4n ng\u1EEF c\u1EE7a trang"
  };
  function isLanguageChoice(value) {
    return value === "vi-VN" || value === "en-US" || value === "auto";
  }
  async function readLanguage() {
    try {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      const raw = stored[SETTINGS_KEY];
      if (raw && typeof raw === "object" && isLanguageChoice(raw.lang))
        return raw.lang;
    } catch {
    }
    return "vi-VN";
  }
  async function paintLanguage() {
    languageSelect.value = await readLanguage();
  }
  async function saveLanguage() {
    const chosen = languageSelect.value;
    if (!isLanguageChoice(chosen))
      return;
    try {
      await chrome.storage.local.set({ [SETTINGS_KEY]: { schemaVersion: SETTINGS_VERSION, lang: chosen } });
      showNote(languageNote, `\u0110\xE3 l\u01B0u. L\u1EA7n n\xF3i t\u1EDBi micro s\u1EBD nghe b\u1EB1ng ${LANGUAGE_LABELS[chosen]}.`);
    } catch {
      showNote(languageNote, "Ch\u01B0a l\u01B0u \u0111\u01B0\u1EE3c l\u1EF1a ch\u1ECDn n\xE0y. H\xE3y b\u1EA5m l\u1EA1i nh\xE9.");
    }
  }
  var activeTabId = null;
  var origin = "";
  function showNote(target, text) {
    target.textContent = text;
    target.hidden = false;
  }
  function hideNote(target) {
    target.textContent = "";
    target.hidden = true;
  }
  async function readActiveTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  }
  async function pingDictation(tabId, attempts) {
    for (let tries = 0; tries < attempts; tries += 1) {
      try {
        const reply = await chrome.runtime.sendMessage({ type: "DICTATION_CHECK", tabId });
        if (reply?.ok)
          return true;
      } catch {
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return false;
  }
  async function paintSite() {
    const tab = await readActiveTab();
    activeTabId = tab?.id ?? null;
    const url = tab?.url ?? "";
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      stateLine.textContent = "Trang \u0111ang m\u1EDF kh\xF4ng ph\u1EA3i trang web, n\xEAn ch\u01B0a d\xF9ng \u0111\u01B0\u1EE3c nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i \u1EDF \u0111\xE2y.";
      enableButton.hidden = true;
      return;
    }
    if (parsed.protocol !== "https:") {
      stateLine.textContent = "Chrome ch\u1EC9 cho ph\xE9p nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i tr\xEAn trang c\xF3 \u0111\u1ECBa ch\u1EC9 b\u1EAFt \u0111\u1EA7u b\u1EB1ng https. Trang n\xE0y th\xEC ch\u01B0a.";
      enableButton.hidden = true;
      return;
    }
    origin = parsed.origin;
    const host = parsed.host;
    const tabId = activeTabId;
    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: [`${origin}/*`] });
    } catch {
      granted = false;
    }
    const listening = granted && tabId !== null ? await pingDictation(tabId, 3) : false;
    if (granted && listening) {
      stateLine.textContent = `\u0110\xE3 b\u1EADt cho ${host}. B\u1EA5m v\xE0o m\u1ED9t \xF4 nh\u1EADp li\u1EC7u \u0111\u1EC3 th\u1EA5y n\xFAt micro.`;
      enableButton.textContent = "B\u1EADt l\u1EA1i tr\xEAn trang n\xE0y";
    } else if (granted) {
      stateLine.textContent = `Trang ${host} ch\u01B0a nh\u1EADn \u0111\u01B0\u1EE3c nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i. B\u1EA5m n\xFAt b\xEAn d\u01B0\u1EDBi \u0111\u1EC3 b\u1EADt ngay.`;
      enableButton.textContent = "B\u1EADt nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i tr\xEAn trang n\xE0y";
    } else {
      stateLine.textContent = `Ch\u01B0a b\u1EADt cho ${host}. Chrome s\u1EBD h\u1ECFi b\u1EA1n m\u1ED9t l\u1EA7n cho trang n\xE0y th\xF4i.`;
      enableButton.textContent = "B\u1EADt nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i tr\xEAn trang n\xE0y";
    }
    enableButton.hidden = false;
  }
  async function enableSite() {
    hideNote(siteNote);
    if (activeTabId === null || !origin) {
      showNote(siteNote, "H\xE3y m\u1EDF trang b\u1EA1n mu\u1ED1n nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i r\u1ED3i b\u1EA5m l\u1EA1i nh\xE9.");
      return;
    }
    const tabId = activeTabId;
    let granted = false;
    try {
      granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
    } catch {
      showNote(siteNote, "Chrome ch\u01B0a m\u1EDF \u0111\u01B0\u1EE3c h\u1ED9p xin ph\xE9p. H\xE3y th\u1EED b\u1EA5m l\u1EA1i nh\xE9.");
      return;
    }
    if (!granted) {
      showNote(siteNote, "B\u1EA1n ch\u01B0a cho ph\xE9p trang n\xE0y n\xEAn ch\u01B0a b\u1EADt \u0111\u01B0\u1EE3c. B\u1EA5m l\u1EA1i n\u1EBFu b\u1EA1n \u0111\u1ED5i \xFD nh\xE9.");
      return;
    }
    enableButton.disabled = true;
    try {
      const reply = await chrome.runtime.sendMessage({
        type: "ENABLE_SITE",
        tabId,
        origin
      });
      if (reply?.ok) {
        enableButton.disabled = false;
        await paintSite();
        showNote(siteNote, "\u0110\xE3 b\u1EADt. B\u1EA5m v\xE0o \xF4 b\u1EA1n mu\u1ED1n \u0111i\u1EC1n r\u1ED3i b\u1EA5m n\xFAt micro nh\xE9.");
        return;
      }
      showNote(siteNote, reply?.message ?? "Ch\u01B0a b\u1EADt \u0111\u01B0\u1EE3c tr\xEAn trang n\xE0y. H\xE3y t\u1EA3i l\u1EA1i trang r\u1ED3i th\u1EED l\u1EA1i nh\xE9.");
    } catch {
      showNote(siteNote, "Ch\u01B0a b\u1EADt \u0111\u01B0\u1EE3c tr\xEAn trang n\xE0y. H\xE3y t\u1EA3i l\u1EA1i trang r\u1ED3i th\u1EED l\u1EA1i nh\xE9.");
    }
    enableButton.disabled = false;
    await paintSite();
  }
  async function openGemini() {
    hideNote(geminiNote);
    geminiButton.disabled = true;
    try {
      const reply = await chrome.runtime.sendMessage({ type: "SHOW_GEMINI" });
      if (!reply?.ok) {
        showNote(geminiNote, reply?.message ?? "Ch\u01B0a m\u1EDF \u0111\u01B0\u1EE3c c\u1EEDa s\u1ED5 Gemini. H\xE3y th\u1EED l\u1EA1i nh\xE9.");
      }
    } catch {
      showNote(geminiNote, "Ch\u01B0a m\u1EDF \u0111\u01B0\u1EE3c c\u1EEDa s\u1ED5 Gemini. H\xE3y th\u1EED l\u1EA1i nh\xE9.");
    }
    geminiButton.disabled = false;
  }
  enableButton.addEventListener("click", () => {
    void enableSite();
  });
  geminiButton.addEventListener("click", () => {
    void openGemini();
  });
  languageSelect.addEventListener("change", () => {
    void saveLanguage();
  });
  void paintLanguage();
  void paintSite();
})();
