// ---------- real icons instead of emoji (Lucide, ISC license) ----------
// The UI chrome (buttons, tabs, headers, menus) swaps its emoji for line icons; chat text, story text and names keep theirs.
const ICON_MAP = {
  '🏠': 'house', '💬': 'message-circle', '✨': 'sparkles', '⚙️': 'settings', '⚙': 'settings', '🎨': 'palette', '🌙': 'moon', '📖': 'book-open', '🌍': 'globe', '🌐': 'globe',
  '👤': 'user', '👥': 'users', '▶': 'play', '⏵': 'play', '✦': 'gem', '💠': 'gem', '⚔': 'swords', '🗡': 'sword', '✏': 'pencil', '✏️': 'pencil', '🖼': 'image', '🗑': 'trash-2',
  '🔁': 'refresh-cw', '↻': 'rotate-ccw', '⏻': 'power', '📊': 'chart-column', '🎬': 'clapperboard', '😸': 'smile-plus', '🧠': 'brain', '🔊': 'volume-2', '🔇': 'volume-x',
  '🎤': 'mic', '📷': 'camera', '💡': 'lightbulb', '⚡': 'zap', '❤️': 'heart', '💗': 'heart', '🃏': 'layers', '🛡': 'shield', '💚': 'heart-pulse', '⬆': 'arrow-up', '⬇': 'arrow-down',
  '💥': 'flame', '⏭': 'skip-forward', '✋': 'hand', '✕': 'x', '＋': 'plus', '➕': 'plus', '🔒': 'lock', '📘': 'book', '🪙': 'coins', '⏳': 'hourglass', '💞': 'heart', '💔': 'heart-crack', '🎀': 'ribbon', '➤': 'send', '🎁': 'gift', '🎫': 'ticket', '💗': 'heart', '💕': 'heart', '😕': 'frown', '✍': 'pen-line',
  '👑': 'crown', '🎲': 'dices', '📍': 'map-pin', '🕒': 'clock', '🎒': 'backpack', '🗺': 'map', '🔍': 'search', '📤': 'upload', '📥': 'download', '⭐': 'star', '🔥': 'flame',
  '💾': 'save', '🧪': 'flask-conical', '📱': 'smartphone', '🖥': 'monitor', '🎭': 'drama', '📝': 'notebook-pen', '🧹': 'eraser', '📦': 'package', '🔗': 'link', '⏸': 'pause',
  '⏹': 'square', '🛑': 'octagon-x', '⚠️': 'triangle-alert', '⚠': 'triangle-alert', '✅': 'circle-check', '❌': 'circle-x', '📚': 'library', '🎵': 'music', '🗣': 'audio-lines',
  '👁': 'eye', '🔔': 'bell', '📅': 'calendar', '🎁': 'gift', '🏆': 'trophy', '🧭': 'compass', '🌟': 'star', '👗': 'shirt', '💤': 'bed', '🔄': 'refresh-cw', '📋': 'clipboard',
  '🎯': 'target', '🧩': 'puzzle', '🏰': 'castle', '🚪': 'door-open', '💽': 'hard-drive', '📈': 'trending-up', '🔙': 'arrow-left', '←': 'arrow-left', '→': 'arrow-right',
};
const ICON_NAMES = [...new Set(Object.values(ICON_MAP)), 'coins', 'book-open', 'bookmark', 'music', 'heart-crack', 'flower-2', 'candy', 'cake-slice', 'coffee', 'spray-can', 'rabbit', 'flower', 'wine', 'book-heart', 'ticket', 'ribbon', 'feather', 'heart-handshake', 'shirt', 'gift', 'package', 'chevron-right', 'chevron-left', 'ellipsis', 'send', 'user-plus', 'wand-sparkles', 'film', 'scroll-text', 'menu'];
const ICON_RE = new RegExp(Object.keys(ICON_MAP).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + '\\uFE0F?', 'gu');
const ico = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="/icons/sprite.svg#${name}"/></svg>`;
let ICONS_READY = false;
// the places that are "app chrome" (never chat or story text)
const CHROME = 'nav, #tabbar, button, .ini, .dchar small, .pill, .wcard, .scard, .deckh, .side-h, h2, h3, h4, .hubb, .pwr, .crtype, .wtabs, .bctl, #workBar, .astsum, .chip, .tabs, label.glabel, .hubsub, .bhead, summary';
const NOT_CHROME = '.msg, .mtext, .bubble, #msgs, .vnbox, .vntext, .say, .story-text, [data-noicon], textarea, input, .bnum, .bskill';
function iconize(root = document.body) {
  if (!ICONS_READY || !root) return;
  const els = root.closest?.(CHROME) ? [root, ...root.querySelectorAll(CHROME)] : [...root.querySelectorAll(CHROME)];
  for (const el of els) {
    if (el.closest(NOT_CHROME)) continue;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const hits = []; let n; while ((n = walker.nextNode())) { ICON_RE.lastIndex = 0; if (ICON_RE.test(n.nodeValue) && !n.parentElement.closest(NOT_CHROME)) hits.push(n); }
    for (const t of hits) {
      const span = document.createElement('span'); span.className = 'icx';
      span.innerHTML = esc(t.nodeValue).replace(ICON_RE, (m) => ico(ICON_MAP[m] || ICON_MAP[m.replace(/️/g, '')] || 'circle'));
      t.replaceWith(...span.childNodes);
    }
  }
}
let _iconTick = 0; const _iconPend = new Set();
const _iconObs = new MutationObserver((muts) => {   // collect every change, then swap once per frame
  for (const m of muts) for (const nd of m.addedNodes) { const el = nd.nodeType === 1 ? nd : nd.parentElement; if (el) _iconPend.add(el); }
  if (_iconTick) return; _iconTick = requestAnimationFrame(() => { _iconTick = 0; const all = [..._iconPend]; _iconPend.clear(); for (const el of all) if (el.isConnected) iconize(el); });
});
async function iconsInit() {
  let ok = await fetch('/icons/sprite.svg', { method: 'HEAD' }).then(r => r.ok).catch(() => false);
  if (ok) { const t = await fetch('/icons/sprite.svg').then(r => r.text()).catch(() => ''); const have = new Set([...t.matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1])); if (ICON_NAMES.some(n => !have.has(n)) && localStorage.iconsTried !== 'v5') ok = false; }
  if (!ok) {   // first run: fetch the icons once (a few KB), then the app is offline again
    localStorage.iconsTried = 'v5';
    const r = await fetch('/api/icons/install', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names: ICON_NAMES }) }).then(r => r.json()).catch(() => ({}));
    if (!r.count) return;   // no internet / not on the PC: keep emoji
  }
  ICONS_READY = true; document.documentElement.classList.add('icons');
  iconize(document.body); _iconObs.observe(document.body, { childList: true, subtree: true, characterData: false });
}
setTimeout(iconsInit, 200);
