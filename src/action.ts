/**
 * The AOTM button's panel: the sign-in, the room's AOTM party (the GM sets it; rolls then go to
 * that party's live table), and how to link a token.
 */
import OBR from '@owlbear-rodeo/sdk';
import './style.css';
import { boot, type App } from './app';
import { readRoom, roomMetadata } from './link';
import { signInPanel } from './signin';
import { $, h, mount } from './ui';

const root = $('#app');

async function main() {
  const app = await boot(root);
  if (!app) return;
  render(app);
  // Another client (or this one) changed the room's party: redraw that section only.
  OBR.room.onMetadataChange(() => { if (partyBox?.isConnected) void partySection(app, partyBox); });
}

let partyBox: HTMLElement | null = null;

function render(app: App) {
  if (!app.auth.signedIn()) {
    const box = h('section', { class: 'box' });
    mount(root, header(), box);
    signInPanel(box, app.auth, () => render(app));
    return;
  }
  const who = app.auth.who()!;
  const party = h('section', { class: 'box' }, h('p', { class: 'muted' }, 'Reading your parties…'));
  partyBox = party;
  mount(root,
    header(),
    h('section', { class: 'box row spread' },
      h('span', null, 'Signed in as ', h('strong', null, who.name || who.user), who.dev ? ' (test)' : ''),
      h('button', { class: 'small', onclick: () => { app.auth.signOut(); render(app); } }, 'Sign out')),
    party,
    h('section', { class: 'box' },
      h('h2', null, 'Tokens'),
      h('p', null, 'Right-click a token and choose ', h('strong', null, 'Link to AOTM character'), '. Players link the tokens they placed; the GM links any token.'),
      h('p', null, 'A linked token has an ', h('strong', null, 'AOTM card'), ' in its menu: hit points, defence, tracks and rolls. A roll goes to the party\'s live table on AOTM and every player here sees it.')),
  );
  void partySection(app, party);
}

const header = () => h('header', { class: 'top' }, h('img', { src: 'icon.svg', alt: '', class: 'logo' }), h('h1', null, 'Agents of the Multiverse'));

async function partySection(app: App, box: HTMLElement) {
  try {
    const room = readRoom(await OBR.room.getMetadata());
    const parties = await app.aotm.parties();
    const current = parties.find((p) => p.id === room?.aotmPartyId);
    if (app.role !== 'GM') {
      mount(box, h('h2', null, 'This room\'s party'),
        room ? h('p', null, current ? current.name : 'A party you are not seated at') : h('p', { class: 'muted' }, 'The GM has not picked one: your rolls go to the party where your character sits.'));
      return;
    }
    const mine = parties.filter((p) => p.is_master);
    const select = h('select', { 'aria-label': 'AOTM party' },
      h('option', { value: '' }, '— none —'),
      ...mine.map((p) => h('option', { value: p.id, selected: p.id === room?.aotmPartyId }, `${p.name} (${p.game_label || p.game})`)));
    const saved = h('span', { class: 'small muted', role: 'status' });
    mount(box,
      h('h2', null, 'This room\'s party'),
      h('p', null, current ? ['This room plays ', h('strong', null, current.name), '.'] : 'No party picked: each player\'s rolls go to the party where their character sits.'),
      mine.length ? h('div', { class: 'row' }, select,
        h('button', { class: 'primary', onclick: async () => { saved.textContent = 'Saving…'; await OBR.room.setMetadata(roomMetadata(select.value || null)); } }, 'Save'))
        : h('p', { class: 'muted' }, 'You master no party on AOTM yet.'),
      saved,
      h('p', { class: 'small muted' }, 'Rolls from the cards go to this party\'s live table. Everyone in the room can see which party it is.'));
  } catch (e: any) {
    mount(box, h('p', { class: 'error' }, e?.message || String(e)));
  }
}

void main();
