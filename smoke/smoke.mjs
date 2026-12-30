// Headless smoke of the extension in the fake Owlbear host (fake-obr.html), against a local AOTM
// (dev auth) and a dev Lilienstern: a player and a GM, each in their own browser context, share a
// room through the test (the host's __relay). Screenshots go to $SHOTS.
//
//   PLAYWRIGHT=/path/to/playwright/index.mjs HOST=http://127.0.0.1:58935 EXT=http://127.0.0.1:58933 \
//   EXT2=http://127.0.0.1:58936 LIL=http://127.0.0.1:58932 SEED=seed.json SHOTS=shots node smoke.mjs
import { readFileSync, mkdirSync } from 'node:fs';

const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const HOST = process.env.HOST, EXT = process.env.EXT, EXT2 = process.env.EXT2, LIL = process.env.LIL;
const SHOTS = process.env.SHOTS || 'shots';
const seed = JSON.parse(readFileSync(process.env.SEED, 'utf8'));
mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const lilToken = (u) => { const t = Math.floor(Date.now() / 1000); return `${b64({ alg: 'none' })}.${b64({ sub: `dev:${u}`, preferred_username: u, iat: t, exp: t + 3600 })}.`; };
const logOf = async () => (await (await fetch(`${LIL}/tabula/parties/${seed.tabula}/log?after=0&limit=500`, { headers: { authorization: `Bearer ${lilToken('gm')}` } })).json()).entries || [];

const browser = await chromium.launch();
const errors = [];
async function client(role, player, name, ext = EXT) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  // (the device sign-in's polls answer 400 authorization_pending, which the browser logs)
  page.on('console', (m) => { if (m.type() === 'error' && !(ext === EXT2 && /status of 400/.test(m.text()))) errors.push(`${name} console: ${m.text()}`); });
  await page.exposeBinding('__relay', async (_src, json) => { for (const c of clients) if (c.page !== page) await c.page.evaluate((j) => window.__fromPeer(j), json).catch(() => {}); });
  await page.goto(`${HOST}/fake-obr.html?ext=${encodeURIComponent(`${ext}/manifest.json`)}&role=${role}&player=${player}&name=${encodeURIComponent(name)}`);
  await page.waitForFunction(() => window.__ready === true);
  await page.waitForFunction(() => window.__host.menus.length >= 2, null, { timeout: 15000 });
  return { ctx, page, name };
}
const clients = [];
const shot = (c, n) => c.page.screenshot({ path: `${SHOTS}/${n}.png` });
const action = (c) => c.page.frameLocator('.panel.action iframe');
const modal = (c) => c.page.frameLocator('#backdrop .panel iframe');
const popover = (c) => c.page.frameLocator('.panel.popover iframe');

async function openAction(c) { if (!(await c.page.$('.panel.action'))) await c.page.click('#action'); }
async function devSignIn(c, user) {
  await openAction(c);
  const f = action(c);
  await f.locator('input[aria-label="Test user name"]').fill(user);
  await f.locator('button[type=submit]').click();
  await f.getByText('Signed in as').waitFor();
}
async function menu(c, token) {
  await c.page.click(`#token-${token}`, { button: 'right' });
  await c.page.waitForSelector('#ctx');
  return c.page.$$eval('#ctx button', (bs) => bs.map((b) => b.textContent.trim()));
}

