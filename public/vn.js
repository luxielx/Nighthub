// ---------- animated stickers (each character's own chibi set) + visual-novel view ----------
const STICKERS = {
  happy: 'happy, big smile, sparkle, closed eyes, ^ ^', laugh: 'laughing, open mouth, tears of joy, closed eyes', angry: 'angry, puffed cheeks, anger vein, clenched fists',
  pout: 'pout, crossed arms, looking away, annoyed', cry: 'crying, streaming tears, wavy mouth', blush: 'blush, embarrassed, covering face with hands, peeking',
  shock: 'surprised, wide eyes, open mouth, exclamation mark', smug: 'smug, smirk, half-closed eyes, hand on chin', love: 'heart-shaped pupils, hearts, blush, hands on own cheeks',
  sleepy: 'standing, yawning, rubbing eye with one hand, half-closed eyes, drowsy',
};
const MOOD_STK = { happy: 'happy', playful: 'smug', flirty: 'love', shy: 'blush', annoyed: 'pout', angry: 'angry', sad: 'cry', jealous: 'pout', bored: 'sleepy', curious: 'shock', aroused: 'love', hurt: 'cry', excited: 'laugh' };
const TEXT_STK = [[/\b(laugh|laughs|laughing|giggl|chuckl|snicker)/i, 'laugh'], [/\b(blush|flustered|cheeks (turn|go) (red|pink))/i, 'blush'], [/\b(glare|glares|snaps|furious|seeth|growl)/i, 'angry'],
  [/\b(tears|sobs|sobbing|cries|crying|sniffl)/i, 'cry'], [/\b(gasp|startled|wide-eyed|jaw drops|shocked)/i, 'shock'], [/\b(smirk|smug)/i, 'smug'], [/\b(pout|pouts|huffs|scoffs)/i, 'pout'],
  [/\b(yawn|sleepy|dozes)/i, 'sleepy'], [/\b(beams|grins|bright smile|lights up)/i, 'happy'], [/\b(heart (races|skips)|swoon|melts)/i, 'love']];
const stkKey = (k) => 'stk' + k;
const STICKER_NEG = ', sticker sheet, character sheet, multiple views, 2girls, multiple girls, multiple persons, detailed background, scenery, indoors, furniture, realistic proportions, tall, cropped, out of frame, cut off, peeking, door, window, mirror, frame, border, text, watermark';

// how many separate figures are in a cut-out sticker (1 = clean)
async function stickerFigures(url) {
  try {
    const img = new Image(); img.src = url; await img.decode();
    const G = 64, cv = document.createElement('canvas'); cv.width = cv.height = G;
    const x = cv.getContext('2d'); x.drawImage(img, 0, 0, G, G);
    const a = x.getImageData(0, 0, G, G).data, on = new Uint8Array(G * G), seen = new Uint8Array(G * G);
    for (let i = 0; i < G * G; i++) on[i] = a[i * 4 + 3] > 128;
    const sizes = [];
    for (let i = 0; i < G * G; i++) if (on[i] && !seen[i]) {
      let n = 0; const st = [i]; seen[i] = 1;
      while (st.length) { const j = st.pop(); n++; const y = (j / G) | 0, xx = j % G;
        for (const k of [y > 0 ? j - G : -1, y < G - 1 ? j + G : -1, xx > 0 ? j - 1 : -1, xx < G - 1 ? j + 1 : -1]) if (k >= 0 && on[k] && !seen[k]) { seen[k] = 1; st.push(k); } }
      sizes.push(n);
    }
    const big = Math.max(0, ...sizes);
    return sizes.filter(n => n > big * 0.12).length;
  } catch (e) { return 1; }
}
// --- make a character's sticker set ---
async function makeStickers(c, onProgress, only) {
  let tags = c.data?.extensions?.nightdeck?.image_tags || c._stkTags;
  if (!tags) {   // ask the AI once (with a time limit), clean it, and keep it for the rest of the session
    tags = await Promise.race([aiOptionsTagsFor(c).catch(() => ''), new Promise(r => setTimeout(() => r(''), 60000))]);
    tags = String(tags || '').replace(/\{\{\w+\}\}\s*,?/g, '').replace(/\b(tall|beauty|graceful|sharp features)\b\s*,?/gi, '').replace(/\s*,\s*,+/g, ',').replace(/^\s*,|,\s*$/g, '').trim() || 'long hair';
    c._stkTags = tags;
  }
  const styleId = styleById(S.charStyle?.[c.file] || S.style).id, face = await faceRefFor(c).catch(() => null);
  const keys = only || Object.keys(STICKERS); let done = 0;
  for (const k of keys) {
    const wf = sdxlWF(`${stylePos(styleId)}, (chibi:1.4), (super deformed:1.3), big head, small body, 1girl, solo, ${tags}, (${STICKERS[k]}:1.3), full body, centered, entire body in frame, (simple background, white background:1.4), thick outline`,
      styleNeg(styleId) + STICKER_NEG, 1024, 1024, styleId, { face, faceWeight: 0.22, faceEnd: 0.35, noFix: true, art: false });
    if (addonOk('cutout')) { wf['40'] = { class_type: 'NDRemoveBG', inputs: { image: ['8', 0], keep_largest: true } }; wf['9'].inputs.images = ['40', 0]; }
    try { let out;
      for (let t = 0; t < 3; t++) {   // redraw if it still came out as a sheet with several figures
        if (t) { const ks = Object.values(wf).find(n => n.class_type === 'KSampler'); if (ks) ks.inputs.seed = Math.floor(Math.random() * 1e15); }
        out = await jobRun(face ? 'imageface' : 'image', wf, () => {});
        if (!addonOk('cutout') || await stickerFigures(out[0].url) <= 1) break;
      }
      await fetch('/api/expressions/' + encodeURIComponent(c.file), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mood: stkKey(k), url: out[0].url }) }); }
    catch (e) { toast(`⚠️ sticker ${k}: ${e.message}`); }
    onProgress?.(++done, keys.length);
  }
  delete exprCache[c.file]; await loadExpressions(c.file);
}
// cut-out versions of her portrait and expressions (for the visual-novel view)
async function makeCutouts(c, onProgress) {
  if (!addonOk('cutout')) return;
  await loadExpressions(c.file); const set = exprCache[c.file] || {};
  const todo = [['cut_neutral', c.avatar], ...Object.entries(set).filter(([k]) => !k.startsWith('stk') && !k.startsWith('cut_')).map(([k, u]) => ['cut_' + k, u])];
  let n = 0;
  for (const [key, url] of todo) {
    if (!url) continue;
    try { const { name } = await uploadToComfy(url, `cut_${c.file.replace(/[^\w]/g, '_')}_${key}.png`);
      const out = await jobRun('image', { '1': { class_type: 'LoadImage', inputs: { image: name } }, '2': { class_type: 'NDRemoveBG', inputs: { image: ['1', 0] } }, '3': { class_type: 'SaveImage', inputs: { filename_prefix: 'nighthub/cut', images: ['2', 0] } } }, () => {});
      await fetch('/api/expressions/' + encodeURIComponent(c.file), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mood: key, url: out[0].url }) }); }
    catch (e) {}
    onProgress?.(++n, todo.length);
  }
  delete exprCache[c.file]; await loadExpressions(c.file);
}
const hasStickers = (c) => Object.keys(exprCache[c?.file] || {}).some(k => k.startsWith('stk'));

