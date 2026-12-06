(() => {
  // content.ts
  var ICON_FONT_ID = "vr-material-symbols-rounded";
  var ICON_FONT_HREF = "https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0,0&display=swap";
  var field = null;
  var mic = null;
  var toast = null;
  var recognizer = null;
  var wantRecording = false;
  var finalText = "";
  var interimText = "";
  var mediaRecorder = null;
  var mediaStream = null;
  var audioChunks = [];
  var audioStopPromise = null;
  var resolveAudioStop = null;
  var discardAudio = false;
  var busy = false;
  var noteTimer = 0;
  var vietnameseSpellcheckerPromise = null;
  function getVietnameseSpellchecker() {
    if (vietnameseSpellcheckerPromise)
      return vietnameseSpellcheckerPromise;
    if (typeof Typo === "undefined" || typeof Typo.load !== "function")
      return Promise.resolve(null);
    vietnameseSpellcheckerPromise = Typo.load("vi-DauMoi", { dictionaryPath: "dictionaries" }).catch((issue) => {
      console.warn("Rambler Voice: Vietnamese dictionary unavailable", issue);
      return null;
    });
    return vietnameseSpellcheckerPromise;
  }
  async function collectDictionaryHints(text) {
    try {
      if (await listenLanguage() !== "vi-VN")
        return [];
      const spell = await getVietnameseSpellchecker();
      if (!spell || !spell.loaded)
        return [];
      const tokens = text.match(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu) ?? [];
      const seen = new Set();
      const hints = [];
      for (const token of tokens) {
        if (token.length < 3 || /[-’']/.test(token) || token !== token.toLowerCase())
          continue;
        if (!/[\u00C0-\u024F\u1E00-\u1EFF]/u.test(token))
          continue;
        const word = token.normalize("NFC");
        if (seen.has(word) || spell.check(word))
          continue;
        seen.add(word);
        const suggestions = spell.suggest(word, 3);
        if (suggestions.length)
          hints.push({ word, suggestions });
        if (hints.length >= 8)
          break;
      }
      return hints;
    } catch (issue) {
      console.warn("Rambler Voice: dictionary hint generation failed", issue);
      return [];
    }
  }
  function addIconFont() {
    if (document.getElementById(ICON_FONT_ID))
      return;
    const link = document.createElement("link");
    link.id = ICON_FONT_ID;
    link.rel = "stylesheet";
    link.href = ICON_FONT_HREF;
    (document.head ?? document.documentElement).appendChild(link);
  }
  function icon(name) {
    const span = document.createElement("span");
    span.className = "vr-ico";
    span.setAttribute("aria-hidden", "true");
    span.textContent = name;
    return span;
  }
  function editableSelf(node) {
    if (!(node instanceof HTMLElement))
      return null;
    if (node.isContentEditable)
      return node;
    if (node instanceof HTMLTextAreaElement)
      return node;
    if (node instanceof HTMLInputElement) {
      const kind = node.type.toLowerCase();
      const usable = ["", "text", "search", "email", "url", "tel"];
      return usable.indexOf(kind) >= 0 ? node : null;
    }
    return null;
  }
  function editableFrom(node) {
    if (!(node instanceof Element))
      return null;
    let current = node;
    let steps = 0;
    while (current && steps < 12) {
      const found = editableSelf(current);
      if (found)
        return found;
      const root = current.getRootNode();
      if (root instanceof ShadowRoot)
        current = root.host;
      else
        current = current.parentElement;
      steps += 1;
    }
    return null;
  }
  function editableFromEvent(event) {
    if (typeof event.composedPath === "function") {
      for (const item of event.composedPath()) {
        const found = editableFrom(item);
        if (found)
          return found;
      }
    }
    return editableFrom(event.target);
  }
  function focusedField() {
    const active = editableFrom(document.activeElement);
    if (active)
      return active;
    const holder = document.activeElement;
    if (field && holder && holder !== document.body && document.contains(field)) {
      if (holder === field || holder.contains(field))
        return field;
    }
    return null;
  }
  function recognizerConstructor() {
    const scope2 = window;
    return scope2.SpeechRecognition ?? scope2.webkitSpeechRecognition ?? null;
  }
  function pageLanguage() {
    const lang = (document.documentElement.lang || "").toLowerCase();
    if (lang.startsWith("en"))
      return "en-US";
    return "vi-VN";
  }
  var SETTINGS_KEY = "dictationSettings";
  var SETTINGS_VERSION = 1;
  function isLanguageChoice(value) {
    return value === "vi-VN" || value === "en-US" || value === "auto";
  }
  async function listenLanguage() {
    let saved;
    try {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      const raw = stored[SETTINGS_KEY];
      if (raw && typeof raw === "object")
        saved = raw.lang;
    } catch {
      saved = void 0;
    }
    const choice = isLanguageChoice(saved) ? saved : "vi-VN";
    const lang = choice === "auto" ? pageLanguage() : choice;
    console.log("[PT-DIAG] microphone listening language", lang, "choice", choice, "version", SETTINGS_VERSION);
    return lang;
  }
  function mirrowedCaretRect(el) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0)
      return null;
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
      "textIndent"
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
  function caretRect(target) {
    if (target.isContentEditable) {
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0).getBoundingClientRect();
        if (range.width || range.height || range.top || range.left)
          return range;
      }
      return target.getBoundingClientRect();
    }
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return mirrowedCaretRect(target) ?? target.getBoundingClientRect();
    }
    return target.getBoundingClientRect();
  }
  function currentRect() {
    if (field && document.contains(field))
      return caretRect(field);
    return null;
  }
  function place(el, rect) {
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
  function reposition() {
    const rect = currentRect();
    if (mic && mic.isConnected)
      place(mic, rect);
    if (toast && toast.isConnected)
      place(toast, rect);
  }
  function hideMic() {
    if (mic) {
      mic.remove();
      mic = null;
    }
  }
  function refreshMic(target) {
    if (busy || toast)
      return;
    field = target;
    if (mic && mic.isConnected) {
      reposition();
      return;
    }
    showMic();
  }
  function showMic() {
    if (!field || !document.contains(field) || busy)
      return;
    hideMic();
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vr-mic";
    button.title = "Nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i (Ctrl+Alt+H)";
    button.setAttribute("aria-label", "Nh\u1EADp b\u1EB1ng gi\u1ECDng n\xF3i");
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
  function hideToast() {
    if (toast) {
      toast.remove();
      toast = null;
    }
  }
  function showRecordingToast() {
    hideToast();
    const bar = document.createElement("div");
    bar.className = "vr-toast";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "\u0110ang thu \xE2m");
    const dot = document.createElement("span");
    dot.className = "vr-dot";
    dot.setAttribute("aria-hidden", "true");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "vr-btn";
    cancel.title = "Hu\u1EF7 b\u1EA3n ghi";
    cancel.setAttribute("aria-label", "Hu\u1EF7 b\u1EA3n ghi");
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
    confirm.title = "L\xE0m s\u1EA1ch b\u1EB1ng Gemini v\xE0 \u0111i\u1EC1n v\xE0o \xF4";
    confirm.setAttribute("aria-label", "X\xE1c nh\u1EADn v\xE0 g\u1EEDi t\u1EDBi Gemini");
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
  function showLoadingToast() {
    hideToast();
    const bar = document.createElement("div");
    bar.className = "vr-toast";
    bar.setAttribute("role", "status");
    bar.setAttribute("aria-label", "Gemini \u0111ang x\u1EED l\xFD");
    const spinner = document.createElement("span");
    spinner.className = "vr-spinner";
    spinner.setAttribute("aria-hidden", "true");
    bar.appendChild(spinner);
    document.body.appendChild(bar);
    toast = bar;
    place(bar, currentRect());
  }
  function showNote(message) {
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
        if (field && document.activeElement === field)
          showMic();
      }
    }, 6e3);
  }
  function stopAudioTracks() {
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) track.stop();
      mediaStream = null;
    }
  }
  function startSpeechRecognition(lang) {
    const Constructor = recognizerConstructor();
    if (!Constructor) {
      showNote("Thiết bị này không hỗ trợ ghi âm hoặc nhận dạng giọng nói. Hãy thử Chrome mới hơn nhé.");
      return false;
    }
    const rec = new Constructor();
    rec.lang = lang;
    rec.continuous = true;
    rec.interimResults = true;
    finalText = "";
    interimText = "";
    wantRecording = true;
    rec.onresult = (event) => {
      interimText = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const item = event.results[i];
        const heard = item[0]?.transcript ?? "";
        if (item.isFinal) finalText += `${heard} `;
        else interimText += heard;
      }
    };
    rec.onerror = (event) => {
      const code = event.error;
      if (code === "aborted" || recognizer !== rec || !wantRecording) {
        if (recognizer === rec) recognizer = null;
        return;
      }
      wantRecording = false;
      recognizer = null;
      if (code === "not-allowed" || code === "service-not-allowed") showNote("Chưa được phép dùng micro. Hãy kiểm tra quyền micro của trang rồi thử lại.");
      else if (code === "no-speech") showNote("Không nghe thấy giọng nói. Hãy nói lại rồi thử nhé.");
      else if (code === "audio-capture") showNote("Không tìm thấy micro. Hãy kiểm tra micro của máy nhé.");
      else showNote("Không thu được giọng nói lần này. Hãy thử lại nhé.");
      if (field) showMic();
    };
    rec.onend = () => {
      if (wantRecording && recognizer === rec) {
        try { rec.start(); }
        catch {
          wantRecording = false;
          recognizer = null;
          showNote("Micro đã dừng. Hãy bấm biểu tượng micro để nói lại.");
        }
      }
    };
    recognizer = rec;
    try { rec.start(); }
    catch {
      recognizer = null;
      wantRecording = false;
      showNote("Không bật được micro lúc này. Hãy thử lại sau vài giây.");
      return false;
    }
    hideMic();
    showRecordingToast();
    return true;
  }
  async function startRecording() {
    if (busy) return;
    if (!field || !document.contains(field)) {
      hideMic();
      showNote("Hãy bấm vào ô bạn muốn điền trước, rồi bấm biểu tượng micro nhé.");
      return;
    }
    const lang = await listenLanguage();
    if (busy || !field || !document.contains(field)) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      startSpeechRecognition(lang);
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (busy || !field || !document.contains(field)) {
        stopAudioTracks();
        return;
      }
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported?.(type)) || "";
      mediaRecorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream);
      audioChunks = [];
      discardAudio = false;
      audioStopPromise = new Promise((resolve) => { resolveAudioStop = resolve; });
      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) audioChunks.push(event.data);
      };
      mediaRecorder.onerror = () => {
        discardAudio = true;
        try { if (mediaRecorder?.state !== "inactive") mediaRecorder.stop(); } catch {}
        showNote("Không thu được file âm thanh. Hãy thử bấm micro lại nhé.");
        if (field) showMic();
      };
      mediaRecorder.onstop = () => {
        const type = mediaRecorder?.mimeType || audioChunks[0]?.type || "audio/webm";
        const blob = discardAudio ? null : new Blob(audioChunks, { type });
        if (resolveAudioStop) resolveAudioStop(blob);
        resolveAudioStop = null;
        audioChunks = [];
        mediaRecorder = null;
        stopAudioTracks();
      };
      mediaRecorder.start(1000);
      hideMic();
      showRecordingToast();
    } catch (issue) {
      stopAudioTracks();
      mediaRecorder = null;
      console.warn("Rambler Voice: audio recording unavailable; using speech recognition fallback", issue);
      startSpeechRecognition(lang);
    }
  }
  function stopRecognizers() {
    wantRecording = false;
    const rec = recognizer;
    recognizer = null;
    if (rec) { try { rec.abort(); } catch {} }
  }
  async function finishAudioRecording(discard = false) {
    discardAudio = discard;
    const recorder = mediaRecorder;
    if (recorder && recorder.state !== "inactive") {
      try { recorder.stop(); } catch {}
    } else if (!recorder && resolveAudioStop) {
      resolveAudioStop(null);
      resolveAudioStop = null;
    }
    stopAudioTracks();
    if (!audioStopPromise) return null;
    const pending = audioStopPromise;
    audioStopPromise = null;
    return await pending;
  }
  function cancelRecording() {
    stopRecognizers();
    if (mediaRecorder) void finishAudioRecording(true);
    else stopAudioTracks();
    finalText = "";
    interimText = "";
    hideToast();
    if (field) showMic();
  }
  async function blobToBase64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }
  function fileExtensionForMime(mimeType) {
    if (/ogg/i.test(mimeType)) return "ogg";
    if (/mp4|m4a/i.test(mimeType)) return "m4a";
    return "webm";
  }
  async function normalizeAudioToWav(blob) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || typeof OfflineAudioContext === "undefined") {
      throw new Error("Web Audio API is unavailable");
    }
    const decoder = new AudioContextClass();
    try {
      const decoded = await decoder.decodeAudioData(await blob.arrayBuffer());
      const sampleRate = 16000;
      const frameCount = Math.max(1, Math.ceil(decoded.duration * sampleRate));
      const offline = new OfflineAudioContext(1, frameCount, sampleRate);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      const samples = rendered.getChannelData(0);
      const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
      const view = new DataView(wavBuffer);
      const writeString = (offset, value) => {
        for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
      };
      writeString(0, "RIFF");
      view.setUint32(4, 36 + samples.length * 2, true);
      writeString(8, "WAVE");
      writeString(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeString(36, "data");
      view.setUint32(40, samples.length * 2, true);
      let offset = 44;
      for (let i = 0; i < samples.length; i += 1) {
        const sample = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true);
        offset += 2;
      }
      return { blob: new Blob([wavBuffer], { type: "audio/wav" }), duration: decoded.duration };
    } finally {
      await decoder.close().catch(() => {});
    }
  }
  function handleGeminiReply(reply, fallbackText, snapshot, target) {
    busy = false;
    const result = reply?.result;
    if (reply?.ok && result && typeof result.text === "string" && (result.mode === "insert" || result.mode === "replace")) {
      hideToast();
      if (target && document.contains(target)) {
        if (result.mode === "replace") replaceFieldText(target, result.text);
        else { restoreFieldSnapshot(target, snapshot); insertText(target, result.text); }
      } else showNote("Ô nhập ban đầu không còn trên trang. Hãy chọn lại ô cần điền rồi nói lại nhé.");
      if (field) showMic();
      return;
    }
    if (fallbackText) insertSpokenWords(fallbackText, reply?.message, snapshot);
    else {
      hideToast();
      showNote(reply?.message || "Gemini chưa xử lý được audio. Hãy thử ghi âm lại nhé.");
      if (field) showMic();
    }
  }
  async function sendAudioToGemini(blob, target, snapshot, lang) {
    if (!blob || blob.size === 0) {
      busy = false;
      showNote("Bản ghi âm trống. Hãy thử nói lại nhé.");
      if (field) showMic();
      return;
    }
    if (blob.size > 18 * 1024 * 1024) {
      busy = false;
      showNote("File ghi âm quá lớn để gửi an toàn. Hãy chia lời nói thành đoạn ngắn hơn nhé.");
      if (field) showMic();
      return;
    }
    try {
      let uploadBlob = blob;
      let mimeType = (blob.type || "audio/webm").split(";")[0];
      let fileName = `rambler-recording-${Date.now()}.${fileExtensionForMime(mimeType)}`;
      try {
        const normalized = await normalizeAudioToWav(blob);
        if (normalized.duration > 300) {
          busy = false;
          showNote("Bản ghi dài hơn giới hạn 5 phút của Gemini. Hãy chia thành đoạn ngắn hơn nhé.");
          if (field) showMic();
          return;
        }
        uploadBlob = normalized.blob;
        mimeType = "audio/wav";
        fileName = `rambler-recording-${Date.now()}.wav`;
        console.info("Rambler Voice: normalized audio", {
          durationSeconds: Number(normalized.duration.toFixed(2)),
          originalBytes: blob.size,
          uploadBytes: uploadBlob.size,
          mimeType
        });
      } catch (normalizationIssue) {
        console.warn("Rambler Voice: WAV normalization failed; sending original recording", normalizationIssue);
      }
      if (uploadBlob.size > 18 * 1024 * 1024) {
        busy = false;
        showNote("File âm thanh sau khi chuẩn hóa quá lớn. Hãy ghi âm đoạn ngắn hơn nhé.");
        if (field) showMic();
        return;
      }
      const reply = await chrome.runtime.sendMessage({
        type: "GEMINI_AUDIO_REQUEST",
        audioBase64: await blobToBase64(uploadBlob),
        mimeType,
        fileName,
        language: lang,
        fieldContext: snapshot ? snapshot.context : {}
      });
      handleGeminiReply(reply, "", snapshot, target);
    } catch (issue) {
      console.warn("Rambler Voice: audio upload request failed", issue);
      handleGeminiReply({ ok: false, message: "Không gửi được file âm thanh tới Gemini." }, "", snapshot, target);
    }
  }
  async function sendToGemini() {
    if (mediaRecorder) {
      stopRecognizers();
      busy = true;
      hideMic();
      showLoadingToast();
      const target = field && document.contains(field) ? field : null;
      const snapshot = target ? captureFieldSnapshot(target) : null;
      const blob = await finishAudioRecording(false);
      const lang = await listenLanguage();
      await sendAudioToGemini(blob, target, snapshot, lang);
      return;
    }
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
    const target = field && document.contains(field) ? field : null;
    const snapshot = target ? captureFieldSnapshot(target) : null;
    const spellingHints = await collectDictionaryHints(spoken);
    const fieldContext = snapshot ? snapshot.context : {};
    chrome.runtime.sendMessage({ type: "GEMINI_REQUEST", text: spoken, spellingHints, fieldContext }).then((reply) => {
      handleGeminiReply(reply, spoken, snapshot, target);
    }).catch(() => handleGeminiReply({ ok: false }, spoken, snapshot, target));
  }
  function insertSpokenWords(spoken, reason, snapshot = null) {
    console.log("[PT-DIAG] typing the words as heard, Gemini cleanup skipped");
    const target = field && document.contains(field) ? field : null;
    hideToast();
    if (!target) {
      showNote("Ô nhập ban đầu không còn trên trang. Hãy bấm vào ô cần điền rồi nói lại nhé.");
      return;
    }
    if (snapshot) restoreFieldSnapshot(target, snapshot);
    insertText(target, spoken);
    const why = reason && reason.trim() ? reason.trim() : "Câu chữ chưa được Gemini làm sạch lần này.";
    showNote(`Đã điền đúng lời bạn nói. ${why}`);
    if (field) showMic();
  }
  function getFieldText(target) {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return target.value;
    return target.innerText ?? target.textContent ?? "";
  }
  function captureFieldSnapshot(target) {
    const value = getFieldText(target);
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const start = target.selectionStart ?? value.length, end = target.selectionEnd ?? start;
      return { context: { value, selectedText: value.slice(start, end), hasSelection: end > start }, start, end, range: null };
    }
    let range = null, selectedText = "";
    const selection = window.getSelection();
    if (selection && selection.rangeCount) {
      const current = selection.getRangeAt(0);
      if (target.contains(current.commonAncestorContainer)) { range = current.cloneRange(); selectedText = selection.toString(); }
    }
    return { context: { value, selectedText, hasSelection: Boolean(selectedText) }, start: null, end: null, range };
  }
  function restoreFieldSnapshot(target, snapshot) {
    if (!snapshot) return;
    target.focus();
    if ((target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) && typeof snapshot.start === "number") {
      try { target.setSelectionRange(snapshot.start, snapshot.end); } catch {}
    } else if (snapshot.range) {
      const selection = window.getSelection();
      if (selection) { try { selection.removeAllRanges(); selection.addRange(snapshot.range); } catch {} }
    }
  }
  function replaceFieldText(target, text) {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const proto = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(target, text); else target.value = text;
      target.setSelectionRange(text.length, text.length);
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
      target.focus(); return;
    }
    target.focus(); target.textContent = text;
    const range = document.createRange(); range.selectNodeContents(target); range.collapse(false);
    const selection = window.getSelection();
    if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    target.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function insertText(target, text) {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      target.focus();
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? start;
      const next = target.value.slice(0, start) + text + target.value.slice(end);
      const prototype = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      if (setter)
        setter.call(target, next);
      else
        target.value = next;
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
  function watchPage() {
    try {
      addIconFont();
    } catch (issue) {
      console.warn("Rambler Voice: could not add the icon font", issue);
    }
    console.log("[PT-DIAG] dictation ready on", location.host);
    document.addEventListener(
      "focusin",
      (event) => {
        const target = editableFromEvent(event);
        if (!target)
          return;
        field = target;
        if (busy || toast)
          return;
        showMic();
      },
      true
    );
    document.addEventListener(
      "focusout",
      (event) => {
        if (!editableFromEvent(event))
          return;
        window.setTimeout(() => {
          if (toast)
            return;
          if (!editableFrom(document.activeElement))
            hideMic();
        }, 150);
      },
      true
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        const node = event.target;
        if (node instanceof Element && node.closest(".vr-mic, .vr-toast, .vr-note"))
          return;
        if (!toast)
          hideMic();
      },
      true
    );
    window.addEventListener(
      "mouseup",
      (event) => {
        const node = event.target;
        if (node instanceof Element && node.closest(".vr-mic, .vr-toast, .vr-note"))
          return;
        const target = editableFromEvent(event);
        if (!target)
          return;
        refreshMic(target);
      },
      true
    );
    document.addEventListener(
      "keyup",
      () => {
        if (mic)
          reposition();
      },
      true
    );
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.repeat)
          return;
        if (!event.altKey)
          return;
        if (!event.ctrlKey && !event.metaKey)
          return;
        const key = (event.key || "").toLowerCase();
        if (key !== "h" && event.code !== "KeyH")
          return;
        const target = focusedField() ?? editableFromEvent(event);
        if (!target)
          return;
        event.preventDefault();
        event.stopPropagation();
        field = target;
        if (busy || toast)
          return;
        void startRecording();
      },
      true
    );
    window.addEventListener("scroll", () => reposition(), true);
    window.addEventListener("resize", () => reposition());
    window.__ramblerVoiceWatching = true;
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const kind = message?.type;
    if (kind === "DICTATION_PING") {
      const scope2 = window;
      sendResponse({ ready: scope2.__ramblerVoiceLoaded === true && scope2.__ramblerVoiceWatching === true });
      return false;
    }
    return false;
  });
  var scope = window;
  scope.__ramblerVoiceLoaded = true;
  if (scope.__ramblerVoiceWatching !== true) {
    const begin = () => {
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
})();
