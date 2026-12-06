/* Floating dictation: a mic button near the caret, a recording bar, and Gemini cleanup. */

interface RecognitionAlternative {
  transcript: string;
}

interface RecognitionResult {
  0: RecognitionAlternative;
  isFinal: boolean;
}

interface RecognitionResults {
  length: number;
  [index: number]: RecognitionResult;
}

interface RecognitionEvent {
  resultIndex: number;
  results: RecognitionResults;
}

interface RecognitionIssue {
  error: string;
}

interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionIssue) => void) | null;
  onend: (() => void) | null;
}

type RecognizerConstructor = new () => Recognizer;

interface AskReply {
  ok?: boolean;
  text?: string;
  message?: string;
}

const ICON_FONT_ID = "vr-material-symbols-rounded";
const ICON_FONT_HREF =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0,0&display=swap";

let field: HTMLElement | null = null;
let mic: HTMLButtonElement | null = null;
let toast: HTMLElement | null = null;
let recognizer: Recognizer | null = null;
let wantRecording = false;
let finalText = "";
let interimText = "";
let busy = false;
let noteTimer = 0;

/* Small helpers ---------------------------------------------------------- */

function addIconFont(): void {
  if (document.getElementById(ICON_FONT_ID)) return;
  const link = document.createElement("link");
  link.id = ICON_FONT_ID;
  link.rel = "stylesheet";
  link.href = ICON_FONT_HREF;
  (document.head ?? document.documentElement).appendChild(link);
}

function icon(name: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "vr-ico";
  span.setAttribute("aria-hidden", "true");
  span.textContent = name;
  return span;
}

function editableSelf(node: Element): HTMLElement | null {
  if (!(node instanceof HTMLElement)) return null;
  if (node.isContentEditable) return node;
  if (node instanceof HTMLTextAreaElement) return node;
  if (node instanceof HTMLInputElement) {
    const kind = node.type.toLowerCase();
    const usable = ["", "text", "search", "email", "url", "tel"];
    return usable.indexOf(kind) >= 0 ? node : null;
  }
  return null;
}

function editableFrom(node: EventTarget | Element | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  // Walk up the tree, and step out of shadow roots, so a click on a span inside an
  // editor (or inside a shadow-root input) still finds the box the user is typing in.
  let current: Element | null = node;
  let steps = 0;
  while (current && steps < 12) {
    const found = editableSelf(current);
    if (found) return found;
    const root = current.getRootNode();
    if (root instanceof ShadowRoot) current = root.host;
    else current = current.parentElement;
    steps += 1;
  }
  return null;
}

function editableFromEvent(event: Event): HTMLElement | null {
  if (typeof event.composedPath === "function") {
    for (const item of event.composedPath()) {
      const found = editableFrom(item as Element);
      if (found) return found;
    }
  }
  return editableFrom(event.target as Element | null);
}

function focusedField(): HTMLElement | null {
  const active = editableFrom(document.activeElement);
  if (active) return active;
  // Some editors keep focus on a wrapper around the box you type in.
  const holder = document.activeElement;
  if (field && holder && holder !== document.body && document.contains(field)) {
    if (holder === field || holder.contains(field)) return field;
  }
  return null;
}

