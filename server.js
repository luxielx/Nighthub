// NIGHTDECK server: web app + process manager + GPU autopilot.
// - Starts/stops KoboldCpp (chat) and ComfyUI (images/video) itself
// - Queues image/video jobs; pauses the chat AI when a job needs the VRAM, resumes it after
// - Restarts crashed services, starts services on demand
// Run: node server.js   (no npm packages needed)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile, execSync } = require('child_process');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const CHARS = path.join(ROOT, 'characters');
const CHATS = path.join(ROOT, 'data', 'chats');
const LOGS = path.join(ROOT, 'logs');
const VOICES = path.join(ROOT, 'voices');
for (const d of [CHARS, CHATS, LOGS, VOICES]) fs.mkdirSync(d, { recursive: true });

// ---------------- config ----------------
const CFG_FILE = path.join(ROOT, 'nightdeck.config.json');
const COMFY_DIR = 'E:\\Comfy-Desktop\\ComfyUI-Installs\\ComfyUI';
const SHARED = 'E:\\Comfy-Desktop\\ComfyUI-Shared';
const DEFAULT_CFG = {
  port: 7860,
  openBrowser: true,
  lan: true,                  // reachable from your phone on the same Wi-Fi (PIN protected)
  gpuVramGB: 16,
  reserveGB: 1,               // desktop, browser, YouTube
  koboldVramGB: 9.5,          // what the chat model + context uses
  needGB: { image: 5, imageface: 7.5, video: 12 },
  vision: { port: 5003 },
  kobold: {
    autoStart: true,
    exe: 'E:\\OII\\koboldcpp\\koboldcpp.exe',
    model: 'E:\\OII\\models\\TheDrummer_Rocinante-X-12B-v1-Q4_K_M.gguf',
    port: 5001,
    args: ['--usevulkan', '--gpulayers', '999', '--contextsize', '16384', '--flashattention', '--quantkv', '1', '--skiplauncher', '--quiet'],
  },
  comfy: {
    autoStart: true,
    python: [COMFY_DIR + '\\ComfyUI\\.venv\\Scripts\\python.exe', COMFY_DIR + '\\standalone-env\\python.exe'],
    dir: COMFY_DIR + '\\ComfyUI',
    port: 8188,
    args: ['--cuda-device', '1', '--output-directory', SHARED + '\\output', '--input-directory', SHARED + '\\input'],
    sharedModels: SHARED + '\\models',
  },
  tts: {
    autoStart: true,
    port: 5002,
    gpu: false,                 // Qwen3-TTS is as fast on CPU here and leaves the GPU free
    threads: 8,
    dir: 'E:\\OII\\models\\tts',
    engine: 'qwen06',                                      // qwen17 | qwen06 | kokoro (switch in Settings)
    designModel: 'Qwen3-TTS-12Hz-1.7B-VoiceDesign-Q8_0.gguf', // creates new voices from a description
    tokenizer: 'qwen3-tts-tokenizer-q8_0.gguf',
    baseUrl: 'https://huggingface.co/koboldcpp/tts/resolve/main/',
  },
  cleanup: { recycle: ['E:\\OII\\SillyTavern', 'E:\\OII\\downloads'], archiveTo: 'E:\\OII\\old-scripts',
    archive: ['E:\\OII\\INSTALL.bat', 'E:\\OII\\setup.ps1', 'E:\\OII\\get-image-model.bat', 'E:\\OII\\get-video-model.bat', 'E:\\OII\\start-nighthub-only.bat', 'E:\\OII\\start-nightdeck.bat', 'E:\\OII\\hub.html'] },
};
function deepMerge(a, b) { for (const k of Object.keys(b || {})) a[k] = (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) ? deepMerge(a[k] || {}, b[k]) : b[k]; return a; }
let CFG = JSON.parse(JSON.stringify(DEFAULT_CFG));
try { if (fs.existsSync(CFG_FILE)) deepMerge(CFG, JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))); else fs.writeFileSync(CFG_FILE, JSON.stringify(DEFAULT_CFG, null, 2)); }
catch (e) { console.error('Bad nightdeck.config.json, using defaults:', e.message); }

// ComfyUI model folders (ComfyUI-Shared) for the headless launch
const COMFY_PATHS = path.join(ROOT, 'comfy_paths.yaml');
const MODEL_DIRS = ['checkpoints', 'clip', 'clip_vision', 'configs', 'controlnet', 'diffusers', 'diffusion_models', 'embeddings', 'gligen', 'hypernetworks',
  'latent_upscale_models', 'loras', 'model_patches', 'audio_encoders', 'photomaker', 'style_models', 'text_encoders', 'unet', 'upscale_models', 'vae', 'vae_approx',
  'background_removal', 'frame_interpolation', 'classifiers', 'detection', 'geometry_estimation', 'optical_flow', 'ipadapter'];
fs.writeFileSync(COMFY_PATHS, `nightdeck:\n  base_path: ${CFG.comfy.sharedModels.replace(/\\/g, '/')}\n` + MODEL_DIRS.map(d => `  ${d}: ${d}`).join('\n') + '\n');

// ---------------- logging ----------------
const log = (...a) => { const line = `[${new Date().toLocaleTimeString()}] ${a.join(' ')}`; console.log(line); events.push(line); if (events.length > 200) events.shift(); try { fs.appendFileSync(path.join(LOGS, 'nightdeck.log'), line + '\n'); } catch (e) {} };
const events = [];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const GB = 2 ** 30;

// ---------------- HTTP helpers ----------------
function req(port, p, { method = 'GET', body = null, timeout = 4000 } = {}) {
  return new Promise((ok, bad) => {
    const data = body == null ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, path: p, method, timeout, headers: data ? { 'content-type': 'application/json', 'content-length': data.length } : {} }, res => {
      const parts = []; res.on('data', c => parts.push(c));
      res.on('end', () => { const t = Buffer.concat(parts).toString(); let j = null; try { j = JSON.parse(t); } catch (e) {} ok({ status: res.statusCode, json: j, text: t }); });
    });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', bad);
    if (data) r.write(data); r.end();
  });
}
const alive = async (port, p) => { try { return (await req(port, p, { timeout: 2500 })).status < 500; } catch (e) { return false; } };

// ---------------- process manager ----------------
// state: stopped | starting | running | paused | crashed | external
const svc = {
  kobold: { name: 'Chat AI (KoboldCpp)', state: 'stopped', proc: null, pid: null, health: '/api/extra/version', startTimeout: 180e3, crashes: [], pausedBy: null, since: Date.now() },
  tts: { name: 'Voice', state: 'stopped', proc: null, pid: null, health: '/api/extra/version', startTimeout: 420e3, crashes: [], pausedBy: null, since: Date.now(), mode: 'speak' },
  vision: { name: 'Vision (photo reader)', state: 'stopped', proc: null, pid: null, health: '/api/extra/version', startTimeout: 120e3, crashes: [], pausedBy: null, since: Date.now() },
  comfy: { name: 'ComfyUI', state: 'stopped', proc: null, pid: null, health: '/system_stats', startTimeout: 240e3, crashes: [], pausedBy: null, since: Date.now() },
};
const portOf = (n) => CFG[n].port;
let awakeProc = null;
let pcShutdownAt = 0;
let visionUsed = 0;
setInterval(() => { if (['running', 'external'].includes(svc.vision?.state) && Date.now() - visionUsed > 180e3) { log('Vision idle: stopping to free VRAM'); stop('vision'); } }, 30e3);
const setState = (n, s) => { if (svc[n].state !== s) { svc[n].state = s; svc[n].since = Date.now(); log(`${svc[n].name}: ${s}`); } };


