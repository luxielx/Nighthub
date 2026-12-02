// ---------- 🎨 Art style: a look (HSR, Genshin, Blue Archive, 90s anime…) chosen when making something, kept for every picture of it ----------
// The MODEL (checkpoint) is how it is drawn; the ART STYLE is what it should look like. Each style lists the models that do it best.
// Resolution for any picture: her card → her story → her world → your default (Settings). The writers' room uses the story's / world's.
const ART_STYLES = [
  { id: 'hsr', name: 'Honkai: Star Rail', tags: 'honkai: star rail, hoyoverse, official art, game cg, cel shading, sharp lineart, glossy highlights, vibrant colors, detailed eyes', best: ['noob', 'wai', 'nova', 'anime'] },
  { id: 'hsr3d', name: 'Star Rail in-game 3D', tags: 'honkai: star rail, 3d, game screenshot, toon shading, cel-shaded 3d model, soft rim light', best: ['3d', 'noob'] },
  { id: 'genshin', name: 'Genshin Impact', tags: 'genshin impact, hoyoverse, official art, cel shading, bright fantasy colors, detailed eyes, ornate costume details', best: ['noob', 'wai', 'nova', 'anime'] },
  { id: 'zzz', name: 'Zenless Zone Zero', tags: 'zenless zone zero, urban street fashion, bold lineart, saturated colors, comic-style accents', best: ['noob', 'wai'] },
  { id: 'wuwa', name: 'Wuthering Waves', tags: 'wuthering waves, official art, cool blue palette, clean cel shading, sleek techwear details', best: ['noob', 'wai'] },
  { id: 'ba', name: 'Blue Archive', tags: 'blue archive, official art, soft pastel colors, thin clean lineart, bright airy lighting', best: ['noob', 'anime', 'wai'] },
  { id: 'arknights', name: 'Arknights', tags: 'arknights, official art, muted desaturated palette, techwear, sharp angular lineart', best: ['noob', 'wai'] },
  { id: 'nikke', name: 'NIKKE', tags: 'goddess of victory: nikke, official art, glossy rendering, high contrast, military gear details', best: ['nova', 'wai', 'noob'] },
  { id: 'azur', name: 'Azur Lane', tags: 'azur lane, official art, detailed glossy rendering, rich colors, elegant costume', best: ['wai', 'noob', 'nova'] },
  { id: 'fgo', name: 'Fate/Grand Order', tags: 'fate/grand order, official art, painterly shading, dramatic lighting', best: ['noob', 'wai'] },
  { id: 'p5', name: 'Persona 5', tags: 'persona 5, bold red and black, graphic shapes, high contrast, stylish', best: ['noob'] },
  { id: 'gbf', name: 'Granblue painterly', tags: 'granblue fantasy, painterly, soft watercolor shading, fantasy illustration', best: ['noob'] },
  { id: 'gacha', name: 'Gacha splash art', tags: 'splash art, official art, dynamic composition, glowing particles, vibrant colors, highly detailed', best: ['nova', 'wai', 'noob'] },
  { id: 'screencap', name: 'TV anime screencap', tags: 'anime screencap, anime coloring, flat shading, clean lineart', best: ['anime', 'noob'] },
  { id: 'vn', name: 'Visual novel CG', tags: 'visual novel, game cg, soft shading, bloom, detailed background', best: ['anime', 'nova', 'wai'] },
  { id: 'retro', name: '90s retro anime', tags: 'retro artstyle, 1990s (style), cel animation, film grain, muted colors', best: ['noob', 'anime'] },
  { id: 'ghibli', name: 'Soft hand-drawn (Ghibli-like)', tags: 'studio ghibli style, hand-drawn, watercolor background, soft natural colors', best: ['noob', 'anime'] },
  { id: 'shinkai', name: 'Shinkai skies', tags: 'makoto shinkai style, vivid sky, light rays, lens flare, detailed scenery', best: ['noob', 'anime'] },
  { id: 'semireal', name: 'Semi-realistic 2.5D', tags: 'semi-realistic, 2.5d, detailed skin texture, realistic lighting, anime face', best: ['semi', 'wai', '3d'] },
  { id: 'photo', name: 'Photo portrait', tags: 'RAW photo, natural skin texture, soft window light, 85mm, shallow depth of field, film grain', best: ['real', 'jugg'] },
  { id: 'cinema', name: 'Cinematic movie still', tags: 'cinematic still, anamorphic lens, dramatic rim light, color graded, film grain, wide shot', best: ['jugg', 'real'] },
  { id: 'cosplay', name: 'Cosplay photo', tags: 'cosplay photo, real person, detailed costume, studio lighting, photorealistic', best: ['real', 'jugg', 'semi'] },
  { id: 'glamour', name: 'Glamour / magazine', tags: 'fashion magazine photo, glamour lighting, beauty retouch, bokeh, elegant pose', best: ['jugg', 'real'] },
  { id: 'pixar', name: '3D animated movie (Pixar-like)', tags: '3d render, stylized 3d animation, expressive face, big eyes, soft global illumination, vibrant colors', best: ['toon3d', '3d'] },
  { id: 'fantasy', name: 'Painterly fantasy art', tags: 'fantasy digital painting, concept art, intricate, dramatic lighting, rich colors', best: ['paint', 'semi', 'noob'] },
  { id: 'comic', name: 'Western comic', tags: 'western comic style, bold ink outlines, halftone shading, flat colors, dynamic pose', best: ['paint', 'noob'] },
  { id: 'darkfantasy', name: 'Dark fantasy oil painting', tags: 'oil painting, dark fantasy, chiaroscuro, textured brush strokes, moody', best: ['paint', 'semi'] },
  { id: 'glossy3d', name: 'Glossy 3D', tags: '3d, 3dcg, octane render, subsurface scattering, soft volumetric lighting', best: ['3d'] },
  { id: 'watercolor', name: 'Watercolor', tags: 'watercolor (medium), traditional media, soft edges, paper texture', best: ['noob', 'anime'] },
  { id: 'ink', name: 'Ink sketch', tags: 'sketch, ink (medium), rough lineart, limited palette', best: ['noob'] },
];
const MODEL_NOTE = {
  anime: 'Clean modern anime. Best for TV-screencap and visual-novel looks; knows the big games but less sharply.',
  noob: 'Knows the most game and artist styles (HSR, Genshin, Blue Archive, Arknights…). The best pick for "make it look like X".',
  wai: 'Vivid Illustrious anime; good with game styles and the strongest for explicit scenes.',
  nova: 'Bright, high-contrast gacha look: splash art, NIKKE-style cards.',
  '3d': 'Glossy 3D game-cutscene look: in-game 3D models, 2.5D.',
  semi: 'Semi-realistic 2.5D: anime faces with realistic skin and light; still reads anime tags.',
  real: 'Photorealistic people (RealVisXL): real photos, natural skin and eyes. Not for anime looks.',
  jugg: 'Cinematic photorealism (Juggernaut): dramatic light, full body, scenes.',
  toon3d: '3D animated-movie look (DynaVision): Pixar / DreamWorks-style characters.',
  paint: 'Painterly fantasy and concept art (DreamShaper Turbo); very fast.',
};
const ART = { ctx: null, ctxAt: 0 };
const modelName = (id) => STY.find(x => x.id === id)?.name || id;
const modelOk = (id) => !!STY.find(x => x.id === id && x.installed);
const bestFor = (model) => ART_STYLES.filter(a => a.best.slice(0, 2).includes(model));

