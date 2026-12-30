/**
 * The extension's names in Owlbear: the namespace of its metadata keys, broadcast channels,
 * context menus and popovers (Owlbear asks for a reverse domain name as the prefix).
 */
export const NS = 'org.ofthemultiverse.aotm';

/** Item metadata: which AOTM character a token is (link.ts). */
export const LINK_KEY = `${NS}/link`;
/** Room metadata: which AOTM party this room plays (link.ts). */
export const ROOM_KEY = `${NS}/room`;
/** Broadcast channel of the roll notices (rolls.ts). */
export const ROLL_CHANNEL = `${NS}/roll`;

export const MENU_LINK = `${NS}/menu-link`;
export const MENU_CARD = `${NS}/menu-card`;
export const POPOVER_CARD = `${NS}/card`;
export const MODAL_PICKER = `${NS}/picker`;
