// Preloaded with `node --import` for ```jsx run dom / ```tsx run dom blocks (tools/validate.mjs):
// a jsdom window whose DOM globals (document, window, HTMLElement, Event...) are installed on globalThis,
// so React DOM and React Testing Library work in a plain Node process.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,          // requestAnimationFrame, performance timing
});
const win = dom.window;
// Event classes must come from jsdom, or jsdom's dispatchEvent rejects them; FormData must come from jsdom so that
// `new FormData(form)` (and React form actions) can read a jsdom <form>.
const OVERRIDE = new Set(['Event', 'EventTarget', 'CustomEvent', 'MessageEvent', 'ErrorEvent', 'FormData']);
for (const key of Object.getOwnPropertyNames(win)) {
  if (key in globalThis && !OVERRIDE.has(key)) continue;
  try { globalThis[key] = win[key]; } catch { /* read-only global */ }
}
globalThis.window = win;
globalThis.document = win.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;   // React's act() environment, as in Jest + RTL
// Let the process exit when the program is done (jsdom timers would keep it alive).
process.on('beforeExit', () => win.close());
