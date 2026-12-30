/**
 * Which AOTM character a token is, kept in the token's own metadata in Owlbear.
 *
 * Item metadata is per item (Owlbear's 16 kB cap is the room metadata's, shared by every
 * extension): the link is a few dozen bytes under one namespaced key, the character's id and
 * nothing of the sheet. Everyone in the room can read it, so it must say nothing private: the
 * card is fetched from AOTM with the viewer's own sign-in, and AOTM decides who may read it.
 *
 * Who may link: a player their own tokens (the ones they made), the GM any token.
 */
import { LINK_KEY, ROOM_KEY } from './ids';

/** An AOTM character id (a UUID; Tabula's ids allow the same characters). */
export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** The layers a token lives on. */
export const TOKEN_LAYERS = ['CHARACTER', 'MOUNT'];
/** No link is ever bigger than this (bytes of JSON). */
export const MAX_LINK_BYTES = 256;

export interface LinkPayload {
  aotmCharacterId: string;
  /** The GM's NPC (a row AOTM holds for the party): rolls stay with the GM. */
  npc?: true;
}

export interface RoomLink { aotmPartyId: string }

interface ItemLike { id?: string; createdUserId?: string; layer?: string; metadata?: Record<string, unknown> }

/** The link a token carries, or null (missing or malformed: never trusted further). */
export function readLink(item: ItemLike | null | undefined): LinkPayload | null {
  const v = item?.metadata?.[LINK_KEY] as any;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  if (typeof v.aotmCharacterId !== 'string' || !ID_RE.test(v.aotmCharacterId)) return null;
  return { aotmCharacterId: v.aotmCharacterId, ...(v.npc === true ? { npc: true as const } : {}) };
}

/** The metadata value for a link, checked. */
export function linkPayload(cid: string, o: { npc?: boolean } = {}): LinkPayload {
  if (typeof cid !== 'string' || !ID_RE.test(cid)) throw new Error('not an AOTM character id');
  const p: LinkPayload = { aotmCharacterId: cid, ...(o.npc ? { npc: true as const } : {}) };
  if (new TextEncoder().encode(JSON.stringify({ [LINK_KEY]: p })).length > MAX_LINK_BYTES) throw new Error('link too big');
  return p;
}

/** Sets (or, with null, removes) the link on an item draft, as Owlbear's updateItems wants. */
export function applyLink(item: { metadata: Record<string, unknown> }, link: LinkPayload | null): void {
  if (link) item.metadata[LINK_KEY] = link;
  else delete item.metadata[LINK_KEY];
}

export type Role = 'GM' | 'PLAYER';

/** Whether this player may link (or unlink) this item. */
export function canLink(role: Role, playerId: string, item: ItemLike): boolean {
  if (!item || !TOKEN_LAYERS.includes(String(item.layer))) return false;
  if (role === 'GM') return true;
  return !!playerId && item.createdUserId === playerId;
}

/** The AOTM party a room plays, set by the GM, or null. */
export function readRoom(metadata: Record<string, unknown> | null | undefined): RoomLink | null {
  const v = metadata?.[ROOM_KEY] as any;
  if (!v || typeof v !== 'object' || typeof v.aotmPartyId !== 'string' || !ID_RE.test(v.aotmPartyId)) return null;
  return { aotmPartyId: v.aotmPartyId };
}

export function roomMetadata(pid: string | null): Record<string, unknown> {
  if (pid !== null && !ID_RE.test(pid)) throw new Error('not an AOTM party id');
  return { [ROOM_KEY]: pid ? { aotmPartyId: pid } : undefined };
}

/**
 * The context menus' icons and filters (Owlbear shows an icon when its filter matches the whole
 * selection): "Link to AOTM character" on one token, for the GM on any, for a player on the
 * tokens they made; "AOTM card" on one linked token, for everyone.
 */
export function menuIcons(playerId: string, base: string) {
  const onToken = { key: 'layer', value: 'CHARACTER', coordinator: '||' as const };
  const onMount = { key: 'layer', value: 'MOUNT' };
  return {
    link: [
      { icon: `${base}link.svg`, label: 'Link to AOTM character', filter: { roles: ['GM' as const], max: 1, some: [onToken, onMount] } },
      { icon: `${base}link.svg`, label: 'Link to AOTM character', filter: { roles: ['PLAYER' as const], max: 1, some: [onToken, onMount], every: [{ key: 'createdUserId', value: playerId }] } },
    ],
    card: [
      { icon: `${base}card.svg`, label: 'AOTM card', filter: { max: 1, every: [{ key: ['metadata', LINK_KEY], value: undefined, operator: '!=' as const }] } },
    ],
  };
}
