import { defineConfig } from 'vite';

// GitHub Pages sert V2 sous /power-combat/V2/ ; en dev on reste à la racine.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/power-combat/V2/' : '/',
}));
