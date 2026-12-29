// An iPhone can push whatever is fixed to the bottom of the screen up above the keyboard. While something is being
// typed the bottom bar is hidden, so it never shows up in the middle of the screen. style.css does the hiding.
// A computer has no keyboard on its screen.
export const TOUCH = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
const NO_KEYBOARD = ['checkbox', 'file', 'date', 'button', 'submit'];
const typing = () => {
  const at = document.activeElement;
  return at instanceof HTMLTextAreaElement || (at instanceof HTMLInputElement && !NO_KEYBOARD.includes(at.type));
};
const show = () => document.documentElement.classList.toggle('typing', typing());

export function watchKeyboard() {
  if (!TOUCH) return;
  let wait: ReturnType<typeof setTimeout>;
  // The keyboard takes a moment to slide away, and the bar must not ride down with it.
  const soon = () => { clearTimeout(wait); wait = setTimeout(show, 350); };
  document.addEventListener('focusin', () => { clearTimeout(wait); show(); });
  document.addEventListener('focusout', soon);
  // A field that disappears, such as when its page closes, does not always say that it lost focus.
  document.addEventListener('click', soon);
  addEventListener('hashchange', soon);
  window.visualViewport?.addEventListener('resize', soon);
}