// --- choose one sticker per reply (not every message: it should stay fun) ---
function pickSticker(m, i) {
  if (m.role === 'user' || m.sys || m.streaming || !m.text) return null;
  if (isAdventure() || isGroup()) {   // story / group: the most emotional speaker line
    const lines = String(m.text).split('\n');
    for (const l of lines) { const sp = l.match(/^\s*\**\s*([A-Z][\w'’.\-]*(?:\s+[A-Z][\w'’.\-]*){0,3})\s*\**\s*:/); if (!sp) continue;
      const hit = TEXT_STK.find(([re]) => re.test(l)); if (!hit) continue;
      const c = speakerCard(sp[1]); if (c && hasStickers(c)) return { file: c.file, key: hit[1] }; }
    return null;
  }
  const c = charOf(m) || cur; if (!c || !hasStickers(c)) return null;
  const key = MOOD_STK[m.mood] || (TEXT_STK.find(([re]) => re.test(m.text)) || [])[1]; if (!key) return null;
  return (i * 7919) % 10 < 6 ? { file: c.file, key } : null;   // about 60% of emotional replies
}
function speakerCard(name) {
  const n = String(name).toLowerCase();
  try { const w = typeof curWorld === 'function' ? curWorld() : null; const npc = (w?.npcs || []).find(x => x.name.toLowerCase() === n || x.name.toLowerCase().split(' ')[0] === n);
    if (npc?.file) return chars.find(c => c.file === npc.file) || null; } catch (e) {}
  return chars.find(c => c.name.toLowerCase() === n) || null;
}
function decorateStickers() {
  if (S.stickers === false) return;
  const last = msgs.length - 1;
  document.querySelectorAll('#msgs .bub[data-mi]').forEach(b => {
    const i = +b.dataset.mi, m = msgs[i]; if (!m) return;
    if (m.stk === undefined && !m.streaming) { m.stk = pickSticker(m, i); }
    if (!m.stk) return;
    if (!exprCache[m.stk.file]) { loadExpressions(m.stk.file).then(() => decorateStickers()); return; }
    const url = exprCache[m.stk.file]?.[stkKey(m.stk.key)]; if (!url || b.querySelector('.stk')) return;
    b.insertAdjacentHTML('beforeend', `<img class="stk a-${m.stk.key} ${i === last ? 'pop' : ''}" src="${url}" alt="">`);
  });
}
const _renderMsgs0 = renderMsgs;
renderMsgs = function () { _renderMsgs0.apply(this, arguments); try { decorateStickers(); if (S.vn) renderVN(); } catch (e) {} };

