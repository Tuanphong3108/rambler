/* Keeps one small Gemini window alive and passes dictation between the page and that window. */

const GEMINI_URL = "https://gemini.google.com/app/af95396b62a28aa6";
const GEMINI_URL_PATTERN = "https://gemini.google.com/*";
const STORE_KEY = "geminiWindowState";
const SCHEMA_VERSION = 1;

const INSTRUCTION =
  "Hãy làm sạch và biên tập lại đoạn văn bản chuyển từ giọng nói sau đây theo phong cách của Google Rambler: " +
  "loại bỏ hoàn toàn các từ thừa, từ đệm (như à, ờ, thì, là, kiểu như, ừm...), sửa lỗi chính tả, sắp xếp lại câu chữ " +
  "cho mạch lạc, rõ nghĩa và thêm đầy đủ dấu chấm, dấu phẩy phù hợp. Tuyệt đối KHÔNG thêm bất kỳ câu mở đầu, " +
  "giải thích, bình luận hay gợi mở nào khác; hạn chế tối đa định dạng Markdown, chỉ trả về duy nhất đoạn văn bản " +
  "đã được làm sạch:";

interface SavedWindow {
  schemaVersion: number;
  windowId: number | null;
  tabId: number | null;
}

interface AskReply {
  ok: boolean;
  text?: string;
  message?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildPrompt(raw: string): string {
  return `${INSTRUCTION}\n\n${raw.trim()}`;
}

/* Saved window bookkeeping ---------------------------------------------- */

async function readState(): Promise<SavedWindow> {
  const stored = await chrome.storage.local.get(STORE_KEY);
  const raw = stored[STORE_KEY] as Record<string, unknown> | undefined;
  const state: SavedWindow = { schemaVersion: SCHEMA_VERSION, windowId: null, tabId: null };
  if (raw && typeof raw === "object") {
    // Older saves only had these two numbers; keep them and stamp the current version.
    if (typeof raw.windowId === "number") state.windowId = raw.windowId;
    if (typeof raw.tabId === "number") state.tabId = raw.tabId;
  }
  return state;
}

async function saveState(windowId: number, tabId: number): Promise<void> {
  const state: SavedWindow = { schemaVersion: SCHEMA_VERSION, windowId, tabId };
  await chrome.storage.local.set({ [STORE_KEY]: state });
}

async function forgetWindow(windowId: number): Promise<void> {
  const state = await readState();
  if (state.windowId === windowId) {
    await chrome.storage.local.set({
      [STORE_KEY]: { schemaVersion: SCHEMA_VERSION, windowId: null, tabId: null } as SavedWindow,
    });
  }
}

/* The Gemini window ------------------------------------------------------ */

async function ensureGeminiTab(): Promise<{ windowId: number; tabId: number }> {
  const state = await readState();

  if (state.windowId !== null) {
    try {
      const win = await chrome.windows.get(state.windowId);
      const windowId = win.id!;
      const tabs = await chrome.tabs.query({ windowId });
      const geminiTab = tabs.find((tab) => (tab.url ?? "").indexOf("https://gemini.google.com/") === 0);
      const chosen = geminiTab ?? tabs[0];
      if (chosen?.id !== undefined) {
        await saveState(windowId, chosen.id);
        return { windowId, tabId: chosen.id };
      }
    } catch {
      // The window was closed: fall through and open a fresh one.
    }
  }

  const existing = await chrome.tabs.query({ url: GEMINI_URL_PATTERN });
  const reused = existing[0];
  if (reused?.id !== undefined) {
    await saveState(reused.windowId, reused.id);
    return { windowId: reused.windowId, tabId: reused.id };
  }

  const created = await chrome.windows.create({
    url: GEMINI_URL,
    type: "popup",
    width: 460,
    height: 660,
    focused: false,
  });
  const windowId = created.id!;
  const openedTabs = await chrome.tabs.query({ windowId });
  const tabId = created.tabs?.[0]?.id ?? openedTabs[0].id!;
  await saveState(windowId, tabId);

  try {
    await chrome.windows.update(windowId, { state: "minimized" });
  } catch {
    // Some systems do not allow minimized popups; the window stays small and unfocused instead.
  }

  return { windowId, tabId };
}

async function waitForBridge(tabId: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < 30000) {
    try {
      const reply = (await chrome.tabs.sendMessage(tabId, { type: "GEMINI_PING" })) as { ready?: boolean } | undefined;
      if (reply?.ready) return true;
    } catch {
      // The Gemini page is still loading its scripts.
    }
    await sleep(700);
  }
  return false;
}

async function askGemini(raw: string): Promise<AskReply> {
  const target = await ensureGeminiTab();
  const ready = await waitForBridge(target.tabId);
  if (!ready) {
    return {
      ok: false,
      message: "Cửa sổ Gemini chưa tải xong. Hãy bấm biểu tượng extension để mở cửa sổ đó rồi thử lại.",
    };
  }

  try {
    const reply = (await chrome.tabs.sendMessage(target.tabId, {
      type: "GEMINI_ASK",
      prompt: buildPrompt(raw),
    })) as AskReply | undefined;
    const text = typeof reply?.text === "string" ? reply.text.trim() : "";
    if (reply?.ok && text) return { ok: true, text };
    return {
      ok: false,
      message: reply?.message ?? "Gemini chưa trả về nội dung nào. Hãy thử lại nhé.",
    };
  } catch {
    return {
      ok: false,
      message: "Cửa sổ Gemini chưa sẵn sàng. Hãy bấm biểu tượng extension để mở nó rồi thử lại.",
    };
  }
}