// ---------- add-ons for pictures & video (models + one ComfyUI custom node) ----------
const SM = () => CFG.comfy.sharedModels;
const ADDONS = [
  { id: 'rife', name: 'Smooth video (RIFE 4.26)', desc: 'Frame interpolation: doubles video to 48 fps.', mb: 23,
    files: [{ url: 'https://huggingface.co/Comfy-Org/frame_interpolation/resolve/main/frame_interpolation/rife_v4.26.safetensors', dest: () => path.join(SM(), 'frame_interpolation', 'rife_v4.26.safetensors') }] },
  { id: 'turbo', name: 'Fast video (Wan 2.2 5B Turbo LoRA)', desc: '4-step video: several times faster renders.', mb: 332,
    files: [{ url: 'https://huggingface.co/Kijai/WanVideo_comfy/resolve/main/LoRAs/Wan22-Turbo/Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors', dest: () => path.join(SM(), 'loras', 'Wan22_TI2V_5B_Turbo_lora_rank_64_fp16.safetensors') }] },
  { id: 'wan14', tips: 'When animating pick Speed → "🎞 Best motion". Prompt like its guide: one clear action in plain sentences, the camera move (slow push in, pan, static) and small natural details (hair in the wind, blinking). 4 steps, CFG 1, 16 fps, up to 81 frames (about 5 s). Best for: realistic and 2.5D pictures, dancing, walking, turning around.', name: 'Best video motion (Wan 2.2 14B, 4-step)', desc: 'The big Wan 2.2 image-to-video model (GGUF Q4) with the Lightning 4-step LoRAs: much better motion, faces and physics than the 5B model. About 22 GB; slower on AMD. Pick "Best motion" when animating.', mb: 22400, node: 'ComfyUI-GGUF', pip: ['gguf'], restartComfy: true,
    zip: 'https://codeload.github.com/city96/ComfyUI-GGUF/zip/refs/heads/main',
    files: [{ url: 'https://huggingface.co/QuantStack/Wan2.2-I2V-A14B-GGUF/resolve/main/HighNoise/Wan2.2-I2V-A14B-HighNoise-Q4_K_S.gguf', dest: () => path.join(SM(), 'diffusion_models', 'Wan2.2-I2V-A14B-HighNoise-Q4_K_S.gguf') },
      { url: 'https://huggingface.co/QuantStack/Wan2.2-I2V-A14B-GGUF/resolve/main/LowNoise/Wan2.2-I2V-A14B-LowNoise-Q4_K_S.gguf', dest: () => path.join(SM(), 'diffusion_models', 'Wan2.2-I2V-A14B-LowNoise-Q4_K_S.gguf') },
      { url: 'https://huggingface.co/lightx2v/Wan2.2-Lightning/resolve/main/Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/high_noise_model.safetensors', dest: () => path.join(SM(), 'loras', 'wan22_i2v_lightning_high.safetensors') },
      { url: 'https://huggingface.co/lightx2v/Wan2.2-Lightning/resolve/main/Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/low_noise_model.safetensors', dest: () => path.join(SM(), 'loras', 'wan22_i2v_lightning_low.safetensors') },
      { url: 'https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/main/split_files/vae/wan_2.1_vae.safetensors', dest: () => path.join(SM(), 'vae', 'wan_2.1_vae.safetensors') }] },
  { id: 'memory', name: '🧠 Memory search (Nomic Embed)', desc: 'A small helper model that finds the old moments that matter right now (from the whole chat, not only the last part) and reminds her of them before she replies. Less forgetting, fewer made-up facts. Runs on the processor: no graphics memory.', mb: 146, restartKobold: true,
    tips: 'Works on its own once installed (Settings → Chat AI → Memory search). Each reply looks through the whole chat and hands her the 3 most relevant older moments. The first reply in a long chat takes a few seconds longer while it reads everything once.',
    files: [{ url: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/main/nomic-embed-text-v1.5.Q8_0.gguf', dest: () => path.join(chatModelDir(), 'embed', 'nomic-embed-text-v1.5.Q8_0.gguf') }] },
  { id: 'draft', name: '⚡ Fast replies for the Smart brain (draft model)', desc: 'A tiny 0.5B helper that guesses the next words; the Smart brain (Cydonia 24B) only checks them, so replies can come out faster with exactly the same quality. Measured on this PC (RX 7800 XT, Vulkan): SLOWER (about 4 instead of 30 words-pieces per second), so it is off by default. About 0.6 GB of graphics memory while the Smart brain is loaded. Rocinante-X has no matching helper (different word list), so it is not used there.', mb: 530, restartKobold: true,
    tips: 'Only used with the Smart brain (Mistral Small family). Biggest speed-up on calm, predictable text; less on wild, high-temperature replies.',
    files: [{ url: 'https://huggingface.co/bartowski/alamios_Mistral-Small-3.1-DRAFT-0.5B-GGUF/resolve/main/alamios_Mistral-Small-3.1-DRAFT-0.5B-Q8_0.gguf', dest: () => path.join(chatModelDir(), 'draft', 'alamios_Mistral-Small-3.1-DRAFT-0.5B-Q8_0.gguf') }] },
  { id: 'vision', name: 'Photo reader (Qwen2.5-VL 3B)', desc: 'Lets characters see photos you send them.', mb: 2780,
    files: [{ url: 'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf', dest: () => path.join(chatModelDir(), 'vision', 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf') },
      { url: 'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf', dest: () => path.join(chatModelDir(), 'vision', 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf') }] },
  { id: 'fastvae', name: 'Fast video decode (LightTAE)', desc: 'Decodes videos in seconds instead of minutes, near-original quality.', mb: 46, restartComfy: true,
    files: [{ url: 'https://raw.githubusercontent.com/madebyollin/taehv/main/taehv.py', dest: () => path.join(CFG.comfy.dir, 'custom_nodes', 'nightdeck_fastvae', 'taehv.py') },
      { url: 'https://huggingface.co/lightx2v/Autoencoders/resolve/main/lighttaew2_2_v2.safetensors', dest: () => path.join(SM(), 'vae_approx', 'lighttaew2_2_v2.safetensors') }] },
  { id: 'upscale', name: 'Anime upscaler (Real-ESRGAN)', desc: 'Sharp 2× upscale for pictures.', mb: 18,
    files: [{ url: 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth', dest: () => path.join(SM(), 'upscale_models', 'RealESRGAN_x4plus_anime_6B.pth') }] },
  { id: 'face', name: 'Same face every time (IP-Adapter)', desc: 'Uses her avatar as a face reference for every picture.', mb: 3400, node: 'ComfyUI_IPAdapter_plus',
    zip: 'https://codeload.github.com/cubiq/ComfyUI_IPAdapter_plus/zip/refs/heads/main',
    files: [{ url: 'https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus-face_sdxl_vit-h.safetensors', dest: () => path.join(SM(), 'ipadapter', 'ip-adapter-plus-face_sdxl_vit-h.safetensors') },
      { url: 'https://huggingface.co/h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors', dest: () => path.join(SM(), 'clip_vision', 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors') }] },
  { id: 'facenoob', tips: 'Used automatically with the "Anime (wide knowledge)" (NoobAI) model whenever her face is locked.', name: 'Same face for NoobAI (Noob IP-Adapter)', desc: 'NoobAI\'s own face/reference adapter: much stronger face lock with the "Anime (wide knowledge)" style. Needs the IP-Adapter add-on above.', mb: 5100, node: 'ComfyUI_IPAdapter_plus',
    zip: 'https://codeload.github.com/cubiq/ComfyUI_IPAdapter_plus/zip/refs/heads/main',
    files: [{ url: 'https://huggingface.co/subby2006/noob-ipa/resolve/main/noobIPAMARK1_mark1.safetensors', dest: () => path.join(SM(), 'ipadapter', 'noobIPAMARK1_mark1.safetensors') },
      { url: 'https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/image_encoder/model.safetensors', dest: () => path.join(SM(), 'clip_vision', 'CLIP-ViT-bigG-14-laion2B-39B-b160k.safetensors') }] },
  { id: 'speed', name: '⚡ Speed LoRA (DMD2)', desc: 'Pictures in 8 steps instead of ~30: about 3x faster, a little less fine detail. Turn it on in Settings → Picture quality.', tips: 'Works with every model here (SDXL, Illustrious, NoobAI). Settings from its page: LCM sampler, 8 steps, CFG 1.4-1.8 (we use 1.5), LoRA strength 1. Best for: quick chat photos and story drafts. Keep it off for your best card art.', mb: 750,
    files: [{ url: 'https://huggingface.co/tianweiy/DMD2/resolve/main/dmd2_sdxl_4step_lora_fp16.safetensors', dest: () => path.join(SM(), 'loras', 'dmd2_sdxl_4step_lora_fp16.safetensors') }] },
  { id: 'detail', name: '✨ Detail LoRAs', desc: 'Adds fine detail (hair strands, fabric, skin) to every picture: Detailer IL for the anime models, Detail Tweaker XL for the photo / 3D / painterly models.', tips: 'Used automatically once installed: Detailer IL at 0.5 on anime models, Detail Tweaker XL at 1.0 (it works from -3 to 3) on the others. Best with: Photorealistic, Cinematic photo, Semi-realistic 2.5D, Glossy 3D.', mb: 456,
    files: [{ url: 'https://huggingface.co/Muapi/detailer-il/resolve/main/detailer-il.safetensors', dest: () => path.join(SM(), 'loras', 'detailer-il.safetensors') },
      { url: 'https://huggingface.co/atacanpolat/detailTweakerLoraXL/resolve/main/add-detail-xl.safetensors', dest: () => path.join(SM(), 'loras', 'add-detail-xl.safetensors') }] },
  { id: 'vaefix', name: '🧩 Fixed SDXL VAE (fp16-fix)', desc: 'The picture decoder that never makes black or speckled images in half precision, and uses less VRAM. Recommended on AMD.', tips: 'Used for every picture once installed (all models here are SDXL-based). Nothing to set.', mb: 335,
    files: [{ url: 'https://huggingface.co/madebyollin/sdxl-vae-fp16-fix/resolve/main/sdxl_vae.safetensors', dest: () => path.join(SM(), 'vae', 'sdxl_vae_fp16_fix.safetensors') }] },
  { id: 'negemb', name: '🧹 Negative embeddings', desc: 'Tiny trained "don\'t draw this" tokens: aidxlv05_neg for the anime models, negativeXL_D for the photo models. Cleaner hands and fewer artifacts than long negative prompts.', tips: 'Added to the negative prompt automatically once installed.', mb: 1,
    files: [{ url: 'https://huggingface.co/ffxvs/negative-prompts-pack-xl/resolve/main/aidxlv05_neg.safetensors', dest: () => path.join(SM(), 'embeddings', 'aidxlv05_neg.safetensors') },
      { url: 'https://huggingface.co/ffxvs/negative-prompts-pack-xl/resolve/main/negativeXL_D.safetensors', dest: () => path.join(SM(), 'embeddings', 'negativeXL_D.safetensors') }] },
  { id: 'styleref', name: '🎨 Style from a picture (IP-Adapter Plus)', desc: 'Pick any picture and the new one copies its art style (colors, rendering, line work) while drawing your prompt. Needs the "Same face" add-on (shares its vision model).', tips: 'In the picture dialog: "Style from" → tap a picture. Strength 0.8, style-transfer mode. Best with the anime models for game / artist looks; with photo models for a color grade.', mb: 850, node: 'ComfyUI_IPAdapter_plus',
    zip: 'https://codeload.github.com/cubiq/ComfyUI_IPAdapter_plus/zip/refs/heads/main',
    files: [{ url: 'https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors', dest: () => path.join(SM(), 'ipadapter', 'ip-adapter-plus_sdxl_vit-h.safetensors') }] },
  { id: 'pose', name: '🕺 Pose from a picture (ControlNet Union)', desc: 'Pick any picture and the new one copies its pose (body, hands, face direction). Fixes odd limbs in full-body and action shots.', tips: 'In the picture dialog: "Pose from" → tap a picture. DWPose reads the skeleton (its small models download on first use), ControlNet Union ProMax in openpose mode, strength 0.85 for the first 80% of steps. Works with every model here.', mb: 2600, node: 'comfyui_controlnet_aux', pip: ['opencv-python-headless', 'scikit-image', 'addict', 'yapf', 'omegaconf', 'ftfy', 'matplotlib'], restartComfy: true,
    zip: 'https://codeload.github.com/Fannovel16/comfyui_controlnet_aux/zip/refs/heads/main',
    files: [{ url: 'https://huggingface.co/xinsir/controlnet-union-sdxl-1.0/resolve/main/diffusion_pytorch_model_promax.safetensors', dest: () => path.join(SM(), 'controlnet', 'controlnet-union-sdxl-promax.safetensors') }] },
  { id: 'facefix', name: 'Face detailer', desc: 'Redraws faces at full resolution in wide shots and scene art (anime face detector + a light second pass).', mb: 60, pip: ['onnxruntime'], restartComfy: true,
    files: [{ url: 'https://raw.githubusercontent.com/luxielx/Nighthub/main/comfy_nodes/nightdeck_tools/__init__.py', dest: () => path.join(CFG.comfy.dir, 'custom_nodes', 'nightdeck_tools', '__init__.py') },
      { url: 'https://huggingface.co/deepghs/anime_face_detection/resolve/main/face_detect_v1.4_s/model.onnx', dest: () => path.join(SM(), 'nightdeck', 'anime_face_v1.4_s.onnx') }] },
  { id: 'cutout', name: 'Background remover', desc: 'Cuts characters out as clean sprites (anime-tuned ISNet) for battles and gacha cards.', mb: 180, pip: ['onnxruntime'], restartComfy: true,
    files: [{ url: 'https://raw.githubusercontent.com/luxielx/Nighthub/main/comfy_nodes/nightdeck_tools/__init__.py', dest: () => path.join(CFG.comfy.dir, 'custom_nodes', 'nightdeck_tools', '__init__.py') },
      { url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-anime.onnx', dest: () => path.join(SM(), 'nightdeck', 'isnet-anime.onnx') }] },
];
const addonDl = {};
const pipOk = (pkg) => fs.existsSync(path.join(ROOT, 'data', `pip_${pkg}.ok`));
const nodeDir = (a) => path.join(CFG.comfy.dir, 'custom_nodes', a.node);
const addonInstalled = (a) => a.files.every(f => fs.existsSync(f.dest())) && (!a.node || fs.existsSync(path.join(nodeDir(a), '__init__.py'))) && (a.pip || []).every(pipOk);
async function installAddon(a) {
  const d = addonDl[a.id] = { state: 'downloading', progress: 0, phase: 'Starting…' };
  try {
    if (a.node && !fs.existsSync(path.join(nodeDir(a), '__init__.py'))) {
      d.phase = 'ComfyUI add-on'; const zip = path.join(ROOT, 'data', a.node + '.zip'); try { fs.unlinkSync(zip); } catch (e) {}
      await download(a.zip, zip, () => {});
      const cn = path.join(CFG.comfy.dir, 'custom_nodes'), tmp = path.join(cn, '_nd_tmp_' + a.id);
      await new Promise((ok, bad) => execFile('powershell.exe', ['-NoProfile', '-Command', `Remove-Item -Recurse -Force '${tmp}' -ErrorAction SilentlyContinue; Expand-Archive -Force '${zip}' '${tmp}'; $d = Get-ChildItem '${tmp}' | Select-Object -First 1; Move-Item $d.FullName '${nodeDir(a)}'; Remove-Item -Recurse -Force '${tmp}'`], { windowsHide: true, timeout: 120e3 }, e => e ? bad(e) : ok()));
      try { fs.unlinkSync(zip); } catch (e) {}
    }
    for (let i = 0; i < a.files.length; i++) {
      const f = a.files[i], dest = f.dest(); if (fs.existsSync(dest)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      d.phase = `${path.basename(dest)} (${i + 1}/${a.files.length})`;
      await download(f.url, dest, (p) => { d.progress = (i + p) / a.files.length; });
    }
    for (const pkg of a.pip || []) {   // python packages for ComfyUI (CPU-only ones; torch is never touched)
      if (pipOk(pkg)) continue; d.phase = `Installing ${pkg}…`;
      const py = (Array.isArray(CFG.comfy.python) ? CFG.comfy.python : [CFG.comfy.python]).find(p => fs.existsSync(p)); if (!py) throw new Error('ComfyUI python not found');
      await new Promise((ok, bad) => execFile(py, ['-m', 'pip', 'install', '--disable-pip-version-check', pkg], { windowsHide: true, timeout: 600e3 }, (e, out, err) => e ? bad(new Error(`pip ${pkg}: ${String(err || e.message).slice(-300)}`)) : ok()));
      fs.writeFileSync(path.join(ROOT, 'data', `pip_${pkg}.ok`), new Date().toISOString());
    }
    d.state = 'done'; d.progress = 1; d.phase = 'Ready'; log(`Add-on installed: ${a.name}`);
    if (a.node || a.restartComfy) { d.phase = 'Restarting ComfyUI…'; await stop('comfy'); ensure('comfy', 'add-on installed').then(() => { d.phase = 'Ready'; }); }
    if (a.restartKobold && ['running', 'external'].includes(svc.kobold.state)) { d.phase = 'Restarting the chat AI…'; await stop('kobold'); ensure('kobold', 'add-on installed').then(() => { d.phase = 'Ready'; }); }
  } catch (e) { d.state = 'error'; d.error = e.message; log(`Add-on ${a.id} failed: ${e.message}`); }
}

// chat "brains": the user can switch between a fast and a smart model
const CHAT_MODELS = [
  { id: 'rocx', name: 'Rocinante-X', model: 'Rocinante-X 12B v1', desc: 'Recommended. Firm personalities, resists "I win" moves, clean game/feelings tracking. ~60 tokens/s.', gb: 7.48, vram: 9.5, ctx: 16384, builtin: true,
    file: 'TheDrummer_Rocinante-X-12B-v1-Q4_K_M.gguf', url: 'https://huggingface.co/bartowski/TheDrummer_Rocinante-X-12B-v1-GGUF/resolve/main/TheDrummer_Rocinante-X-12B-v1-Q4_K_M.gguf' },
  { id: 'judge', name: 'Critic', model: 'Qwen3.5 9B (Q6)', judge: true, desc: 'Story critic for the Writers\' Room: a different model family than the writers, a reasoning model, so it does not flatter their drafts. Not meant for chatting.', gb: 7.96, vram: 10.5, ctx: 16384, noQuantKV: true,
    file: 'Qwen_Qwen3.5-9B-Q6_K.gguf', url: 'https://huggingface.co/bartowski/Qwen_Qwen3.5-9B-GGUF/resolve/main/Qwen_Qwen3.5-9B-Q6_K.gguf' },
  { id: 'smart', name: 'Smart', model: 'Cydonia 24B v4.3', desc: 'Twice the size: sharper personalities, better memory for details and better at saying no. About 30 tokens/s on this PC (a normal reply in 10-25 s), 12k context. While it is loaded, pictures and videos wait for it (the queue swaps them).',
    file: 'TheDrummer_Cydonia-24B-v4.3-Q3_K_M.gguf', gb: 11.5, vram: 13.3, ctx: 12288, noQuantKV: true, draft: 'mistral-small',
    url: 'https://huggingface.co/bartowski/TheDrummer_Cydonia-24B-v4.3-GGUF/resolve/main/TheDrummer_Cydonia-24B-v4.3-Q3_K_M.gguf' },
];
const chatModelDir = () => path.dirname(DEFAULT_CFG.kobold.model);
// ----- chat add-ons: better samplers, banned phrases, memory search, draft model (Settings → Chat AI) -----
const SLOP = ['shivers down', 'shiver down', 'a mix of', 'a mixture of', 'barely above a whisper', 'ministrations', 'testament to', 'tapestry', 'maybe, just maybe', 'mischievous glint', 'eyes sparkling with mischief', 'with reckless abandon',
  'send shivers', 'sends shivers', 'claim you as', 'ruin you for', 'audible pop', 'pang of', 'searing kiss', 'a dance of', 'little did', 'can\'t help but', 'couldn\'t help but', 'electricity coursing', 'jolt of electricity', 'breath hitches', 'breath hitched', 'smirks knowingly', 'the air thick with', 'palpable', 'unspoken promise', 'the world falls away', 'nestled', 'in this moment', 'bond between', 'stark contrast', 'delve', 'whispers in your ear'];
function chatFx() { const d = { dry: true, xtc: true, slop: true, memory: true, draft: false, banned: SLOP, dryMul: 0.8, xtcThr: 0.1, xtcProb: 0.5 }; return { ...d, ...(CFG.chatFx || {}) }; }
function addonPath(id) { const a = typeof ADDONS !== 'undefined' && ADDONS.find(x => x.id === id); return a && addonInstalled(a) ? a.files[0].dest() : null; }
function creativeBody(b) {   // a creative reply (chat, texts): add the samplers + banned phrases the chat add-ons call for
  const fx = chatFx(); delete b.nd_creative;
  if (fx.dry && b.dry_multiplier == null) Object.assign(b, { dry_multiplier: fx.dryMul, dry_base: 1.75, dry_allowed_length: 2, dry_penalty_last_n: 0 });   // no repeated phrases / sentence patterns
  if (fx.xtc && b.xtc_threshold == null) Object.assign(b, { xtc_threshold: fx.xtcThr, xtc_probability: fx.xtcProb });   // fewer of the most predictable words
  if (fx.dry && b.rep_pen > 1.05) b.rep_pen = 1.03;   // DRY does this job better; strong rep pen hurts names and grammar
  if (fx.slop && fx.banned?.length) b.banned_tokens = [...new Set([...(b.banned_tokens || []), ...fx.banned.filter(x => typeof x === 'string' && x.trim()).map(x => x.slice(0, 60))])].slice(0, 120);
  return b;
}
const activeChatModel = () => { const m = CHAT_MODELS.find(x => x.id === CFG.chatModel); return m && fs.existsSync(path.join(chatModelDir(), m.file)) ? m : CHAT_MODELS[0]; };
let brainOverride = null;   // model id the Writers' Room is using right now (null = your chat brain)
const runningModel = () => { const m = brainOverride && CHAT_MODELS.find(x => x.id === brainOverride); return m && (m.builtin || fs.existsSync(path.join(chatModelDir(), m.file))) ? m : activeChatModel(); };
function brainWant(on) {
  const pick = on === 'critic' ? (CFG.criticModel || CFG.storyModel) : on ? CFG.storyModel : null;
  const ok = (id) => { const m = id && CHAT_MODELS.find(x => x.id === id); return m && (m.builtin || fs.existsSync(path.join(chatModelDir(), m.file))); };
  return on && ok(pick) && pick !== activeChatModel().id ? pick : null;
}
const brainIs = (on) => brainWant(on) === brainOverride;   // is the model this writers'-room role wants the one loaded right now?
async function storyBrain(on) {   // on: false | true / 'writer' | 'critic'
  const want = brainWant(on);
  if (want === brainOverride) return;
  brainOverride = want; log(want ? `Writers' room switches to ${runningModel().model}` : `Chat brain back to ${activeChatModel().model}`);
  if (['running', 'starting', 'external'].includes(svc.kobold.state)) { await stop('kobold'); await ensure('kobold', want ? 'story writer brain' : 'chat brain'); }
}
const chatDl = {};
// KoboldCpp unpacks itself into TEMP on every start and leaves the copy behind when it is stopped (~0.5-1 GB each time).
// Give it its own temp folder on E: and clear old unpacked copies before each start.
function koboldTemp(n = 'kobold') {   // one folder per service, so cleaning never touches a running one
  const dir = path.join(ROOT, 'tmp', n); fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (/^_MEI/.test(f)) { try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); } catch (e) {} }   // in use = still running: skipped
  return { TEMP: dir, TMP: dir };
}
function commandFor(n) {
  if (n === 'kobold') {
    const c = CFG.kobold, m = runningModel();
    const args = [...c.args]; const ci = args.indexOf('--contextsize'); if (ci >= 0) args[ci + 1] = String(m.ctx);
    if (m.noQuantKV || CFG.gpuSafe !== false) { const qi = args.indexOf('--quantkv'); if (qi >= 0) args.splice(qi, 2); }   // quantized KV + flash attention falls back to CPU on Vulkan for this model
    if (CFG.gpuSafe !== false) {   // GPU-safe: flash attention on Vulkan/AMD can hang the driver under long generations; smaller batches = shorter GPU bursts
      const fi = args.indexOf('--flashattention'); if (fi >= 0) args.splice(fi, 1);
      const bi = args.indexOf('--blasbatchsize'); if (bi >= 0) args.splice(bi, 2); args.push('--blasbatchsize', '256');
    }
    const fx = chatFx(), emb = addonPath('memory'), dr = addonPath('draft');
    if (fx.memory && emb) args.push('--embeddingsmodel', emb);   // memory search (runs on the processor)
    if (fx.draft && dr && m.draft === 'mistral-small') args.push('--draftmodel', dr, '--draftamount', '8', '--draftgpulayers', '999');   // speculative decoding for the Smart brain
    return { cmd: c.exe, args: ['--model', path.join(chatModelDir(), m.file), '--port', String(c.port), ...args], cwd: path.dirname(c.exe), env: koboldTemp() };
  }
  if (n === 'vision') {
    const vm = path.join(chatModelDir(), 'vision', 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf'), mp = path.join(chatModelDir(), 'vision', 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf');
    if (!fs.existsSync(vm) || !fs.existsSync(mp)) throw new Error('Vision model not installed (Settings → Add-ons)');
    return { cmd: CFG.kobold.exe, args: ['--model', vm, '--mmproj', mp, '--port', String(CFG.vision.port), '--usevulkan', '--gpulayers', '999', '--contextsize', '4096', '--skiplauncher', '--quiet'], cwd: path.dirname(CFG.kobold.exe), env: koboldTemp('vision') };
  }
  if (n === 'tts') {
    const t = CFG.tts, k = CFG.kobold;
    const design = svc.tts.mode === 'design';
    const e = engine();
    if (!design && e.py === 'chatterbox') {
      if (!engineInstalled(e)) throw new Error('Chatterbox is not installed yet (Settings → Voices)');
      const py = (Array.isArray(CFG.comfy.python) ? CFG.comfy.python : [CFG.comfy.python]).find(p => fs.existsSync(p));
      return { cmd: py, cwd: ROOT, args: [path.join(ROOT, 'tts_chatterbox.py'), '--port', String(t.port), '--voices', VOICES, '--weights', CB_WEIGHTS],
        env: { ...cbEnv(), PYTHONIOENCODING: 'utf-8' } };
    }
    if (!design && e.py) {
      if (!engineInstalled(e)) throw new Error('GPU voice engine not installed yet (Settings → Voices)');
      const py = (Array.isArray(CFG.comfy.python) ? CFG.comfy.python : [CFG.comfy.python]).find(p => fs.existsSync(p));
      return { cmd: py, cwd: ROOT, args: [path.join(ROOT, 'tts_server.py'), '--port', String(t.port), '--model', hfDir(e), '--voices', VOICES, '--catalog', VOICES_JSON, '--line', VOICE_LINE],
        env: { PYTHONPATH: OVERLAY, HF_HOME: path.join(HF_DIR, 'cache'), HIP_VISIBLE_DEVICES: '1', CUDA_VISIBLE_DEVICES: '1', PYTHONIOENCODING: 'utf-8' } };
    }
    const model = path.join(t.dir, design ? t.designModel : e.model);
    const args = ['--nomodel', '--port', String(t.port), '--ttsmodel', model, '--skiplauncher', '--quiet', '--ttsthreads', String(t.threads || 6)];
    if (design || e.tokenizer) args.push('--ttswavtokenizer', path.join(t.dir, t.tokenizer));
    if (t.gpu || design || e.gpu) args.push('--ttsgpu', '--usevulkan');
    if (!design && e.clone) args.push('--ttsdir', VOICES);
    const need = [model, ...((design || e.tokenizer) ? [path.join(t.dir, t.tokenizer)] : [])];
    for (const f of need) if (!fs.existsSync(f)) throw new Error('Voice model not installed yet (Settings → Voices)');
    return { cmd: k.exe, args, cwd: path.dirname(k.exe) };
  }
  const c = CFG.comfy;
  const py = (Array.isArray(c.python) ? c.python : [c.python]).find(p => fs.existsSync(p));
  if (!py) throw new Error('ComfyUI python not found. Check nightdeck.config.json');
  return { cmd: py, args: ['-s', 'main.py', '--listen', '127.0.0.1', '--port', String(c.port), '--extra-model-paths-config', COMFY_PATHS, ...c.args], cwd: c.dir };
}

const starting = {};
async function ensure(n, why = '') {
  const s = svc[n];
  if (s.state === 'running' || s.state === 'external') return true;
  if (starting[n]) return starting[n];
  starting[n] = (async () => {
    if (await alive(portOf(n), s.health)) { setState(n, s.proc ? 'running' : 'external'); return true; }
    let cmd, args, cwd, env;
    try { ({ cmd, args, cwd, env } = commandFor(n)); } catch (e) { setState(n, 'crashed'); log(`${s.name}: ${e.message}`); return false; }
    if (!fs.existsSync(cmd)) { setState(n, 'crashed'); log(`${s.name}: missing ${cmd}`); return false; }
    if (n === 'kobold' && ['running', 'external'].includes(svc.comfy.state) && ![...jobs.values()].some(j => !j.finishedAt)) { await comfyFree(); await vramMakeRoom(VRAM_OF.kobold(), 'the chat model'); }   // ComfyUI keeps its models in VRAM after pictures: free it so the chat model fits
    log(`Starting ${s.name}${why ? ' (' + why + ')' : ''}`);
    setState(n, 'starting'); s.pausedBy = null;
    const out = fs.openSync(path.join(LOGS, n + '.log'), 'a');
    // every service keeps its temp files and model downloads on E: (next to NIGHTDECK), never on C:
    const tdir = path.join(ROOT, 'tmp', n), cdir = path.join(ROOT, 'cache'); fs.mkdirSync(tdir, { recursive: true }); fs.mkdirSync(cdir, { recursive: true });
    const keepOffC = { TEMP: tdir, TMP: tdir, HF_HOME: path.join(cdir, 'huggingface'), TORCH_HOME: path.join(cdir, 'torch'), XDG_CACHE_HOME: cdir, PIP_CACHE_DIR: path.join(cdir, 'pip'), UV_CACHE_DIR: path.join(cdir, 'uv') };
    const p = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', out, out], env: { ...process.env, PYTHONUNBUFFERED: '1', ...keepOffC, ...(env || {}) } });
    s.proc = p; s.pid = p.pid; s.intentionalStop = false;
    p.on('exit', (code) => {
      if (s.proc !== p) return;            // an older process we already replaced
      s.proc = null; s.pid = null;
      if (p.__stopped || s.intentionalStop) return;
      log(`${s.name} exited unexpectedly (code ${code})`);
      setState(n, 'crashed');
      s.crashes = s.crashes.filter(t => Date.now() - t < 5 * 60e3); s.crashes.push(Date.now());
      if (s.crashes.length <= 3) setTimeout(() => ensure(n, 'auto-restart after crash'), 3000);
      else { log(`${s.name} crashed 3 times in 5 minutes: pausing it for 5 minutes, then one more try. Check logs\\${n}.log`);
        setTimeout(() => { if (!['running', 'starting', 'external'].includes(s.state)) ensure(n, 'retry after a 5-minute cool-down'); }, 5 * 60e3 + 5000); }   // overnight queues should not stall for good
    });
    const t0 = Date.now();
    while (Date.now() - t0 < s.startTimeout) {
      await sleep(1500);
      if (!s.proc) return false;
      if (await alive(portOf(n), s.health)) { setState(n, 'running'); return true; }
    }
    log(`${s.name} did not come up in time`); return false;
  })();
  try { return await starting[n]; } finally { delete starting[n]; }
}

function killTree(pid) { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }); } catch (e) {} }
function pidOnPort(port) {
  try {
    const out = execSync('netstat -ano -p tcp', { encoding: 'utf8' });
    const line = out.split('\n').find(l => new RegExp(`127\\.0\\.0\\.1:${port}\\s|0\\.0\\.0\\.0:${port}\\s`).test(l) && /LISTENING/.test(l));
    return line ? +line.trim().split(/\s+/).pop() : null;
  } catch (e) { return null; }
}
async function stop(n, pausedBy = null) {
  const s = svc[n];
  s.intentionalStop = true;
  if (s.proc) s.proc.__stopped = true;
  if (s.pid) killTree(s.pid);
  else { const pid = pidOnPort(portOf(n)); if (pid) killTree(pid); }   // started outside NIGHTDECK
  for (let i = 0; i < 20 && await alive(portOf(n), s.health); i++) await sleep(500);
  s.proc = null; s.pid = null;
  s.pausedBy = pausedBy;
  setState(n, pausedBy ? 'paused' : 'stopped');
}

// ---------------- ComfyUI progress (websocket) ----------------
let progress = { prompt: null, value: 0, max: 0, node: null };
function connectComfyWs() {
  if (typeof WebSocket === 'undefined') return;   // Node < 22: progress shown as elapsed time only
  let ws;
  try { ws = new WebSocket(`ws://127.0.0.1:${CFG.comfy.port}/ws?clientId=nightdeck`); } catch (e) { return setTimeout(connectComfyWs, 5000); }
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return;
    try {
      const m = JSON.parse(ev.data);
      if (m.type === 'progress') progress = { ...progress, prompt: m.data.prompt_id, value: m.data.value, max: m.data.max };
      if (m.type === 'executing') progress = { ...progress, prompt: m.data.prompt_id, node: m.data.node };
    } catch (e) {}
  };
  ws.onclose = () => setTimeout(connectComfyWs, 4000);
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
}

// ---------------- GPU autopilot + job queue ----------------
const jobs = new Map(); const queue = []; let workerBusy = false; let lastKind = null;
// ⏸ whole-queue pause: background work (writers' room pictures, fill-ins, AFK…) waits; what you ask for yourself still runs
let lastAwakeOn = 0;
const afkGhost = () => { if (Date.now() - lastAwakeOn > 10 * 60e3) return false; try { const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'kv_afk.json'), 'utf8')).state; return !(st?.on && Date.now() - (st.beat || 0) < 120e3); } catch (e) { return true; } };
const QP = { on: false, since: 0, freeChat: false, silent: null };
const LQ = { list: [], seq: 0, running: null };   // background AI work (texts, Glimmer) waiting for the chat model, in order; you can move one up or cancel it
const lqAhead = () => !!LQ.running || LQ.list.some(t => (t.ahead || t.fg) && t.state === 'waiting');   // silent: { gap } = keep going, slowly and at low priority, so a small game has room
const qpSilent = () => !!QP.silent;
async function silentGap(why) { const end = Date.now() + (QP.silent?.gap || 60) * 1000; while (QP.silent && Date.now() < end) await sleep(1000); }
let prioDone = {};
function lowPriority(on) {   // Windows priority of the AI processes: Idle in silent mode, Normal otherwise
  for (const n of ['comfy', 'kobold', 'tts']) { const pid = svc[n]?.pid; if (!pid || prioDone[n] === `${pid}:${on}`) continue; prioDone[n] = `${pid}:${on}`;
    execFile('powershell.exe', ['-NoProfile', '-Command', `$p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if ($p) { $p.PriorityClass = '${on ? 'Idle' : 'Normal'}'; Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object { (Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue).PriorityClass = '${on ? 'Idle' : 'Normal'}' } }`], { windowsHide: true, timeout: 15e3 }, () => {}); }
}
setInterval(() => { if (QP.silent) lowPriority(true); }, 15e3);
const held = (j) => QP.on && (j.storyRoom || j.bg);
let jobSeq = 0;
const NODE_PHASE = { UNETLoader: 'Loading video model', CLIPLoader: 'Loading text encoder', CheckpointLoaderSimple: 'Loading image model', CLIPTextEncode: 'Reading prompt',
  KSampler: 'Generating', VAEDecode: 'Decoding frames', CreateVideo: 'Encoding video', SaveVideo: 'Saving', SaveImage: 'Saving', VAELoader: 'Loading VAE', LoadImage: 'Loading image' };

async function comfyFree() { try { await req(CFG.comfy.port, '/free', { method: 'POST', body: { unload_models: true, free_memory: true } }); await sleep(1200); } catch (e) {} }
// what the graphics card really has in use (all apps), from Windows' own counter: GB, or null
async function vramUsedGB() { const out = await psRun("$ErrorActionPreference='SilentlyContinue'; ((Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage').CounterSamples | Measure-Object CookedValue -Maximum).Maximum", 15e3); const v = parseFloat(out); return isFinite(v) && v > 0 ? v / GB : null; }
// before the chat model loads: make sure ComfyUI really let go of its models (its /free is lazy), or the chat model spills into shared memory and crawls (~5 instead of ~30 tokens/s)
async function vramMakeRoom(needGB, why, jobDone = false) {   // jobDone: called right after a picture finished (that job is not marked finished yet)
  if (VRAM_BUSY) return VRAM_BUSY; VRAM_BUSY = (async () => {
  const total = CFG.gpuVramGB || 16; let used = null, prev = null;
  for (let i = 0; i < 6; i++) {
    used = await vramUsedGB(); if (used == null || used + needGB <= total - 0.3) return true;
    if (prev != null && Math.abs(prev - used) < 0.2) break;   // not going down any more: ComfyUI keeps a floor of a few GB
    prev = used;
    if (i === 0) log(`VRAM: ${used.toFixed(1)} GB in use, ${why} needs ~${needGB.toFixed(1)} GB: asking ComfyUI to let go…`);
    if (['running', 'external'].includes(svc.comfy.state) && ![...jobs.values()].some(j => !j.finishedAt)) await comfyFree();
    await sleep(2500);
  }
  if (used != null && ['running'].includes(svc.comfy.state) && (jobDone || ![...jobs.values()].some(j => !j.finishedAt)) && !queue.length && used + needGB > total + 0.5) {   // still held: restart ComfyUI (it frees everything); it starts again on the next picture
    log(`VRAM: still ${used.toFixed(1)} GB in use: restarting ComfyUI so the chat model gets the card`); await stop('comfy', 'free VRAM for the chat model').catch(() => {}); await sleep(3000); return true;
  }
  return false;
  })(); try { return await VRAM_BUSY; } finally { VRAM_BUSY = null; }
}
let VRAM_BUSY = null;
const LIVE = ['running', 'starting', 'external'];
const VRAM_OF = { vision: () => 3.3, kobold: () => (runningModel().vram || CFG.koboldVramGB) + (CFG.gpuSafe !== false ? 1.3 : 0) + (runningModel().draft && chatFx().draft && addonPath('draft') ? 0.7 : 0) /* full-size KV cache without flash attention */, tts: () => ((engine().py || CFG.tts.gpu || engine().gpu) ? engine().vramGB : 0) };
const PAUSE_ORDER = ['vision', 'tts', 'kobold'];   // cheapest to reload first
function budgetGB(excluding = []) { return CFG.gpuVramGB - CFG.reserveGB - Object.keys(VRAM_OF).filter(n => LIVE.includes(svc[n].state) && !excluding.includes(n)).reduce((a, n) => a + VRAM_OF[n](), 0); }

async function runJob(job) {
  job.state = 'preparing'; job.startedAt = Date.now();
  try {
    job.phase = 'Starting ComfyUI';
    if (!(await ensure('comfy', job.kind + ' job'))) throw new Error('ComfyUI could not start. See logs\\comfy.log');
    if (lastKind && lastKind !== job.kind) { job.phase = 'Clearing VRAM'; await comfyFree(); }
    const need = CFG.needGB[job.kind] ?? 6;
    const toPause = [];
    for (const n of PAUSE_ORDER) { if (need <= budgetGB(toPause)) break; if (LIVE.includes(svc[n].state)) toPause.push(n); }
    if (toPause.length) {
      job.phase = 'Freeing VRAM'; job.paused = toPause; job.pausedChat = toPause.includes('kobold');
      log(`GPU autopilot: ${job.kind} needs ~${need} GB, ~${budgetGB().toFixed(1)} GB free. Pausing ${toPause.map(n => svc[n].name).join(' + ')}.`);
      for (const n of toPause) await stop(n, job.id);
      await comfyFree();
    }
    job.phase = 'Queued in ComfyUI';
    const r = await req(CFG.comfy.port, '/prompt', { method: 'POST', body: { prompt: job.workflow, client_id: 'nightdeck' }, timeout: 30000 });
    if (!r.json?.prompt_id) throw new Error((r.json?.error?.message || 'ComfyUI rejected the job') + (r.json?.node_errors ? ': ' + JSON.stringify(r.json.node_errors).slice(0, 300) : ''));
    job.promptId = r.json.prompt_id; job.state = 'running'; job.sentAt = Date.now(); let lostChecks = 0;
    try { job.logStart = fs.statSync(path.join(LOGS, 'comfy.log')).size; } catch (e) { job.logStart = 0; }
    const nodes = job.workflow;
    while (true) {
      await sleep(1000);
      if (job.cancel) { await req(CFG.comfy.port, '/interrupt', { method: 'POST', body: {} }).catch(() => {}); throw new Error('Cancelled'); }
      if (held(job)) { await req(CFG.comfy.port, '/interrupt', { method: 'POST', body: {} }).catch(() => {}); throw Object.assign(new Error('paused'), { requeue: true }); }
      if (progress.prompt !== job.promptId) {           // no websocket progress: read ComfyUI's own log
        try {
          const f = path.join(LOGS, 'comfy.log'), size = fs.statSync(f).size, from = Math.max(job.logStart || 0, size - 4096);
          const fd = fs.openSync(f, 'r'), buf = Buffer.alloc(Math.max(0, size - from));
          fs.readSync(fd, buf, 0, buf.length, from); fs.closeSync(fd);
          const m = [...buf.toString().matchAll(/(\d+)\/(\d+) \[/g)].pop();
          if (m) { job.step = +m[1]; job.steps = +m[2]; job.phase = +m[1] >= +m[2] ? 'Decoding & saving' : 'Generating'; }
          else if (job.phase === 'Queued in ComfyUI') job.phase = 'Loading models';
        } catch (e) {}
      }
      if (progress.prompt === job.promptId) {
        const ct = nodes[progress.node]?.class_type;
        job.phase = NODE_PHASE[ct] || 'Working';
        if (ct === 'KSampler') { job.step = progress.value; job.steps = progress.max; }
      }
      const h = await req(CFG.comfy.port, '/history/' + job.promptId, { timeout: 8000 }).catch(() => null);
      const e = h?.json?.[job.promptId];
      if (!e) {
        if (svc.comfy.state === 'crashed') throw new Error('ComfyUI crashed during the job (out of memory?). It is restarting; try again.');
        if ((svc.comfy.since || 0) > job.sentAt) throw new Error('ComfyUI restarted during the job; try again.');
        if (++lostChecks % 15 === 0) {   // every ~15 s: make sure ComfyUI still knows about this job
          const q = await req(CFG.comfy.port, '/queue', { timeout: 8000 }).catch(() => null);
          const all = [...(q?.json?.queue_running || []), ...(q?.json?.queue_pending || [])];
          if (q?.json && !all.some(x => x[1] === job.promptId)) {
            const h2 = await req(CFG.comfy.port, '/history/' + job.promptId, { timeout: 8000 }).catch(() => null);
            if (!h2?.json?.[job.promptId]) throw new Error('ComfyUI lost the job (it was probably restarted); try again.');
          }
        }
        continue;
      }
      if (e.status?.status_str === 'error') {
        const m = e.status.messages?.find(x => x[0] === 'execution_error')?.[1];
        throw new Error('Generation failed: ' + (m?.exception_message || 'unknown error').slice(0, 300));
      }
      const files = [];
      for (const o of Object.values(e.outputs || {})) for (const k of ['images', 'gifs', 'videos', 'video']) for (const f of (o[k] || [])) if (f.filename) files.push(f);
      job.outputs = files.map(f => ({ kind: /\.(mp4|webm|mov)$/i.test(f.filename) ? 'vid' : 'img',
        url: `/comfy/view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder || '')}&type=${f.type || 'output'}` }));
      job.state = 'done'; job.phase = 'Done';
      break;
    }
  } catch (e) {
    if (e.requeue) { job.requeue = true; job.state = 'queued'; job.phase = 'Paused'; job.step = 0; delete job.promptId; queue.unshift(job); log(`Job ${job.id} paused (whole queue): back in line`); }
    else { job.state = 'error'; job.error = e.message; job.phase = 'Failed'; log(`Job ${job.id} failed: ${e.message}`); }
  } finally {
    if (job.requeue) { job.requeue = false; lastKind = job.kind; return; }
    job.finishedAt = Date.now(); lastKind = job.kind;
    if (job.state !== 'cancelled') doneAdd({ kind: job.kind, label: job.storyRoom ? `${job.title || 'Story'}: ${job.label || 'picture'}` : (job.label || (job.kind === 'video' ? 'Your video' : 'Your picture')), ok: job.state === 'done', error: job.error || null, outputs: job.outputs || [], story: job.story || null, where: job.where || null });
    if (job.kind === 'video') await comfyFree();      // give the VRAM back for chat + pictures
  }
}
async function worker() {
  if (workerBusy) return; workerBusy = true;
  try {
    while (queue.length) {
      queue.forEach(j => { if (j.state === 'queued') j.phase = held(j) ? 'Paused (whole queue)' : 'Waiting in queue'; });
      const i = queue.findIndex(j => !held(j));
      if (i < 0) { await sleep(1500); continue; }   // everything left is paused: wait for Resume or for something you ask for
      const job = queue.splice(i, 1)[0];
      if (QP.silent && (job.storyRoom || job.bg)) { lowPriority(true); job.phase = '🌙 Silent mode: waiting a moment'; await silentGap(); }   // silent: one picture, then a breather
      await runJob(job);
      if (QP.silent && (job.storyRoom || job.bg)) await comfyFree();   // and give the VRAM back between pictures
      if (QP.on && QP.freeChat) continue;   // paused to free the GPU: do not bring the chat model back
      // resume paused services unless the next job will need them paused again
      const next = queue[0];
      const nextNeed = next ? (CFG.needGB[next.kind] ?? 6) : 0;
      let freed = false;
      for (const n of [...PAUSE_ORDER].reverse()) {
        if (svc[n].state !== 'paused') continue;
        if (next && nextNeed > CFG.gpuVramGB - CFG.reserveGB - VRAM_OF[n]()) continue;
        if (!freed && job.kind !== 'video') { await comfyFree(); freed = true; }   // the picture model must leave VRAM or the chat model spills into slow shared memory
        if (n === 'kobold') await vramMakeRoom(VRAM_OF.kobold(), 'the chat model', true);
        log(`GPU autopilot: ${job.kind} finished, resuming ${svc[n].name}`);
        ensure(n, 'resume after ' + job.kind);
      }
    }
  } finally { workerBusy = false; }
}
// ----- finished work stays listed (✓ Done) until you clear it: what it was, the result, where it belongs -----
const DONE_FILE = () => path.join(ROOT, 'data', 'done.json');
let DONE = []; try { DONE = JSON.parse(fs.readFileSync(DONE_FILE(), 'utf8')); } catch (e) {}
let doneT = 0; const doneSave = () => { clearTimeout(doneT); doneT = setTimeout(() => { try { fs.writeFileSync(DONE_FILE(), JSON.stringify(DONE.slice(0, 200))); } catch (e) {} }, 800); };
function doneAdd(x) { DONE.unshift({ id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: Date.now(), ...x }); DONE = DONE.slice(0, 200); doneSave(); }
function addJob(kind, workflow, opt = {}) {
  const job = { where: opt.where || null, label: opt.label || null, bg: !!opt.bg, id: 'j' + (++jobSeq) + '_' + Date.now().toString(36), kind, workflow, state: 'queued', phase: 'Waiting in queue', createdAt: Date.now(), step: 0, steps: 0 };
  jobs.set(job.id, job); queue.push(job); worker();
  for (const [id, j] of jobs) if (j.finishedAt && Date.now() - j.finishedAt > 3600e3) jobs.delete(id);
  return job;
}
const publicJob = (j) => j && ({ id: j.id, kind: j.kind, state: j.state, phase: j.phase, step: j.step, steps: j.steps, outputs: j.outputs, error: j.error,
  pausedChat: !!j.pausedChat, paused: j.paused || [], storyRoom: !!j.storyRoom, story: j.story || null, title: j.title || null, label: j.label || null, elapsed: Math.round(((j.finishedAt || Date.now()) - (j.startedAt || j.createdAt)) / 1000), position: queue.indexOf(j) + 1 });

// ---------------- voices: engines ----------------
const ENGINES = {
  qwen06: { label: 'Qwen3-TTS 0.6B · your designed voices (Asian + Western)', model: 'qwen3-tts-0.6b-q8_0.gguf', tokenizer: true, clone: true, vramGB: 1.8 },
  kokoro: { label: 'Kokoro · instant · Western voices only', model: 'Kokoro_no_espeak_Q4.gguf', tokenizer: false, clone: false, vramGB: 0.5 },
  qwen17: { label: 'Qwen3-TTS 1.7B · more natural, your designed voices (GPU)', model: 'Qwen3-TTS-12Hz-1.7B-Base-q8_0.gguf', tokenizer: true, clone: true, gpu: true, vramGB: 3.2 },
  chatterbox: { label: 'Chatterbox Turbo · most realistic, laughs and sighs, your designed voices (GPU)', py: 'chatterbox', clone: true, vramGB: 3.5 },
};
const CB_OVERLAY = path.join(ROOT, 'tts-gpu', 'chatterbox'), CB_WEIGHTS = 'E:\\OII\\models\\hf\\chatterbox-turbo';
const engine = () => ENGINES[CFG.tts.engine] || ENGINES.qwen06;
const HF_DIR = 'E:\\OII\\models\\hf';
const OVERLAY = path.join(ROOT, 'tts-gpu', 'site');
const hfDir = (e) => path.join(HF_DIR, e.hf.split('/')[1]);
function engineInstalled(e) {
  if (e.py === 'chatterbox') return fs.existsSync(path.join(CB_OVERLAY, '.installed2')) && fs.existsSync(path.join(CB_OVERLAY, '.weights'));
  if (e.py) return fs.existsSync(path.join(OVERLAY, '.installed')) && fs.existsSync(path.join(hfDir(e), '.complete'));
  return fs.existsSync(path.join(CFG.tts.dir, e.model)) && (!e.tokenizer || fs.existsSync(path.join(CFG.tts.dir, CFG.tts.tokenizer)));
}
function saveCfgPatch(patch) {
  let cur = {}; try { cur = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8')); } catch (e) {}
  fs.writeFileSync(CFG_FILE, JSON.stringify(deepMerge(cur, patch), null, 2)); deepMerge(CFG, patch);
}
const KOKORO_INFO = {
  af_heart: ['Western', 'Heart', 'Warm, natural American woman. The best-quality Kokoro voice.'],
  af_bella: ['Western', 'Bella', 'Rich, warm, slightly husky American woman. Sultry when slowed down.'],
  af_nicole: ['Western', 'Nicole', 'Soft, breathy, whispery American woman. ASMR-like and intimate.'],
  af_sky: ['Western', 'Sky', 'Light, airy young American woman.'],
  af_sarah: ['Western', 'Sarah', 'Smooth, calm American woman.'],
  af_nova: ['Western', 'Nova', 'Bright, confident American woman.'],
  af_aoede: ['Western', 'Aoede', 'Clear, gentle American woman.'],
  af_kore: ['Western', 'Kore', 'Even, mature American woman.'],
  bf_emma: ['Western', 'Emma', 'Elegant British woman, soft and refined.'],
  bf_isabella: ['Western', 'Isabella', 'Warm British woman.'],
  bf_alice: ['Western', 'Alice', 'Crisp British woman.'], bf_lily: ['Western', 'Lily', 'Young, light British woman.'],
  jf_alpha: ['Asian · Japanese', 'Alpha', 'Japanese woman; English with a Japanese accent.'],
  jf_nezumi: ['Asian · Japanese', 'Nezumi', 'Soft, cute Japanese woman; accented English.'],
  jf_tebukuro: ['Asian · Japanese', 'Tebukuro', 'Gentle Japanese woman; accented English.'],
  jf_gongitsune: ['Asian · Japanese', 'Gongitsune', 'Storyteller-style Japanese woman; accented English.'],
  zf_xiaoxiao: ['Asian · Chinese', 'Xiaoxiao', 'Chinese woman; English with a Chinese accent.'],
  zf_xiaoni: ['Asian · Chinese', 'Xiaoni', 'Soft Chinese woman; accented English.'],
  zf_xiaoyi: ['Asian · Chinese', 'Xiaoyi', 'Clear Chinese woman; accented English.'],
  zf_xiaobei: ['Asian · Chinese', 'Xiaobei', 'Northern-accent Chinese woman; accented English.'],
};
let kokoroVoices = null;
async function loadKokoroVoices() {
  try { const r = await req(CFG.tts.port, '/api/extra/speakers_list', { timeout: 4000 }); if (Array.isArray(r.json)) kokoroVoices = r.json; } catch (e) {}
}

// ---------------- voices: install + design ----------------
const VOICE_LINE = "Mm... there you are. I was starting to think you'd forgotten about me. Come closer, sit with me for a while, and tell me everything about your day.";
const DEFAULT_VOICES = [
  { id: 'sakura', name: 'Sakura', group: 'Asian · young', desc: 'A young Japanese woman in her early twenties with a sweet, soft, slightly breathy voice. Playful and teasing, she speaks English with a light, charming Japanese accent, smiling as she talks.' },
  { id: 'hana', name: 'Hana', group: 'Asian · young', desc: 'A shy, gentle Japanese woman in her twenties with a soft, quiet, airy voice. She speaks English slowly and tenderly with a slight Japanese accent, a little bashful and affectionate.' },
  { id: 'mei', name: 'Mei', group: 'Asian · young', desc: 'A bright, flirty young Chinese woman in her twenties with a cute, lively, melodic voice. She speaks English with a light Chinese accent, giggly and mischievous.' },
  { id: 'yuna', name: 'Yuna', group: 'Asian · young', desc: 'A Korean woman in her mid-twenties with a warm, airy, intimate voice, speaking close and softly like a whisper. Light Korean accent in English, sweet and seductive.' },
  { id: 'rei', name: 'Rei', group: 'Asian · mature', desc: 'A mature Japanese woman in her thirties with a low, smooth, velvety voice. Slow, confident and sultry, an elegant older-sister type who teases with calm amusement. Subtle Japanese accent in English.' },
  { id: 'lan', name: 'Lan', group: 'Asian · mature', desc: 'A mature Chinese woman in her thirties with a rich, silky, alluring voice. Elegant, composed and seductive, speaking English slowly with a refined light Chinese accent.' },
  { id: 'kira', name: 'Kira', group: 'Asian · mature', desc: 'A confident Japanese woman in her late twenties with a husky, smoky voice. Bold, dominant and teasing, a little rough around the edges, speaking English with a slight Japanese accent.' },
  { id: 'scarlett', name: 'Scarlett', group: 'Western', desc: 'An American woman in her late twenties with a low, husky, smoky voice. Sultry, slow and confident, with a playful seductive warmth.' },
  { id: 'isabella', name: 'Isabella', group: 'Western', desc: 'A British woman in her thirties with an elegant, soft, refined voice. Calm, intimate and seductive, speaking quietly with a gentle smile.' },
  { id: 'luna', name: 'Luna', group: 'Western', desc: 'A young American woman in her early twenties with a soft, breathy, whispery voice, like ASMR. Sweet, playful and flirty, speaking close to the microphone.' },
];
const VOICES_JSON = path.join(ROOT, 'voices.json');
function voiceCatalog() {
  let list = DEFAULT_VOICES;
  try { if (fs.existsSync(VOICES_JSON)) list = JSON.parse(fs.readFileSync(VOICES_JSON, 'utf8')); else fs.writeFileSync(VOICES_JSON, JSON.stringify(DEFAULT_VOICES, null, 2)); } catch (e) {}
  return list.map(v => ({ ...v, ready: fs.existsSync(path.join(VOICES, v.id + '.wav')) }));
}
let lastBench = null;
const setup = { state: 'idle', phase: '', progress: 0, error: null, log: [] };
const setupLog = (t) => { setup.phase = t; setup.log.push(t); if (setup.log.length > 50) setup.log.shift(); log('Voices: ' + t); };

const https = require('https');
function download(url, dest, onProgress, redirects = 0) {
  return new Promise((ok, bad) => {
    const tmp = dest + '.part';
    const start = fs.existsSync(tmp) ? fs.statSync(tmp).size : 0;
    const r = https.get(url, { headers: { 'User-Agent': 'NIGHTDECK', ...(start ? { Range: `bytes=${start}-` } : {}) } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); if (redirects > 8) return bad(new Error('too many redirects')); return ok(download(new URL(res.headers.location, url).toString(), dest, onProgress, redirects + 1)); }
      if (res.statusCode === 416) { res.resume(); fs.renameSync(tmp, dest); return ok(); }
      if (![200, 206].includes(res.statusCode)) { res.resume(); return bad(new Error(`HTTP ${res.statusCode} for ${path.basename(dest)}`)); }
      const append = res.statusCode === 206;
      const total = +(res.headers['content-length'] || 0) + (append ? start : 0);
      let got = append ? start : 0;
      const out = fs.createWriteStream(tmp, { flags: append ? 'a' : 'w' });
      res.on('data', c => { got += c.length; if (total) onProgress(got / total, got, total); });
      res.pipe(out);
      out.on('finish', () => { fs.renameSync(tmp, dest); ok(); });
      res.on('error', bad); out.on('error', bad);
    });
    r.on('error', bad);
  });
}

// ---------- image styles (extra SDXL checkpoints) ----------
const CKPT_DIR = SHARED + '\\models\\checkpoints';
const ILL_NEG = 'worst quality, low quality, bad quality, lowres, bad anatomy, bad hands, extra fingers, missing fingers, fused fingers, extra digits, deformed, disfigured, bad proportions, jpeg artifacts, signature, watermark, username, text, error, blurry, cropped, child, loli, shota, aged down';
const STYLES = [
  { id: 'anime', fx: { detail: true, negemb: true, vaefix: true }, fxNote: 'anime-tuned negatives and the Illustrious detailer suit it', guide: 'Animagine XL 4.0 (official guide): tags only, natural sentences work poorly. Order: 1girl/1boy, character name, series, rating (safe or sensitive), then everything else; the quality tags go LAST: masterpiece, high score, great score, absurdres. Score tags (high score, great score) beat plain quality tags. Year tags (year 2024) steer the era of the style. Recommended negative: lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, cropped, worst quality, low quality, low score, bad score, average score, signature, watermark, username, blurry. Euler a, CFG 5, 28 steps, 832x1216 / 1216x832 / 1024x1024.', name: 'Anime', model: 'Animagine XL 4.0', desc: 'Clean, polished modern 2D anime.', file: 'animagine-xl-4.0-opt.safetensors', builtin: true,
    cfg: 5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 1 },
  { id: '3d', fx: { detail: true, negemb: true, vaefix: true }, fxNote: 'the detailer adds texture to the 3D render', guide: 'Nova 3DCG XL (Illustrious, by Crody): 3D game-render anime. Recommended prompt shape: masterpiece, best quality, amazing quality, 4k, very aesthetic, high resolution, ultra-detailed, absurdres, newest, 3D, rendered, {subject tags}, depth of field, volumetric lighting. Negative: score_4, score_5, jpeg artifacts, username, watermark, signature, normal quality, worst quality, large head, low quality, text, error, missing fingers, extra digits, fewer digits, bad eye. Euler a, CFG 3-5, 20-30 steps.', name: '3D anime', model: 'Nova 3DCG XL (Illustrious)', desc: 'Glossy 3D-render anime look, like a game cutscene.', file: 'nova3DCGXL_illustriousV10.safetensors', gb: 6.94,
    url: 'https://huggingface.co/wsj1995/Checkpoint/resolve/main/715287/1567745/nova3DCGXL_illustriousV10.safetensors',
    cfg: 4, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 2,
    pos: 'masterpiece, best quality, amazing quality, 4k, very aesthetic, high resolution, ultra-detailed, absurdres, newest, 3D, rendered, depth of field, volumetric lighting, beautiful detailed eyes, adult',
    neg: ILL_NEG + ', 2d, flat color, sketch, monochrome, score_4, score_5, normal quality, large head, bad eye' },
  { id: 'wai', fx: { detail: true, negemb: true, vaefix: true }, fxNote: 'standard Illustrious recipe', guide: 'WAI-NSFW Illustrious: Illustrious tag prompting. Start with masterpiece, best quality, amazing quality; then subject count, character, clothing and actions, background and lighting. Rating tags: general, sensitive, nsfw, explicit. Negative: bad quality, worst quality, worst detail, sketch, censor. Euler a, CFG 5-7, clip skip 2. Strongest model here for explicit scenes; very literal: every tag shows up.', name: 'Anime NSFW+', model: 'WAI-NSFW Illustrious v7', desc: 'Vivid 2D anime, the strongest model here for explicit scenes.', file: 'WAI-NSFW-illustrious-SDXL_v7.safetensors', gb: 6.94,
    url: 'https://huggingface.co/Nonene/XLBaseModels/resolve/main/WAI-NSFW-illustrious-SDXL_7.0.safetensors.safetensors',
    cfg: 6, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 2,
    pos: 'masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest, detailed eyes, detailed skin, cinematic lighting, adult',
    neg: ILL_NEG + ', worst detail, sketch, censored' },
  { id: 'nova', fx: { detail: true, negemb: true, vaefix: true }, fxNote: 'standard Illustrious recipe', guide: 'Nova Anime XL (Illustrious, by Crody): Danbooru tags; quality tags masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest. Vivid, high-contrast colors; likes lighting tags (rim light, cinematic lighting). Negative: very displeasing, worst quality, bad quality, sketch, jpeg artifacts, signature, watermark, username, conjoined, bad ai-generated. Euler a, CFG about 4.5, 28 steps, clip skip 2.', name: 'Vivid anime', model: 'Nova Anime XL (Illustrious)', desc: 'Bright, high-contrast modern anime; great for gacha cards and key art. Sister model of the 3D style.', file: 'NovaAnimeXL.safetensors', gb: 6.94,
    url: 'https://huggingface.co/Crody/NovaSpace/resolve/main/NovaAnimeXL.safetensors',
    cfg: 4.5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 2,
    pos: 'masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest, vibrant colors, detailed eyes, adult',
    neg: ILL_NEG + ', very displeasing, sketch, conjoined, bad ai-generated' },
  { id: 'noob', fx: { detail: true, negemb: true, vaefix: true, detailW: 0.4 }, fxNote: 'NoobAI already draws a lot of detail, so the detailer is lighter', guide: 'NoobAI-XL 1.1 (official guide): Danbooru tags in this order: 1girl/1boy, character, series, artists, special tags, general tags. Start with the quality prefix: masterpiece, best quality, newest, absurdres, highres (very awa = the top 5% aesthetic score). Period tags: newest/recent are good, old/early go in the negative. Knows the most Danbooru tags of any model here (outfits, poses, lighting, series styles), so precise tags work. Official negative: worst quality, old, early, low quality, lowres, signature, username, logo, bad hands, mutated hands, mammal, anthro, furry, ambiguous form, feral, semi-anthro. Euler a, CFG 5-6, 25-30 steps, about 1024x1024 total area.', name: 'Anime (wide knowledge)', model: 'NoobAI-XL 1.1', desc: 'Knows the most anime styles, outfits and tags; the most faithful to detailed prompts.', file: 'NoobAI-XL-v1.1.safetensors', gb: 7.1,
    url: 'https://huggingface.co/Laxhar/noobai-XL-1.1/resolve/main/NoobAI-XL-v1.1.safetensors',
    cfg: 5.5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 2,
    pos: 'masterpiece, best quality, newest, absurdres, highres, very awa, detailed eyes, adult',
    neg: ILL_NEG + ', old, early, logo, mutated hands, mammal, anthro, furry, ambiguous form, feral, semi-anthro' },
  // ---- beyond anime (researched from each model's page; plain SDXL: clip skip 1, natural-language prompts work, no Danbooru quality tags needed) ----
  { id: 'semi', fx: { detail: true, negemb: true, vaefix: true }, fxNote: 'detail helps the realistic skin', guide: 'Yomama 2.5D (Illustrious): semi-realistic 2.5D. Danbooru tags still work (Illustrious family). Recommended prompt starts with: masterpiece, best quality, realistic. Recommended negative: bad hands, bad fingers, simple background, logo, signature, copyright text, teeth, extra digit. The more anime the tags, the less realistic; add realistic, photorealistic skin, detailed skin to push it. Euler a, CFG about 5, clip skip 2.',
    name: 'Semi-realistic 2.5D', model: 'Yomama 2.5D Illustrious v2.0', desc: 'Anime faces on realistic bodies, skin and light: the 2.5D gacha / game-CG look. Reads the same tags as the anime models.', file: 'yomama25DIllustrious_illustriousV20.safetensors', gb: 6.94,
    url: 'https://huggingface.co/LyliaEngine/yomama25DIllustrious_illustriousV20/resolve/main/yomama25DIllustrious_illustriousV20.safetensors',
    cfg: 5, steps: 28, sampler: 'euler_ancestral', scheduler: 'normal', clipSkip: 2,
    pos: 'masterpiece, best quality, realistic, detailed skin, detailed eyes, cinematic lighting, adult',
    neg: ILL_NEG + ', bad fingers, simple background, logo, copyright text, extra digit' },
  { id: 'real', fx: { detail: true, negemb: true, vaefix: true, detailW: 1 }, fxNote: 'Detail Tweaker XL at 1 plus negativeXL_D is the usual photo recipe', guide: 'RealVisXL V5.0 (by SG161222): photorealism, best for portraits of people. Write natural descriptions and photography words (a woman, 25 years old, ..., RAW photo, 85mm, soft window light, shallow depth of field, film grain); Danbooru-only tags like 1girl work weakly, so describe her in plain words too. Rewards longer, specific prompts. Recommended negative: bad hands, bad anatomy, ugly, deformed, face asymmetry, eyes asymmetry, deformed eyes, deformed mouth; add illustration, 3d, 2d, painting, cartoon, anime, sketch to keep it photographic. Sampler DPM++ SDE Karras, 30+ steps; hires fix denoise 0.1-0.5.',
    name: 'Photorealistic', model: 'RealVisXL V5.0', desc: 'Real photos of people: natural skin, eyes and light. The best realism model for portraits.', file: 'RealVisXL_V5.0_fp16.safetensors', gb: 6.94,
    url: 'https://huggingface.co/SG161222/RealVisXL_V5.0/resolve/main/RealVisXL_V5.0_fp16.safetensors',
    cfg: 5, steps: 30, sampler: 'dpmpp_sde', scheduler: 'karras', clipSkip: 1, realism: true,
    pos: 'RAW photo, photorealistic, a beautiful adult woman, natural skin texture, detailed eyes, soft natural light, 85mm, shallow depth of field, high detail',
    neg: 'bad hands, bad anatomy, ugly, deformed, face asymmetry, eyes asymmetry, deformed eyes, deformed mouth, illustration, 3d, 2d, painting, cartoon, anime, sketch, worst quality, low quality, watermark, text, child, teen, young, loli' },
  { id: 'jugg', fx: { detail: true, negemb: false, vaefix: true, detailW: 0.8 }, fxNote: 'its makers advise starting with no negative, so no negative embedding', guide: 'Juggernaut XL v9 (RunDiffusion Photo v2): cinematic all-round photorealism (portraits, full body, editorial, scenery). Natural-language prompts with lighting and camera words (cinematic still, golden hour, rim light, 35mm). Start with no negative and add only what you do not want; CFG 3-7, lower = more realistic. DPM++ 2M Karras, 30-40 steps, 832x1216 / 1216x832.',
    name: 'Cinematic photo', model: 'Juggernaut XL v9', desc: 'Cinematic, editorial photo look: dramatic light, full-body and scenes. The all-round realism model.', file: 'Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors', gb: 7.11,
    url: 'https://huggingface.co/RunDiffusion/Juggernaut-XL-v9/resolve/main/Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors',
    cfg: 4.5, steps: 32, sampler: 'dpmpp_2m', scheduler: 'karras', clipSkip: 1, realism: true,
    pos: 'cinematic still, photorealistic, a beautiful adult woman, detailed skin, dramatic lighting, high detail',
    neg: 'cartoon, anime, illustration, painting, 3d render, deformed, bad hands, worst quality, low quality, watermark, text, child, teen, young, loli' },
  { id: 'toon3d', fx: { detail: false, negemb: true, vaefix: true }, fxNote: 'the detail LoRA makes the soft cartoon look gritty, so it stays off', guide: 'DynaVision XL: stylized 3D animation look (Pixar / DreamWorks / Disney-like CG). Prefers simple prompts and lets the model build the scene; describe the character and the scene in plain words, add 3d render, pixar style, cute, expressive. No refiner. Works with normal SDXL settings (DPM++ 2M Karras or Euler a, 25-30 steps, CFG about 6).',
    name: '3D cartoon (Pixar-like)', model: 'DynaVision XL', desc: 'Stylized 3D animated-movie look: big expressive eyes, soft CG lighting, like Pixar / DreamWorks.', file: 'dynavisionXL_v1.safetensors', gb: 6.94,
    url: 'https://huggingface.co/Serbas/nodyra-dynavision-xl/resolve/main/dynavisionXL_v1.safetensors',
    cfg: 6, steps: 28, sampler: 'dpmpp_2m', scheduler: 'karras', clipSkip: 1, realism: true,
    pos: '3d render, stylized 3d animation, pixar style, expressive face, soft global illumination, high detail, adult woman',
    neg: 'photo, photorealistic, anime, 2d, sketch, deformed, bad hands, worst quality, low quality, watermark, text, child, loli' },
  { id: 'paint', fx: { detail: false, negemb: false, vaefix: true }, fxNote: 'a turbo model with CFG 2: negatives barely work and it is already fast', guide: 'DreamShaper XL Turbo v2.1 (by Lykon): painterly fantasy and illustration, concept art, semi-real portraits. Natural-language, comma-separated descriptive phrases (subject, style, lighting, detail: intricate, elegant, sharp focus, soft lighting, vibrant colors). Turbo model: few steps and LOW CFG: DPM++ SDE Karras, 6-8 steps, CFG about 2.',
    name: 'Painterly fantasy', model: 'DreamShaper XL Turbo v2.1', desc: 'Painterly fantasy art and concept art, semi-real; very fast (8 steps).', file: 'DreamShaperXL_Turbo_v2_1.safetensors', gb: 6.94,
    url: 'https://huggingface.co/Lykon/dreamshaper-xl-v2-turbo/resolve/main/DreamShaperXL_Turbo_v2_1.safetensors',
    cfg: 2, steps: 8, hiresSteps: 5, sampler: 'dpmpp_sde', scheduler: 'karras', clipSkip: 1, realism: true,
    pos: 'fantasy digital painting, intricate, elegant, sharp focus, soft lighting, vibrant colors, adult woman',
    neg: 'deformed, bad hands, worst quality, low quality, watermark, text, child, loli' },
];
const styleDl = {};   // id -> {state, progress, gotGB, error}
function diskFreeGB(dir) {
  return new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-Command', `(Get-PSDrive ${dir[0]}).Free`], { windowsHide: true, timeout: 15e3 }, (e, out) => ok(e ? null : +(+String(out).trim() / 1e9).toFixed(1))));
}
async function styleList() {
  return { freeGB: await diskFreeGB(CKPT_DIR), styles: STYLES.map(st => ({ ...st, installed: !!st.builtin || fs.existsSync(path.join(CKPT_DIR, st.file)), dl: styleDl[st.id] || null })) };
}
async function installStyle(id) {
  const st = STYLES.find(x => x.id === id);
  if (!st || !st.url) throw new Error('unknown style');
  if (fs.existsSync(path.join(CKPT_DIR, st.file))) return;
  if (styleDl[id]?.state === 'downloading') return;
  const free = await diskFreeGB(CKPT_DIR);
  if (free != null && free < st.gb + 2) throw new Error(`Not enough disk space on drive ${CKPT_DIR[0]}: (${free} GB free, needs ${st.gb + 2} GB)`);
  const d = styleDl[id] = { state: 'downloading', progress: 0, gotGB: 0, error: null };
  log(`Image style: downloading ${st.model} (${st.gb} GB)`);
  let last = 0;
  download(st.url, path.join(CKPT_DIR, st.file), (f, got) => { d.progress = f; d.gotGB = +(got / 1e9).toFixed(2); if (Date.now() - last > 30e3) { last = Date.now(); log(`Image style ${st.id}: ${(f * 100).toFixed(0)}%`); } })
    .then(() => { d.state = 'done'; d.progress = 1; log(`Image style ready: ${st.model}`); })
    .catch(e => { d.state = 'error'; d.error = e.message; log(`Image style ${st.id} failed: ${e.message}`); });
}
function postBinary(port, p, body, timeout = 300e3) {
  return new Promise((ok, bad) => {
    const data = Buffer.from(JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout, headers: { 'content-type': 'application/json', 'content-length': data.length } }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => ok({ status: res.statusCode, type: res.headers['content-type'] || '', buf: Buffer.concat(parts) }));
    });
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', bad); r.write(data); r.end();
  });
}
async function designVoices(ids) {
  const cat = voiceCatalog().filter(v => !v.ready || (ids && ids.includes(v.id)));
  if (!cat.length) return;
  const t = CFG.tts;
  while (workerBusy) { setupLog('Waiting for the current image/video job to finish…'); await sleep(3000); }
  setupLog(`Designing ${cat.length} voice(s)…`);
  await stop('tts'); svc.tts.mode = 'design';
  try {
    if (!(await ensure('tts', 'voice design'))) throw new Error('Voice design model failed to start. See logs\\tts.log');
    let i = 0;
    for (const v of cat) {
      setup.progress = i++ / cat.length; setupLog(`Designing ${v.name} (${i}/${cat.length})…`);
      let ok = false, lastErr = '';
      for (const voice of ['instruct', undefined]) {
        const body = { input: `[${v.desc}] ${v.line || VOICE_LINE}`, language: 'en', nocache: true }; if (voice) body.voice = voice;
        const r = await postBinary(t.port, '/api/extra/tts', body).catch(e => ({ status: 0, buf: Buffer.from(e.message) }));
        if (r.status === 200 && r.buf.length > 20000 && r.buf.slice(0, 4).toString() === 'RIFF') { fs.writeFileSync(path.join(VOICES, v.id + '.wav'), r.buf); ok = true; break; }
        lastErr = `HTTP ${r.status} ${r.buf.slice(0, 200).toString()}`;
      }
      if (!ok) setupLog(`Could not design ${v.name}: ${lastErr}`);
    }
    setup.progress = 1;
  } finally {
    await stop('tts'); svc.tts.mode = 'speak';
    setupLog('Starting the voice engine with your voices…');
    ensure('tts', 'after voice design');
  }
}
function run(cmd, args, opts = {}) {
  return new Promise((ok, bad) => {
    const out = fs.openSync(path.join(LOGS, 'tts-install.log'), 'a');
    fs.writeSync(out, `\n> ${cmd} ${args.join(' ')}\n`);
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', out, out], ...opts });
    p.on('exit', c => c === 0 ? ok() : bad(new Error(`${path.basename(cmd)} failed (code ${c}). See logs\\tts-install.log`)));
    p.on('error', bad);
  });
}
function getJson(url) {
  return new Promise((ok, bad) => https.get(url, { headers: { 'User-Agent': 'NIGHTDECK' } }, res => {
    if ([301, 302, 307, 308].includes(res.statusCode)) { res.resume(); return ok(getJson(new URL(res.headers.location, url).toString())); }
    const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts))); } catch (e) { bad(e); } });
  }).on('error', bad));
}
async function installGpuEngine(e) {
  const py = (Array.isArray(CFG.comfy.python) ? CFG.comfy.python : [CFG.comfy.python]).find(p => fs.existsSync(p));
  if (!py) throw new Error('ComfyUI GPU environment not found');
  if (!fs.existsSync(path.join(OVERLAY, '.installed'))) {
    const base = path.join(COMFY_DIR, 'standalone-env', 'python.exe');   // has pip + truststore (uses the Windows certificate store)
    setupLog('Resolving GPU voice packages…');
    const work = path.join(ROOT, 'tts-gpu'); fs.mkdirSync(OVERLAY, { recursive: true });
    const report = path.join(work, 'report.json'); try { fs.unlinkSync(report); } catch (x) {}
    await run(base, ['-m', 'pip', 'install', '--dry-run', '--ignore-installed', '--quiet', '--disable-pip-version-check', '--report', report, 'qwen-tts==0.1.1']);
    const pins = JSON.parse(fs.readFileSync(report, 'utf8')).install.map(x => `${x.metadata.name}==${x.metadata.version}`);
    // reuse everything ComfyUI already has (above all its ROCm PyTorch); only add what's missing or must be pinned
    const norm = (n) => n.toLowerCase().replace(/[-_.]+/g, '-');
    const have = new Set();
    for (const sp of [path.join(path.dirname(path.dirname(py)), 'Lib', 'site-packages'), path.join(COMFY_DIR, 'standalone-env', 'Lib', 'site-packages')])
      if (fs.existsSync(sp)) for (const d of fs.readdirSync(sp)) if (d.endsWith('.dist-info')) have.add(norm(d.replace(/-[^-]+\.dist-info$/, '')));
    const MUST = new Set(['qwen-tts', 'transformers', 'accelerate', 'tokenizers', 'huggingface-hub']);
    const SKIP = /^(torch|torchaudio|torchvision|triton|nvidia-.*|gradio|gradio-client)$/;
    const want = pins.filter(l => { const n = norm(l.split('==')[0]); return !SKIP.test(n) && (MUST.has(n) || !have.has(n)); });
    fs.writeFileSync(path.join(work, 'req.overlay.txt'), want.join('\n'));
    setupLog(`Installing ${want.length} GPU voice packages (ComfyUI's PyTorch is reused)…`);
    await run(base, ['-m', 'pip', 'install', '--target', OVERLAY, '--no-deps', '--upgrade', '--quiet', '--disable-pip-version-check', '-r', path.join(work, 'req.overlay.txt')]);
    fs.writeFileSync(path.join(OVERLAY, '.installed'), new Date().toISOString());
  }
  const dir = hfDir(e);
  if (!fs.existsSync(path.join(dir, '.complete'))) {
    const info = await getJson(`https://huggingface.co/api/models/${e.hf}`);
    const files = (info.siblings || []).map(x => x.rfilename).filter(f => !/^\.|README|\.md$/i.test(f));
    let i = 0;
    for (const f of files) {
      const dest = path.join(dir, ...f.split('/')); fs.mkdirSync(path.dirname(dest), { recursive: true }); i++;
      if (fs.existsSync(dest)) continue;
      let last = 0;
      await download(`https://huggingface.co/${e.hf}/resolve/main/${f}`, dest, (p, got, total) => { setup.progress = p; if (Date.now() - last > 1000) { last = Date.now(); setup.phase = `Downloading ${e.hf.split('/')[1]} (${i}/${files.length}) ${f}: ${(got / GB).toFixed(2)} / ${(total / GB).toFixed(2)} GB`; } });
    }
    fs.writeFileSync(path.join(dir, '.complete'), new Date().toISOString());
  }
}
const cbEnv = () => ({ PYTHONPATH: CB_OVERLAY, HF_HOME: path.join(HF_DIR, 'cache'), HF_HUB_DISABLE_SYMLINKS_WARNING: '1', HIP_VISIBLE_DEVICES: '1', CUDA_VISIBLE_DEVICES: '1', TEMP: path.join(ROOT, 'tmp'), TMP: path.join(ROOT, 'tmp') });
// Chatterbox Turbo on ComfyUI's own ROCm PyTorch: its packages go into an overlay folder (nothing in ComfyUI changes), weights to E:
async function installChatterbox() {
  const py = (Array.isArray(CFG.comfy.python) ? CFG.comfy.python : [CFG.comfy.python]).find(p => fs.existsSync(p));
  if (!py) throw new Error('ComfyUI GPU environment not found');
  const base = path.join(COMFY_DIR, 'standalone-env', 'python.exe');
  fs.mkdirSync(CB_OVERLAY, { recursive: true }); fs.mkdirSync(path.join(ROOT, 'tmp'), { recursive: true });
  const pipIn = (pk) => run(base, ['-m', 'pip', 'install', '--target', CB_OVERLAY, '--no-deps', '--upgrade', '--quiet', '--disable-pip-version-check', ...pk]);
  if (!fs.existsSync(path.join(CB_OVERLAY, '.installed2'))) {
    setupLog('Installing Chatterbox (ComfyUI\'s AMD PyTorch is reused)…');
    // pinned like chatterbox wants, minus torch/numpy (ComfyUI's stay)
    await pipIn(['chatterbox-tts', 'transformers==4.46.3', 'tokenizers==0.20.3', 'diffusers==0.29.0', 'conformer==0.3.2', 'resemble-perth', 's3tokenizer', 'librosa', 'pyloudnorm', 'omegaconf', 'antlr4-python3-runtime==4.9.3', 'einops', 'onnx', 'huggingface-hub>=0.23.2,<1.0']);
    const MOD = { librosa: 'librosa', soundfile: 'soundfile', audioread: 'audioread', soxr: 'soxr', lazy_loader: 'lazy_loader', numba: 'numba', llvmlite: 'llvmlite', pooch: 'pooch', decorator: 'decorator', msgpack: 'msgpack',
      joblib: 'joblib', sklearn: 'scikit-learn', scipy: 'scipy', future: 'future', perth: 'resemble-perth', s3tokenizer: 's3tokenizer', conformer: 'conformer', diffusers: 'diffusers==0.29.0', omegaconf: 'omegaconf', yaml: 'pyyaml',
      onnx: 'onnx', einops: 'einops', pyloudnorm: 'pyloudnorm', regex: 'regex', importlib_metadata: 'importlib_metadata', zipp: 'zipp', safetensors: 'safetensors', huggingface_hub: 'huggingface_hub', tqdm: 'tqdm', spacy_pkuseg: 'spacy-pkuseg', pykakasi: 'pykakasi', jaconv: 'jaconv' };
    for (let i = 0; i < 20; i++) {   // import it; add whatever module is still missing; repeat
      const out = await new Promise(ok => execFile(py, ['-c', 'import chatterbox.tts_turbo; from perth.perth_net.perth_net_implicit.perth_watermarker import PerthImplicitWatermarker'], { env: { ...process.env, ...cbEnv() }, windowsHide: true, timeout: 180e3 }, (e, so, se) => ok(e ? String(se || e.message) : '')));
      if (!out) break;
      const need = out.match(/([A-Za-z0-9_.-]+(?:[<>=!~]=?[^\s,]+)(?:,[<>=!~]=?[^\s,]+)*) is required for a normal functioning/);   // a pinned version clashes with ComfyUI's: pin it in the overlay
      if (need) { setupLog(`Pinning ${need[1]}`); await pipIn([need[1]]); continue; }
      const m = out.match(/No module named '([\w.]+)'/); if (!m) throw new Error('Chatterbox does not load: ' + out.trim().split('\n').slice(-2).join(' ').slice(0, 300));
      const mod = m[1].split('.')[0]; setupLog(`Adding missing package: ${mod}`); await pipIn([MOD[mod] || mod]);
    }
    fs.writeFileSync(path.join(CB_OVERLAY, '.installed2'), new Date().toISOString());
  }
  if (!fs.existsSync(path.join(CB_OVERLAY, '.weights'))) {
    setupLog('Downloading the Chatterbox Turbo weights (about 1-2 GB, to E:)…'); setup.phase = 'Downloading Chatterbox Turbo weights…';
    // a plain folder, not the Hugging Face cache: the cache needs symlinks, which Windows only allows in Developer Mode
    await run(py, ['-c', `from huggingface_hub import snapshot_download as s; s('ResembleAI/chatterbox-turbo', local_dir=r'${CB_WEIGHTS}', allow_patterns=['*.safetensors', '*.json', '*.txt', '*.pt', '*.model']); print('ok')`], { env: { ...process.env, ...cbEnv() } });
    fs.writeFileSync(path.join(CB_OVERLAY, '.weights'), new Date().toISOString());
  }
}
async function installVoices({ redesign = null } = {}) {
  if (setup.state === 'running') return;
  setup.state = 'running'; setup.error = null; setup.log = [];
  try {
    const t = CFG.tts; fs.mkdirSync(t.dir, { recursive: true });
    const wantDesign = engine().clone && (voiceCatalog().some(v => !v.ready) || redesign);
    if (engine().py === 'chatterbox') await installChatterbox(); else if (engine().py) await installGpuEngine(engine());
    const files = [...new Set([...(engine().py ? [] : [engine().model]), ...((wantDesign || engine().tokenizer) ? [t.tokenizer] : []), ...(wantDesign ? [t.designModel] : [])])];
    for (const f of files) {
      const dest = path.join(t.dir, f);
      if (fs.existsSync(dest)) continue;
      const parked = path.join(path.resolve(ROOT, '..'), '_to_delete', f);   // the v20 clean-up parked it: bring it back instead of downloading
      if (fs.existsSync(parked)) { setupLog(`Restoring ${f} from _to_delete…`); try { fs.renameSync(parked, dest); continue; } catch (e) { setupLog('Could not move it back: ' + e.message); } }
      setupLog(`Downloading ${f}…`);
      let last = 0;
      await download(t.baseUrl + f, dest, (p, got, total) => { setup.progress = p; if (Date.now() - last > 1000) { last = Date.now(); setup.phase = `Downloading ${f}: ${(got / GB).toFixed(2)} / ${(total / GB).toFixed(2)} GB`; } });
    }
    if (wantDesign) await designVoices(redesign);
    else { await stop('tts'); setupLog('Starting the voice engine…'); await ensure('tts', 'engine switch'); }
    if (CFG.tts.engine === 'kokoro') await loadKokoroVoices();
    setup.state = 'done'; setupLog('Voices ready');
  } catch (e) { setup.state = 'error'; setup.error = e.message; setupLog('Error: ' + e.message); }
}

// ---------------- character cards ----------------
const COVERS = path.join(CHARS, 'covers'); fs.mkdirSync(COVERS, { recursive: true });
function pngChunks(buf) {
  if (buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('not a PNG');
  const out = []; let i = 8;
  while (i < buf.length) { const n = buf.readUInt32BE(i), type = buf.slice(i + 4, i + 8).toString('latin1'); out.push({ type, raw: buf.slice(i, i + 12 + n) }); i += 12 + n; if (type === 'IEND') break; }
  return out;
}
const zlib = require('zlib');
function crc32(b) { return zlib.crc32 ? zlib.crc32(b) >>> 0 : (() => { let c, crc = 0xffffffff; for (let n = 0; n < b.length; n++) { c = (crc ^ b[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; })(); }
function textChunk(key, val) {
  const data = Buffer.concat([Buffer.from(key, 'latin1'), Buffer.from([0]), Buffer.from(val, 'latin1')]);
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write('tEXt', 4, 'latin1');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from('tEXt', 'latin1'), data])), 0);
  return Buffer.concat([head, data, crc]);
}
function embedCard(png, data) {
  const b64v2 = Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data }), 'utf8').toString('base64');
  const b64v3 = Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data }), 'utf8').toString('base64');
  const chunks = pngChunks(png).filter(c => !['tEXt', 'iTXt', 'zTXt'].includes(c.type));
  const iend = chunks.pop();
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), ...chunks.map(c => c.raw), textChunk('chara', b64v2), textChunk('ccv3', b64v3), iend.raw]);
}
try { fs.rmSync(path.join(ROOT, 'data', 'itemimg'), { recursive: true, force: true }); } catch (e) {}   // the old online item photos (replaced by clean item icons)
// ----- 🧹 cleanup: what takes disk space and can go -----
function dirSize(dir, filter = () => true, depth = 6) { let n = 0, files = 0; try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name);
  if (e.isDirectory()) { if (depth > 0) { const r = dirSize(f, filter, depth - 1); n += r.n; files += r.files; } } else if (filter(e.name, f)) { try { n += fs.statSync(f).size; files++; } catch (x) {} } } } catch (e) {} return { n, files }; }
