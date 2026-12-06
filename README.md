# Rambler Voice

Version: 1.0.5

## Description

Dictate into text fields on supported websites. Rambler Voice uses your Gemini session to clean up the recognized speech before inserting it into the focused field.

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
3. Speak, then press the check button to send the transcript to Gemini.
4. Rambler Voice inserts Gemini's cleaned-up text into the original field.

Use the extension popup to choose the recognition language or open the Gemini window.

## Vietnamese spelling hints

- Rambler Voice bundles Typo.js with the Vietnamese Hunspell DauMoi dictionary.
- The dictionary is used only when the recognition language is Vietnamese. It supplies up to eight possible spelling hints to Gemini; it never edits or replaces words on its own.
- Vietnamese dictionary entries mainly cover individual syllables, so names, compound words, technical terms, and context-dependent homophones must be judged from the full sentence. Gemini is instructed to preserve uncertain wording.
- Third-party licenses and attribution are listed in `THIRD_PARTY_NOTICES.md`.

## Notes

- Speech recognition availability depends on the browser, operating system, microphone permissions, and network.
- Gemini must be signed in and available in the browser profile.
- The Gemini helper window is created when the extension is installed or Chrome starts.

## Publishing to Chrome Web Store

Before publishing, prepare the store listing, privacy disclosures, and permission justifications for broad website access. Submit the extension through the Chrome Web Store Developer Dashboard.

---