async function showGeminiWindow(): Promise<void> {
  try {
    const { windowId, tabId } = await ensureGeminiTab();
    await chrome.windows.update(windowId, { focused: true, state: "normal" });
    await chrome.tabs.update(tabId, { active: true });
  } catch (issue) {
    console.warn("Rambler Voice: could not bring the Gemini window forward", issue);
  }
}

/* Dictation on the site the user allowed --------------------------------- */

interface SiteAsk {
  tabId?: number;
  origin?: string;
}

function scriptIdFor(origin: string): string {
  return `dictation-${origin.replace(/[^a-zA-Z0-9]/g, "-")}`;
}

async function registerDictation(origin: string): Promise<void> {
  const id = scriptIdFor(origin);
  const spec = {
    id,
    matches: [`${origin}/*`],
    js: ["content.js"],
    css: ["styles.css"],
    runAt: "document_idle" as const,
    allFrames: true,
  };
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length > 0) {
    // Refresh an older copy so a stale rule from a previous version cannot block this site.
    await chrome.scripting.updateContentScripts([spec]);
    return;
  }
  await chrome.scripting.registerContentScripts([spec]);
}

async function injectDictation(tabId: number): Promise<void> {
  // This function is handed to Chrome and runs inside the page itself, where the page's global object exists.
  const check = () =>
    (globalThis as unknown as Record<string, unknown>).__ramblerVoiceWatching === true;

  let alreadyThere = false;
  try {
    const checks = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: check });
    alreadyThere = checks.some((item) => item.result === true);
  } catch {
    // A part of the page refused the check; look at the page itself only.
    const top = await chrome.scripting.executeScript({ target: { tabId }, func: check });
    alreadyThere = top.some((item) => item.result === true);
  }
  if (alreadyThere) return;

  try {
    await chrome.scripting.insertCSS({ target: { tabId, allFrames: true }, files: ["styles.css"] });
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
  } catch {
    // Some frames stay closed to extensions; the main page is enough.
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["styles.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  }
}

async function pingDictation(tabId: number, attempts: number): Promise<boolean> {
  for (let tries = 0; tries < attempts; tries += 1) {
    try {
      const reply = (await chrome.tabs.sendMessage(tabId, { type: "DICTATION_PING" })) as { ready?: boolean } | undefined;
      if (reply?.ready) return true;
    } catch {
      // The page has not received the dictation code yet.
    }
    await sleep(250);
  }
  return false;
}

async function enableSite(site: SiteAsk): Promise<{ ok: boolean; message?: string }> {
  const origin = site.origin ?? "";
  const tabId = site.tabId;
  if (!origin || tabId === undefined) {
    return { ok: false, message: "Hãy mở trang bạn muốn nhập bằng giọng nói rồi thử lại." };
  }

  try {
    await registerDictation(origin);
  } catch (issue) {
    // Remembering the site can fail on some setups; the page open now can still get dictation.
    console.warn("Rambler Voice: could not remember this site", issue);
  }

  try {
    await injectDictation(tabId);
  } catch (issue) {
    console.warn("Rambler Voice: could not start dictation on this page", issue);
    return {
      ok: false,
      message: "Chrome không cho phép dùng trên trang này. Hãy tải lại trang rồi thử lại nhé.",
    };
  }

  const listening = await pingDictation(tabId, 8);
  if (!listening) {
    return {
      ok: false,
      message: "Trang này chưa nhận được phần nhập bằng giọng nói. Hãy tải lại trang rồi bấm bật lại nhé.",
    };
  }
  return { ok: true };
}

async function startGemini(): Promise<void> {
  try {
    await ensureGeminiTab();
  } catch (issue) {
    console.warn("Rambler Voice: could not open the Gemini window", issue);
  }
}

/* Wiring ----------------------------------------------------------------- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const kind = (message as { type?: string } | undefined)?.type;
  if (kind === "GEMINI_REQUEST") {
    const text = (message as { text?: string }).text ?? "";
    askGemini(String(text))
      .then((reply) => sendResponse(reply))
      .catch(() =>
        sendResponse({
          ok: false,
          message: "Không kết nối được với cửa sổ Gemini. Hãy bấm biểu tượng extension rồi thử lại.",
        }),
      );
    return true;
  }
  if (kind === "ENABLE_SITE") {
    enableSite(message as SiteAsk)
      .then((reply) => sendResponse(reply))
      .catch(() =>
        sendResponse({ ok: false, message: "Chưa bật được nhập bằng giọng nói trên trang này. Hãy thử lại nhé." }),
      );
    return true;
  }
  if (kind === "DICTATION_CHECK") {
    const tabId = (message as { tabId?: number }).tabId;
    if (typeof tabId !== "number") {
      sendResponse({ ok: false });
      return false;
    }
    pingDictation(tabId, 4)
      .then((ready) => sendResponse({ ok: ready }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (kind === "SHOW_GEMINI") {
    showGeminiWindow()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false, message: "Chưa mở được cửa sổ Gemini. Hãy thử lại nhé." }));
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
