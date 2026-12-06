# Rambler Voice

Version: 1.0.7

## Description

Dictate into text fields on supported websites. Rambler Voice records audio in the browser and uses your signed-in Gemini Web session to transcribe, clean up speech, and interpret explicit voice-editing commands for the focused field.

## Automatic website support

Rambler Voice is injected automatically on websites after installation. No per-site Enable step is required.

Chrome asks for broad website access because the extension needs to detect focused text fields and display the microphone button. The extension only starts speech recognition after you press the microphone button or use **Ctrl + Alt + H**.

Chrome restricts extensions on certain pages. Rambler Voice cannot run on browser-internal pages such as `chrome://`, the Chrome Web Store, and other protected pages.

## Installation

1. Download or clone this repository.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the repository folder.
6. Review and grant the requested website access.

## Usage

1. Focus any supported text field.
2. Press **Ctrl + Alt + H** or click the microphone button beside the caret.
3. Speak, then press the check button to upload the audio recording to Gemini Web.
4. Gemini listens to the original audio, cleans up the speech, and returns a structured result. Rambler Voice inserts it at the original caret or applies an explicit voice-editing command.
5. If audio recording is unavailable, Rambler falls back to browser speech recognition.

Use the extension popup to choose the recognition language or open the Gemini window.

## Audio recording

- The preferred path uses the browser MediaRecorder API and uploads the original WebM/Opus recording to Gemini Web.
- Gemini performs speech recognition and editing in one step; Rambler does not pre-transcribe the audio.
- If MediaRecorder or microphone capture is unavailable, Rambler falls back to Web Speech API recognition.
- Audio is limited to 18 MB per recording by the extension. Gemini's own audio-duration and account limits also apply.

## Vietnamese spelling hints

- Rambler Voice bundles Typo.js with the Vietnamese Hunspell DauMoi dictionary.
- The dictionary remains available for text-recognition fallback. Audio-first processing relies on Gemini listening to the original recording and does not pre-correct words.
- Vietnamese dictionary entries mainly cover individual syllables, so names, compound words, technical terms, and context-dependent homophones must be judged from the full sentence. Gemini is instructed to preserve uncertain wording.
- Third-party licenses and attribution are listed in `THIRD_PARTY_NOTICES.md`.

## Voice editing and Gemini processing

- Gemini receives the raw transcript plus the current field text and selected text so it can distinguish dictation from explicit editing commands.\n- Normal dictation is inserted at the caret; explicit editing commands can replace the field contents. Ambiguous speech is treated as dictation, not as a destructive command.\n- Gemini responses must be valid JSON with an `insert` or `replace` mode. If parsing fails or Gemini is unavailable, Rambler inserts the original transcript instead.\n- The Gemini helper window is brought to the foreground at the top-left while processing, with a larger viewport to give Gemini room to load and render its response; it is minimized after processing.\n\n## Notes

- Audio recording availability depends on browser MediaRecorder support, microphone permissions, and Gemini Web upload behavior.
- Gemini must be signed in and available in the browser profile.
- The Gemini helper window is created when the extension is installed or Chrome starts.

## Publishing to Chrome Web Store

Before publishing, prepare the store listing, privacy disclosures, and permission justifications for broad website access. Submit the extension through the Chrome Web Store Developer Dashboard.

---
