// NIGHTDECK media extras: add-ons, face reference, enhance/upscale, expressions, auto selfies, scene backgrounds.

let ADDONS = [];
const addonOk = (id) => !!ADDONS.find(a => a.id === id)?.installed;
async function loadAddons() {
  try { ADDONS = await fetch('/api/addons').then(r => r.json()); } catch (e) {}
  renderAddons();
  if (ADDONS.some(a => a.dl?.state === 'downloading')) setTimeout(loadAddons, 2500);
}
function renderAddons() {
  const box = $('#addonList'); if (!box) return;
  const missing = ADDONS.filter(a => !a.installed && a.dl?.state !== 'downloading');
  box.innerHTML = ADDONS.map(a => {
    const d = a.dl;
    const right = a.installed ? '<span class="pill ok">✓ installed</span>'
      : d?.state === 'downloading' ? `<div class="pbar"><i style="width:${((d.progress || 0) * 100).toFixed(1)}%"></i></div><small>${esc(d.phase || '')}</small>`
      : `<button class="primary sm" data-ainst="${a.id}">⬇ ${a.mb >= 1000 ? (a.mb / 1000).toFixed(1) + ' GB' : a.mb + ' MB'}</button>${d?.state === 'error' ? `<small class="err">${esc(d.error || '')}</small>` : ''}`;
    return `<div class="stylerow"><div><b>${esc(a.name)}</b><p class="hint">${esc(a.desc)}</p>${a.tips ? `<details class="stylemore"><summary>How to use it</summary><p class="hint">${esc(a.tips)}</p></details>` : ''}</div><div class="sr">${right}</div></div>`;
  }).join('') + (missing.length > 1 ? `<button class="primary" id="addonAll">⬇ Install all (${missing.map(a => a.mb).reduce((x, y) => x + y, 0) >= 1000 ? (missing.map(a => a.mb).reduce((x, y) => x + y, 0) / 1000).toFixed(1) + ' GB' : missing.map(a => a.mb).reduce((x, y) => x + y, 0) + ' MB'})</button>` : '');
  const go = async (ids) => { await fetch('/api/addons/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }); loadAddons(); };
  box.querySelectorAll('[data-ainst]').forEach(b => b.onclick = () => { b.disabled = true; go([b.dataset.ainst]); });
  const all = $('#addonAll'); if (all) all.onclick = () => { all.disabled = true; go(missing.map(a => a.id)); };
}

// ---------- face reference (IP-Adapter): her avatar, uploaded once ----------
const faceRefs = {};
async function faceRefFor(c) {
  if (!c?.avatar || !addonOk('face')) return null;
  if (faceRefs[c.file]) return faceRefs[c.file];
  const { name } = await uploadToComfy(c.avatar, `face_${c.file.replace(/[^\w]/g, '_')}.png`);
  return (faceRefs[c.file] = name);
}

// ---------- enhance (hi-res fix) & upscale ----------
function mediaMeta(url) {
  const g = gallery.find(x => x.url === url); if (g) return g;
  for (const m of msgs) for (const x of (m.media || [])) if (x.url === url) return { ...x, char: m.who || cur?.file };
  return { url };
}
async function enhanceImage(url, mode) {
  const meta = mediaMeta(url), styleId = styleById(meta.style || S.style).id, st = styleById(styleId);
  const { name, blob } = await uploadToComfy(url);
  const bmp = await createImageBitmap(blob);
  let wf;
  if (mode === 'upscale') {
    wf = { '1': { class_type: 'LoadImage', inputs: { image: name } },
      '2': { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x4plus_anime_6B.pth' } },
      '3': { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['2', 0], image: ['1', 0] } },
      '4': { class_type: 'ImageScaleBy', inputs: { image: ['3', 0], upscale_method: 'lanczos', scale_by: 0.5 } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/up', images: ['4', 0] } } };
  } else {   // re-draw at 1.5x with low denoise: sharper face, eyes, hands and details
    const pos = meta.prompt || stylePos(styleId), scale = Math.min(1.5, 2048 / Math.max(bmp.width, bmp.height));
    const clip = st.clipSkip > 1 ? ['10', 0] : ['4', 1];
    wf = { '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: st.file } },
      '1': { class_type: 'LoadImage', inputs: { image: name } },
      '2': { class_type: 'ImageScaleBy', inputs: { image: ['1', 0], upscale_method: 'lanczos', scale_by: scale } },
      '5': { class_type: 'VAEEncode', inputs: { pixels: ['2', 0], vae: ['4', 2] } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: pos + ', highly detailed face, detailed eyes, detailed hands, sharp focus', clip } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: `${styleNeg(styleId)}, ${SAFE_NEG}`, clip } },
      '3': { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: 24, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: 0.38, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/enh', images: ['8', 0] } } };
    if (st.clipSkip > 1) wf['10'] = { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -st.clipSkip, clip: ['4', 1] } };
  }
  const out = await jobRun('image', wf, (l) => { const b = $('#lbStatus'); if (b) b.textContent = l; });
  const x = { ...out[0], prompt: meta.prompt || '', style: styleId };
  addToGallery([x], meta.char || null);
  return x;
}
function lightboxExtras(src, tag) {   // called by zoom()
  if (tag === 'VIDEO') return '';
  return `<button class="ghost" id="lbStyle" title="Keep this picture's look (not the girl) as a style card for other characters">🎨 Save style</button><button class="ghost" id="lbInfo" title="See exactly how this picture was made: prompt, model, seed, settings">📝 Prompt</button><button class="ghost" id="lbRemake" title="Draw it again with every setting: prompt, model, add-ons, steps, seed…">🎛 Remake</button><button class="ghost" id="lbAnim" title="Make a video that starts from this picture">🎬 Animate</button><button class="ghost" id="lbPortrait" title="Make this picture a character's portrait (card picture + face). Her old portrait is kept: you can switch back">👤 Portrait</button><button class="ghost" id="lbFix" title="Paint over a part (hands, outfit, face…) and redraw only that">🖌 Fix a part</button><button class="ghost" id="lbEnh" title="Re-draw sharper: face, eyes, hands">✨ Enhance</button>${addonOk('upscale') ? '<button class="ghost" id="lbUp" title="2× bigger">⬆ 2×</button>' : ''}<span id="lbStatus" class="hint"></span>`;
}
function bindLightboxExtras(src) {
  const run = async (mode, b) => {
    b.disabled = true; const st = $('#lbStatus'); st.textContent = 'Queued…';
    try { const x = await enhanceImage(src, mode); zoom(x.url, 'IMG'); toast(mode === 'upscale' ? 'Upscaled 2× · saved to gallery' : 'Enhanced · saved to gallery'); }
    catch (e) { st.textContent = '⚠️ ' + e.message; b.disabled = false; }
  };
  const e = $('#lbEnh'); if (e) e.onclick = () => run('enhance', e);
  const u = $('#lbUp'); if (u) u.onclick = () => run('upscale', u);
  const fx = $('#lbFix'); if (fx) fx.onclick = () => { $('#lightbox').hidden = true; openInpaint(src); };
  const rm = $('#lbRemake'); if (rm) rm.onclick = () => { $('#lightbox').hidden = true; remakePicture(src); };
  const pt = $('#lbPortrait'); if (pt) pt.onclick = () => { $('#lightbox').hidden = true; openUsePortrait(src); };
  const an = $('#lbAnim'); if (an) an.onclick = async () => { $('#lightbox').hidden = true; const m = mediaMeta(src), c = chars.find(x => x.file === m.char) || null;
    const o = await askVideo(src, { ctx: 'studio', char: c, title: '🎬 Animate this picture' }); if (o) animate({ url: src, char: m.char || null }, o, null); };
  const sst = $('#lbStyle'); if (sst) sst.onclick = () => { $('#lightbox').hidden = true; saveStyleCard(src); };
  const inf = $('#lbInfo'); if (inf) inf.onclick = () => { $('#lightbox').hidden = true; showRecipe(src); };
}

// ---------- 🎛 remake: any picture (auto ones too: moments, chat pictures, backgrounds, Glimmer) back through the full picture dialog ----------
async function pngPrompt(src) {   // read the 'prompt' text chunk ComfyUI writes into its PNGs
  try { const b = new Uint8Array(await (await fetch(src)).arrayBuffer()); if (b[1] !== 0x50) return null; const dv = new DataView(b.buffer); let i = 8;
    while (i < b.length - 12) { const len = dv.getUint32(i), type = String.fromCharCode(...b.slice(i + 4, i + 8));
      if (type === 'tEXt') { const d = b.slice(i + 8, i + 8 + len), z = d.indexOf(0), key = new TextDecoder().decode(d.slice(0, z)); if (key === 'prompt') return JSON.parse(new TextDecoder().decode(d.slice(z + 1))); }
      if (type === 'IEND') break; i += 12 + len; } } catch (e) {}
  return null;
}
// ---------- 📝 the recipe of a picture: everything ComfyUI saved inside it ----------
async function showRecipe(src) {
  const wf = await pngPrompt(src), meta = mediaMeta(src);
  if (!wf) return sheet(`<h3>📝 How this picture was made</h3><p class="hint">This file carries no recipe (it was not made by ComfyUI, or it was edited/converted).</p>${meta.prompt ? `<label class="glabel">Prompt we noted<textarea readonly rows="5">${esc(meta.prompt)}</textarea></label>` : ''}<div class="row end"><button class="primary" onclick="closeSheet()">Close</button></div>`);
  const by = (t) => Object.entries(wf).filter(([, n]) => n.class_type === t).map(([id, n]) => ({ id, ...n.inputs }));
  const k = wf['3']?.inputs || by('KSampler')[0] || {}, pos = wf['6']?.inputs?.text || '', neg = wf['7']?.inputs?.text || '', ck = wf['4']?.inputs?.ckpt_name || by('CheckpointLoaderSimple')[0]?.ckpt_name || '?';
  const lat = wf['5']?.inputs || {}, st = typeof STY !== 'undefined' ? STY.find(x => x.file === ck) : null;
  const loras = by('LoraLoader').concat(by('LoraLoaderModelOnly')).map(l => `${String(l.lora_name).split(/[\\/]/).pop()} (${l.strength_model ?? l.strength ?? 1})`);
  const extras = [loras.length && `LoRAs: ${loras.join(', ')}`, wf['23'] && `Face lock (IP-Adapter) ${wf['23'].inputs.weight}`, wf['34'] && `Face fix pass (redraw ${wf['32']?.inputs?.denoise ?? '?'})`,
    wf['45'] && `Hi-res pass${wf['44']?.inputs?.steps ? ` (${wf['44'].inputs.steps} steps, denoise ${wf['44'].inputs.denoise})` : ''}`, wf['51'] && 'Fixed VAE', wf['58'] && `Style from a picture (${wf['58']?.inputs?.weight ?? ''})`, wf['64'] && 'Pose from a picture',
    /embedding:/i.test(neg) && 'Negative embeddings'].filter(Boolean);
  const row = (a, b) => `<tr><td>${a}</td><td>${esc(String(b))}</td></tr>`;
  sheet(`<h3>📝 How this picture was made</h3>
    <table class="recipe">${row('Model', st ? `${st.name} (${ck})` : ck)}${row('Size', `${lat.width || '?'} × ${lat.height || '?'}`)}${row('Seed', k.seed ?? '?')}${row('Steps · CFG', `${k.steps ?? '?'} · ${k.cfg ?? '?'}`)}${row('Sampler', `${k.sampler_name || '?'} · ${k.scheduler || '?'}`)}${extras.length ? row('Add-ons', extras.join(' · ')) : ''}</table>
    <label class="glabel">Prompt <button class="ghost sm" data-copy="pos">Copy</button><textarea id="rcPos" readonly rows="6">${esc(pos)}</textarea></label>
    <label class="glabel">Negative prompt <button class="ghost sm" data-copy="neg">Copy</button><textarea id="rcNeg" readonly rows="3">${esc(neg)}</textarea></label>
    <div class="row end"><button class="ghost" id="rcStyle">🎨 Save style</button><button class="ghost" id="rcSeed">Copy seed</button><button class="ghost" onclick="closeSheet()">Close</button><button class="primary" id="rcRemake">🎛 Remake with this</button></div>`);
  const cp = async (t, what) => { try { await navigator.clipboard.writeText(t); toast(`${what} copied`); } catch (e) { toast('Could not copy: select the text and copy it'); } };
  document.querySelector('[data-copy="pos"]').onclick = (e) => { e.preventDefault(); cp(pos, 'Prompt'); };
  document.querySelector('[data-copy="neg"]').onclick = (e) => { e.preventDefault(); cp(neg, 'Negative prompt'); };
  $('#rcSeed').onclick = () => cp(String(k.seed ?? ''), 'Seed');
  $('#rcRemake').onclick = () => { closeSheet(); remakePicture(src); };
  $('#rcStyle').onclick = () => { closeSheet(); saveStyleCard(src); };
}
async function remakePicture(src) {
  const meta = mediaMeta(src), c = meta.char ? chars.find(x => x.file === meta.char) : null;
  const png = await pngPrompt(src);   // ComfyUI keeps the whole recipe inside every picture it saves
  const ck = png?.['4']?.inputs?.ckpt_name, fromPng = ck && STY.find(x => x.file === ck);
  const st = styleById(meta.style || fromPng?.id || S.style); let base = String(meta.prompt || png?.['6']?.inputs?.text || '').trim(); const q = stylePos(st.id);
  if (q && base.startsWith(q)) base = base.slice(q.length).replace(/^\s*,\s*/, '');
  base = base.replace(/,\s*\((soft even lighting|clear face)[^)]*\)(,\s*\([^)]*\))*(,\s*centered composition)?/gi, '').replace(/,\s*adult\s*$/i, '').trim();   // our automatic additions come back on their own
  const qs = new Set(q.split(',').map(t => t.trim().toLowerCase()).concat(['adult']));   // the quality words are put back in front by the dialog: keep each tag once
  base = [...new Set(base.split(',').map(t => t.trim()).filter(t => t && !qs.has(t.toLowerCase())))].join(', ');
  if (!base && c) base = `solo, 1girl, ${await charTags(c)}, upper body, looking at viewer`;
  const seed = png?.['3']?.inputs?.seed;
  const img = new Image(); img.src = src; try { await img.decode(); } catch (e) {}
  const w = img.naturalWidth, h = img.naturalHeight, size = !w ? '832x1216' : w > h * 1.15 ? '1216x832' : h > w * 1.15 ? '832x1216' : '1024x1024';
  const wait = genDialog({ kind: 'image', ctx: c ? 'chat' : 'studio', title: '🎛 Remake this picture', base, size, char: c, style: st.id, ideas: !base, go: '🎨 Remake' });
  const sd = document.querySelector('#gdFxD [data-t="seed"]'); if (sd && seed != null) { sd.placeholder = `random`; sd.title = `This picture's seed was ${seed}`;
    const b = document.createElement('button'); b.className = 'ghost sm'; b.type = 'button'; b.textContent = `Use its seed`; b.onclick = () => { sd.value = seed; }; sd.after(b); }
  const o = await wait; if (!o) return;
  toast('Queued: the new version lands in your gallery');
  const res = await runImages(o, () => {}); const ok = res.filter(Boolean);
  if (ok.length) { addToGallery(ok, c?.file || null); zoom(ok[0].url, 'IMG'); } else toast('⚠️ The remake failed');
}

// ---------- 🖌 fix a part: paint over it, describe what it should be, only that part is redrawn (inpainting) ----------
async function openInpaint(src) {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight, meta = mediaMeta(src);
  sheet(`<h3>🖌 Fix a part</h3><p class="hint">Paint over what should change (hands, an outfit piece, the face, the background…). Only the painted part is redrawn.</p>
    <div class="ipwrap"><canvas id="ipC" width="${W}" height="${H}"></canvas></div>
    <div class="row wrap" style="gap:10px;align-items:center"><label>Brush <input type="range" id="ipSize" min="10" max="160" value="${Math.round(W / 14)}"></label><button class="ghost sm" id="ipClear">Clear</button>
      <label>Change <select id="ipStr"><option value="0.55">a little</option><option value="0.8" selected>clearly</option><option value="1">completely</option></select></label></div>
    <label class="glabel">What should be there? <small>(tags; empty = the same, but better)</small><input id="ipPrompt" placeholder="e.g. detailed hands, holding a wine glass / red dress / smiling"></label>
    <div class="row end"><button class="ghost" id="ipNo">Cancel</button><button class="primary" id="ipGo">🖌 Redraw the painted part</button></div><p class="hint" id="ipSt"></p>`, 'gen');
  const c = $('#ipC'), g = c.getContext('2d'), mask = document.createElement('canvas'); mask.width = W; mask.height = H; const mg = mask.getContext('2d');
  const draw = () => { g.clearRect(0, 0, W, H); g.drawImage(img, 0, 0); g.globalAlpha = 0.45; g.drawImage(mask, 0, 0); g.globalAlpha = 1; };
  draw(); let down = false;
  const at = (e) => { const r = c.getBoundingClientRect(), p = e.touches ? e.touches[0] : e; return [(p.clientX - r.left) * W / r.width, (p.clientY - r.top) * H / r.height]; };
  const paint = (e) => { if (!down) return; e.preventDefault(); const [x, y] = at(e); mg.fillStyle = '#ff3b6b'; mg.beginPath(); mg.arc(x, y, +$('#ipSize').value / 2, 0, Math.PI * 2); mg.fill(); draw(); };
  c.onpointerdown = (e) => { down = true; c.setPointerCapture?.(e.pointerId); paint(e); }; c.onpointermove = paint; c.onpointerup = c.onpointercancel = () => { down = false; };
  $('#ipClear').onclick = () => { mg.clearRect(0, 0, W, H); draw(); };
  $('#ipNo').onclick = closeSheet;
  $('#ipGo').onclick = async () => {
    const px = mg.getImageData(0, 0, W, H).data; let any = false; for (let i = 3; i < px.length; i += 16) if (px[i]) { any = true; break; } if (!any) return toast('Paint over the part to fix first');
    // the picture with the painted part made transparent: ComfyUI reads transparency as the mask
    const out = document.createElement('canvas'); out.width = W; out.height = H; const og = out.getContext('2d'); og.drawImage(img, 0, 0); og.globalCompositeOperation = 'destination-out'; og.drawImage(mask, 0, 0);
    const blob = await new Promise(r => out.toBlob(r, 'image/png'));
    const fd = new FormData(); fd.append('image', blob, `fix_${Date.now()}.png`); fd.append('overwrite', 'true');
    const up = await fetch('/comfy/upload/image', { method: 'POST', body: fd }).then(r => r.json()); const name = up.subfolder ? `${up.subfolder}/${up.name}` : up.name;
    const styleId = styleById(meta.style || S.style).id, st = styleById(styleId), clip = st.clipSkip > 1 ? ['10', 0] : ['4', 1];
    const want = $('#ipPrompt').value.trim(), pos = `${stylePos(styleId)}, ${want ? want + ', ' : ''}${meta.prompt ? meta.prompt.slice(0, 600) : ''}, detailed hands, detailed face`;
    const wf = { '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: st.file } }, '1': { class_type: 'LoadImage', inputs: { image: name } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: pos, clip } }, '7': { class_type: 'CLIPTextEncode', inputs: { text: `${styleNeg(styleId)}, ${SAFE_NEG}`, clip } },
      '11': { class_type: 'GrowMask', inputs: { mask: ['1', 1], expand: 6, tapered_corners: true } },
      '20': { class_type: 'InpaintModelConditioning', inputs: { positive: ['6', 0], negative: ['7', 0], vae: ['4', 2], pixels: ['1', 0], mask: ['11', 0], noise_mask: true } },
      '3': { class_type: 'KSampler', inputs: { seed: Math.floor(Math.random() * 1e15), steps: st.steps || 28, cfg: st.cfg || 5, sampler_name: st.sampler || 'euler_ancestral', scheduler: st.scheduler || 'normal', denoise: +$('#ipStr').value, model: ['4', 0], positive: ['20', 0], negative: ['20', 1], latent_image: ['20', 2] } },
      '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
      '12': { class_type: 'ImageCompositeMasked', inputs: { destination: ['1', 0], source: ['8', 0], x: 0, y: 0, resize_source: false, mask: ['11', 0] } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/fix', images: ['12', 0] } } };
    if (st.clipSkip > 1) wf['10'] = { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -st.clipSkip, clip: ['4', 1] } };
    const ready = (id) => addonOk(id); applyFx(wf, st, { speed: false }, ready); applyVae(wf, ready, st.fx?.vaefix ?? true);
    $('#ipGo').disabled = true;
    try { const o = await jobRun('image', wf, (l) => { const e = $('#ipSt'); if (e) e.textContent = l; }); const x = { ...o[0], prompt: meta.prompt || '', style: styleId }; addToGallery([x], meta.char || null); closeSheet(); zoom(x.url, 'IMG'); toast('🖌 Fixed · saved to gallery'); }
    catch (e) { const el = $('#ipSt'); if (el) el.textContent = '⚠️ ' + e.message; $('#ipGo').disabled = false; }
  };
}
// ---------- expressions: mood avatars ----------
const EXPRESSIONS = {
  neutral: 'calm, slight smile', happy: 'happy, smile, open mouth, sparkling eyes', flirty: 'seductive smile, half-closed eyes, blush, looking at viewer',
  shy: 'shy, blush, looking away, embarrassed', annoyed: 'annoyed, frown, pout, crossed arms', angry: 'angry, glaring, furrowed brow, clenched teeth',
  sad: 'sad, teary eyes, frown, looking down', surprised: 'surprised, wide eyes, open mouth',
};
const MOOD_TO_EXPR = { neutral: 'neutral', happy: 'happy', playful: 'happy', excited: 'happy', flirty: 'flirty', aroused: 'flirty', shy: 'shy', annoyed: 'annoyed', bored: 'annoyed',
  angry: 'angry', jealous: 'angry', sad: 'sad', hurt: 'sad', curious: 'surprised' };
const exprCache = {};
async function loadExpressions(file) {
  if (exprCache[file]) return exprCache[file];
  try { exprCache[file] = await fetch('/api/expressions/' + encodeURIComponent(file)).then(r => r.json()); } catch (e) { exprCache[file] = {}; }
  return exprCache[file];
}
function exprAvatar() { return null; }   // mood avatars retired: her portrait everywhere

// ---------- auto selfies ----------
async function autoSelfie(target, ch, asked = false) {
  if ((!S.autoPics && !asked) || !cur || !ch) return;
  const recent = msgs.slice(-7); if (!asked && recent.some(m => m.media?.length)) return;   // not too often
  try {
    const opts = await aiOptions('image', 'chat', ''); const pick = opts[Math.floor(Math.random() * Math.min(2, opts.length))]; if (!pick) return;
    const styleId = preferredStyle('chat');
    const o = { pos: `${stylePos(styleId)}, ${pick.prompt}`, neg: styleNeg(styleId), w: 832, h: 1216, count: 1, style: styleId, face: addonOk('face') && ch.avatar ? ch : null };
    const msg = { role: 'char', who: isGroup() ? ch.file : undefined, text: `*${ch.name} sends you a picture.*`, media: [{ kind: 'job', label: 'Taking a picture…' }], auto: true };
    const file = cur.file, chatId = curChat;
    msgs.push(msg); renderMsgs();
    const res = await runImages(o, (i, x) => { msg.media[i] = x || { kind: 'job', label: '⚠️ failed' }; if (curChat === chatId) renderMsgs(); });
    msg.media = res.filter(Boolean);
    if (!msg.media.length) { const i = msgs.indexOf(msg); if (i >= 0) msgs.splice(i, 1); }
    else addToGallery(msg.media, ch.file);
    if (curChat === chatId && cur?.file === file) { renderMsgs(); saveChat(); }
  } catch (e) { /* skip quietly */ }
}

// ---------- scene backgrounds ----------
let bgBusy = null;
const placeKey = (p) => String(p || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
function applyBackdrop() {
  if (!cur) return;
  const st = chatState, bg = st?.bgs?.[placeKey(st.location)];
  const cover = cur.data?.extensions?.nightdeck?.cover;
  const src = (S.autoBg && bg) || cover || cur.avatar;
  $('#backdrop').style.backgroundImage = src ? `url("${src}")` : 'none';
  $('#backdrop').classList.toggle('scene', !!(S.autoBg && bg));
}
async function placeChanged() {
  if (!S.autoBg || !chatState?.location) return applyBackdrop();
  const key = placeKey(chatState.location); chatState.bgs ||= {};
  if (chatState.bgs[key] || bgBusy === key) return applyBackdrop();
  bgBusy = key; const chatId = curChat;
  try {
    const styleId = preferredStyle('chat');
    const pos = `${stylePos(styleId)}, scenery, no humans, ${chatState.location}, detailed background, atmospheric lighting, depth of field, wide shot`;
    const out = await jobRun('image', sdxlWF(pos, styleNeg(styleId) + ', 1girl, people, person, character', 1216, 832, styleId), () => {});
    if (curChat === chatId && out[0]?.url) { chatState.bgs[key] = out[0].url; saveChat(); applyBackdrop(); }
  } catch (e) {} finally { bgBusy = null; }
}

// ---------- settings toggles ----------
if (S.autoPics === undefined) S.autoPics = true;
if (S.autoBg === undefined) S.autoBg = true;
function bindMediaSettings() {
  const a = $('#setAutoPics'), b = $('#setAutoBg');
  if (a) { a.checked = !!S.autoPics; a.onchange = () => { S.autoPics = a.checked; saveSettings(); }; }
  if (b) { b.checked = !!S.autoBg; b.onchange = () => { S.autoBg = b.checked; saveSettings(); applyBackdrop(); }; }
  for (const [id, key] of [['setTextFirst', 'textFirst'], ['setRpgNarrate', 'rpgNarrate'], ['setSharedMem', 'sharedMemory'], ['setFx', 'fx'], ['setSfx', 'sfx']]) { const x = $('#' + id); if (x) { x.checked = S[key] !== false; x.onchange = () => { S[key] = x.checked; saveSettings(); }; } }
}
bindMediaSettings();
loadAddons();

// ---------- backups ----------
async function loadBackups() {
  const box = $('#bkList'); if (!box) return;
  const j = await fetch('/api/backups').then(r => r.json()).catch(() => null); if (!j) return;
  $('#bkDir').textContent = j.busy ? 'Backing up…' : `Saved in ${j.dir}`;
  box.innerHTML = j.list.slice(0, 12).map(b => `<div class="stylerow"><div><b>${new Date(b.t).toLocaleString()}</b> <small>${b.name.includes('-manual') ? 'manual' : b.name.includes('before-restore') ? 'before restore' : 'automatic'} · ${b.mb} MB</small></div>
    <div class="sr"><button class="ghost sm" data-restore="${esc(b.name)}">Restore</button></div></div>`).join('') || '<p class="hint">No backups yet. The first automatic one runs a minute after start.</p>';
  box.querySelectorAll('[data-restore]').forEach(b => b.onclick = async () => {
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Replace current data? Tap again'; return; }
    b.disabled = true; b.textContent = 'Restoring…';
    const r = await fetch('/api/backups/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: b.dataset.restore }) }).then(r => r.json()).catch(e => ({ error: e.message }));
    if (r.error) { toast('⚠️ ' + r.error); b.disabled = false; b.textContent = 'Restore'; return; }
    toast('Restored. Reloading…'); setTimeout(() => location.reload(), 1200);
  });
}
$('#bkNow') && ($('#bkNow').onclick = async () => { const b = $('#bkNow'); b.disabled = true; b.textContent = 'Backing up…'; const r = await fetch('/api/backups', { method: 'POST' }).then(r => r.json()).catch(e => ({ error: e.message })); b.disabled = false; b.textContent = '💾 Back up now'; toast(r.error ? '⚠️ ' + r.error : '✓ Backup saved'); loadBackups(); });
loadBackups();


// ---------- shared: a picture full screen, and the 🕘 versions window (story pictures and card portraits use the same one) ----------
function bigView(url, { cap = '', acts = [], onAct = null } = {}) {   // acts: [[id, label]]
  const lb = document.createElement('div'); lb.className = 'alight';
  lb.innerHTML = `<img src="${esc(url)}">${cap ? `<p>${esc(cap)}</p>` : ''}<div class="row"><a class="ghost sm" href="${esc(url)}" download>⬇ Save</a>${acts.map(([k, l]) => `<button class="ghost sm" data-act="${k}">${esc(l)}</button>`).join('')}<button class="ghost sm">✕ Close</button></div>`;
  lb.onclick = (e) => { if (e.target.tagName === 'A') return; lb.remove(); const k = e.target.dataset?.act; if (k && onAct) onAct(k); };
  document.body.appendChild(lb); return lb;
}
// list: [{ url, at, style, now }] (the one in use first). onUse / onDelete: async (url) => error text or null; then reopen() redraws it
function versionSheet({ title, hint = '', list, onUse, onDelete, onGallery, reopen }) {
  const when = (t) => t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'earlier';
  list = list.filter(v => v.url);
  sheet(`<h3>${esc(title)}</h3><p class="hint">${esc(hint)}Tap a picture to see it big. Deleted pictures go to the trash folder (Settings → Cleanup empties it).</p>
    <div class="verlist">${list.map((v, k) => `<figure class="vitem ${v.now ? 'now' : ''}"><img loading="lazy" src="${esc(v.url)}" data-big="${esc(v.url)}" data-nozoom>
      <figcaption>${v.now ? '<b>✓ In use</b>' : `<span>${k === 1 ? 'Previous' : 'Older'}</span>`}<small>${esc(when(v.at))}${v.style ? ' · ' + esc(v.style) : ''}</small>
      <div class="row">${v.now ? '' : `<button class="primary sm" data-use="${esc(v.url)}">Use this</button>`}${v.now && !onDelete.current ? '' : `<button class="ghost sm vdel" data-del="${esc(v.url)}" ${v.now && list.length < 2 ? 'disabled title="The only picture: make a new one first"' : ''}>🗑</button>`}</div></figcaption></figure>`).join('')}</div>
    ${list.length < 2 ? '<p class="hint">No older versions yet: from now on the old picture is kept each time it is replaced.</p>' : ''}
    <div class="row end">${onGallery ? '<button class="ghost" id="vGal">🖼 From gallery</button>' : ''}<button class="ghost" onclick="closeSheet()">Close</button></div>`);
  const box = document.querySelector('.verlist'); if (!box) return;
  if (onGallery) $('#vGal').onclick = onGallery;
  box.querySelectorAll('img[data-big]').forEach(im => im.onclick = () => bigView(im.dataset.big));
  const run = async (fn, url) => {
    box.querySelectorAll('button').forEach(b => b.disabled = true);
    const err = await fn(url).catch(e => e.message);
    if (err) { toast('⚠️ ' + err); box.querySelectorAll('button').forEach(b => b.disabled = false); return; }
    reopen();
  };
  box.querySelectorAll('[data-use]').forEach(b => b.onclick = () => run(onUse, b.dataset.use));
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = '🗑 Delete?'; setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = '🗑'; } }, 4000); return; }
    run(onDelete, b.dataset.del);
  });
}
// ---------- 👤 use any picture as a character's portrait (her old portraits are kept as versions) ----------
async function portraitSlot(c) {   // a story character's portrait lives in her story's pictures; others on her card
  const nd = c?.data?.extensions?.nightdeck || {};
  if (nd.story) { const p = await fetch(`/api/stories/${nd.story}/play`).then(r => r.json()).catch(() => null);
    const name = (p?.cast || []).find(x => x.file === c.file)?.name || c.name, qi = (p?.assets?.queue || []).findIndex(a => a.k === 'portrait' && a.who === name);
    if (qi >= 0) return { story: nd.story, play: p, qi }; }
  return { card: c.file };
}
async function setPortrait(c, url) {
  const slot = await portraitSlot(c);
  const j = slot.story
    ? await fetch(`/api/stories/${slot.story}/version`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ qi: slot.qi, url, op: 'adopt' }) }).then(r => r.json()).catch(e => ({ error: e.message }))
    : await fetch('/api/cards/portrait', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file: c.file, url, op: 'set' }) }).then(r => r.json()).catch(e => ({ error: e.message }));
  if (j.error) throw new Error(j.error);
  if (typeof faceRefs === 'object') delete faceRefs[c.file];
  await loadChars().catch(() => {});
  return slot;
}
async function openPortraitVersions(file) {
  const c = chars.find(x => x.file === file); if (!c) return;
  const slot = await portraitSlot(c);
  if (slot.story) { ASSET_CUR = { id: slot.story, s: slot.play }; return openVersions(slot.qi); }
  const j = await fetch('/api/cards/portrait', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file, op: 'list' }) }).then(r => r.json()).catch(() => ({}));
  const call = (op) => async (url) => { const r = await fetch('/api/cards/portrait', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ file, url, op }) }).then(r => r.json());
    if (r.error) return r.error; if (op === 'use') { delete faceRefs[file]; await loadChars().catch(() => {}); } toast(op === 'use' ? `✓ ${c.name}'s old portrait is back` : '🗑 Deleted'); return null; };
  versionSheet({ title: `🕘 ${c.name}'s portraits`, hint: c.avatar ? 'The one in use is her card picture and face. ' : 'She has no picture yet: 🖼 From gallery gives her one. ', list: [...(c.avatar ? [{ url: c.avatar + '?t=' + Date.now(), at: j.now?.at, now: true }] : []), ...(j.versions || [])],
    onUse: call('use'), onDelete: call('delete'), reopen: () => openPortraitVersions(file),
    onGallery: async () => { const u = await pickFromGallery({ title: `🖼 A new portrait for ${c.name}`, char: file }); if (u) { try { await setPortrait(c, u); toast(`👤 New portrait for ${c.name} (the old one is kept)`); } catch (e) { toast('⚠️ ' + e.message); } } openPortraitVersions(file); } });
}
function openUsePortrait(src) {
  const meta = mediaMeta(src), guess = meta.char || (typeof cur !== 'undefined' && cur?.file) || null;
  const list = chars.filter(c => !isGroup(c) && /\.png$/i.test(c.file)).sort((a, b) => (b.file === guess) - (a.file === guess));
  const pick = () => {
    sheet(`<h3>👤 Use as whose portrait?</h3><div class="row" style="gap:10px;align-items:flex-start"><img src="${src}" style="width:84px;border-radius:10px" data-nozoom><p class="hint">Pick her. This picture becomes her card picture (Home, chats, gacha) and the face her new pictures copy. Her current portrait is kept, so you can switch back.</p></div>
      ${list.length > 8 ? '<input id="upFind" placeholder="Search…" style="width:100%;margin:8px 0">' : ''}
      <div class="uplist">${list.map(c => `<button class="upchar ${c.file === guess ? 'guess' : ''}" data-f="${esc(c.file)}">${c.avatar ? `<img src="${c.avatar}" data-nozoom>` : '<i>?</i>'}<span>${esc(c.name)}</span></button>`).join('')}</div>
      <div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button></div>`);
    const f = $('#upFind'); if (f) f.oninput = () => document.querySelectorAll('.upchar').forEach(b => b.hidden = !b.textContent.toLowerCase().includes(f.value.toLowerCase()));
    document.querySelectorAll('.upchar').forEach(b => b.onclick = () => confirmIt(chars.find(c => c.file === b.dataset.f)));
  };
  const confirmIt = (c) => {
    if (!c) return;
    sheet(`<h3>👤 Make this ${esc(c.name)}'s portrait?</h3>
      <div class="row" style="gap:12px;justify-content:center;align-items:center"><figure class="vitem" style="width:120px">${c.avatar ? `<img src="${c.avatar}" data-nozoom>` : '<div class="ini" style="aspect-ratio:2/3;display:grid;place-items:center">?</div>'}<figcaption><small>${c.avatar ? 'Now (kept)' : 'No picture yet'}</small></figcaption></figure><b>→</b><figure class="vitem now" style="width:120px"><img src="${src}" data-nozoom><figcaption><small>New</small></figcaption></figure></div>
      <p class="hint">Pictures already made of her stay as they are; new ones copy this face. To switch back later: 🕘 on her portrait in the story's 🖼 Assets, or the 🕘 button here.</p>
      <div class="row end"><button class="ghost" id="upBack">← Someone else</button><button class="ghost" id="upVers">🕘 Her portraits</button><button class="primary" id="upGo">👤 Make it her portrait</button></div>`);
    $('#upBack').onclick = pick; $('#upVers').onclick = () => openPortraitVersions(c.file);
    $('#upGo').onclick = async () => {
      const b = $('#upGo'); b.disabled = true; b.textContent = 'Saving…';
      try { await setPortrait(c, src); closeSheet(); toast(`👤 New portrait for ${c.name} (the old one is kept: 🕘 to switch back)`); if ($('#assetScr') && ASSET_CUR?.id) openStoryAssets(ASSET_CUR.id); }
      catch (e) { toast('⚠️ ' + e.message); b.disabled = false; b.textContent = '👤 Make it her portrait'; }
    };
  };
  if (meta.char && list[0]?.file === meta.char) confirmIt(list[0]); else pick();   // the picture says whose it is: straight to the question
}

