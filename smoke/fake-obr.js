// A fake Owlbear Rodeo host: just enough of the SDK's postMessage protocol (@owlbear-rodeo/sdk
// 3.1.0, lib/messages/MessageBus.js) to load an extension from its manifest and drive it in a
// headless browser: the action popover, the background page, context menus on tokens, popovers,
// modals, notifications, scene items and room metadata, broadcasts.
//
// The protocol: each extension page is an iframe whose URL carries `obrref`, base64 of
// "<host origin> <room id>". The host sends it {id: "OBR_READY", data: {ref, userId}}; the page
// sends {id, data, ref, nonce} to its parent; the host answers {id: `${id}_RESPONSE${nonce}`,
// data} (or `_ERROR`). Events are {id: "OBR_..._EVENT_...", data}.
//
// URL: fake-obr.html?ext=<manifest URL>&role=GM|PLAYER&player=<id>&name=<name>&room=<id>
// Two hosts (a GM and a player) share a room through window.__relay (the test wires it).
const q = new URLSearchParams(location.search);
const MANIFEST = q.get('ext');
const ROLE = q.get('role') === 'PLAYER' ? 'PLAYER' : 'GM';
const PLAYER = q.get('player') || (ROLE === 'GM' ? 'gm-1' : 'player-1');
const NAME = q.get('name') || (ROLE === 'GM' ? 'GM' : 'Player');
const ROOM = q.get('room') || 'room-1';

const THEME = {
  mode: 'DARK',
  primary: { light: '#d0b8ff', main: '#bb99ff', dark: '#8a6cd1', contrastText: '#000000' },
  secondary: { light: '#ffd3e0', main: '#ee99ff', dark: '#b46bc2', contrastText: '#000000' },
  background: { default: '#1e2231', paper: '#3d4051' },
  text: { primary: '#ffffff', secondary: 'rgba(255, 255, 255, 0.7)', disabled: 'rgba(255, 255, 255, 0.5)' },
};

const now = () => new Date().toISOString();
const item = (o) => ({ type: 'IMAGE', visible: true, locked: false, zIndex: 1, rotation: 0, scale: { x: 1, y: 1 }, lastModified: now(), lastModifiedUserId: o.createdUserId, metadata: {}, layer: 'CHARACTER', ...o });

const state = {
  items: [
    item({ id: 'tok-isra', name: 'Isra', createdUserId: 'player-1', position: { x: 160, y: 150 }, color: '#5b8def' }),
    item({ id: 'tok-goblin', name: 'Goblin', createdUserId: 'gm-1', position: { x: 360, y: 210 }, color: '#7a9a3a' }),
    item({ id: 'tok-map', name: 'Map', createdUserId: 'gm-1', layer: 'MAP', position: { x: 0, y: 0 } }),
  ],
  room: {},
  menus: [], // {id, icons, frame}
  notifications: [],
  log: [],
  subs: new Map(), // event id -> Set(frame)
};
window.__host = state;

let manifest = null;
let extOrigin = '';
const frames = new Map(); // window -> {el, ref, url}

const obrref = btoa(`${location.origin} ${ROOM}`);
const withRef = (url) => { const u = new URL(url, MANIFEST); u.searchParams.set('obrref', obrref); return u.toString(); };

function makeFrame(url, cls, parent) {
  const el = document.createElement('iframe');
  el.className = cls;
  el.src = withRef(url);
  el.setAttribute('allow', 'clipboard-write');
  const ref = `ref-${Math.random().toString(36).slice(2, 10)}`;
  el.addEventListener('load', () => {
    frames.set(el.contentWindow, { el, ref, url });
    el.contentWindow.postMessage({ id: 'OBR_READY', data: { ref, userId: PLAYER } }, extOrigin);
  });
  parent.append(el);
  return el;
}