function usedPictures() {   // every picture name any chat, story, world, phone, Glimmer post, gallery or card still points to
  const used = new Set(), grab = (t) => { for (const m of String(t).matchAll(/filename=([^&"'\\\s)]+)/g)) used.add(decodeURIComponent(m[1])); };
  const walk = (d, depth = 5) => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (depth > 0 && !/trash|import_tmp/.test(e.name)) walk(f, depth - 1); } else if (/\.(json|jsonl|txt)$/i.test(e.name)) { try { grab(fs.readFileSync(f, 'utf8')); } catch (x) {} } } } catch (e) {} };
  walk(path.join(ROOT, 'data')); walk(CHARS, 3);
  return used;
}
const CLEAN_DIRS = () => ({ out: path.join(SHARED, 'output', 'nighthub'), input: path.join(SHARED, 'input'), trash: path.join(ROOT, 'data', 'trash'), tmp: IMPORT_TMP, logs: LOGS, parked: 'E:\\OII\\_to_delete' });
async function cleanupScan() {
  const D = CLEAN_DIRS(), used = usedPictures();
  const orphan = dirSize(D.out, (name) => /\.(png|jpe?g|webp|mp4|webm)$/i.test(name) && !used.has(name));
  const ups = dirSize(D.input, (name) => /^(nighthub_|fix_|cut_|story_|face_|\d+_)/i.test(name) || /^nighthub/i.test(name));
  const items = [
    { id: 'orphans', name: 'Pictures and videos nothing uses any more', desc: 'Made by NIGHTDECK, but no chat, story, phone text, Glimmer post, card or gallery points to them (old redos, failed tries, deleted chats).', ...orphan },
    { id: 'uploads', name: 'Temporary uploads to ComfyUI', desc: 'Copies of pictures sent to ComfyUI as face, pose or style references and for enhance / fix. Made again when needed.', ...ups },
    { id: 'trash', name: 'Trash folder', desc: 'Deleted characters, stories, worlds, pictures and expressions (data\\trash). Clearing it is permanent.', ...dirSize(D.trash) },
    { id: 'tmp', name: 'Card import leftovers', desc: 'Pictures downloaded while importing cards.', ...dirSize(D.tmp) },
    { id: 'logs', name: 'Old logs', desc: 'Log files of the AI services (only the old rotated ones; the current logs stay).', ...dirSize(D.logs, (name) => /\.(old|\d+)\.log$|\.log\.\d+$/i.test(name)) },
    { id: 'parked', name: 'Parked old models (_to_delete)', desc: 'Model files NIGHTDECK moved aside during earlier cleanups (E:\\OII\\_to_delete). Nothing uses them.', ...dirSize(D.parked) },
  ];
  const free = await diskFreeGB(ROOT).catch(() => null);
  return { items, freeGB: free, total: items.reduce((a, x) => a + x.n, 0) };
}
// every picture / video that exists and is used somewhere, with whose it is: for the Gallery tab
function allPictures() {
  const out = new Map(), add = (name, sub, char, place) => { if (!name || out.has(name)) return; const f = path.join(SHARED, 'output', safe(sub || ''), safe(name)); let t = 0; try { t = fs.statSync(f).mtimeMs; } catch (e) { return; }
    out.set(name, { url: `/comfy/view?filename=${encodeURIComponent(name)}&subfolder=${encodeURIComponent(sub || '')}&type=output`, kind: /\.(mp4|webm|mov)$/i.test(name) ? 'vid' : 'img', t, char: char || null, place }); };
  const scan = (text, char, place) => { for (const m of String(text).matchAll(/filename=([^&"'\\\s)]+)&(?:amp;)?subfolder=([^&"'\\\s)]*)/g)) add(decodeURIComponent(m[1]), decodeURIComponent(m[2]), char, place); };
  try { for (const d of fs.readdirSync(CHATS)) { const dir = path.join(CHATS, d); try { for (const f of fs.readdirSync(dir)) scan(fs.readFileSync(path.join(dir, f), 'utf8'), d, 'chat'); } catch (e) {} } } catch (e) {}
  try { const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'phone.json'), 'utf8')); for (const [c, t] of Object.entries(P.threads || {})) scan(JSON.stringify(t), c, 'phone'); } catch (e) {}
  try { const G = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'kv_social.json'), 'utf8')); for (const p of G.posts || []) scan(JSON.stringify(p), p.by === 'me' ? null : p.by, 'glimmer'); } catch (e) {}
  try { const SD = path.join(ROOT, 'data', 'stories'); for (const f of fs.readdirSync(SD)) if (/\.json$/.test(f)) { try { const st = JSON.parse(fs.readFileSync(path.join(SD, f), 'utf8')); for (const c of st.bible?.cast || []) if (c.file) scan(JSON.stringify([c.portrait, c.body, c.sprite]), c.file, 'story'); scan(JSON.stringify(st.assets || {}), null, 'story'); } catch (e) {} } } catch (e) {}
  try { for (const f of fs.readdirSync(path.join(ROOT, 'data'))) if (/\.json$/i.test(f) && !/phone|done/.test(f)) scan(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'), null, 'other'); } catch (e) {}
  return [...out.values()].sort((a, b) => b.t - a.t).slice(0, 2000);
}
function rmQuiet(f) { try { fs.rmSync(f, { recursive: true, force: true }); return true; } catch (e) { return false; } }
async function cleanupRun(ids) {
  const D = CLEAN_DIRS(), before = await cleanupScan(); let freed = 0;
  const each = (dir, filter, depth = 6) => { try { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (depth > 0) each(f, filter, depth - 1); } else if (filter(e.name)) { try { const n = fs.statSync(f).size; fs.unlinkSync(f); freed += n; } catch (x) {} } } } catch (e) {} };
  if (ids.includes('orphans')) { const used = usedPictures(); each(D.out, (name) => /\.(png|jpe?g|webp|mp4|webm)$/i.test(name) && !used.has(name)); }
  if (ids.includes('uploads')) each(D.input, (name) => /^(nighthub_|fix_|cut_|story_|face_|\d+_)/i.test(name) || /^nighthub/i.test(name));
  for (const [id, dir] of [['trash', D.trash], ['tmp', D.tmp], ['parked', D.parked]]) if (ids.includes(id)) { freed += before.items.find(x => x.id === id)?.n || 0; for (const e of (() => { try { return fs.readdirSync(dir); } catch (x) { return []; } })()) rmQuiet(path.join(dir, e)); }
  if (ids.includes('logs')) each(D.logs, (name) => /\.(old|\d+)\.log$|\.log\.\d+$/i.test(name));
  log(`Cleanup: ${ids.join(', ')} · freed ${(freed / 1e9).toFixed(2)} GB`);
  return { freed, ...(await cleanupScan()) };
}
async function fetchLocal(url) {   // /comfy/view?... or /characters/... -> Buffer
  if (url.startsWith('/import/tmp/')) return fs.readFileSync(path.join(IMPORT_TMP, safe(decodeURIComponent(url.slice(12)))));
  if (url.startsWith('/characters/covers/')) return fs.readFileSync(path.join(COVERS, safe(decodeURIComponent(url.slice(19)))));
  if (url.startsWith('/characters/')) return fs.readFileSync(path.join(CHARS, safe(decodeURIComponent(url.slice(12)))));
  if (url.startsWith('/comfy/view?')) {   // straight from disk when we can (ComfyUI may be stopped)
    const q = new URLSearchParams(url.split('?')[1]), type = q.get('type') || 'output', sub = String(q.get('subfolder') || '').split(/[\\/]/).filter(x => x && x !== '..' && x !== '.').join(path.sep);
    const f = path.join(SHARED, type, sub, path.basename(q.get('filename') || '')); if (['output', 'input', 'temp'].includes(type) && fs.existsSync(f)) return fs.readFileSync(f);
  }
  if (url.startsWith('/comfy/')) {
    return new Promise((ok, bad) => http.get({ host: '127.0.0.1', port: CFG.comfy.port, path: url.slice(6) }, res => { const p = []; res.on('data', c => p.push(c)); res.on('end', () => res.statusCode === 200 ? ok(Buffer.concat(p)) : bad(new Error('image not found'))); }).on('error', bad));
  }
  throw new Error('unsupported image url');
}

