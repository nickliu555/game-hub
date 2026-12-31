/* A row of balloon icons that really burst when one is lost. Used by the Host's panes and the phones. */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  function icon() {
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 32'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<path class="skin" d="M12 1C5.7 1 1.5 5.8 1.5 11.6c0 6 5 11 9 12.6L9.2 27h5.6l-1.3-2.8c4-1.6 9-6.6 9-12.6C22.5 5.8 18.3 1 12 1z"/><path class="shine" d="M7.6 5.2c-1.9 1.3-2.8 3.3-2.8 5.6"/><path class="string" d="M12 27c-1.5 2 1.5 3 0 5"/>';
    return s;
  }
  class BalloonRow {
    constructor(el) { this.el = el; this.n = null; }
    set(n, max) {
      if (this.max !== max) {
        this.max = max; this.n = null;
        this.el.replaceChildren(...Array.from({ length: max }, () => { const b = document.createElement('i'); b.className = 'bln'; b.append(icon()); return b; }));
      }
      if (n === this.n) return;
      const was = this.n; this.n = n; this.el.setAttribute('aria-label', `${n} of ${max} balloons left`);
      [...this.el.children].forEach((b, i) => {
        b.classList.toggle('gone', i >= n); b.classList.remove('burst');
        if (was !== null && i >= n && i < was) { void b.offsetWidth; b.classList.add('burst'); }
      });
    }
  }
  window.BalloonRow = BalloonRow;
})();
