/* @ds-bundle: {"format":3,"namespace":"GoldenSubDesignSystem_37c325","components":[],"sourceHashes":{"slides/deck-stage.js":"d8d952171670","ui_kits/dashboard/chrome.jsx":"6026894dd172","ui_kits/dashboard/views.jsx":"ab81bfd99a2b","ui_kits/marketing-site/sections-bottom.jsx":"9d23c508f0e5","ui_kits/marketing-site/sections-mid.jsx":"26cb41da8268","ui_kits/marketing-site/sections-top.jsx":"69e9db3f394f","video/animations.jsx":"2b1e0ed2c732","video/scene-new.jsx":"55b692bd8d4e","video/scene-old.jsx":"7c53c590462b"},"inlinedExternals":[],"unexposedExports":[]} */

(() => {

const __ds_ns = (window.GoldenSubDesignSystem_37c325 = window.GoldenSubDesignSystem_37c325 || {});

const __ds_scope = {};

(__ds_ns.__errors = __ds_ns.__errors || []);

// slides/deck-stage.js
try { (() => {
/**
 * <deck-stage> — reusable web component for HTML decks.
 *
 * Handles:
 *  (a) speaker notes — reads <script type="application/json" id="speaker-notes">
 *      and posts {slideIndexChanged: N} to the parent window on nav.
 *  (b) keyboard navigation — ←/→, PgUp/PgDn, Space, Home/End, number keys.
 *  (c) press R to reset to slide 0 (with a tasteful keyboard hint).
 *  (d) bottom-center overlay showing slide count + hints, fades out on idle.
 *  (e) auto-scaling — inner canvas is a fixed design size (default 1920×1080)
 *      scaled with `transform: scale()` to fit the viewport, letterboxed.
 *      Set the `noscale` attribute to render at authored size (1:1) — the
 *      PPTX exporter sets this so its DOM capture sees unscaled geometry.
 *  (f) print — `@media print` lays every slide out as its own page at the
 *      design size, so the browser's Print → Save as PDF produces a clean
 *      one-page-per-slide PDF with no extra setup.
 *  (g) thumbnail rail — resizable left-hand column of per-slide thumbnails
 *      (static clones). Click to navigate; ↑/↓ with a thumbnail focused to
 *      step between slides; drag to reorder; right-click for
 *      Skip / Move up / Move down / Delete (opens a Cancel/Delete confirm
 *      dialog). Drag the rail's right edge to resize; width persists to
 *      localStorage. Skipped slides carry `data-deck-skip`, are dimmed in
 *      the rail, omitted from prev/next navigation, and hidden at print.
 *      The rail is suppressed in presenting mode, in the host's Preview
 *      mode (ViewerMode='none'), on `noscale`, and via the `no-rail`
 *      attribute. Rail mutations dispatch a `deckchange`
 *      CustomEvent on the element: detail = {action, from, to, slide}.
 *
 * Slides are HIDDEN, not unmounted. Non-active slides stay in the DOM with
 * `visibility: hidden` + `opacity: 0`, so their state (videos, iframes,
 * form inputs, React trees) is preserved across navigation.
 *
 * Lifecycle event — the component dispatches a `slidechange` CustomEvent on
 * itself whenever the active slide changes (including the initial mount).
 * The event bubbles and composes out of shadow DOM, so you can listen on
 * the <deck-stage> element or on document:
 *
 *   document.querySelector('deck-stage').addEventListener('slidechange', (e) => {
 *     e.detail.index         // new 0-based index
 *     e.detail.previousIndex // previous index, or -1 on init
 *     e.detail.total         // total slide count
 *     e.detail.slide         // the new active slide element
 *     e.detail.previousSlide // the prior slide element, or null on init
 *     e.detail.reason        // 'init' | 'keyboard' | 'click' | 'tap' | 'api'
 *   });
 *
 * Persistence: none at the deck level. The host app keeps the current slide
 * in its own URL (?slide=) and re-delivers it via location.hash on load, so a
 * bare load with no hash always starts at slide 1.
 *
 * Usage:
 *   <style>deck-stage:not(:defined){visibility:hidden}</style>
 *   <deck-stage width="1920" height="1080">
 *     <section data-label="Title">...</section>
 *     <section data-label="Agenda">...</section>
 *   </deck-stage>
 *   <script src="deck-stage.js"></script>
 *
 * The :not(:defined) rule prevents a flash of the first slide at its
 * authored styles before this script runs and attaches the shadow root.
 *
 * Slides are the direct element children of <deck-stage>. Each slide is
 * automatically tagged with:
 *   - data-screen-label="NN Label"   (1-indexed, for comment flow)
 *   - data-om-validate="no_overflowing_text,no_overlapping_text,slide_sized_text"
 */

(() => {
  const DESIGN_W_DEFAULT = 1920;
  const DESIGN_H_DEFAULT = 1080;
  const OVERLAY_HIDE_MS = 1800;
  const VALIDATE_ATTR = 'no_overflowing_text,no_overlapping_text,slide_sized_text';
  const pad2 = n => String(n).padStart(2, '0');

  // Label precedence: data-label → data-screen-label (number stripped) → first heading → "Slide".
  const getSlideLabel = el => {
    const explicit = el.getAttribute('data-label');
    if (explicit) return explicit;
    const existing = el.getAttribute('data-screen-label');
    if (existing) return existing.replace(/^\s*\d+\s*/, '').trim() || existing;
    const h = el.querySelector('h1, h2, h3, [data-title]');
    const t = h && (h.textContent || '').trim().slice(0, 40);
    if (t) return t;
    return 'Slide';
  };
  const stylesheet = `
    :host {
      position: fixed;
      inset: 0;
      display: block;
      background: #000;
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif;
      overflow: hidden;
    }
    /* connectedCallback holds this until document.fonts.ready (capped 2s) so
     * the first visible paint has the deck's real typography + final rail
     * layout. opacity (not visibility) so the active slide can't un-hide
     * itself via the ::slotted([data-deck-active]) visibility:visible rule.
     * Only the stage/rail hide — the black :host background stays, so the
     * iframe doesn't flash the page's default white. */
    :host([data-fonts-pending]) .stage,
    :host([data-fonts-pending]) .rail { opacity: 0; pointer-events: none; }

    .stage {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .canvas {
      position: relative;
      transform-origin: center center;
      flex-shrink: 0;
      background: #fff;
      will-change: transform;
    }

    /* Slides live in light DOM (via <slot>) so authored CSS still applies.
       We absolutely position each slotted child to stack them. */
    ::slotted(*) {
      position: absolute !important;
      inset: 0 !important;
      width: 100% !important;
      height: 100% !important;
      box-sizing: border-box !important;
      overflow: hidden;
      opacity: 0;
      pointer-events: none;
      visibility: hidden;
    }
    ::slotted([data-deck-active]) {
      opacity: 1;
      pointer-events: auto;
      visibility: visible;
    }

    /* Tap zones for mobile — back/forward thirds like Stories.
       Transparent, no visible UI, don't block the overlay. */
    .tapzones {
      position: fixed;
      inset: 0;
      display: flex;
      z-index: 2147482000;
      pointer-events: none;
    }
    .tapzone {
      flex: 1;
      pointer-events: auto;
      -webkit-tap-highlight-color: transparent;
    }
    /* Only activate tap zones on coarse pointers (touch devices). */
    @media (hover: hover) and (pointer: fine) {
      .tapzones { display: none; }
    }

    .overlay {
      position: fixed;
      left: 50%;
      bottom: 22px;
      transform: translate(-50%, 6px) scale(0.92);
      filter: blur(6px);
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px;
      background: #000;
      color: #fff;
      border-radius: 999px;
      font-size: 12px;
      font-feature-settings: "tnum" 1;
      letter-spacing: 0.01em;
      opacity: 0;
      pointer-events: none;
      transition: opacity 260ms ease, transform 260ms cubic-bezier(.2,.8,.2,1), filter 260ms ease;
      transform-origin: center bottom;
      z-index: 2147483000;
      user-select: none;
    }
    .overlay[data-visible] {
      opacity: 1;
      pointer-events: auto;
      transform: translate(-50%, 0) scale(1);
      filter: blur(0);
    }

    .btn {
      appearance: none;
      -webkit-appearance: none;
      background: transparent;
      border: 0;
      margin: 0;
      padding: 0;
      color: inherit;
      font: inherit;
      cursor: default;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 28px;
      min-width: 28px;
      border-radius: 999px;
      color: rgba(255,255,255,0.72);
      transition: background 140ms ease, color 140ms ease;
      -webkit-tap-highlight-color: transparent;
    }
    .btn:hover { background: rgba(255,255,255,0.12); color: #fff; }
    .btn:active { background: rgba(255,255,255,0.18); }
    .btn:focus { outline: none; }
    .btn:focus-visible { outline: none; }
    .btn::-moz-focus-inner { border: 0; }
    .btn svg { width: 14px; height: 14px; display: block; }
    .btn.reset {
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.02em;
      padding: 0 10px 0 12px;
      gap: 6px;
      color: rgba(255,255,255,0.72);
    }
    .btn.reset .kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
      font-size: 10px;
      line-height: 1;
      color: rgba(255,255,255,0.88);
      background: rgba(255,255,255,0.12);
      border-radius: 4px;
    }

    .count {
      font-variant-numeric: tabular-nums;
      color: #fff;
      font-weight: 500;
      padding: 0 8px;
      min-width: 42px;
      text-align: center;
      font-size: 12px;
    }
    .count .sep { color: rgba(255,255,255,0.45); margin: 0 3px; font-weight: 400; }
    .count .total { color: rgba(255,255,255,0.55); }

    .divider {
      width: 1px;
      height: 14px;
      background: rgba(255,255,255,0.18);
      margin: 0 2px;
    }

    /* ── Thumbnail rail ──────────────────────────────────────────────────
       Fixed column on the left; each thumbnail is a static deep-clone of
       the light-DOM slide scaled into a 16:9 (or design-aspect) frame. The
       stage re-fits around it (see _fit); hidden during present / noscale
       / print so capture geometry and fullscreen output are unchanged. */
    .rail {
      position: fixed;
      left: 0;
      top: 0;
      bottom: 0;
      width: var(--deck-rail-w, 188px);
      background: #141414;
      border-right: 1px solid rgba(255,255,255,0.08);
      overflow-y: auto;
      overflow-x: hidden;
      padding: 12px 10px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 12px;
      z-index: 2147482500;
      scrollbar-width: thin;
      scrollbar-color: rgba(255,255,255,0.18) transparent;
    }
    .rail::-webkit-scrollbar { width: 8px; }
    .rail::-webkit-scrollbar-track { background: transparent; margin: 2px; }
    .rail::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.18);
      border-radius: 4px;
      border: 2px solid transparent;
      background-clip: content-box;
    }
    .rail::-webkit-scrollbar-thumb:hover {
      background: rgba(255,255,255,0.28);
      border: 2px solid transparent;
      background-clip: content-box;
    }
    :host([no-rail]) .rail,
    :host([noscale]) .rail { display: none; }
    .rail[data-presenting] { display: none; }
    /* User-driven show/hide (the TweaksPanel toggle) slides instead of
       popping. Transitions are gated on :host([data-rail-anim]) — set only
       for the 200ms around the toggle — so window-resize and rail-width
       drag (which also call _fit) don't lag behind the cursor. */
    .rail[data-user-hidden] { transform: translateX(-100%); }
    :host([data-rail-anim]) .rail { transition: transform 200ms cubic-bezier(.3,.7,.4,1); }
    :host([data-rail-anim]) .stage { transition: left 200ms cubic-bezier(.3,.7,.4,1); }
    :host([data-rail-anim]) .canvas { transition: transform 200ms cubic-bezier(.3,.7,.4,1); }
    /* transition shorthand replaces rather than merges — repeat the base
       .overlay opacity/transform/filter transitions so visibility changes
       during the 200ms toggle window still fade instead of popping. */
    :host([data-rail-anim]) .overlay {
      transition: margin-left 200ms cubic-bezier(.3,.7,.4,1),
                  opacity 260ms ease,
                  transform 260ms cubic-bezier(.2,.8,.2,1),
                  filter 260ms ease;
    }
    :host([data-rail-anim]) .tapzones { transition: left 200ms cubic-bezier(.3,.7,.4,1); }

    .thumb {
      position: relative;
      display: flex;
      align-items: flex-start;
      gap: 8px;
      cursor: pointer;
      user-select: none;
    }
    .thumb .num {
      width: 16px;
      flex-shrink: 0;
      font-size: 11px;
      font-weight: 500;
      text-align: right;
      color: rgba(255,255,255,0.55);
      padding-top: 2px;
      font-variant-numeric: tabular-nums;
    }
    .thumb .frame {
      position: relative;
      flex: 1;
      min-width: 0;
      aspect-ratio: var(--deck-aspect);
      background: #fff;
      border-radius: 4px;
      outline: 2px solid transparent;
      outline-offset: 0;
      overflow: hidden;
      transition: outline-color 120ms ease;
    }
    .thumb:hover .frame { outline-color: rgba(255,255,255,0.25); }
    .thumb { outline: none; }
    .thumb:focus-visible .frame { outline-color: rgba(255,255,255,0.5); }
    .thumb[data-current] .num { color: #fff; }
    .thumb[data-current] .frame { outline-color: #D97757; }
    .thumb[data-dragging] { opacity: 0.35; }
    .thumb::before {
      content: '';
      position: absolute;
      left: 24px;
      right: 0;
      height: 3px;
      border-radius: 2px;
      background: #D97757;
      opacity: 0;
      pointer-events: none;
    }
    .thumb[data-drop="before"]::before { top: -8px; opacity: 1; }
    .thumb[data-drop="after"]::before { bottom: -8px; opacity: 1; }
    .thumb[data-skip] .frame { opacity: 0.35; }
    .thumb[data-skip] .frame::after {
      content: 'Skipped';
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0,0,0,0.45);
      color: #fff;
      font-size: 10px;
      font-weight: 500;
      letter-spacing: 0.04em;
    }

    .ctxmenu {
      position: fixed;
      min-width: 150px;
      padding: 4px;
      background: #242424;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 7px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.45);
      z-index: 2147483100;
      display: none;
      font-size: 12px;
    }
    .ctxmenu[data-open] { display: block; }
    .ctxmenu button {
      display: block;
      width: 100%;
      appearance: none;
      border: 0;
      background: transparent;
      color: #e8e8e8;
      font: inherit;
      text-align: left;
      padding: 6px 10px;
      border-radius: 4px;
      cursor: pointer;
    }
    .ctxmenu button:hover:not(:disabled) { background: rgba(255,255,255,0.08); }
    .ctxmenu button:disabled { opacity: 0.35; cursor: default; }
    .ctxmenu hr {
      border: 0;
      border-top: 1px solid rgba(255,255,255,0.1);
      margin: 4px 2px;
    }

    .rail-resize {
      position: fixed;
      left: calc(var(--deck-rail-w, 188px) - 3px);
      top: 0;
      bottom: 0;
      width: 6px;
      cursor: col-resize;
      z-index: 2147482600;
      touch-action: none;
    }
    .rail-resize:hover,
    .rail-resize[data-dragging] { background: rgba(255,255,255,0.12); }
    :host([no-rail]) .rail-resize,
    :host([noscale]) .rail-resize,
    .rail[data-presenting] + .rail-resize,
    .rail[data-user-hidden] + .rail-resize { display: none; }

    /* Delete-confirm popup — matches the SPA's ConfirmDialog layout
       (title + message body, depressed footer with Cancel / Delete). */
    .confirm-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.45);
      z-index: 2147483200;
      display: none;
      align-items: center;
      justify-content: center;
    }
    .confirm-backdrop[data-open] { display: flex; }
    .confirm {
      width: 320px;
      max-width: calc(100vw - 32px);
      background: #2a2a2a;
      color: #e8e8e8;
      border: 1px solid rgba(255,255,255,0.12);
      border-radius: 12px;
      box-shadow: 0 12px 32px rgba(0,0,0,0.5);
      overflow: hidden;
      font-family: inherit;
      animation: deck-confirm-in 0.18s ease;
    }
    @keyframes deck-confirm-in {
      from { opacity: 0; transform: scale(0.96); }
      to { opacity: 1; transform: scale(1); }
    }
    .confirm .body { padding: 20px 20px 16px; }
    .confirm .title { font-size: 14px; font-weight: 600; margin-bottom: 4px; }
    .confirm .msg { font-size: 13px; line-height: 1.5; color: rgba(255,255,255,0.65); }
    .confirm .footer {
      padding: 14px 20px;
      background: #1f1f1f;
      border-top: 1px solid rgba(255,255,255,0.08);
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .confirm button {
      appearance: none;
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
    }
    .confirm .cancel {
      background: transparent;
      border: 0;
      color: rgba(255,255,255,0.8);
    }
    .confirm .cancel:hover { background: rgba(255,255,255,0.08); }
    .confirm .danger {
      background: #c96442;
      border: 1px solid rgba(0,0,0,0.15);
      color: #fff;
      box-shadow: 0 1px 3px rgba(166,50,68,0.3), 0 2px 6px rgba(166,50,68,0.18);
    }
    .confirm .danger:hover { background: #b5563a; }

    /* ── Print: one page per slide, no chrome ────────────────────────────
       The screen layout stacks every slide at inset:0 inside a scaled
       canvas; for print we want them in document flow at the authored
       design size so the browser paginates one slide per sheet. The
       @page size is set from the width/height attributes via the inline
       <style id="deck-stage-print-page"> that connectedCallback injects
       into <head> (the @page at-rule has no effect inside shadow DOM). */
    @media print {
      :host {
        position: static;
        inset: auto;
        background: none;
        overflow: visible;
        color: inherit;
      }
      .stage { position: static; display: block; }
      .canvas {
        transform: none !important;
        width: auto !important;
        height: auto !important;
        background: none;
        will-change: auto;
      }
      ::slotted(*) {
        position: relative !important;
        inset: auto !important;
        width: var(--deck-design-w) !important;
        height: var(--deck-design-h) !important;
        box-sizing: border-box !important;
        opacity: 1 !important;
        visibility: visible !important;
        pointer-events: auto;
        break-after: page;
        page-break-after: always;
        break-inside: avoid;
        overflow: hidden;
      }
      /* :last-child alone isn't enough once data-deck-skip hides the
         trailing slide(s) — the last *visible* slide still carries
         break-after:page and prints a blank sheet. _markLastVisible()
         maintains data-deck-last-visible on the last non-skipped slide. */
      ::slotted(*:last-child),
      ::slotted([data-deck-last-visible]) {
        break-after: auto;
        page-break-after: auto;
      }
      ::slotted([data-deck-skip]) { display: none !important; }
      .overlay, .tapzones, .rail, .rail-resize, .ctxmenu, .confirm-backdrop { display: none !important; }
    }
  `;
  class DeckStage extends HTMLElement {
    static get observedAttributes() {
      return ['width', 'height', 'noscale', 'no-rail'];
    }
    constructor() {
      super();
      this._root = this.attachShadow({
        mode: 'open'
      });
      this._index = 0;
      this._slides = [];
      this._notes = [];
      this._hideTimer = null;
      this._mouseIdleTimer = null;
      this._menuIndex = -1;
      this._onKey = this._onKey.bind(this);
      this._onResize = this._onResize.bind(this);
      this._onSlotChange = this._onSlotChange.bind(this);
      this._onMouseMove = this._onMouseMove.bind(this);
      this._onTapBack = this._onTapBack.bind(this);
      this._onTapForward = this._onTapForward.bind(this);
      this._onMessage = this._onMessage.bind(this);
      // Capture-phase close so a click anywhere dismisses the menu, but
      // ignore clicks that land inside the menu itself — otherwise the
      // capture handler runs before the menu's own (bubble) handler and
      // clears _menuIndex out from under it.
      this._onDocClick = e => {
        if (this._menu && e.composedPath && e.composedPath().includes(this._menu)) return;
        this._closeMenu();
      };
    }
    get designWidth() {
      return parseInt(this.getAttribute('width'), 10) || DESIGN_W_DEFAULT;
    }
    get designHeight() {
      return parseInt(this.getAttribute('height'), 10) || DESIGN_H_DEFAULT;
    }
    connectedCallback() {
      // Presenter-view popup loads deckUrl?_snthumb=...#N for its prev/cur/
      // next thumbnails — the rail has no business rendering inside those
      // (wrong scale, and it offsets the stage so the thumb shows a gutter).
      if (/[?&]_snthumb=/.test(location.search)) this.setAttribute('no-rail', '');
      this._render();
      this._loadNotes();
      this._syncPrintPageRule();
      window.addEventListener('keydown', this._onKey);
      window.addEventListener('resize', this._onResize);
      window.addEventListener('mousemove', this._onMouseMove, {
        passive: true
      });
      window.addEventListener('message', this._onMessage);
      window.addEventListener('click', this._onDocClick, true);
      // Initial collection + layout happens via slotchange, which fires on mount.
      this._enableRail();
      // Hold the stage hidden until webfonts are ready so the first visible
      // paint has the deck's real typography — the :not(:defined) guard in
      // the page HTML only covers custom-element upgrade, not font load.
      // Capped so a 404'd font URL can't blank the deck indefinitely.
      this.setAttribute('data-fonts-pending', '');
      const reveal = () => this.removeAttribute('data-fonts-pending');
      // rAF first: fonts.ready is a pre-resolved promise until layout has
      // resolved the slotted text's font-family and pushed a FontFace into
      // 'loading'. Reading it here in connectedCallback (parse-time) would
      // settle the race in a microtask before any font fetch starts.
      requestAnimationFrame(() => {
        Promise.race([document.fonts ? document.fonts.ready : Promise.resolve(), new Promise(r => setTimeout(r, 2000))]).then(reveal, reveal);
      });
    }
    _enableRail() {
      // Idempotent — older host builds still post __omelette_rail_enabled.
      // no-rail guard keeps the observers/stylesheet walk off the cheap path
      // for presenter-popup thumbnail iframes (up to 9 per view).
      if (this._railEnabled || this.hasAttribute('no-rail')) return;
      this._railEnabled = true;
      // Per-viewer preference — restored alongside rail width. Default on;
      // only a stored '0' (from the TweaksPanel toggle) hides it.
      this._railVisible = true;
      try {
        if (localStorage.getItem('deck-stage.railVisible') === '0') this._railVisible = false;
      } catch (e) {}
      // Live thumbnail updates: watch the light-DOM slides for content
      // edits and re-clone just the affected thumb(s), debounced. Ignore
      // the data-deck-* / data-screen-label / data-om-validate attributes
      // this component itself writes so nav and skip don't trigger
      // spurious refreshes.
      const OWN_ATTRS = /^data-(deck-|screen-label$|om-validate$)/;
      this._liveDirty = new Set();
      this._liveObserver = new MutationObserver(records => {
        for (const r of records) {
          if (r.type === 'attributes' && OWN_ATTRS.test(r.attributeName || '')) continue;
          let n = r.target;
          while (n && n.parentElement !== this) n = n.parentElement;
          if (n && this._slideSet && this._slideSet.has(n)) this._liveDirty.add(n);
        }
        if (this._liveDirty.size && !this._liveTimer) {
          this._liveTimer = setTimeout(() => {
            this._liveTimer = null;
            this._liveDirty.forEach(s => this._refreshThumb(s));
            this._liveDirty.clear();
          }, 200);
        }
      });
      this._liveObserver.observe(this, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true
      });
      // Lazy thumbnail materialization — clone the slide only when its
      // frame scrolls into (or near) the rail viewport. rootMargin gives
      // ~4 thumbs of pre-load so fast scrolling doesn't flash blanks.
      this._railObserver = new IntersectionObserver(entries => {
        entries.forEach(e => {
          if (e.isIntersecting && e.target.__deckThumb) {
            this._materialize(e.target.__deckThumb);
          }
        });
      }, {
        root: this._rail,
        rootMargin: '400px 0px'
      });
      // Tweaks typically change CSS vars / attrs OUTSIDE <deck-stage>
      // (on <html>, <body>, a wrapper div, or a <style> tag), which
      // _liveObserver can't see. Re-snapshot author CSS (constructable
      // sheet is shared by reference, so one replaceSync updates every
      // thumb shadow root) and re-sync each thumb host's attrs + custom
      // properties. In-slide DOM mutations are _liveObserver's job.
      // Debounced so slider drags don't thrash.
      this._onTweakChange = () => {
        clearTimeout(this._tweakTimer);
        this._tweakTimer = setTimeout(() => {
          this._snapshotAuthorCss();
          // One getComputedStyle for the whole batch — each
          // getPropertyValue read below reuses the same computed style
          // as long as nothing invalidates layout between thumbs.
          const cs = getComputedStyle(this);
          (this._thumbs || []).forEach(t => {
            if (t.host) this._syncThumbHostAttrs(t.host, cs);
          });
        }, 120);
      };
      window.addEventListener('tweakchange', this._onTweakChange);
      this._snapshotAuthorCss();
      // Build the rail now that it's enabled — slotchange already fired,
      // so _renderRail's early-return skipped the initial build.
      this._syncRailHidden();
      this._renderRail();
      this._fit();
    }

    /** Snapshot document stylesheets into a constructable sheet that each
     *  thumbnail's nested shadow root adopts — so author CSS styles the
     *  cloned slide content without touching this component's chrome.
     *  Cross-origin sheets throw on .cssRules — skip them. Re-callable:
     *  the existing constructable sheet is reused via replaceSync so every
     *  already-adopted shadow root picks up the fresh CSS without re-adopt. */
    _snapshotAuthorCss() {
      // :root in an adopted sheet inside a shadow root matches nothing
      // (only the document root qualifies), so author rules like
      // `:root[data-voice="modern"] .serif` never reach the clones.
      // Rewrite :root → :host and mirror <html>'s data-*/class/lang onto
      // each thumb host (see _syncThumbHostAttrs) so the same selectors
      // match inside the thumbnail's shadow tree.
      const authorCss = Array.from(document.styleSheets).map(sh => {
        try {
          return Array.from(sh.cssRules).map(r => r.cssText).join('\n');
        } catch (e) {
          return '';
        }
      }).join('\n')
      // The shadow host is featureless outside the functional :host(...)
      // form, so any compound on :root — [attr], .class, #id, :pseudo —
      // must become :host(<compound>) not :host<compound>. Same for the
      // html type selector (Tailwind class-strategy dark mode emits
      // html.dark; Pico uses html[data-theme]), which has nothing to
      // match inside the thumb's shadow tree.
      .replace(/:root((?:\[[^\]]*\]|[.#][-\w]+|:[-\w]+(?:\([^)]*\))?)+)/g, ':host($1)').replace(/:root\b/g, ':host').replace(/(^|[\s,>~+(}])html((?:\[[^\]]*\]|[.#][-\w]+|:[-\w]+(?:\([^)]*\))?)+)(?![-\w])/g, '$1:host($2)').replace(/(^|[\s,>~+(}])html(?![-\w])/g, '$1:host');
      // Every custom property the author references. _syncThumbHostAttrs
      // mirrors each one's *computed* value at <deck-stage> onto the
      // thumb host so the live value wins over the :host default above
      // regardless of which ancestor the tweak wrote to (<html>, <body>,
      // a wrapper div, or the deck-stage element itself all inherit
      // down to getComputedStyle(this)).
      this._authorVars = new Set(authorCss.match(/--[\w-]+/g) || []);
      try {
        if (!this._adoptedSheet) this._adoptedSheet = new CSSStyleSheet();
        this._adoptedSheet.replaceSync(authorCss);
      } catch (e) {
        this._adoptedSheet = null;
        this._authorCss = authorCss;
      }
    }
    _syncThumbHostAttrs(host, cs) {
      const de = document.documentElement;
      // setAttribute overwrites but can't delete — an attr removed from
      // <html> (toggleAttribute off, classList emptied) would linger on
      // the host and :host([data-*]) / :host(.foo) rules would keep
      // matching. Remove stale mirrored attrs first; iterate backward
      // because removeAttribute mutates the live NamedNodeMap.
      for (let i = host.attributes.length - 1; i >= 0; i--) {
        const n = host.attributes[i].name;
        if ((n.startsWith('data-') || n === 'class' || n === 'lang') && !de.hasAttribute(n)) {
          host.removeAttribute(n);
        }
      }
      for (const a of de.attributes) {
        if (a.name.startsWith('data-') || a.name === 'class' || a.name === 'lang') {
          host.setAttribute(a.name, a.value);
        }
      }
      // The :root→:host rewrite in _snapshotAuthorCss pins each custom
      // property to its stylesheet default on the thumb host, shadowing
      // the live value that would otherwise inherit. Tweaks can write the
      // live value on any ancestor — <html>, <body>, a wrapper div, the
      // deck-stage element — so read it as the *computed* value at
      // <deck-stage> (which sees the whole inheritance chain) rather than
      // trying to guess which element the author wrote to. Inline on the
      // host beats the :host{} rule. remove-stale covers vars dropped
      // from the stylesheet between snapshots.
      const vars = this._authorVars || new Set();
      for (let i = host.style.length - 1; i >= 0; i--) {
        const p = host.style[i];
        if (p.startsWith('--') && !vars.has(p)) host.style.removeProperty(p);
      }
      const live = cs || getComputedStyle(this);
      vars.forEach(p => {
        const v = live.getPropertyValue(p);
        if (v) host.style.setProperty(p, v.trim());else host.style.removeProperty(p);
      });
    }
    disconnectedCallback() {
      window.removeEventListener('keydown', this._onKey);
      window.removeEventListener('resize', this._onResize);
      window.removeEventListener('mousemove', this._onMouseMove);
      window.removeEventListener('message', this._onMessage);
      window.removeEventListener('click', this._onDocClick, true);
      if (this._hideTimer) clearTimeout(this._hideTimer);
      if (this._mouseIdleTimer) clearTimeout(this._mouseIdleTimer);
      if (this._liveTimer) clearTimeout(this._liveTimer);
      if (this._tweakTimer) clearTimeout(this._tweakTimer);
      if (this._railAnimTimer) clearTimeout(this._railAnimTimer);
      if (this._scaleRaf) cancelAnimationFrame(this._scaleRaf);
      if (this._liveObserver) this._liveObserver.disconnect();
      if (this._railObserver) this._railObserver.disconnect();
      if (this._onTweakChange) window.removeEventListener('tweakchange', this._onTweakChange);
    }
    attributeChangedCallback() {
      if (this._canvas) {
        this._canvas.style.width = this.designWidth + 'px';
        this._canvas.style.height = this.designHeight + 'px';
        this._canvas.style.setProperty('--deck-design-w', this.designWidth + 'px');
        this._canvas.style.setProperty('--deck-design-h', this.designHeight + 'px');
        if (this._rail) {
          this._rail.style.setProperty('--deck-aspect', this.designWidth + '/' + this.designHeight);
        }
        this._fit();
        this._scaleThumbs();
        this._syncPrintPageRule();
      }
    }
    _render() {
      const style = document.createElement('style');
      style.textContent = stylesheet;
      const stage = document.createElement('div');
      stage.className = 'stage';
      const canvas = document.createElement('div');
      canvas.className = 'canvas';
      canvas.style.width = this.designWidth + 'px';
      canvas.style.height = this.designHeight + 'px';
      canvas.style.setProperty('--deck-design-w', this.designWidth + 'px');
      canvas.style.setProperty('--deck-design-h', this.designHeight + 'px');
      const slot = document.createElement('slot');
      slot.addEventListener('slotchange', this._onSlotChange);
      canvas.appendChild(slot);
      stage.appendChild(canvas);

      // Tap zones (mobile): left third = back, right third = forward.
      const tapzones = document.createElement('div');
      tapzones.className = 'tapzones export-hidden';
      tapzones.setAttribute('aria-hidden', 'true');
      tapzones.setAttribute('data-noncommentable', '');
      const tzBack = document.createElement('div');
      tzBack.className = 'tapzone tapzone--back';
      const tzMid = document.createElement('div');
      tzMid.className = 'tapzone tapzone--mid';
      tzMid.style.pointerEvents = 'none';
      const tzFwd = document.createElement('div');
      tzFwd.className = 'tapzone tapzone--fwd';
      tzBack.addEventListener('click', this._onTapBack);
      tzFwd.addEventListener('click', this._onTapForward);
      tapzones.append(tzBack, tzMid, tzFwd);

      // Overlay: compact, solid black, with clickable controls.
      const overlay = document.createElement('div');
      overlay.className = 'overlay export-hidden';
      overlay.setAttribute('role', 'toolbar');
      overlay.setAttribute('aria-label', 'Deck controls');
      overlay.setAttribute('data-noncommentable', '');
      overlay.innerHTML = `
        <button class="btn prev" type="button" aria-label="Previous slide" title="Previous (←)">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3L5 8l5 5"/></svg>
        </button>
        <span class="count" aria-live="polite"><span class="current">1</span><span class="sep">/</span><span class="total">1</span></span>
        <button class="btn next" type="button" aria-label="Next slide" title="Next (→)">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3l5 5-5 5"/></svg>
        </button>
        <span class="divider"></span>
        <button class="btn reset" type="button" aria-label="Reset to first slide" title="Reset (R)">Reset<span class="kbd">R</span></button>
      `;
      overlay.querySelector('.prev').addEventListener('click', () => this._advance(-1, 'click'));
      overlay.querySelector('.next').addEventListener('click', () => this._advance(1, 'click'));
      overlay.querySelector('.reset').addEventListener('click', () => this._go(0, 'click'));

      // Thumbnail rail + context menu. Thumbnails are populated in
      // _renderRail() after _collectSlides().
      const rail = document.createElement('div');
      rail.className = 'rail export-hidden';
      rail.setAttribute('data-noncommentable', '');
      rail.style.setProperty('--deck-aspect', this.designWidth + '/' + this.designHeight);
      // Edge auto-scroll while dragging a thumb near the rail's top/bottom
      // so off-screen drop targets are reachable. Native dragover fires
      // continuously while the pointer is stationary, so a per-event nudge
      // (ramped by edge proximity) is enough — no rAF loop needed.
      rail.addEventListener('dragover', e => {
        if (this._dragFrom == null) return;
        const r = rail.getBoundingClientRect();
        const EDGE = 40;
        const dt = e.clientY - r.top;
        const db = r.bottom - e.clientY;
        if (dt < EDGE) rail.scrollTop -= Math.ceil((EDGE - dt) / 3);else if (db < EDGE) rail.scrollTop += Math.ceil((EDGE - db) / 3);
      });
      const menu = document.createElement('div');
      menu.className = 'ctxmenu export-hidden';
      menu.setAttribute('data-noncommentable', '');
      menu.innerHTML = `
        <button type="button" data-act="skip">Skip slide</button>
        <button type="button" data-act="up">Move up</button>
        <button type="button" data-act="down">Move down</button>
        <hr>
        <button type="button" data-act="delete">Delete slide</button>
      `;
      menu.addEventListener('click', e => {
        const act = e.target && e.target.getAttribute && e.target.getAttribute('data-act');
        if (!act) return;
        const i = this._menuIndex;
        this._closeMenu();
        if (act === 'skip') this._toggleSkip(i);else if (act === 'up') this._moveSlide(i, i - 1);else if (act === 'down') this._moveSlide(i, i + 1);else if (act === 'delete') this._openConfirm(i);
      });
      menu.addEventListener('contextmenu', e => e.preventDefault());

      // Rail resize handle — drag to set --deck-rail-w, persisted to
      // localStorage so the width survives reloads.
      const resize = document.createElement('div');
      resize.className = 'rail-resize export-hidden';
      resize.setAttribute('data-noncommentable', '');
      resize.addEventListener('pointerdown', e => {
        e.preventDefault();
        resize.setPointerCapture(e.pointerId);
        resize.setAttribute('data-dragging', '');
        const move = ev => this._setRailWidth(ev.clientX);
        const up = () => {
          resize.removeEventListener('pointermove', move);
          resize.removeEventListener('pointerup', up);
          resize.removeEventListener('pointercancel', up);
          resize.removeAttribute('data-dragging');
          try {
            localStorage.setItem('deck-stage.railWidth', String(this._railPx));
          } catch (err) {}
        };
        resize.addEventListener('pointermove', move);
        resize.addEventListener('pointerup', up);
        resize.addEventListener('pointercancel', up);
      });

      // Delete-confirm dialog — mirrors the SPA's ConfirmDialog layout.
      const confirm = document.createElement('div');
      confirm.className = 'confirm-backdrop export-hidden';
      confirm.setAttribute('data-noncommentable', '');
      confirm.innerHTML = `
        <div class="confirm" role="dialog" aria-modal="true">
          <div class="body">
            <div class="title">Delete slide?</div>
            <div class="msg">This slide will be removed from the deck.</div>
          </div>
          <div class="footer">
            <button type="button" class="cancel">Cancel</button>
            <button type="button" class="danger">Delete</button>
          </div>
        </div>
      `;
      confirm.addEventListener('click', e => {
        if (e.target === confirm) this._closeConfirm();
      });
      confirm.querySelector('.cancel').addEventListener('click', () => this._closeConfirm());
      confirm.querySelector('.danger').addEventListener('click', () => {
        const i = this._confirmIndex;
        this._closeConfirm();
        this._deleteSlide(i);
      });
      this._root.append(style, rail, resize, stage, tapzones, overlay, menu, confirm);
      this._canvas = canvas;
      this._slot = slot;
      this._overlay = overlay;
      this._tapzones = tapzones;
      this._rail = rail;
      this._resize = resize;
      this._menu = menu;
      this._confirm = confirm;
      this._countEl = overlay.querySelector('.current');
      this._totalEl = overlay.querySelector('.total');

      // Restore persisted rail width.
      let rw = 188;
      try {
        const s = localStorage.getItem('deck-stage.railWidth');
        if (s) rw = parseInt(s, 10) || rw;
      } catch (err) {}
      this._setRailWidth(rw);
      this._syncRailHidden();
    }
    _setRailWidth(px) {
      const w = Math.max(120, Math.min(360, Math.round(px)));
      this._railPx = w;
      this.style.setProperty('--deck-rail-w', w + 'px');
      this._fit();
      // _scaleThumbs forces a sync layout (frame.offsetWidth) then writes
      // N transforms. During a resize drag this runs per-pointermove;
      // coalesce to one per frame.
      if (!this._scaleRaf) {
        this._scaleRaf = requestAnimationFrame(() => {
          this._scaleRaf = null;
          this._scaleThumbs();
        });
      }
    }

    /** @page must live in the document stylesheet — it's a no-op inside
     *  shadow DOM. Inject/update a single <head> style tag so the print
     *  sheet matches the design size and Save-as-PDF yields one slide per
     *  page with no margins. */
    _syncPrintPageRule() {
      const id = 'deck-stage-print-page';
      let tag = document.getElementById(id);
      if (!tag) {
        tag = document.createElement('style');
        tag.id = id;
        document.head.appendChild(tag);
      }
      tag.textContent = '@page { size: ' + this.designWidth + 'px ' + this.designHeight + 'px; margin: 0; } ' + '@media print { html, body { margin: 0 !important; padding: 0 !important; background: none !important; overflow: visible !important; height: auto !important; } ' + '* { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }';
    }
    _onSlotChange() {
      // Rail mutations (delete/move) already reconcile synchronously and
      // emit slidechange with reason 'api'; skip the async slotchange that
      // would otherwise re-broadcast with reason 'init'.
      if (this._squelchSlotChange) {
        this._squelchSlotChange = false;
        return;
      }
      this._collectSlides();
      this._restoreIndex();
      this._applyIndex({
        showOverlay: false,
        broadcast: true,
        reason: 'init'
      });
      this._fit();
    }
    _collectSlides() {
      const assigned = this._slot.assignedElements({
        flatten: true
      });
      this._slides = assigned.filter(el => {
        // Skip template/style/script nodes even if someone slots them.
        const tag = el.tagName;
        return tag !== 'TEMPLATE' && tag !== 'SCRIPT' && tag !== 'STYLE';
      });
      this._slideSet = new Set(this._slides);
      this._slides.forEach((slide, i) => {
        const n = i + 1;
        slide.setAttribute('data-screen-label', `${pad2(n)} ${getSlideLabel(slide)}`);

        // Validation attribute for comment flow / auto-checks.
        if (!slide.hasAttribute('data-om-validate')) {
          slide.setAttribute('data-om-validate', VALIDATE_ATTR);
        }
        slide.setAttribute('data-deck-slide', String(i));
      });
      if (this._totalEl) this._totalEl.textContent = String(this._slides.length || 1);
      if (this._index >= this._slides.length) this._index = Math.max(0, this._slides.length - 1);
      this._markLastVisible();
      this._renderRail();
    }

    /** Tag the last non-skipped slide so print CSS can drop its
     *  break-after (see the @media print comment above — :last-child
     *  alone matches a hidden skipped slide). */
    _markLastVisible() {
      let last = null;
      this._slides.forEach(s => {
        s.removeAttribute('data-deck-last-visible');
        if (!s.hasAttribute('data-deck-skip')) last = s;
      });
      if (last) last.setAttribute('data-deck-last-visible', '');
    }
    _loadNotes() {
      const tag = document.getElementById('speaker-notes');
      if (!tag) {
        this._notes = [];
        return;
      }
      try {
        const parsed = JSON.parse(tag.textContent || '[]');
        if (Array.isArray(parsed)) this._notes = parsed;
      } catch (e) {
        console.warn('[deck-stage] Failed to parse #speaker-notes JSON:', e);
        this._notes = [];
      }
    }
    _restoreIndex() {
      // The host's ?slide= param is delivered as a #<int> hash (1-indexed) on
      // the iframe src. No hash → slide 1; the deck itself keeps no position
      // state across loads.
      const h = (location.hash || '').match(/^#(\d+)$/);
      if (h) {
        const n = parseInt(h[1], 10) - 1;
        if (n >= 0 && n < this._slides.length) this._index = n;
      }
    }
    _applyIndex({
      showOverlay = true,
      broadcast = true,
      reason = 'init'
    } = {}) {
      if (!this._slides.length) return;
      const prev = this._prevIndex == null ? -1 : this._prevIndex;
      const curr = this._index;
      // Keep the iframe's own hash in sync so an in-iframe location.reload()
      // (reload banner path in viewer-handle.ts) lands on the current slide,
      // not the stale deep-link hash from initial load.
      try {
        history.replaceState(null, '', '#' + (curr + 1));
      } catch (e) {}
      this._slides.forEach((s, i) => {
        if (i === curr) s.setAttribute('data-deck-active', '');else s.removeAttribute('data-deck-active');
      });
      if (this._countEl) this._countEl.textContent = String(curr + 1);
      // Follow-scroll on every navigation (init deep-link, keyboard, click,
      // tap, external goTo) — the only time we *don't* want the rail to
      // track current is after a rail-internal mutation, where _renderRail
      // has already restored the user's scroll position and yanking back to
      // current would undo it.
      this._syncRail(reason !== 'mutation');
      if (broadcast) {
        // (1) Legacy: host-window postMessage for speaker-notes renderers.
        try {
          window.postMessage({
            slideIndexChanged: curr,
            deckTotal: this._slides.length,
            deckSkipped: this._skippedIndices()
          }, '*');
        } catch (e) {}

        // (2) In-page CustomEvent on the <deck-stage> element itself.
        //     Bubbles and composes out of shadow DOM so slide code can listen:
        //       document.querySelector('deck-stage').addEventListener('slidechange', e => {
        //         e.detail.index, e.detail.previousIndex, e.detail.total, e.detail.slide, e.detail.reason
        //       });
        const detail = {
          index: curr,
          previousIndex: prev,
          total: this._slides.length,
          slide: this._slides[curr] || null,
          previousSlide: prev >= 0 ? this._slides[prev] || null : null,
          reason: reason // 'init' | 'keyboard' | 'click' | 'tap' | 'api'
        };
        this.dispatchEvent(new CustomEvent('slidechange', {
          detail,
          bubbles: true,
          composed: true
        }));
      }
      this._prevIndex = curr;
      if (showOverlay) this._flashOverlay();
    }
    _flashOverlay() {
      // Host posts __omelette_presenting while in fullscreen/tab presentation
      // mode — suppress the nav footer entirely (both hover and slide-change
      // flash) so the audience sees clean slides.
      if (!this._overlay || this._presenting) return;
      this._overlay.setAttribute('data-visible', '');
      if (this._hideTimer) clearTimeout(this._hideTimer);
      this._hideTimer = setTimeout(() => {
        this._overlay.removeAttribute('data-visible');
      }, OVERLAY_HIDE_MS);
    }
    _railWidth() {
      // State-based, no offsetWidth: the first _fit() can run before the
      // rail has had layout on some load paths, and a 0 there paints the
      // slide full-width for one frame before the post-slotchange _fit()
      // corrects it.
      if (!this._railEnabled || !this._railVisible || this.hasAttribute('no-rail') || this.hasAttribute('noscale') || this._presenting || this._previewMode) return 0;
      return this._railPx || 0;
    }
    _fit() {
      if (!this._canvas) return;
      const stage = this._canvas.parentElement;
      // PPTX export sets noscale so the DOM capture sees authored-size
      // geometry — the scaled canvas is in shadow DOM, so the exporter's
      // resetTransformSelector can't reach .canvas.style.transform directly.
      if (this.hasAttribute('noscale')) {
        this._canvas.style.transform = 'none';
        if (stage) stage.style.left = '0';
        if (this._overlay) this._overlay.style.marginLeft = '0';
        if (this._tapzones) this._tapzones.style.left = '0';
        return;
      }
      const rw = this._railWidth();
      if (stage) stage.style.left = rw + 'px';
      // Overlay is centred on the viewport via left:50% + translate(-50%);
      // marginLeft shifts the centre by rw/2 so it lands in the middle of
      // the [rw, innerWidth] stage region. Tapzones just inset from rw.
      if (this._overlay) this._overlay.style.marginLeft = rw / 2 + 'px';
      if (this._tapzones) this._tapzones.style.left = rw + 'px';
      const vw = window.innerWidth - rw;
      const vh = window.innerHeight;
      const s = Math.min(vw / this.designWidth, vh / this.designHeight);
      this._canvas.style.transform = `scale(${s})`;
    }
    _onResize() {
      this._fit();
    }
    _onMouseMove() {
      // Keep overlay visible while mouse moves; hide after idle.
      this._flashOverlay();
    }
    _onMessage(e) {
      const d = e.data;
      if (d && typeof d.__omelette_presenting === 'boolean') {
        this._presenting = d.__omelette_presenting;
        if (this._presenting && this._overlay) {
          this._overlay.removeAttribute('data-visible');
          if (this._hideTimer) clearTimeout(this._hideTimer);
        }
        this._syncRailHidden();
        this._closeMenu();
        this._closeConfirm();
        this._fit();
        this._scaleThumbs();
      }
      // Host's Preview segment (ViewerMode='none'): the rail's drag-reorder /
      // right-click skip-delete affordances are editing chrome, so hide it
      // while the user is just looking at the deck. Same hard-hide path as
      // presenting; independent of the user's _railVisible preference so
      // returning to Edit restores whatever they had.
      if (d && typeof d.__omelette_preview_mode === 'boolean') {
        if (d.__omelette_preview_mode === this._previewMode) return;
        this._previewMode = d.__omelette_preview_mode;
        this._syncRailHidden();
        this._closeMenu();
        this._closeConfirm();
        this._fit();
        this._scaleThumbs();
      }
      // Per-viewer show/hide, driven by the TweaksPanel's auto-injected
      // "Thumbnail rail" toggle (or any author script). Independent of
      // whether the Tweaks panel itself is open — closing the panel
      // doesn't change rail visibility. Persists alongside rail width.
      if (d && d.type === '__deck_rail_visible' && typeof d.on === 'boolean') {
        if (d.on === this._railVisible) return;
        this._railVisible = d.on;
        try {
          localStorage.setItem('deck-stage.railVisible', d.on ? '1' : '0');
        } catch (e) {}
        // Arm the transition, commit it, then flip state — otherwise the
        // browser coalesces both writes and nothing animates on show.
        this.setAttribute('data-rail-anim', '');
        void (this._rail && this._rail.offsetHeight);
        this._syncRailHidden();
        this._fit();
        this._scaleThumbs();
        clearTimeout(this._railAnimTimer);
        this._railAnimTimer = setTimeout(() => this.removeAttribute('data-rail-anim'), 220);
      }
      if (d && d.type === '__omelette_rail_enabled') this._enableRail();
    }
    _syncRailHidden() {
      if (!this._rail) return;
      // data-presenting is the hard hide (display:none) for flag-off,
      // presentation mode, and the host's Preview segment — instant, no
      // transition. data-user-hidden is the soft hide (translateX(-100%))
      // for the viewer's rail toggle, so show/hide slides under
      // :host([data-rail-anim]).
      const hard = !this._railEnabled || this._presenting || this._previewMode;
      if (hard) this._rail.setAttribute('data-presenting', '');else this._rail.removeAttribute('data-presenting');
      if (!this._railVisible) this._rail.setAttribute('data-user-hidden', '');else this._rail.removeAttribute('data-user-hidden');
      // translateX hide leaves thumbs (tabIndex=0) in the tab order —
      // inert keeps them unfocusable while the rail is off-screen.
      this._rail.inert = hard || !this._railVisible;
    }
    _onTapBack(e) {
      e.preventDefault();
      this._advance(-1, 'tap');
    }
    _onTapForward(e) {
      e.preventDefault();
      this._advance(1, 'tap');
    }
    _onKey(e) {
      // Ignore when the user is typing.
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      // Confirm dialog swallows nav keys while open; Escape cancels. Enter
      // is left to the focused button's native activation so Tab→Cancel
      // →Enter activates Cancel, not the window-level confirm path.
      if (this._confirm && this._confirm.hasAttribute('data-open')) {
        if (e.key === 'Escape') {
          this._closeConfirm();
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Escape' && this._menu && this._menu.hasAttribute('data-open')) {
        this._closeMenu();
        e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key;
      let handled = true;
      if (key === 'ArrowRight' || key === 'PageDown' || key === ' ' || key === 'Spacebar') {
        this._advance(1, 'keyboard');
      } else if (key === 'ArrowLeft' || key === 'PageUp') {
        this._advance(-1, 'keyboard');
      } else if (key === 'Home') {
        this._go(0, 'keyboard');
      } else if (key === 'End') {
        this._go(this._slides.length - 1, 'keyboard');
      } else if (key === 'r' || key === 'R') {
        this._go(0, 'keyboard');
      } else if (/^[0-9]$/.test(key)) {
        // 1..9 jump to that slide; 0 jumps to 10.
        const n = key === '0' ? 9 : parseInt(key, 10) - 1;
        if (n < this._slides.length) this._go(n, 'keyboard');
      } else {
        handled = false;
      }
      if (handled) {
        e.preventDefault();
        this._flashOverlay();
      }
    }
    _go(i, reason = 'api') {
      if (!this._slides.length) return;
      const clamped = Math.max(0, Math.min(this._slides.length - 1, i));
      if (clamped === this._index) {
        this._flashOverlay();
        return;
      }
      this._index = clamped;
      this._applyIndex({
        showOverlay: true,
        broadcast: true,
        reason
      });
    }

    /** Step forward/back skipping any slide marked data-deck-skip. Falls
     *  back to _go's clamp-at-ends behaviour (flash overlay) when there's
     *  nothing further in that direction. */
    _advance(dir, reason) {
      if (!this._slides.length) return;
      let i = this._index + dir;
      while (i >= 0 && i < this._slides.length && this._slides[i].hasAttribute('data-deck-skip')) {
        i += dir;
      }
      if (i < 0 || i >= this._slides.length) {
        this._flashOverlay();
        return;
      }
      this._go(i, reason);
    }

    // ── Thumbnail rail ────────────────────────────────────────────────────
    //
    // Thumbs are keyed by slide element and reused across _renderRail()
    // calls, so a reorder/delete is an O(changed) DOM shuffle instead of an
    // O(N) teardown-and-re-clone. Each thumb starts as a lightweight shell
    // (num + empty frame); the clone is materialized lazily by an
    // IntersectionObserver when the frame scrolls into (or near) view, so
    // only visible-ish slides pay the clone + image-decode cost.

    _renderRail() {
      if (!this._rail || !this._railEnabled) {
        this._thumbs = [];
        return;
      }
      // FLIP: record each *materialized* thumb's top before the reconcile.
      // Off-screen (non-materialized) thumbs don't need the animation and
      // skipping their getBoundingClientRect saves a forced layout per
      // off-screen thumb on large decks.
      const prevTops = new Map();
      (this._thumbs || []).forEach(({
        thumb,
        slide,
        host
      }) => {
        if (host) prevTops.set(slide, thumb.getBoundingClientRect().top);
      });
      const st = this._rail.scrollTop;

      // Reconcile: reuse thumbs that already exist for a slide, create
      // shells for new slides, drop thumbs for removed slides.
      const bySlide = new Map();
      (this._thumbs || []).forEach(t => bySlide.set(t.slide, t));
      const next = [];
      this._slides.forEach(slide => {
        let t = bySlide.get(slide);
        if (t) bySlide.delete(slide);else t = this._makeThumb(slide);
        next.push(t);
      });
      // Orphans — slides removed since last render.
      bySlide.forEach(t => {
        if (this._railObserver) this._railObserver.unobserve(t.frame);
        t.thumb.remove();
      });
      // Put thumbs into document order to match _slides. insertBefore on
      // an already-correctly-placed node is a no-op, so this is cheap
      // when nothing moved.
      next.forEach((t, i) => {
        const want = t.thumb;
        const at = this._rail.children[i];
        if (at !== want) this._rail.insertBefore(want, at || null);
        t.i = i;
        t.num.textContent = String(i + 1);
        if (t.slide.hasAttribute('data-deck-skip')) t.thumb.setAttribute('data-skip', '');else t.thumb.removeAttribute('data-skip');
      });
      this._thumbs = next;
      this._rail.scrollTop = st;
      if (prevTops.size) {
        const moved = [];
        this._thumbs.forEach(({
          thumb,
          slide
        }) => {
          const old = prevTops.get(slide);
          if (old == null) return;
          const dy = old - thumb.getBoundingClientRect().top;
          if (Math.abs(dy) < 1) return;
          thumb.style.transition = 'none';
          thumb.style.transform = `translateY(${dy}px)`;
          moved.push(thumb);
        });
        if (moved.length) {
          // Commit the inverted positions before flipping the transition
          // on — otherwise the browser coalesces both style writes and
          // nothing animates.
          void this._rail.offsetHeight;
          moved.forEach(t => {
            t.style.transition = 'transform 180ms cubic-bezier(.2,.7,.3,1)';
            t.style.transform = '';
          });
          setTimeout(() => moved.forEach(t => {
            t.style.transition = '';
          }), 220);
        }
      }
      requestAnimationFrame(() => this._scaleThumbs());
      this._syncRail(false);
    }

    /** Create a lightweight thumb shell for one slide. The clone is
     *  materialized later by the IntersectionObserver. Event handlers
     *  look up the thumb's *current* index (via _thumbs.indexOf) so the
     *  same element can be reused across reorders. */
    _makeThumb(slide) {
      const thumb = document.createElement('div');
      thumb.className = 'thumb';
      thumb.tabIndex = 0;
      const num = document.createElement('div');
      num.className = 'num';
      const frame = document.createElement('div');
      frame.className = 'frame';
      thumb.append(num, frame);
      const entry = {
        thumb,
        num,
        frame,
        slide,
        clone: null,
        host: null,
        i: -1
      };
      // entry.i is refreshed on every _renderRail reconcile pass, so
      // handlers read the thumb's current position without an O(N) scan.
      const idx = () => entry.i;
      thumb.addEventListener('click', () => this._go(idx(), 'click'));
      // ↑/↓ step through the rail when a thumb has focus. _go clamps at the
      // ends and _applyIndex→_syncRail scrolls the new current thumb into
      // view; we move focus to it (preventScroll — _syncRail already
      // scrolled) so a held key walks the whole list. stopPropagation keeps
      // this out of the window-level _onKey nav handler.
      thumb.addEventListener('keydown', e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        this._go(idx() + (e.key === 'ArrowDown' ? 1 : -1), 'keyboard');
        const cur = this._thumbs && this._thumbs[this._index];
        if (cur) cur.thumb.focus({
          preventScroll: true
        });
      });
      thumb.addEventListener('contextmenu', e => {
        e.preventDefault();
        this._openMenu(idx(), e.clientX, e.clientY);
      });
      thumb.draggable = true;
      thumb.addEventListener('dragstart', e => {
        this._dragFrom = idx();
        thumb.setAttribute('data-dragging', '');
        e.dataTransfer.effectAllowed = 'move';
        try {
          e.dataTransfer.setData('text/plain', String(this._dragFrom));
        } catch (err) {}
      });
      thumb.addEventListener('dragend', () => {
        thumb.removeAttribute('data-dragging');
        this._clearDrop();
        this._dragFrom = null;
      });
      thumb.addEventListener('dragover', e => {
        if (this._dragFrom == null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const r = thumb.getBoundingClientRect();
        this._setDrop(idx(), e.clientY < r.top + r.height / 2 ? 'before' : 'after');
      });
      thumb.addEventListener('drop', e => {
        if (this._dragFrom == null) return;
        e.preventDefault();
        const i = idx();
        const r = thumb.getBoundingClientRect();
        let to = e.clientY >= r.top + r.height / 2 ? i + 1 : i;
        if (this._dragFrom < to) to--;
        const from = this._dragFrom;
        this._clearDrop();
        this._dragFrom = null;
        if (to !== from) this._moveSlide(from, to);
      });
      if (this._railObserver) this._railObserver.observe(frame);
      frame.__deckThumb = entry;
      return entry;
    }

    /** Lazily build the clone for a thumb that has scrolled into view. */
    _materialize(entry) {
      if (entry.host) return;
      const dw = this.designWidth,
        dh = this.designHeight;
      let clone = entry.slide.cloneNode(true);
      clone.removeAttribute('id');
      clone.removeAttribute('data-deck-active');
      clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
      // Neuter heavy media; replace <video> with its poster so the box
      // keeps a visual. <iframe>/<audio> become empty placeholders.
      clone.querySelectorAll('iframe, audio, object, embed').forEach(el => {
        el.removeAttribute('src');
        el.removeAttribute('srcdoc');
        el.removeAttribute('data');
        el.innerHTML = '';
      });
      clone.querySelectorAll('video').forEach(el => {
        if (!el.poster) {
          el.removeAttribute('src');
          el.innerHTML = '';
          return;
        }
        const img = document.createElement('img');
        img.src = el.poster;
        img.alt = '';
        img.style.cssText = el.style.cssText + ';object-fit:cover;width:100%;height:100%;';
        img.className = el.className;
        el.replaceWith(img);
      });
      // Images: defer decode and let the browser pick the smallest
      // srcset candidate for the ~140px thumb. Same-URL clones reuse the
      // slide's decoded bitmap (URL-keyed cache), so the remaining cost
      // is paint/composite — lazy+async keeps that off the main thread.
      clone.querySelectorAll('img').forEach(el => {
        el.loading = 'lazy';
        el.decoding = 'async';
        if (el.srcset) el.sizes = (this._railPx || 188) + 'px';
      });
      // Custom elements inside the slide would have their
      // connectedCallback fire when the clone is appended. Replace them
      // with inert boxes so a component-heavy deck doesn't run N copies
      // of each component's mount logic in the rail. Children are
      // preserved so layout-wrapper elements (<my-column><h2>…</h2>)
      // still show their authored content; the querySelectorAll NodeList
      // is static, so nested custom elements in the moved subtree are
      // still visited on later iterations.
      const neuter = el => {
        const box = document.createElement('div');
        box.style.cssText = (el.getAttribute('style') || '') + ';background:rgba(0,0,0,0.06);border:1px dashed rgba(0,0,0,0.15);';
        box.className = el.className;
        // Preserve theming/i18n hooks so [data-*] / :lang() / [dir]
        // descendant selectors still match the neutered root.
        for (const a of el.attributes) {
          const n = a.name;
          if (n.startsWith('data-') || n.startsWith('aria-') || n === 'lang' || n === 'dir' || n === 'role' || n === 'title') {
            box.setAttribute(n, a.value);
          }
        }
        while (el.firstChild) box.appendChild(el.firstChild);
        return box;
      };
      // querySelectorAll('*') returns descendants only — a custom-element
      // slide root (<my-slide>…</my-slide>) would slip through and upgrade
      // on append. Swap the root first.
      if (clone.tagName.includes('-')) clone = neuter(clone);
      clone.querySelectorAll('*').forEach(el => {
        if (el.tagName.includes('-')) el.replaceWith(neuter(el));
      });
      clone.style.cssText += ';position:absolute;top:0;left:0;transform-origin:0 0;' + 'pointer-events:none;width:' + dw + 'px;height:' + dh + 'px;' + 'box-sizing:border-box;overflow:hidden;visibility:visible;opacity:1;';
      const host = document.createElement('div');
      host.style.cssText = 'position:absolute;inset:0;';
      this._syncThumbHostAttrs(host);
      const sr = host.attachShadow({
        mode: 'open'
      });
      if (this._adoptedSheet) sr.adoptedStyleSheets = [this._adoptedSheet];else {
        const st = document.createElement('style');
        st.textContent = this._authorCss || '';
        sr.appendChild(st);
      }
      sr.appendChild(clone);
      entry.frame.appendChild(host);
      entry.host = host;
      entry.clone = clone;
      if (this._thumbScale) clone.style.transform = 'scale(' + this._thumbScale + ')';
      // Once materialized the IO callback is a no-op early-return —
      // unobserve so scroll doesn't keep firing it.
      if (this._railObserver) this._railObserver.unobserve(entry.frame);
    }

    /** Re-clone a single thumb (live-update path). No-op if the thumb
     *  hasn't been materialized yet — it'll pick up current content when
     *  it scrolls into view. */
    _refreshThumb(slide) {
      const entry = (this._thumbs || []).find(t => t.slide === slide);
      if (!entry || !entry.host) return;
      entry.host.remove();
      entry.host = entry.clone = null;
      this._materialize(entry);
    }
    _scaleThumbs() {
      if (!this._thumbs || !this._thumbs.length) return;
      // Every frame is the same width; if it reads 0 the rail is
      // display:none (noscale / no-rail / presenting / print) — leave the
      // clones as-is and re-run when the rail is revealed.
      const fw = this._thumbs[0].frame.offsetWidth;
      if (!fw) return;
      this._thumbScale = fw / this.designWidth;
      this._thumbs.forEach(({
        clone
      }) => {
        if (clone) clone.style.transform = 'scale(' + this._thumbScale + ')';
      });
    }
    _setDrop(i, where) {
      // dragover fires at pointer-event rate; touch only the previous
      // and new target rather than sweeping all N thumbs.
      const t = this._thumbs && this._thumbs[i];
      if (this._dropOn && this._dropOn !== t) {
        this._dropOn.thumb.removeAttribute('data-drop');
      }
      if (t) t.thumb.setAttribute('data-drop', where);
      this._dropOn = t || null;
    }
    _clearDrop() {
      if (this._dropOn) this._dropOn.thumb.removeAttribute('data-drop');
      this._dropOn = null;
    }
    _syncRail(follow) {
      if (!this._thumbs) return;
      this._thumbs.forEach(({
        thumb
      }, i) => {
        if (i === this._index) {
          thumb.setAttribute('data-current', '');
          if (follow && typeof thumb.scrollIntoView === 'function') {
            thumb.scrollIntoView({
              block: 'nearest'
            });
          }
        } else {
          thumb.removeAttribute('data-current');
        }
      });
    }
    _openMenu(i, x, y) {
      if (!this._menu) return;
      this._menuIndex = i;
      const slide = this._slides[i];
      const skip = slide && slide.hasAttribute('data-deck-skip');
      this._menu.querySelector('[data-act="skip"]').textContent = skip ? 'Unskip slide' : 'Skip slide';
      this._menu.querySelector('[data-act="up"]').disabled = i <= 0;
      this._menu.querySelector('[data-act="down"]').disabled = i >= this._slides.length - 1;
      this._menu.querySelector('[data-act="delete"]').disabled = this._slides.length <= 1;
      // Place, then clamp to viewport after it's measurable.
      this._menu.style.left = x + 'px';
      this._menu.style.top = y + 'px';
      this._menu.setAttribute('data-open', '');
      const r = this._menu.getBoundingClientRect();
      const nx = Math.min(x, window.innerWidth - r.width - 4);
      const ny = Math.min(y, window.innerHeight - r.height - 4);
      this._menu.style.left = Math.max(4, nx) + 'px';
      this._menu.style.top = Math.max(4, ny) + 'px';
    }
    _closeMenu() {
      if (this._menu) this._menu.removeAttribute('data-open');
      this._menuIndex = -1;
    }
    _openConfirm(i) {
      if (!this._confirm) return;
      this._confirmIndex = i;
      this._confirm.querySelector('.title').textContent = 'Delete slide ' + (i + 1) + '?';
      this._confirm.setAttribute('data-open', '');
      const btn = this._confirm.querySelector('.danger');
      if (btn && btn.focus) btn.focus();
    }
    _closeConfirm() {
      if (this._confirm) this._confirm.removeAttribute('data-open');
      this._confirmIndex = -1;
    }
    _emitDeckChange(detail) {
      this.dispatchEvent(new CustomEvent('deckchange', {
        detail,
        bubbles: true,
        composed: true
      }));
    }
    _deleteSlide(i) {
      const slide = this._slides[i];
      if (!slide || this._slides.length <= 1) return;
      const wasCurrent = i === this._index;
      if (i < this._index || wasCurrent && i === this._slides.length - 1) this._index--;
      this._squelchSlotChange = true;
      slide.remove();
      this._emitDeckChange({
        action: 'delete',
        from: i,
        slide
      });
      this._collectSlides();
      this._applyIndex({
        showOverlay: true,
        broadcast: true,
        reason: 'mutation'
      });
    }
    _toggleSkip(i) {
      const slide = this._slides[i];
      if (!slide) return;
      const on = !slide.hasAttribute('data-deck-skip');
      if (on) slide.setAttribute('data-deck-skip', '');else slide.removeAttribute('data-deck-skip');
      if (this._thumbs && this._thumbs[i]) {
        if (on) this._thumbs[i].thumb.setAttribute('data-skip', '');else this._thumbs[i].thumb.removeAttribute('data-skip');
      }
      this._markLastVisible();
      this._emitDeckChange({
        action: on ? 'skip' : 'unskip',
        from: i,
        slide
      });
      // Re-broadcast so the presenter popup's prev/next thumbnails re-pick
      // the nearest non-skipped slide without waiting for a nav event.
      try {
        window.postMessage({
          slideIndexChanged: this._index,
          deckTotal: this._slides.length,
          deckSkipped: this._skippedIndices()
        }, '*');
      } catch (e) {}
    }
    _skippedIndices() {
      const out = [];
      for (let i = 0; i < this._slides.length; i++) {
        if (this._slides[i].hasAttribute('data-deck-skip')) out.push(i);
      }
      return out;
    }
    _moveSlide(i, j) {
      if (j < 0 || j >= this._slides.length || j === i) return;
      const slide = this._slides[i];
      const ref = j < i ? this._slides[j] : this._slides[j].nextSibling;
      // Track the active slide across the reorder so the same content
      // stays on screen.
      const cur = this._index;
      if (cur === i) this._index = j;else if (i < cur && j >= cur) this._index = cur - 1;else if (i > cur && j <= cur) this._index = cur + 1;
      this._squelchSlotChange = true;
      this.insertBefore(slide, ref);
      this._emitDeckChange({
        action: 'move',
        from: i,
        to: j,
        slide
      });
      this._collectSlides();
      this._applyIndex({
        showOverlay: false,
        broadcast: true,
        reason: 'mutation'
      });
    }

    // Public API ------------------------------------------------------------

    /** Current slide index (0-based). */
    get index() {
      return this._index;
    }
    /** Total slide count. */
    get length() {
      return this._slides.length;
    }
    /** Programmatically navigate. */
    goTo(i) {
      this._go(i, 'api');
    }
    next() {
      this._advance(1, 'api');
    }
    prev() {
      this._advance(-1, 'api');
    }
    reset() {
      this._go(0, 'api');
    }
  }
  if (!customElements.get('deck-stage')) {
    customElements.define('deck-stage', DeckStage);
  }
})();
})(); } catch (e) { __ds_ns.__errors.push({ path: "slides/deck-stage.js", error: String((e && e.message) || e) }); }

// ui_kits/dashboard/chrome.jsx
try { (() => {
/* global React */
const {
  useState: useStateDash,
  useEffect: useEffectDash
} = React;
const SECTIONS = [{
  id: 'inicio',
  label: 'Inicio',
  icon: 'layout-dashboard'
}, {
  id: 'pipeline',
  label: 'Pipeline',
  icon: 'kanban'
}, {
  id: 'campanas',
  label: 'Campañas',
  icon: 'megaphone'
}, {
  id: 'mensajes',
  label: 'Mensajes',
  icon: 'message-circle'
}, {
  id: 'reportes',
  label: 'Reportes',
  icon: 'bar-chart-3'
}, {
  id: 'automatizaciones',
  label: 'Automatizaciones',
  icon: 'workflow'
}];
const SECONDARY = [{
  id: 'equipo',
  label: 'Equipo',
  icon: 'users'
}, {
  id: 'ajustes',
  label: 'Ajustes',
  icon: 'settings'
}];
function Sidebar({
  active,
  setActive
}) {
  return /*#__PURE__*/React.createElement("aside", {
    className: "side"
  }, /*#__PURE__*/React.createElement("div", {
    className: "side__brand"
  }, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/logo-wordmark-light.svg",
    alt: "Golden Sub"
  })), /*#__PURE__*/React.createElement("div", {
    className: "side__group"
  }, /*#__PURE__*/React.createElement("div", {
    className: "side__group-title"
  }, "Operaci\xF3n"), SECTIONS.map(s => /*#__PURE__*/React.createElement("a", {
    key: s.id,
    className: `side__item ${active === s.id ? 'active' : ''}`,
    onClick: () => setActive(s.id)
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": s.icon,
    style: {
      width: 18,
      height: 18
    }
  }), /*#__PURE__*/React.createElement("span", null, s.label)))), /*#__PURE__*/React.createElement("div", {
    className: "side__group"
  }, /*#__PURE__*/React.createElement("div", {
    className: "side__group-title"
  }, "Cuenta"), SECONDARY.map(s => /*#__PURE__*/React.createElement("a", {
    key: s.id,
    className: `side__item ${active === s.id ? 'active' : ''}`,
    onClick: () => setActive(s.id)
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": s.icon,
    style: {
      width: 18,
      height: 18
    }
  }), /*#__PURE__*/React.createElement("span", null, s.label)))), /*#__PURE__*/React.createElement("div", {
    className: "side__user"
  }, /*#__PURE__*/React.createElement("div", {
    className: "av"
  }, "PH"), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "nm"
  }, "Patricia Herrera"), /*#__PURE__*/React.createElement("div", {
    className: "rl"
  }, "Consultora PHC"))));
}
function TopBar({
  title
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "topbar"
  }, /*#__PURE__*/React.createElement("div", {
    className: "topbar__search"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "search",
    style: {
      width: 16,
      height: 16,
      color: 'var(--fg-3)'
    }
  }), /*#__PURE__*/React.createElement("input", {
    placeholder: "Buscar leads, campa\xF1as, mensajes\u2026"
  })), /*#__PURE__*/React.createElement("div", {
    className: "topbar__actions"
  }, /*#__PURE__*/React.createElement("button", {
    className: "btn btn--secondary-light btn--sm"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "plus",
    style: {
      width: 14,
      height: 14
    }
  }), " Nuevo lead"), /*#__PURE__*/React.createElement("button", {
    className: "icon-btn",
    "aria-label": "Notificaciones"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "bell",
    style: {
      width: 16,
      height: 16
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "dot"
  })), /*#__PURE__*/React.createElement("button", {
    className: "icon-btn",
    "aria-label": "Ayuda"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "life-buoy",
    style: {
      width: 16,
      height: 16
    }
  }))));
}
function KPICards() {
  const kpis = [{
    l: 'Leads del mes',
    v: '247',
    d: '+18%',
    up: true
  }, {
    l: 'Citas agendadas',
    v: '32',
    d: '+12%',
    up: true,
    gold: true
  }, {
    l: 'Ventas cerradas',
    v: '$418k',
    d: '+24%',
    up: true
  }, {
    l: 'ROAS promedio',
    v: '4.6×',
    d: '-0.3×',
    up: false
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "kpis"
  }, kpis.map(k => /*#__PURE__*/React.createElement("div", {
    key: k.l,
    className: `kpi ${k.gold ? 'kpi--gold' : ''}`
  }, /*#__PURE__*/React.createElement("div", {
    className: "kpi__label"
  }, k.l), /*#__PURE__*/React.createElement("div", {
    className: "kpi__value"
  }, k.v), /*#__PURE__*/React.createElement("div", {
    className: `kpi__delta ${k.up ? 'up' : 'down'}`
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": k.up ? 'trending-up' : 'trending-down',
    style: {
      width: 14,
      height: 14
    }
  }), k.d, " vs mes anterior"))));
}
Object.assign(window, {
  Sidebar,
  TopBar,
  KPICards,
  SECTIONS,
  SECONDARY
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/dashboard/chrome.jsx", error: String((e && e.message) || e) }); }

// ui_kits/dashboard/views.jsx
try { (() => {
/* global React */

const STAGES = [{
  id: 'nuevo',
  name: 'Nuevo',
  cnt: 12
}, {
  id: 'contactado',
  name: 'Contactado',
  cnt: 8
}, {
  id: 'cita',
  name: 'Cita agendada',
  cnt: 5
}, {
  id: 'propuesta',
  name: 'Propuesta',
  cnt: 3
}, {
  id: 'cerrado',
  name: 'Cerrado',
  cnt: 4
}];
const LEADS = [{
  stage: 'nuevo',
  name: 'Mariana López',
  company: 'Inmobiliaria Río',
  value: '$45,000',
  ch: 'Meta',
  t: '2 h'
}, {
  stage: 'nuevo',
  name: 'Joaquín Vega',
  company: 'Tequila Bravía',
  value: '$78,000',
  ch: 'Google',
  t: '5 h'
}, {
  stage: 'nuevo',
  name: 'Diana Reyes',
  company: 'Furnish Pro',
  value: '$22,000',
  ch: 'Referido',
  t: '1 d'
}, {
  stage: 'contactado',
  name: 'Aldo Mendoza',
  company: 'Constructora MX',
  value: '$120,000',
  ch: 'Google',
  t: '3 h'
}, {
  stage: 'contactado',
  name: 'Sofía Vargas',
  company: 'Boutique Coral',
  value: '$34,000',
  ch: 'Instagram',
  t: '1 d'
}, {
  stage: 'cita',
  name: 'Roberto Sánchez',
  company: 'TechSolutions',
  value: '$95,000',
  ch: 'WhatsApp',
  t: 'hoy'
}, {
  stage: 'cita',
  name: 'Patricia Herrera',
  company: 'Consultora PHC',
  value: '$56,000',
  ch: 'Meta',
  t: 'mañana'
}, {
  stage: 'propuesta',
  name: 'Carlos Ramírez',
  company: 'E-Shop Premium',
  value: '$210,000',
  ch: 'Google',
  t: '2 d'
}, {
  stage: 'cerrado',
  name: 'Miguel Torres',
  company: 'Torresano Muebles',
  value: '$180,000',
  ch: 'Referido',
  t: 'cerrado'
}, {
  stage: 'cerrado',
  name: 'Ana Martínez',
  company: 'Wellness Studio',
  value: '$72,000',
  ch: 'Instagram',
  t: 'cerrado'
}];
const CHANNEL_ICONS = {
  Meta: 'facebook',
  Google: 'search',
  Instagram: 'instagram',
  WhatsApp: 'message-circle',
  Referido: 'user-plus'
};
function Pipeline() {
  return /*#__PURE__*/React.createElement("section", {
    className: "panel",
    style: {
      padding: 0,
      background: 'transparent',
      border: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "panel__head",
    style: {
      marginBottom: 16
    }
  }, /*#__PURE__*/React.createElement("h3", null, "Pipeline \xB7 Octubre 2026"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("button", {
    className: "btn btn--ghost btn--sm",
    style: {
      padding: '6px 0'
    }
  }, "Filtrar"), /*#__PURE__*/React.createElement("button", {
    className: "btn btn--primary btn--sm"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "plus",
    style: {
      width: 14,
      height: 14
    }
  }), " Nueva etapa"))), /*#__PURE__*/React.createElement("div", {
    className: "pipeline"
  }, STAGES.map(stg => /*#__PURE__*/React.createElement("div", {
    key: stg.id,
    className: "pcol"
  }, /*#__PURE__*/React.createElement("div", {
    className: "pcol__head"
  }, /*#__PURE__*/React.createElement("h4", null, stg.name), /*#__PURE__*/React.createElement("span", {
    className: "cnt"
  }, stg.cnt)), LEADS.filter(l => l.stage === stg.id).map((l, i) => /*#__PURE__*/React.createElement("div", {
    key: `${stg.id}-${i}`,
    className: "lead"
  }, /*#__PURE__*/React.createElement("div", {
    className: "lead__name"
  }, l.name), /*#__PURE__*/React.createElement("div", {
    className: "lead__meta"
  }, /*#__PURE__*/React.createElement("span", null, l.company)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between'
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "lead__value"
  }, l.value), /*#__PURE__*/React.createElement("span", {
    className: "lead__channel"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": CHANNEL_ICONS[l.ch] || 'tag',
    style: {
      width: 11,
      height: 11
    }
  }), l.ch)), /*#__PURE__*/React.createElement("div", {
    style: {
      font: 'var(--t-caption)',
      color: 'var(--fg-3)'
    }
  }, l.t)))))));
}
function ActivityFeed() {
  const items = [{
    i: 'phone-call',
    g: true,
    t: 'Llamada agendada con Roberto Sánchez',
    w: 'Hoy · 14:30'
  }, {
    i: 'message-circle',
    t: 'Sofía Vargas respondió en WhatsApp',
    w: 'Hoy · 11:08'
  }, {
    i: 'mail',
    t: 'Secuencia de email enviada a 24 leads (Inmobiliaria)',
    w: 'Ayer · 18:00'
  }, {
    i: 'calendar-check',
    g: true,
    t: 'Cita confirmada: Patricia Herrera',
    w: 'Ayer · 16:20'
  }, {
    i: 'instagram',
    t: 'Nuevo lead desde Instagram: Diana Reyes',
    w: 'Ayer · 09:11'
  }, {
    i: 'check-circle-2',
    g: true,
    t: 'Cierre: Torresano Muebles · $180,000',
    w: 'Lun · 17:50'
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "panel"
  }, /*#__PURE__*/React.createElement("div", {
    className: "panel__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Actividad reciente"), /*#__PURE__*/React.createElement("a", {
    href: "#",
    className: "btn btn--ghost btn--sm",
    style: {
      padding: '4px 0'
    }
  }, "Ver todo")), items.map((a, i) => /*#__PURE__*/React.createElement("div", {
    key: i,
    className: "act"
  }, /*#__PURE__*/React.createElement("div", {
    className: `act__icon ${a.g ? 'gold' : ''}`
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": a.i,
    style: {
      width: 16,
      height: 16
    }
  })), /*#__PURE__*/React.createElement("div", {
    className: "act__body"
  }, /*#__PURE__*/React.createElement("p", null, a.t), /*#__PURE__*/React.createElement("span", {
    className: "when"
  }, a.w)))));
}
function CampaignTable() {
  const rows = [{
    name: 'Inmobiliaria · Q4 Lead Gen',
    ch: 'Google',
    cd: '#4285F4',
    sp: '$48,200',
    pace: 78,
    st: 'Activa',
    stk: 'success'
  }, {
    name: 'Tequilera · Awareness',
    ch: 'Meta',
    cd: '#1877F2',
    sp: '$22,800',
    pace: 92,
    st: 'Activa',
    stk: 'success'
  }, {
    name: 'Ecom · Retargeting',
    ch: 'Meta',
    cd: '#1877F2',
    sp: '$14,500',
    pace: 64,
    st: 'Activa',
    stk: 'success'
  }, {
    name: 'Mueblería · Catálogo',
    ch: 'Google',
    cd: '#4285F4',
    sp: '$9,100',
    pace: 22,
    st: 'Pausada',
    stk: 'warning'
  }, {
    name: 'B2B · LinkedIn outbound',
    ch: 'LinkedIn',
    cd: '#0A66C2',
    sp: '$6,800',
    pace: 0,
    st: 'Borrador',
    stk: 'danger'
  }];
  return /*#__PURE__*/React.createElement("div", {
    className: "panel"
  }, /*#__PURE__*/React.createElement("div", {
    className: "panel__head"
  }, /*#__PURE__*/React.createElement("h3", null, "Campa\xF1as activas"), /*#__PURE__*/React.createElement("a", {
    href: "#",
    className: "btn btn--ghost btn--sm",
    style: {
      padding: '4px 0'
    }
  }, "Gestionar")), /*#__PURE__*/React.createElement("table", {
    className: "tbl"
  }, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", null, "Campa\xF1a"), /*#__PURE__*/React.createElement("th", null, "Canal"), /*#__PURE__*/React.createElement("th", null, "Gasto"), /*#__PURE__*/React.createElement("th", null, "Avance"), /*#__PURE__*/React.createElement("th", null, "Estado"))), /*#__PURE__*/React.createElement("tbody", null, rows.map(r => /*#__PURE__*/React.createElement("tr", {
    key: r.name
  }, /*#__PURE__*/React.createElement("td", {
    style: {
      fontWeight: 600
    }
  }, r.name), /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement("span", {
    className: "channel-dot",
    style: {
      background: r.cd
    }
  }), r.ch), /*#__PURE__*/React.createElement("td", {
    className: "mono"
  }, r.sp), /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement("div", {
    className: "bar"
  }, /*#__PURE__*/React.createElement("i", {
    style: {
      width: `${r.pace}%`
    }
  }))), /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement("span", {
    className: `tag tag--${r.stk}`
  }, r.st)))))));
}
function StubView({
  icon,
  title,
  body
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "stub"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": icon,
    style: {
      width: 48,
      height: 48,
      strokeWidth: 1.4
    }
  }), /*#__PURE__*/React.createElement("h3", null, title), /*#__PURE__*/React.createElement("p", null, body));
}
Object.assign(window, {
  Pipeline,
  ActivityFeed,
  CampaignTable,
  StubView
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/dashboard/views.jsx", error: String((e && e.message) || e) }); }

// ui_kits/marketing-site/sections-bottom.jsx
try { (() => {
/* global React */
const {
  useState: useStateBot
} = React;

// ----- Testimonials -----
function Testimonials() {
  const data = [{
    q: 'Transformó completamente nuestra presencia digital. En 3 meses triplicamos las conversiones y finalmente tenemos un flujo constante de clientes calificados.',
    n: 'Roberto Sánchez',
    r: 'TechSolutions · B2B SaaS'
  }, {
    q: 'Después de trabajar con múltiples agencias, Golden Sub fue la primera que realmente entregó resultados medibles. El ROI habla por sí solo.',
    n: 'Carlos Ramírez',
    r: 'E-Shop Premium · E-commerce'
  }, {
    q: 'No solo mejoraron nuestra presencia digital, nos enseñaron a comunicar nuestro valor de forma que resuena con nuestro público. Un antes y después total.',
    n: 'Ana Martínez',
    r: 'Wellness Studio · Salud'
  }, {
    q: 'En menos de dos meses ya teníamos citas agendadas todos los días. El equipo entiende exactamente cómo hablarle a mi cliente ideal.',
    n: 'Patricia Herrera',
    r: 'Consultora PHC · Finanzas'
  }, {
    q: 'Pasamos de publicar sin rumbo a tener una estrategia clara que genera ventas. Nuestro canal de redes creció 4x en seguimiento y alcance orgánico.',
    n: 'Miguel Torres',
    r: 'Torresano Muebles · Retail'
  }];
  const [page, setPage] = useStateBot(0);
  const visible = data.slice(page * 3, page * 3 + 3);
  const pages = Math.ceil(data.length / 3);
  return /*#__PURE__*/React.createElement("section", {
    className: "section section--sand",
    id: "portafolio",
    "data-screen-label": "09 Testimonios"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "section-opener",
    style: {
      maxWidth: 760
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-700)'
    }
  }, "\u2014 Testimonios"), /*#__PURE__*/React.createElement("h2", {
    style: {
      font: 'var(--t-display-2)',
      fontSize: 'clamp(36px, 5vw, 56px)',
      letterSpacing: 'var(--tracking-display)'
    }
  }, "Esto es lo que piensan nuestros ", /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "clientes"), " de nosotros.")), /*#__PURE__*/React.createElement("div", {
    className: "testimonials"
  }, visible.map((t, i) => /*#__PURE__*/React.createElement("article", {
    key: `${page}-${i}`,
    className: "testi"
  }, /*#__PURE__*/React.createElement("span", {
    className: "testi__quote-glyph"
  }, "\""), /*#__PURE__*/React.createElement("span", {
    className: "testi__stars"
  }, "\u2605\u2605\u2605\u2605\u2605"), /*#__PURE__*/React.createElement("div", {
    className: "testi__body"
  }, t.q), /*#__PURE__*/React.createElement("div", {
    className: "testi__author"
  }, /*#__PURE__*/React.createElement("div", {
    className: "av"
  }, t.n.split(' ').map(x => x[0]).join('').slice(0, 2)), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "name"
  }, t.n), /*#__PURE__*/React.createElement("div", {
    className: "role"
  }, t.r)))))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      justifyContent: 'center',
      gap: 8,
      marginTop: 32
    }
  }, Array.from({
    length: pages
  }).map((_, p) => /*#__PURE__*/React.createElement("button", {
    key: p,
    onClick: () => setPage(p),
    "aria-label": `Página ${p + 1}`,
    style: {
      width: page === p ? 28 : 10,
      height: 10,
      borderRadius: 5,
      border: 'none',
      background: page === p ? 'var(--gold-500)' : 'var(--ink-300)',
      cursor: 'pointer',
      transition: 'all 220ms'
    }
  })))));
}