// ---------- import cards from the web (chub.ai and friends) or a file: read only, the client decides what it becomes ----------
const IMPORT_TMP = path.join(ROOT, 'data', 'import_tmp');
function cardFromPng(buf) {
  const t = {}; for (const c of pngChunks(buf)) if (c.type === 'tEXt') { const d = c.raw.slice(8, c.raw.length - 4), z = d.indexOf(0); t[d.slice(0, z).toString('latin1')] = d.slice(z + 1).toString('latin1'); }
  const raw = t.ccv3 || t.chara; if (!raw) return null;
  const j = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')); return j.data || j;
}
function keepImportImage(buf) {
  fs.mkdirSync(IMPORT_TMP, { recursive: true });
  for (const f of fs.readdirSync(IMPORT_TMP)) try { if (Date.now() - fs.statSync(path.join(IMPORT_TMP, f)).mtimeMs > 864e5) fs.unlinkSync(path.join(IMPORT_TMP, f)); } catch (e) {}
  const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.png'; fs.writeFileSync(path.join(IMPORT_TMP, id), buf); return '/import/tmp/' + id;
}
async function webBuf(url) { const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 NIGHTDECK' }, redirect: 'follow' }); if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
const isPng = (b) => b.slice(0, 8).toString('hex') === '89504e470d0a1a0a';
async function importFromUrl(url) {
  const u = new URL(url.trim());
  const chub = /(^|\.)(chub\.ai|characterhub\.org)$/i.test(u.hostname) && u.pathname.match(/^\/(characters|lorebooks)\/([^/]+\/[^/?#]+)/);
  if (chub) {
    const kind = chub[1], full = decodeURIComponent(chub[2]);
    const meta = await fetch(`https://api.chub.ai/api/${kind}/${full}?full=true`, { headers: { 'User-Agent': 'Mozilla/5.0 NIGHTDECK' } }).then(r => r.ok ? r.json() : null).catch(() => null);
    const node = meta?.node || meta || {}, def = node.definition || {};
    let card = null, image = null;
    if (kind === 'characters') {   // the card PNG carries the full V2 data; the API definition is the fallback
      for (const src of [`https://avatars.charhub.io/avatars/${full}/chara_card_v2.png`, node.max_res_url, node.avatar_url].filter(Boolean)) {
        try { const b = await webBuf(src); if (!isPng(b)) continue; const c = cardFromPng(b); image ||= b; if (c) { card = c; image = b; break; } } catch (e) {}
      }
    } else if (node.avatar_url) try { image = await webBuf(node.avatar_url); } catch (e) {}
    if (!card && (def.personality || def.description || def.embedded_lorebook || node.name)) card = {
      name: def.name || node.name, description: def.personality || def.description || '', personality: def.tavern_personality || '', scenario: def.scenario || '', first_mes: def.first_message || '',
      mes_example: def.example_dialogs || '', alternate_greetings: def.alternate_greetings || [], system_prompt: def.system_prompt || '', post_history_instructions: def.post_history_instructions || '',
      character_book: def.embedded_lorebook || null, tags: node.topics || [], creator: (full.split('/')[0] || ''), creator_notes: node.tagline || '' };
    if (!card) throw new Error('Chub did not give the card. The page may be private or removed: download the PNG there and import the file.');
    return { card, image: image && isPng(image) ? keepImportImage(image) : null, meta: { source: 'chub', url: `https://chub.ai/${kind}/${full}`, kind, tags: node.topics || card.tags || [], tagline: node.tagline || '', creator: full.split('/')[0] } };
  }
  const b = await webBuf(u.href);   // a direct link to a .png or .json card
  if (isPng(b)) { const card = cardFromPng(b); if (!card) throw new Error('That picture has no character data inside'); return { card, image: keepImportImage(b), meta: { source: u.hostname, url: u.href, tags: card.tags || [] } }; }
  try { const j = JSON.parse(b.toString('utf8')); const card = j.data || j; if (!card.name) throw 0; return { card, image: null, meta: { source: u.hostname, url: u.href, tags: card.tags || [] } }; }
  catch (e) { throw new Error(`${u.hostname} is not supported yet. Download the card there (PNG or JSON) and import the file instead.`); }
}

// ---------- sound effects: a CC0 game sound pack (Kenney) downloaded once into public/sfx, plus your own files per effect ----------
const SFX_DIR = path.join(PUB, 'sfx');
const SFX_SRC = { ui: 'Calinou/kenney-interface-sounds/master/addons/kenney_interface_sounds/', rpg: 'Boyquotes/kenney-rpg-audio-for-godot/main/addons/kenney rpg audio/',
  imp: 'Boyquotes/kenney-impact-sounds-for-godot/main/addons/kenney impact sounds/', dig: 'Boyquotes/kenney-digital-audio-for-godot/main/addons/kenney digital audio/' };
const SFX_MAP = {
  success: ['ui:confirmation_001.wav', 'ui:confirmation_002.wav'], crit: ['dig:power_up_7.ogg'], fail: ['ui:error_004.wav', 'ui:error_006.wav'], fumble: ['ui:glitch_002.wav'],
  item: ['rpg:handle_coins.ogg', 'rpg:handle_coins_2.ogg'], level: ['dig:power_up_3.ogg'], quest: ['rpg:book_open.ogg'], battle: ['rpg:draw_knife_2.ogg', 'rpg:draw_knife_3.ogg'],
  meet: ['ui:pluck_001.wav'], ko: ['imp:impact_punch_heavy_002.ogg', 'imp:impact_punch_heavy_003.ogg'], hit: ['imp:impact_punch_medium_000.ogg', 'imp:impact_punch_medium_001.ogg', 'imp:impact_punch_medium_002.ogg', 'imp:impact_punch_heavy_000.ogg'],
  skill: ['dig:phaser_up_3.ogg', 'dig:zap_two_tone.ogg'], dice: ['imp:impact_wood_light_000.ogg', 'imp:impact_wood_light_001.ogg', 'imp:impact_wood_light_002.ogg', 'imp:impact_wood_light_003.ogg'],
  ssr: ['dig:power_up_12.ogg'], text: ['ui:pluck_002.wav'], open: ['ui:open_001.wav'], close: ['ui:close_001.wav'], click: ['ui:click_002.wav'], gift: ['ui:maximize_006.wav'], date: ['ui:confirmation_004.wav'],
};
let sfxDl = null;
function sfxIndex() {
  const out = {}; let files = []; try { files = fs.readdirSync(SFX_DIR); } catch (e) {}
  let custom = []; try { custom = fs.readdirSync(path.join(SFX_DIR, 'custom')); } catch (e) {}
  for (const k of Object.keys(SFX_MAP)) {
    const mine = custom.filter(f => f.replace(/(_\d+)?\.(ogg|mp3|wav|m4a)$/i, '') === k).map(f => '/sfx/custom/' + encodeURIComponent(f));
    out[k] = { custom: mine, pack: files.filter(f => f.startsWith(k + '__')).map(f => '/sfx/' + encodeURIComponent(f)) };
  }
  return { installed: files.some(f => f.includes('__')), dl: sfxDl, kinds: out };
}
async function sfxInstall() {
  fs.mkdirSync(SFX_DIR, { recursive: true }); const all = Object.entries(SFX_MAP).flatMap(([k, l]) => l.map((x, i) => [k, i, x])); sfxDl = { done: 0, total: all.length, failed: 0 };
  for (const [k, i, x] of all) {
    const [src, f] = x.split(':'), dest = path.join(SFX_DIR, `${k}__${i}${path.extname(f)}`);
    try { if (!fs.existsSync(dest)) { const b = await webBuf(`https://raw.githubusercontent.com/${SFX_SRC[src].split('/').slice(0, 3).join('/')}/${SFX_SRC[src].split('/').slice(3).map(encodeURIComponent).join('/')}${encodeURIComponent(f)}`); fs.writeFileSync(dest, b); } }
    catch (e) { sfxDl.failed++; log(`Sound ${x}: ${e.message}`); }
    sfxDl.done++;
  }
  log(`Sound pack: ${sfxDl.done - sfxDl.failed}/${sfxDl.total} sounds`); sfxDl = null;
}
async function saveCard(b) {
  const data = b.data || {};
  if (!data.name) throw new Error('The character needs a name');
  const age = +(data.extensions?.nightdeck?.age || 0);
  if (age && age < 18) throw new Error('Characters must be adults (18+)');
  const base = safe(b.file && b.overwrite ? b.file.replace(/\.(png|json)$/i, '') : data.name).replace(/\s+/g, '_') || 'character';
  let file = base + '.png', n = 2;
  if (!(b.file && b.overwrite)) while (fs.existsSync(path.join(CHARS, file))) file = `${base}_${n++}.png`;
  if (b.cover && !b.cover.startsWith('/characters/covers/')) {
    const cf = file.replace(/\.png$/, '') + '_cover.png';
    fs.writeFileSync(path.join(COVERS, cf), await fetchLocal(b.cover));
    data.extensions = { ...(data.extensions || {}), nightdeck: { ...(data.extensions?.nightdeck || {}), cover: '/characters/covers/' + encodeURIComponent(cf) } };
  } else if (b.cover) data.extensions = { ...(data.extensions || {}), nightdeck: { ...(data.extensions?.nightdeck || {}), cover: b.cover } };
  let png;
  if (b.avatar) png = await fetchLocal(b.avatar);
  else if (b.file && fs.existsSync(path.join(CHARS, safe(b.file))) && /\.png$/i.test(b.file)) png = fs.readFileSync(path.join(CHARS, safe(b.file)));
  if (!png) { const jf = file.replace(/\.png$/, '.json'); fs.writeFileSync(path.join(CHARS, jf), JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data }, null, 2)); return jf; }
  fs.writeFileSync(path.join(CHARS, file), embedCard(png, data));
  if (b.file && b.overwrite && safe(b.file) !== file) try { fs.unlinkSync(path.join(CHARS, safe(b.file))); } catch (e) {}
  log(`Saved character ${data.name} → ${file}`);
  return file;
}

// ---------------- maintenance ----------------
function recycle(p) {
  return new Promise(ok => {
    const ps = `Add-Type -AssemblyName Microsoft.VisualBasic; $p='${p.replace(/'/g, "''")}'; if (Test-Path $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,'OnlyErrorDialogs','SendToRecycleBin') } elseif (Test-Path $p) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,'OnlyErrorDialogs','SendToRecycleBin') }`;
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 600e3 }, (err) => ok(err ? err.message : 'ok'));
  });
}
async function cleanup() {
  const result = [];
  const st = pidOnPort(8001); if (st) { killTree(st); result.push('stopped old SillyTavern server'); await sleep(1500); }
  for (const p of CFG.cleanup.recycle) if (fs.existsSync(p)) result.push(`${p} → Recycle Bin: ${await recycle(p)}`);
  fs.mkdirSync(CFG.cleanup.archiveTo, { recursive: true });
  for (const p of CFG.cleanup.archive) if (fs.existsSync(p)) { try { fs.renameSync(p, path.join(CFG.cleanup.archiveTo, path.basename(p))); result.push(`${path.basename(p)} → old-scripts`); } catch (e) { result.push(`${p}: ${e.message}`); } }
  log('Cleanup: ' + (result.join('; ') || 'nothing to do'));
  return result;
}

