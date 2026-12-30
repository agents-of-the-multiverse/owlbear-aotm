/**
 * The card of a linked token: the character as AOTM keeps it, read with the viewer's own sign-in
 * (AOTM decides who may read it: the player, the party's master and the players seated with it),
 * its key numbers, and its rolls for whoever plays it (its player, or the GM).
 */
import OBR from '@owlbear-rodeo/sdk';
import './style.css';
import { ApiError } from './aotm';
import { boot, type App } from './app';
import { roll, rollable, rollText, type Rolled } from './dice';
import { POPOVER_CARD, ROLL_CHANNEL } from './ids';
import { readLink, readRoom, type LinkPayload } from './link';
import { noticeOf } from './rolls';
import { rulesFor } from './rules';
import { signInPanel } from './signin';
import { isEssential, rollBadge, summarize, templateFor, trackText, type RollOption, type Summary } from './summary';
import { toTable } from './table';
import { $, h, mount } from './ui';

const root = $('#app');
const itemId = new URLSearchParams(location.search).get('item') || '';

async function main() {
  const app = await boot(root);
  if (!app) return;
  const [item] = await OBR.scene.items.getItems([itemId]);
  const link = readLink(item);
  if (!item || !link) { mount(root, h('p', { class: 'muted' }, 'This token is not linked to an AOTM character.')); return; }
  if (!app.auth.signedIn()) {
    const box = h('section', { class: 'box' });
    mount(root, h('h1', null, item.name || 'AOTM card'), box);
    signInPanel(box, app.auth, () => void show(app, link, item.name));
    return;
  }
  await show(app, link, item.name);
}

async function show(app: App, link: LinkPayload, tokenName: string) {
  mount(root, h('p', { class: 'muted' }, 'Reading the character…'));
  const cid = link.aotmCharacterId;
  let sheet: any;
  try {
    sheet = await app.aotm.character(cid);
  } catch (e) {
    const forbidden = e instanceof ApiError && (e.status === 403 || e.status === 404);
    mount(root, h('h1', null, tokenName || 'AOTM card'),
      h('p', { class: forbidden ? 'muted' : 'error' }, forbidden ? 'You can\'t see this character on AOTM: it is someone else\'s, at a party you don\'t sit at.' : (e as Error).message));
    return;
  }
  const template = templateFor(sheet);
  const rules = isEssential(template, sheet) ? null : await rulesFor(app.cfg.templates, template);
  const s = summarize(sheet, template, rules ? rules.slots : null);
  const mine = app.role === 'GM' || (await app.aotm.characters().catch(() => [])).some((c) => c.id === cid);
  render(app, link, s, mine, rules?.name || template);
}

function render(app: App, link: LinkPayload, s: Summary, canRoll: boolean, system: string) {
  const result = h('div', { class: 'result', role: 'status', 'aria-live': 'polite' });
  const rolls = s.rolls.filter((r) => rollable(r.mode));
  const groups = [...new Set(rolls.map((r) => r.group || 'Rolls'))];
  const first = groups.slice(0, 2);
  const more = h('details', { class: 'more' });

  const button = (r: RollOption) => h('button', { class: 'roll', disabled: !canRoll, title: canRoll ? `Roll ${r.label}` : 'Only its player or the GM rolls', onclick: () => void doRoll(app, link, s, r, result) },
    h('span', { class: 'label' }, r.label), h('span', { class: 'badge' }, rollBadge(r)));
  const groupEl = (g: string) => h('div', { class: 'rollgroup' }, h('h3', null, g), h('div', { class: 'rolls' }, ...rolls.filter((r) => (r.group || 'Rolls') === g).map(button)));
  if (groups.length > first.length) more.append(h('summary', null, 'More rolls'), ...groups.slice(first.length).map(groupEl));

  mount(root,
    h('header', { class: 'card-head' },
      s.portrait ? h('img', { class: 'portrait', src: s.portrait, alt: '', referrerpolicy: 'no-referrer' }) : h('div', { class: 'portrait none' }, (s.name || '?').slice(0, 1)),
      h('div', null, h('h1', null, s.name || 'Unnamed'), h('p', { class: 'small muted' }, s.template === 'essential' ? 'AOTM essential sheet' : system))),
    s.tracks.length ? h('div', { class: 'tracks' }, ...s.tracks.map((t) => h('div', { class: 'track' },
      h('div', { class: 'row spread' }, h('span', null, t.label), h('strong', null, trackText(t))),
      t.max ? h('div', { class: 'bar' }, h('div', { class: 'fill', style: { width: `${Math.max(0, Math.min(100, (t.value / t.max) * 100))}%` } })) : null))) : null,
    s.stats.length ? h('div', { class: 'stats' }, ...s.stats.map((x) => h('div', { class: 'stat' }, h('strong', null, String(x.value)), h('span', null, x.label)))) : null,
    s.conditions.some((c) => c.on) ? h('p', { class: 'conditions' }, ...s.conditions.filter((c) => c.on).map((c) => h('span', { class: 'chip' }, c.label))) : null,
    rolls.length ? h('section', null, ...first.map(groupEl), groups.length > first.length ? more : null) : h('p', { class: 'small muted' }, 'No rolls on this card for this system yet.'),
    result,
    h('p', { class: 'row spread small' },
      h('a', { href: `${app.cfg.web}/sheets/${encodeURIComponent(link.aotmCharacterId)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Open in AOTM'),
      h('button', { class: 'link', onclick: () => OBR.popover.close(POPOVER_CARD) }, 'Close')),
  );
}

async function doRoll(app: App, link: LinkPayload, s: Summary, r: RollOption, out: HTMLElement) {
  let rolled: Rolled;
  try { rolled = roll(r.mode, r.number); } catch (e: any) { out.textContent = e?.message || String(e); return; }
  mount(out, h('div', { class: 'big' }, String(rolled.total)), h('div', { class: 'small' }, `${r.label}: ${rollText(rolled)}`), h('div', { class: 'small muted' }, 'Sending to the live table…'));
  // The room sees it (the GM alone for an NPC's roll).
  try {
    await OBR.broadcast.sendMessage(ROLL_CHANNEL, noticeOf({ name: s.name, label: r.label, rolled }), { destination: link.npc ? 'LOCAL' : 'ALL' });
  } catch { /* the table still gets it */ }
  const room = readRoom(await OBR.room.getMetadata().catch(() => ({})));
  const t = await toTable({ aotm: app.aotm, token: () => app.auth.token() }, { cid: link.aotmCharacterId, slot: r.id, label: r.label, rolled, roomParty: room?.aotmPartyId || null, npc: link.npc });
  const line = out.lastElementChild as HTMLElement;
  line.textContent = t.sent ? 'In the party\'s live table log.' : `Shown in Owlbear only: ${t.why}`;
  line.className = t.sent ? 'small ok' : 'small muted';
}

void main();