// ----- Contact form -----
function ContactForm() {
  const [sector, setSector] = useStateBot('Inmobiliarias');
  const [budget, setBudget] = useStateBot(null);
  const [submitted, setSubmitted] = useStateBot(false);
  const sectors = ['Inmobiliarias', 'Tequilera', 'B2B', 'Mueblería', 'Ecommerce', 'Otro'];
  const handle = e => {
    e.preventDefault();
    if (!budget) return;
    setSubmitted(true);
  };
  return /*#__PURE__*/React.createElement("section", {
    id: "contacto",
    className: "section section--sand",
    "data-screen-label": "10 Contacto"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "contact"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-700)'
    }
  }, "\u2014 Contacto"), /*#__PURE__*/React.createElement("h2", {
    style: {
      font: 'var(--t-display-2)',
      fontSize: 'clamp(38px, 4.5vw, 56px)',
      letterSpacing: 'var(--tracking-display)',
      margin: '14px 0 24px'
    }
  }, "Es momento de ", /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "navegar con rumbo"), "."), /*#__PURE__*/React.createElement("p", {
    style: {
      font: 'var(--t-body-lg)',
      color: 'var(--fg-2)',
      maxWidth: 460
    }
  }, "Cu\xE9ntanos a qu\xE9 te dedicas y agendaremos una videollamada de 45 minutos para explicarte c\xF3mo explotar tu empresa al m\xE1ximo."), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 36,
      display: 'flex',
      flexDirection: 'column',
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "map-pin",
    style: {
      width: 18,
      height: 18,
      color: 'var(--gold-500)'
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 14
    }
  }, "Pompeya 3103, Prados Providencia 44630, Guadalajara, Jal.")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "phone",
    style: {
      width: 18,
      height: 18,
      color: 'var(--gold-500)'
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 14
    }
  }, "+52 33 1707 1428")))), /*#__PURE__*/React.createElement("div", {
    className: "contact__panel"
  }, submitted ? /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: 'center',
      padding: '40px 0'
    }
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "check-circle-2",
    style: {
      width: 56,
      height: 56,
      color: 'var(--gold-500)',
      strokeWidth: 1.5
    }
  }), /*#__PURE__*/React.createElement("h3", {
    style: {
      marginTop: 18
    }
  }, "\xA1Listo! Nos pondremos en contacto."), /*#__PURE__*/React.createElement("p", {
    style: {
      marginTop: 10,
      maxWidth: 360,
      marginInline: 'auto'
    }
  }, "Recibir\xE1s un correo con el link para agendar tu videollamada de 45 minutos.")) : /*#__PURE__*/React.createElement("form", {
    onSubmit: handle,
    style: {
      display: 'flex',
      flexDirection: 'column',
      gap: 20
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: '1fr 1fr',
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("label", {
    className: "field-label"
  }, "Nombre"), /*#__PURE__*/React.createElement("input", {
    className: "input",
    placeholder: "Tu nombre",
    required: true
  })), /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("label", {
    className: "field-label"
  }, "Email"), /*#__PURE__*/React.createElement("input", {
    type: "email",
    className: "input",
    placeholder: "hola@ejemplo.mx",
    required: true
  }))), /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("label", {
    className: "field-label"
  }, "Selecciona a qu\xE9 sector perteneces"), /*#__PURE__*/React.createElement("div", {
    className: "sector-grid"
  }, sectors.map(s => /*#__PURE__*/React.createElement("button", {
    type: "button",
    key: s,
    className: `sector-pill ${sector === s ? 'active' : ''}`,
    onClick: () => setSector(s)
  }, s)))), /*#__PURE__*/React.createElement("div", {
    className: "field"
  }, /*#__PURE__*/React.createElement("label", {
    className: "field-label"
  }, "La inversi\xF3n m\xEDnima es de $20,000 MXN + IVA. \xBFEst\xE1 dentro de tu presupuesto?"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("button", {
    type: "button",
    onClick: () => setBudget('si'),
    className: `sector-pill ${budget === 'si' ? 'active' : ''}`,
    style: {
      flex: 1
    }
  }, "S\xED, est\xE1 dentro"), /*#__PURE__*/React.createElement("button", {
    type: "button",
    onClick: () => setBudget('no'),
    className: `sector-pill ${budget === 'no' ? 'active' : ''}`,
    style: {
      flex: 1
    }
  }, "No, est\xE1 fuera"))), /*#__PURE__*/React.createElement("button", {
    className: "btn btn--primary btn--lg",
    type: "submit",
    disabled: !budget,
    style: {
      opacity: budget ? 1 : 0.5,
      width: '100%'
    }
  }, "Quiero agendar mi reuni\xF3n"))))));
}