// ----- the picker (used by Settings, new story, world editor, her card, import) -----
// v: { model, preset, name, tags, neg } (mutated in place); returns nothing, calls onChange
function artPicker(el, v, { title = 'Art style', inherit = '', onChange } = {}) {
  if (!el) return;
  v.model ||= S.style || 'anime';
  const render = () => {
    const best = bestFor(v.model), others = ART_STYLES.filter(a => !best.includes(a));
    const sel = ART_STYLES.find(a => a.id === v.preset), better = sel && !sel.best.slice(0, 2).includes(v.model) ? sel.best.find(modelOk) || sel.best[0] : null;
    const chip = (a) => `<button class="achip ${v.preset === a.id ? 'on' : ''}" data-as="${a.id}">${esc(a.name)}</button>`;
    el.innerHTML = `<div class="artpick"><div class="row wrap" style="align-items:flex-end;gap:8px">
        <label class="glabel" style="flex:1;min-width:170px">Model<select data-ap="model">${STY.map(x => `<option value="${x.id}" ${x.id === v.model ? 'selected' : ''}>${esc(x.name)}${x.installed ? '' : ' (not downloaded)'}</option>`).join('')}</select></label>
        <label class="glabel" style="flex:1;min-width:170px">${esc(title)}<input data-ap="name" value="${esc(v.preset ? '' : v.name || '')}" placeholder="${esc(sel ? sel.name : inherit ? 'same as ' + inherit : 'none (the model\'s own look)')}"></label>
        <button class="ghost sm" data-ap="ai" title="Write tags for the style you typed and pick the best model">✨ Tags</button></div>
      <small class="hint">${esc(MODEL_NOTE[v.model] || '')}${modelOk(v.model) ? '' : ' · Not downloaded yet: Settings → Picture styles.'}</small>
      <div class="achips"><span class="hint">Best on this model:</span>${best.map(chip).join('') || '<span class="hint">no presets</span>'}<button class="achip ${!v.preset && !v.tags ? 'on' : ''}" data-as="">None</button></div>
      <details class="amore"><summary class="hint">Other styles (better on another model)</summary><div class="achips">${others.map(a => `${chip(a)}`).join('')}</div></details>
      ${better ? `<p class="hint warnline">${esc(sel.name)} looks best on <b>${esc(modelName(better))}</b>${modelOk(better) ? '' : ' (not downloaded)'}. <button class="ghost sm" data-ap="switch" data-m="${better}">Use ${esc(modelName(better))}</button></p>` : ''}
      ${v.tags ? `<label class="glabel">Style tags <small>(added to every picture)</small><input data-ap="tags" value="${esc(v.tags)}"></label>` : ''}</div>`;
    const q = (k) => el.querySelector(`[data-ap="${k}"]`), done = () => { render(); onChange?.(v); };
    q('model').onchange = (e) => { v.model = e.target.value; done(); };
    el.querySelectorAll('[data-as]').forEach(b => b.onclick = (e) => { e.preventDefault(); const a = ART_STYLES.find(x => x.id === b.dataset.as);
      Object.assign(v, a ? { preset: a.id, name: a.name, tags: a.tags, neg: a.neg || '' } : { preset: null, name: '', tags: '', neg: '' }); done(); });
    q('switch') && (q('switch').onclick = (e) => { e.preventDefault(); v.model = q('switch').dataset.m; done(); });
    q('tags') && (q('tags').onchange = (e) => { v.tags = e.target.value.trim(); onChange?.(v); });
    q('name').onchange = (e) => { const t = e.target.value.trim(); if (!t) return; const a = ART_STYLES.find(x => x.name.toLowerCase() === t.toLowerCase()); if (a) { Object.assign(v, { preset: a.id, name: a.name, tags: a.tags }); return done(); } Object.assign(v, { preset: null, name: t, tags: v.tags && !v.preset ? v.tags : t }); done(); };
    q('ai').onclick = async (e) => { e.preventDefault(); const t = q('name').value.trim() || v.name; if (!t) return toast('Type a style first, e.g. "Wuthering Waves" or "Makoto Shinkai"');
      const b = q('ai'); b.disabled = true; b.textContent = 'Thinking…';
      try { const j = await strictJSON('You are an expert at prompting SDXL anime models (Animagine, Illustrious, NoobAI) with Danbooru tags. One JSON object only. Never use double quotes inside strings.',
          `The user wants pictures in this art style: ${t}\nModels available:\n${STY.map(x => `- ${x.id}: ${x.name}. ${MODEL_NOTE[x.id] || x.desc || ''}${x.guide ? ' Prompting: ' + x.guide.slice(0, 420) : ''}`).join('\n')}\n\nWrite 6-12 Danbooru-style tags that make an anime model draw in that style (copyright or series tag if it is a game or show, then rendering, line, color and light tags; no character names, no poses). Pick the model that will do it best.\nReturn {"tags":"","model":"one of the ids","why":"one short sentence"}`,
          300, 0.4, j => j.tags);
        Object.assign(v, { preset: null, name: t, tags: String(j.tags).replace(/_/g, ' ').slice(0, 300) }); if (STY.some(x => x.id === j.model)) v.model = j.model; done(); toast(`🎨 ${t}: best on ${modelName(v.model)}${j.why ? ' (' + j.why + ')' : ''}`);
      } catch (er) { toast('⚠️ ' + er.message); b.disabled = false; b.textContent = '✨ Tags'; } };
  };
  render();
}
const artLabel = (a) => a?.tags ? `${a.name || 'custom'} on ${modelName(a.model)}` : a?.model ? modelName(a.model) : 'default';

