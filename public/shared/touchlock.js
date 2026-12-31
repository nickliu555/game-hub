/* Game Hub — keeps a phone's browser out of the way while someone is playing.
 *
 * Load it synchronously in <head>, with /shared/touchlock.css, on every page used on a phone.
 * No zoom, highlight, magnifier, long-press menu, swipe back or pull to refresh: a touch goes
 * to the game and nowhere else.
 *
 * All of those start with the first touch, so that is what gets blocked, except where the
 * browser is needed: typing, links, lists that really scroll, and buttons that wait for an
 * ordinary tap. Blocking a touch also stops its click, so if the page didn't stop the touch
 * itself, the click is passed on by hand and tap handlers never notice.
 */
(function () {
  'use strict';
  if (window.TouchLock) return;
  const TYPING = 'input,textarea,select,[contenteditable="true"]', NEEDED = TYPING + ',a[href],label,summary';
  const SLOP = 10, HOLD_MS = 700, EDGE = 24, opts = { capture: true, passive: false };
  const el = (t) => t && t.nodeType === 1 ? t : t && t.parentElement;
  const stop = (e) => { if (e.cancelable) e.preventDefault(); };

  // ---- Pressed look ----
  // A blocked touch never sets :active, so every :active style also answers to .is-pressed.
  let styled = '';
  function mirror(list) {
    for (let i = list.cssRules.length - 1; i >= 0; i--) {
      const r = list.cssRules[i];
      if (r.selectorText && r.selectorText.includes(':active')) {
        styled += (styled ? ',' : '') + r.selectorText.replace(/:active/g, '');
        list.insertRule(r.cssText.replace(r.selectorText, r.selectorText.replace(/:active/g, '.is-pressed')), i + 1);
      } else if (r.cssRules && r.cssRules.length && !r.selectorText) mirror(r);
    }
  }
  document.addEventListener('DOMContentLoaded', function () {
    Array.from(document.styleSheets).forEach(function (s) { try { mirror(s); } catch (_) {} });   // other sites' sheets can't be read
  });
  const down = new Map();
  function lift(id) { (down.get(id) || []).forEach((n) => n.classList.remove('is-pressed')); down.delete(id); }
  window.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'touch' || !styled) return;
    const on = [];
    for (let n = el(e.target); n && n !== document.body; n = n.parentElement) if (n.matches(styled) && !n.disabled) on.push(n);
    lift(e.pointerId); down.set(e.pointerId, on); on.forEach((n) => n.classList.add('is-pressed'));
  }, true);
  ['pointerup', 'pointercancel'].forEach((t) => window.addEventListener(t, (e) => lift(e.pointerId), true));
  window.TouchLock = {};
  // For a page with a lock of its own that only wants the pressed look.
  if (document.currentScript && document.currentScript.hasAttribute('data-pressed-only')) return;

  // ---- Which touches the browser still gets ----
  /** Would a finger here scroll something? Not if a touch-action says it can't. */
  function pans(target) {
    const root = document.scrollingElement || document.documentElement;
    for (let n = target; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.touchAction === 'none') return false;
      if (n === document.body || n === root) continue;
      if (/auto|scroll/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1) return true;
      if (/auto|scroll/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return root.scrollHeight > root.clientHeight + 1 && ![root, document.body].some((n) => /hidden|clip/.test(getComputedStyle(n).overflowY));
  }
  const typing = () => !!(document.activeElement && document.activeElement.matches(TYPING));
  let press = null;
  window.addEventListener('pointerdown', function (e) { press = e; }, true);
  /** A button that acts on the tap, not on the press. */
  function tapButton(target, x) {
    if (!target.closest('button,[role="button"]') || x < EDGE || x > window.innerWidth - EDGE) return false;   // the edges are where a swipe back starts
    return !(press && press.pointerType === 'touch' && press.target === target && press.defaultPrevented);
  }

  // ---- The lock ----
  let tap = null, roams = false;
  window.addEventListener('touchstart', function (e) {
    const target = el(e.target), t = e.changedTouches && e.changedTouches[0], x = t ? t.clientX : EDGE;
    tap = null;
    if (!target) return;
    follow(target);
    if (e.touches && e.touches.length > 1) { if (!target.closest(TYPING) && !tapButton(target, x)) stop(e); return; }
    roams = !!target.closest(TYPING) || pans(target);
    // While typing, a tap elsewhere has to be able to put the keyboard away.
    if (roams || target.closest(NEEDED) || typing() || tapButton(target, x)) return;
    stop(e);
    if (!t) return;
    const mine = tap = { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, target: target, taken: false };
    e.preventDefault = function () { mine.taken = true; };   // the page blocked it too, so it never expected a click
  }, opts);
  function move(e) {
    if (e.touches && e.touches.length > 1) { tap = null; stop(e); return; }
    const t = e.touches && e.touches[0];
    if (tap && t && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > SLOP) tap = null;
    if (!roams) stop(e);
  }
  function end(e) {
    const mine = tap; tap = null;
    if (!mine || e.timeStamp - mine.at > HOLD_MS || !Array.from(e.changedTouches || []).some((t) => t.identifier === mine.id)) return;
    setTimeout(function () {
      if (mine.taken || e.defaultPrevented || !mine.target.isConnected || mine.target.closest(':disabled')) return;
      mine.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: mine.x, clientY: mine.y }));
    });
  }
  window.addEventListener('touchmove', move, opts);
  window.addEventListener('touchend', end, opts);
  window.addEventListener('touchcancel', function () { tap = null; }, opts);
  // A touch stays with the element it began on. If the page redraws and throws that element
  // away, its events stop reaching the window, so listen on the element as well.
  const followed = new WeakSet();
  function follow(target) {
    if (followed.has(target)) return;
    followed.add(target);
    target.addEventListener('touchmove', function (e) { if (!target.isConnected) move(e); }, opts);
  }

  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => window.addEventListener(t, stop, opts));
  ['selectstart', 'contextmenu', 'dragstart', 'dblclick'].forEach((t) => window.addEventListener(t, function (e) {
    const n = el(e.target); if (!n || !n.closest(TYPING)) stop(e);
  }, opts));
  document.addEventListener('selectionchange', function () {
    const s = window.getSelection(); if (s && !s.isCollapsed && !typing()) s.removeAllRanges();
  });
  // If a zoom slips through anyway, setting the viewport again snaps it back.
  if (window.visualViewport) window.visualViewport.addEventListener('resize', function () {
    const meta = document.querySelector('meta[name="viewport"]');
    if (window.visualViewport.scale <= 1.01 || !meta || meta.dataset.busy) return;
    const was = meta.content; meta.dataset.busy = '1'; meta.content = was + ', width=device-width';
    requestAnimationFrame(function () { meta.content = was; delete meta.dataset.busy; });
  });
}());