function recognizerConstructor(): RecognizerConstructor | null {
  const scope = window as unknown as {
    SpeechRecognition?: RecognizerConstructor;
    webkitSpeechRecognition?: RecognizerConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function pageLanguage(): string {
  const lang = (document.documentElement.lang || "").toLowerCase();
  if (lang.startsWith("en")) return "en-US";
  return "vi-VN";
}

/* Which language the microphone listens for ------------------------------ */

const SETTINGS_KEY = "dictationSettings";
const SETTINGS_VERSION = 1;
type LanguageChoice = "vi-VN" | "en-US" | "auto";

function isLanguageChoice(value: unknown): value is LanguageChoice {
  return value === "vi-VN" || value === "en-US" || value === "auto";
}

/* The microphone must listen in the language the user speaks, not the language of the
   page: an English page heard as English turns Vietnamese words into nonsense. */

async function listenLanguage(): Promise<string> {
  let saved: unknown;
  try {
    const stored = await chrome.storage.local.get(SETTINGS_KEY);
    const raw = stored[SETTINGS_KEY] as Record<string, unknown> | undefined;
    // Saves from an older version have the same field without the version stamp.
    if (raw && typeof raw === "object") saved = raw.lang;
  } catch {
    saved = undefined;
  }
  const choice: LanguageChoice = isLanguageChoice(saved) ? saved : "vi-VN";
  const lang = choice === "auto" ? pageLanguage() : choice;
  console.log("[PT-DIAG] microphone listening language", lang, "choice", choice, "version", SETTINGS_VERSION);
  return lang;
}

/* Caret position --------------------------------------------------------- */

function mirrowedCaretRect(el: HTMLInputElement | HTMLTextAreaElement): DOMRect | null {
  const box = el.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return null;
  const computed = window.getComputedStyle(el);
  const mirror = document.createElement("div");
  const copied = [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "letterSpacing",
    "textTransform",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "borderStyle",
    "textIndent",
  ];
  for (const name of copied) {
    mirror.style.setProperty(name, computed.getPropertyValue(name));
  }
  mirror.style.position = "fixed";
  mirror.style.top = `${box.top}px`;
  mirror.style.left = `${box.left}px`;
  mirror.style.width = `${box.width}px`;
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.whiteSpace = el instanceof HTMLTextAreaElement ? "pre-wrap" : "pre";
  mirror.style.overflowWrap = "break-word";
  mirror.style.lineHeight = computed.lineHeight === "normal" ? "normal" : computed.lineHeight;

  const index = el.selectionStart ?? el.value.length;
  mirror.textContent = el.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = el.value.slice(index) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const markerBox = marker.getBoundingClientRect();
  mirror.remove();

  const lineHeight = markerBox.height || box.height || 18;
  return new DOMRect(markerBox.left, markerBox.top, Math.max(markerBox.width, 2), lineHeight);
}

function caretRect(target: HTMLElement): DOMRect | null {
  if (target.isContentEditable) {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0).getBoundingClientRect();
      if (range.width || range.height || range.top || range.left) return range;
    }
    return target.getBoundingClientRect();
  }
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return mirrowedCaretRect(target) ?? target.getBoundingClientRect();
  }
  return target.getBoundingClientRect();
}

function currentRect(): DOMRect | null {
  if (field && document.contains(field)) return caretRect(field);
  return null;
}

function place(el: HTMLElement, rect: DOMRect | null): void {
  const box = el.getBoundingClientRect();
  const width = box.width || 36;
  const height = box.height || 36;
  const source = rect ?? new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0);
  const margin = 8;
  const gap = 8;
  const inTopHalf = source.top + source.height / 2 < window.innerHeight / 2;
  const left = Math.max(margin, Math.min(source.left, window.innerWidth - width - margin));
  const wanted = inTopHalf ? source.bottom + gap : source.top - gap - height;
  const top = Math.max(margin, Math.min(wanted, window.innerHeight - height - margin));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function reposition(): void {
  const rect = currentRect();
  if (mic && mic.isConnected) place(mic, rect);
  if (toast && toast.isConnected) place(toast, rect);
}

/* Mic button ------------------------------------------------------------- */

function hideMic(): void {
  if (mic) {
    mic.remove();
    mic = null;
  }
}

function refreshMic(target: HTMLElement): void {
  if (busy || toast) return;
  field = target;
  if (mic && mic.isConnected) {
    reposition();
    return;
  }
  showMic();
}

function showMic(): void {
  if (!field || !document.contains(field) || busy) return;
  hideMic();
  const button = document.createElement("button");
  button.type = "button";
  button.className = "vr-mic";
  button.title = "Nhập bằng giọng nói (Ctrl+Alt+H)";
  button.setAttribute("aria-label", "Nhập bằng giọng nói");
  button.appendChild(icon("mic"));
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void startRecording();
  });
  document.body.appendChild(button);
  mic = button;
  place(button, currentRect());
}

/* Toast and notes -------------------------------------------------------- */

function hideToast(): void {
  if (toast) {
    toast.remove();
    toast = null;
  }
}

function showRecordingToast(): void {
  hideToast();
  const bar = document.createElement("div");
  bar.className = "vr-toast";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Đang thu âm");

  const dot = document.createElement("span");
  dot.className = "vr-dot";
  dot.setAttribute("aria-hidden", "true");

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "vr-btn";
  cancel.title = "Huỷ bản ghi";
  cancel.setAttribute("aria-label", "Huỷ bản ghi");
  cancel.appendChild(icon("close"));
  cancel.addEventListener("mousedown", (event) => event.preventDefault());
  cancel.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    cancelRecording();
  });

  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "vr-btn vr-btn--confirm";
  confirm.title = "Làm sạch bằng Gemini và điền vào ô";
  confirm.setAttribute("aria-label", "Xác nhận và gửi tới Gemini");
  confirm.appendChild(icon("check"));
  confirm.addEventListener("mousedown", (event) => event.preventDefault());
  confirm.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    sendToGemini();
  });

  bar.append(dot, cancel, confirm);
  document.body.appendChild(bar);
  toast = bar;
  place(bar, currentRect());
}

