// ---------- the picture recipe, ONE copy: used by the app (your pictures) and by the server (story art: require('./public/picwf.js')) ----------
// shot of a prompt, light for her face, steps per shot, hi-res pass, add-ons (LoRAs, IP-Adapter, pose), your own numbers, the fixed VAE
// ----- picture quality: hi-res pass + settings per kind of shot (shared by chat pictures and story art) -----
// shot: 'place' | 'close' | 'full' | 'person'. Hi-res: draw, upscale 1.5x (anime upscaler when installed), then a light redraw for real detail.
function shotOf(pos) { return /no humans|scenery/.test(pos) ? 'place' : /close-up|portrait|face focus|head and shoulders|upper body|selfie/.test(pos) ? 'close' : /full body|from head to feet|wide shot/.test(pos) ? 'full' : 'person'; }
// a portrait / selfie of just her: normal, even light on a fully visible face (no dramatic light that hides or tints it); scenes keep their mood
const HARSH_LIGHT = /\b(cinematic lighting|dramatic lighting|dramatic light|rim ?light(ing)?|back ?light(ing)?|backlit|neon lights?|neon glow|lens flare|chiaroscuro|low[- ]key|silhouette|colou?red (lighting|light)|volumetric lighting|god rays|light rays|harsh shadows?|dark lighting|moody lighting|spotlight|split lighting|ar display glow)\b/i;
function portraitLight(wf, shot) {
  const p = wf['6']?.inputs, n = wf['7']?.inputs; if (!p || !n || shot === 'place') return;
  if (!/\b(solo|1girl|1woman|a woman|adult woman)\b/i.test(p.text)) return;
  if (shot !== 'close' || /\b(2girls|3girls|multiple girls|couple|1boy|group)\b/i.test(p.text)) {   // scenes with her: keep their mood, but her face stays clear and readable
    p.text = p.text.split(',').map(t => t.trim()).filter(t => t && !/\b(silhouette|back ?light(ing)?|backlit|lens flare|chiaroscuro|low[- ]key|dark lighting|face in shadow)\b/i.test(t)).join(', ') + ', (clear face, well-lit face, detailed face:1.15)';
    n.text += ', (face in shadow, dark face, silhouette, backlighting, blurry face, obscured face:1.2)'; return; }
  p.text = p.text.split(',').map(t => t.trim()).filter(t => t && !HARSH_LIGHT.test(t)).join(', ') + ', (soft even lighting, natural light, well-lit face:1.2), (full face visible, face in focus, looking at viewer:1.1), centered composition';
  n.text += ', (face in shadow, dark face, backlighting, silhouette, harsh shadows, strong colored lighting, lens flare, cropped face, face out of frame, head out of frame, hair over eyes, face covered:1.25)';
}
function tuneShot(wf, shot) {   // scenery needs fewer steps; close-ups a touch lower CFG (softer skin); full body a few more steps (hands, feet)
  const k = wf['3']?.inputs; if (!k) return;
  if (shot === 'place' && k.steps > 12) k.steps = Math.max(18, Math.round(k.steps * 0.8));
  else if (shot === 'close' && k.cfg > 4) k.cfg = +(k.cfg - 0.5).toFixed(1);
  else if (shot === 'full') k.steps = Math.min(40, k.steps + Math.max(1, Math.round(k.steps * 0.15)));
}
function hiresPass(wf, upscaler) {
  const k = wf['3'].inputs, lat = wf['5']?.inputs; if (!lat || lat.width * lat.height > 1300000) return;   // already big
  upscaler = false;   // the 4x anime upscaler on a full picture takes minutes on this GPU: a lanczos 1.5x + light redraw gives the detail at a fraction of the time
  if (upscaler) { wf['41'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x4plus_anime_6B.pth' } }; wf['40'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['41', 0], image: ['8', 0] } };
    wf['42'] = { class_type: 'ImageScaleBy', inputs: { image: ['40', 0], upscale_method: 'lanczos', scale_by: 0.375 } }; }
  else wf['42'] = { class_type: 'ImageScaleBy', inputs: { image: ['8', 0], upscale_method: 'lanczos', scale_by: 1.5 } };
  wf['43'] = { class_type: 'VAEEncode', inputs: { pixels: ['42', 0], vae: ['4', 2] } };
  wf['44'] = { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: k.steps <= 12 ? Math.max(4, Math.round(k.steps * 0.6)) : Math.max(12, Math.round(k.steps * 0.55)), cfg: k.cfg, sampler_name: k.sampler_name, scheduler: k.scheduler, denoise: 0.4, model: k.model, positive: k.positive, negative: k.negative, latent_image: ['43', 0] } };
  wf['45'] = { class_type: 'VAEDecode', inputs: { samples: ['44', 0], vae: ['4', 2] } };
  for (const id of ['30', '34', '9']) { const n = wf[id]?.inputs; if (!n) continue; for (const key of ['image', 'images']) if (Array.isArray(n[key]) && n[key][0] === '8') n[key] = ['45', 0]; }   // the face fix and the saved picture use the sharp version
}
// ----- picture add-ons wired into every SDXL picture: detail LoRA, speed LoRA (DMD2), style / pose from a picture, fixed VAE, negative embeddings -----
// ready(id) = add-on installed. x = { speed, styleRef, pose } (uploaded ComfyUI image names). Settings come from each add-on's own page.
const ILL_FAMILY = (st) => !st.realism;   // the anime models are Illustrious / NoobAI / Animagine; the rest are plain SDXL
function applyFx(wf, st, x, ready) {
  const ref = (n) => JSON.stringify(n) === '["4",0]';
  let M = ['4', 0];
  if ((x.detail ?? st.fx?.detail ?? true) && ready('detail')) { wf['52'] = { class_type: 'LoraLoaderModelOnly', inputs: { model: M, lora_name: ILL_FAMILY(st) ? 'detailer-il.safetensors' : 'add-detail-xl.safetensors', strength_model: x.detailW ?? st.fx?.detailW ?? (ILL_FAMILY(st) ? 0.5 : 1) } }; M = ['52', 0]; }   // Detail Tweaker XL works in [-3, 3]
  const speed = x.speed && ready('speed') && (st.steps || 28) > 12;
  if (speed) { wf['50'] = { class_type: 'LoraLoaderModelOnly', inputs: { model: M, lora_name: 'dmd2_sdxl_4step_lora_fp16.safetensors', strength_model: 1 } }; M = ['50', 0]; }
  for (const [id, n] of Object.entries(wf)) if (id !== '50' && id !== '52' && n.inputs && ref(n.inputs.model)) n.inputs.model = M;   // (not the LoRA nodes themselves)
  if (speed) for (const id of ['3', '32']) { const k = wf[id]?.inputs; if (!k) continue; Object.assign(k, { sampler_name: 'lcm', scheduler: 'normal', cfg: 1.5, steps: id === '3' ? 8 : 6 }); }   // DMD2: LCM, 8 steps, CFG 1.4-1.8
  if (x.styleRef && ready('styleref')) {   // copy the look of a picture (IP-Adapter Plus, "style transfer")
    wf['55'] = { class_type: 'IPAdapterModelLoader', inputs: { ipadapter_file: 'ip-adapter-plus_sdxl_vit-h.safetensors' } };
    wf['56'] = { class_type: 'CLIPVisionLoader', inputs: { clip_name: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors' } };
    wf['57'] = { class_type: 'LoadImage', inputs: { image: x.styleRef } };
    const base = wf['3'].inputs.model;
    wf['58'] = { class_type: 'IPAdapterAdvanced', inputs: { model: base, ipadapter: ['55', 0], image: ['57', 0], clip_vision: ['56', 0], weight: x.styleWeight ?? 0.8, weight_type: 'style transfer', combine_embeds: 'concat', start_at: 0, end_at: 1, embeds_scaling: 'V only' } };
    for (const id of ['3', '32']) if (wf[id] && JSON.stringify(wf[id].inputs.model) === JSON.stringify(base)) wf[id].inputs.model = ['58', 0];
  }
  if (x.pose && ready('pose')) {   // copy the pose of a picture (DWPose skeleton + ControlNet Union ProMax, openpose mode)
    wf['60'] = { class_type: 'LoadImage', inputs: { image: x.pose } };
    wf['61'] = { class_type: 'DWPreprocessor', inputs: { image: ['60', 0], detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable', resolution: 1024, bbox_detector: 'yolox_l.onnx', pose_estimator: 'dw-ll_ucoco_384_bs5.torchscript.pt' } };
    wf['62'] = { class_type: 'ControlNetLoader', inputs: { control_net_name: 'controlnet-union-sdxl-promax.safetensors' } };
    wf['63'] = { class_type: 'SetUnionControlNetType', inputs: { control_net: ['62', 0], type: 'openpose' } };
    wf['64'] = { class_type: 'ControlNetApplyAdvanced', inputs: { positive: wf['3'].inputs.positive, negative: wf['3'].inputs.negative, control_net: ['63', 0], image: ['61', 0], strength: x.poseW ?? 0.85, start_percent: 0, end_percent: 0.8, vae: ['4', 2] } };
    wf['3'].inputs.positive = ['64', 0]; wf['3'].inputs.negative = ['64', 1];
  }
  if ((x.negemb ?? st.fx?.negemb ?? true) && ready('negemb') && wf['7']) wf['7'].inputs.text = `embedding:${ILL_FAMILY(st) ? 'aidxlv05_neg' : 'negativeXL_D'}, ` + wf['7'].inputs.text;   // negative embeddings: anime / photo
  return speed;
}
function userTune(wf, x = {}) {   // your own numbers from the picture dialog: blank = the model's recommendation
  const k = wf['3']?.inputs; if (!k || !x) return;
  if (+x.steps > 0) k.steps = Math.min(80, Math.round(+x.steps));
  if (+x.cfg > 0) k.cfg = Math.min(20, +x.cfg);
  if (x.sampler) k.sampler_name = x.sampler; if (x.scheduler) k.scheduler = x.scheduler;
  if (x.seed !== undefined && x.seed !== null && String(x.seed).trim() !== '' && !isNaN(+x.seed)) k.seed = Math.abs(Math.floor(+x.seed)) % 1e15;
  const f = wf['32']?.inputs; if (f) { if (x.sampler) f.sampler_name = x.sampler; if (x.scheduler) f.scheduler = x.scheduler; if (+x.cfg > 0) f.cfg = k.cfg; if (+x.fixDenoise > 0) f.denoise = Math.min(0.8, +x.fixDenoise); }
  if (x.faceFix === false && wf['34']) { for (const id of ['30', '31', '32', '33', '34']) delete wf[id]; wf['9'].inputs.images = ['8', 0]; }
  if (wf['23'] && +x.faceWeight > 0) wf['23'].inputs.weight = Math.min(1.2, +x.faceWeight);
}
function applyVae(wf, ready, on = true) {   // the fixed SDXL VAE: no black / NaN pictures in half precision, less VRAM (AMD)
  if (!on || !ready('vaefix')) return;
  wf['51'] = { class_type: 'VAELoader', inputs: { vae_name: 'sdxl_vae_fp16_fix.safetensors' } };
  for (const n of Object.values(wf)) for (const k of ['vae']) if (n.inputs && JSON.stringify(n.inputs[k]) === '["4",2]') n.inputs[k] = ['51', 0];
}

if (typeof module !== 'undefined' && module.exports) module.exports = { HARSH_LIGHT, ILL_FAMILY, shotOf, portraitLight, tuneShot, hiresPass, applyFx, userTune, applyVae };
