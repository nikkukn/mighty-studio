# Mighty Studio

A local, offline board for making SVG videos with the same engine as Mighty Mistakes. Nothing leaves your Mac and nothing costs credits.

## Start
Double-click `studio/start.command` (first time: right-click > Open), or in Terminal:
```
cd ~/MightyMistakes && node studio/server.mjs
```
Then open http://localhost:4321. Stop with Ctrl+C or by closing the Terminal window.

## What you need (one-time)
| For | Install |
|---|---|
| The app | Node.js 22+ (`brew install node`) |
| Rendering | ffmpeg with libass: `brew install ffmpeg-full` (the standard Homebrew ffmpeg no longer includes it; the studio finds ffmpeg-full automatically) |
| Narration voice | `pip3 install --user kokoro-onnx soundfile` (voice models are already in `models/`) |
| Exact caption widths (optional) | `brew install imagemagick` |
| Local AI (optional) | Ollama from ollama.com, then `ollama pull qwen2.5:3b` |

The app shows what's missing when it starts.

## How it works
1. **New**: pick size (vertical 9:16, landscape 16:9, square 1:1 or custom), length, timing (narration voice, or manual seconds with music only), music and colours. Write one line per scene (`LABEL | Headline | Narration`), let local AI write it, or start with an empty board.
2. **Built-in layout** (always on, no model) builds every scene: picks drawings from your 2,000-drawing library by the words spoken, places them, adds labels and headlines, and syncs each entrance to its word. It varies the camera, transitions and layouts.
3. **Edit everything**: drag to move, blue corner to resize, top dot to rotate (Shift snaps to 15°). Pink lines snap to centres. Click a drawing to recolour each of its colours, or make it one colour. Change backgrounds per scene (solid or gradient). Set entrances (on a time or a spoken word), exits, loops and sounds.
4. **Library**: search drawings, click or drag them onto the board. **+ Make a new SVG** builds original drawings from shapes, or recolours a library drawing, or asks local AI to draw. New drawings are saved as `st-...svg` and recorded as original work in `assets/v3/LICENSES.json`.
5. **Play scene / Play all** previews the animation on the board. **Render** makes the MP4 (draft is fast, final is best quality) in `studio/renders/<project>-<time>/video.mp4`.

Projects are saved automatically to `studio/projects/<name>.json`. Undo/redo: Ctrl+Z / Ctrl+Shift+Z.