// ---------- 🖼 pick any picture from the gallery (for a portrait, cover, location…) ----------
function pickFromGallery({ title = '🖼 Pick from the gallery', char = null, wide = false } = {}) {
  return new Promise(async (done) => {
    const g = await fetch('/api/gallery').then(r => r.json()).catch(() => []);
    const all = (Array.isArray(g) ? g : (g.items || g.gallery || [])).filter(x => x && x.url && (x.kind || 'img') === 'img').sort((a, b) => (b.t || 0) - (a.t || 0));
    const hers = char ? all.filter(x => x.char === char) : [];
    let tab = hers.length ? 'hers' : 'all', shown = 90, chosen = null;
    const draw = () => {
      const L = tab === 'hers' ? hers : all;
      sheet(`<h3>${esc(title)}</h3>
        ${char ? `<div class="row" style="gap:6px;margin-bottom:6px"><button class="${tab === 'hers' ? 'primary' : 'ghost'} sm" data-tab="hers">Her pictures (${hers.length})</button><button class="${tab === 'all' ? 'primary' : 'ghost'} sm" data-tab="all">All (${all.length})</button></div>` : ''}
        <div class="gpick ${wide ? 'wide' : ''}">${L.slice(0, shown).map(x => `<img loading="lazy" src="${x.url}" data-u="${esc(x.url)}" data-nozoom class="${x.url === chosen ? 'on' : ''}">`).join('') || '<p class="hint">Nothing here yet.</p>'}</div>
        ${L.length > shown ? '<button class="ghost sm" id="gpMore" style="width:100%">Show more</button>' : ''}
        <div class="row end"><button class="ghost" id="gpNo">Cancel</button><button class="primary" id="gpOk" ${chosen ? '' : 'disabled'}>Use this picture</button></div>`);
      document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; shown = 90; draw(); });
      const m = $('#gpMore'); if (m) m.onclick = () => { shown += 90; draw(); };
      document.querySelectorAll('.gpick img').forEach(im => { im.onclick = () => { chosen = im.dataset.u; document.querySelectorAll('.gpick img').forEach(x => x.classList.toggle('on', x === im)); $('#gpOk').disabled = false; };
        im.ondblclick = () => { chosen = im.dataset.u; closeSheet(); done(chosen); }; });
      $('#gpNo').onclick = () => { closeSheet(); done(null); };
      $('#gpOk').onclick = () => { closeSheet(); done(chosen); };
    };
    draw();
  });
}