// ----- Footer -----
function Footer() {
  return /*#__PURE__*/React.createElement("footer", {
    className: "footer",
    "data-screen-label": "11 Footer"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "footer__grid"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/logo-wordmark-light.svg",
    alt: "Golden Sub",
    style: {
      height: 36,
      marginBottom: 16
    }
  }), /*#__PURE__*/React.createElement("p", {
    style: {
      color: 'var(--ink-300)',
      fontSize: 14,
      maxWidth: 320
    }
  }, "Agencia de marketing digital. TODO EN UNO: estrategia, desarrollo, ads, redes y CRM.")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h4", null, "Mapa del sitio"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Inicio"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Nuestro trabajo"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Servicios"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Nosotros"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Webinars"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Contacto"), /*#__PURE__*/React.createElement("a", {
    href: "#"
  }, "Aviso de privacidad")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h4", null, "Oficina"), /*#__PURE__*/React.createElement("p", {
    style: {
      color: 'var(--ink-300)',
      fontSize: 14,
      marginBottom: 16
    }
  }, "Pompeya 3103, Prados Providencia", /*#__PURE__*/React.createElement("br", null), "44630 Guadalajara, Jal."), /*#__PURE__*/React.createElement("h4", null, "S\xEDguenos"), /*#__PURE__*/React.createElement("div", {
    className: "footer__social"
  }, /*#__PURE__*/React.createElement("a", {
    href: "#",
    "aria-label": "Facebook"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "facebook",
    style: {
      width: 16,
      height: 16
    }
  })), /*#__PURE__*/React.createElement("a", {
    href: "#",
    "aria-label": "Instagram"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "instagram",
    style: {
      width: 16,
      height: 16
    }
  })), /*#__PURE__*/React.createElement("a", {
    href: "#",
    "aria-label": "Behance"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "palette",
    style: {
      width: 16,
      height: 16
    }
  })), /*#__PURE__*/React.createElement("a", {
    href: "#",
    "aria-label": "WhatsApp"
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": "message-circle",
    style: {
      width: 16,
      height: 16
    }
  }))))), /*#__PURE__*/React.createElement("div", {
    className: "footer__bottom"
  }, /*#__PURE__*/React.createElement("span", null, "\xA9 2026 Golden Sub. Agencia de marketing digital \xB7 Guadalajara, M\xE9xico."), /*#__PURE__*/React.createElement("span", null, "Hecho con rumbo."))));
}
Object.assign(window, {
  Testimonials,
  ContactForm,
  Footer
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/marketing-site/sections-bottom.jsx", error: String((e && e.message) || e) }); }

// ui_kits/marketing-site/sections-mid.jsx
try { (() => {
/* global React */

// ----- TODO EN UNO pull-quote -----
function TodoEnUno() {
  return /*#__PURE__*/React.createElement("section", {
    className: "section section--dark",
    "data-screen-label": "04 TODO EN UNO",
    style: {
      paddingTop: 64,
      paddingBottom: 64
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-500)',
      display: 'block',
      marginTop: 8
    }
  }, "\u2014 \xBFSabes qu\xE9 significa todo en uno?"), /*#__PURE__*/React.createElement("p", {
    className: "todo-pull",
    style: {
      marginTop: 24
    }
  }, "Significa ", /*#__PURE__*/React.createElement("strong", null, "TODO\xA0EN\xA0UNO"), ". Imag\xEDnate el siguiente escenario: una p\xE1gina web que no comunica como debe, fotograf\xEDas sin calidad, redes abandonadas con plantillas de Canva sin armon\xEDa, anuncios que no convierten\u2026 y para colmo, manejas seguimiento en un Excel como si vivieras a principios de los 2000."), /*#__PURE__*/React.createElement("p", {
    style: {
      font: 'var(--t-body-lg)',
      color: 'var(--ink-300)',
      marginTop: 28,
      maxWidth: 760
    }
  }, "Ahora imag\xEDnate que Golden Sub es ", /*#__PURE__*/React.createElement("strong", {
    style: {
      color: 'var(--gold-500)'
    }
  }, "TODO EN UNO"), ".")));
}

// ----- Services grid (6 services) -----
function ServicesGrid() {
  const services = [{
    i: 1,
    t: 'Desarrollo web',
    p: 'Programación sin bugs ni errores con el diseño espectacular que necesitas para impactar visualmente a todo el que entre a tu sitio web.',
    icon: 'monitor'
  }, {
    i: 2,
    t: 'Fotografía y video',
    p: 'Profesional y a la altura que merece tu marca. La imagen dice más de ti de lo que dices con palabras.',
    icon: 'camera'
  }, {
    i: 3,
    t: 'Manejo de redes',
    p: 'Transformamos tus redes sociales aburridas a un storytelling impresionante que expone tus mayores virtudes.',
    icon: 'instagram'
  }, {
    i: 4,
    t: 'Diseño gráfico',
    p: 'Tienes una marca brutal, pero ¿no explota? Es porque un día te ven de una forma y al siguiente, de otra. Eso lo arreglamos.',
    icon: 'palette'
  }, {
    i: 5,
    t: 'Ads',
    p: 'Olvídate de meterle dinero a campañas sin resultados. Tendrás contactos de personas realmente dispuestas a comprarte.',
    icon: 'target'
  }, {
    i: 6,
    t: 'CRM',
    p: 'Pipeline hecho a tu medida, envíos masivos de email/SMS/WhatsApp, y automatización de todo lo que te imagines.',
    icon: 'workflow'
  }];
  return /*#__PURE__*/React.createElement("section", {
    id: "servicios",
    className: "section section--dark",
    "data-screen-label": "05 Servicios"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "services"
  }, services.map(s => /*#__PURE__*/React.createElement("article", {
    key: s.i,
    className: "card-srv",
    style: {
      background: 'var(--ink-800)',
      border: '1px solid var(--line-on-dark)',
      boxShadow: 'none'
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: `media svc-media-${s.i}`,
    style: {
      position: 'relative',
      display: 'flex',
      alignItems: 'flex-end',
      padding: 18
    }
  }, /*#__PURE__*/React.createElement("i", {
    "data-lucide": s.icon,
    style: {
      width: 44,
      height: 44,
      color: 'var(--gold-500)',
      strokeWidth: 1.5
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      position: 'absolute',
      right: 14,
      top: 14,
      font: 'var(--t-mono)',
      fontSize: 10,
      color: 'var(--ink-300)',
      opacity: 0.5,
      letterSpacing: '0.06em',
      textTransform: 'uppercase'
    }
  }, "/photos/svc-", s.i, ".webp")), /*#__PURE__*/React.createElement("div", {
    className: "body",
    style: {
      background: 'var(--ink-800)'
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("h3", {
    style: {
      color: 'var(--ink-50)'
    }
  }, s.t), /*#__PURE__*/React.createElement("p", {
    style: {
      color: 'var(--ink-300)'
    }
  }, s.p)))))));
}

// ----- Investment banner -----
function InvestmentBanner() {
  return /*#__PURE__*/React.createElement("section", {
    className: "invest",
    "data-screen-label": "06 Investment CTA"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container invest__inner"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("h2", {
    style: {
      marginTop: 12
    }
  }, "Es hora de que tu inversi\xF3n", /*#__PURE__*/React.createElement("br", null), /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "comience a dar resultados"), ".")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      justifyContent: 'flex-end'
    }
  }, /*#__PURE__*/React.createElement("a", {
    href: "#contacto",
    onClick: e => {
      e.preventDefault();
      document.getElementById('contacto')?.scrollIntoView({
        behavior: 'smooth'
      });
    },
    className: "btn btn--primary btn--lg"
  }, "Quiero agendar mi reuni\xF3n"))));
}

