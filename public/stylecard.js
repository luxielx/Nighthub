// ---------- 🎨 Style cards: keep the LOOK of a picture you love (model, settings, add-ons, style words), never the person in it ----------
const STC = { doc: null };
async function stcLoad() { if (STC.doc) return STC.doc; STC.doc = await fetch('/api/kv/stylecards').then(r => r.json()).catch(() => ({})); STC.doc.list ||= []; STC.doc.byChar ||= {}; return STC.doc; }
async function stcSave() { await fetch('/api/kv/stylecards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: STC.doc }) }).catch(() => {}); }
// words that describe WHO is in the picture (never part of a style)
const STC_WHO = /\b(\d?(girl|boy|woman|man|women|men)s?|solo|hair|bangs|ponytail|twintails|braid|eyes?|eyelash|pupils?|face|lips|mouth|smile|smiling|blush|teeth|tongue|nose|ears?|skin|tan|freckles?|mole|breasts?|cleavage|chest|waist|hips?|thighs?|legs?|feet|arms?|hands?|fingers?|nails?|body|petite|tall|short|slim|curvy|plump|muscular|abs|age|years? old|adult|mature|young|milf|teen|loli|shota|dress|shirt|skirt|pants|jeans|shorts|uniform|kimono|bikini|swimsuit|lingerie|bra|panties|underwear|stockings|thighhighs|socks|shoes|boots|heels|gloves|jacket|coat|hoodie|sweater|tank top|hat|cap|glasses|earrings?|necklace|choker|ribbon|bow|tattoo|piercing|wings|horns|tail|elf|nude|naked|topless|holding|sitting|standing|lying|kneeling|looking at viewer|looking away|pose|posing|arms up|hand on|wave|waving|expression|crying|angry|happy|sad|wink)\b/i;
const STC_SCENE = /\b(scene|night|day|morning|evening|sunset|indoors?|outdoors?|mirror|reflection|window|room|bar|cafe|street|city|beach|forest|bed|profile|candid|selfie|social media|phone|from side|side view|back view|crowd|rain|snow)\b/i;
const STC_KEEP = /\b(style|art|artist|painting|painted|watercolor|oil|ink|sketch|lineart|line art|cel|shading|shaded|render|rendering|3d|2d|anime|manga|illustration|realistic|photorealistic|photo|photograph|cinematic|film|grain|bokeh|depth of field|lens|mm\b|lighting|light|glow|rim light|backlight|shadow|contrast|saturated|desaturated|pastel|vibrant|muted|palette|colou?r|tone|toned|monochrome|sepia|neon|soft|sharp|focus|detailed|detail|intricate|masterpiece|quality|score_|absurdres|highres|aesthetic|best|newest|official|splash|key visual|poster|composition|dynamic angle|from below|from above|dutch angle|wide shot|close-up|portrait|upper body|full body|atmosphere|atmospheric|mood|moody|dreamy|ethereal|vintage|retro|gothic|cyberpunk|fantasy|noir|hdr|volumetric|chromatic|bloom|halftone|flat colou?r|gradient|texture)\b/i;
function stcSplit(pos, stylePrefix) {
  const pre = new Set(String(stylePrefix || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean));
  const tags = String(pos || '').split(',').map(t => t.trim()).filter(Boolean)
    .filter(t => !pre.has(t.toLowerCase()) && !/^\((soft even lighting|clear face|full face visible|close-up, portrait)/i.test(t) && !/^centered composition$/i.test(t));
  return [...new Set(tags)];
}
async function stcExtract(src) {
  const wf = await pngPrompt(src); if (!wf) throw new Error('this picture carries no recipe (it was not made by ComfyUI here)');
  const k = wf['3']?.inputs || {}, pos = wf['6']?.inputs?.text || '', neg = wf['7']?.inputs?.text || '', ck = wf['4']?.inputs?.ckpt_name || '';
  const st = STY.find(x => x.file === ck), tags = stcSplit(pos, st ? stylePos(st.id) : '');
  let style = tags.filter(t => !STC_WHO.test(t) && !STC_SCENE.test(t) && STC_KEEP.test(t));   // quick sort first, then let the AI check
  try {
    const j = await strictJSON('You sort image-prompt tags. Reply with one JSON object only.',
      `Tags of a picture:\n${tags.join(' | ')}\n\nKeep ONLY the tags that describe the ART STYLE (medium, rendering, line work, shading, lighting, color palette, camera/lens, mood, quality words). ` +
      `Remove every tag about WHO is in it or WHAT happens: hair, eyes, face, body, age, clothes, accessories, names, pose, expression, the place or objects. Return {"style":["tag", ...]} using the tags exactly as given.`,
      400, 0.1, j => Array.isArray(j.style), 2);
    const ok = new Set(tags.map(t => t.toLowerCase())); const ai = j.style.map(String).filter(t => ok.has(t.toLowerCase()) && !STC_WHO.test(t) && !STC_SCENE.test(t));
    if (ai.length) style = ai;
  } catch (e) {}
  const loraW = (id) => wf[id]?.inputs?.strength_model ?? wf[id]?.inputs?.strength ?? null;
  return { styleId: st?.id || null, ckpt: ck, styleName: st?.name || ck, tags: style.join(', '), neg: neg.replace(/,\s*\((face in shadow|cropped face)[^)]*\)/gi, '').trim(),
    steps: k.steps, cfg: k.cfg, sampler: k.sampler_name, scheduler: k.scheduler,
    fx: { detail: !!wf['52'], detailW: loraW('52'), vaefix: !!wf['51'], negemb: /embedding:/i.test(neg), speed: !!wf['50'] }, quality: wf['45'] ? 'high' : 'fast', src };
}
async function saveStyleCard(src) {
  toast('Reading the style of this picture…');
  let x; try { x = await stcExtract(src); } catch (e) { return toast('⚠️ ' + e.message); }
  const refOk = typeof addonOk === 'function' && addonOk('styleref');
  sheet(`<h3>🎨 Save as a style card</h3><p class="hint">Keeps how it LOOKS (model, settings, add-ons, style words), not who is in it. Use it for any girl from the picture window.</p>
    <div class="stcprev"><img src="${src}"><div><label class="glabel">Name<input id="stcName" maxlength="40" value="${esc((x.styleName || 'My style') + ' look')}"></label>
      <small>${esc(x.styleName)} · ${x.steps} steps · CFG ${x.cfg} · ${esc(x.sampler || '')} ${esc(x.scheduler || '')}${x.fx.detail ? ` · detail ${x.fx.detailW ?? ''}` : ''}${x.quality === 'high' ? ' · hi-res' : ''}</small></div></div>
    <label class="glabel">Style words <small>(added to the prompt; character details were removed: edit freely)</small><textarea id="stcTags" rows="4">${esc(x.tags)}</textarea></label>
    <label class="glabel">Negative prompt<textarea id="stcNeg" rows="3">${esc(x.neg)}</textarea></label>
    <label class="switch"><input type="checkbox" id="stcRef" ${refOk ? 'checked' : 'disabled'}><span></span> Also copy the look from the picture itself (Style from a picture)${refOk ? '' : ' <small>(install "Style from a picture" in Settings)</small>'}</label>
    <div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button><button class="primary" id="stcGo">Save style card</button></div>`);
  $('#stcGo').onclick = async () => {
    await stcLoad(); const card = { ...x, id: 'sc' + Date.now().toString(36), name: $('#stcName').value.trim() || 'My style', tags: $('#stcTags').value.trim(), neg: $('#stcNeg').value.trim(), useRef: $('#stcRef').checked, created: Date.now() };
    STC.doc.list.unshift(card); await stcSave(); closeSheet(); toast(`🎨 Style card saved: ${card.name}`); if (typeof INVT !== 'undefined' && INVT.open) renderInvTab();
  };
}
// ----- in every picture window: pick a style card -----
const STC_STRIP = /\b(style|art|artist|painting|painted|watercolou?r|oil|ink|sketch|lineart|line art|cel|shading|shaded|render(ing)?|3d|2d|realistic|photorealistic|photograph|cinematic|film|grain|bokeh|lighting|lights?|glow(ing)?|rim light|shadows?|contrast|saturat\w*|desaturat\w*|pastel|vibrant|muted|palette|colou?rs?|toned?|monochrome|sepia|neon|focus|detailed|detail|intricate|masterpiece|quality|score_\w+|absurdres|highres|aesthetic|newest|official|splash|key visual|game cg|visual novel|screencap|hdr|volumetric|chromatic|bloom|halftone|gradient|glossy|highlights|hoyoverse|honkai|genshin|very awa|dramatic|ethereal|dreamy|moody|vintage|retro|particles|depth of field)\b/i;
const STC_FRAME = /\b(portrait|close-up|upper body|full body|cowboy shot|head and shoulders|face focus|from (above|below|side|behind)|wide shot|looking at|centered|solo|1girl|adult)\b/i;
const isStyleTag = (t) => STC_STRIP.test(t) && !STC_WHO.test(t) && !STC_FRAME.test(t);
function stcApply(card, prevCard) {
  const sel = $('#gdStyle'); if (!sel) return;
  if (card?.styleId && [...sel.options].some(o => o.value === card.styleId && !o.disabled)) { sel.value = card.styleId; sel.onchange?.(); }
  const pos = $('#gdPos'), strip = (txt, tags) => { if (!tags) return txt; const drop = new Set(tags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)); return txt.split(',').map(t => t.trim()).filter(t => t && !drop.has(t.toLowerCase())).join(', '); };
  let p = strip(pos.value, prevCard?.tags);
  if (card) {   // the card TAKES OVER the look: style words already in the prompt (other art styles, lighting, rendering, quality words) go; who she is and the framing stay
    const pre = stylePos(sel.value), body = pre && p.startsWith(pre) ? p.slice(pre.length) : p;
    const content = splitTags(body).filter(t => !isStyleTag(t));
    p = [pre, card.tags, content.join(', ')].filter(x => x && x.trim()).join(', ');
  }
  pos.value = p;
  if (card?.neg) $('#gdNeg').value = card.neg; else if (prevCard?.neg) $('#gdNeg').value = styleNeg($('#gdStyle').value);
  const root = $('#gdFxD'); if (!root) return;
  const set = (k, v) => { const el = root.querySelector(`[data-t="${k}"]`); if (!el) return; if (el.type === 'checkbox') el.checked = v !== false; else el.value = v ?? ''; };
  set('steps', card?.steps); set('cfg', card?.cfg); set('sampler', card?.sampler || ''); set('scheduler', card?.scheduler || ''); set('detailW', card?.fx?.detailW ?? ''); set('quality', card ? card.quality : '');
  if (card) for (const k of ['detail', 'vaefix', 'negemb', 'speed']) { const el = root.querySelector(`[data-gfx="${k}"]`); if (el && !el.disabled) { el.checked = !!card.fx?.[k]; el.dispatchEvent(new Event('change')); } }
}
const _genDialogSC = genDialog;
genDialog = function (opts = {}) {
  const p = _genDialogSC(opts);
  if (opts.kind === 'video') return p;
  let applied = null;
  stcLoad().then(() => {
    const row = document.querySelector('#sheet .row.wrap'); if (!row || !STC.doc.list.length || document.getElementById('gdCard')) return;
    const c = opts.char || (opts.ctx === 'chat' && typeof who === 'function' ? who() : null), mine = c && STC.doc.byChar[c.file];
    const lab = document.createElement('label'); lab.className = 'stcpick';
    lab.innerHTML = `🎨 Style card <select id="gdCard"><option value="">None</option>${STC.doc.list.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('')}</select>${c ? `<label class="switch sm" title="Use this card for every new picture of ${esc(c.name)}"><input type="checkbox" id="gdCardHer"><span></span> always for ${esc(c.name.split(' ')[0])}</label>` : ''}<button class="ghost sm" id="gdCardMg" title="Rename or delete style cards">⚙</button>`;
    row.prepend(lab);
    const sel = $('#gdCard'), her = $('#gdCardHer');
    sel.onchange = () => { const card = STC.doc.list.find(s => s.id === sel.value) || null; stcApply(card, applied); applied = card; if (her && her.checked) { STC.doc.byChar[c.file] = card?.id || undefined; stcSave(); } };
    if (her) her.onchange = () => { STC.doc.byChar[c.file] = her.checked ? sel.value || undefined : undefined; stcSave(); };
    $('#gdCardMg').onclick = (e) => { e.preventDefault(); openStyleCards(); };
    if (mine && STC.doc.list.some(s => s.id === mine)) { sel.value = mine; if (her) her.checked = true; sel.onchange(); }
  });
  return p.then(o => { if (o && applied?.useRef && applied.src && !o.styleUrl) o.styleUrl = applied.src; return o; });
};
// ----- manage -----
async function openStyleCards() {
  await stcLoad();
  const box = document.createElement('div'); box.id = 'stcMgr'; box.className = 'stcmgr';
  box.innerHTML = `<div class="stcmgrin"><h3>🎨 Style cards</h3>${STC.doc.list.length ? STC.doc.list.map(s => `<div class="stcrow"><img src="${s.src}"><div><input data-stn="${esc(s.id)}" value="${esc(s.name)}" maxlength="40"><small>${esc(s.styleName || '')} · ${s.steps} steps · CFG ${s.cfg}${s.useRef ? ' · copies the picture look' : ''}</small><small class="stctags">${esc(s.tags || '(no style words)')}</small></div><button class="ghost sm danger-b" data-std="${esc(s.id)}">Delete</button></div>`).join('') : '<p class="hint">No style cards yet. Open a picture you love and tap 🎨 Save style.</p>'}
    <div class="row end"><button class="primary" id="stcClose">Done</button></div></div>`;
  document.body.appendChild(box);
  box.querySelectorAll('[data-stn]').forEach(i => i.onchange = () => { const s = STC.doc.list.find(x => x.id === i.dataset.stn); if (s) { s.name = i.value.trim() || s.name; stcSave(); } });
  box.querySelectorAll('[data-std]').forEach(b => b.onclick = async () => { if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Sure?'; return; } STC.doc.list = STC.doc.list.filter(x => x.id !== b.dataset.std); await stcSave(); b.closest('.stcrow').remove(); });
  $('#stcClose').onclick = () => box.remove(); box.onclick = (e) => { if (e.target === box) box.remove(); };
}

// ----- style cards in every art-style picker (default style, story, world, character, restyle, redo, import…) -----
stcLoad();
function stcFxApply(root, card) {   // the add-on switches + fine-tune numbers of a picture window, when it has them
  if (!root || !card) return;
  const set = (k, v) => { const el = root.querySelector(`[data-t="${k}"]`); if (!el) return; if (el.type === 'checkbox') el.checked = v !== false; else el.value = v ?? ''; };
  set('steps', card.steps); set('cfg', card.cfg); set('sampler', card.sampler || ''); set('scheduler', card.scheduler || ''); set('detailW', card.fx?.detailW ?? ''); set('quality', card.quality || '');
  for (const k of ['detail', 'vaefix', 'negemb', 'speed']) { const el = root.querySelector(`[data-gfx="${k}"]`); if (el && !el.disabled) { el.checked = !!card.fx?.[k]; el.dispatchEvent(new Event('change')); } }
}
const _artPickerSC = artPicker;
artPicker = function (el, v, opts = {}) {
  const wrapOn = (vv) => { opts.onChange?.(vv); };
  const addCards = () => {
    if (!el || !STC.doc?.list?.length || el.querySelector('.stcchips')) return;
    const box = el.querySelector('.artpick'); if (!box) return;
    const row = document.createElement('div'); row.className = 'achips stcchips';
    row.innerHTML = `<span class="hint">🎨 Your style cards:</span>${STC.doc.list.map(s => `<button class="achip ${v.card === s.id ? 'on' : ''}" data-stc="${esc(s.id)}" title="${esc(s.tags)}">${esc(s.name)}</button>`).join('')}`;
    box.querySelector('.achips')?.before(row);
    row.querySelectorAll('[data-stc]').forEach(b => b.onclick = (e) => { e.preventDefault(); const s = STC.doc.list.find(x => x.id === b.dataset.stc); if (!s) return;
      Object.assign(v, { model: s.styleId || v.model, preset: null, name: s.name, tags: s.tags, neg: s.neg, card: s.id });
      stcFxApply(el.closest('#sheet') || document, s);
      _artPickerSC(el, v, { ...opts, onChange: (vv) => { if (vv.card && vv.name !== STC.doc.list.find(x => x.id === vv.card)?.name) delete vv.card; wrapOn(vv); setTimeout(addCards); } }); addCards(); wrapOn(v); });
  };
  _artPickerSC(el, v, { ...opts, onChange: (vv) => { if (vv.card && vv.name !== STC.doc?.list?.find(x => x.id === vv.card)?.name) delete vv.card; wrapOn(vv); setTimeout(addCards); } });
  if (STC.doc) addCards(); else stcLoad().then(addCards);
  // chips inside the picker re-render it: put the card row back each time
  if (el && !el.__stcObs) { el.__stcObs = new MutationObserver(() => { if (!el.querySelector('.stcchips')) addCards(); }); el.__stcObs.observe(el, { childList: true }); }
};

// ----- 🎒 Inventory → 🎨 Style cards: see, edit, make -----
const _renderInvTabSC = renderInvTab;
renderInvTab = async function () {
  const top = $('#view-inv .invscopes'), box = $('#view-inv .invbody');
  if (INVT.scope !== 'stylecards') { await _renderInvTabSC(); }
  if (!top || !box) return;
  if (!top.querySelector('[data-iscope="stylecards"]')) { const b = document.createElement('button'); b.dataset.iscope = 'stylecards'; b.textContent = '🎨 Style cards'; b.onclick = () => { INVT.scope = 'stylecards'; renderInvTab(); }; top.appendChild(b); }
  top.querySelectorAll('[data-iscope]').forEach(b => b.classList.toggle('on', b.dataset.iscope === INVT.scope));
  if (INVT.scope !== 'stylecards') return;
  top.querySelectorAll('[data-iscope]:not([data-iscope="stylecards"])').forEach(b => b.onclick = () => { INVT.scope = b.dataset.iscope; renderInvTab(); });
  await stcLoad();
  box.innerHTML = `<p class="hint">A style card keeps the LOOK of a picture (model, settings, add-ons, style words), never the girl in it. Use them in any picture window or art-style picker.</p>
    <div class="row"><button class="primary" id="stcNew">＋ From a picture</button><button class="ghost" id="stcBlank">＋ Write one</button></div>
    <div class="stcgrid">${STC.doc.list.map(s => `<button class="stccard" data-stce="${esc(s.id)}"><img src="${s.src || ''}" onerror="this.style.visibility='hidden'"><b>${esc(s.name)}</b><small>${esc(s.styleName || modelName?.(s.styleId) || '')}</small><small class="stctags">${esc(s.tags || '')}</small></button>`).join('') || '<p class="hint">No style cards yet.</p>'}</div>`;
  box.querySelectorAll('[data-stce]').forEach(b => b.onclick = () => editStyleCard(b.dataset.stce));
  $('#stcNew').onclick = () => pickPictureForCard();
  $('#stcBlank').onclick = async () => { const s = { id: 'sc' + Date.now().toString(36), name: 'My style', styleId: S.style || 'anime', styleName: modelName?.(S.style) || '', tags: '', neg: '', fx: {}, quality: '', created: Date.now() }; STC.doc.list.unshift(s); await stcSave(); editStyleCard(s.id); };
};
async function pickPictureForCard() {
  const j = await fetch('/api/allpics').then(r => r.json()).catch(() => ({ items: [] }));
  const pics = (j.items || []).filter(x => x.kind === 'img').slice(0, 60);
  sheet(`<h3>🎨 Pick the picture whose look you want</h3><div class="stcpicks">${pics.map(x => `<img src="${x.url}" data-stp="${esc(x.url)}" loading="lazy">`).join('') || '<p class="hint">No pictures yet.</p>'}</div><div class="row end"><button class="ghost" onclick="closeSheet()">Cancel</button></div>`);
  document.querySelectorAll('[data-stp]').forEach(i => i.onclick = () => { closeSheet(); saveStyleCard(i.dataset.stp).then(() => {}); });
}
function editStyleCard(id) {
  const s = STC.doc.list.find(x => x.id === id); if (!s) return;
  const opt = (arr, v) => `<option value="">Recommended</option>${arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}`;
  const sw = (k, label) => `<label class="switch"><input type="checkbox" data-sfx="${k}" ${s.fx?.[k] ? 'checked' : ''}><span></span> ${label}</label>`;
  sheet(`<h3>🎨 ${esc(s.name)}</h3>
    <div class="stcprev">${s.src ? `<img src="${s.src}">` : ''}<div><label class="glabel">Name<input id="seName" maxlength="40" value="${esc(s.name)}"></label>
      <label class="glabel">Model<select id="seModel">${STY.map(x => `<option value="${x.id}" ${x.id === s.styleId ? 'selected' : ''}>${esc(x.name)}${x.installed ? '' : ' (not downloaded)'}</option>`).join('')}</select></label></div></div>
    <label class="glabel">Style words<textarea id="seTags" rows="3">${esc(s.tags || '')}</textarea></label>
    <label class="glabel">Negative prompt<textarea id="seNeg" rows="3">${esc(s.neg || '')}</textarea></label>
    <div class="tunegrid">
      <label>Steps <input type="number" id="seSteps" min="1" max="80" value="${s.steps ?? ''}"></label><label>CFG <input type="number" id="seCfg" min="0.5" max="20" step="0.5" value="${s.cfg ?? ''}"></label>
      <label>Sampler <select id="seSampler">${opt(SAMPLERS, s.sampler)}</select></label><label>Scheduler <select id="seSched">${opt(SCHEDULERS, s.scheduler)}</select></label>
      <label>Quality <select id="seQ"><option value="">Your setting</option><option value="high" ${s.quality === 'high' ? 'selected' : ''}>High: hi-res pass</option><option value="fast" ${s.quality === 'fast' ? 'selected' : ''}>Fast: one pass</option></select></label>
      <label>Detail strength <input type="number" id="seDW" min="-3" max="3" step="0.1" value="${s.fx?.detailW ?? ''}"></label></div>
    <div class="fxbox">${sw('detail', '✨ Detail LoRA')}${sw('negemb', '🧹 Negative embeddings')}${sw('vaefix', '🧩 Fixed VAE')}${sw('speed', '⚡ Speed LoRA')}</div>
    ${s.src ? `<label class="switch"><input type="checkbox" id="seRef" ${s.useRef ? 'checked' : ''}><span></span> Also copy the look from its picture (Style from a picture)</label>` : ''}
    <div class="row end"><button class="ghost danger-b" id="seDel">Delete</button><button class="ghost" onclick="closeSheet()">Cancel</button><button class="primary" id="seSave">Save</button></div>`);
  $('#seSave').onclick = async () => {
    const n = (id) => { const v = $(id).value; return v === '' ? undefined : +v; };
    Object.assign(s, { name: $('#seName').value.trim() || s.name, styleId: $('#seModel').value, styleName: modelName?.($('#seModel').value) || s.styleName, tags: $('#seTags').value.trim(), neg: $('#seNeg').value.trim(),
      steps: n('#seSteps'), cfg: n('#seCfg'), sampler: $('#seSampler').value || undefined, scheduler: $('#seSched').value || undefined, quality: $('#seQ').value, useRef: !!$('#seRef')?.checked,
      fx: { ...Object.fromEntries([...document.querySelectorAll('[data-sfx]')].map(i => [i.dataset.sfx, i.checked])), detailW: n('#seDW') } });
    await stcSave(); closeSheet(); toast('Style card saved'); if (INVT.open) renderInvTab();
  };
  $('#seDel').onclick = async () => { const b = $('#seDel'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Delete for good?'; return; } STC.doc.list = STC.doc.list.filter(x => x.id !== s.id); await stcSave(); closeSheet(); if (INVT.open) renderInvTab(); };
}


// ----- the prompt you edit is the FINAL prompt: art style + model controls sit above it, and their tags are written into it -----
function artSwap(posEl, negEl, from, to) {   // replace one art style's tags (and model prefix) by another's, keep everything else
  if (!posEl) return;
  const drop = (txt, tags) => { if (!tags) return txt; const d = new Set(splitTags(tags).map(tagKey)); return splitTags(txt).filter(t => !d.has(tagKey(t))).join(', '); };
  let p = posEl.value;
  if (from?.model && to?.model && from.model !== to.model) { const a = stylePos(from.model), b = stylePos(to.model); if (a && p.startsWith(a)) p = b + p.slice(a.length); }
  p = drop(p, from?.tags);
  if (to?.tags) { const pre = to.model ? stylePos(to.model) : ''; let rest = pre && p.startsWith(pre) ? p.slice(pre.length).replace(/^\s*,\s*/, '') : p;
    if (to.card) rest = splitTags(rest).filter(t => !isStyleTag(t)).join(', ');   // a style card takes over the look
    p = [pre, to.tags, rest].filter(Boolean).join(', '); }
  posEl.value = p;
  if (negEl) { let n = drop(negEl.value, from?.neg); if (to?.neg) { const have = new Set(splitTags(n).map(tagKey)); const add = splitTags(to.neg).filter(t => !have.has(tagKey(t))); if (add.length) n = `${n}, ${add.join(', ')}`; } negEl.value = n; }
}
const _genDialogFinal = genDialog;
genDialog = function (opts = {}) {
  const p = _genDialogFinal(opts); let prevArt = null;
  if (opts.kind === 'video') return p;
  try {
    const sh = document.getElementById('sheet'), row = sh?.querySelector('.row.wrap'), head = sh?.querySelector('.optshead'), fxd = sh?.querySelector('#gdFxD');
    if (row && head) {
      const top = document.createElement('div'); top.className = 'gdtop';
      const artD = document.createElement('details'); artD.className = 'redoprompt'; artD.id = 'gdArtD';
      artD.innerHTML = '<summary>🎨 Art style / model <small class="hint" id="gdArtLbl"></small></summary><div id="gdArt"></div>';
      head.before(top); top.append(row, artD); if (fxd) top.append(fxd);
      const c = opts.char || (opts.ctx === 'chat' && typeof who === 'function' && cur ? who() : null);
      const A0 = opts.art || (c && typeof artStyleOf === 'function' ? artStyleOf(c) : null) || S.artStyle || null;
      const v = JSON.parse(JSON.stringify(A0 || { model: $('#gdStyle').value }));
      let prev = { model: $('#gdStyle').value };
      if (opts.final && opts.base) { if (v.model && modelOk(v.model)) $('#gdStyle').value = v.model; }   // a redo's prompt already holds its style words: don't add them twice
      else {
        if (v.model && v.model !== $('#gdStyle').value && typeof modelOk === 'function' && modelOk(v.model)) { $('#gdStyle').value = v.model; $('#gdStyle').onchange?.(); prev.model = v.model; }
        if (v.tags || v.neg) { artSwap($('#gdPos'), $('#gdNeg'), prev, { ...v, model: $('#gdStyle').value }); }
      }
      prev = JSON.parse(JSON.stringify({ ...v, model: $('#gdStyle').value }));
      prevArt = () => JSON.parse(JSON.stringify(prev));
      const lbl = () => { const l = $('#gdArtLbl'); if (l) l.textContent = `· ${typeof artLabel === 'function' ? artLabel({ ...prev }) : prev.model}`; };
      lbl();
      artPicker($('#gdArt'), v, { title: 'Art style for this picture', onChange: (nv) => {
        const next = { ...nv, model: nv.model && modelOk(nv.model) ? nv.model : $('#gdStyle').value };
        if (next.model !== $('#gdStyle').value) { const keep = $('#gdPos').value; $('#gdStyle').value = next.model; $('#gdStyle').onchange?.(); void keep; prev.model = next.model; }
        artSwap($('#gdPos'), $('#gdNeg'), prev, next); prev = JSON.parse(JSON.stringify(next)); lbl(); } });
      $('#gdStyle').addEventListener('change', () => { prev.model = $('#gdStyle').value; });
    }
  } catch (e) { console.warn('final prompt layout', e); }
  return p.then(o => { if (o) { o.fx = { ...(o.fx || {}), noArtStyle: true }; o.art = typeof prevArt === 'function' ? prevArt() : null; } return o; });   // its tags are already in the prompt you approved
};
