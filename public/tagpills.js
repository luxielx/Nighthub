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
    const tags = splitTags(proto.get.call(ta)), seen = new Set(), focus = document.activeElement?.classList.contains('tpadd') && box.contains(document.activeElement), typed = focus ? document.activeElement.value : '';
    box.innerHTML = tags.map((t, i) => { const k = tagKey(t), dup = seen.has(k); seen.add(k); const { w } = weightOf(t);
      return `<span class="tpill${dup ? ' dup' : ''}${w !== 1 ? (w > 1 ? ' up' : ' down') : ''}" data-i="${i}" title="${dup ? 'Duplicate tag. ' : ''}Tap ✕ to remove · double-click to edit · − / + weight"><button class="tpw" data-w="-1" tabindex="-1">−</button><em>${esc(t)}</em><button class="tpw" data-w="1" tabindex="-1">+</button><button class="tpx" data-x="${i}" tabindex="-1" title="Remove">✕</button></span>`; }).join('') +
      `<input class="tpadd" placeholder="${tags.length ? '+ add tags (Enter)' : (neg ? 'what to avoid… (Enter)' : 'type tags, Enter to add')}"><button class="tptxt" type="button" title="Edit the whole prompt as text">${ta.classList.contains('tp-hidden') ? '✏ Text' : '▦ Pills'}</button><small class="tpcount">${tags.length} tags</small>`;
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
    box.querySelector('.tptxt').onclick = (e) => { e.preventDefault(); ta.classList.toggle('tp-hidden'); if (!ta.classList.contains('tp-hidden')) ta.focus(); render(); };
  }
  render();
}
// enhance prompt boxes as they appear (picture windows, redo, review, style cards…)
new MutationObserver(() => { for (const id of PILL_IDS) { const el = document.getElementById(id); if (el && el.tagName === 'TEXTAREA' && !el.__pills && !el.readOnly) pillify(el); } })
  .observe(document.body, { childList: true, subtree: true });
