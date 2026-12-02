// ---------- visual-novel view: the latest reply, line by line, over the scene (her portrait as the sprite) ----------
function speakerCard(name) {
  const n = String(name).toLowerCase();
  try { const w = typeof curWorld === 'function' ? curWorld() : null; const npc = (w?.npcs || []).find(x => x.name.toLowerCase() === n || x.name.toLowerCase().split(' ')[0] === n);
    if (npc?.file) return chars.find(c => c.file === npc.file) || null; } catch (e) {}
  return chars.find(c => c.name.toLowerCase() === n) || null;
}
const _renderMsgs0 = renderMsgs;
renderMsgs = function () { _renderMsgs0.apply(this, arguments); try { if (S.vn) renderVN(); } catch (e) {} };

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
  const c = who ? speakerCard(who) : (!isAdventure() && !isGroup() ? (charOf(m) || cur) : null); if (!c) return null;
  return c.avatar || null;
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
  h.insertBefore(b, $('#btnEditChar'));   // the sticker button is retired
})();