// ---------------- phone access (LAN) + PIN ----------------
const crypto = require('crypto');
if (!CFG.lanPin || !CFG.lanToken) saveCfgPatch({ lanPin: CFG.lanPin || String(crypto.randomInt(100000, 1000000)), lanToken: CFG.lanToken || crypto.randomBytes(24).toString('hex') });
const isLocal = (r) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(r.socket.remoteAddress);
const cookie = (r, k) => (r.headers.cookie || '').split(/;\s*/).map(x => x.split('=')).find(([a]) => a === k)?.[1];
const authed = (r) => isLocal(r) || cookie(r, 'nd_auth') === CFG.lanToken;
const OPEN_PATHS = /^\/(login\.html|api\/login|icons\/|manifest\.json$|favicon)/;
const loginTries = new Map();
function lanUrls() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal && !/^169\.254\./.test(a.address) && !/vEthernet|VirtualBox|VMware|WSL|Hyper-V/i.test(name)) out.push(`http://${a.address}:${CFG.port}`);
  return out;
}

// ---------------- chats: several per character ----------------
const chatDir = (file) => { const d = path.join(CHATS, safe(file)); fs.mkdirSync(d, { recursive: true }); return d; };
function migrateChat(file) {   // old single-chat file -> first chat in the character's folder
  const old = path.join(CHATS, safe(file) + '.json');
  if (!fs.existsSync(old)) return;
  try { const d = JSON.parse(fs.readFileSync(old, 'utf8')); const id = 'c' + Math.floor(fs.statSync(old).mtimeMs).toString(36);
    fs.writeFileSync(path.join(chatDir(file), id + '.json'), JSON.stringify({ id, title: '', created: fs.statSync(old).mtimeMs, updated: fs.statSync(old).mtimeMs, messages: d.messages || [] }));
    fs.renameSync(old, old + '.migrated'); } catch (e) { log('Chat migration failed: ' + e.message); }
}
function listChats(file) {
  migrateChat(file);
  return fs.readdirSync(chatDir(file)).filter(f => f.endsWith('.json')).map(f => {
    try { const d = JSON.parse(fs.readFileSync(path.join(chatDir(file), f), 'utf8')); const m = d.messages || [];
      const lastUser = [...m].reverse().find(x => x.role === 'user'); const last = m[m.length - 1];
      return { id: d.id || f.slice(0, -5), title: d.title || '', created: d.created, updated: d.updated || fs.statSync(path.join(chatDir(file), f)).mtimeMs, count: m.length,
        preview: String((lastUser || last)?.text || '').replace(/\*/g, '').slice(0, 90) };
    } catch (e) { return null; }
  }).filter(Boolean).sort((a, b) => b.updated - a.updated);
}


// ---------------- gallery (shared by PC and phone) ----------------
const GALLERY = path.join(ROOT, 'data', 'gallery.json');
const loadGallery = () => { try { return JSON.parse(fs.readFileSync(GALLERY, 'utf8')); } catch (e) { return []; } };
const saveGalleryFile = (g) => fs.writeFileSync(GALLERY, JSON.stringify(g));
const galKey = (url) => { try { const u = new URL(url, 'http://x'); return (u.searchParams.get('subfolder') || '') + '/' + (u.searchParams.get('filename') || url); } catch (e) { return url; } };
const GAL_DELETED = path.join(ROOT, 'data', 'gallery-deleted.json');
// deleted gallery pictures: key -> when. ComfyUI reuses file names once a picture moves to the trash, so a NEWER file with the same name is a new picture, not the deleted one
function loadDeleted() {
  let raw = []; try { raw = JSON.parse(fs.readFileSync(GAL_DELETED, 'utf8')); } catch (e) {}
  let t0 = 0; try { t0 = fs.statSync(GAL_DELETED).mtimeMs; } catch (e) {}
  const m = new Map(Array.isArray(raw) ? raw.map(k => [k, t0]) : Object.entries(raw));
  const fileOf = (k) => { const i = k.lastIndexOf('/'); return path.join(SHARED, 'output', k.slice(0, i), k.slice(i + 1)); };
  return { has(k) { const t = m.get(k); if (t == null) return false; try { if (fs.statSync(fileOf(k)).mtimeMs > t + 2000) return false; } catch (e) {} return true; },
    add(k) { m.set(k, Date.now()); }, toJSON() { return Object.fromEntries(m); }, get size() { return m.size; } };
}
function chatMedia() {   // every picture/video saved in any chat: [{kind,url,prompt,char,t}]
  const out = [];
  try {
    for (const c of fs.readdirSync(CHATS)) {
      const d = path.join(CHATS, c); if (!fs.statSync(d).isDirectory()) continue;
      for (const f of fs.readdirSync(d).filter(x => x.endsWith('.json'))) {
        try { const j = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); const t0 = j.updated || j.created || fs.statSync(path.join(d, f)).mtimeMs;
          (j.messages || []).forEach((m, i) => (m.media || []).forEach(x => { if (x?.url && (x.kind === 'img' || x.kind === 'vid')) out.push({ kind: x.kind, url: x.url, prompt: x.prompt || '', style: x.style || null, char: c, t: x.t || m.t || (t0 - (j.messages.length - i) * 1000) }); }));
        } catch (e) {}
      }
    }
  } catch (e) {}
  return out;
}
function chatMediaIndex() { const idx = {}; for (const x of chatMedia()) idx[galKey(x.url)] ??= x.char; return idx; }
function galleryList() {
  const g = loadGallery(); const deleted = loadDeleted(); const have = new Map(g.map(x => [galKey(x.url), x])); let changed = false;
  for (const x of chatMedia()) {
    const k = galKey(x.url), e = have.get(k);
    if (e) { if (!e.char) { e.char = x.char; changed = true; } continue; }
    if (deleted.has(k)) continue;
    const item = { id: 'g' + Math.random().toString(36).slice(2, 10), ...x }; g.push(item); have.set(k, item); changed = true;
  }
  if (changed) { g.sort((a, b) => b.t - a.t); saveGalleryFile(g); }
  return g;
}
function galleryAdd(items) {
  const g = loadGallery(); const have = new Set(g.map(x => galKey(x.url)));
  const add = items.filter(x => x && x.url && (x.kind === 'img' || x.kind === 'vid') && !have.has(galKey(x.url)))
    .map(x => ({ id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: x.kind, url: x.url, prompt: String(x.prompt || '').slice(0, 2000), style: x.style || null, char: x.char ?? null, t: x.t || Date.now() }));
  const out = [...add, ...g].sort((a, b) => b.t - a.t); saveGalleryFile(out); return add;
}
function trashComfyUrls(urls, tag) {   // move a deleted story's / world's pictures to the trash (not if a chat still shows them)
  const idx = chatMediaIndex(), dest = path.join(ROOT, 'data', 'trash', safe(tag)); let moved = 0;
  for (const url of new Set(urls)) {
    if (!/^\/comfy\/view\?/.test(url) || idx[galKey(url)]) continue;
    try { const u = new URL(url, 'http://x'); if ((u.searchParams.get('type') || 'output') !== 'output') continue;
      const f = path.join(SHARED, 'output', safe(u.searchParams.get('subfolder') || ''), safe(u.searchParams.get('filename') || ''));
      if (fs.existsSync(f)) { fs.mkdirSync(dest, { recursive: true }); fs.renameSync(f, path.join(dest, path.basename(f))); moved++; } } catch (e) {}
  }
  const g = loadGallery(), keep = g.filter(x => !urls.includes(x.url)); if (keep.length !== g.length) saveGalleryFile(keep);
  return moved;
}
function galleryDelete(ids) {
  const g = loadGallery(); const kill = new Set(ids); const del = g.filter(x => kill.has(x.id));
  const idx = chatMediaIndex(); const trash = path.join(ROOT, 'data', 'trash', 'gallery'); let moved = 0, kept = 0;
  for (const x of del) {
    if (idx[galKey(x.url)]) { kept++; continue; }   // still shown in a chat: keep the file
    try { const u = new URL(x.url, 'http://x'); const f = path.join(SHARED, 'output', safe(u.searchParams.get('subfolder') || ''), safe(u.searchParams.get('filename') || ''));
      if (fs.existsSync(f)) { fs.mkdirSync(trash, { recursive: true }); fs.renameSync(f, path.join(trash, path.basename(f))); moved++; } } catch (e) {}
  }
  saveGalleryFile(g.filter(x => !kill.has(x.id)));
  const dk = loadDeleted(); for (const x of del) dk.add(galKey(x.url)); fs.writeFileSync(GAL_DELETED, JSON.stringify(dk));
  return { removed: del.length, moved, kept };
}


// ---------------- backups: your data (chats, characters, worlds, settings) zipped locally ----------------
const BACKUP_DIR = path.resolve(ROOT, '..', 'backups');
const BACKUP_ITEMS = ['characters', 'voices', 'voices.json', 'nightdeck.config.json', 'data\\chats', 'data\\worlds', 'data\\meta', 'data\\uploads', 'data\\gallery.json', 'data\\gallery-deleted.json', 'data\\world.json'];
function listBackups() {
  try { return fs.readdirSync(BACKUP_DIR).filter(f => /^nightdeck-.*\.zip$/.test(f)).map(f => { const st = fs.statSync(path.join(BACKUP_DIR, f)); return { name: f, mb: +(st.size / 1e6).toFixed(1), t: st.mtimeMs }; }).sort((a, b) => b.t - a.t); } catch (e) { return []; }
}
let backupBusy = null;
function makeBackup(tag = 'auto') {
  if (backupBusy) return backupBusy;
  backupBusy = new Promise((ok, bad) => {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const d = new Date(), pad = (n) => String(n).padStart(2, '0');
    const name = `nightdeck-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}-${tag}.zip`;
    const items = BACKUP_ITEMS.map(x => path.join(ROOT, x)).filter(p => fs.existsSync(p)).map(p => `'${p.replace(/'/g, "''")}'`).join(',');
    const ps = `Set-Location '${ROOT}'; Compress-Archive -Path ${items} -DestinationPath '${path.join(BACKUP_DIR, name)}' -CompressionLevel Optimal -Force`;
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 600e3 }, (e) => {
      backupBusy = null;
      if (e) { log('Backup failed: ' + e.message); return bad(e); }
      const autos = listBackups().filter(b => b.name.endsWith('-auto.zip'));
      for (const b of autos.slice(10)) try { fs.unlinkSync(path.join(BACKUP_DIR, b.name)); } catch (x) {}   // keep the last 10 automatic ones
      log(`Backup saved: ${name}`); ok(name);
    });
  });
  return backupBusy;
}
function restoreBackup(name) {
  const f = path.join(BACKUP_DIR, path.basename(name));
  if (!fs.existsSync(f)) throw new Error('backup not found');
  return makeBackup('before-restore').then(() => new Promise((ok, bad) => {
    // the zip stores top-level names (characters, chats, …): put data\* items back under data
    const tmp = path.join(BACKUP_DIR, '_restore');
    const ps = `Remove-Item -Recurse -Force '${tmp}' -ErrorAction SilentlyContinue; Expand-Archive -Force '${f}' '${tmp}'; ` +
      `foreach ($i in Get-ChildItem '${tmp}') { $dest = if (@('chats','worlds','meta','uploads','gallery.json','gallery-deleted.json','world.json') -contains $i.Name) { Join-Path '${ROOT}\\data' $i.Name } else { Join-Path '${ROOT}' $i.Name }; ` +
      `if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }; Move-Item $i.FullName $dest }; Remove-Item -Recurse -Force '${tmp}'`;
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 600e3 }, (e) => { if (e) { log('Restore failed: ' + e.message); return bad(e); } log('Restored backup ' + name); ok(); });
  }));
}
setInterval(() => { const last = listBackups().find(b => b.name.endsWith('-auto.zip')); if (!last || Date.now() - last.t > 20 * 36e5) makeBackup('auto').catch(() => {}); }, 30 * 60e3);
setTimeout(() => { const last = listBackups().find(b => b.name.endsWith('-auto.zip')); if (!last || Date.now() - last.t > 20 * 36e5) makeBackup('auto').catch(() => {}); }, 60e3);
// ---------------- desktop shortcut ----------------
function makeDesktopShortcut() {
  return new Promise((ok) => {
    const bat = path.resolve(ROOT, '..', 'NIGHTDECK.bat'), ico = path.join(PUB, 'icons', 'nightdeck.ico');
    const q = (x) => x.replace(/'/g, "''");
    const ps = `$d=[Environment]::GetFolderPath('Desktop'); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'NIGHTDECK.lnk')); $s.TargetPath='${q(bat)}'; $s.WorkingDirectory='${q(path.dirname(bat))}'; $s.IconLocation='${q(ico)},0'; $s.WindowStyle=7; $s.Description='NIGHTDECK - your private AI deck'; $s.Save(); Write-Output (Join-Path $d 'NIGHTDECK.lnk')`;
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true }, (err, out) => { const r = err ? 'error: ' + err.message : String(out).trim(); log('Desktop shortcut: ' + r); ok(r); });
  });
}

