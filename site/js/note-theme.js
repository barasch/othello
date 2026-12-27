import { loadState } from './storage.js?v=20261226';
const theme = loadState().theme;
if (theme !== 'system') document.documentElement.dataset.theme = theme;