// ----- Agencia #1 -----
function AgenciaBlock() {
  return /*#__PURE__*/React.createElement("section", {
    className: "section section--sand",
    "data-screen-label": "07 Agencia #1"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "agency-1"
  }, /*#__PURE__*/React.createElement("div", {
    className: "one"
  }, "#1"), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("h2", {
    style: {
      font: 'var(--t-display-2)',
      fontSize: 'clamp(36px, 4.5vw, 56px)',
      letterSpacing: 'var(--tracking-display)',
      marginTop: 12
    }
  }, "Agencia #1 en ", /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "Planeaci\xF3n Estrat\xE9gica"), " orientada al resultado."), /*#__PURE__*/React.createElement("p", {
    style: {
      font: 'var(--t-body-lg)',
      color: 'var(--fg-2)',
      marginTop: 20,
      maxWidth: 580
    }
  }, "\xBFSigues creyendo que somos como las otras agencias que conoces? Equipo certificado por cada Partner y capaz de conseguir todo lo que siempre so\xF1aste.")))));
}

// ----- Certifications -----
function Certifications() {
  const partners = [{
    name: 'Meta Business',
    role: 'Partner'
  }, {
    name: 'Shopify',
    role: 'Partner'
  }, {
    name: 'Kommo CRM',
    role: 'Partner'
  }, {
    name: 'Google',
    role: 'Partner'
  }];
  return /*#__PURE__*/React.createElement("section", {
    className: "section section--dark",
    "data-screen-label": "08 Certs",
    style: {
      paddingTop: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: 'center',
      maxWidth: 720,
      margin: '0 auto 48px'
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-500)'
    }
  }, "\u2014 Certificaciones"), /*#__PURE__*/React.createElement("h3", {
    style: {
      font: 'var(--t-display-3)',
      color: 'var(--ink-50)',
      marginTop: 14
    }
  }, "Equipo certificado por cada Partner.")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'grid',
      gridTemplateColumns: 'repeat(4, 1fr)',
      gap: 18
    }
  }, partners.map(p => /*#__PURE__*/React.createElement("div", {
    key: p.name,
    style: {
      background: 'rgba(189,155,58,0.06)',
      border: '1px solid var(--line-on-dark)',
      borderRadius: 8,
      padding: '20px 12px 14px',
      textAlign: 'center',
      position: 'relative',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      font: 'var(--t-caption)',
      color: 'var(--gold-300)',
      letterSpacing: '0.08em',
      textTransform: 'uppercase'
    }
  }, p.role), /*#__PURE__*/React.createElement("div", {
    style: {
      font: '700 16px/1.2 var(--font-sans)',
      color: 'var(--ink-50)',
      marginTop: 8
    }
  }, p.name), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 'auto 0 0 0',
      height: 50,
      background: "url('../../assets/laurel.svg') center bottom/contain no-repeat",
      opacity: 0.55
    }
  }))))));
}
Object.assign(window, {
  TodoEnUno,
  ServicesGrid,
  InvestmentBanner,
  AgenciaBlock,
  Certifications
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/marketing-site/sections-mid.jsx", error: String((e && e.message) || e) }); }

// ui_kits/marketing-site/sections-top.jsx
try { (() => {
/* global React */
const {
  useState,
  useEffect,
  useRef
} = React;

// ----- Top navigation -----
function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 60);
    window.addEventListener('scroll', onScroll);
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const linkStyle = k => ({});
  const onClick = id => e => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  };
  return /*#__PURE__*/React.createElement("header", {
    style: {
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 100,
      transition: 'background 220ms ease, box-shadow 220ms ease',
      background: scrolled ? 'rgba(10,10,10,0.82)' : 'rgba(10,10,10,0.4)',
      backdropFilter: 'blur(18px) saturate(140%)',
      WebkitBackdropFilter: 'blur(18px) saturate(140%)',
      borderBottom: scrolled ? '1px solid rgba(244,239,227,0.12)' : '1px solid transparent'
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "container",
    style: {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '16px 32px'
    }
  }, /*#__PURE__*/React.createElement("a", {
    href: "#top",
    onClick: onClick('top'),
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 10,
      textDecoration: 'none'
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/logo-wordmark-light.svg",
    alt: "Golden Sub",
    style: {
      height: 30
    }
  })), /*#__PURE__*/React.createElement("nav", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 28
    }
  }, [['inicio', 'Inicio'], ['servicios', 'Servicios'], ['portafolio', 'Nuestro trabajo'], ['nosotros', 'Nosotros'], ['webinars', 'Webinars']].map(([id, label]) => /*#__PURE__*/React.createElement("a", {
    key: id,
    href: `#${id}`,
    onClick: onClick(id),
    style: {
      color: 'var(--ink-50)',
      textDecoration: 'none',
      font: '500 14px/1 var(--font-sans)',
      letterSpacing: '0.02em'
    }
  }, label)), /*#__PURE__*/React.createElement("button", {
    className: "btn btn--primary btn--sm",
    onClick: onClick('contacto')
  }, "Contactar"))));
}