// ---------------- web server ----------------
const MIME = { '.ico': 'image/x-icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml' };
const safe = (name) => path.basename(String(name || '')).replace(/[^\w.\- ]/g, '_');
const json = (res, code, obj) => { if (res.headersSent) return; res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const readBody = (r, limit = 30e6) => new Promise((ok, bad) => { const parts = []; let n = 0; r.on('data', c => { n += c.length; if (n > limit) { bad(new Error('too large')); r.destroy(); } else parts.push(c); }); r.on('end', () => ok(Buffer.concat(parts))); r.on('error', bad); });
function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(buf);
  });
}
async function proxy(r, res, n, prefix) {
  const s = svc[n];
  let ticket = null;
  // every text generation takes a ticket in the one queue. Yours (chat, texts, ⚡) jump to the top and run next, right after the step that is running now;
  // background work (she texts first, Glimmer) waits behind the stories unless you move it up. Nothing that is running gets cut off.
  const isGen = n === 'kobold' && r.method === 'POST' && /generate|completions/.test(r.url) && !/abort|check|tokencount/.test(r.url);
  let raw = null;
  if (isGen) { raw = await readBody(r); try { const b = JSON.parse(raw); if (b.nd_creative) raw = JSON.stringify(creativeBody(b)); } catch (e) {} }
  if (isGen) {
    const bg = !!r.headers['x-nd-bg'];
    ticket = { id: 'a' + (++LQ.seq), label: (() => { try { return decodeURIComponent(r.headers['x-nd-label'] || ''); } catch (e) { return ''; } })().slice(0, 80) || (bg ? 'Background AI work' : 'Your request'), fg: !bg, ahead: !bg, state: 'waiting', since: Date.now() };
    LQ.list.push(ticket); let gone = false; res.on('close', () => { if (!res.writableEnded) gone = true; });
    for (;;) {
      if (ticket.cancel || gone) { LQ.list = LQ.list.filter(x => x !== ticket); if (!gone) json(res, 409, { error: 'cancelled' }); return; }
      const waiting = LQ.list.filter(x => x.state === 'waiting').sort((a, b) => (b.fg - a.fg) || (b.ahead - a.ahead) || (a.since - b.since));
      const storyCall = !!STORY?.inCall?.();   // the writers' room step that is running finishes first
      if (!LQ.running && !storyCall && waiting[0] === ticket && (ticket.fg || (!QP.on && (ticket.ahead || !STORY?.running?.())))) break;
      await sleep(ticket.fg ? 250 : 1000);
    }
    ticket.state = 'running'; LQ.running = ticket; ticket.started = Date.now();
    let logged = false; const done = () => { if (LQ.running === ticket) LQ.running = null; LQ.list = LQ.list.filter(x => x !== ticket); if (!logged && bg) { logged = true; doneAdd({ kind: 'text', label: ticket.label, ok: true, outputs: [] }); } }; res.on('close', done); res.on('finish', done);
    if (!bg && STORY) STORY.userChatted();
    if (brainOverride) await storyBrain(false);   // chat and texts use the chat model
    if (s.state === 'paused' || !['running', 'external'].includes(s.state)) await ensure('kobold', bg ? 'queued AI work' : 'your request');
  }
  if (s.state === 'paused') return json(res, 503, { error: 'paused', service: n, message: 'Paused while a GPU job runs. Resumes automatically.' });
  if (!['running', 'external'].includes(s.state)) {
    const ok = await ensure(n, 'requested by the app');
    if (!ok) return json(res, 502, { error: 'offline', service: n, message: `${s.name} could not start. See logs\\${n}.log` });
  }
  const headers = { ...r.headers, host: `127.0.0.1:${portOf(n)}` }; delete headers.origin; delete headers.referer;
  if (raw != null) { headers['content-length'] = Buffer.byteLength(raw); delete headers['transfer-encoding']; }
  const up = http.request({ host: '127.0.0.1', port: portOf(n), path: r.url.slice(prefix.length) || '/', method: r.method, headers }, pr => { res.writeHead(pr.statusCode, pr.headers); pr.pipe(res); });
  up.on('error', e => json(res, 502, { error: 'offline', service: n, detail: e.message }));
  if (raw != null) up.end(raw); else r.pipe(up);
}

