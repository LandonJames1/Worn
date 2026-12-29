// An iPhone can push whatever is fixed to the bottom of the screen up above the keyboard. While the keyboard is
// open the bottom bar is hidden, so it never shows up in the middle of the screen. style.css does the hiding.
// A computer has no keyboard on its screen.
export const TOUCH = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
const NO_KEYBOARD = ['checkbox', 'file', 'date', 'button', 'submit'];
const typing = () => {
  const at = document.activeElement;
  return at instanceof HTMLTextAreaElement || (at instanceof HTMLInputElement && !NO_KEYBOARD.includes(at.type));
};

// How much of the page the iPhone says is covered. The tallest the page has been is what counts, because an iPhone can also
// make the page itself shorter while its keyboard is open.
let full = 0;
let width = 0;
export function covered() {
  const seen = window.visualViewport;
  if (!seen || seen.scale !== 1) return 0;
  if (width !== innerWidth) { width = innerWidth; full = 0; }
  full = Math.max(full, document.documentElement.clientHeight);
  return Math.max(0, full - seen.height);
}
// A field can stay selected after the keyboard is gone, with only the thin strip with the check mark left. That is no keyboard.
const KEYBOARD = 150;
const show = () => document.documentElement.classList.toggle('typing', typing() && (!window.visualViewport || covered() > KEYBOARD));

export function watchKeyboard() {
  if (!TOUCH) return;
  covered();
  let wait: ReturnType<typeof setTimeout>;
  // The keyboard takes a moment to slide in or away, and the bar must not ride along with it.
  const soon = (ms = 350) => { clearTimeout(wait); wait = setTimeout(show, ms); };
  const later = () => soon();
  document.addEventListener('focusin', () => {
    if (typing()) document.documentElement.classList.add('typing');
    soon(700);
  });
  document.addEventListener('focusout', () => {
    // In the chat the bar is part of the page, so it can be back in place before the keyboard has slid away from over it.
    if (document.querySelector('main > .talk')) document.documentElement.classList.remove('typing');
    soon();
  });
  // A field that disappears, such as when its page closes, does not always say that it lost focus.
  document.addEventListener('click', () => soon(typing() ? 700 : 350));
  addEventListener('hashchange', later);
  // Coming back to the app can leave a field selected without its keyboard.
  document.addEventListener('visibilitychange', later);
  addEventListener('pageshow', later);
  window.visualViewport?.addEventListener('resize', later);
}