try {
  const pl = await client('PLAYER', 'player-1', 'Ana');
  clients.push(pl);
  const gm = await client('GM', 'gm-1', 'Marco');
  clients.push(gm);
  check('background page registered both context menus', (await pl.page.evaluate(() => window.__host.menus.map((m) => m.id))).length === 2);

  // ---- sign in (test stack) and the room's party
  await pl.page.click('#action');
  await action(pl).getByText('Test stack').waitFor();
  await shot(pl, '01-player-action-signin');
  await devSignIn(pl, 'ana');
  await action(pl).getByText('This room\'s party').waitFor();
  await sleep(400);
  await shot(pl, '02-player-signed-in');
  await devSignIn(gm, 'gm');
  const sel = action(gm).locator('select[aria-label="AOTM party"]');
  await sel.selectOption(seed.party);
  await action(gm).getByRole('button', { name: 'Save' }).click();
  await action(gm).getByText('This room plays').waitFor();
  await shot(gm, '03-gm-room-party');
  const roomKey = 'org.ofthemultiverse.aotm/room';
  await sleep(300);
  check('room metadata holds only the party id (both clients)', JSON.stringify(await pl.page.evaluate((k) => window.__host.room[k], roomKey)) === JSON.stringify({ aotmPartyId: seed.party }));
  await gm.page.click('#action');
  await pl.page.click('#action');

  // ---- the player links their token
  const plMenuOwn = await menu(pl, 'tok-isra');
  check('player: "Link to AOTM character" on their own token', plMenuOwn.includes('Link to AOTM character'), plMenuOwn.join(', '));
  check('player: no card before the link', !plMenuOwn.includes('AOTM card'));
  await shot(pl, '04-player-context-menu');
  await pl.page.keyboard.press('Escape');
  await pl.page.mouse.click(900, 650);
  const plMenuOther = await menu(pl, 'tok-goblin');
  check('player: no link on the GM\'s token', !plMenuOther.includes('Link to AOTM character'), plMenuOther.join(', ') || 'nothing');
  await pl.page.mouse.click(900, 650);
  await menu(pl, 'tok-isra');
  await pl.page.click('#ctx button:has-text("Link to AOTM character")');
  await modal(pl).getByText('Isra Vey').waitFor();
  await shot(pl, '05-player-picker');
  await modal(pl).locator(`button[data-cid="${seed.isra}"]`).click();
  await pl.page.waitForFunction(() => !document.querySelector('#backdrop .panel'));
  await sleep(300);
  const linkKey = 'org.ofthemultiverse.aotm/link';
  const meta = await pl.page.evaluate(() => window.__host.items.find((i) => i.id === 'tok-isra').metadata);
  check('item metadata: one namespaced key, the character id only', JSON.stringify(meta) === JSON.stringify({ [linkKey]: { aotmCharacterId: seed.isra } }), JSON.stringify(meta));
  check('item metadata is tiny', JSON.stringify(meta).length < 120, `${JSON.stringify(meta).length} bytes`);
  check('the GM\'s client sees the link', !!(await gm.page.evaluate((k) => window.__host.items.find((i) => i.id === 'tok-isra').metadata[k], linkKey)));
  check('notification "is now Isra Vey"', (await pl.page.evaluate(() => window.__host.notifications.map((n) => n.message))).some((m) => m.includes('is now Isra Vey')));

  // ---- the card and a roll
  const before = (await logOf()).length;
  const m2 = await menu(pl, 'tok-isra');
  check('player: "AOTM card" once linked', m2.includes('AOTM card'), m2.join(', '));
  await pl.page.click('#ctx button:has-text("AOTM card")');
  const card = popover(pl);
  await card.getByText('Isra Vey').first().waitFor();
  await card.locator('.stat').first().waitFor();
  await sleep(500);
  await shot(pl, '06-player-card');
  const cardText = await card.locator('main').innerText();
  check('card: hit points 9/11', cardText.includes('9/11'), '');
  check('card: armor class first among the stats', (await card.locator('.stat').first().innerText()).includes('15'));
  check('card: condition Poisoned', cardText.includes('Poisoned'));
  check('card: Dexterity +3, Strength -1', /Dexterity\s*\+3/.test(cardText) && /Strength\s*-1/.test(cardText), '');
  await card.locator('button.roll[title="Roll Dexterity"]').click();
  await card.getByText('In the party\'s live table log.').waitFor({ timeout: 15000 });
  await sleep(300);
  await shot(pl, '07-player-roll');
  const log = await logOf();
  const rr = log.slice(before).filter((e) => e.type === 'roll.result');
  check('Tabula: one roll.result appended', rr.length === 1, `${rr.length}`);
  const e = rr[0] || {};
  check('Tabula: from ana in seat s1, sequenced by the server', e.from?.user === 'ana' && e.from?.seat === seed.seat && e.auth?.user === 'ana' && typeof e.seq === 'number', JSON.stringify({ from: e.from, auth: e.auth, seq: e.seq }));
  check('Tabula: body names the seat, character and check', e.body?.seat === seed.seat && e.body?.character === seed.isra && e.body?.check?.slot === 'roll.dex' && e.body?.roll?.mode === 'declared', JSON.stringify(e.body));
  await sleep(500);
  const gmNotes = await gm.page.evaluate(() => window.__host.notifications.map((n) => n.message));
  check('GM\'s Owlbear shows the roll notice', gmNotes.some((m) => m.startsWith('Isra Vey — Dexterity:')), gmNotes.join(' | '));
  const plNotes = await pl.page.evaluate(() => window.__host.notifications.map((n) => n.message));
  check('the player sees their own notice', plNotes.some((m) => m.startsWith('Isra Vey — Dexterity:')));
  const bc = await pl.page.evaluate(() => window.__host.log.filter((x) => x.broadcast));
  check('broadcast carries words only', bc.length === 1 && !/eyJ|Bearer|aotmCharacterId|"seat"|p-[a-z0-9]{6}/.test(JSON.stringify(bc[0].data)) && !JSON.stringify(bc[0].data).includes(seed.isra), JSON.stringify(bc[0]?.data));
  await shot(gm, '08-gm-sees-notice');

  // ---- the GM: picker with the party's characters and NPCs; an NPC's roll stays with the GM
  await gm.page.mouse.click(900, 650);
  const gmMenu = await menu(gm, 'tok-goblin');
  check('GM: link on any token', gmMenu.includes('Link to AOTM character'), gmMenu.join(', '));
  await gm.page.click('#ctx button:has-text("Link to AOTM character")');
  await modal(gm).getByText('Goblin').first().waitFor();
  await sleep(300);
  await shot(gm, '09-gm-picker');
  const groups = await modal(gm).locator('h2').allInnerTexts();
  check('GM picker: seated characters and NPCs of the room\'s party', groups.some((g) => /seated/i.test(g)) && groups.some((g) => /NPCs/i.test(g)), groups.join(' / '));
  await modal(gm).locator(`button[data-cid="${seed.npc}"]`).click();
  await gm.page.waitForFunction(() => !document.querySelector('#backdrop .panel'));
  const gmeta = await gm.page.evaluate(() => window.__host.items.find((i) => i.id === 'tok-goblin').metadata);
  check('NPC link flagged npc', JSON.stringify(gmeta) === JSON.stringify({ [linkKey]: { aotmCharacterId: seed.npc, npc: true } }), JSON.stringify(gmeta));
  const before2 = (await logOf()).length;
  const plNotesBefore = (await pl.page.evaluate(() => window.__host.notifications.length));
  await menu(gm, 'tok-goblin');
  await gm.page.click('#ctx button:has-text("AOTM card")');
  await popover(gm).locator('button.roll[title="Roll Scimitar"]').click();
  await popover(gm).getByText('NPC rolls stay in Owlbear').waitFor({ timeout: 10000 });
  await sleep(500);
  await shot(gm, '10-gm-npc-card-roll');
  check('NPC roll: nothing in the Tabula log', (await logOf()).length === before2);
  check('NPC roll: the players see nothing', (await pl.page.evaluate(() => window.__host.notifications.length)) === plNotesBefore);

  // ---- the GM rolls for the player's character: the master speaks for the seat
  await gm.page.mouse.click(1000, 80);
  await menu(gm, 'tok-isra');
  await gm.page.click('#ctx button:has-text("AOTM card")');
  await popover(gm).locator('summary:has-text("More rolls")').click();
  await popover(gm).locator('button.roll[title="Roll Stealth"]').click();
  await popover(gm).getByText('In the party\'s live table log.').waitFor({ timeout: 15000 });
  const last = (await logOf()).filter((x) => x.type === 'roll.result').pop();
  check('GM roll for a seat: from the master, body.seat s1', last?.from?.role === 'master' && last?.body?.seat === seed.seat && last?.body?.check?.slot === 'roll.stealth', JSON.stringify(last?.from));
  await shot(gm, '11-gm-rolls-for-seat');

  // ---- a player who can't read someone else's character gets a plain sentence
  // (Bram is ana's character outside the party: the GM may not read it)
  await gm.page.evaluate(({ k, id }) => { const it = window.__host.items.find((i) => i.id === 'tok-goblin'); it.metadata = { [k]: { aotmCharacterId: id } }; }, { k: linkKey, id: seed.bram });
  await gm.page.mouse.click(1000, 80);
  await menu(gm, 'tok-goblin');
  await gm.page.click('#ctx button:has-text("AOTM card")');
  await popover(gm).getByText('You can\'t see this character on AOTM').waitFor({ timeout: 10000 });
  check('card of a character the viewer may not read: AOTM refuses, the card says so', true);
  await shot(gm, '12-gm-card-forbidden');
} catch (e) {
  check('smoke ran to the end', false, String(e?.stack || e).slice(0, 800));
  for (const c of clients) await shot(c, `zz-fail-${c.name}`).catch(() => {});
}

