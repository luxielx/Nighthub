# Nighthub / NIGHTDECK

A private, fully local AI roleplay deck for Windows + AMD (RX 7800 XT): chat with characters, generate pictures and short videos, run a text RPG — one web app on `http://127.0.0.1:7860`, usable from a phone on the same Wi-Fi (PIN login, iOS-style layout).

Everything runs on your own PC. This repository holds **only the app code**; characters, chats, worlds, settings and models stay on the PC (see *Backups*).

## What it does

**Chat**
- Character cards (SillyTavern V2/V3 PNG/JSON), multiple chats per character, group chats
- Personality engine: affection / trust / mood per chat, difficulty Easy→Brutal, characters say no
- Long-term memory (story-so-far + facts) and memory shared across a character's chats
- She texts first after you've been away, daily routines, a shared "town gossip" world
- Texting mode, milestones, special scenes, wardrobe & gifts, scene director, reply ideas
- Send her a photo (local vision model)

**Pictures & video**
- SDXL styles: Animagine XL 4 (anime), Nova 3DCG XL (3D anime), WAI-NSFW Illustrious (optional)
- Same-face pictures (IP-Adapter from the avatar), mood avatars, auto selfies, scene backgrounds
- Enhance (hi-res redraw) and 2× upscale
- Wan 2.2 TI2V 5B video: Turbo LoRA (4 steps), RIFE 48 fps, chained 10–15 s clips

**Text RPG**
- World Builder (lore, regions, factions, people), people auto-discovered from the story and promotable to full characters with portraits
- Engine-side rules: stats, HP/XP/levels, inventory, quests, d20 checks, turn-based combat, reputation, difficulty
- The narrator only tells the story; numbers are computed by the app (token-cheap)

**System**
- GPU autopilot: pauses/resumes the chat model so pictures/videos fit in 16 GB VRAM
- Add-on installer, chat "brain" switch (12B fast / 24B smart), daily local backups with restore

## Stack

| Part | What |
|---|---|
| `server.js` | Node (no dependencies). Process manager, GPU autopilot, job queue, proxies, storage, backups |
| `public/` | Vanilla JS front end (`app.js` core, `story.js` personality/memory, `life.js` life features, `media.js` media extras, `rpg.js` RPG engine, `world.js` World Builder, `creator.js` character creator) |
| KoboldCpp | Chat model (Vulkan), vision model, optional TTS |
| ComfyUI | Pictures & video (ROCm), headless |
| `tts_server.py` | Optional Qwen3-TTS server (voices are off by default) |

## Setup (on the PC)

1. Paths are set for `E:\OII` (KoboldCpp, models) and `E:\Comfy-Desktop` (ComfyUI). Adjust them in `DEFAULT_CFG` in `server.js` or in `nightdeck.config.json`.
2. Copy `nightdeck.config.example.json` → `nightdeck.config.json` (a phone PIN is generated on first start).
3. Run `NIGHTDECK.bat` (or `node server.js` in this folder). Open `http://127.0.0.1:7860`.
4. Models: chat `MN-12B-Mag-Mell-R1-Q4_K_M.gguf` in `E:\OII\models`; SDXL checkpoints and Wan 2.2 files in the ComfyUI shared models folder. Extra styles and add-ons install from **Settings**.

## Backups

Personal data (characters, chats, worlds, gallery, settings) is zipped automatically once a day to `..\backups` (last 10 kept), plus **Settings → Backups → Back up now / Restore**. It is never uploaded here.

## Updating the code

Code changes are committed here, so any version can be restored: download the files from a previous commit and copy them over `E:\OII\nighthub`.