const send = (frame, id, data) => { try { frame.el.contentWindow?.postMessage({ id, data }, extOrigin); } catch { /* gone */ } };
const emit = (event, data) => { for (const f of state.subs.get(event) || []) if (f.el.isConnected) send(f, event, data); };
const sub = (event, f) => { if (!state.subs.has(event)) state.subs.set(event, new Set()); state.subs.get(event).add(f); };

// ------------------------------------------------------------------ the room, shared with the other host

function applyRoom(update) {
  for (const [k, v] of Object.entries(update)) { if (v === undefined) delete state.room[k]; else state.room[k] = v; }
  emit('OBR_ROOM_METADATA_EVENT_CHANGE', { metadata: state.room });
}
function applyUpdates(updates) {
  for (const u of updates) {
    const it = state.items.find((x) => x.id === u.id);
    if (!it) continue;
    for (const [k, v] of Object.entries(u)) if (k !== 'id' && k !== 'type') it[k] = v;
    it.lastModified = now();
  }
  drawScene();
  emit('OBR_SCENE_ITEMS_EVENT_CHANGE', { items: state.items });
}
function deliverBroadcast(channel, data, connectionId) {
  emit(`OBR_BROADCAST_MESSAGE_${channel}`, { data, connectionId });
}
const relay = (m) => { if (window.__relay) window.__relay(JSON.stringify(m)); };
window.__fromPeer = (json) => {
  const m = JSON.parse(json);
  if (m.kind === 'room') applyRoom(m.update);
  if (m.kind === 'items') applyUpdates(m.updates);
  if (m.kind === 'broadcast') deliverBroadcast(m.channel, m.data, m.connectionId);
};

// ------------------------------------------------------------------ the SDK's calls

const handlers = {
  OBR_PLAYER_GET_ROLE: () => ({ role: ROLE }),
  OBR_PLAYER_GET_ID: () => ({ id: PLAYER }),
  OBR_PLAYER_GET_NAME: () => ({ name: NAME }),
  OBR_PLAYER_GET_CONNECTION_ID: () => ({ connectionId: `conn-${PLAYER}` }),
  OBR_PLAYER_GET_SELECTION: () => ({ selection: [] }),
  OBR_PLAYER_GET_METADATA: () => ({ metadata: {} }),
  OBR_ROOM_GET_PERMISSIONS: () => ({ permissions: [] }),
  OBR_THEME_GET_THEME: () => ({ theme: THEME }),
  OBR_ROOM_GET_METADATA: () => ({ metadata: state.room }),
  OBR_ROOM_SET_METADATA: ({ update }) => { applyRoom(update); relay({ kind: 'room', update }); return {}; },
  OBR_SCENE_ITEMS_GET_ITEMS: ({ ids }) => ({ items: state.items.filter((x) => ids.includes(x.id)) }),
  OBR_SCENE_ITEMS_GET_ALL_ITEMS: () => ({ items: state.items }),
  OBR_SCENE_ITEMS_UPDATE_ITEMS: ({ updates }) => {
    // Owlbear's own rule: a player may change only what the room's permissions allow; here, their own tokens.
    if (ROLE !== 'GM' && updates.some((u) => state.items.find((x) => x.id === u.id)?.createdUserId !== PLAYER)) throw new Error('permission denied');
    applyUpdates(updates); relay({ kind: 'items', updates }); return {};
  },
  OBR_CONTEXT_MENU_CREATE: (d, f) => { state.menus = state.menus.filter((m) => m.id !== d.id); state.menus.push({ ...d, frame: f }); return {}; },
  OBR_CONTEXT_MENU_REMOVE: ({ id }) => { state.menus = state.menus.filter((m) => m.id !== id); return {}; },
  OBR_NOTIFICATION_SHOW: ({ message, variant }) => {
    const id = `n-${state.notifications.length + 1}`;
    state.notifications.push({ id, message, variant });
    const el = document.createElement('div');
    el.className = `toast ${String(variant || 'DEFAULT').toLowerCase()}`;
    el.textContent = message;
    document.getElementById('toasts').append(el);
    return { id };
  },
  OBR_NOTIFICATION_CLOSE: () => ({}),
  OBR_BROADCAST_SEND_MESSAGE: ({ channel, data, options }) => {
    const dest = options?.destination || 'REMOTE';
    const connectionId = `conn-${PLAYER}`;
    if (dest === 'LOCAL' || dest === 'ALL') deliverBroadcast(channel, data, connectionId);
    if (dest === 'REMOTE' || dest === 'ALL') relay({ kind: 'broadcast', channel, data, connectionId });
    state.log.push({ broadcast: channel, dest, data });
    return {};
  },
  OBR_POPOVER_OPEN: (d) => { openPanel('popover', d); return {}; },
  OBR_POPOVER_CLOSE: ({ id }) => { closePanel(id); return {}; },
  OBR_MODAL_OPEN: (d) => { openPanel('modal', d); return {}; },
  OBR_MODAL_CLOSE: ({ id }) => { closePanel(id); return {}; },
  OBR_ACTION_GET_IS_OPEN: () => ({ isOpen: !!document.querySelector('.panel.action') }),
};
const SUBSCRIBE = /^OBR_(.+)_SUBSCRIBE$/;

