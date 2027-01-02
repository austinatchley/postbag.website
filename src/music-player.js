// <music-player>: a small, quiet player pinned to a corner of the page.
//
//   <music-player>
//     <ol>
//       <li data-src="audio/gelato.m4a" data-cover="music/gelato.webp" data-note="Single, 2026">gelato</li>
//       ...
//     </ol>
//   </music-player>
//
// One <li> per song, in play order. data-src is any URL the browser can stream (same site
// or a CDN); data-cover and data-note are optional. Nothing loads or plays until someone
// presses play; then it plays through the list. It stays out of the way over the hero and
// appears once the page is scrolled (or while something is playing). Lock-screen and media keys work via the
// Media Session API. See issue #7 for where the files live and how they stream.
import { LitElement, html, css } from 'lit';

class MusicPlayer extends LitElement {
  static properties = {
    _tracks: { state: true },
    _i: { state: true },
    _playing: { state: true },
    _open: { state: true },
    _progress: { state: true },
    _shown: { state: true },
  };

  static styles = css`
    :host {
      position: fixed; left: 16px; bottom: 16px; z-index: 50;
      font: 12px/1.3 var(--mono, ui-monospace, monospace); color: var(--ink, #f3f2ec);
    }
    .pill {
      position: relative; display: flex; align-items: center; gap: 10px;
      max-width: min(300px, calc(100vw - 32px)); padding: 6px 12px 6px 6px;
      background: rgb(0 0 0 / .72); border: 1px solid var(--line, #2a2a30);
      backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
      opacity: .82; transition: opacity .3s ease;
    }
    :host(:hover) .pill, :host(:focus-within) .pill, :host([data-playing]) .pill { opacity: 1; }
    /* out of the way over the hero: it shows once the page is scrolled, or while playing */
    :host(:not([data-shown])) { opacity: 0; visibility: hidden; transform: translateY(8px); }
    :host { transition: opacity .4s ease, transform .4s ease, visibility .4s; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
    button:focus-visible { outline: 1px solid var(--gold, #d9a843); outline-offset: 2px; }
    .play {
      flex: none; width: 30px; height: 30px; display: grid; place-items: center;
      border: 1px solid var(--gold, #d9a843); color: var(--gold, #d9a843);
    }
    .play svg { width: 12px; height: 12px; fill: currentColor; }
    .title { min-width: 0; text-align: left; display: grid; }
    .title b { font-weight: 400; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .title small { color: var(--dim, #6e6e77); font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
    .bar { position: absolute; left: 0; right: 0; bottom: -1px; height: 1px; background: var(--gold, #d9a843);
           transform-origin: left; transform: scaleX(var(--p, 0)); }
    ol {
      list-style: none; margin: 0 0 6px; padding: 4px; width: min(300px, calc(100vw - 32px)); box-sizing: border-box;
      background: rgb(0 0 0 / .85); border: 1px solid var(--line, #2a2a30);
    }
    li button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px; text-align: left; }
    li button:hover { background: rgb(255 255 255 / .05); }
    li img { width: 32px; height: 32px; flex: none; }
    li span { display: grid; }
    li small { color: var(--dim, #6e6e77); font-size: 10px; }
    li[aria-current='true'] b { color: var(--gold, #d9a843); }
    b { font-weight: 400; }
    @media (prefers-reduced-motion: reduce) { :host, .pill { transition: none; } }
    @media print { :host { display: none; } }
  `;

  constructor() {
    super();
    this._tracks = [];
    this._i = 0;
    this._playing = false;
    this._open = false;
    this._progress = 0;
    this._shown = false;
    this.audio = new Audio();
    this.audio.preload = 'none';
    this.audio.addEventListener('play', () => { this._playing = true; });
    this.audio.addEventListener('pause', () => { this._playing = false; });
    this.audio.addEventListener('ended', () => this._go(this._i + 1, this._i + 1 < this._tracks.length));
    this.audio.addEventListener('timeupdate', () => {
      const d = this.audio.duration;
      this._progress = d ? this.audio.currentTime / d : 0;
    });
  }

  connectedCallback() {
    super.connectedCallback();
    this._tracks = [...this.querySelectorAll('li[data-src]')].map((li) => ({
      title: li.textContent.trim(),
      src: li.dataset.src,
      cover: li.dataset.cover,
      note: li.dataset.note || '',
    }));
    this._onKey = (e) => { if (e.key === 'Escape') this._open = false; };
    addEventListener('keydown', this._onKey);
    this._onScroll = () => { this._shown = scrollY > innerHeight * 0.6 || !this.audio.paused; };
    addEventListener('scroll', this._onScroll, { passive: true });
    this._onScroll();
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      ms.setActionHandler('play', () => this.audio.play());
      ms.setActionHandler('pause', () => this.audio.pause());
      ms.setActionHandler('previoustrack', () => this._go(this._i - 1, true));
      ms.setActionHandler('nexttrack', () => this._go(this._i + 1, true));
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('keydown', this._onKey);
    removeEventListener('scroll', this._onScroll);
    this.audio.pause();
  }

  updated(changed) {
    if (changed.has('_playing')) { this.toggleAttribute('data-playing', this._playing); this._onScroll(); }
    if (changed.has('_shown')) this.toggleAttribute('data-shown', this._shown);
  }

  // Load track i (wrapping around) and play it if asked.
  _go(i, play) {
    const n = this._tracks.length;
    if (!n) return;
    this._i = ((i % n) + n) % n;
    const t = this._tracks[this._i];
    this.audio.src = new URL(t.src, document.baseURI).href;
    this._progress = 0;
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title, artist: 'postbag', album: t.note,
        artwork: t.cover ? [{ src: new URL(t.cover, document.baseURI).href, sizes: '112x112', type: 'image/webp' }] : [],
      });
    }
    if (play) this.audio.play().catch(() => {});
  }

  _toggle() {
    if (!this.audio.src) return this._go(this._i, true);
    this.audio.paused ? this.audio.play().catch(() => {}) : this.audio.pause();
  }

  render() {
    if (!this._tracks.length) return html``;
    const t = this._tracks[this._i];
    return html`
      ${this._open ? html`
        <ol id="list" aria-label="Songs">
          ${this._tracks.map((s, k) => html`
            <li aria-current=${k === this._i ? 'true' : 'false'}>
              <button type="button" @click=${() => { this._go(k, true); this._open = false; }}>
                ${s.cover ? html`<img src=${s.cover} alt="" width="32" height="32" loading="lazy">` : ''}
                <span><b>${s.title}</b><small>${s.note}</small></span>
              </button>
            </li>`)}
        </ol>` : ''}
      <div class="pill" style="--p: ${this._progress}">
        <button class="play" type="button" @click=${this._toggle} aria-label=${this._playing ? `Pause ${t.title}` : `Play ${t.title}`}>
          ${this._playing
            ? html`<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1" width="3" height="10"/><rect x="7" y="1" width="3" height="10"/></svg>`
            : html`<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1l8 5-8 5z"/></svg>`}
        </button>
        <button class="title" type="button" @click=${() => { this._open = !this._open; }}
          aria-expanded=${this._open ? 'true' : 'false'} aria-controls="list" aria-label="Choose a song">
          <b>${t.title}</b><small>postbag${t.note ? ` · ${t.note}` : ''}</small>
        </button>
        <span class="bar" aria-hidden="true"></span>
      </div>
    `;
  }
}

customElements.define('music-player', MusicPlayer);
