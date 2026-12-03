// ---------- simpler navigation: Home · Chat · Make · Settings, and one hub per world / story ----------
(function navSetup() {
  // bottom bar + top bar: Deck→Home, Create→Make, picture Studio moves inside Make
  document.querySelectorAll('nav button[data-view="studio"]').forEach(b => b.remove());
  document.querySelectorAll('nav button[data-view="deck"]').forEach(b => { const s = b.querySelector('span'); if (s) s.textContent = 'Home'; else b.textContent = '🏠 Home'; });
  document.querySelectorAll('nav button[data-view="create"]').forEach(b => { const s = b.querySelector('span'); if (s) s.textContent = 'Make'; else b.textContent = '✨ Make'; });
  // Make: one row for everything you can make
  const ct = $('.crtype');
  if (ct) {
    const pics = document.createElement('button'); pics.textContent = '🎨 Pictures'; pics.onclick = () => show('studio');
    const afk = document.createElement('button'); afk.textContent = '🌙 AFK mode'; afk.className = 'afkbtn'; afk.onclick = () => openAfkSheet();
    ct.append(pics, afk);
  }
  // the picture studio gets a way back
  const sv = $('#view-studio');
  if (sv && !sv.querySelector('.backmake')) { const b = document.createElement('button'); b.className = 'ghost sm backmake'; b.textContent = '← Make'; b.onclick = () => show('create'); sv.prepend(b); }
  // Home: worlds and their stories together
  const hs = [...document.querySelectorAll('#view-deck .deckh')];
  const hStories = hs.find(h => /STORIES/.test(h.textContent)), hWorlds = hs.find(h => /WORLDS/.test(h.textContent));
  if (hStories) hStories.hidden = true; const ds = $('#deckStories'); if (ds) ds.hidden = true;
  if (hWorlds) hWorlds.textContent = '// WORLDS & STORIES';
})();

// one row: each world card, then the stories written in it
renderDeckWorlds = async function () {
  const box = $('#deckWorlds'); if (!box) return;
  if (!WORLDS.length) await listWorlds();
  if (typeof listStories === 'function') await listStories();
  const stories = ST?.list || [];
  const list = [...WORLDS].sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const storyCard = (x) => `<div class="dchar scard sub" data-sid="${x.id}">${x.cover ? `<img src="${x.cover}">` : '<div class="ini">📖</div>'}<b>${esc(x.title || 'Untitled')}</b><small>${statusPill(x)}</small></div>`;
  const orphans = stories.filter(x => !list.some(w => w.id === x.worldId));
  box.innerHTML = list.map(w => `<div class="wgroup"><div class="dchar wcard" data-wid="${w.id}">${w.cover ? `<img src="${w.cover}">` : '<div class="ini">🌍</div>'}<b>${esc(w.name)}</b><small>${w.regions || 0} regions · ${w.npcs} people</small></div>${stories.filter(x => x.worldId === w.id).map(storyCard).join('')}</div>`).join('')
    + (orphans.length ? `<div class="wgroup"><div class="dchar wcard dim"><div class="ini">⚠</div><b>World deleted</b><small>Tap a story to delete or keep it</small></div>${orphans.map(storyCard).join('')}</div>` : '')
    + `<div class="dchar add" data-newworld><div class="ini">＋</div><b>New world</b><small>Then write stories in it</small></div>`;
  box.querySelectorAll('[data-wid]').forEach(t => t.onclick = () => worldHub(WORLDS.find(x => x.id === t.dataset.wid)));
  box.querySelectorAll('[data-sid]').forEach(t => t.onclick = () => storyHub(stories.find(x => x.id === t.dataset.sid)));
  box.querySelector('[data-newworld]').onclick = () => openWorldEditor(null);
};
renderDeckStories = async function () { return renderDeckWorlds(); };

