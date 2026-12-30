import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

// A static site of a few pages: the action popover (index), the background page, the character
// picker (a modal), the card (a popover) and the sign-in window's callback. Owlbear loads each in
// its own iframe; they share this origin's storage.
const page = (name: string) => resolve(__dirname, `${name}.html`);

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        index: page('index'),
        background: page('background'),
        picker: page('picker'),
        card: page('card'),
        callback: page('oidc-callback'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
