import { readTheme, showTheme } from './theme-choice';

// До первой отрисовки, в `<head>`: выбранная тема не мигает системной.
showTheme(document, readTheme(window));
