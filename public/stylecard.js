// ---------- 🎨 Style cards: keep the LOOK of a picture you love (model, settings, add-ons, style words), never the person in it ----------
const STC = { doc: null };
async function stcLoad() { if (STC.doc) return STC.doc; STC.doc = await fetch('/api/kv/stylecards').then(r => r.json()).catch(() => ({})); STC.doc.list ||= []; STC.doc.byChar ||= {}; return STC.doc; }
async function stcSave() { await fetch('/api/kv/stylecards', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: STC.doc }) }).catch(() => {}); }
// words that describe WHO is in the picture (never part of a style)
const STC_WHO = /\b(\d?(girl|boy|woman|man|women|men)s?|solo|hair|bangs|ponytail|twintails|braid|eyes?|eyelash|pupils?|face|lips|mouth|smile|smiling|blush|teeth|tongue|nose|ears?|skin|tan|freckles?|mole|breasts?|cleavage|chest|waist|hips?|thighs?|legs?|feet|arms?|hands?|fingers?|nails?|body|petite|tall|short|slim|curvy|plump|muscular|abs|age|years? old|adult|mature|young|milf|teen|loli|shota|dress|shirt|skirt|pants|jeans|shorts|uniform|kimono|bikini|swimsuit|lingerie|bra|panties|underwear|stockings|thighhighs|socks|shoes|boots|heels|gloves|jacket|coat|hoodie|sweater|tank top|hat|cap|glasses|earrings?|necklace|choker|ribbon|bow|tattoo|piercing|wings|horns|tail|elf|nude|naked|topless|holding|sitting|standing|lying|kneeling|looking at viewer|looking away|pose|posing|arms up|hand on|wave|waving|expression|crying|angry|happy|sad|wink)\b/i;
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
  let style = tags.filter(t => !STC_WHO.test(t) && STC_KEEP.test(t));   // quick sort first, then let the AI check
  try {
    const j = await strictJSON('You sort image-prompt tags. Reply with one JSON object only.',
      `Tags of a picture:\n${tags.join(' | ')}\n\nKeep ONLY the tags that describe the ART STYLE (medium, rendering, line work, shading, lighting, color palette, camera/lens, mood, quality words). ` +
      `Remove every tag about WHO is in it or WHAT happens: hair, eyes, face, body, age, clothes, accessories, names, pose, expression, the place or objects. Return {"style":["tag", ...]} using the tags exactly as given.`,
      400, 0.1, j => Array.isArray(j.style), 2);
    const ok = new Set(tags.map(t => t.toLowerCase())); const ai = j.style.map(String).filter(t => ok.has(t.toLowerCase()) && !STC_WHO.test(t));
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
    STC.doc.list.unshift(card); await stcSave(); closeSheet(); toast(`🎨 Style card saved: ${card.name}`);
  };
}
// ----- in every picture window: pick a style card -----
function stcApply(card, prevCard) {
  const sel = $('#gdStyle'); if (!sel) return;
  if (card?.styleId && [...sel.options].some(o => o.value === card.styleId && !o.disabled)) { sel.value = card.styleId; sel.onchange?.(); }
  const pos = $('#gdPos'), strip = (txt, tags) => { if (!tags) return txt; const drop = new Set(tags.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)); return txt.split(',').map(t => t.trim()).filter(t => t && !drop.has(t.toLowerCase())).join(', '); };
  let p = strip(pos.value, prevCard?.tags);
  if (card?.tags) { const have = new Set(p.split(',').map(t => t.trim().toLowerCase())); const add = card.tags.split(',').map(t => t.trim()).filter(t => t && !have.has(t.toLowerCase())); if (add.length) p = `${p}, ${add.join(', ')}`; }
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