// one-time cleanup (v20): rarely used models/files are MOVED (not deleted) to E:\OII\_to_delete. Empty that folder yourself when happy.
setTimeout(() => {
  const flag = path.join(ROOT, 'data', '.cleanup20'); if (fs.existsSync(flag)) return;
  const up = path.resolve(ROOT, '..'), md = chatModelDir(), dest = path.join(up, '_to_delete');
  const items = [path.join(up, 'old-scripts'), path.join(up, 'cards'), path.join(md, 'tts', 'Qwen3-TTS-12Hz-1.7B-Base-q8_0.gguf'), path.join(md, 'hf', 'Qwen3-TTS-12Hz-1.7B-Base'), path.join(ROOT, 'tts-gpu'),
    ...(CFG.chatModel === 'fast' ? [] : [path.join(md, 'MN-12B-Mag-Mell-R1-Q4_K_M.gguf')])];
  for (const it of items) { try { if (!fs.existsSync(it)) continue; fs.mkdirSync(dest, { recursive: true }); fs.renameSync(it, path.join(dest, path.basename(it))); log(`Cleanup: moved ${it} to _to_delete`); } catch (e) { log(`Cleanup: ${it}: ${e.message}`); } }
  if (CFG.tts.engine && !['kokoro', 'qwen06'].includes(CFG.tts.engine)) saveCfgPatch({ tts: { engine: 'kokoro' } });
  if (CFG.chatModel === 'fast') saveCfgPatch({ chatModel: 'rocx' });
  fs.writeFileSync(flag, new Date().toISOString());
}, 3000);
// writers' room for stories (background job)
let STORY = null;
let ECON = null;
setTimeout(() => { try { ECON = require('./economy')({ ROOT, log, safe }); } catch (e) { log('Economy failed to load: ' + e.message); } }, 0);
// expressions, stickers and cut-outs are retired: move the old pictures to the trash folder once (her full body stays)
try { const ED = path.join(CHARS, 'expressions'), T = path.join(ROOT, 'data', 'trash', 'expressions'); let n = 0;
  if (fs.existsSync(ED)) for (const d of fs.readdirSync(ED)) { const dir = path.join(ED, d); if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) if (f !== 'body.png') { fs.mkdirSync(path.join(T, d), { recursive: true }); fs.renameSync(path.join(dir, f), path.join(T, d, f)); n++; }
    try { if (!fs.readdirSync(dir).length) fs.rmdirSync(dir); } catch (e) {} }
  if (n) log(`Moved ${n} old expression/sticker pictures to data/trash/expressions`);
} catch (e) { log('Expression cleanup: ' + e.message); }
setTimeout(() => { try { STORY = require('./storyroom')({ lqAhead, queuePaused: () => QP.on, silent: () => QP.silent, silentGap, trashUrls: (urls, tag) => trashComfyUrls(urls, tag), cardFromPng, ROOT, CFG, req, ensure, stop, svc, addJob, jobs, saveCard, fetchLocal, log, sleep, safe, CHARS, STYLES, storyBrain, brainIs, addonReady: (id) => { const a = ADDONS.find(x => x.id === id); return !!a && addonInstalled(a); } }); } catch (e) { log('Story room failed to load: ' + e.message); } }, 0);
const server = http.createServer(async (r, res) => {
  try {
    const u = new URL(r.url, 'http://127.0.0.1');
    const p = decodeURIComponent(u.pathname);
    if (p === '/api/login' && r.method === 'POST') {
      const ip = r.socket.remoteAddress, now = Date.now(), t = (loginTries.get(ip) || []).filter(x => now - x < 60e3);
      if (t.length >= 6) return json(res, 429, { error: 'Too many tries. Wait a minute.' });
      const b = JSON.parse(await readBody(r) || '{}');
      if (String(b.pin || '').trim() !== String(CFG.lanPin)) { t.push(now); loginTries.set(ip, t); return json(res, 401, { error: 'Wrong PIN' }); }
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': `nd_auth=${CFG.lanToken}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax` });
      return res.end('{"ok":true}');
    }
    if (!authed(r) && !OPEN_PATHS.test(p)) {
      if (p.startsWith('/api/') || /^\/(kobold|comfy|tts)\//.test(p)) return json(res, 401, { error: 'login required' });
      res.writeHead(302, { location: '/login.html' }); return res.end();
    }
    if (p === '/kobold' || p.startsWith('/kobold/')) return proxy(r, res, 'kobold', '/kobold');
    if (p === '/vision' || p.startsWith('/vision/')) { visionUsed = Date.now(); return proxy(r, res, 'vision', '/vision'); }
    if (p === '/api/upload' && r.method === 'POST') {
      const ext = (u.searchParams.get('ext') || 'png').replace(/\W/g, '').slice(0, 5) || 'png'; const dir = path.join(ROOT, 'data', 'uploads'); fs.mkdirSync(dir, { recursive: true });
      const f = Date.now().toString(36) + '.' + ext; fs.writeFileSync(path.join(dir, f), await readBody(r, 25e6)); return json(res, 200, { url: '/uploads/' + f });
    }
    if (p.startsWith('/uploads/')) return serveFile(res, path.join(ROOT, 'data', 'uploads', safe(p.slice(9))));
    if (p.startsWith('/api/meta/')) {   // per-character extras: routine, wardrobe…
      const f = path.join(ROOT, 'data', 'meta', safe(p.slice(10)) + '.json');
      if (r.method === 'GET') { try { return json(res, 200, JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { return json(res, 200, {}); } }
      if (r.method === 'PUT') { fs.mkdirSync(path.dirname(f), { recursive: true }); const b = JSON.parse(await readBody(r)); let d = {}; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {} fs.writeFileSync(f, JSON.stringify({ ...d, ...b })); return json(res, 200, { ok: true }); }
    }
    if (p.startsWith('/api/worlds/') && r.method === 'PUT' && !r.headers['x-nd-build']) { log('Refused a world save from an outdated NIGHTDECK window (reload it)'); return json(res, 409, { error: 'This NIGHTDECK window is outdated: reload the page.' }); }
    if (p.startsWith('/api/stories') && r.method === 'POST' && !r.headers['x-nd-build'] && (/^\/api\/stories\/?$/.test(p) || /\/start$/.test(p))) {   // an outdated window (e.g. one still running an old AFK) may not start stories
      log('Refused a story start from an outdated NIGHTDECK window (reload it)'); return json(res, 409, { error: 'This NIGHTDECK window is outdated: reload the page.' });
    }
    if (STORY && (p.startsWith('/api/stories') || p === '/api/storyroom') && await STORY.handle(p, r, res, { json, readBody, serveFile })) return;
    if (ECON && (p.startsWith('/api/jade') || p.startsWith('/api/battle') || p.startsWith('/api/inv') || p.startsWith('/api/storymem/')) && await ECON.handle(p, r, res, { json, readBody })) return;
    if (p === '/api/worlds' || p.startsWith('/api/worlds/')) {   // RPG worlds (lore, regions, factions, people)
      const dir = path.join(ROOT, 'data', 'worlds'); fs.mkdirSync(dir, { recursive: true });
      const id = safe(p.slice(12)).replace(/\.json$/, '');
      if (!id && r.method === 'GET') return json(res, 200, fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => { try { const w = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return { id: w.id, name: w.name, tagline: w.tagline, genre: w.genre, cover: w.cover || null, npcs: (w.npcs || []).length, regions: (w.regions || []).length, updated: w.updated }; } catch (e) { return null; } }).filter(Boolean).sort((a, b) => (b.updated || 0) - (a.updated || 0)));
      const f = path.join(dir, id + '.json');
      if (r.method === 'GET') return fs.existsSync(f) ? serveFile(res, f) : json(res, 404, { error: 'no such world' });
      if (r.method === 'PUT') { const b = JSON.parse(await readBody(r)); b.id = id; b.updated = Date.now(); fs.writeFileSync(f, JSON.stringify(b)); return json(res, 200, { ok: true, id }); }
      if (r.method === 'DELETE') { let pics = 0; if (fs.existsSync(f)) { const txt = fs.readFileSync(f, 'utf8'); pics = trashComfyUrls([...txt.matchAll(/\/comfy\/view\?[^"\\]+/g)].map(m => m[0]), 'world_' + id + '_pictures');
        const t = path.join(ROOT, 'data', 'trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(f, path.join(t, 'world_' + id + '.json')); }
        try { if (ECON?.dropScope) ECON.dropScope('world:' + id); } catch (e) {} return json(res, 200, { ok: true, pictures: pics }); }
    }
    if (p === '/api/world') {   // shared world: things characters may hear about
      const f = path.join(ROOT, 'data', 'world.json'); let w = []; try { w = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
      if (r.method === 'GET') return json(res, 200, w.slice(-60));
      if (r.method === 'POST') { const b = JSON.parse(await readBody(r)); if (b.text) { w.push({ char: safe(b.char || ''), text: String(b.text).slice(0, 200), t: Date.now() }); fs.writeFileSync(f, JSON.stringify(w.slice(-200))); } return json(res, 200, { ok: true }); }
    }

    if (p === '/comfy/view' && r.method === 'GET') {   // pictures straight from disk: they keep showing while ComfyUI is stopped to make room for the chat model
      const q = new URL(r.url, 'http://x').searchParams, type = q.get('type') || 'output';
      if (['output', 'input', 'temp'].includes(type)) {
        const name = path.basename(q.get('filename') || ''), sub = String(q.get('subfolder') || '').replace(/\\/g, '/').split('/').filter(x => x && x !== '..' && x !== '.').join(path.sep);
        const f = path.join(SHARED, type, sub, name), root = path.join(SHARED, type);
        if (name && f.startsWith(root) && fs.existsSync(f)) {
          const ext = path.extname(f).toLowerCase(), mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.webm': 'video/webm' }[ext] || 'application/octet-stream';
          const st = fs.statSync(f), range = r.headers.range && /^bytes=(\d*)-(\d*)$/.exec(r.headers.range);
          if (range && /^video/.test(mime)) { const a = range[1] ? +range[1] : 0, b = range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
            res.writeHead(206, { 'Content-Type': mime, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(f, { start: a, end: b }).pipe(res); }
          res.writeHead(200, { 'Content-Type': mime, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(f).pipe(res);
        }
      }
    }
    if (p === '/comfy' || p.startsWith('/comfy/')) return proxy(r, res, 'comfy', '/comfy');
    if (p === '/tts' || p.startsWith('/tts/')) { if (svc.tts.mode === 'design') return json(res, 503, { error: 'paused', service: 'tts', message: 'Designing voices…' }); return proxy(r, res, 'tts', '/tts'); }

    if (p === '/api/status') {
      let gpu = null;
      if (['running', 'external'].includes(svc.comfy.state)) { try { const d = (await req(CFG.comfy.port, '/system_stats', { timeout: 1500 })).json?.devices?.[0]; if (d) gpu = { name: d.name.replace(/^cuda:\d+\s*/, '').split(':')[0].trim(), free: d.vram_free / GB, total: d.vram_total / GB }; } catch (e) {} }
      const active = [...jobs.values()].filter(j => !j.finishedAt).sort((a, b) => a.createdAt - b.createdAt);
      let cFree = null; try { const st = fs.statfsSync('C:\\'); cFree = st.bavail * st.bsize; } catch (e) {}
      return json(res, 200, { lq: LQ.list.map(t => ({ id: t.id, label: t.label, ahead: t.ahead, fg: !!t.fg, state: t.state, since: t.since })), afkGhost: afkGhost(), queueSilent: QP.silent, queuePaused: QP.on ? { since: QP.since, freeChat: QP.freeChat } : null, afterQueue: afterQueueOn(), cFree, pcShutdownAt: pcShutdownAt > Date.now() ? pcShutdownAt : 0, chatModel: (typeof runningModel === 'function' ? runningModel() : activeChatModel())?.name || null, brain: brainOverride || null,
        services: Object.fromEntries(Object.entries(svc).map(([k, s]) => [k, { name: s.name, state: s.state, since: s.since }])),
        jobs: active.map(publicJob), gpu, ram: { free: os.freemem() / GB, total: os.totalmem() / GB }, budget: budgetGB(), events: events.slice(-12),
      });
    }
    if (p.startsWith('/api/lq/') && r.method === 'POST') {   // background AI work: run next / cancel
      const [, , , id, act] = p.split('/'), t = LQ.list.find(x => x.id === id); if (!t) return json(res, 404, { error: 'gone' });
      if (act === 'ahead') t.ahead = true; else if (act === 'cancel') t.cancel = true; return json(res, 200, { ok: true });
    }
    if (p.startsWith('/api/jobs/') && p.endsWith('/first') && r.method === 'POST') {   // a picture waiting in line goes next
      const j = jobs.get(p.split('/')[3]), i = j ? queue.indexOf(j) : -1; if (i > 0) { queue.splice(i, 1); queue.unshift(j); } return json(res, 200, { ok: i >= 0 });
    }
    if (p === '/api/queue/silent' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r) || '{}'); QP.silent = b.on ? { gap: Math.max(10, Math.min(600, +b.gap || 60)), vram: b.vram !== false, since: Date.now() } : null;
      lowPriority(!!b.on); log(b.on ? `🌙 Silent mode: background work runs slowly (${QP.silent.gap} s between steps, low priority)` : '🌙 Silent mode off');
      if (b.on) comfyFree(); return json(res, 200, { ok: true, silent: QP.silent });
    }
    if (p === '/api/queue/pause' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r) || '{}'); QP.on = !!b.on; QP.freeChat = !!(b.on && b.freeChat); QP.since = QP.on ? Date.now() : 0;
      log(QP.on ? `⏸ Whole queue paused${QP.freeChat ? ' (chat AI stopped too)' : ''}` : '▶ Queue resumed');
      if (QP.on) { (async () => { await sleep(2500); await comfyFree(); if (QP.freeChat) { for (const n of ['kobold', 'tts', 'vision']) if (LIVE.includes(svc[n].state) || svc[n].state === 'paused') await stop(n, 'queue paused').catch(() => {}); } })(); }
      else worker();
      return json(res, 200, { ok: true, paused: QP.on, freeChat: QP.freeChat });
    }
    if (p === '/api/done' && r.method === 'GET') return json(res, 200, { done: DONE });
    if (p === '/api/done' && r.method === 'DELETE') { const id = u.searchParams.get('id'); DONE = id ? DONE.filter(x => x.id !== id) : []; doneSave(); return json(res, 200, { ok: true, n: DONE.length }); }
    if (p === '/api/allpics' && r.method === 'GET') { const dk = loadDeleted(); galleryAdd(allPictures().filter(x => !dk.has(galKey(x.url)))); return json(res, 200, { items: galleryList() }); }   // found pictures join the gallery for real (with ids), so they can be deleted
    if (p === '/api/cleanup' && r.method === 'GET') return json(res, 200, await cleanupScan());
    if (p === '/api/cleanup' && r.method === 'POST') { const b = JSON.parse(await readBody(r)); return json(res, 200, await cleanupRun([].concat(b.ids || []))); }
    if (p === '/api/jobs' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r));
      if (!['image', 'imageface', 'video'].includes(b.kind) || !b.workflow) return json(res, 400, { error: 'kind and workflow required' });
      return json(res, 200, publicJob(addJob(b.kind, b.workflow, { bg: !!b.bg, where: b.where && typeof b.where === 'object' ? { char: String(b.where.char || '').slice(0, 120) || null, chat: String(b.where.chat || '').slice(0, 60) || null, place: String(b.where.place || '').slice(0, 40) || null } : null, label: b.label ? String(b.label).slice(0, 80) : null })));
    }
    if (p.startsWith('/api/jobs/')) {
      const j = jobs.get(p.split('/')[3]);
      if (!j) return json(res, 404, { error: 'no such job' });
      if (r.method === 'DELETE') { j.cancel = true; const qi = queue.indexOf(j); if (qi >= 0) { queue.splice(qi, 1); j.state = 'error'; j.error = 'Cancelled'; j.finishedAt = Date.now(); } }
      return json(res, 200, publicJob(j));
    }
    if (p.startsWith('/api/service/') && r.method === 'POST') {
      const [, , , n, action] = p.split('/');
      if (!svc[n]) return json(res, 404, { error: 'unknown service' });
      if (action === 'start') ensure(n, 'manual');
      else if (action === 'stop') await stop(n);
      else if (action === 'restart') { await stop(n); ensure(n, 'manual restart'); }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/voices' && r.method === 'GET') {
      const e = engine(); let voices;
      if (CFG.tts.engine === 'kokoro') {
        const female = Object.keys(KOKORO_INFO).filter(v => /^[ab]f_/.test(v));   // this Kokoro build only ships English voices
        voices = female.map(id => { const [group, name, desc] = KOKORO_INFO[id] || ['Other', id, '']; return { id, name, group, desc, ready: true, api: id, sample: null }; })
          .sort((a, b) => a.group.localeCompare(b.group));
      } else voices = voiceCatalog().map(v => ({ ...v, api: v.id + '.wav', sample: v.ready ? '/voices/' + v.id + '.wav' : null }));
      return json(res, 200, { on: !!CFG.tts.autoStart, engine: CFG.tts.engine, gpu: !!CFG.tts.gpu, engines: Object.fromEntries(Object.entries(ENGINES).map(([k, x]) => [k, { label: x.label, installed: engineInstalled(x) }])),
        voices, setup, installed: engineInstalled(e), bench: lastBench });
    }
    if (p === '/api/voices/engine' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r));
      if (b.engine && !ENGINES[b.engine]) return json(res, 400, { error: 'unknown engine' });
      saveCfgPatch({ tts: { ...(b.engine ? { engine: b.engine, engineChosen: true } : {}), ...('gpu' in b ? { gpu: !!b.gpu } : {}) } });
      kokoroVoices = null; lastBench = null;
      installVoices();   // downloads the engine if needed, then restarts the voice service
      return json(res, 200, { ok: true });
    }
    if (p === '/api/voices/bench' && r.method === 'POST') {
      const v = CFG.tts.engine === 'kokoro' ? 'af_heart' : (voiceCatalog().find(x => x.ready)?.id || 'rei') + '.wav';
      if (!(await ensure('tts', 'benchmark'))) return json(res, 502, { error: 'Voice engine is not running' });
      const text = "Mm, you came back. I knew you would. Sit down, and I'll pour you something special tonight.";
      await postBinary(CFG.tts.port, '/api/extra/tts', { input: 'Hello.', voice: v, language: 'en' }).catch(() => {});   // warm-up
      const t0 = Date.now(); const out = await postBinary(CFG.tts.port, '/api/extra/tts', { input: text, voice: v, language: 'en' }).catch(e => ({ status: 0, buf: Buffer.alloc(0) }));
      const gen = (Date.now() - t0) / 1000;
      const sr = out.buf.length > 44 ? out.buf.readUInt32LE(24) : 0; const audio = sr ? (out.buf.length - 44) / (sr * 2) : 0;
      lastBench = { engine: CFG.tts.engine, gpu: !!CFG.tts.gpu, gen: +gen.toFixed(1), audio: +audio.toFixed(1), speed: audio ? +(audio / gen).toFixed(2) : 0 };
      log(`Voice benchmark: ${lastBench.engine} on ${lastBench.gpu ? 'GPU' : 'CPU'}: ${lastBench.audio}s of speech in ${lastBench.gen}s`);
      return json(res, 200, lastBench);
    }
    if (p === '/api/voices/install' && r.method === 'POST') { installVoices(); return json(res, 200, { ok: true }); }
    if (p === '/api/voices' && r.method === 'POST') {   // design a new custom voice
      const b = JSON.parse(await readBody(r));
      const id = String(b.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
      if (!id || !b.desc) return json(res, 400, { error: 'name and description required' });
      const list = voiceCatalog().map(({ ready, ...v }) => v).filter(v => v.id !== id);
      list.push({ id, name: b.name.slice(0, 30), group: 'Custom', desc: String(b.desc).slice(0, 600) });
      fs.writeFileSync(VOICES_JSON, JSON.stringify(list, null, 2));
      try { fs.unlinkSync(path.join(VOICES, id + '.wav')); } catch (e) {}
      installVoices({ redesign: [id] }); return json(res, 200, { ok: true, id });
    }
    if (p.startsWith('/voices/')) return serveFile(res, path.join(VOICES, safe(p.slice(8))));
    if (p === '/api/lan') return json(res, 200, { enabled: !!CFG.lan, urls: lanUrls(), pin: isLocal(r) ? CFG.lanPin : undefined, local: isLocal(r) });
    if (p === '/api/desktop-shortcut' && r.method === 'POST') { if (!isLocal(r)) return json(res, 403, { error: 'PC only' }); return json(res, 200, { result: await makeDesktopShortcut() }); }
    if (p === '/api/voices/power' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r));
      saveCfgPatch({ tts: { autoStart: !!b.on, ...(b.on && !CFG.tts.engineChosen ? { engine: 'kokoro', gpu: false } : {}) } });
      if (b.on) { if (engineInstalled(engine())) ensure('tts', 'voice turned on'); else installVoices(); } else await stop('tts');
      return json(res, 200, { ok: true, on: !!b.on });
    }
    if (p === '/api/gallery' && r.method === 'GET') return json(res, 200, galleryList());
    if (p === '/api/gallery' && r.method === 'POST') { const b = JSON.parse(await readBody(r)); return json(res, 200, { added: galleryAdd(b.items || []) }); }
    if (p === '/api/gallery/delete' && r.method === 'POST') { const b = JSON.parse(await readBody(r)); return json(res, 200, galleryDelete(b.ids || [])); }
    if (p === '/api/storybrain' && r.method === 'POST') { const b = JSON.parse(await readBody(r)); const m = CHAT_MODELS.find(x => x.id === b.id); saveCfgPatch(b.role === 'critic' ? { criticModel: m ? m.id : '' } : { storyModel: m ? m.id : '' }); return json(res, 200, { ok: true, storyModel: CFG.storyModel || '', criticModel: CFG.criticModel || '' }); }
    if (p === '/api/chatmodels' && r.method === 'GET') return json(res, 200, { criticModel: CFG.criticModel || '', storyModel: CFG.storyModel || '', active: activeChatModel().id, models: CHAT_MODELS.map(m => ({ ...m, installed: !!m.builtin || fs.existsSync(path.join(chatModelDir(), m.file)), dl: chatDl[m.id] || null })) });
    if (p === '/api/chatmodels/install' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r)); const m = CHAT_MODELS.find(x => x.id === b.id);
      if (!m?.url) return json(res, 400, { error: 'unknown model' });
      if (!fs.existsSync(path.join(chatModelDir(), m.file)) && chatDl[m.id]?.state !== 'downloading') {
        const free = await diskFreeGB(chatModelDir()); if (free != null && free < m.gb + 2) return json(res, 400, { error: `Not enough disk space (${free} GB free)` });
        const d = chatDl[m.id] = { state: 'downloading', progress: 0, gotGB: 0 }; log(`Chat model: downloading ${m.model}`);
        download(m.url, path.join(chatModelDir(), m.file), (f, got) => { d.progress = f; d.gotGB = +(got / 1e9).toFixed(2); })
          .then(() => { d.state = 'done'; log(`Chat model ready: ${m.model}`); }).catch(e => { d.state = 'error'; d.error = e.message; log(`Chat model download failed: ${e.message}`); });
      }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/chatmodels/remove' && r.method === 'POST') {   // delete a downloaded chat model that is not in use
      const b = JSON.parse(await readBody(r)); const m = CHAT_MODELS.find(x => x.id === b.id);
      if (!m || m.builtin) return json(res, 400, { error: 'cannot remove this model' });
      if (activeChatModel().id === m.id) return json(res, 400, { error: 'switch to another model first' });
      const fp = path.join(chatModelDir(), m.file); if (fs.existsSync(fp)) { fs.unlinkSync(fp); log('Deleted chat model ' + m.file); }
      return json(res, 200, { ok: true, freeGB: await diskFreeGB(chatModelDir()) });
    }
    if (p === '/api/chatmodels/cleanup' && r.method === 'POST') {   // remove rejected trial downloads
      const keep = new Set(CHAT_MODELS.map(m => m.file)); const out = [];
      for (const f of ['TheDrummer_Cydonia-24B-v4.3-IQ4_XS.gguf', 'TheDrummer_Cydonia-24B-v4.3-Q4_K_S.gguf']) {
        const fp = path.join(chatModelDir(), f); if (keep.has(f) || !fs.existsSync(fp)) continue;
        const gb = (fs.statSync(fp).size / 1e9).toFixed(1); fs.unlinkSync(fp); out.push(`${f} (${gb} GB)`); log('Deleted unused model ' + f);
      }
      return json(res, 200, { deleted: out, freeGB: await diskFreeGB(chatModelDir()) });
    }
    if (p === '/api/picquality' && r.method === 'GET') return json(res, 200, { q: CFG.picQuality || 'auto', speed: !!CFG.picSpeed });
    if (p === '/api/picquality' && r.method === 'POST') { const b = JSON.parse(await readBody(r)); const patch = {}; if (b.q != null) patch.picQuality = ['auto', 'high', 'fast'].includes(b.q) ? b.q : 'auto'; if (b.speed != null) patch.picSpeed = !!b.speed; saveCfgPatch(patch); log(`Picture settings: ${JSON.stringify(patch)}`); return json(res, 200, { q: CFG.picQuality || 'auto', speed: !!CFG.picSpeed }); }
    if (p === '/api/gpusafe' && r.method === 'GET') return json(res, 200, { on: CFG.gpuSafe !== false });
    if (p === '/api/gpusafe' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r)); saveCfgPatch({ gpuSafe: !!b.on }); log(`GPU-safe mode ${b.on ? 'on' : 'off'}`);
      if (svc.kobold.state !== 'paused') { await stop('kobold'); ensure('kobold', 'GPU-safe mode changed'); }
      return json(res, 200, { ok: true, on: !!b.on });
    }
    // 🎤 voice messages from the phone: generated only when you tap them, then kept so they replay instantly
    if (p === '/api/vmsg' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r, 40e6)), id = String(b.id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40); if (!id || !Array.isArray(b.parts)) return json(res, 400, { error: 'bad request' });
      const dir = path.join(ROOT, 'data', 'voicemsg'); fs.mkdirSync(dir, { recursive: true });
      const urls = b.parts.slice(0, 20).map((x, i) => { fs.writeFileSync(path.join(dir, `${id}_${i}.wav`), Buffer.from(String(x), 'base64')); return `/vmsg/${id}_${i}.wav`; });
      return json(res, 200, { urls });
    }
    if (p.startsWith('/vmsg/') && r.method === 'GET') {
      const f = path.join(ROOT, 'data', 'voicemsg', path.basename(p)); if (!/\.wav$/.test(f) || !fs.existsSync(f)) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': fs.statSync(f).size, 'Cache-Control': 'max-age=604800' }); return fs.createReadStream(f).pipe(res);
    }
    if (p === '/api/vram' && r.method === 'GET') return json(res, 200, { usedGB: await vramUsedGB(), totalGB: CFG.gpuVramGB, kobold: VRAM_OF.kobold(), budget: budgetGB() });
    if (p === '/api/chatfx' && r.method === 'GET') return json(res, 200, { ...chatFx(), defaultBanned: SLOP, memoryReady: !!addonPath('memory'), draftReady: !!addonPath('draft'), draftUsable: !!runningModel().draft, model: runningModel().model });
    if (p === '/api/chatfx' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r)), cur = chatFx(), next = {};
      for (const k of ['dry', 'xtc', 'slop', 'memory', 'draft']) if (typeof b[k] === 'boolean') next[k] = b[k];
      if (Array.isArray(b.banned)) next.banned = b.banned.map(x => String(x).trim()).filter(Boolean).slice(0, 120);
      for (const [k, lo, hi] of [['dryMul', 0, 3], ['xtcThr', 0, 0.5], ['xtcProb', 0, 1]]) if (typeof b[k] === 'number' && b[k] >= lo && b[k] <= hi) next[k] = b[k];
      const relaunch = (next.memory !== undefined && next.memory !== cur.memory) || (next.draft !== undefined && next.draft !== cur.draft);
      saveCfgPatch({ chatFx: { ...(CFG.chatFx || {}), ...next } });
      if (relaunch && ['running', 'external'].includes(svc.kobold.state)) { await stop('kobold'); ensure('kobold', 'chat add-ons changed'); }
      return json(res, 200, { ok: true, ...chatFx() });
    }
    if (p === '/api/chatmodels/use' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r)); const m = CHAT_MODELS.find(x => x.id === b.id);
      if (!m || !(m.builtin || fs.existsSync(path.join(chatModelDir(), m.file)))) return json(res, 400, { error: 'model not installed' });
      saveCfgPatch({ chatModel: m.id }); log(`Chat brain switched to ${m.model}`);
      if (svc.kobold.state !== 'paused') { await stop('kobold'); ensure('kobold', 'brain switched'); }
      return json(res, 200, { ok: true });
    }
    if (p.startsWith('/api/expressions/')) {
      const file = safe(decodeURIComponent(p.slice(17))); const dir = path.join(CHARS, 'expressions', file);
      if (r.method === 'GET') { const out = {}; try { for (const f of fs.readdirSync(dir)) if (f === 'body.png') out[f.slice(0, -4)] = `/expr/${encodeURIComponent(file)}/${f}?v=${Math.floor(fs.statSync(path.join(dir, f)).mtimeMs)}`; } catch (e) {} return json(res, 200, out); }
      if (r.method === 'POST') { const b = JSON.parse(await readBody(r)); const mood = safe(b.mood).replace(/\W/g, ''); if (mood !== 'body') return json(res, 400, { error: 'only her full body is kept now' });
        const buf = await fetchLocal(b.url); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, mood + '.png'), buf); return json(res, 200, { ok: true }); }
    }
    if (p === '/api/import/url' && r.method === 'POST') { try { const b = JSON.parse(await readBody(r)); return json(res, 200, await importFromUrl(String(b.url || ''))); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/import/file' && r.method === 'POST') {
      try { const buf = await new Promise((ok, bad) => { const a = []; let n = 0; r.on('data', c => { n += c.length; if (n > 40e6) bad(new Error('too big')); else a.push(c); }); r.on('end', () => ok(Buffer.concat(a))); r.on('error', bad); });
        if (isPng(buf)) { const card = cardFromPng(buf); if (!card) throw new Error('That picture has no character data inside'); return json(res, 200, { card, image: keepImportImage(buf), meta: { source: 'file', tags: card.tags || [] } }); }
        const j = JSON.parse(buf.toString('utf8')); const card = j.data || j; if (!card.name && !card.entries) throw new Error('Not a character card'); return json(res, 200, { card, image: null, meta: { source: 'file', tags: card.tags || [] } });
      } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p.startsWith('/import/tmp/')) return serveFile(res, path.join(IMPORT_TMP, safe(decodeURIComponent(p.slice(12)))));
    if (p === '/api/sfx' && r.method === 'GET') return json(res, 200, sfxIndex());
    if (p === '/api/sfx/install' && r.method === 'POST') { if (!sfxDl) sfxInstall().catch(e => { log('Sound pack failed: ' + e.message); sfxDl = null; }); return json(res, 200, { ok: true }); }
    if (p === '/api/sfx/custom' && (r.method === 'POST' || r.method === 'DELETE')) {
      const k = String(u.searchParams.get('kind') || ''), ext = String(u.searchParams.get('ext') || 'ogg').toLowerCase(); if (!SFX_MAP[k] || !/^(ogg|mp3|wav|m4a)$/.test(ext)) return json(res, 400, { error: 'kind / ext' });
      const dir = path.join(SFX_DIR, 'custom'); fs.mkdirSync(dir, { recursive: true });
      for (const f of fs.readdirSync(dir)) if (f.replace(/(_\d+)?\.(ogg|mp3|wav|m4a)$/i, '') === k) fs.unlinkSync(path.join(dir, f));
      if (r.method === 'POST') fs.writeFileSync(path.join(dir, `${k}.${ext}`), await readBody(r));
      return json(res, 200, sfxIndex());
    }
    if (p.startsWith('/itemicon/')) {   // a clean 3D picture for an item: Microsoft's Fluent emoji (MIT), fetched once from GitHub and kept in data/itemicon
      const name = decodeURIComponent(p.slice(10)).replace(/[^A-Za-z0-9 '-]/g, '').slice(0, 50); if (!name) { res.writeHead(404); return res.end(); }
      const dir = path.join(ROOT, 'data', 'itemicon'), f = path.join(dir, name.toLowerCase().replace(/ /g, '_') + '.png'); fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(f)) return serveFile(res, f);
      try { const r2 = await fetch(`https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/${encodeURIComponent(name)}/3D/${name.toLowerCase().replace(/ /g, '_')}_3d.png`, { signal: AbortSignal.timeout(15000) });
        if (r2.ok) { fs.writeFileSync(f, Buffer.from(await r2.arrayBuffer())); return serveFile(res, f); } } catch (e) {}
      res.writeHead(404); return res.end();
    }
    if (p.startsWith('/expr/')) { const [f, m] = p.slice(6).split('/').map(x => safe(decodeURIComponent(x))); return serveFile(res, path.join(CHARS, 'expressions', f, m)); }
    if (p === '/api/backups' && r.method === 'GET') return json(res, 200, { dir: BACKUP_DIR, list: listBackups(), busy: !!backupBusy });
    if (p === '/api/backups' && r.method === 'POST') { try { return json(res, 200, { name: await makeBackup('manual') }); } catch (e) { return json(res, 500, { error: e.message }); } }
    if (p === '/api/backups/restore' && r.method === 'POST') { if (!isLocal(r)) return json(res, 403, { error: 'Restore only from the PC' }); const b = JSON.parse(await readBody(r)); try { await restoreBackup(b.name); return json(res, 200, { ok: true }); } catch (e) { return json(res, 500, { error: e.message }); } }
    if (p === '/api/addons' && r.method === 'GET') return json(res, 200, ADDONS.map(a => ({ id: a.id, name: a.name, desc: a.desc, tips: a.tips || '', mb: a.mb, installed: addonInstalled(a), dl: addonDl[a.id] || null })));
    if (p === '/api/addons/install' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r)); const ids = b.ids || [b.id];
      const todo = ids.map(id => ADDONS.find(x => x.id === id)).filter(a => a && !addonInstalled(a) && addonDl[a.id]?.state !== 'downloading');
      todo.forEach(a => { addonDl[a.id] = { state: 'downloading', progress: 0, phase: 'Queued' }; });
      (async () => { for (const a of todo) await installAddon(a).catch(() => {}); })();
      return json(res, 200, { ok: true, queued: todo.map(a => a.id) });
    }
    if (p === '/api/styles' && r.method === 'GET') return json(res, 200, await styleList());
    if (p === '/api/styles/install' && r.method === 'POST') {
      const b = JSON.parse(await readBody(r));
      try { await installStyle(b.id); return json(res, 200, { ok: true }); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/cleanup' && r.method === 'POST') return json(res, 200, { result: await cleanup() });
    if (p === '/api/restart' && r.method === 'POST') {
      const bat = path.resolve(ROOT, '..', 'NIGHTDECK.bat');
      if (!fs.existsSync(bat)) return json(res, 404, { error: 'NIGHTDECK.bat not found' });
      json(res, 200, { ok: true }); log('Restarting NIGHTDECK'); try { fs.writeFileSync(path.join(ROOT, 'data', '.restarting'), '1'); } catch (e) {}
      setTimeout(() => { spawn('cmd.exe', ['/d', '/s', '/c', `"ping -n 4 127.0.0.1 >nul & start "NIGHTDECK" /MIN "${bat}" min"`], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref(); shutdown(); }, 300);
      return;
    }
    if (p === '/api/shutdown' && r.method === 'POST') { json(res, 200, { ok: true }); setTimeout(shutdown, 300); return; }
    // 💽 disk helper: measure big model/cache folders on C: and move them to E: (a junction stays behind so apps still find them)
    if (p === '/api/disk' && r.method === 'GET') {
      if (!isLocal(r)) return json(res, 403, { error: 'only on the PC' });
      const H = process.env.USERPROFILE || 'C:\\Users\\Default', L = process.env.LOCALAPPDATA || H + '\\AppData\\Local', R = process.env.APPDATA || H + '\\AppData\\Roaming';
      const cands = [H + '\\.cache\\huggingface', H + '\\.cache\\torch', H + '\\.cache\\pip', H + '\\.cache\\uv', H + '\\.cache', H + '\\.ollama', H + '\\.miopen', H + '\\.qwen', H + '\\.local',
        L + '\\uv\\cache', L + '\\pip\\cache', L + '\\Temp', L + '\\Programs\\@comfyorgcomfyui-electron', L + '\\Programs\\ComfyUI', R + '\\ComfyUI', H + '\\Documents\\ComfyUI', H + '\\Downloads', L + '\\npm-cache', L + '\\lm-studio', H + '\\.lmstudio', L + '\\comfyui-electron-updater', L + '\\@comfyorgcomfyui-electron-updater', R + '\\Comfy-Desktop', L + '\\Comfy-Desktop', L + '\\koboldcpp', R + '\\koboldcpp', H + '\\.cache\\huggingface', L + '\\Programs\\Ollama', L + '\\Ollama', H + '\\.local\\share', H + '\\.local\\bin', L + '\\CrashDumps', L + '\\AMD', H + '\\.nv', R + '\\Claude', L + '\\AnthropicClaude'];
      const ps = `$ErrorActionPreference='SilentlyContinue'; $o=@(); foreach($p in @(${cands.map(c => `'${c.replace(/'/g, "''")}'`).join(',')})){ if(Test-Path $p){ $i=Get-Item $p -Force; $j=[bool]($i.Attributes -band [IO.FileAttributes]::ReparsePoint); $sz= if($j){0}else{(Get-ChildItem $p -Recurse -Force -File | Measure-Object Length -Sum).Sum}; $o+=[pscustomobject]@{path=$p;bytes=[int64]$sz;link=$j;target=$(if($j){$i.Target}else{''})} } }; $d=Get-PSDrive C,E | % {[pscustomobject]@{name=$_.Name;free=$_.Free;used=$_.Used}}; [pscustomobject]@{items=$o;drives=$d} | ConvertTo-Json -Depth 4 -Compress`;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 300e3, maxBuffer: 8e6 }, (e, out) => {
        if (e && !out) return json(res, 500, { error: e.message });
        try { json(res, 200, JSON.parse(out)); } catch (x) { json(res, 500, { error: 'bad output', out: String(out).slice(0, 500) }); }
      });
      return;
    }
    // small shared documents (relationship stats, social feed): GET the doc, POST {doc} to replace it
    if (p.startsWith('/api/kv/')) {
      const ns = p.split('/')[3] || ''; if (!/^[a-z0-9_-]{1,30}$/.test(ns)) return json(res, 400, { error: 'bad name' });
      const f = path.join(ROOT, 'data', 'kv_' + ns + '.json');
      if (r.method === 'GET') { try { return json(res, 200, JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { return json(res, 200, {}); } }
      if (r.method === 'POST') { const raw = await readBody(r, 4e6); const b = JSON.parse(raw || '{}'); fs.writeFileSync(f + '.tmp', JSON.stringify(b.doc || {})); fs.renameSync(f + '.tmp', f); return json(res, 200, { ok: true }); }
    }
    // 📱 phone: text threads with each girl, kept apart from in-person chats
    if (p.startsWith('/api/phone')) {
      const f = path.join(ROOT, 'data', 'phone.json'); let P = {}; try { P = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {} P.threads ||= {};
      const keep = () => fs.writeFileSync(f, JSON.stringify(P));
      if (p === '/api/phone' && r.method === 'GET') return json(res, 200, { threads: Object.fromEntries(Object.entries(P.threads).map(([k, t]) => [k, { last: t.msgs.slice(-1)[0] || null, unread: t.msgs.filter(m => m.from === 'her' && !m.read).length, n: t.msgs.length }])) });
      const b = r.method === 'POST' ? JSON.parse(await readBody(r) || '{}') : Object.fromEntries(new URL(r.url, 'http://x').searchParams);
      const file = String(b.file || ''); if (!file) return json(res, 400, { error: 'file required' });
      const T = P.threads[file] ||= { msgs: [] };
      if (p === '/api/phone/t' && r.method === 'GET') return json(res, 200, { msgs: T.msgs.slice(-300) });
      if (p === '/api/phone/t' && r.method === 'POST') {
        for (const m of [].concat(b.msg || [])) T.msgs.push({ from: m.from === 'her' ? 'her' : 'me', text: String(m.text || '').slice(0, 2000), img: m.img || null, media: m.media || null, t: m.t || Date.now(), read: m.from !== 'her' || !!m.read });
        T.msgs = T.msgs.slice(-600); keep(); return json(res, 200, { ok: true, n: T.msgs.length });
      }
      if (p === '/api/phone/save' && r.method === 'POST') { if (Array.isArray(b.msgs)) { T.msgs = b.msgs.slice(-600).map(m => ({ from: m.from === 'her' ? 'her' : 'me', text: String(m.text || '').slice(0, 2000), img: m.img || null, media: m.media || null, t: m.t || Date.now(), read: !!m.read })); keep(); } return json(res, 200, { ok: true }); }
      if (p === '/api/phone/read' && r.method === 'POST') { T.msgs.forEach(m => m.read = true); keep(); return json(res, 200, { ok: true }); }
      if (p === '/api/phone/clear' && r.method === 'POST') { delete P.threads[file]; keep(); return json(res, 200, { ok: true }); }
      return json(res, 404, { error: 'not found' });
    }
    if (p === '/api/perf') {   // 📈 live CPU / RAM / GPU / VRAM (GPU sampler runs only while someone is looking)
      PERF.seen = Date.now(); perfStart();
      const c = os.cpus(), tot = c.reduce((a, x) => a + Object.values(x.times).reduce((p, q) => p + q, 0), 0), idle = c.reduce((a, x) => a + x.times.idle, 0);
      const cpu = PERF.lastCpu ? Math.max(0, Math.min(100, 100 * (1 - (idle - PERF.lastCpu.idle) / Math.max(1, tot - PERF.lastCpu.tot)))) : null; PERF.lastCpu = { tot, idle };
      return json(res, 200, { cpu: cpu == null ? null : +cpu.toFixed(1), cpuName: c[0]?.model?.trim(), cores: c.length, ramUsed: os.totalmem() - os.freemem(), ramTotal: os.totalmem(),
        gpu: PERF.gpu, vram: PERF.vram, vramTotal: PERF.vramTotal || 17.16e9, at: PERF.at, services: Object.fromEntries(Object.entries(svc).map(([k, v]) => [k, v.state])) });
    }
    if (p === '/api/icons/install' && r.method === 'POST') {   // Lucide icons (ISC license): fetch just the ones the UI uses, once, into public/icons/sprite.svg
      if (!isLocal(r)) return json(res, 403, { error: 'only on the PC' });
      const b = JSON.parse(await readBody(r) || '{}'), names = [...new Set((b.names || []).filter(n => /^[a-z0-9-]{1,40}$/.test(n)))].slice(0, 120);
      const dir = path.join(ROOT, 'public', 'icons'); fs.mkdirSync(dir, { recursive: true });
      const got = {}, miss = [];
      for (const n of names) {
        try {
          const t = await fetch(`https://unpkg.com/lucide-static@latest/icons/${n}.svg`).then(r => r.ok ? r.text() : Promise.reject(new Error(r.status)));
          const inner = t.replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim();
          if (!inner) throw new Error('empty'); got[n] = inner;
        } catch (e) { miss.push(n); }
      }
      const old = fs.existsSync(path.join(dir, 'sprite.svg')) ? fs.readFileSync(path.join(dir, 'sprite.svg'), 'utf8') : '';
      for (const m of old.matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)) if (!got[m[1]]) got[m[1]] = m[2];
      const sprite = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none"><!-- Lucide icons, ISC license, https://lucide.dev/license -->\n` +
        Object.entries(got).map(([n, x]) => `<symbol id="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${x}</symbol>`).join('\n') + '\n</svg>';
      fs.writeFileSync(path.join(dir, 'sprite.svg'), sprite);
      log(`Icons: ${Object.keys(got).length} Lucide icons saved${miss.length ? ` (${miss.length} not found: ${miss.join(', ')})` : ''}`);
      return json(res, 200, { ok: true, count: Object.keys(got).length, missing: miss });
    }
    if (p === '/api/disk/kobold-temp') {   // KoboldCpp's leftover unpacked copies (_MEI*) in C: Temp: measure (GET) or clear (POST)
      if (!isLocal(r)) return json(res, 403, { error: 'only on the PC' });
      const del = r.method === 'POST';
      const ps = `$ErrorActionPreference='SilentlyContinue'; $T=$env:TEMP; $n=0; $b=0; $f=0; Get-ChildItem $T -Directory -Force -Filter '_MEI*' | % { $s=(Get-ChildItem $_.FullName -Recurse -Force -File | Measure-Object Length -Sum).Sum; $n++; $b+=$s; if(${del ? '$true' : '$false'}){ Remove-Item $_.FullName -Recurse -Force; if(Test-Path $_.FullName){$f++} } }; $all=(Get-ChildItem $T -Recurse -Force -File | Measure-Object Length -Sum).Sum; [pscustomobject]@{folders=$n;bytes=[int64]$b;inUse=$f;tempTotal=[int64]$all} | ConvertTo-Json -Compress`;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 900e3, maxBuffer: 4e6 }, (e, out) => {
        try { const j = JSON.parse(out); if (del) log(`Disk: cleared ${j.folders - j.inUse} old KoboldCpp copies from C: Temp`); json(res, 200, j); } catch (x) { json(res, 500, { error: String(e?.message || out).slice(0, 300) }); }
      });
      return;
    }
    if (p === '/api/disk/move' && r.method === 'POST') {
      if (!isLocal(r)) return json(res, 403, { error: 'only on the PC' });
      const b = JSON.parse(await readBody(r) || '{}'), src = String(b.path || '');
      const H = (process.env.USERPROFILE || '').toLowerCase();
      if (!/^c:\\/i.test(src) || !H || !src.toLowerCase().startsWith(H) && !src.toLowerCase().startsWith((process.env.LOCALAPPDATA || '').toLowerCase()) && !src.toLowerCase().startsWith((process.env.APPDATA || '').toLowerCase())) return json(res, 400, { error: 'only folders under your user profile on C:' });
      const dst = 'E:\\OII\\moved_from_C\\' + src.slice(3).replace(/[\\:]/g, '_');
      log(`Disk: moving ${src} → ${dst}`);
      // robocopy /MOVE copies then deletes; only if everything moved do we put a junction at the old place
      const ps = `$ErrorActionPreference='Stop'; $s='${src.replace(/'/g, "''")}'; $d='${dst.replace(/'/g, "''")}'; $t=$s+'.nd_moving';
        if((Get-Item $s -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){ throw 'already moved (it is a link)' }
        try { Rename-Item $s $t } catch { throw 'a program is using this folder right now; close it (e.g. Ollama in the tray) and try again' }
        try {
          New-Item -ItemType Directory -Force -Path $d | Out-Null
          robocopy $t $d /E /COPY:DAT /DCOPY:T /R:1 /W:1 /NFL /NDL /NP /NJH | Out-Null
          if($LASTEXITCODE -ge 8){ throw "copy failed (robocopy $LASTEXITCODE)" }
          $a=(Get-ChildItem $t -Recurse -Force -File | Measure-Object Length -Sum); $b=(Get-ChildItem $d -Recurse -Force -File | Measure-Object Length -Sum)
          if($a.Count -ne $b.Count -or $a.Sum -ne $b.Sum){ throw 'the copy does not match the original' }
        } catch { Rename-Item $t $s; throw }
        cmd /c mklink /J "$s" "$d" | Out-Null
        if(-not (Test-Path $s)){ Rename-Item $t $s; throw 'could not create the link' }
        Remove-Item $t -Recurse -Force
        'ok'`;
      execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 3600e3, maxBuffer: 4e6 }, (e, out, err) => {
        if (e) { log(`Disk: move of ${src} stopped: ${String(err || e.message).trim().split('\n')[0]}`); return json(res, 500, { error: String(err || e.message).trim().split('\n')[0] }); }
        log(`Disk: moved ${src} to ${dst} (linked back)`); json(res, 200, { ok: true, to: dst });
      });
      return;
    }
    if (p === '/api/power' && r.method === 'POST') {   // shut down / sleep the whole PC (e.g. from the phone)
      const b = JSON.parse(await readBody(r)); const ps = (cmd) => execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true }, () => {});
      if (b.action === 'shutdown') {
        const secs = Math.max(10, Math.min(600, +b.delay || 60));
        execFile('shutdown.exe', ['/s', '/t', String(secs), '/c', `NIGHTDECK: shutting down in ${secs} seconds`], { windowsHide: true }, (e) => { if (e) log('PC shutdown failed: ' + e.message); });
        pcShutdownAt = Date.now() + secs * 1000; log(`PC shutdown requested from ${isLocal(r) ? 'this PC' : 'phone'} (in ${secs}s)`);
        return json(res, 200, { ok: true, at: pcShutdownAt });
      }
      if (b.action === 'awake') {   // AFK mode: keep Windows from sleeping while it works
        if (b.on) lastAwakeOn = Date.now();
        if (b.on && !awakeProc) { awakeProc = spawn('powershell.exe', ['-NoProfile', '-Command', "$s = Add-Type -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);' -Name P -Namespace W -PassThru; while ($true) { $s::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep 50 }"], { windowsHide: true, stdio: 'ignore' }); log('AFK mode: keeping the PC awake'); }
        else if (!b.on && awakeProc) { try { killTree(awakeProc.pid); } catch (e) {} awakeProc = null; log('AFK mode: PC may sleep again'); }
        return json(res, 200, { ok: true, awake: !!awakeProc });
      }
      if (b.action === 'afkApps') return json(res, 200, { apps: await afkApps() });
      if (b.action === 'afkFree') return json(res, 200, await afkFree(b.names, !!b.force, !!b.power));
      if (b.action === 'afkPowerRestore') { await afkPowerRestore(); return json(res, 200, { ok: true }); }
      if (b.action === 'afterQueue') {   // shut the PC down once the writers' room has nothing left to do
        const f = path.join(ROOT, 'data', '.shutdown_after_queue');
        if (b.on) { const by = +b.by > Date.now() ? +b.by : 0; fs.writeFileSync(f, JSON.stringify({ t: Date.now(), by })); log(`PC will shut down when the writers' room queue is done${by ? ` (at the latest ${new Date(by).toLocaleTimeString()})` : ''}`); } else { try { fs.unlinkSync(f); } catch (e) {} log('Shutdown-after-queue cancelled'); }
        afterQueueSync(); return json(res, 200, { ok: true, on: !!b.on });
      }
      if (b.action === 'cancel') { execFile('shutdown.exe', ['/a'], { windowsHide: true }, () => {}); pcShutdownAt = 0; log('PC shutdown cancelled'); return json(res, 200, { ok: true }); }
      if (b.action === 'sleep') {
        log(`PC sleep requested from ${isLocal(r) ? 'this PC' : 'phone'}`); json(res, 200, { ok: true });
        setTimeout(() => ps("Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"), 1500);
        return;
      }
      if (b.action === 'status') return json(res, 200, { at: pcShutdownAt > Date.now() ? pcShutdownAt : 0 });
      return json(res, 400, { error: 'unknown action' });
    }

    if (p === '/api/characters' && r.method === 'GET') return json(res, 200, fs.readdirSync(CHARS).filter(f => /\.(png|json)$/i.test(f)).sort());
    if (p === '/api/characters/meta' && r.method === 'GET') {   // for sorting: created + last chat time
      const out = {};
      for (const f of fs.readdirSync(CHARS).filter(f => /\.(png|json)$/i.test(f))) {
        const st = fs.statSync(path.join(CHARS, f)); let last = 0;
        try { for (const c of fs.readdirSync(chatDir(f))) last = Math.max(last, fs.statSync(path.join(chatDir(f), c)).mtimeMs); } catch (e) {}
        out[f] = { created: st.birthtimeMs || st.mtimeMs, last: last || 0 };
      }
      return json(res, 200, out);
    }
    if (p === '/api/characters' && r.method === 'DELETE') {   // move the card and everything that belongs to it to the trash
      const name = safe(u.searchParams.get('file')); const src = path.join(CHARS, name);
      if (!/\.(png|json)$/i.test(name) || !fs.existsSync(src)) return json(res, 404, { error: 'not found' });
      const dest = path.join(ROOT, 'data', 'trash', Date.now().toString(36) + '_' + name.replace(/\.(png|json)$/i, '')); fs.mkdirSync(dest, { recursive: true });
      const mv = (from, to) => { try { if (fs.existsSync(from)) fs.renameSync(from, to); } catch (e) { log('trash move failed: ' + e.message); } };
      mv(src, path.join(dest, name)); mv(chatDir(name), path.join(dest, 'chats')); mv(path.join(CHARS, 'expressions', name), path.join(dest, 'expressions'));
      mv(path.join(ROOT, 'data', 'meta', name + '.json'), path.join(dest, 'meta.json'));
      log(`Moved to trash: ${name}`); return json(res, 200, { ok: true, trash: dest });
    }
    if (p === '/api/characters' && r.method === 'POST') {
      const name = safe(u.searchParams.get('file'));
      if (!/\.(png|json)$/i.test(name)) return json(res, 400, { error: 'png or json only' });
      fs.writeFileSync(path.join(CHARS, name), await readBody(r)); return json(res, 200, { ok: true, file: name });
    }
    if (p.startsWith('/characters/covers/')) return serveFile(res, path.join(COVERS, safe(p.slice(19))));
    if (p.startsWith('/characters/')) return serveFile(res, path.join(CHARS, safe(p.slice(12))));
    if (p === '/api/cards/portrait' && r.method === 'POST') {   // a card that is not in a story: change her picture, keep the old ones { file, url, op: 'set' | 'use' | 'delete' | 'list' }
      try {
        const b = JSON.parse(await readBody(r) || '{}'), file = safe(b.file || ''), f = path.join(CHARS, file);
        if (!/\.(png|json)$/i.test(file) || !fs.existsSync(f)) return json(res, 404, { error: 'No such character card' });
        const noPic = /\.json$/i.test(file);   // a card without a picture yet (e.g. you add official art later): its first picture makes it a normal .png card
        const data = noPic ? (JSON.parse(fs.readFileSync(f, 'utf8')).data || null) : cardFromPng(fs.readFileSync(f)); if (!data) return json(res, 400, { error: 'Not a character card' });
        data.extensions ||= {}; const nd = data.extensions.nightdeck ||= {}; let V = Array.isArray(nd.portraits) ? nd.portraits : [];
        if (b.op === 'list') return json(res, 200, { ok: true, now: noPic ? null : { url: '/characters/' + encodeURIComponent(file), at: nd.portraitAt || null }, versions: V });
        const keepNow = () => {   // the picture in use now, as a file of its own (her card PNG is overwritten next)
          let u = nd.portraitUrl;
          if (!u || !/^\/(comfy\/view\?|characters\/covers\/)/.test(u)) { const cf = file.replace(/\.png$/i, '') + '_p' + Date.now().toString(36) + '.png'; fs.writeFileSync(path.join(COVERS, cf), fs.readFileSync(f)); u = '/characters/covers/' + encodeURIComponent(cf); }
          return { url: u, at: nd.portraitAt || null };
        };
        const trash = (u) => { if (/^\/comfy\/view\?/.test(u)) trashComfyUrls([u], 'portraits'); else if (u.startsWith('/characters/covers/')) { const cf = path.join(COVERS, safe(decodeURIComponent(u.slice(19)))); const d = path.join(ROOT, 'data', 'trash', 'portraits'); fs.mkdirSync(d, { recursive: true }); try { fs.renameSync(cf, path.join(d, path.basename(cf))); } catch (e) {} } };
        if (b.op === 'set' || b.op === 'use') {
          const url = String(b.url || ''); if (!/^\/(comfy\/view\?|characters\/covers\/)/.test(url)) return json(res, 400, { error: 'Not a NIGHTDECK picture' });
          if (b.op === 'use' && !V.some(v => v.url === url)) return json(res, 404, { error: 'That version is gone' });
          const old = noPic ? null : keepNow(); const was = V.find(v => v.url === url);
          V = [...(old ? [old] : []), ...V.filter(v => v.url !== url && v.url !== old?.url)].slice(0, 30);
          nd.portraits = V; nd.portraitUrl = url; nd.portraitAt = was?.at || Date.now();
          const nf = await saveCard({ data, avatar: url, file, overwrite: true });
          return json(res, 200, { ok: true, versions: V, file: nf });
        } else if (b.op === 'delete') {
          if (!V.some(v => v.url === b.url)) return json(res, 404, { error: 'That version is gone' });
          nd.portraits = V = V.filter(v => v.url !== b.url); trash(b.url);
          if (noPic) fs.writeFileSync(f, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data }, null, 2)); else fs.writeFileSync(f, embedCard(fs.readFileSync(f), data));
        } else return json(res, 400, { error: 'op must be set, use, delete or list' });
        return json(res, 200, { ok: true, versions: V });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/cards/save' && r.method === 'POST') { try { return json(res, 200, { ok: true, file: await saveCard(JSON.parse(await readBody(r))) }); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p.startsWith('/api/chats/')) {
      const [charFile, id] = p.slice(11).split('/');
      const dir = chatDir(charFile);
      if (!id) {
        if (r.method === 'GET') return json(res, 200, listChats(charFile));
        if (r.method === 'POST') {   // new chat
          const b = JSON.parse(await readBody(r) || '{}'); const nid = 'c' + Date.now().toString(36);
          fs.writeFileSync(path.join(dir, nid + '.json'), JSON.stringify({ id: nid, title: b.title || '', created: Date.now(), updated: Date.now(), messages: b.messages || [] }));
          return json(res, 200, { id: nid });
        }
      } else {
        const f = path.join(dir, safe(id) + '.json');
        if (r.method === 'GET') return fs.existsSync(f) ? serveFile(res, f) : json(res, 404, { error: 'no such chat' });
        if (r.method === 'PUT') {
          const b = JSON.parse(await readBody(r)); let d = {}; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
          const out = { id: safe(id), created: d.created || Date.now(), title: 'title' in b ? String(b.title).slice(0, 80) : (d.title || ''), messages: b.messages || d.messages || [], state: 'state' in b ? b.state : (d.state || null), updated: b.messages ? Date.now() : (d.updated || Date.now()) };
          fs.writeFileSync(f, JSON.stringify(out)); return json(res, 200, { ok: true });
        }
        if (r.method === 'DELETE') { if (fs.existsSync(f)) { const trash = path.join(ROOT, 'data', 'trash'); fs.mkdirSync(trash, { recursive: true }); fs.renameSync(f, path.join(trash, safe(charFile) + '__' + safe(id) + '.json')); } return json(res, 200, { ok: true }); }
      }
      return json(res, 405, { error: 'method' });
    }
    const file = path.join(PUB, p === '/' ? 'index.html' : path.normalize(p).replace(/^([\\/]|\.\.)+/, ''));
    if (!file.startsWith(PUB)) return json(res, 403, { error: 'forbidden' });
    return serveFile(res, file);
  } catch (e) { json(res, 500, { error: e.message }); }
});