function showLoadingToast(): void {
  hideToast();
  const bar = document.createElement("div");
  bar.className = "vr-toast";
  bar.setAttribute("role", "status");
  bar.setAttribute("aria-label", "Gemini đang xử lý");
  const spinner = document.createElement("span");
  spinner.className = "vr-spinner";
  spinner.setAttribute("aria-hidden", "true");
  bar.appendChild(spinner);
  document.body.appendChild(bar);
  toast = bar;
  place(bar, currentRect());
}

function showNote(message: string): void {
  hideToast();
  window.clearTimeout(noteTimer);
  const note = document.createElement("div");
  note.className = "vr-note";
  note.setAttribute("role", "status");
  note.textContent = message;
  document.body.appendChild(note);
  toast = note;
  place(note, currentRect());
  noteTimer = window.setTimeout(() => {
    if (toast === note) {
      hideToast();
      if (field && document.activeElement === field) showMic();
    }
  }, 6000);
}

/* Speech recognition ----------------------------------------------------- */

async function startRecording(): Promise<void> {
  if (busy) return;
  if (!field || !document.contains(field)) {
    hideMic();
    showNote("Hãy bấm vào ô bạn muốn điền trước, rồi bấm biểu tượng micro nhé.");
    return;
  }
  const Constructor = recognizerConstructor();
  if (!Constructor) {
    hideMic();
    showNote("Trình duyệt này chưa hỗ trợ nhập bằng giọng nói. Bạn hãy dùng Chrome trên máy tính rồi thử lại.");
    return;
  }

  const lang = await listenLanguage();
  if (busy || !field || !document.contains(field)) return;

  const rec = new Constructor();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  finalText = "";
  interimText = "";
  wantRecording = true;

  rec.onresult = (event: RecognitionEvent) => {
    interimText = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const item = event.results[i];
      const heard = item[0]?.transcript ?? "";
      if (item.isFinal) finalText += `${heard} `;
      else interimText += heard;
    }
  };

  rec.onerror = (event: RecognitionIssue) => {
    const code = event.error;
    // Chrome reports the stop we asked for (Cancel or Confirm) as an "aborted" event.
    // That is not a problem worth telling the user about, and saying nothing was heard
    // would hide the words we already have.
    if (code === "aborted" || recognizer !== rec || !wantRecording) {
      if (recognizer === rec) recognizer = null;
      return;
    }
    wantRecording = false;
    recognizer = null;
    if (code === "not-allowed" || code === "service-not-allowed") {
      showNote("Chưa được phép dùng micro. Hãy bấm Cho phép khi Chrome hỏi, rồi thử lại.");
    } else if (code === "no-speech") {
      showNote("Không nghe thấy giọng nói. Hãy nói lại gần micro hơn rồi thử lại.");
    } else if (code === "audio-capture") {
      showNote("Không tìm thấy micro. Hãy kiểm tra micro của máy rồi thử lại.");
    } else {
      showNote("Không thu được giọng nói lần này. Hãy thử lại nhé.");
    }
    if (field) showMic();
  };

  rec.onend = () => {
    if (wantRecording && recognizer === rec) {
      try {
        rec.start();
      } catch {
        wantRecording = false;
        recognizer = null;
        showNote("Micro đã dừng. Hãy bấm vào biểu tượng micro để nói lại.");
      }
    }
  };

  recognizer = rec;
  try {
    rec.start();
  } catch {
    recognizer = null;
    wantRecording = false;
    showNote("Không bật được micro lúc này. Hãy thử lại sau vài giây.");
    return;
  }
  hideMic();
  showRecordingToast();
}

function stopRecognizers(): void {
  wantRecording = false;
  const rec = recognizer;
  recognizer = null;
  if (rec) {
    try {
      rec.abort();
    } catch {
      /* the session was already closed by the browser */
    }
  }
}

function cancelRecording(): void {
  stopRecognizers();
  finalText = "";
  interimText = "";
  hideToast();
  if (field) showMic();
}

function sendToGemini(): void {
  const spoken = `${finalText} ${interimText}`.replace(/\s+/g, " ").trim();
  stopRecognizers();
  finalText = "";
  interimText = "";

  if (!spoken) {
    showNote("Chưa nghe được nội dung nào. Hãy bấm biểu tượng micro và nói lại nhé.");
    if (field) showMic();
    return;
  }

  busy = true;
  hideMic();
  showLoadingToast();

  chrome.runtime
    .sendMessage({ type: "GEMINI_REQUEST", text: spoken })
    .then((reply: AskReply | undefined) => {
      busy = false;
      const clean = typeof reply?.text === "string" ? reply.text.trim() : "";
      if (reply?.ok && clean) {
        hideToast();
        if (field && document.contains(field)) insertText(field, clean);
        else showNote("Ô nhập ban đầu không còn trên trang. Hãy bấm vào ô cần điền rồi nói lại nhé.");
        if (field) showMic();
        return;
      }
      insertSpokenWords(spoken, reply?.message);
    })
    .catch(() => {
      busy = false;
      insertSpokenWords(spoken, "");
    });
}

