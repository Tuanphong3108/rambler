/* Small window: switches dictation on for the page the user is on, and opens the Gemini window. */

interface Reply {
  ok?: boolean;
  message?: string;
}

const stateLine = document.getElementById("site-state") as HTMLParagraphElement;
const enableButton = document.getElementById("enable") as HTMLButtonElement;
const siteNote = document.getElementById("site-note") as HTMLParagraphElement;
const geminiButton = document.getElementById("open-gemini") as HTMLButtonElement;
const geminiNote = document.getElementById("gemini-note") as HTMLParagraphElement;
const languageSelect = document.getElementById("language") as HTMLSelectElement;
const languageNote = document.getElementById("language-note") as HTMLParagraphElement;

const SETTINGS_KEY = "dictationSettings";
const SETTINGS_VERSION = 1;
type LanguageChoice = "vi-VN" | "en-US" | "auto";

const LANGUAGE_LABELS: Record<LanguageChoice, string> = {
  "vi-VN": "Tiếng Việt",
  "en-US": "Tiếng Anh",
  auto: "ngôn ngữ của trang",
};

function isLanguageChoice(value: unknown): value is LanguageChoice {
  return value === "vi-VN" || value === "en-US" || value === "auto";
}

async function readLanguage(): Promise<LanguageChoice> {
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const raw = stored[SETTINGS_KEY] as Record<string, unknown> | undefined;
    // A save from an older version holds the same field, just without the version stamp.
    if (raw && typeof raw === "object" && isLanguageChoice(raw.lang)) return raw.lang;
  } catch {
    // Nothing saved yet: the microphone listens in Vietnamese by default.
  }
  return "vi-VN";
}

async function paintLanguage(): Promise<void> {
  languageSelect.value = await readLanguage();
}

async function saveLanguage(): Promise<void> {
  const chosen = languageSelect.value;
  if (!isLanguageChoice(chosen)) return;
  try {
    await chrome.storage.local.set({ [SETTINGS_KEY]: { schemaVersion: SETTINGS_VERSION, lang: chosen } });
    showNote(languageNote, `Đã lưu. Lần nói tới micro sẽ nghe bằng ${LANGUAGE_LABELS[chosen]}.`);
  } catch {
    showNote(languageNote, "Chưa lưu được lựa chọn này. Hãy bấm lại nhé.");
  }
}

let activeTabId: number | null = null;
let origin = "";

function showNote(target: HTMLParagraphElement, text: string): void {
  target.textContent = text;
  target.hidden = false;
}

function hideNote(target: HTMLParagraphElement): void {
  target.textContent = "";
  target.hidden = true;
}

async function readActiveTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

async function pingDictation(tabId: number, attempts: number): Promise<boolean> {
  for (let tries = 0; tries < attempts; tries += 1) {
    try {
      const reply = (await chrome.runtime.sendMessage({ type: "DICTATION_CHECK", tabId })) as Reply | undefined;
      if (reply?.ok) return true;
    } catch {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

async function paintSite(): Promise<void> {
  const tab = await readActiveTab();
  activeTabId = tab?.id ?? null;
  const url = tab?.url ?? "";

  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }

  if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
    stateLine.textContent =
      "Trang đang mở không phải trang web, nên chưa dùng được nhập bằng giọng nói ở đây.";
    enableButton.hidden = true;
    return;
  }

  if (parsed.protocol !== "https:") {
    stateLine.textContent =
      "Chrome chỉ cho phép nhập bằng giọng nói trên trang có địa chỉ bắt đầu bằng https. Trang này thì chưa.";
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
    stateLine.textContent = `Đã bật cho ${host}. Bấm vào một ô nhập liệu để thấy nút micro.`;
    enableButton.textContent = "Bật lại trên trang này";
  } else if (granted) {
    stateLine.textContent = `Trang ${host} chưa nhận được nhập bằng giọng nói. Bấm nút bên dưới để bật ngay.`;
    enableButton.textContent = "Bật nhập bằng giọng nói trên trang này";
  } else {
    stateLine.textContent = `Chưa bật cho ${host}. Chrome sẽ hỏi bạn một lần cho trang này thôi.`;
    enableButton.textContent = "Bật nhập bằng giọng nói trên trang này";
  }
  enableButton.hidden = false;
}

async function enableSite(): Promise<void> {
  hideNote(siteNote);
  if (activeTabId === null || !origin) {
    showNote(siteNote, "Hãy mở trang bạn muốn nhập bằng giọng nói rồi bấm lại nhé.");
    return;
  }
  const tabId = activeTabId;

  let granted = false;
  try {
    granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  } catch {
    showNote(siteNote, "Chrome chưa mở được hộp xin phép. Hãy thử bấm lại nhé.");
    return;
  }

  if (!granted) {
    showNote(siteNote, "Bạn chưa cho phép trang này nên chưa bật được. Bấm lại nếu bạn đổi ý nhé.");
    return;
  }

  enableButton.disabled = true;
  try {
    const reply = (await chrome.runtime.sendMessage({
      type: "ENABLE_SITE",
      tabId,
      origin,
    })) as Reply | undefined;
    if (reply?.ok) {
      enableButton.disabled = false;
      await paintSite();
      showNote(siteNote, "Đã bật. Bấm vào ô bạn muốn điền rồi bấm nút micro nhé.");
      return;
    }
    showNote(siteNote, reply?.message ?? "Chưa bật được trên trang này. Hãy tải lại trang rồi thử lại nhé.");
  } catch {
    showNote(siteNote, "Chưa bật được trên trang này. Hãy tải lại trang rồi thử lại nhé.");
  }
  enableButton.disabled = false;
  await paintSite();
}

async function openGemini(): Promise<void> {
  hideNote(geminiNote);
  geminiButton.disabled = true;
  try {
    const reply = (await chrome.runtime.sendMessage({ type: "SHOW_GEMINI" })) as Reply | undefined;
    if (!reply?.ok) {
      showNote(geminiNote, reply?.message ?? "Chưa mở được cửa sổ Gemini. Hãy thử lại nhé.");
    }
  } catch {
    showNote(geminiNote, "Chưa mở được cửa sổ Gemini. Hãy thử lại nhé.");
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
