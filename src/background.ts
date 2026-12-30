/**
 * The background page: the tokens' context menus, and the roll notices of the room shown as
 * Owlbear notifications.
 */
import OBR from '@owlbear-rodeo/sdk';
import { pageUrl, ready } from './app';
import { MENU_CARD, MENU_LINK, MODAL_PICKER, POPOVER_CARD, ROLL_CHANNEL } from './ids';
import { menuIcons } from './link';
import { noticeText, parseNotice } from './rolls';

async function main() {
  if (!(await ready())) return;
  const playerId = await OBR.player.getId();
  const icons = menuIcons(playerId, pageUrl('./'));

  await OBR.contextMenu.create({
    id: MENU_LINK,
    icons: icons.link,
    onClick: (ctx) => {
      const item = ctx.items[0];
      if (!item) return;
      void OBR.modal.open({ id: MODAL_PICKER, url: pageUrl(`picker.html?item=${encodeURIComponent(item.id)}`), width: 420, height: 560 });
    },
  });

  await OBR.contextMenu.create({
    id: MENU_CARD,
    icons: icons.card,
    onClick: (ctx, elementId) => {
      const item = ctx.items[0];
      if (!item) return;
      void OBR.popover.open({
        id: POPOVER_CARD, url: pageUrl(`card.html?item=${encodeURIComponent(item.id)}`), width: 340, height: 520,
        anchorElementId: elementId, anchorOrigin: { horizontal: 'RIGHT', vertical: 'BOTTOM' }, transformOrigin: { horizontal: 'LEFT', vertical: 'BOTTOM' },
      });
    },
  });

  OBR.broadcast.onMessage(ROLL_CHANNEL, (e) => {
    const n = parseNotice(e.data);
    if (n) void OBR.notification.show(noticeText(n), 'INFO');
  });
}

void main();