/* The words themselves are the point: when Gemini cannot tidy them, type them as heard. */

function insertSpokenWords(spoken: string, reason?: string): void {
  console.log("[PT-DIAG] typing the words as heard, Gemini cleanup skipped");
  const target = field && document.contains(field) ? field : null;
  hideToast();
  if (!target) {
    showNote("Ô nhập ban đầu không còn trên trang. Hãy bấm vào ô cần điền rồi nói lại nhé.");
    return;
  }
  insertText(target, spoken);
  const why = reason && reason.trim() ? reason.trim() : "Câu chữ chưa được Gemini làm sạch lần này.";
  showNote(`Đã điền đúng lời bạn nói. ${why}`);
  if (field) showMic();
}

/* Typing the answer into the page ---------------------------------------- */

function insertText(target: HTMLElement, text: string): void {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    target.focus();
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    const next = target.value.slice(0, start) + text + target.value.slice(end);
    const prototype = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) setter.call(target, next);
    else target.value = next;
    target.selectionStart = target.selectionEnd = start + text.length;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  target.focus();
  const inserted = document.execCommand("insertText", false, text);
  if (!inserted) {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      range.deleteContents();
      range.insertNode(document.createTextNode(text));
      selection.collapseToEnd();
    } else {
      target.textContent = `${target.textContent ?? ""}${text}`;
    }
  }
  target.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
}

/* Page listeners --------------------------------------------------------- */

function watchPage(): void {
  try {
    addIconFont();
  } catch (issue) {
    // The icon font is a nicety; the mic and the shortcut must still work without it.
    console.warn("Rambler Voice: could not add the icon font", issue);
  }
  console.log("[PT-DIAG] dictation ready on", location.host);

  document.addEventListener(
    "focusin",
    (event) => {
      const target = editableFromEvent(event);
      if (!target) return;
      field = target;
      if (busy || toast) return;
      showMic();
    },
    true,
  );

  document.addEventListener(
    "focusout",
    (event) => {
      if (!editableFromEvent(event)) return;
      window.setTimeout(() => {
        if (toast) return;
        if (!editableFrom(document.activeElement)) hideMic();
      }, 150);
    },
    true,
  );

  document.addEventListener(
    "mousedown",
    (event) => {
      const node = event.target;
      if (node instanceof Element && node.closest(".vr-mic, .vr-toast, .vr-note")) return;
      if (!toast) hideMic();
    },
    true,
  );

  // A click inside a box that already had the cursor sends no focus event, so bring the mic back here.
  window.addEventListener(
    "mouseup",
    (event) => {
      const node = event.target;
      if (node instanceof Element && node.closest(".vr-mic, .vr-toast, .vr-note")) return;
      const target = editableFromEvent(event);
      if (!target) return;
      refreshMic(target);
    },
    true,
  );

  document.addEventListener(
    "keyup",
    () => {
      if (mic) reposition();
    },
    true,
  );

  // On the window, before the site's own handlers, so a site cannot swallow the shortcut.
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.repeat) return;
      if (!event.altKey) return;
      if (!event.ctrlKey && !event.metaKey) return;
      const key = (event.key || "").toLowerCase();
      if (key !== "h" && event.code !== "KeyH") return;
      const target = focusedField() ?? editableFromEvent(event);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      field = target;
      if (busy || toast) return;
      void startRecording();
    },
    true,
  );

  window.addEventListener("scroll", () => reposition(), true);
  window.addEventListener("resize", () => reposition());

  // Only now is dictation truly set up, which is what the toolbar window checks.
  (window as unknown as Record<string, unknown>).__ramblerVoiceWatching = true;
}

/* Answer the toolbar so it can tell whether dictation really reached this page. */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const kind = (message as { type?: string } | undefined)?.type;
  if (kind === "DICTATION_PING") {
    const scope = window as unknown as Record<string, unknown>;
    sendResponse({ ready: scope.__ramblerVoiceLoaded === true && scope.__ramblerVoiceWatching === true });
    return false;
  }
  return false;
});

const scope = window as unknown as Record<string, unknown>;
scope.__ramblerVoiceLoaded = true;
if (scope.__ramblerVoiceWatching !== true) {
  // Set up once per page, so switching dictation on again does not add a second mic.
  const begin = (): void => {
    try {
      watchPage();
    } catch (issue) {
      console.warn("Rambler Voice: could not set up dictation on this page", issue);
    }
  };
  if (document.body) {
    begin();
  } else {
    window.addEventListener("DOMContentLoaded", begin, { once: true });
  }
}