## Mighty Mistakes scripts
**Open > Import** makes an editable copy of any `2026-...json` script (the original is never changed). Render it in the studio at any size, or **Render > Export to Mighty Mistakes** to write `<script>-edit-N.json` and render it with `node render-v3.mjs <file>` (render-v3's QC and story checks still apply; 1080x1920 with narration only).

## Limits
- Drawings: filled shapes only (rect, circle, ellipse, polygon, path without arcs); `rotate()` inside an SVG file is ignored by the renderer (rotate on the board instead).
- One render at a time.
- Local AI text can be wrong: check facts before publishing.

## Files
`server.mjs` (local server), `render-studio.mjs` (renderer at any size), `lib/` (project format, layout, Ollama bridge, animation), `public/` (the editor). `render-v3.mjs` and `lib/v3/` are unchanged.

## Research online
Every script box has a **Research** button: in New video ("I'll write it" and "AI writes it") and on each scene's narration.
1. Type a topic and search. Sources: government press releases (PIB), government websites (gov.in, nic.in, myScheme), Wikipedia, and other websites only if you tick them. Official pages are listed first, newest first.
2. Tick results and press **Read selected**. The pages are read as plain text, and you can select sentences and press **Add selection**.
3. **Write from these sources** has your local model (Ollama) write only from those pages. The **fact check** marks in red any number or date that isn't in your sources, and in yellow any name it couldn't find word for word.
4. **Replace with this** or **Add to the end** puts the text in the box you came from. The sources are saved with the project (Project settings) and written to `description.txt` next to each render.
Research needs internet; nothing else does. Search uses Bing's free results feed with DuckDuckGo as a backup, plus the PIB feed and Wikipedia; no keys or credits.

## Languages: English and हिन्दी Hindi
Pick the language in **New video** or **Project settings**. It sets:
- **Voice**: Kokoro, offline. English has 11 voices, Hindi has 4: Alpha and Beta (female), Omega and Psi (male). **Play sample** lets you hear one before choosing. Money, percents and symbols are spelled out before reading ("₹6,000" becomes "6,000 रुपये" or "6,000 rupees").
- **Text and captions**: Devanagari uses Kohinoor Devanagari, built into macOS. Hindi text is measured once and scaled so it matches the board.
- **AI and research**: scripts are written in natural spoken Hindi or English, with English "pictures" words so the layout finds drawings. Research also reads PIB's Hindi releases and Hindi Wikipedia. The fact check understands Devanagari digits.
- **Line format**: `LABEL | Headline | Narration | pictures: farmer, money`. The pictures part is optional and in English.
For Hindi writing, a Gemma model writes better than llama3.2: `ollama pull gemma3:4b` (about 3.3 GB). The research window picks it automatically for Hindi when it is installed.

### Hindi voice: Rohan (Piper)
The best Hindi voice is **Rohan**, a native male Hindi speaker (Piper voice trained on IIT Madras's IndicTTS "Hindi Mono Male" recordings).
1. One time, in Terminal: `python3 -m pip install --user piper-tts` (if it says "externally-managed-environment", add `--break-system-packages`).
2. In **Project settings** (or New video), choose **Rohan** and press **Download voice** (63 MB, saved in `models/piper/` with its model card).
Licence: IIT Madras Indic TTS licence. It is royalty-free and worldwide, and the audio you generate is yours. Keep IIT Madras's copyright notice if you share the voice files, and don't sell the voice itself. Read `models/piper/hi_IN-rohan-medium.MODEL_CARD.txt` and the licence it links to before commercial use.
The Kokoro Hindi voices (Alpha, Beta, Omega, Psi) remain available, but their accent is less natural. Piper's female Hindi voices (Pratham, Priyamvada) are licensed for non-commercial use only, so they aren't offered.

### Hindi voices from AI4Bharat (Divya, Rani, Rohit, Aman)
These are the most natural Hindi voices: Indic Parler-TTS by AI4Bharat (IIT Madras), Apache 2.0 licence, offline after setup.
Choose one in the Voice menu, press **Set up AI4Bharat voices**, and follow the three steps. You'll need a free Hugging Face account, to accept the model's terms, and a Read token. The studio installs the engine into `studio/.venv-parler` (kept separate from Kokoro and Piper) and downloads the 3.5 GB model into your Hugging Face cache (`~/.cache/huggingface`). The token isn't saved by the studio, but Hugging Face's own login keeps it in `~/.cache/huggingface/token`.
On an 8 GB Mac, each sentence takes roughly 5 to 20 seconds, so a 30-second video's voice takes a few minutes. Close other heavy apps, and don't run the AI writer at the same time.
**Speaking speed** (0.8× to 1.4×, in New video and Project settings) works for every voice and keeps the pitch.

### Pictures for each scene
For each scene's main picture the studio looks in three places, in order:
1. **Explainer icons** (`st-ic-*`), matched by Hindi or English words, or chosen by the AI art director (which can also say "none fits").
2. **Your whole library**, searched for the scene's subject (for example "train" finds `ten-train`).
3. **AI drawing**, only when both miss and Ollama is running. The local model (qwen2.5-coder preferred) draws the subject in the icon style. The studio checks it renders, crops it and saves it as `st-ai-<subject>`, recorded in `assets/v3/LICENSES.json` as an AI drawing to check. At most 3 new drawings per run; each subject is drawn once and reused.
AI drawings show **✎** in the scene list and a yellow "please check" note in the inspector, with **Redraw** (change the words to get a different drawing), **Looks good** (it won't be flagged again) and **Swap**.

## Two voices: debate, interview, question and answer
In **New video → Scene design** choose **Debate / Q&A: two people, two voices** (the wizard also offers it when your script looks like a conversation). Write one line per turn, starting with who speaks:

```
सवाल: सीएम कमल योजना क्या है?
जवाब: यह यूपी सरकार की महिलाओं के लिए नई योजना है।
Q: Does a full iced glass overflow?
A: No | Floating ice already pushes aside its own weight in water.
Riya: Is tea bad for you?
[Aman] Not in normal amounts.
```

- Tags can be `Q:`/`A:`, `सवाल:`/`जवाब:`, `प्रश्न:`/`उत्तर:`, `P1:`/`P2:`, any short name (`Riya:`), or `[Name]`. The first two different tags are the two speakers; a line without a tag continues the same speaker; if no line has a tag, the lines simply alternate.
- Optional headline for the speech card: `Q: Headline | what she says`.
- Pick a name, a voice and a picture for each speaker (Hindi: Divya + Rohit from AI4Bharat sound best; Rohan + Alpha work without setup). Each scene is read by its speaker's voice; captions are tinted in the speaker's colour.
- On screen: the one speaking is big and lit, the other smaller; a speech card shows who is talking, the key words, a fact badge and an icon.
- In the editor, **Who speaks this scene** switches a scene's speaker (and redoes its layout); **Project settings → Two voices** changes names and voices for the whole video.
