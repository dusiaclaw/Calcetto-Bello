// Checks that every place holding the version number agrees (run before each release).
import { readFileSync } from 'node:fs';
const r = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const v = JSON.parse(r('version.json')).version;
const found = {
  'js/main.js': (r('js/main.js').match(/VERSION = '([\d.]+)'/) || [])[1],
  'js/ui.js': (r('js/ui.js').match(/VERSION = 'v([\d.]+)'/) || [])[1],
  'README.md': (r('README.md').match(/^# Calcetto Bello ([\d.]+)/m) || [])[1],
};
const bad = Object.entries(found).filter(([, x]) => x !== v);
console.log(bad.length ? 'version mismatch with version.json ' + v + ': ' + JSON.stringify(bad) : 'versions agree: ' + v);
process.exit(bad.length ? 1 : 0);