// ----- Hero -----
function Hero() {
  return /*#__PURE__*/React.createElement("section", {
    id: "inicio",
    className: "hero",
    "data-screen-label": "01 Hero"
  }, /*#__PURE__*/React.createElement("div", {
    className: "hero__photo-placeholder"
  }), /*#__PURE__*/React.createElement("div", {
    className: "hero__photo-caption"
  }, "/photos/hero.webp \xB7 golden-hour ocean"), /*#__PURE__*/React.createElement("div", {
    className: "container",
    style: {
      position: 'relative',
      zIndex: 2
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-500)',
      display: 'block',
      marginTop: 8
    }
  }, "Atenci\xF3n: empresas dispuestas a explotar en ventas"), /*#__PURE__*/React.createElement("h1", null, "\xBFSi pudieras ", /*#__PURE__*/React.createElement("em", null, "llenarte de citas calificadas"), " o de ventas en tu tienda en l\xEDnea mes con mes\u2026"), /*#__PURE__*/React.createElement("p", {
    className: "hero__lead"
  }, "\xBFEstar\xEDas dispuesto a tener una videollamada de 45 minutos para explicarte c\xF3mo explotar tu empresa al m\xE1ximo?"), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 16,
      alignItems: 'center',
      flexWrap: 'wrap'
    }
  }, /*#__PURE__*/React.createElement("a", {
    href: "#contacto",
    onClick: e => {
      e.preventDefault();
      document.getElementById('contacto')?.scrollIntoView({
        behavior: 'smooth'
      });
    },
    className: "btn btn--primary btn--lg"
  }, "Quiero agendar mi reuni\xF3n ", /*#__PURE__*/React.createElement("i", {
    "data-lucide": "arrow-right",
    style: {
      width: 18,
      height: 18
    }
  })), /*#__PURE__*/React.createElement("a", {
    href: "#proceso",
    onClick: e => {
      e.preventDefault();
      document.getElementById('proceso')?.scrollIntoView({
        behavior: 'smooth'
      });
    },
    className: "btn btn--ghost"
  }, "Conoce el proceso")), /*#__PURE__*/React.createElement("div", {
    className: "hero__badges"
  }, /*#__PURE__*/React.createElement("span", {
    className: "tag tag--gold-solid"
  }, "TODO EN UNO"), /*#__PURE__*/React.createElement("span", {
    className: "tag tag--outline-dark"
  }, "Meta Partner"), /*#__PURE__*/React.createElement("span", {
    className: "tag tag--outline-dark"
  }, "Google Partner"), /*#__PURE__*/React.createElement("span", {
    className: "tag tag--outline-dark"
  }, "Shopify Partner"))));
}