// --- visual-novel view: the latest reply, line by line, over the scene ---
let VN = { i: null, seg: 0 };
function vnSegments(m) {
  return String(m.text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const sp = l.match(/^\s*\**\s*([A-Z][\w'’.\-]*(?:\s+[A-Z][\w'’.\-]*){0,3})\s*\**\s*:\s*(.+)$/);
    return sp ? { who: sp[1], text: sp[2] } : { who: null, text: l };
  });
}
function vnScene() {
  try {
    const sp = typeof storyP === 'function' ? storyP() : null, here = typeof hereRegion === 'function' ? hereRegion()?.name : null;
    if (sp?.assets?.locations && here) { const k = Object.keys(sp.assets.locations).find(x => x.toLowerCase().includes(here.toLowerCase()) || here.toLowerCase().includes(x.toLowerCase())); if (k) return sp.assets.locations[k]; }
    const bg = chatState?.bgs?.[placeKey(chatState.location)]; if (bg) return bg;
    if (sp?.assets?.cards) return sp.assets.cards[SS?.().ep] || sp.assets.cover;
  } catch (e) {}
  return cur?.data?.extensions?.nightdeck?.cover || null;
}
function vnSprite(who, m) {
  let c = who ? speakerCard(who) : (!isAdventure() && !isGroup() ? (charOf(m) || cur) : null); if (!c) return null;
  const sp = typeof storyP === 'function' ? storyP()?.cast?.find(x => x.file === c.file)?.sprite : null;
  const set = exprCache[c.file] || {}, mk = m.mood ? (MOOD_TO_EXPR[m.mood] || 'neutral') : 'neutral';
  if (!exprCache[c.file]) loadExpressions(c.file).then(() => S.vn && renderVN());
  return set['cut_' + mk] || sp || set.cut_neutral || (m.mood && exprAvatar(c, m.mood)) || exprAvatar(c, 'neutral') || c.avatar || null;
}
function renderVN() {
  let el = $('#vnStage');
  if (!S.vn || !cur) { el?.remove(); return; }
  const idx = [...msgs.keys()].reverse().find(k => msgs[k].role !== 'user' && !msgs[k].sys && msgs[k].text); if (idx == null) { el?.remove(); return; }
  if (VN.i !== idx) { VN = { i: idx, seg: 0 }; }
  const m = msgs[idx], segs = vnSegments(m); if (!segs.length) return;
  VN.seg = Math.min(VN.seg, segs.length - 1);
  const s = segs[VN.seg], spr = vnSprite(s.who, m), bg = vnScene();
  if (!el) { el = document.createElement('div'); el.id = 'vnStage'; $('#view-chat').insertBefore(el, $('#msgs')); }
  el.style.backgroundImage = bg ? `url("${bg}")` : 'none';
  el.innerHTML = `${spr ? `<img class="vnspr ${s.who || !isAdventure() ? '' : 'dim'}" src="${spr}">` : ''}
    <div class="vnbox ${m.streaming ? 'typing' : ''}">${s.who ? `<b class="vnname">${esc(s.who)}</b>` : ''}<div class="vntext">${typeof speakerHtml === 'function' ? esc(s.text).replace(/\*([^*]+)\*/g, '<i>$1</i>') : esc(s.text)}</div>
      <small class="vnnav">${VN.seg + 1}/${segs.length} ${VN.seg < segs.length - 1 ? '· tap ▶' : ''}</small></div>
    <button class="vnx" title="Back to chat view">✕</button>`;
  el.onclick = (e) => { if (e.target.closest('.vnx')) { S.vn = false; saveSettings(); renderVN(); return; } if (VN.seg < segs.length - 1) { VN.seg++; renderVN(); } };
}
// header buttons
(() => {
  const h = document.querySelector('#view-chat .chat-h'); if (!h) return;
  const b = document.createElement('button'); b.className = 'ghost'; b.id = 'btnVN'; b.title = 'Visual novel view'; b.textContent = '🎬';
  b.onclick = () => { S.vn = !S.vn; saveSettings(); renderVN(); };
  const s = document.createElement('button'); s.className = 'ghost'; s.id = 'btnStk'; s.title = 'Make her animated sticker set + cut-outs for the VN view'; s.textContent = '😸';
  s.onclick = async () => { const c = isGroup() || isAdventure() ? null : cur; if (!c) return toast('Open a 1:1 chat (or use her card menu) to make her stickers');
    if (s.dataset.busy) return; s.dataset.busy = 1; toast(`😸 Drawing ${c.name}'s stickers (10, ~4 min)…`);
    try { await makeStickers(c, (d, n) => { s.textContent = `${d}/${n}`; }); await makeCutouts(c, (d, n) => { s.textContent = `✂${d}/${n}`; }); toast(`😸 ${c.name}'s stickers and cut-outs are ready`); msgs.forEach(m => { if (m.stk === null) delete m.stk; }); renderMsgs(); } finally { s.textContent = '😸'; delete s.dataset.busy; } };
  h.insertBefore(s, $('#btnEditChar')); h.insertBefore(b, $('#btnEditChar'));
})();
