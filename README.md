# Mighty Studio

Make animated explainer videos and YouTube Shorts on your own computer. Free and open source, for Windows, macOS and Linux.

- **Drawing board**: drag, resize, rotate and recolour drawings, and set animations that start on a spoken word.
- **2,000+ original drawings**, plus a maker for new ones.
- **Voices built in, offline**: 11 English voices and Hindi voices (Kokoro), plus the native Hindi voice Rohan (Piper, one-click download).
- **Captions, music and sound effects**: word-timed captions, original music beds, and sound effects synced to the story.
- **Any size**: vertical 9:16 (Shorts, Reels), landscape 16:9, square, or custom.
- **Research**: searches official sources and Wikipedia, and fact-checks the script against them.
- **AI, your choice**: free local AI with [Ollama](https://ollama.com), or your own key for OpenAI, Claude, Gemini, OpenRouter or any OpenAI-compatible server (Groq, LM Studio and others).
- **Exports MP4 files**. Projects, videos and your drawings are saved in `Documents/Mighty Studio`.

Nothing is uploaded anywhere. The app works offline except for research and cloud AI, which you switch on.

## Download

Get the installer for your computer from the [Releases page](https://github.com/nikkukn/mighty-studio/releases):

| Computer | File |
|---|---|
| Windows 10/11 | `Mighty-Studio-…-windows-setup.exe` |
| Mac with Apple chip (M1–M4) | `Mighty-Studio-…-mac-arm64.dmg` |
| Mac with Intel chip | `Mighty-Studio-…-mac-x64.dmg` |
| Linux | `Mighty-Studio-…-linux-x64.AppImage` |

Everything the app needs is inside, including the video engine, the voices and the fonts. There's nothing else to install.

### First start: a one-time security prompt

Mighty Studio is free and isn't registered with Apple or Microsoft, so your computer asks once whether you trust it.

**Windows**: if you see "Windows protected your PC", click **More info**, then **Run anyway**.

**Mac**:
1. Open the `.dmg` and drag **Mighty Studio** into **Applications**.
2. Open it. macOS says it can't check the app: click **Done** (or **OK**).
3. Open **System Settings → Privacy & Security**, scroll down to the message about Mighty Studio, and click **Open Anyway**. Confirm with your password.

If macOS says the app "is damaged", run this once in Terminal, then open the app again:
```
xattr -cr "/Applications/Mighty Studio.app"
```

**Linux**: make the file executable (`chmod +x Mighty-Studio-*.AppImage`), then run it.

## AI (optional)

Click the **AI** button at the top of the studio.

- **Free and private: Ollama.** Install it from [ollama.com](https://ollama.com/download), open it, then run `ollama pull qwen2.5:3b` (English) or `ollama pull gemma3:4b` (better Hindi) once.
- **Cloud AI.** Paste your own API key for OpenAI, Anthropic (Claude), Google Gemini or OpenRouter, press **Load models**, tick the models you want and save. For Groq, LM Studio and similar tools, use "Other OpenAI-compatible server" and enter its address.

Keys are saved only on your computer (`Documents/Mighty Studio/ai-settings.json`) and sent only to the provider you chose. With a cloud model, your script and the source pages you picked go to that provider, which charges your account.

AI can be wrong. The fact check marks numbers and names that aren't in your sources, but check every fact yourself before publishing.

## Build it yourself

You need Node.js 22 or newer.

```
git clone https://github.com/nikkukn/mighty-studio
cd mighty-studio
npm install
node scripts/fetch-vendor.mjs          # ffmpeg, Python voices and voice models for this computer
node scripts/smoke-render.mjs          # renders a test video with only the bundled parts
npm start                              # run the app
npm run dist                           # build the installer for this computer into dist/
```

GitHub Actions (`.github/workflows/build.yml`) builds all installers on every push. Push a tag such as `v1.0.1` to create a draft release with them attached.

### How it fits together
- `electron/main.cjs` starts the studio's local server inside the app, listening on 127.0.0.1 only, and opens its window.
- `app/studio/` is the studio: the server, the renderer, and the editor in `public/`.
- `app/lib/v3/` holds the animation, caption and audio engine.
- `vendor/<platform>/` (downloaded by the build) contains ffmpeg with libass and a self-contained Python with the Kokoro and Piper voice engines.

## Licences

Mighty Studio is free software under the **GNU GPL v3 or later** (see `LICENSE`). Bundled components keep their own licences:
- **FFmpeg**: GPL builds from BtbN (Windows, Linux) and Martin Riedl (macOS).
- **Python**: python-build-standalone, PSF licence.
- **Kokoro voices**: Apache 2.0.
- **Piper**: GPL 3.0. The Rohan voice is under the IIT Madras Indic TTS licence and is downloaded only when you ask for it.
- **Fonts**: Liberation Sans and Noto Sans Devanagari, SIL Open Font Licence.
- **Drawings**: the drawings in `app/assets/v3/svg` are original work, recorded in `app/assets/v3/LICENSES.json`.

Videos you make are yours.