// ----- Process steps -----
function ProcessSteps() {
  const steps = [{
    num: '01',
    h: 'Olvídate de convencer personas para que te den una cita',
    p: '¿Cansado de WhatsApps que nunca contestan? ¿Harto de llamar a leads que te dicen que no dejaron sus datos? Recibirás solamente notificaciones de cita agendada en tu calendario.'
  }, {
    num: '02',
    h: '¿Tienes tienda en línea? Prepárate para tener stock porque se agota',
    p: 'Olvídate de personas que entran a tu tienda y salen sin interés. Conseguimos que tus ventas exploten y que los carritos abandonados sean recuperados.'
  }, {
    num: '03',
    h: 'Comunicamos con exactitud lo que tu cliente quiere saber',
    p: 'Ya no más posts de audios virales en TikTok sin sentido. Comunicar es conectar y conectar es obtener lo que buscas.'
  }];
  return /*#__PURE__*/React.createElement("section", {
    id: "proceso",
    className: "section section--dark",
    "data-screen-label": "02 Proceso"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "section-opener",
    style: {
      maxWidth: 720
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-500)'
    }
  }, "\u2014 As\xED funciona el proceso de Golden Sub"), /*#__PURE__*/React.createElement("h2", {
    style: {
      font: 'var(--t-display-2)',
      fontSize: 'clamp(36px, 5vw, 56px)',
      letterSpacing: 'var(--tracking-display)'
    }
  }, "Tres pasos para ", /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "navegar con rumbo"), ".")), /*#__PURE__*/React.createElement("div", {
    className: "process"
  }, steps.map(s => /*#__PURE__*/React.createElement("div", {
    key: s.num,
    className: "process__step"
  }, /*#__PURE__*/React.createElement("span", {
    className: "process__num"
  }, s.num), /*#__PURE__*/React.createElement("h3", null, s.h), /*#__PURE__*/React.createElement("p", null, s.p))))));
}

// ----- Buyer half-photo section -----
function BuyerSection() {
  return /*#__PURE__*/React.createElement("section", {
    className: "section section--sand",
    "data-screen-label": "03 Buyer"
  }, /*#__PURE__*/React.createElement("div", {
    className: "container"
  }, /*#__PURE__*/React.createElement("div", {
    className: "split"
  }, /*#__PURE__*/React.createElement("div", {
    className: "split__photo"
  }, /*#__PURE__*/React.createElement("span", {
    className: "ph-cap"
  }, "/photos/buyer.webp \xB7 buyer profile")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
    className: "gold-rule"
  }), /*#__PURE__*/React.createElement("span", {
    className: "eyebrow",
    style: {
      color: 'var(--gold-700)'
    }
  }, "\u2014 Conocemos a tu mercado"), /*#__PURE__*/React.createElement("h2", {
    style: {
      font: 'var(--t-display-2)',
      fontSize: 'clamp(38px, 4.5vw, 56px)',
      letterSpacing: 'var(--tracking-display)',
      margin: '16px 0 24px'
    }
  }, "Conocemos a tu ", /*#__PURE__*/React.createElement("em", {
    style: {
      color: 'var(--gold-500)',
      fontStyle: 'italic',
      fontWeight: 600
    }
  }, "comprador"), "."), /*#__PURE__*/React.createElement("p", {
    style: {
      font: 'var(--t-body-lg)',
      color: 'var(--fg-2)',
      maxWidth: 480
    }
  }, "Profundizamos en tu mercado para saber hasta lo m\xE1s m\xEDnimo de tus clientes. Somos expertos en detectar y persuadir a tu p\xFAblico con las ", /*#__PURE__*/React.createElement("strong", null, "palabras exactas"), " para que hagan lo que queremos que hagan.")))));
}
Object.assign(window, {
  Nav,
  Hero,
  ProcessSteps,
  BuyerSection
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/marketing-site/sections-top.jsx", error: String((e && e.message) || e) }); }

// video/animations.jsx
try { (() => {
// animations.jsx
// Reusable animation starter: Stage, Timeline, Sprite, easing helpers.
// Usage (in an HTML file that loads React + Babel):
//
//   <Stage width={1280} height={720} duration={10} background="#f6f4ef">
//     <MyScene />
//   </Stage>
//
// Inside <Stage>, any child can call useTime() to read the current
// playhead (seconds). Or wrap content in <Sprite start={1} end={4}>...</Sprite>
// to only render during that window -- children receive a `localTime` and
// `progress` via the useSprite() hook.
//
// ─────────────────────────────────────────────────────────────────────────────

// ── Easing functions (hand-rolled, Popmotion-style) ─────────────────────────
// All easings take t ∈ [0,1] and return eased t ∈ [0,1] (may overshoot for back/elastic).
const Easing = {
  linear: t => t,
  // Quad
  easeInQuad: t => t * t,
  easeOutQuad: t => t * (2 - t),
  easeInOutQuad: t => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
  // Cubic
  easeInCubic: t => t * t * t,
  easeOutCubic: t => --t * t * t + 1,
  easeInOutCubic: t => t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1,
  // Quart
  easeInQuart: t => t * t * t * t,
  easeOutQuart: t => 1 - --t * t * t * t,
  easeInOutQuart: t => t < 0.5 ? 8 * t * t * t * t : 1 - 8 * --t * t * t * t,
  // Expo
  easeInExpo: t => t === 0 ? 0 : Math.pow(2, 10 * (t - 1)),
  easeOutExpo: t => t === 1 ? 1 : 1 - Math.pow(2, -10 * t),
  easeInOutExpo: t => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    if (t < 0.5) return 0.5 * Math.pow(2, 20 * t - 10);
    return 1 - 0.5 * Math.pow(2, -20 * t + 10);
  },
  // Sine
  easeInSine: t => 1 - Math.cos(t * Math.PI / 2),
  easeOutSine: t => Math.sin(t * Math.PI / 2),
  easeInOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  // Back (overshoot)
  easeOutBack: t => {
    const c1 = 1.70158,
      c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  easeInBack: t => {
    const c1 = 1.70158,
      c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  easeInOutBack: t => {
    const c1 = 1.70158,
      c2 = c1 * 1.525;
    return t < 0.5 ? Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2) / 2 : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
  },
  // Elastic
  easeOutElastic: t => {
    const c4 = 2 * Math.PI / 3;
    if (t === 0) return 0;
    if (t === 1) return 1;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
};

// ── Core interpolation helpers ──────────────────────────────────────────────

// Clamp a value to [min, max]
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// interpolate([0, 0.5, 1], [0, 100, 50], ease?) -> fn(t)
// Popmotion-style: linearly maps t across input keyframes to output values,
// with optional easing per segment (single fn or array of fns).
function interpolate(input, output, ease = Easing.linear) {
  return t => {
    if (t <= input[0]) return output[0];
    if (t >= input[input.length - 1]) return output[output.length - 1];
    for (let i = 0; i < input.length - 1; i++) {
      if (t >= input[i] && t <= input[i + 1]) {
        const span = input[i + 1] - input[i];
        const local = span === 0 ? 0 : (t - input[i]) / span;
        const easeFn = Array.isArray(ease) ? ease[i] || Easing.linear : ease;
        const eased = easeFn(local);
        return output[i] + (output[i + 1] - output[i]) * eased;
      }
    }
    return output[output.length - 1];
  };
}

// animate({from, to, start, end, ease})(t) — simpler single-segment tween.
// Returns `from` before `start`, `to` after `end`.
function animate({
  from = 0,
  to = 1,
  start = 0,
  end = 1,
  ease = Easing.easeInOutCubic
}) {
  return t => {
    if (t <= start) return from;
    if (t >= end) return to;
    const local = (t - start) / (end - start);
    return from + (to - from) * ease(local);
  };
}

// ── Timeline context ────────────────────────────────────────────────────────

const TimelineContext = React.createContext({
  time: 0,
  duration: 10,
  playing: false
});
const useTime = () => React.useContext(TimelineContext).time;
const useTimeline = () => React.useContext(TimelineContext);

// ── Sprite ──────────────────────────────────────────────────────────────────
// Renders children only when the playhead is inside [start, end]. Provides
// a sub-context with `localTime` (seconds since start) and `progress` (0..1).
//
//   <Sprite start={2} end={5}>
//     {({ localTime, progress }) => <Thing x={progress * 100} />}
//   </Sprite>
//
// Or as a plain wrapper — children can call useSprite() themselves.

const SpriteContext = React.createContext({
  localTime: 0,
  progress: 0,
  duration: 0
});
const useSprite = () => React.useContext(SpriteContext);
function Sprite({
  start = 0,
  end = Infinity,
  children,
  keepMounted = false
}) {
  const {
    time
  } = useTimeline();
  const visible = time >= start && time <= end;
  if (!visible && !keepMounted) return null;
  const duration = end - start;
  const localTime = Math.max(0, time - start);
  const progress = duration > 0 && isFinite(duration) ? clamp(localTime / duration, 0, 1) : 0;
  const value = {
    localTime,
    progress,
    duration,
    visible
  };
  return /*#__PURE__*/React.createElement(SpriteContext.Provider, {
    value: value
  }, typeof children === 'function' ? children(value) : children);
}

// ── Sample sprite components ────────────────────────────────────────────────

// TextSprite: fades/slides text in on entry, holds, then fades out on exit.
// Props: text, x, y, size, color, font, entryDur, exitDur, align
function TextSprite({
  text,
  x = 0,
  y = 0,
  size = 48,
  color = '#111',
  font = 'Inter, system-ui, sans-serif',
  weight = 600,
  entryDur = 0.45,
  exitDur = 0.35,
  entryEase = Easing.easeOutBack,
  exitEase = Easing.easeInCubic,
  align = 'left',
  letterSpacing = '-0.01em'
}) {
  const {
    localTime,
    duration
  } = useSprite();
  const exitStart = Math.max(0, duration - exitDur);
  let opacity = 1;
  let ty = 0;
  if (localTime < entryDur) {
    const t = entryEase(clamp(localTime / entryDur, 0, 1));
    opacity = t;
    ty = (1 - t) * 16;
  } else if (localTime > exitStart) {
    const t = exitEase(clamp((localTime - exitStart) / exitDur, 0, 1));
    opacity = 1 - t;
    ty = -t * 8;
  }
  const translateX = align === 'center' ? '-50%' : align === 'right' ? '-100%' : '0';
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: x,
      top: y,
      transform: `translate(${translateX}, ${ty}px)`,
      opacity,
      fontFamily: font,
      fontSize: size,
      fontWeight: weight,
      color,
      letterSpacing,
      whiteSpace: 'pre',
      lineHeight: 1.1,
      willChange: 'transform, opacity'
    }
  }, text);
}

// ImageSprite: scales + fades in; optional Ken Burns drift during hold.
function ImageSprite({
  src,
  x = 0,
  y = 0,
  width = 400,
  height = 300,
  entryDur = 0.6,
  exitDur = 0.4,
  kenBurns = false,
  kenBurnsScale = 1.08,
  radius = 12,
  fit = 'cover',
  placeholder = null // {label: string} for striped placeholder
}) {
  const {
    localTime,
    duration
  } = useSprite();
  const exitStart = Math.max(0, duration - exitDur);
  let opacity = 1;
  let scale = 1;
  if (localTime < entryDur) {
    const t = Easing.easeOutCubic(clamp(localTime / entryDur, 0, 1));
    opacity = t;
    scale = 0.96 + 0.04 * t;
  } else if (localTime > exitStart) {
    const t = Easing.easeInCubic(clamp((localTime - exitStart) / exitDur, 0, 1));
    opacity = 1 - t;
    scale = (kenBurns ? kenBurnsScale : 1) + 0.02 * t;
  } else if (kenBurns) {
    const holdSpan = exitStart - entryDur;
    const holdT = holdSpan > 0 ? (localTime - entryDur) / holdSpan : 0;
    scale = 1 + (kenBurnsScale - 1) * holdT;
  }
  const content = placeholder ? /*#__PURE__*/React.createElement("div", {
    style: {
      width: '100%',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'repeating-linear-gradient(135deg, #e9e6df 0 10px, #dcd8cf 10px 20px)',
      color: '#6b6458',
      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
      fontSize: 13,
      letterSpacing: '0.04em',
      textTransform: 'uppercase'
    }
  }, placeholder.label || 'image') : /*#__PURE__*/React.createElement("img", {
    src: src,
    alt: "",
    style: {
      width: '100%',
      height: '100%',
      objectFit: fit,
      display: 'block'
    }
  });
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: x,
      top: y,
      width,
      height,
      opacity,
      transform: `scale(${scale})`,
      transformOrigin: 'center',
      borderRadius: radius,
      overflow: 'hidden',
      willChange: 'transform, opacity'
    }
  }, content);
}

