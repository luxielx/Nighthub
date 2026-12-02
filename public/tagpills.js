// ---------- 🏷 prompt pills: every prompt / negative prompt in a picture window shows as tags you tap to remove or type to add ----------
const PILL_IDS = ['gdPos', 'gdNeg', 'redoPos', 'redoNeg', 'rpPos', 'rpNeg', 'stcTags', 'stcNeg', 'seTags', 'seNeg'];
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
function cleanTags(text, near = false) { const t = splitTags(text), info = dupScan(t); return t.filter((x, i) => !(info[i] && (info[i].kind === 'dup' || near))).join(', '); }
function pillify(ta) {
  if (!ta || ta.__pills) return; ta.__pills = true;
  const neg = /neg/i.test(ta.id), proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  const box = document.createElement('div'); box.className = 'tpills' + (neg ? ' neg' : '');
  ta.after(box); ta.classList.add('tp-hidden');
  let raf = 0; const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };
  Object.defineProperty(ta, 'value', { configurable: true, get() { return proto.get.call(ta); }, set(v) { proto.set.call(ta, v); later(); } });   // code that fills the box updates the pills too
  ta.addEventListener('input', later);
  const write = (tags) => { proto.set.call(ta, tags.join(', ')); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true })); };
  function render() {
    if (!box.isConnected) return;
    const tags = splitTags(proto.get.call(ta)), info = dupScan(tags), nDup = info.filter(Boolean).length, focus = document.activeElement?.classList.contains('tpadd') && box.contains(document.activeElement), typed = focus ? document.activeElement.value : '';
    box.innerHTML = tags.map((t, i) => { const d = info[i]; const { w } = weightOf(t);
      return `<span class="tpill${d ? ' ' + d.kind : ''}${w !== 1 ? (w > 1 ? ' up' : ' down') : ''}" data-i="${i}" title="${d ? (d.kind === 'dup' ? `Duplicate of "${esc(d.by)}". ` : `Already covered by "${esc(d.by)}". `) : ''}Tap ✕ to remove · double-click to edit · − / + weight"><button class="tpw" data-w="-1" tabindex="-1">−</button><em>${esc(t)}</em><button class="tpw" data-w="1" tabindex="-1">+</button><button class="tpx" data-x="${i}" tabindex="-1" title="Remove">✕</button></span>`; }).join('') +
      `<input class="tpadd" placeholder="${tags.length ? '+ add tags (Enter)' : (neg ? 'what to avoid… (Enter)' : 'type tags, Enter to add')}">${nDup ? `<button class="tpclean" type="button" title="Remove repeated tags and tags already covered by a more specific one">🧹 ${nDup} duplicate${nDup > 1 ? 's' : ''}</button>` : ''}<button class="tptxt" type="button" title="Edit the whole prompt as text">${ta.classList.contains('tp-hidden') ? '✏ Text' : '▦ Pills'}</button><small class="tpcount">${tags.length} tags</small>`;
    const inp = box.querySelector('.tpadd');
    if (focus) { inp.value = typed; inp.focus(); }
    box.querySelectorAll('[data-x]').forEach(b => b.onclick = (e) => { e.preventDefault(); const t = splitTags(proto.get.call(ta)); t.splice(+b.dataset.x, 1); write(t); render(); });
    box.querySelectorAll('.tpw').forEach(b => b.onclick = (e) => { e.preventDefault(); const i = +b.closest('.tpill').dataset.i, t = splitTags(proto.get.call(ta)), { tag, w } = weightOf(t[i]);
      t[i] = withWeight(tag, Math.max(0.3, Math.min(2, w + 0.1 * +b.dataset.w))); write(t); render(); });
    box.querySelectorAll('.tpill em').forEach(em => em.ondblclick = () => { const i = +em.closest('.tpill').dataset.i, t = splitTags(proto.get.call(ta)); const old = t.splice(i, 1)[0]; write(t); render(); const n = box.querySelector('.tpadd'); n.value = old; n.focus(); });
    const add = () => { const list = splitTags(inp.value); if (!list.length) return; const t = splitTags(proto.get.call(ta)), have = new Set(t.map(tagKey)); for (const x of list) if (!have.has(tagKey(x))) { t.push(x); have.add(tagKey(x)); } inp.value = ''; write(t); render(); box.querySelector('.tpadd').focus(); };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter' || (e.key === ',' && inp.value.trim() && !/[([{][^)\]}]*$/.test(inp.value))) { e.preventDefault(); e.stopPropagation(); add(); }
      else if (e.key === 'Backspace' && !inp.value) { const t = splitTags(proto.get.call(ta)); if (t.length) { const last = t.pop(); write(t); render(); const n = box.querySelector('.tpadd'); n.value = last; n.focus(); e.preventDefault(); } }
    };
    inp.onblur = () => { if (inp.value.trim()) add(); };
    const cl = box.querySelector('.tpclean'); if (cl) cl.onclick = (e) => { e.preventDefault(); const t = splitTags(proto.get.call(ta)), inf = dupScan(t); write(t.filter((x, i) => !inf[i])); render(); };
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
const PORTRAIT_DROP_C = /\b(aesthetic|aura|vibe|atmosphere|cart|vendor|stall|staff|wand|sword|katana|knife|dagger|gun|pistol|rifle|weapon|blade|spear|shield|bag|backpack|briefcase|holding|wielding|carrying|boots?|shoes?|sneakers|heels|sandals|pants|trousers|jeans|cargo|skirt|shorts|socks|stockings|thighhighs|pantyhose|legs?|ankles?|feet|knees?|background|scenery|street|city|room|forest|laboratory|lab|office|tavern|castle|building|vehicle)\b/i;
const portraitClean = (t) => splitTags(t).filter(x => !PORTRAIT_DROP_C.test(x)).join(', ');
// adults only: child words never stay in a positive prompt
const _sdxlWFadult = sdxlWF;
sdxlWF = function (...a) { const wf = _sdxlWFadult(...a); try { if (wf?.['6']?.inputs?.text) wf['6'].inputs.text = splitTags(wf['6'].inputs.text).filter(x => !/\b(child|children|kid|loli|shota|toddler|young girl|little girl|underage|aged down)\b/i.test(x)).join(', '); } catch (e) {} return wf; };
