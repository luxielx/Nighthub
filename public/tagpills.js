// ---------- 🏷 prompt pills: every prompt / negative prompt in a picture window shows as tags you tap to remove or type to add ----------
const PILL_IDS = ['gdPos', 'gdNeg', 'rpPos', 'rpNeg', 'stcTags', 'stcNeg', 'seTags', 'seNeg'];
function splitTags(t) {   // commas and new lines, but not inside (weights:1.2) or [brackets]
  const out = []; let cur = '', d = 0;
  for (const ch of String(t || '')) {
    if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d = Math.max(0, d - 1);
    if ((ch === ',' || ch === '\n') && d === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const tagKey = (t) => t.toLowerCase().replace(/^\(+|\)+$/g, '').replace(/:[\d.]+$/, '').trim();
function weightOf(t) { const m = t.match(/^\((.+):([\d.]+)\)$/); return m ? { tag: m[1], w: +m[2] } : { tag: t, w: 1 }; }
function withWeight(tag, w) { w = Math.round(w * 100) / 100; return Math.abs(w - 1) < 0.001 ? tag : `(${tag}:${w})`; }
// duplicates: the same tag twice (any case or weight), or a tag fully covered by a more specific one ("ponytail" inside "tight ponytail")
const tagWords = (t) => tagKey(weightOf(t).tag).replace(/[()\[\]{}]/g, ' ').split(/[\s_]+/).filter(Boolean);
function dupScan(tags) {
  const info = tags.map(() => null), firstAt = new Map();
  tags.forEach((t, i) => { const k = tagKey(t); if (firstAt.has(k)) { const j = firstAt.get(k); const keepI = weightOf(t).w > weightOf(tags[j]).w ? i : j, dropI = keepI === i ? j : i; info[dropI] = { kind: 'dup', by: tags[keepI] }; if (keepI === i) firstAt.set(k, i); } else firstAt.set(k, i); });
  const W = tags.map(tagWords);
  tags.forEach((t, i) => { if (info[i] || W[i].length === 0 || /^score_|^\d+(girl|boy)s?$/i.test(tagKey(t))) return;
    const a = new Set(W[i]); const j = tags.findIndex((u, k) => k !== i && !info[k] && W[k].length > W[i].length && W[i].every(w => W[k].includes(w)));
    if (j >= 0 && a.size) info[i] = { kind: 'near', by: tags[j] }; });
  return info;
}
// overlaps: two tags about the same thing with different details ("white coat" + "lab coat", "black hair" + "silver hair"). Code finds them; the AI designer merges them
const QUALITY_ADJ = /^(beautiful|detailed|perfect|highly|very|extremely|best|high|great|intricate|ultra|sharp|absurdly|super|cute|pretty|gorgeous|nice|\d+)$/i;
const tagHead = (t) => { const w = tagWords(t); if (w.length < 2) return null; const head = w[w.length - 1].replace(/(?<=[a-z]{3})s$/, ''), mods = w.slice(0, -1).filter(x => !QUALITY_ADJ.test(x));
  return mods.length ? { head, mods: mods.join(' ') } : null; };
function overlapScan(tags, info, styleSet) {   // -> groups of tag indexes
  const by = new Map();
  tags.forEach((t, i) => { if (info?.[i] || styleSet?.has(tagKey(t)) || /^score_|^\(?(masterpiece|best quality)/i.test(t)) return; const h = tagHead(t); if (!h || /^(focus|shot|view|background|quality|score|lighting)$/.test(h.head)) return;
    (by.get(h.head) || by.set(h.head, []).get(h.head)).push({ i, mods: h.mods }); });
  return [...by.values()].filter(g => g.length > 1 && new Set(g.map(x => x.mods)).size > 1).map(g => g.map(x => x.i));
}
// the AI designer: one tag for each group of overlapping tags; everything else stays exactly where it is
async function designerFix(tags, groups) {
  const lines = groups.map((g, k) => `${k + 1}. ${g.map(i => tags[i]).join(' + ')}`).join('\n');
  const j = await strictJSON(`You are a prompt designer for anime SDXL pictures. Some tags in a prompt describe the same thing twice. For each numbered group write ONE tag that keeps what was meant: merge compatible details ("white coat" + "lab coat" -> "white lab coat"; "long hair" + "black hair" -> "long black hair"); for real contradictions ("black hair" + "silver hair") keep the more specific one, or combine if it makes sense ("black hair with silver streaks"). Keep a weight like (tag:1.2) if one had it. Short booru-style tags. One JSON object only.`,
    `Whole prompt, for context: ${tags.join(', ')}\n\nGroups:\n${lines}\n\nReturn {"fix":[{"g":1,"tag":"..."}]} with one entry per group.`, 300, 0.3, j => Array.isArray(j.fix) && j.fix.length);
  const out = [...tags], drop = new Set();
  for (const f of j.fix) { const g = groups[+f.g - 1], tag = String(f.tag || '').replace(/["\n]/g, '').trim(); if (!g || !tag) continue; out[g[0]] = tag; g.slice(1).forEach(i => drop.add(i)); }
  return out.filter((x, i) => !drop.has(i));
}
function cleanTags(text, near = false) { const t = splitTags(text), info = dupScan(t); return t.filter((x, i) => !(info[i] && (info[i].kind === 'dup' || near))).join(', '); }
// ----- the picture window's prompt, grouped: the same tags (and the same final prompt, in its own order), shown by kind -----
const PILL_GROUPED = ['gdPos', 'rpPos'];
const TAG_CATS = [   // first match wins; anything else is "Additional"
  ['style', '✨ Image & style', /\b(masterpiece|best quality|high quality|quality|absurdres|highres|newest|score_\d|very awa|detailed|ultra|8k|4k|official art|game cg|cel shading|lineart|line art|illustration|anime( style| coloring)?|realistic|photorealistic|painting|watercolor|sketch|3d|render|vibrant colors?|colorful|aesthetic|artist|style|by [a-z]|hoyoverse|honkai|genshin|star rail|aidxl|embedding|lora|source_|rating_|highly|beautiful|great score|high score|sharp)\b/i],
  ['hair', '💇 Hair', /\b(hair|bangs|ponytail|twintails?|braids?|braided|bun|ahoge|sidelocks?|bob cut|hime cut|ringlets|drills?|updo|pigtails?|fringe|hairband|hairclip|hair ornament|hairpin|streaks|highlights|gradient hair|ombre)\b/i],
  ['eyes', '👁 Eyes', /\b(eyes?|pupils?|irises?|heterochromia|eyelashes|eyeliner|eyeshadow|tsurime|tareme|slit pupils|glowing eyes)\b/i],
  ['face', '🙂 Face & expression', /\b(face|facial|smile|smiling|smirk|grin|blush|blushing|lips|lipstick|mouth|teeth|tongue|freckles|mole|makeup|expression|frown|pout|crying|tears|laughing|serious|angry|happy|sad|shy|seductive|sleepy|surprised|glasses|eyewear|sunglasses|monocle|earrings?|piercing|nose|cheeks?|forehead|eyebrows?|fang|looking at viewer|looking away|looking back|closed eyes|wink|parted lips|open mouth|closed mouth)\b/i],
  ['body', '🧍 Body', /\b(breasts?|cleavage|chest|body|skin|tan|tanned|pale|figure|curvy|slim|slender|petite|tall|short|muscular|muscles|abs|toned|waist|hips|thighs?|legs?|arms?|shoulders?|collarbone|navel|stomach|belly|butt|ass|hands?|fingers?|nails|feet|tattoo|scar|wings?|tail|horns?|animal ears|elf|pointy ears|mature female|athletic|plump|chubby|height)\b/i],
  ['outfit', '👗 Outfit & accessories', /\b(dress|shirt|blouse|top|jacket|coat|hoodie|sweater|cardigan|vest|uniform|suit|skirt|shorts|pants|jeans|trousers|kimono|yukata|hanfu|qipao|china dress|armor|cape|cloak|robe|gown|apron|swimsuit|bikini|leotard|bodysuit|lingerie|bra|panties|stockings|thighhighs|pantyhose|socks|boots|shoes|heels|sneakers|sandals|gloves|hat|cap|beret|crown|tiara|ribbon|bow|tie|necktie|choker|collar|necklace|bracelet|ring|jewelry|scarf|belt|bag|backpack|clothes|clothing|outfit|wear|wearing|sleeves?|sleeveless|lab coat|maid|nurse|school|sailor|neckline|off.shoulder|strapless|turtleneck|zipper|buttons|frills?|lace|pleated|cropped|hood|headphones|mask)\b/i],
  ['pose', '🎬 Pose & shot', /\b(standing|sitting|lying|kneeling|walking|running|leaning|crouching|squatting|pose|posing|arms (up|crossed|behind)|hand on|hands on|holding|reaching|stretching|close.up|portrait|upper body|full body|cowboy shot|head and shoulders|face focus|from (above|below|side|behind)|side view|front view|pov|dutch angle|wide shot|depth of field|bokeh|dynamic angle|selfie|solo focus|centered|looking at)\b/i],
  ['scene', '🌆 Scene & light', /\b(background|scenery|indoors|outdoors|room|bedroom|kitchen|bathroom|office|classroom|cafe|bar|street|city|town|alley|park|forest|beach|ocean|sea|lake|river|mountain|sky|clouds?|night|day|sunset|sunrise|dusk|dawn|evening|morning|rain|snow|fog|light|lighting|lights|lit|neon|glow|shadow|sunlight|moonlight|backlighting|rim light|lamp|window|mirror|reflection|bed|chair|table|couch|sofa|wall|floor|door|stairs|building|castle|temple|shrine|garden|flowers?|tree|cherry blossoms|petals|fire|water|smoke|atmosphere|ambient|cinematic|simple background|white background|scene)\b/i],
  ['char', '👤 Characteristics', /\b(\d+(girl|boy|other)s?|solo|adult|woman|women|female|lady|girl|man|male|mature|young adult|milf|office lady|teacher|student|nurse|maid|knight|witch|princess|queen|idol|gyaru|tomboy|ojou.sama|elegant|confident|cute|kawaii|cool|gentle|tsundere|kuudere|yandere|dandere|smug|playful|innocent|mysterious|cold|kind|age|years old)\b/i],
];
const TAG_ORDER = ['char', 'style', 'hair', 'eyes', 'face', 'body', 'outfit', 'pose', 'scene', 'other'];
function tagCat(t, styleSet) {
  const k = tagKey(weightOf(t).tag);
  if (/^\d+(girl|boy|other)s?$|^solo$|^adult$|^mature (female|woman)$/.test(k)) return 'char';
  if (styleSet?.has(k)) return 'style';
  if (/\b(face focus|close.up|portrait|upper body|full body|cowboy shot|head and shoulders)\b/.test(k)) return 'pose';
  for (const [id, , re] of TAG_CATS) if (re.test(k)) return id;
  return 'other';
}
const catLabel = (id) => id === 'other' ? '➕ Additional' : TAG_CATS.find(x => x[0] === id)[1];
function pillify(ta) {
  if (!ta || ta.__pills) return; ta.__pills = true;
  const neg = /neg/i.test(ta.id), proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  const box = document.createElement('div'); box.className = 'tpills' + (neg ? ' neg' : '');
  ta.after(box); ta.classList.add('tp-hidden');
  let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
  Object.defineProperty(ta, 'value', { configurable: true, get() { return proto.get.call(ta); }, set(v) { proto.set.call(ta, v); later(); } });   // code that fills the box updates the pills too
  ta.addEventListener('input', later); box.addEventListener('keydown', (e) => { if (e.target.classList?.contains('tpadd') && e.key === 'Enter') box.__undo = null; });
  const write = (tags) => { proto.set.call(ta, tags.join(', ')); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true })); };
  const grouped = !neg && PILL_GROUPED.includes(ta.id);
  let flat = !!(typeof S !== 'undefined' && S.pillsFlat);
  function render() {
    if (!box.isConnected) return;
    const styleSet0 = new Set(splitTags(typeof stylePos === 'function' && $('#gdStyle') ? stylePos($('#gdStyle').value) : '').map(tagKey));
    const tags = splitTags(proto.get.call(ta)), info = dupScan(tags), nDup = info.filter(Boolean).length, fe = document.activeElement;
    const ovl = neg ? [] : overlapScan(tags, info, styleSet0); ovl.forEach((g, k) => g.forEach(i => { if (!info[i]) info[i] = { kind: 'ovl', g: k, by: g.filter(x => x !== i).map(x => tags[x]).join('", "') }; }));
    const nFix = nDup + ovl.length, focus = fe?.classList.contains('tpadd') && box.contains(fe), typed = focus ? fe.value : '', fcat = focus ? fe.dataset.cat || '' : '';
    const pill = (t, i) => { const d = info[i]; const { w } = weightOf(t);
      return `<span class="tpill${d ? ' ' + d.kind : ''}${d?.kind === 'ovl' ? ' og' + (d.g % 4) : ''}${w !== 1 ? (w > 1 ? ' up' : ' down') : ''}" data-i="${i}" title="${d ? (d.kind === 'dup' ? `Duplicate of "${esc(d.by)}". ` : d.kind === 'ovl' ? `Describes the same thing as "${esc(d.by)}" (🧹 lets the AI designer merge them). ` : `Already covered by "${esc(d.by)}". `) : ''}Tap ✕ to remove · double-click to edit · − / + weight"><button class="tpw" data-w="-1" tabindex="-1">−</button><em>${esc(t)}</em><button class="tpw" data-w="1" tabindex="-1">+</button><button class="tpx" data-x="${i}" tabindex="-1" title="Remove">✕</button></span>`; };
    const tools = `${nFix ? `<button class="tpclean" type="button" title="Removes repeated tags and tags covered by a more specific one; overlapping tags (same thing, different details) are merged by the AI designer">${box.__fixing ? '<span class="spin"></span> designing…' : `🧹 Fix ${[nDup ? nDup + ' duplicate' + (nDup > 1 ? 's' : '') : '', ovl.length ? ovl.length + ' overlap' + (ovl.length > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')}`}</button>` : ''}${box.__undo != null ? '<button class="tpundo" type="button" title="Put the prompt back as it was before the fix">↶ Undo fix</button>' : ''}${grouped ? `<button class="tpgrp" type="button" title="Show the tags by kind, or in one row">${flat ? '▤ Grouped' : '▦ One row'}</button>` : ''}<button class="tptxt" type="button" title="Edit the whole prompt as text">${ta.classList.contains('tp-hidden') ? '✏ Text' : '▦ Pills'}</button><small class="tpcount">${tags.length} tags</small>`;
    box.classList.toggle('grouped', grouped && !flat);
    if (grouped && !flat) {   // by kind; the final prompt keeps every tag in its own order
      const styleSet = new Set(splitTags(typeof stylePos === 'function' && $('#gdStyle') ? stylePos($('#gdStyle').value) : '').map(tagKey));
      const by = {}; tags.forEach((t, i) => (by[tagCat(t, styleSet)] ||= []).push(i));
      box.innerHTML = TAG_ORDER.map(cid => `<div class="tpgroup" data-cat="${cid}"><small class="tpglabel">${catLabel(cid)}</small><div class="tpgpills">${(by[cid] || []).map(i => pill(tags[i], i)).join('')}<input class="tpadd" data-cat="${cid}" placeholder="+ ${cid === 'other' ? 'other tags' : 'add'}"></div></div>`).join('') +
        `<div class="tptools">${tools}</div><details class="tpfinal"><summary>📝 Final prompt (what is sent, ${tags.length} tags)</summary><div>${esc(tags.join(', '))}</div></details>`;
    } else
      box.innerHTML = tags.map(pill).join('') + `<input class="tpadd" placeholder="${tags.length ? '+ add tags (Enter)' : (neg ? 'what to avoid… (Enter)' : 'type tags, Enter to add')}">` + tools;
    if (focus) { const n = box.querySelector(`.tpadd${fcat ? `[data-cat="${fcat}"]` : ''}`); if (n) { n.value = typed; n.focus(); } }
    const g = box.querySelector('.tpgrp'); if (g) g.onclick = (e) => { e.preventDefault(); flat = !flat; if (typeof S !== 'undefined') { S.pillsFlat = flat; saveSettings?.(); } render(); };
    box.querySelectorAll('[data-x]').forEach(b => b.onclick = (e) => { e.preventDefault(); const t = splitTags(proto.get.call(ta)); t.splice(+b.dataset.x, 1); write(t); render(); });
    box.querySelectorAll('.tpw').forEach(b => b.onclick = (e) => { e.preventDefault(); const i = +b.closest('.tpill').dataset.i, t = splitTags(proto.get.call(ta)), { tag, w } = weightOf(t[i]);
      t[i] = withWeight(tag, Math.max(0.3, Math.min(2, w + 0.1 * +b.dataset.w))); write(t); render(); });
    box.querySelectorAll('.tpill em').forEach(em => em.ondblclick = () => { const i = +em.closest('.tpill').dataset.i, t = splitTags(proto.get.call(ta)); const old = t.splice(i, 1)[0]; write(t); render(); const n = box.querySelector('.tpadd'); n.value = old; n.focus(); });
    // adding in a group puts the tag after that group's last tag (so the prompt keeps its order); one row: at the end
    const styleSet = new Set(splitTags(typeof stylePos === 'function' && $('#gdStyle') ? stylePos($('#gdStyle').value) : '').map(tagKey));
    box.querySelectorAll('.tpadd').forEach(inp => {
      const cat = inp.dataset.cat || '', sel = `.tpadd${cat ? `[data-cat="${cat}"]` : ''}`;
      const add = () => { const list = splitTags(inp.value); if (!list.length) return; const t = splitTags(proto.get.call(ta)), have = new Set(t.map(tagKey));
        let at = -1; if (cat) t.forEach((x, i) => { if (tagCat(x, styleSet) === cat) at = i; });
        for (const x of list) if (!have.has(tagKey(x))) { if (at >= 0) t.splice(++at, 0, x); else t.push(x); have.add(tagKey(x)); }
        inp.value = ''; write(t); render(); box.querySelector(sel)?.focus(); };
      inp.onkeydown = (e) => {
        if (e.key === 'Enter' || (e.key === ',' && inp.value.trim() && !/[([{][^)\]}]*$/.test(inp.value))) { e.preventDefault(); e.stopPropagation(); add(); }
        else if (e.key === 'Backspace' && !inp.value) { const t = splitTags(proto.get.call(ta)); let k = t.length - 1; if (cat) { k = -1; t.forEach((x, i) => { if (tagCat(x, styleSet) === cat) k = i; }); }
          if (k >= 0) { const last = t.splice(k, 1)[0]; write(t); render(); const n = box.querySelector(sel); if (n) { n.value = last; n.focus(); } e.preventDefault(); } }
      };
      inp.onblur = () => { if (inp.value.trim()) add(); };
    });
    const cl = box.querySelector('.tpclean'); if (cl) cl.onclick = async (e) => { e.preventDefault(); if (box.__fixing) return;
      const before = proto.get.call(ta), inf = dupScan(splitTags(before)); let t = splitTags(before).filter((x, i) => !inf[i]);   // 1) plain duplicates: code
      const groups = neg ? [] : overlapScan(t, dupScan(t), styleSet0);
      if (groups.length) { box.__fixing = true; render();   // 2) overlaps: the AI designer
        try { t = await designerFix(t, groups); toast(`🪄 Merged ${groups.length} overlap${groups.length > 1 ? 's' : ''}`); } catch (er) { toast('⚠️ The AI designer could not answer: ' + er.message); }
        box.__fixing = false; }
      box.__undo = before; write(t); render(); };
    const un = box.querySelector('.tpundo'); if (un) un.onclick = (e) => { e.preventDefault(); const b = box.__undo; box.__undo = null; write(splitTags(b)); render(); };
    box.querySelector('.tptxt').onclick = (e) => { e.preventDefault(); ta.classList.toggle('tp-hidden'); if (!ta.classList.contains('tp-hidden')) ta.focus(); render(); };
  }
  render();
}
// enhance prompt boxes as they appear (picture windows, redo, review, style cards…)
new MutationObserver(() => { for (const id of PILL_IDS) { const el = document.getElementById(id); if (el && el.tagName === 'TEXTAREA' && !el.__pills && !el.readOnly) pillify(el); } })
  .observe(document.body, { childList: true, subtree: true });

// every picture that leaves the app: exact repeats are dropped (the same tag twice only wastes the model's attention)
const _sdxlWFdup = sdxlWF;
sdxlWF = function (...a) { const wf = _sdxlWFdup(...a); try { for (const id of ['6', '7']) if (wf?.[id]?.inputs?.text) wf[id].inputs.text = cleanTags(wf[id].inputs.text); } catch (e) {} return wf; };

// a face portrait is about HER: drop held props, lower-body clothes and scenery words from her look tags
const PORTRAIT_DROP_C = /\b(aesthetic|aura|vibe|atmosphere|cart|vendor|stall|staff|wand|sword|katana|knife|dagger|gun|pistol|rifle|weapon|blade|spear|shield|bag|backpack|briefcase|holding|wielding|carrying|boots?|shoes?|sneakers|heels|sandals|pants|trousers|jeans|cargo|skirt|shorts|socks|stockings|thighhighs|pantyhose|legs?|ankles?|feet|knees?|background|scenery|street|city|room|forest|laboratory|lab(?! coat)|office|tavern|castle|building|vehicle)\b/i;
const portraitClean = (t) => splitTags(t).filter(x => !PORTRAIT_DROP_C.test(x)).join(', ');
// adults only: child words never stay in a positive prompt
const _sdxlWFadult = sdxlWF;
sdxlWF = function (...a) { const wf = _sdxlWFadult(...a); try { if (wf?.['6']?.inputs?.text) wf['6'].inputs.text = splitTags(wf['6'].inputs.text).filter(x => !/\b(child|children|kid|loli|shota|toddler|young girl|little girl|underage|aged down)\b/i.test(x)).join(', '); } catch (e) {} return wf; };