window.addEventListener('message', (e) => {
  const f = frames.get(e.source);
  const m = e.data;
  if (!f || e.origin !== extOrigin || !m || typeof m.id !== 'string' || m.ref !== f.ref) return;
  state.log.push({ from: f.url, id: m.id });
  if (m.id === 'OBR_BROADCAST_SUBSCRIBE') { sub(`OBR_BROADCAST_MESSAGE_${m.data.channel}`, f); return; }
  const s = SUBSCRIBE.exec(m.id);
  if (s) { sub(`OBR_${s[1]}_EVENT_CHANGE`, f); return; }
  if (/_UNSUBSCRIBE$/.test(m.id)) return;
  const h = handlers[m.id];
  try {
    if (!h) { console.warn('fake-obr: no handler for', m.id); send(f, `${m.id}_RESPONSE${m.nonce || ''}`, {}); return; }
    send(f, `${m.id}_RESPONSE${m.nonce || ''}`, h(m.data || {}, f));
  } catch (err) {
    send(f, `${m.id}_ERROR${m.nonce || ''}`, { message: String(err?.message || err) });
  }
});

// ------------------------------------------------------------------ panels: action, popovers, modals

function openPanel(kind, d) {
  closePanel(d.id);
  const wrap = document.createElement('div');
  wrap.className = `panel ${kind}`;
  wrap.dataset.id = d.id;
  wrap.style.width = `${d.width || 400}px`;
  wrap.style.height = `${d.height || 400}px`;
  if (kind === 'popover') {
    const anchor = d.anchorElementId && document.getElementById(d.anchorElementId);
    const r = anchor ? anchor.getBoundingClientRect() : { right: 300, bottom: 300 };
    wrap.style.left = `${Math.min(r.right + 8, innerWidth - (d.width || 400) - 8)}px`;
    wrap.style.top = `${Math.max(8, Math.min(r.bottom - (d.height || 400), innerHeight - (d.height || 400) - 8))}px`;
  }
  const layer = kind === 'modal' ? document.getElementById('backdrop') : document.body;
  if (kind === 'modal') layer.hidden = false;
  layer.append(wrap);
  makeFrame(d.url, 'ext', wrap);
}
function closePanel(id) {
  for (const p of document.querySelectorAll('.panel')) if (p.dataset.id === id) p.remove();
  const bd = document.getElementById('backdrop');
  if (!bd.querySelector('.panel')) bd.hidden = true;
}

// ------------------------------------------------------------------ context menus