// RectSprite: simple rectangle that animates position/size/color via props.
// Useful demo primitive — takes a `render` fn for per-frame customization.
function RectSprite({
  x = 0,
  y = 0,
  width = 100,
  height = 100,
  color = '#111',
  radius = 8,
  entryDur = 0.4,
  exitDur = 0.3,
  render // optional: (ctx) => style overrides
}) {
  const spriteCtx = useSprite();
  const {
    localTime,
    duration
  } = spriteCtx;
  const exitStart = Math.max(0, duration - exitDur);
  let opacity = 1;
  let scale = 1;
  if (localTime < entryDur) {
    const t = Easing.easeOutBack(clamp(localTime / entryDur, 0, 1));
    opacity = clamp(localTime / entryDur, 0, 1);
    scale = 0.4 + 0.6 * t;
  } else if (localTime > exitStart) {
    const t = Easing.easeInQuad(clamp((localTime - exitStart) / exitDur, 0, 1));
    opacity = 1 - t;
    scale = 1 - 0.15 * t;
  }
  const overrides = render ? render(spriteCtx) : {};
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: x,
      top: y,
      width,
      height,
      background: color,
      borderRadius: radius,
      opacity,
      transform: `scale(${scale})`,
      transformOrigin: 'center',
      willChange: 'transform, opacity',
      ...overrides
    }
  });
}
function Stage({
  width = 1280,
  height = 720,
  duration = 10,
  background = '#f6f4ef',
  fps = 60,
  loop = true,
  autoplay = true,
  persistKey = 'animstage',
  children
}) {
  const [time, setTime] = React.useState(() => {
    try {
      const v = parseFloat(localStorage.getItem(persistKey + ':t') || '0');
      return isFinite(v) ? clamp(v, 0, duration) : 0;
    } catch {
      return 0;
    }
  });
  const [playing, setPlaying] = React.useState(autoplay);
  const [hoverTime, setHoverTime] = React.useState(null);
  const [scale, setScale] = React.useState(1);
  const stageRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const rafRef = React.useRef(null);
  const lastTsRef = React.useRef(null);

  // Persist playhead
  React.useEffect(() => {
    try {
      localStorage.setItem(persistKey + ':t', String(time));
    } catch {}
  }, [time, persistKey]);

  // Auto-scale to fit viewport
  React.useEffect(() => {
    if (!stageRef.current) return;
    const el = stageRef.current;
    const measure = () => {
      const barH = 44; // playback bar height
      const s = Math.min(el.clientWidth / width, (el.clientHeight - barH) / height);
      setScale(Math.max(0.05, s));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [width, height]);

  // Animation loop
  React.useEffect(() => {
    if (!playing) {
      lastTsRef.current = null;
      return;
    }
    const step = ts => {
      if (lastTsRef.current == null) lastTsRef.current = ts;
      const dt = (ts - lastTsRef.current) / 1000;
      lastTsRef.current = ts;
      setTime(t => {
        let next = t + dt;
        if (next >= duration) {
          if (loop) next = next % duration;else {
            next = duration;
            setPlaying(false);
          }
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
    };
  }, [playing, duration, loop]);

  // Keyboard: space = play/pause, ← → = seek
  React.useEffect(() => {
    const onKey = e => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying(p => !p);
      } else if (e.code === 'ArrowLeft') {
        setTime(t => clamp(t - (e.shiftKey ? 1 : 0.1), 0, duration));
      } else if (e.code === 'ArrowRight') {
        setTime(t => clamp(t + (e.shiftKey ? 1 : 0.1), 0, duration));
      } else if (e.key === '0' || e.code === 'Home') {
        setTime(0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [duration]);
  const displayTime = hoverTime != null ? hoverTime : time;
  const ctxValue = React.useMemo(() => ({
    time: displayTime,
    duration,
    playing,
    setTime,
    setPlaying
  }), [displayTime, duration, playing]);
  return /*#__PURE__*/React.createElement("div", {
    ref: stageRef,
    style: {
      position: 'absolute',
      inset: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      background: '#0a0a0a',
      fontFamily: 'Inter, system-ui, sans-serif'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      width: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      minHeight: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    ref: canvasRef,
    style: {
      width,
      height,
      background,
      position: 'relative',
      transform: `scale(${scale})`,
      transformOrigin: 'center',
      flexShrink: 0,
      boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement(TimelineContext.Provider, {
    value: ctxValue
  }, children))), /*#__PURE__*/React.createElement(PlaybackBar, {
    time: displayTime,
    actualTime: time,
    duration: duration,
    playing: playing,
    onPlayPause: () => setPlaying(p => !p),
    onReset: () => {
      setTime(0);
    },
    onSeek: t => setTime(t),
    onHover: t => setHoverTime(t)
  }));
}

// ── Playback bar ────────────────────────────────────────────────────────────
// Play/pause, return-to-begin, scrub track, time display.
// Uses fixed-width time fields so layout doesn't thrash.

function PlaybackBar({
  time,
  duration,
  playing,
  onPlayPause,
  onReset,
  onSeek,
  onHover
}) {
  const trackRef = React.useRef(null);
  const [dragging, setDragging] = React.useState(false);
  const timeFromEvent = React.useCallback(e => {
    const rect = trackRef.current.getBoundingClientRect();
    const x = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    return x * duration;
  }, [duration]);
  const onTrackMove = e => {
    if (!trackRef.current) return;
    const t = timeFromEvent(e);
    if (dragging) {
      onSeek(t);
    } else {
      onHover(t);
    }
  };
  const onTrackLeave = () => {
    if (!dragging) onHover(null);
  };
  const onTrackDown = e => {
    setDragging(true);
    const t = timeFromEvent(e);
    onSeek(t);
    onHover(null);
  };
  React.useEffect(() => {
    if (!dragging) return;
    const onUp = () => setDragging(false);
    const onMove = e => {
      if (!trackRef.current) return;
      const t = timeFromEvent(e);
      onSeek(t);
    };
    window.addEventListener('mouseup', onUp);
    window.addEventListener('mousemove', onMove);
    return () => {
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('mousemove', onMove);
    };
  }, [dragging, timeFromEvent, onSeek]);
  const pct = duration > 0 ? time / duration * 100 : 0;
  const fmt = t => {
    const total = Math.max(0, t);
    const m = Math.floor(total / 60);
    const s = Math.floor(total % 60);
    const cs = Math.floor(total * 100 % 100);
    return `${String(m).padStart(1, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  };
  const mono = 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace';
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      padding: '8px 16px',
      background: 'rgba(20,20,20,0.92)',
      borderTop: '1px solid rgba(255,255,255,0.08)',
      width: '100%',
      maxWidth: 680,
      alignSelf: 'center',
      borderRadius: 8,
      color: '#f6f4ef',
      fontFamily: 'Inter, system-ui, sans-serif',
      userSelect: 'none',
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement(IconButton, {
    onClick: onReset,
    title: "Return to start (0)"
  }, /*#__PURE__*/React.createElement("svg", {
    width: "14",
    height: "14",
    viewBox: "0 0 14 14",
    fill: "none"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M3 2v10M12 2L5 7l7 5V2z",
    stroke: "currentColor",
    strokeWidth: "1.5",
    strokeLinejoin: "round",
    strokeLinecap: "round"
  }))), /*#__PURE__*/React.createElement(IconButton, {
    onClick: onPlayPause,
    title: "Play/pause (space)"
  }, playing ? /*#__PURE__*/React.createElement("svg", {
    width: "14",
    height: "14",
    viewBox: "0 0 14 14",
    fill: "none"
  }, /*#__PURE__*/React.createElement("rect", {
    x: "3",
    y: "2",
    width: "3",
    height: "10",
    fill: "currentColor"
  }), /*#__PURE__*/React.createElement("rect", {
    x: "8",
    y: "2",
    width: "3",
    height: "10",
    fill: "currentColor"
  })) : /*#__PURE__*/React.createElement("svg", {
    width: "14",
    height: "14",
    viewBox: "0 0 14 14",
    fill: "none"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M3 2l9 5-9 5V2z",
    fill: "currentColor"
  }))), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: mono,
      fontSize: 12,
      fontVariantNumeric: 'tabular-nums',
      width: 64,
      textAlign: 'right',
      color: '#f6f4ef'
    }
  }, fmt(time)), /*#__PURE__*/React.createElement("div", {
    ref: trackRef,
    onMouseMove: onTrackMove,
    onMouseLeave: onTrackLeave,
    onMouseDown: onTrackDown,
    style: {
      flex: 1,
      height: 22,
      position: 'relative',
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: 0,
      right: 0,
      height: 4,
      background: 'rgba(255,255,255,0.12)',
      borderRadius: 2
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: 0,
      width: `${pct}%`,
      height: 4,
      background: 'oklch(72% 0.12 250)',
      borderRadius: 2
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: `${pct}%`,
      top: '50%',
      width: 12,
      height: 12,
      marginLeft: -6,
      marginTop: -6,
      background: '#fff',
      borderRadius: 6,
      boxShadow: '0 2px 4px rgba(0,0,0,0.4)'
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: mono,
      fontSize: 12,
      fontVariantNumeric: 'tabular-nums',
      width: 64,
      textAlign: 'left',
      color: 'rgba(246,244,239,0.55)'
    }
  }, fmt(duration)));
}
function IconButton({
  children,
  onClick,
  title
}) {
  const [hover, setHover] = React.useState(false);
  return /*#__PURE__*/React.createElement("button", {
    onClick: onClick,
    title: title,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    style: {
      width: 28,
      height: 28,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: hover ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.04)',
      border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 6,
      color: '#f6f4ef',
      cursor: 'pointer',
      padding: 0,
      transition: 'background 120ms'
    }
  }, children);
}
Object.assign(window, {
  Easing,
  interpolate,
  animate,
  clamp,
  TimelineContext,
  useTime,
  useTimeline,
  Sprite,
  SpriteContext,
  useSprite,
  TextSprite,
  ImageSprite,
  RectSprite,
  Stage,
  PlaybackBar
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "video/animations.jsx", error: String((e && e.message) || e) }); }

// video/scene-new.jsx
try { (() => {
/* global React, useTime, interpolate, Easing */

// ============================================================
// SCENE 3 — Modern Golden Sub website
// ============================================================
function ModernSite() {
  const time = useTime();
  // Site enters at 6.5s, stays through end
  if (time < 6.4) return null;
  const t0 = time - 6.5; // local time within scene
  const opacity = Math.max(0, Math.min(1, t0 / 0.6));

  // Element-by-element reveal offsets
  const navY = interpolate([0, 0.4], [-30, 0], Easing.easeOutCubic)(Math.max(0, t0 - 0.0));
  const navA = interpolate([0, 0.4], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 0.0));
  const ruleW = interpolate([0, 0.5], [0, 64], Easing.easeOutCubic)(Math.max(0, t0 - 0.5));
  const ebrowA = interpolate([0, 0.4], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 0.6));
  const headlineMask = interpolate([0, 1.0], [0, 100], Easing.easeOutCubic)(Math.max(0, t0 - 0.8));
  const headlineA = interpolate([0, 0.4], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 0.8));
  const leadA = interpolate([0, 0.5], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 1.6));
  const leadY = interpolate([0, 0.5], [12, 0], Easing.easeOutCubic)(Math.max(0, t0 - 1.6));
  const ctaA = interpolate([0, 0.5], [0, 1], Easing.easeOutBack)(Math.max(0, t0 - 2.0));
  const ctaY = interpolate([0, 0.5], [16, 0], Easing.easeOutCubic)(Math.max(0, t0 - 2.0));
  const badgesA = interpolate([0, 0.6], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 2.5));
  const cardsA = interpolate([0, 0.7], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 3.0));
  const cardsY = interpolate([0, 0.7], [24, 0], Easing.easeOutCubic)(Math.max(0, t0 - 3.0));

  // CTA pulse near the end
  const ctaPulse = 1 + Math.sin(Math.max(0, t0 - 4) * 4) * 0.012;
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      opacity,
      background: 'linear-gradient(180deg, rgba(10,10,10,0.55) 0%, rgba(10,10,10,0.85) 70%, #0A0A0A 100%),' + 'radial-gradient(70% 50% at 25% 30%, rgba(189,155,58,0.22) 0%, transparent 60%),' + 'radial-gradient(55% 40% at 80% 75%, rgba(30,58,76,0.35) 0%, transparent 60%),' + '#0A0A0A',
      color: '#FAF7F0',
      overflow: 'hidden',
      fontFamily: '"Nunito Sans", "Avenir Next", system-ui, sans-serif'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      padding: '32px 96px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      opacity: navA,
      transform: `translateY(${navY}px)`,
      background: 'linear-gradient(180deg, rgba(10,10,10,0.85), transparent)'
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: "../assets/logo-wordmark-light.svg",
    alt: "Golden Sub",
    style: {
      height: 44
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 56,
      alignItems: 'center'
    }
  }, ['Inicio', 'Servicios', 'Nuestro trabajo', 'Nosotros', 'Webinars'].map((l, i) => /*#__PURE__*/React.createElement("span", {
    key: l,
    style: {
      color: i === 0 ? '#BD9B3A' : '#FAF7F0',
      fontSize: 20,
      fontWeight: 500,
      position: 'relative',
      paddingBottom: 6,
      borderBottom: i === 0 ? '2px solid #BD9B3A' : 'none'
    }
  }, l)), /*#__PURE__*/React.createElement("span", {
    style: {
      background: '#BD9B3A',
      color: '#0A0A0A',
      padding: '14px 28px',
      borderRadius: 999,
      fontWeight: 700,
      fontSize: 18,
      boxShadow: '0 12px 32px rgba(189,155,58,0.32)'
    }
  }, "Contactar"))), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 200,
      left: 96,
      right: 96,
      bottom: 96
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: ruleW,
      height: 3,
      background: '#BD9B3A',
      marginBottom: 24
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      opacity: ebrowA,
      color: '#BD9B3A',
      fontSize: 20,
      fontWeight: 700,
      letterSpacing: '0.18em',
      textTransform: 'uppercase',
      marginBottom: 24
    }
  }, "\u2014 Agencia de marketing digital"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: '"Cormorant Garamond", serif',
      fontSize: 140,
      fontWeight: 600,
      lineHeight: 1.02,
      letterSpacing: '-0.015em',
      maxWidth: 1500,
      opacity: headlineA,
      color: '#FAF7F0',
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative',
      display: 'inline-block',
      clipPath: `inset(0 ${100 - headlineMask}% 0 0)`
    }
  }, "Es momento de ", /*#__PURE__*/React.createElement("span", {
    style: {
      color: '#BD9B3A',
      fontStyle: 'italic'
    }
  }, "navegar"), /*#__PURE__*/React.createElement("br", null), /*#__PURE__*/React.createElement("span", {
    style: {
      color: '#BD9B3A',
      fontStyle: 'italic'
    }
  }, "con rumbo"), ".")), /*#__PURE__*/React.createElement("div", {
    style: {
      opacity: leadA,
      transform: `translateY(${leadY}px)`,
      marginTop: 36,
      maxWidth: 880,
      fontSize: 26,
      lineHeight: 1.5,
      color: '#C9C0A8'
    }
  }, "Plan integral de marketing y desarrollo para tu marca. Estrategia, ads, web, redes y CRM \u2014 ", /*#__PURE__*/React.createElement("strong", {
    style: {
      color: '#FAF7F0'
    }
  }, "TODO EN UNO"), "."), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 44,
      display: 'flex',
      gap: 28,
      alignItems: 'center',
      opacity: ctaA,
      transform: `translateY(${ctaY}px)`
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      background: '#BD9B3A',
      color: '#0A0A0A',
      padding: '24px 48px',
      borderRadius: 999,
      fontWeight: 700,
      fontSize: 22,
      letterSpacing: '0.02em',
      boxShadow: '0 18px 48px rgba(189,155,58,0.4)',
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      transform: `scale(${ctaPulse})`
    }
  }, "Quiero agendar mi reuni\xF3n", /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 24
    }
  }, "\u2192")), /*#__PURE__*/React.createElement("div", {
    style: {
      color: '#BD9B3A',
      fontSize: 20,
      fontWeight: 700,
      borderBottom: '1.5px solid #BD9B3A',
      paddingBottom: 4
    }
  }, "Conoce el proceso")), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 40,
      display: 'flex',
      gap: 14,
      opacity: badgesA
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      background: '#BD9B3A',
      color: '#0A0A0A',
      padding: '8px 18px',
      borderRadius: 999,
      fontWeight: 700,
      fontSize: 14,
      letterSpacing: '0.04em'
    }
  }, "TODO EN UNO"), ['Meta Partner', 'Google Partner', 'Shopify Partner'].map(p => /*#__PURE__*/React.createElement("span", {
    key: p,
    style: {
      border: '1px solid rgba(244,239,227,0.32)',
      color: '#FAF7F0',
      padding: '8px 18px',
      borderRadius: 999,
      fontWeight: 600,
      fontSize: 14,
      letterSpacing: '0.04em'
    }
  }, p))), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 1fr)',
      gap: 22,
      opacity: cardsA,
      transform: `translateY(${cardsY}px)`
    }
  }, [{
    t: 'Desarrollo web',
    p: 'Programación sin bugs con diseño espectacular.'
  }, {
    t: 'Ads que convierten',
    p: 'Contactos realmente dispuestos a comprarte.'
  }, {
    t: 'CRM a tu medida',
    p: 'Pipeline + automatización todo en uno.'
  }].map(c => /*#__PURE__*/React.createElement("div", {
    key: c.t,
    style: {
      background: 'rgba(244,239,227,0.05)',
      border: '1px solid rgba(244,239,227,0.18)',
      borderRadius: 12,
      padding: '24px 28px',
      backdropFilter: 'blur(10px)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 36,
      height: 3,
      background: '#BD9B3A',
      marginBottom: 14
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 24,
      fontWeight: 700,
      marginBottom: 8
    }
  }, c.t), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 17,
      color: '#C9C0A8',
      lineHeight: 1.45
    }
  }, c.p))))), /*#__PURE__*/React.createElement("img", {
    src: "../assets/logo-mark.svg",
    alt: "",
    style: {
      position: 'absolute',
      right: -120,
      top: 80,
      width: 700,
      opacity: 0.07 * cardsA,
      pointerEvents: 'none'
    }
  }));
}

// ============================================================
// SCENE 4 — Footer / "Creada por Golden Sub" stinger
//   Appears as a fixed strip at the bottom of the modern scene
//   from ~10s onward — accentuating the agency credit.
// ============================================================
function FooterCredit() {
  const time = useTime();
  if (time < 9.8) return null;
  const t0 = time - 9.8;
  const stripA = Math.max(0, Math.min(1, t0 / 0.6));
  const stripY = interpolate([0, 0.6], [40, 0], Easing.easeOutCubic)(Math.max(0, t0));
  const textA = interpolate([0, 0.5], [0, 1], Easing.easeOutCubic)(Math.max(0, t0 - 0.4));
  const ruleW = interpolate([0, 0.5], [0, 48], Easing.easeOutCubic)(Math.max(0, t0 - 0.6));

  // Subtle gold shine sweep across the credit, looping after 11s
  const shine = (time - 10.5) * 60 % 220;
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      padding: '22px 96px',
      background: 'linear-gradient(180deg, rgba(10,10,10,0) 0%, #0A0A0A 50%)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      opacity: stripA,
      transform: `translateY(${stripY}px)`,
      borderTop: '1px solid rgba(189,155,58,0.28)'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 18,
      opacity: textA
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: ruleW,
      height: 2,
      background: '#BD9B3A'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      color: '#C9C0A8',
      fontFamily: '"Nunito Sans", sans-serif',
      fontSize: 18,
      letterSpacing: '0.16em',
      textTransform: 'uppercase',
      fontWeight: 600
    }
  }, "Creada por"), /*#__PURE__*/React.createElement("img", {
    src: "../assets/logo-wordmark-light.svg",
    alt: "Golden Sub",
    style: {
      height: 32,
      marginLeft: 6
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      color: '#8C8478',
      fontSize: 14,
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      opacity: textA * 0.8,
      position: 'relative',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      position: 'absolute',
      inset: 0,
      background: `linear-gradient(90deg, transparent ${shine - 30}%, rgba(189,155,58,0.6) ${shine}%, transparent ${shine + 30}%)`,
      mixBlendMode: 'screen',
      pointerEvents: 'none'
    }
  }), "goldensub.com \xB7 Guadalajara, MX"));
}
Object.assign(window, {
  ModernSite,
  FooterCredit
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "video/scene-new.jsx", error: String((e && e.message) || e) }); }

// video/scene-old.jsx
try { (() => {
/* global React, Stage, Sprite, useTime, useSprite, useTimeline, interpolate, Easing */

/* =====================================================================
   GOLDEN SUB — "Antes vs Después" web video
   Storyboard (14s):
     0.0 – 5.5s   Obsolete 2003-era page (yellow bg, Comic Sans, marquee,
                  visitor counter, broken image, blink…)
     5.0 – 7.0s   Gold wipe sweep + subtle ink-fade
     6.5 – 12.5s  Modern Golden Sub homepage (dark hero, gold accents)
     12.5 – 14s   Final logo + "Creada por Golden Sub"
   ===================================================================== */

const DUR = 14;

// ---------- shared helpers ----------
const fadeIn = (t, start = 0, dur = 0.4) => Easing.easeOutCubic(Math.max(0, Math.min(1, (t - start) / dur)));
const fadeOut = (t, end, dur = 0.4) => 1 - Easing.easeInCubic(Math.max(0, Math.min(1, (t - (end - dur)) / dur)));

// ============================================================
// SCENE 1 — Obsolete website
// ============================================================
function ObsoleteSite() {
  const time = useTime();
  // Page is on stage from t=0 to t=6 (fades out into gold wipe)
  const visible = time < 6;
  if (!visible) return null;
  const enter = fadeIn(time, 0, 0.3);
  const exit = fadeOut(time, 6, 0.5);
  const opacity = enter * exit;

  // Cursor click animation around 4.2s — user clicks "Contacto" link
  const cursorProgress = Math.max(0, Math.min(1, (time - 1.5) / 2.5));
  const cx = interpolate([0, 0.4, 0.8, 1.0], [1320, 840, 380, 420], Easing.easeInOutCubic)(cursorProgress);
  const cy = interpolate([0, 0.4, 0.8, 1.0], [240, 480, 820, 720], Easing.easeInOutCubic)(cursorProgress);
  const clickPulse = time > 4.0 && time < 4.3;

  // Broken image jiggle
  const wobble = Math.sin(time * 4) * 2;

  // Blink for "BEST VIEWED" text
  const blink = Math.floor(time * 2) % 2 === 0;
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      opacity,
      background: '#dfe9b6',
      fontFamily: '"Comic Sans MS", "Chalkboard SE", cursive',
      color: '#000080',
      overflow: 'hidden'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      background: '#c0c0c0',
      borderBottom: '2px solid #808080',
      padding: '14px 24px',
      display: 'flex',
      alignItems: 'center',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap: 6
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 28,
      height: 28,
      background: '#fff',
      border: '2px outset #c0c0c0'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 28,
      height: 28,
      background: '#fff',
      border: '2px outset #c0c0c0'
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 28,
      height: 28,
      background: '#fff',
      border: '2px outset #c0c0c0'
    }
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      background: '#fff',
      border: '2px inset #c0c0c0',
      padding: '6px 12px',
      fontFamily: 'monospace',
      fontSize: 18,
      color: '#333'
    }
  }, "http://www.mi-pyme-en-internet.com.mx/index.htm"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'monospace',
      fontSize: 16,
      color: '#555'
    }
  }, "Loading: 67%")), /*#__PURE__*/React.createElement("div", {
    style: {
      background: '#ff0000',
      color: '#ffff00',
      padding: '8px 0',
      fontFamily: '"Comic Sans MS", cursive',
      fontSize: 28,
      fontWeight: 'bold',
      overflow: 'hidden',
      whiteSpace: 'nowrap',
      textShadow: '2px 2px 0 #000'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'inline-block',
      paddingLeft: '100%',
      transform: `translateX(${-(time * 240 % 3200)}px)`
    }
  }, "\u2605 \xA1\xA1\xA1OFERTA ESPECIAL!!! \u2605 COMPRA AHORA Y RECIBE UN GIF GRATIS \u2605 MEJOR VISTO EN INTERNET EXPLORER 6 \u2605 HAZ CLICK AQUI \u2605 \u2605 \u2605 NUEVO !!! \u2605 \u2605 \u2605")), /*#__PURE__*/React.createElement("div", {
    style: {
      padding: '40px 60px',
      display: 'grid',
      gridTemplateColumns: '260px 1fr 220px',
      gap: 32
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      background: '#ffffcc',
      border: '4px ridge #ff00ff',
      padding: 20
    }
  }, /*#__PURE__*/React.createElement("h3", {
    style: {
      fontSize: 32,
      color: '#ff00ff',
      textAlign: 'center',
      textShadow: '3px 3px 0 #00ffff',
      marginBottom: 16
    }
  }, "\u2605 MENU \u2605"), ['Inicio', 'Nosotros', 'Servicios', 'Galeria', 'Contacto', 'Libro Visitas'].map((s, i) => /*#__PURE__*/React.createElement("div", {
    key: s,
    style: {
      fontSize: 22,
      padding: '8px 0',
      display: 'flex',
      alignItems: 'center',
      gap: 8,
      color: i === 4 && time > 3.5 ? '#ff0000' : '#0000ee',
      textDecoration: 'underline',
      fontWeight: i === 4 && time > 3.5 ? 'bold' : 'normal'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'inline-block',
      transform: `rotate(${time * 360}deg)`,
      transformOrigin: 'center'
    }
  }, "\u2605"), s)), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 32,
      padding: 14,
      background: '#000',
      color: '#0f0',
      fontFamily: 'monospace',
      fontSize: 22,
      textAlign: 'center',
      border: '3px solid #ff00ff',
      letterSpacing: 2
    }
  }, "VISITAS", /*#__PURE__*/React.createElement("br", null), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 36
    }
  }, "00", String(Math.floor(time * 3) + 137).slice(-4)))), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("h1", {
    style: {
      fontSize: 72,
      color: '#ff0066',
      textShadow: '4px 4px 0 #ffff00, 8px 8px 0 #00ffff',
      textAlign: 'center',
      marginBottom: 8,
      lineHeight: 1.05
    }
  }, "\xA1\xA1\xA1 BIENVENIDO !!!"), /*#__PURE__*/React.createElement("h2", {
    style: {
      fontSize: 36,
      color: '#000080',
      textAlign: 'center',
      marginBottom: 24
    }
  }, "\u2605 Mi PyME en Internet \u2605"), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 480,
      height: 200,
      margin: '0 auto 20px',
      background: '#fff',
      border: '3px ridge #999',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
      transform: `translateY(${wobble}px)`
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 10,
      left: 14,
      width: 24,
      height: 24,
      borderRadius: 12,
      background: '#ff0000',
      color: '#fff',
      fontFamily: 'serif',
      fontWeight: 'bold',
      fontSize: 18,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center'
    }
  }, "\xD7"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: 'sans-serif',
      color: '#999',
      fontSize: 18
    }
  }, "[hero-foto.gif] \xB7 No se pudo cargar")), /*#__PURE__*/React.createElement("p", {
    style: {
      fontSize: 24,
      color: '#000',
      textAlign: 'justify',
      marginBottom: 16,
      lineHeight: 1.4
    }
  }, "Hola estimado cibernauta, este es el sitio web de nuestra empresa familiar. Aqui podras conocer todos los productos y servicios que ofrecemos a nuestra distinguida clientela desde el a\xF1o 2003. Para mayor informacion sirvase llenar el formulario de contacto o llame al telefono."), /*#__PURE__*/React.createElement("p", {
    style: {
      fontSize: 22,
      color: '#ff0000',
      textAlign: 'center',
      fontWeight: 'bold'
    }
  }, "\xA1 HAGA CLICK AQUI PARA VER MAS !"), /*#__PURE__*/React.createElement("div", {
    style: {
      margin: '24px auto 0',
      width: 380,
      height: 70,
      background: `repeating-linear-gradient(45deg,
              #ffff00 0 24px, #000 24px 48px)`,
      backgroundPosition: `${-time * 80}px 0`,
      border: '4px ridge #ff0000',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#fff',
      fontFamily: 'Impact, sans-serif',
      fontSize: 26,
      letterSpacing: 2,
      textShadow: '2px 2px 0 #000'
    }
  }, "\u26A0 SITIO EN CONSTRUCCION \u26A0")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      background: '#000',
      color: '#0f0',
      padding: 14,
      fontFamily: 'monospace',
      fontSize: 16,
      lineHeight: 1.5,
      border: '3px ridge #00ff00'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      color: '#ffff00',
      fontWeight: 'bold',
      marginBottom: 8,
      opacity: blink ? 1 : 0.4
    }
  }, "\u2605 BEST VIEWED \u2605"), /*#__PURE__*/React.createElement("div", null, "IE 6.0+"), /*#__PURE__*/React.createElement("div", null, "800 \xD7 600"), /*#__PURE__*/React.createElement("div", null, "56k modem")), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 18,
      background: '#ffcccc',
      border: '3px outset #c0c0c0',
      padding: 12,
      fontSize: 16,
      color: '#660000',
      textAlign: 'center'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 'bold',
      fontSize: 18,
      marginBottom: 6
    }
  }, "SUSCRIBETE AL BOLETIN"), /*#__PURE__*/React.createElement("input", {
    style: {
      width: '90%',
      padding: '6px',
      fontFamily: 'inherit',
      fontSize: 14,
      border: '2px inset #888'
    },
    value: "tucorreo@hotmail.com",
    readOnly: true
  }), /*#__PURE__*/React.createElement("button", {
    style: {
      marginTop: 8,
      padding: '6px 16px',
      fontSize: 14,
      background: '#c0c0c0',
      border: '3px outset #fff',
      fontFamily: 'inherit',
      fontWeight: 'bold'
    }
  }, "Enviar!!")), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 18,
      display: 'flex',
      flexDirection: 'column',
      gap: 8
    }
  }, ['HOTMAIL', 'MSN', 'GeoCities', 'Webring Mx'].map(s => /*#__PURE__*/React.createElement("div", {
    key: s,
    style: {
      padding: '8px 12px',
      background: '#ffff99',
      border: '2px solid #cccc00',
      fontSize: 18,
      color: '#333',
      textAlign: 'center',
      fontWeight: 'bold'
    }
  }, s))))), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: cx,
      top: cy,
      pointerEvents: 'none',
      transition: 'none'
    }
  }, /*#__PURE__*/React.createElement("svg", {
    width: "32",
    height: "40",
    viewBox: "0 0 32 40"
  }, /*#__PURE__*/React.createElement("polygon", {
    points: "0,0 0,28 8,22 13,34 18,32 13,20 22,20",
    fill: "#000",
    stroke: "#fff",
    strokeWidth: "2"
  })), clickPulse && /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      left: -16,
      top: -16,
      width: 60,
      height: 60,
      borderRadius: 30,
      border: '4px solid #ff00ff',
      opacity: 1 - (time - 4.0) / 0.3,
      transform: `scale(${1 + (time - 4.0) * 3})`
    }
  })));
}