// ---------------- lifecycle ----------------
let shuttingDown = false;
// 📈 GPU sampler for the performance panel: one PowerShell loop reading Windows GPU counters every 2 s, stopped after a minute nobody looks
const PERF = { proc: null, seen: 0, gpu: null, vram: null, vramTotal: null, at: 0, lastCpu: null };
function perfStart() {
  if (PERF.proc) return;
  const ps = `$ErrorActionPreference='SilentlyContinue'; while($true){ $g=Get-Counter '\\GPU Engine(*)\\Utilization Percentage','\\GPU Adapter Memory(*)\\Dedicated Usage';` +
    `$u=($g.CounterSamples|?{$_.Path -match 'engtype_(3d|compute)'}|Group-Object {($_.Path -split 'luid_')[1].Substring(0,21)}|%{($_.Group|Measure-Object CookedValue -Sum).Sum}|Measure-Object -Maximum).Maximum;` +
    `$m=($g.CounterSamples|?{$_.Path -like '*dedicated usage*'}|Measure-Object CookedValue -Maximum).Maximum; Write-Output ('{"gpu":'+[math]::Round([double]$u,1)+',"vram":'+[int64]$m+'}'); Start-Sleep 2 }`;
  const p = PERF.proc = spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
  let buf = ''; p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); try { const j = JSON.parse(line); PERF.gpu = Math.min(100, j.gpu); PERF.vram = j.vram; PERF.at = Date.now(); } catch (e) {} } });
  p.on('exit', () => { if (PERF.proc === p) PERF.proc = null; });
  const t = setInterval(() => { if (Date.now() - PERF.seen > 60e3) { clearInterval(t); try { killTree(p.pid); } catch (e) {} PERF.proc = null; } }, 15e3);
  if (!PERF.vramTotal && ['running', 'external'].includes(svc.comfy.state)) req(CFG.comfy.port, '/system_stats', { timeout: 3000 }).then(r => { const d = r.json?.devices?.[0]; if (d?.vram_total) PERF.vramTotal = d.vram_total; }).catch(() => {});
}

// ⏻ shut down after the writers' room queue: checks every minute, keeps the PC awake meanwhile
// ----- 🌙 AFK "maximize the PC": close apps you picked, switch to the High performance power plan until the queue is done -----
// never touched: Windows itself, drivers, NIGHTDECK and the AI services it runs (KoboldCpp, ComfyUI, its Python), and the app's own window
const AFK_KEEP = /^(system|idle|registry|smss|csrss|wininit|winlogon|services|lsass|svchost|fontdrvhost|dwm|explorer|sihost|ctfmon|taskhostw|runtimebroker|searchhost|startmenuexperiencehost|shellexperiencehost|textinputhost|securityhealth.*|msmpeng|nissrv|audiodg|conhost|dllhost|wudfhost|spoolsv|lsaiso|memory compression|amd.*|atieclxx|atiesrxx|radeonsoftware|cncmd|node|koboldcpp.*|python.*|pythonw|comfyui.*|uv|powershell|pwsh|cmd|windowsterminal|openconsole|nightdeck.*|claude)$/i;
const AFK_HEAVY = { steam: 'Steam', steamwebhelper: 'Steam', epicgameslauncher: 'Epic Games', discord: 'Discord', spotify: 'Spotify', wallpaper32: 'Wallpaper Engine', wallpaper64: 'Wallpaper Engine', onedrive: 'OneDrive', 'battle.net': 'Battle.net',
  riotclientservices: 'Riot Client', eadesktop: 'EA app', overwolf: 'Overwolf', obs64: 'OBS', teams: 'Teams', 'ms-teams': 'Teams', slack: 'Slack', telegram: 'Telegram', whatsapp: 'WhatsApp', zoom: 'Zoom', ubisoftconnect: 'Ubisoft Connect',
  galaxyclient: 'GOG Galaxy', msedge: 'Edge', chrome: 'Chrome', firefox: 'Firefox', opera: 'Opera', brave: 'Brave', vivaldi: 'Vivaldi', code: 'VS Code', photoshop: 'Photoshop', 'medal': 'Medal', nvidia_share: 'NVIDIA overlay' };
const AFK_BROWSERS = /^(msedge|chrome|firefox|opera|brave|vivaldi)$/i;
function psRun(cmd, timeout = 60e3) { return new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true, timeout, maxBuffer: 8e6 }, (e, out) => ok(e ? '' : String(out)))); }
async function afkApps() {
  const out = await psRun("Get-Process | Where-Object { $_.SessionId -ne 0 } | Group-Object Name | ForEach-Object { $w = ($_.Group | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1); [pscustomobject]@{ n = $_.Name; c = $_.Count; mb = [math]::Round((($_.Group | Measure-Object WorkingSet64 -Sum).Sum)/1MB); t = if ($w) { $w.MainWindowTitle } else { '' } } } | ConvertTo-Json -Compress");
  let list = []; try { list = [].concat(JSON.parse(out || '[]')); } catch (e) {}
  return list.filter(p => p && p.n && !AFK_KEEP.test(p.n) && (p.t || AFK_HEAVY[p.n.toLowerCase()]) && p.mb >= 40)
    .map(p => ({ name: p.n, label: AFK_HEAVY[p.n.toLowerCase()] || p.t.slice(0, 60) || p.n, mb: p.mb, windows: !!p.t, browser: AFK_BROWSERS.test(p.n), pick: !!AFK_HEAVY[p.n.toLowerCase()] && !AFK_BROWSERS.test(p.n) }))
    .sort((a, b) => b.mb - a.mb);
}
async function afkFree(names, force, power) {
  const safeNames = [...new Set((names || []).map(String).filter(n => /^[\w .+-]{1,60}$/.test(n) && !AFK_KEEP.test(n)))];
  for (const n of safeNames) {   // politely first (lets apps save), then force only if you asked for it
    await psRun(`Get-Process -Name '${n.replace(/'/g, "''")}' -ErrorAction SilentlyContinue | ForEach-Object { if ($_.MainWindowHandle -ne 0) { [void]$_.CloseMainWindow() } }`, 20e3);
  }
  if (force && safeNames.length) { await sleep(10e3); for (const n of safeNames) await psRun(`Stop-Process -Name '${n.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue`, 20e3); }
  if (power) { const cur = (await psRun('powercfg /getactivescheme')).match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0];
    if (cur && !fs.existsSync(path.join(ROOT, 'data', '.afk_power'))) fs.writeFileSync(path.join(ROOT, 'data', '.afk_power'), cur);
    await psRun('powercfg /setactive SCHEME_MIN'); }   // High performance until the queue is done
  log(`AFK: closed ${safeNames.join(', ') || 'nothing'}${force ? ' (forced)' : ''}${power ? ', High performance power plan on' : ''}`);
  return { closed: safeNames };
}
async function afkPowerRestore() { const f = path.join(ROOT, 'data', '.afk_power'); if (!fs.existsSync(f)) return; const g = fs.readFileSync(f, 'utf8').trim(); try { fs.unlinkSync(f); } catch (e) {} if (/^[0-9a-f-]{36}$/i.test(g)) { await psRun(`powercfg /setactive ${g}`); log('AFK: power plan restored'); } }
let afterQueueTimer = null;
function afterQueueOn() { return fs.existsSync(path.join(ROOT, 'data', '.shutdown_after_queue')); }
function storyQueueBusy() {
  const dir = path.join(ROOT, 'data', 'stories'); let busy = 0;
  try { for (const f of fs.readdirSync(dir)) if (/^s\w+\.json$/.test(f)) { try { const st = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).status; if (['writing', 'painting', 'queued'].includes(st)) busy++; } catch (e) {} } } catch (e) {}
  return busy;
}
function afterQueueSync() {
  clearInterval(afterQueueTimer); afterQueueTimer = null;
  if (!afterQueueOn()) return;
  if (!awakeProc) awakeProc = spawn('powershell.exe', ['-NoProfile', '-Command', "$s = Add-Type -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);' -Name P -Namespace W -PassThru; while ($true) { $s::SetThreadExecutionState(0x80000001) | Out-Null; Start-Sleep 50 }"], { windowsHide: true, stdio: 'ignore' });
  let idle = 0;
  afterQueueTimer = setInterval(() => {
    if (!afterQueueOn()) { clearInterval(afterQueueTimer); return; }
    const busy = storyQueueBusy() + [...jobs.values()].filter(j => !j.finishedAt).length;
    idle = busy ? 0 : idle + 1;
    let by = 0; try { by = +JSON.parse(fs.readFileSync(path.join(ROOT, 'data', '.shutdown_after_queue'), 'utf8')).by || 0; } catch (e) {}
    if (by && Date.now() > by) { idle = 3; log('Shutdown deadline reached: stopping for the night (unfinished stories stay in the queue)'); }
    if (idle >= 3) {   // quiet for 3 checks in a row (3 minutes): really done
      clearInterval(afterQueueTimer); try { fs.unlinkSync(path.join(ROOT, 'data', '.shutdown_after_queue')); } catch (e) {} afkPowerRestore();
      log('Writers\' room queue is done: shutting the PC down in 2 minutes');
      execFile('shutdown.exe', ['/s', '/t', '120', '/c', 'NIGHTDECK: all stories are done, shutting down in 2 minutes'], { windowsHide: true }, (e) => { if (e) log('PC shutdown failed: ' + e.message); });
      pcShutdownAt = Date.now() + 120e3;
    }
  }, 60e3);
}
setTimeout(afterQueueSync, 30e3);   // survives a restart

function shutdown(sig) {
  if (shuttingDown) return; shuttingDown = true;
  log('Shutting down NIGHTDECK' + (typeof sig === 'string' ? ` (${sig})` : ''));
  for (const s of Object.values(svc)) { s.intentionalStop = true; if (s.pid) killTree(s.pid); }
  setTimeout(() => process.exit(0), 300);
}
process.on('unhandledRejection', (e) => log('Error: ' + (e?.message || e)));
process.on('uncaughtException', (e) => log('Error: ' + (e?.stack || e)));
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, shutdown);
process.on('exit', () => { for (const s of Object.values(svc)) if (s.pid) killTree(s.pid); });

server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${CFG.port} is busy: NIGHTDECK is probably already running.` : e.message); process.exit(1); });
server.listen(CFG.port, CFG.lan ? '0.0.0.0' : '127.0.0.1', async () => {
  log(`NIGHTDECK running at http://127.0.0.1:${CFG.port}` + (CFG.lan ? ` · phone: ${lanUrls().join(' / ') || 'no Wi-Fi address found'} (PIN ${CFG.lanPin})` : ''));
  // one-time changes for this version: voice off by default (natural Kokoro when turned on), desktop shortcut
  if (!CFG.migrated8) { saveCfgPatch({ migrated8: true, tts: { autoStart: false, engine: 'kokoro', gpu: false } }); }
  if (!fs.existsSync(path.join(ROOT, 'data', '.shortcut'))) makeDesktopShortcut().then(r => { if (!r.startsWith('error')) fs.writeFileSync(path.join(ROOT, 'data', '.shortcut'), r); });
  const restarting = fs.existsSync(path.join(ROOT, 'data', '.restarting')); try { fs.unlinkSync(path.join(ROOT, 'data', '.restarting')); } catch (e) {}
  if (CFG.openBrowser && !restarting) execFile('cmd.exe', ['/c', 'start', '', `http://127.0.0.1:${CFG.port}`], { windowsHide: true }, () => {});
  const boot = [];
  connectComfyWs();
  if (CFG.comfy.autoStart) boot.push(ensure('comfy', 'startup'));
  if (CFG.kobold.autoStart) boot.push(ensure('kobold', 'startup'));
  if (CFG.tts.autoStart && !engineInstalled(engine()) && fs.existsSync(path.join(CFG.tts.dir, CFG.tts.tokenizer))) installVoices();   // voices were set up before: fetch the selected engine
  else if (CFG.tts.autoStart && engineInstalled(engine())) boot.push(ensure('tts', 'startup').then(ok => ok && CFG.tts.engine === 'kokoro' && loadKokoroVoices()));
  await Promise.all(boot);
  // health watchdog for services started outside NIGHTDECK
  setInterval(async () => {
    for (const n of Object.keys(svc)) if (svc[n].state === 'external' && !(await alive(portOf(n), svc[n].health))) setState(n, 'stopped');
  }, 10000);
});