const keyOf = (it, key) => (Array.isArray(key) ? key.reduce((o, k) => (o == null ? undefined : o[k]), it) : it[key]);
function matches(it, filters) {
  let acc = null;
  let coord = '&&';
  for (const f of filters) {
    const v = keyOf(it, f.key);
    const ok = (f.operator || '==') === '==' ? v === f.value : v !== f.value;
    acc = acc === null ? ok : coord === '||' ? acc || ok : acc && ok;
    coord = f.coordinator || '&&';
  }
  return acc === null ? true : acc;
}
function shown(icon, sel) {
  const f = icon.filter || {};
  if (f.min !== undefined && sel.length < f.min) return false;
  if (f.max !== undefined && sel.length > f.max) return false;
  if (f.roles && !f.roles.includes(ROLE)) return false;
  if (f.every && !sel.every((it) => matches(it, f.every))) return false;
  if (f.some && !sel.some((it) => matches(it, f.some))) return false;
  return true;
}
function openMenu(it, x, y) {
  closeMenu();
  const menu = document.createElement('div');
  menu.id = 'ctx';
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  for (const m of state.menus) {
    const icon = m.icons.find((i) => shown(i, [it]));
    if (!icon) continue;
    const b = document.createElement('button');
    b.id = `ctx-${m.id.replace(/[^a-z0-9]/gi, '-')}`;
    b.innerHTML = `<img src="${icon.icon}" alt=""> `;
    b.append(icon.label);
    b.addEventListener('click', () => {
      send(m.frame, 'OBR_CONTEXT_MENU_EVENT_CLICK', { id: m.id, context: { items: [it], selectionBounds: { min: it.position, max: it.position, width: 0, height: 0, center: it.position } }, elementId: b.id });
      setTimeout(closeMenu, 50);
    });
    menu.append(b);
  }
  if (!menu.children.length) menu.append(Object.assign(document.createElement('span'), { textContent: 'No extension actions' }));
  document.body.append(menu);
}
function closeMenu() { document.getElementById('ctx')?.remove(); }
document.addEventListener('click', (e) => { if (!e.target.closest('#ctx')) closeMenu(); });

// ------------------------------------------------------------------ the scene

function drawScene() {
  const scene = document.getElementById('scene');
  scene.replaceChildren();
  for (const it of state.items) {
    if (it.layer === 'MAP') continue;
    const t = document.createElement('div');
    t.className = 'token';
    t.id = `token-${it.id}`;
    t.style.left = `${it.position.x}px`;
    t.style.top = `${it.position.y}px`;
    t.style.background = it.color || '#888';
    t.textContent = it.name.slice(0, 1);
    const label = document.createElement('span');
    label.textContent = it.name + (Object.keys(it.metadata).some((k) => k.endsWith('/link')) ? ' ⛓' : '');
    t.append(label);
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu(it, e.clientX + 4, e.clientY + 4); });
    scene.append(t);
  }
}

async function start() {
  document.getElementById('who').textContent = `${NAME} (${ROLE === 'GM' ? 'GM' : 'player'})`;
  drawScene();
  const r = await fetch(MANIFEST);
  manifest = await r.json();
  extOrigin = new URL(MANIFEST).origin;
  const btn = document.getElementById('action');
  btn.innerHTML = `<img src="${new URL(manifest.action.icon, MANIFEST)}" alt="">`;
  btn.title = manifest.action.title;
  btn.addEventListener('click', () => {
    if (document.querySelector('.panel.action')) { closePanel('action'); return; }
    const wrap = document.createElement('div');
    wrap.className = 'panel action';
    wrap.dataset.id = 'action';
    wrap.style.width = `${manifest.action.width}px`;
    wrap.style.height = `${manifest.action.height}px`;
    document.body.append(wrap);
    makeFrame(manifest.action.popover, 'ext', wrap);
  });
  if (manifest.background_url) makeFrame(manifest.background_url, 'bg', document.getElementById('hidden'));
  window.__ready = true;
}
start().catch((e) => { document.body.dataset.error = String(e); console.error(e); });