// ============================================================
// SCENE 2 — Gold wipe transition
// ============================================================
function GoldWipe() {
  const time = useTime();
  if (time < 5.0 || time > 7.4) return null;

  // Wipe from left at t=5.0, fully covers at 5.8, retreats off-right by 7.2
  const enterX = interpolate([5.0, 5.8], [-100, 0], Easing.easeInOutCubic)(time);
  const exitX = interpolate([6.4, 7.2], [0, 100], Easing.easeInOutCubic)(time);
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: 0,
      overflow: 'hidden',
      pointerEvents: 'none'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: `${enterX}%`,
      right: `${-exitX}%`,
      background: 'linear-gradient(90deg, transparent 0%, #BD9B3A 12%, #D4B65C 35%, #BD9B3A 55%, #8C7128 85%, transparent 100%)',
      boxShadow: '0 0 80px 20px rgba(189,155,58,0.5)',
      transform: 'skewX(-12deg)',
      transformOrigin: 'top left'
    }
  }), time > 5.4 && time < 6.6 && Array.from({
    length: 14
  }).map((_, i) => {
    const seed = i * 137.5;
    const p = (time - 5.4) / 1.2;
    return /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        position: 'absolute',
        left: `${seed % 100}%`,
        top: `${seed * 1.7 % 100}%`,
        width: 6,
        height: 6,
        borderRadius: 3,
        background: '#D4B65C',
        opacity: Math.sin(p * Math.PI),
        boxShadow: '0 0 8px #BD9B3A',
        transform: `translate(${p * 80}px, ${Math.sin(p * 6 + i) * 30}px)`
      }
    });
  }));
}
Object.assign(window, {
  ObsoleteSite,
  GoldWipe,
  DUR
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "video/scene-old.jsx", error: String((e && e.message) || e) }); }

})();