// ----- which style applies to a picture -----
function artStyleOf(c) {
  const nd = c?.data?.extensions?.nightdeck || {}, sid = nd.story || nd.rpg?.story, wid = nd.world || nd.rpg?.world;
  return (nd.artStyle?.tags || nd.artStyle?.model ? nd.artStyle : null)
    || (sid && typeof STORYP !== 'undefined' && STORYP[sid]?.artStyle) || (wid && typeof WCACHE !== 'undefined' && WCACHE[wid]?.artStyle) || S.artStyle || null;
}
function artStyleNow() { const c = (ART.ctx && Date.now() - ART.ctxAt < 120e3 && chars.find(x => x.file === ART.ctx)) || cur; return c && !isGroup(c) ? artStyleOf(c) : S.artStyle || null; }
const _charTagsA = charTags;
charTags = async function (c, o) { if (c?.file) { ART.ctx = c.file; ART.ctxAt = Date.now(); } return _charTagsA(c, o); };
const _faceRefForA = faceRefFor;
faceRefFor = async function (c) { if (c?.file) { ART.ctx = c.file; ART.ctxAt = Date.now(); } return _faceRefForA(c); };
// every client picture goes through sdxlWF: add the style tags, and draw on the style's model when it is downloaded
const _sdxlWFA = sdxlWF;
sdxlWF = function (pos, neg, w, h, styleId, extra = {}) {
  const A = extra.noArtStyle ? null : artStyleNow();
  if (A) {
    const m = A.model && modelOk(A.model) ? A.model : null;
    if (m && m !== styleId) { const p0 = stylePos(styleId), n0 = styleNeg(styleId); if (p0) pos = pos.replace(p0, stylePos(m)); if (n0) neg = neg.replace(n0, styleNeg(m)); styleId = m; }
    if (A.tags && !pos.includes(A.tags)) pos = `${A.tags}, ${pos}`;
    if (A.neg) neg = `${neg}, ${A.neg}`;
  }
  return _sdxlWFA(pos, neg, w, h, styleId, extra);
};
// world art direction follows the world's art style
const _aiArtA = aiArt;
aiArt = async function (w, base) { const a = await _aiArtA(w, base); if (w?.artStyle?.tags) a.style = `${w.artStyle.tags}, ${a.style}`.slice(0, 300); return a; };