// ---- the real sign-in path (device code) against the fake IdP
try {
  const dv = await client('PLAYER', 'player-2', 'Bo', EXT2);
  await dv.page.click('#action');
  await action(dv).getByRole('button', { name: 'Sign in with a code' }).waitFor();
  await shot(dv, '13-signin-choices');
  await action(dv).getByRole('button', { name: 'Sign in with a code' }).click();
  await action(dv).getByText('WXKC-RTPL').waitFor();
  await shot(dv, '14-signin-device-code');
  await action(dv).getByText('Signed in as').waitFor({ timeout: 20000 });
  check('device sign-in: polled until approved, signed in', true);
  const stored = await action(dv).locator('body').evaluate(() => JSON.parse(localStorage.getItem('aotm:auth') || 'null'));
  check('the token and refresh token are in the extension\'s own storage', !!stored?.token && stored?.refresh === 'R1');
  const hostSees = await dv.page.evaluate(() => { try { return localStorage.getItem('aotm:auth'); } catch { return 'blocked'; } });
  check('the host page can\'t read them', hostSees === null);
  await shot(dv, '15-signin-done');
} catch (e) {
  check('device sign-in ran', false, String(e?.message || e).slice(0, 400));
}

// (the forbidden card's GET answers 403 on purpose; the browser logs it)
const unexpected = errors.filter((x) => !(x.startsWith('Marco console') && /status of 403/.test(x)));
check('no page errors', unexpected.length === 0, unexpected.slice(0, 5).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