function hubBtn(id, icon, label, sub = '', cls = '') { return `<button class="hubb ${cls}" id="${id}"><i>${icon}</i><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</button>`; }
function worldHub(w) {
  if (!w) return;
  const advs = chars.filter(c => c.data?.extensions?.nightdeck?.rpg?.world === w.id && !c.data?.extensions?.nightdeck?.rpg?.story);
  const stories = (ST?.list || []).filter(x => x.worldId === w.id);
  sheet(`<div class="hubh">${w.cover ? `<img src="${w.cover}">` : '<div class="ini">🌍</div>'}<div><h3>${esc(w.name)}</h3><p class="hint">${esc(w.tagline || '')}</p></div></div>
    <div class="hubgrid">
      ${hubBtn('hPlay', '▶', 'Play', 'Free adventure in this world')}
      ${hubBtn('hWarp', '✦', 'Warp', 'Recruit her people')}
      ${hubBtn('hBattle', '⚔', 'Battle', '30 stages')}
      ${hubBtn('hTeam', '👥', 'Roster & team')}
      ${hubBtn('hStory', '📖', 'New story', 'Writers\' room, set here')}
      ${hubBtn('hEdit', '✏', 'Edit world')}
    </div>
    ${advs.length ? `<h4 class="hubsub">Continue</h4><div class="pwrlist">${advs.map(c => `<button class="pwr" data-adv="${esc(c.file)}"><b>⏵ ${esc(c.name)}</b></button>`).join('')}</div>` : ''}
    ${stories.length ? `<h4 class="hubsub">Stories in this world</h4><div class="pwrlist">${stories.map(x => `<button class="pwr" data-st="${x.id}"><b>📖 ${esc(x.title)}</b><small>${statusPill(x)}</small></button>`).join('')}</div>` : ''}
    <div class="pwrlist" style="margin-top:10px"><button class="pwr danger" id="hDel"><b>🗑 Delete world</b><small>Goes to the trash folder (data\\trash)</small></button></div>`);
  const scope = 'world:' + w.id;
  $('#hPlay').onclick = () => openAdventureSheet(w.id);
  $('#hWarp').onclick = () => { closeSheet(); openWarp(scope, 'warp'); };
  $('#hBattle').onclick = () => { closeSheet(); openWarp(scope, 'battle'); };
  $('#hTeam').onclick = () => { closeSheet(); openWarp(scope, 'team'); };
  $('#hStory').onclick = () => { closeSheet(); newStoryIn(w.id); };
  $('#hEdit').onclick = () => { closeSheet(); openWorldEditor(w.id); };
  document.querySelectorAll('[data-adv]').forEach(b => b.onclick = () => { closeSheet(); openChar(chars.find(c => c.file === b.dataset.adv)); });
  document.querySelectorAll('[data-st]').forEach(b => b.onclick = () => storyHub(stories.find(x => x.id === b.dataset.st)));
  $('#hDel').onclick = async () => { const b = $('#hDel'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.querySelector('b').textContent = `Really delete ${w.name}? Tap again`; return; }
    await fetch('/api/worlds/' + w.id, { method: 'DELETE' }); delete WCACHE[w.id]; await listWorlds(); renderDeckWorlds(); closeSheet(); toast(`${w.name} moved to trash`); };
}
function storyHub(x) {
  if (!x) return;
  const plays = chars.filter(c => c.data?.extensions?.nightdeck?.rpg?.story === x.id), ready = x.playable || x.status === 'ready', w = WORLDS.find(v => v.id === x.worldId);
  sheet(`<div class="hubh">${x.cover ? `<img src="${x.cover}">` : '<div class="ini">📖</div>'}<div><h3>${esc(x.title)}</h3><p class="hint">${esc(x.logline || '')}</p><p class="hint">${statusPill(x)}${w ? ` · in 🌍 ${esc(w.name)}` : ''}</p></div></div>
    <div class="hubgrid">
      ${ready ? hubBtn('hPlay', '▶', 'Play', 'New playthrough') : hubBtn('hRoom', '📊', 'Writers\' room', x.status === 'draft' ? 'Finish the brief' : 'Progress, pause, resume')}
      ${ready ? hubBtn('hWarp', '✦', 'Warp', 'Recruit the cast') : ''}
      ${ready ? hubBtn('hBattle', '⚔', 'Battle', '30 stages') : ''}
      ${ready ? hubBtn('hTeam', '👥', 'Roster & team') : ''}
      ${ready ? hubBtn('hRoom', '📊', 'Writers\' room') : ''}
      ${ready ? hubBtn('hClone', '🔁', 'Clone', 'Replay from episode 1') : ''}
      ${w ? hubBtn('hWorld', '🌍', 'Its world') : ''}
    </div>
    ${plays.length ? `<h4 class="hubsub">Continue</h4><div class="pwrlist">${plays.map(c => `<button class="pwr" data-splay="${esc(c.file)}"><b>⏵ ${esc(c.name)}</b><small>${esc(c.data?.extensions?.nightdeck?.rpg?.role?.name || '')}</small></button>`).join('')}</div>` : ''}`);
  const scope = 'story:' + x.id, on = (id, f) => { const b = $('#' + id); if (b) b.onclick = f; };
  on('hPlay', () => { closeSheet(); startStory(x.id); });
  on('hWarp', () => { closeSheet(); openWarp(scope, 'warp'); });
  on('hBattle', () => { closeSheet(); openWarp(scope, 'battle'); });
  on('hTeam', () => { closeSheet(); openWarp(scope, 'team'); });
  on('hRoom', () => { closeSheet(); openStudio(x.id); });
  on('hClone', () => cloneStory(x));
  on('hWorld', () => worldHub(w));
  document.querySelectorAll('[data-splay]').forEach(b => b.onclick = () => { closeSheet(); openChar(chars.find(c => c.file === b.dataset.splay)); });
}
storyMenu = storyHub;
// start a new story with its world already picked
async function newStoryIn(worldId) {
  await openStudio(null);
  ST.cur = { status: 'draft', episodes: 10, worldId, protagonist: { name: S.user }, art: { style: S.style || 'anime', full: true, face: addonOk('face') } }; renderBrief();
}
setTimeout(() => renderDeckWorlds(), 300);