// ----- where you choose it -----
// Settings: your default
(function () {
  const box = $('#styleList'); if (!box || document.getElementById('artDefault')) return;
  const d = document.createElement('div'); d.id = 'artDefault'; d.innerHTML = '<h3 class="hubsub">Default art style</h3><p class="hint">Used for anything without its own style (new Home girls, chat pictures). Worlds, stories and girls can each pick their own.</p><div></div>';
  box.before(d); S.artStyle ||= { model: S.style || 'anime' };
  const mount = () => artPicker(d.lastElementChild, S.artStyle, { title: 'Default art style', onChange: (v) => { S.style = v.model; saveSettings(); } });
  loadStyles().then(mount);
})();
// a new story: model + art style (inherits the world's)
const _renderBriefA = renderBrief;
renderBrief = async function () {
  await _renderBriefA(); const s = ST.cur, sel = $('#stStyle'); if (!s || !sel) return;
  const w = s.worldId ? await getWorld(s.worldId) : null;
  s.artStyle ||= JSON.parse(JSON.stringify(w?.artStyle || S.artStyle || { model: s.art?.style || S.style }));
  const host = sel.closest('label'); const box = document.createElement('div'); box.style.flexBasis = '100%'; host.after(box); host.hidden = true;
  artPicker(box, s.artStyle, { title: 'Art style', inherit: w?.name, onChange: (v) => { sel.value = v.model; } }); sel.value = s.artStyle.model;
};
const _readBriefA = readBrief;
readBrief = function () { const s = _readBriefA(); if (s?.artStyle && s.art && modelOk(s.artStyle.model)) { s.art.style = s.artStyle.model; s.art.pos = stylePos(s.artStyle.model); s.art.neg = styleNeg(s.artStyle.model); } return s; };
// world editor: the world's style (its stories and people follow it)
const _renderWorldEditorA = renderWorldEditor;
renderWorldEditor = function () {
  _renderWorldEditorA(); const w = WE.w, b = $('#weArt'); if (!b) return;
  w.artStyle ||= JSON.parse(JSON.stringify(S.artStyle || { model: S.style || 'anime' }));
  const box = document.createElement('div'); box.className = 'weart'; b.closest('.panel').querySelector('h2').after(box);
  artPicker(box, w.artStyle, { title: 'Art style of this world' });
};
// her card: her own style (overrides world/story)
const _cardMenuA = cardMenu;
cardMenu = function (c) {
  _cardMenuA(c); if (cardKind(c) !== 'character' || isGroup(c)) return;
  const list = document.querySelector('.pwrlist'); if (!list) return;
  const a = artStyleOf(c), b = document.createElement('button'); b.className = 'pwr'; b.innerHTML = `<b>🎨 Art style</b><small>${esc(artLabel(a))}${c.data?.extensions?.nightdeck?.artStyle ? '' : ' (inherited)'}</small>`;
  b.onclick = () => openCharArt(c); list.insertBefore(b, list.children[3] || null);
};
function openCharArt(c) {
  const v = JSON.parse(JSON.stringify(c.data?.extensions?.nightdeck?.artStyle || artStyleOf(c) || { model: S.style }));
  sheet(`<h3>${avatarHtml(c)} ${esc(c.name)}: art style</h3><p class="hint">Every new picture of her uses this. Pictures already made stay as they are (redo them from her assets if you want them to match).</p><div id="caPick"></div>
    <div class="row end"><button class="ghost" id="caInherit">Follow her world/story</button><button class="primary" id="caSave">Save</button></div>`);
  artPicker($('#caPick'), v, {});
  const save = async (val) => { const data = JSON.parse(JSON.stringify(c.data)); data.extensions ||= {}; data.extensions.nightdeck = { ...(data.extensions.nightdeck || {}) };
    if (val) data.extensions.nightdeck.artStyle = val; else delete data.extensions.nightdeck.artStyle;
    const r = await fetch('/api/cards/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data, file: c.file, overwrite: true }) }).then(r => r.json()); if (r.error) return toast('⚠️ ' + r.error);
    c.data = data; S.charStyle = { ...(S.charStyle || {}) }; if (val) S.charStyle[c.file] = val.model; else delete S.charStyle[c.file]; saveSettings(); toast('🎨 Saved'); closeSheet(); };
  $('#caSave').onclick = () => save(v); $('#caInherit').onclick = () => save(null);
}
