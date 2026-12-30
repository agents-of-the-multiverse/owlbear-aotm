/**
 * "Link to AOTM character": a list of the characters this user may link the token to. A player:
 * their own characters. The GM: their own, the characters seated at the parties they master
 * (the room's party first, or every party they master), and those parties' NPCs.
 */
import OBR, { type Item } from '@owlbear-rodeo/sdk';
import './style.css';
import { boot, type App } from './app';
import { MODAL_PICKER } from './ids';
import { applyLink, canLink, linkPayload, readLink, readRoom } from './link';
import { signInPanel } from './signin';
import { $, h, mount } from './ui';

const root = $('#app');
const itemId = new URLSearchParams(location.search).get('item') || '';

interface Choice { id: string; name: string; sub: string; group: string; npc?: boolean }

async function main() {
  const app = await boot(root);
  if (!app) return;
  const [item] = await OBR.scene.items.getItems([itemId]);
  if (!item) { mount(root, h('p', { class: 'error' }, 'This token is gone.')); return; }
  if (!canLink(app.role, app.playerId, item)) {
    mount(root, h('p', { class: 'error' }, 'Only the GM, or the player who placed it, links this token.'), closeButton());
    return;
  }
  if (!app.auth.signedIn()) {
    const box = h('section', { class: 'box' });
    mount(root, h('h1', null, 'Link to an AOTM character'), box);
    signInPanel(box, app.auth, () => void list(app, item));
    return;
  }
  await list(app, item);
}

const closeButton = () => h('button', { onclick: () => OBR.modal.close(MODAL_PICKER) }, 'Close');

async function choices(app: App): Promise<Choice[]> {
  const out: Choice[] = [];
  const own = await app.aotm.characters();
  for (const c of own) out.push({ id: c.id, name: c.name || 'Unnamed', sub: c.game_label || c.game, group: 'Your characters' });
  if (app.role !== 'GM') return out;
  const room = readRoom(await OBR.room.getMetadata());
  const parties = (await app.aotm.parties()).filter((p) => p.is_master);
  const at = room ? parties.filter((p) => p.id === room.aotmPartyId) : parties;
  const seen = new Set(out.map((c) => c.id));
  for (const p of at.slice(0, 12)) {
    const [party, npcs] = await Promise.all([app.aotm.party(p.id), app.aotm.npcs(p.id).catch(() => [])]);
    for (const s of party.seats || []) {
      if (seen.has(s.character)) continue;
      seen.add(s.character);
      out.push({ id: s.character, name: s.name || 'Unnamed', sub: s.player_name ? `played by ${s.player_name}` : '', group: `${p.name}: seated` });
    }
    for (const n of npcs) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      out.push({ id: n.id, name: n.name || 'Unnamed', sub: 'NPC', group: `${p.name}: NPCs`, npc: true });
    }
  }
  return out;
}

async function list(app: App, item: Item) {
  mount(root, h('h1', null, 'Link to an AOTM character'), h('p', { class: 'muted' }, 'Reading your characters…'));
  let all: Choice[];
  try {
    all = await choices(app);
  } catch (e: any) {
    mount(root, h('h1', null, 'Link to an AOTM character'), h('p', { class: 'error' }, e?.message || String(e)), closeButton());
    return;
  }
  const current = readLink(item)?.aotmCharacterId;
  const filter = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search characters' });
  const rows = h('div', { class: 'list' });
  const status = h('p', { class: 'small muted', role: 'status' });

  const choose = async (c: Choice | null) => {
    const link = c ? linkPayload(c.id, { npc: c.npc }) : null;
    try {
      await OBR.scene.items.updateItems([item.id], (items) => { for (const it of items) applyLink(it, link); });
      await OBR.notification.show(c ? `${item.name || 'Token'} is now ${c.name}` : `${item.name || 'Token'} is no longer linked`, 'SUCCESS');
      await OBR.modal.close(MODAL_PICKER);
    } catch (e: any) {
      status.textContent = e?.message || String(e);
    }
  };

  const draw = () => {
    const q = filter.value.trim().toLowerCase();
    const shown = all.filter((c) => !q || c.name.toLowerCase().includes(q) || c.sub.toLowerCase().includes(q));
    const groups = [...new Set(shown.map((c) => c.group))];
    mount(rows, shown.length ? groups.map((g) => [
      h('h2', null, g),
      ...shown.filter((c) => c.group === g).map((c) => h('button', { class: `choice${c.id === current ? ' current' : ''}`, onclick: () => void choose(c), 'data-cid': c.id },
        h('span', { class: 'name' }, c.name), h('span', { class: 'sub' }, c.id === current ? `${c.sub} · linked now` : c.sub))),
    ]) : h('p', { class: 'muted' }, all.length ? 'No character matches.' : 'You have no characters on AOTM yet.'));
  };
  filter.addEventListener('input', draw);
  draw();
  mount(root,
    h('h1', null, 'Link ', h('em', null, item.name || 'this token'), ' to an AOTM character'),
    filter, rows, status,
    h('div', { class: 'row spread' }, current ? h('button', { onclick: () => void choose(null) }, 'Unlink') : h('span'), closeButton()));
}

void main();
