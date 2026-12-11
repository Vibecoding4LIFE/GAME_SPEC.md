// Vite config for the e2e runs: same as the app, but no file watcher / HMR, so editing sources while a
// 3-browser match is running can never trigger a full page reload (which would kill the sessions).
import { defineConfig, mergeConfig } from 'vite';
import base from '../../vite.config.ts';

export default mergeConfig(base as never, defineConfig({ server: { hmr: false, watch: null } }));
