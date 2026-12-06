/* Talks to the Gemini tab: fills the composer, sends, waits for a finished answer, returns the text. */

interface BridgeReply {
  ok: boolean;
  text?: string;
  message?: string;
}

const INPUT_SELECTORS = [
  'rich-textarea div[contenteditable="true"]',
  'div[contenteditable="true"][role="textbox"]',
  'div.ql-editor[contenteditable="true"]',
  "textarea",
  'div[contenteditable="true"]',
];

const SEND_SELECTORS = [
  'button[aria-label*="Send" i]',
  'button[aria-label*="G\u1EEDi" i]',
  'button[aria-label*="Submit" i]',
  "button.send-button",
  'button:has(mat-icon[data-mat-icon-name="send"])',
];

const RESPONSE_SELECTOR = "model-response, .model-response-text, response-container";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForElement(selectors: string[], limitMs: number): Promise<HTMLElement | null> {
  const started = Date.now();
  while (Date.now() - started < limitMs) {
    for (const selector of selectors) {
      const found = document.querySelector(selector);
      if (found instanceof HTMLElement) return found;
    }
    await sleep(400);
  }
  return null;
}

function findSendButton(): HTMLButtonElement | null {
  for (const selector of SEND_SELECTORS) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const node of Array.from(nodes)) {
      const button = node instanceof HTMLButtonElement ? node : node.closest("button");
      if (button instanceof HTMLButtonElement && !button.disabled) return button;
    }
  }
  return null;
}

function fillEditor(editor: HTMLElement, prompt: string): void {
  editor.focus();
  if (editor instanceof HTMLTextAreaElement) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    if (setter) setter.call(editor, prompt);
    else editor.value = prompt;
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    editor.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }

  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  const inserted = document.execCommand("insertText", false, prompt);
  const current = editor.textContent ?? "";
  if (!inserted || current.indexOf(prompt.slice(0, 20)) === -1) {
    editor.textContent = prompt;
    editor.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
  }
}

function cleanText(raw: string): string {
  let text = raw.replace(/\r/g, "");
  text = text.replace(/```[a-zA-Z]*\n?/g, "");
  text = text.replace(/\*\*|__|`/g, "");
  text = text.replace(/^[ \t]*#{1,6}[ \t]*/gm, "");
  text = text.replace(/[ \t]+\n/g, "\n");
  text = text.replace(/\n{3,}/g, "\n\n");
  text = text.trim();
  if (text.length > 1) {
    const first = text.charAt(0);
    const last = text.charAt(text.length - 1);
    if ((first === '"' && last === '"') || (first === "\u201C" && last === "\u201D")) {
      text = text.slice(1, -1).trim();
    }
  }
  return text;
}

function responseText(node: Element): string {
  const markdown = node.querySelectorAll(".markdown");
  if (markdown.length > 0) return cleanText(markdown[markdown.length - 1].textContent ?? "");
  const content = node.querySelector("message-content");
  if (content) return cleanText(content.textContent ?? "");
  return cleanText(node.textContent ?? "");
}

function responseNodes(): NodeListOf<Element> {
  return document.querySelectorAll(RESPONSE_SELECTOR);
}

function stillGenerating(): boolean {
  return Boolean(
    document.querySelector(
      'button[aria-label*="Stop" i], button[aria-label*="D\u1EEBng" i], .stop-icon, mat-icon[data-mat-icon-name="stop"]',
    ),
  );
}

async function waitForAnswer(beforeCount: number, limitMs: number): Promise<string | null> {
  const started = Date.now();

  while (Date.now() - started < limitMs) {
    if (responseNodes().length > beforeCount) break;
    await sleep(400);
  }
  if (responseNodes().length <= beforeCount) return null;

  let lastText = "";
  let stableSince = 0;

  while (Date.now() - started < limitMs) {
    const nodes = responseNodes();
    const node = nodes[nodes.length - 1];
    const text = node ? responseText(node) : "";
    const generating = stillGenerating();

    if (text) {
      if (text === lastText && !generating) {
        if (stableSince === 0) stableSince = Date.now();
        if (Date.now() - stableSince >= 1500) return text;
      } else {
        lastText = text;
        stableSince = 0;
      }
    }
    await sleep(500);
  }

  return lastText || null;
}

async function runAsk(prompt: string): Promise<BridgeReply> {
  if (!prompt.trim()) {
    return { ok: false, message: "Chưa có nội dung nào để Gemini xử lý." };
  }

  const beforeCount = responseNodes().length;
  const editor = await waitForElement(INPUT_SELECTORS, 20000);
  if (!editor) {
    return { ok: false, message: "Chưa thấy ô soạn tin của Gemini. Hãy mở cửa sổ Gemini bằng biểu tượng extension rồi thử lại." };
  }

  fillEditor(editor, prompt);
  await sleep(350);

  const sendButton = findSendButton();
  if (sendButton) {
    sendButton.click();
  } else {
    editor.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true, cancelable: true }),
    );
  }

  const answer = await waitForAnswer(beforeCount, 180000);
  if (!answer) {
    return { ok: false, message: "Gemini chưa trả lời xong. Hãy mở cửa sổ Gemini bằng biểu tượng extension để xem rồi thử lại." };
  }
  return { ok: true, text: answer };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const kind = (message as { type?: string } | undefined)?.type;
  if (kind === "GEMINI_PING") {
    sendResponse({ ready: true });
    return false;
  }
  if (kind === "GEMINI_ASK") {
    const prompt = (message as { prompt?: string }).prompt ?? "";
    runAsk(String(prompt))
      .then((reply) => sendResponse(reply))
      .catch(() =>
        sendResponse({
          ok: false,
          message: "Cửa sổ Gemini gặp trục trặc khi xử lý. Hãy mở lại cửa sổ Gemini rồi thử lại.",
        }),
      );
    return true;
  }
  return false;
});
