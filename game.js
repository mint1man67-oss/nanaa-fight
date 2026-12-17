'use strict';
const BUILD = 'v68';   // رقم النشرة: يتغيّر مع كل نشر عشان الكاش يتبطل
// رابط تحميل نسخة الأندرويد الثابت (آخر إصدار) + ملف الـAPI اللي بنتأكد بيه إن النسخة موجودة
const APK_URL = 'https://github.com/mint1man67-oss/nanaa-fight/releases/latest/download/nanaa-fight.apk';
const APK_API = 'https://api.github.com/repos/mint1man67-oss/nanaa-fight/releases/latest';
const APK_FILE = 'nanaa-fight.apk';
/* ==========================================================================
   أحا فايت — لعبة قتال ٢د على المتصفح
   شخصيات الشلة: ١٠ شخصيات × ١٢ حركة (أطلس ٤×١٢، خانة ٢٥٦، ارتكاز ١٢٨،٢٥٦)
   ========================================================================== */

const VW = 1280, VH = 720, GROUND = 600;
const S = 1.55;                 // مقياس رسم الشخصية
const FPS = 60, STEP = 1 / FPS;
const GRAV = 2600;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];

/* ==========================================================================
   1) الصوت — كل المؤثرات بتتشغل من مكان واحد
   ========================================================================== */

const SFX = {
  ctx: null, master: null, buffers: {}, manifest: {}, sets: {}, ready: false,
  enabled: true, volume: 0.8,
  lastPick: {},          // آخر نسخة اشتغلت لكل مفتاح صوت (عشان مفيش تكرار متتالي)

  boot() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { } }
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    this.master.connect(this.ctx.destination);
    // الصوت بيبدأ بعد أول لمسة من المستخدم: ساعتها بنحمّل الملفات (قبل كده المتصفح مش هيسمح)
    if (!this.ready) this.loadManifest();
    else this.preloadAll();
    return this.ctx;
  },

  /* ملفات المؤثرات بتتحط في audio/sfx/ و تتسجل في audio/sfx/index.json
     أي اسم مش موجود بيتشغل بصوت مصنوع في الكود، فمفيش حاجة بتقع. */
  async loadManifest() {
    if (this._manifestPromise) return this._manifestPromise;
    this._manifestPromise = (async () => {
      try {
        const inline = window.__INLINE && window.__INLINE.sfx;
        if (inline) this.manifest = inline;
        else {
          const r = await fetch('audio/sfx/index.json', { cache: 'no-cache' });
          this.manifest = r.ok ? await r.json() : {};
        }
      } catch (e) { this.manifest = {}; console.warn('[sfx] manifest failed', e && e.message); }
      this.ready = true;
      this.preloadAll();
    })();
    return this._manifestPromise;
  },

  // تحميل كل الملفات المسجلة. محتاج AudioContext موجود (بيتعمل بعد أول لمسة).
  preloadAll() {
    if (!this.ctx || !this.manifest) return;
    if (this._preloadStarted) return;
    this._preloadStarted = true;
    for (const [name, val] of Object.entries(this.manifest)) {
      if (name.startsWith('_')) continue;      // مفاتيح الشرح مش أصوات
      if (Array.isArray(val)) {
        const keys = val.map((u, i) => name + '#' + i);
        this.sets[name] = keys;
        val.forEach((u, i) => this.preload(keys[i], u));
      } else if (typeof val === 'string') {
        this.preload(name, val);
      }
    }
    // بعد شوية: أي صوت محجوز و ملفه مش موجود يرجع للنغمة المصنوعة
    setTimeout(() => {
      this._preloadDone = true;
      if (this.pending && this.pending.length) {
        const rest = this.pending.filter(p => !this.buffers[p.key] && !this.buffers[p.name]);
        this.pending = this.pending.filter(p => this.buffers[p.key] || this.buffers[p.name]);
        this.pending.forEach(p => this.startBuffer(this.buffers[p.key] || this.buffers[p.name], p.opt));
        this.pending = [];
      }
    }, 2500);
  },

  async preload(name, url) {
    if (!this.ctx || this.buffers[name]) return;
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('http ' + r.status);
      const raw = await r.arrayBuffer();
      this.buffers[name] = await this.ctx.decodeAudioData(raw);
      this.loadedCount = (this.loadedCount || 0) + 1;
      this.flushPending(name);
    } catch (e) {
      this.failedCount = (this.failedCount || 0) + 1;
      console.warn('[sfx] failed', url, e && e.message);
    }
  },

  startBuffer(buf, opt = {}) {
    const ctx = this.boot();
    if (!ctx || !buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = opt.gain ?? 0.9;
    if (opt.rate) src.playbackRate.value = opt.rate;
    src.connect(g).connect(this.master);
    src.start();
    if (opt.dur && opt.dur > 0) {           // كلام طويل بيتقص بهدوء بدل ما يتداخل مع اللي بعده
      const t0 = ctx.currentTime, stopAt = t0 + opt.dur;
      try {
        g.gain.setValueAtTime(g.gain.value, Math.max(t0, stopAt - 0.07));
        g.gain.linearRampToValueAtTime(0.0001, stopAt);
        src.stop(stopAt);
      } catch (e) {}
    }
  },

  // الأصوات المحجوزة اللي وصلت دلوقتي
  flushPending(key) {
    if (!this.pending || !this.pending.length) return;
    const now = performance.now();
    const keep = [];
    for (const p of this.pending) {
      if (p.key === key || p.name === key) {
        if (now - p.at < 4000) { this.startBuffer(this.buffers[key], p.opt); continue; }
      } else if (now - p.at < 4000) keep.push(p);
    }
    this.pending = keep;
  },

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = this.enabled ? v : 0;
  },
  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? this.volume : 0;
  },

  /* نقطة التشغيل الوحيدة: SFX.play('punch1') */
  play(name, opt = {}) {
    if (!this.enabled) return;
    const ctx = this.boot();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume();
    const key = this.pickKey(name);
    const buf = this.buffers[key] || this.buffers[name];
    if (buf) { this.startBuffer(buf, opt); return; }
    // صوت شخصية لسه بيتحمّل: بنحجزه و نشغله أول ما يوصل (بدل ما يضيع)
    if (name.slice(0, 6) === 'voice-') {
      this.pending = this.pending || [];
      this.pending.push({ key, name, opt, at: performance.now() });
      if (this.pending.length > 12) this.pending.shift();
      // لو لسه بيحمّل، بنستنى. لو خلص تحميل و مفيش ملف، نغمة أهدى.
      if (this._preloadDone) {
        this.pending.pop();
        this.synth(name, Object.assign({}, opt, { gain: (opt.gain ?? 0.9) * 0.45 }));
      }
      return;
    }
    this.synth(name, opt);
  },

  /* هل فيه ملف صوت مسجل بالاسم ده؟ (حتى لو لسه بيتحمّل) — عشان منشغّلش نغمة مصنوعة مكان كلام مش موجود */
  has(name) {
    if (this.sets && this.sets[name]) return true;
    if (this.buffers && this.buffers[name]) return true;
    return !!(this.manifest && Object.prototype.hasOwnProperty.call(this.manifest, name));
  },
  playIf(name, opt) {
    if (!this.has(name)) return false;
    this.play(name, opt);
    return true;
  },

  /* اختيار النسخة: عشوائي، بس مش نفس النسخة اللي اشتغلت قبلها على طول */
  pickKey(name) {
    const set = this.sets[name];
    if (!set || !set.length) return name;      // مفيش variants: الاسم زي ما هو
    if (set.length === 1) return set[0];
    const last = this.lastPick[name];
    let k = set[Math.floor(Math.random() * set.length)];
    if (k === last) {
      // وقعنا على اللي اشتغل قبل كده: ناخد نسخة تانية غيرها بالظبط
      const others = set.filter(x => x !== last);
      k = others[Math.floor(Math.random() * others.length)];
    }
    this.lastPick[name] = k;
    return k;
  },

  /* ---------- أصوات مصنوعة في الكود (بديل مؤقت لحد ما تتحط الملفات) ---------- */
  noise(dur, when = 0) {
    const ctx = this.ctx, n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = ctx.createBufferSource(); src.buffer = b;
    src.connect(this.master); src.start(ctx.currentTime + when);
    return src;
  },

  synth(name, opt = {}) {
    const ctx = this.ctx, t = ctx.currentTime, g = this.master;
    const tone = (type, f0, f1, dur, vol, when = 0) => {
      const o = ctx.createOscillator(), gg = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t + when);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + when + dur);
      gg.gain.setValueAtTime(0, t + when);
      gg.gain.linearRampToValueAtTime(vol, t + when + 0.008);
      gg.gain.exponentialRampToValueAtTime(0.0008, t + when + dur);
      o.connect(gg).connect(g); o.start(t + when); o.stop(t + when + dur + 0.02);
    };
    const hit = (f0, f1, dur, vol, nvol) => {
      tone('sine', f0, f1, dur, vol);
      const src = this.noise(dur * 0.8);
      const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 2600;
      src.disconnect(); src.connect(bp).connect(g);
      const gg = ctx.createGain(); gg.gain.value = nvol; bp.disconnect(); bp.connect(gg).connect(g);
    };
    switch (name) {
      case 'punch1': case 'punch2': hit(210, 70, 0.14, 0.5, 0.35); break;
      case 'punch3': hit(170, 50, 0.2, 0.6, 0.45); break;
      case 'special1': tone('sawtooth', 700, 180, 0.22, 0.28); hit(190, 60, 0.2, 0.4, 0.3); break;
      case 'special2': tone('triangle', 900, 1400, 0.1, 0.2); tone('triangle', 1400, 700, 0.16, 0.16, 0.06); break;
      case 'ultimate': tone('sawtooth', 120, 900, 0.5, 0.3); hit(120, 40, 0.45, 0.6, 0.5); break;
      case 'hit': hit(240, 60, 0.16, 0.55, 0.4); break;
      case 'block': tone('square', 1200, 900, 0.09, 0.18); break;
      case 'jump': tone('sine', 380, 620, 0.1, 0.12); break;
      case 'land': hit(120, 50, 0.12, 0.25, 0.2); break;
      case 'dash': this.noise(0.18); break;
      case 'ko': tone('sawtooth', 300, 40, 0.9, 0.4); hit(90, 30, 0.7, 0.5, 0.5); break;
      case 'select': tone('square', 620, 780, 0.06, 0.12); break;
      case 'confirm': tone('square', 520, 900, 0.1, 0.15); tone('square', 900, 1200, 0.1, 0.12, 0.08); break;
      case 'round': tone('square', 700, 700, 0.12, 0.18); tone('square', 1050, 1050, 0.18, 0.16, 0.14); break;
      case 'cat': tone('sine', 700, 1100, 0.08, 0.18); tone('sine', 1100, 600, 0.14, 0.15, 0.07); break;
      case 'win': [0, 0.12, 0.24, 0.4].forEach((d, i) => tone('square', [523, 659, 784, 1046][i], [523, 659, 784, 1046][i], 0.18, 0.14, d)); break;
      case 'ui': tone('square', 480, 620, 0.05, 0.1); break;
      default: tone('sine', 440, 440, 0.06, 0.08);
    }
  }
};

/* ---------- الموسيقى ---------- */
const MUSIC = {
  tracks: {}, cur: null, enabled: true, volume: 0.42,
  init() {
    const mk = (name, src) => {
      const a = new Audio(src);
      a.loop = true; a.preload = 'auto'; a.volume = 0;
      a.addEventListener('error', () => { });
      this.tracks[name] = a;
      return a;
    };
    const IN = window.__INLINE || {};
    mk('menu', (IN.music && IN.music.menu) || 'audio/music/menu.mp3');
    mk('fight', (IN.music && IN.music.fight) || 'audio/music/fight.mp3');
  },
  play(name) {
    if (this.cur === name) return;
    const next = this.tracks[name];
    if (!next) return;
    Object.entries(this.tracks).forEach(([k, a]) => { if (k !== name) fade(a, 0, 0.5); });
    this.cur = name;
    if (!this.enabled) { next.volume = 0; return; }
    next.volume = 0;
    const p = next.play();
    if (p && p.catch) p.catch(() => { });
    fade(next, this.volume, 0.9);
  },
  stop() {
    Object.values(this.tracks).forEach(a => fade(a, 0, 0.4));
    this.cur = null;
  },
  setEnabled(on) {
    this.enabled = on;
    const a = this.cur && this.tracks[this.cur];
    if (!a) return;
    if (on) { const p = a.play(); if (p && p.catch) p.catch(() => { }); fade(a, this.volume, 0.4); }
    else fade(a, 0, 0.3);
  },
  startBuffer(buf, opt = {}) {
    const ctx = this.boot();
    if (!ctx || !buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = opt.gain ?? 0.9;
    if (opt.rate) src.playbackRate.value = opt.rate;
    src.connect(g).connect(this.master);
    src.start();
  },

  // الأصوات المحجوزة اللي وصلت دلوقتي
  flushPending(key) {
    if (!this.pending || !this.pending.length) return;
    const now = performance.now();
    const keep = [];
    for (const p of this.pending) {
      if (p.key === key || p.name === key) {
        if (now - p.at < 4000) { this.startBuffer(this.buffers[key], p.opt); continue; }
      } else if (now - p.at < 4000) keep.push(p);
    }
    this.pending = keep;
  },

  setVolume(v) {
    this.volume = v;
    const a = this.cur && this.tracks[this.cur];
    if (a && this.enabled) a.volume = v;
  }
};
function fade(audio, to, sec) {
  const from = audio.volume, t0 = performance.now();
  const tick = () => {
    const k = Math.min(1, (performance.now() - t0) / (sec * 1000));
    audio.volume = clamp(lerp(from, to, k), 0, 1);
    if (k < 1) requestAnimationFrame(tick);
    else if (to === 0) { try { audio.pause(); } catch (e) { } }
  };
  requestAnimationFrame(tick);
}

/* ==========================================================================
   2) تحميل الأصول
   ========================================================================== */


/* ---------- تحميل صور آمن: fetch → bitmap بمهلة، و لو فشلت بديل بدل ما اللعبة تعلّق ---------- */
const IMG_TIMEOUT_MS = 5000;
const IMG_FAILED = [];
/* مفيش بديل "مربع فيه علامة استفهام" خلاص: أي صورة بتفشل بترجع null،
   و اللي بيرسم بيستخدم الفريمات أو بورتريه الشخصية. كده مستحيل يظهر مربع في اللعب. */
const PORTRAIT_IMGS = {};
function portraitImg(def) {                    // بورتريه الشخصية كصورة كانفس (تحميل كسول)
  if (!def) return null;
  const src = def.portrait || def.selPortrait;
  if (!src) return null;
  const vsrc = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'v=' + BUILD;
  let im = PORTRAIT_IMGS[vsrc];
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.src = vsrc;
    PORTRAIT_IMGS[src] = im;
  }
  return (im.complete && im.naturalWidth) ? im : null;
}
let IMG_INFLIGHT = 0;
const IMG_QUEUE = [];
const IMG_MAX = 10;
const IMG_ERR = { first: null, count: 0 };
function imgSlot(fn) {                       // كل صورة بتاخد دور، و الدور بيتساب بعد ما تخلص فعلاً
  return new Promise(resolve => {
    const run = () => {
      IMG_INFLIGHT++;
      Promise.resolve()
        .then(fn)
        .then(v => resolve(v), () => resolve(null))
        .finally(() => {
          IMG_INFLIGHT--;
          const nx = IMG_QUEUE.shift();
          if (nx) nx();
        });
    };
    if (IMG_INFLIGHT < IMG_MAX) run(); else IMG_QUEUE.push(run);
  });
}
function noteImgErr(src, err) {
  IMG_ERR.count++;
  if (!IMG_ERR.first) IMG_ERR.first = { src, err: (err && (err.message || String(err))) || 'unknown' };
}
function fetchBlob(src) {
  return fetch(src, { cache: 'force-cache' }).then(r => (r && r.ok) ? r.blob() : Promise.reject(new Error('http ' + (r && r.status))));
}
function xhrBlob(src) {                       // احتياط: بعض البيئات (file://) بتمنع fetch
  return new Promise((res, rej) => {
    try {
      const x = new XMLHttpRequest();
      x.open('GET', src, true);
      x.responseType = 'blob';
      x.onload = () => {
        if ((x.status === 200 || x.status === 0) && x.response) res(x.response);
        else rej(new Error('xhr status ' + x.status));
      };
      x.onerror = () => rej(new Error('xhr network'));
      x.ontimeout = () => rej(new Error('xhr timeout'));
      x.send();
    } catch (e) { rej(e); }
  });
}
function imgDirect(src) {                     // آخر حل: <img> مباشرة (بتشتغل على file://)
  return new Promise(res => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}
function loadImageOnce(src, limit) {
  return imgSlot(() => new Promise(resolve => {
    let settled = false;
    const done = v => { if (!settled) { settled = true; resolve(v); } };
    const fail = (err) => {
      noteImgErr(src, err);
      console.warn('[img] failed:', src, err && err.message);
      done(null);
    };
    const timer = setTimeout(() => {
      IMG_FAILED.push(src);
      noteImgErr(src, new Error('timeout'));
      console.warn('[img] timeout:', src);
      done(null);
    }, limit);
    const finish = v => { clearTimeout(timer); done(v); };
    // ١) fetch → blob  ٢) XHR blob  ٣) <img> مباشرة
    fetchBlob(src)
      .then(blob => blobToImg(blob))
      .catch(e1 => {
        console.warn('[img] fetch failed, trying xhr:', src, e1 && e1.message);
        return xhrBlob(src).then(blob => blobToImg(blob)).catch(e2 => {
          console.warn('[img] xhr failed, trying <img>:', src, e2 && e2.message);
          return imgDirect(src).then(im => im || Promise.reject(new Error('img load failed')));
        });
      })
      .then(img => finish(img))
      .catch(err => fail(err));
  }));
}
// تحميل صورة: محاولة، و لو فشلت بنعيد (الصور المهمة بس — الفريمات مبتعيدش عشان ميتأخرش التحميل)
async function loadImage(src, opts) {
  const opt = opts || {};
  const limit = opt.timeout || IMG_TIMEOUT_MS;
  const tries = 1 + Math.max(0, opt.retries || 0);
  for (let i = 0; i < tries; i++) {
    const v = await loadImageOnce(src, limit);
    if (v) return v;
    if (i < tries - 1) await new Promise(r => setTimeout(r, 400 + i * 600));
  }
  return null;
}
function blobToImg(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); res(im); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
    im.src = url;
  });
}

const ASSETS = { roster: null, reg: null, cats: null, chars: {}, stages: [], stageImgs: {}, frames: {}, framesAnchor: [128, 252] };

// أصول أكواد التميت ليفو (مطر/غرق/شعاع) — كانت من الفنان، كانفس موحّد لكل أصل
const CODE_ART = { stream: [], drown: [], rain: [], ready: false };
async function loadCodeArt() {
  const load = src => loadImage(src, { fallback: false });
  const pack = async (name, count) => {
    const out = [];
    for (let i = 0; i < count; i++) out.push(await load(`assets/fx/${name}-${i}.webp`));
    return out.filter(Boolean);
  };
  CODE_ART.stream = await pack('code-stream', 4);
  CODE_ART.drown  = await pack('code-drown', 6);
  CODE_ART.rain   = await pack('code-rain', 8);
  CODE_ART.ready  = CODE_ART.drown.length > 0 && CODE_ART.rain.length > 0;
}

// أصول مشاهد: مراية أحمد و عربية فوكس (assets/fx/props.json)
const PROPS = { mirror: [], truckRam: [], truckWin: [], ready: false };
const PROPSET = { ready: false };
async function loadPropSet() {
  try {
    const j = await (await fetch('assets/props/index.json?v=' + BUILD, { cache: 'no-cache' })).json();
    const load = src => loadImage('assets/props/' + src, { fallback: false });
    for (const [kind, states] of Object.entries(j)) {
      PROPSET[kind] = {};
      for (const [st, frames] of Object.entries(states)) {
        const imgs = await Promise.all(frames.map(f => load(f.file)));
        PROPSET[kind][st] = frames.map((f, i) => ({ img: imgs[i], ax: f.ax, ay: f.ay, w: f.w, h: f.h })).filter(f => f.img);
      }
    }
    PROPSET.ready = true;
  } catch (e) { PROPSET.ready = false; }
}
async function loadProps() {
  const load = src => loadImage(src, { fallback: false });
  try {
    const r = await fetch('assets/fx/props.json?v=' + BUILD, { cache: 'no-cache' });
    if (!r.ok) return;
    const j = await r.json();
    PROPS.mirror = (await Promise.all((j.mirror || []).map(f => load(f.file)))).filter(Boolean);
    PROPS.truckRam = (await Promise.all((j.truck_ram || []).map(f => load(f.file)))).filter(Boolean);
    PROPS.truckWin = (await Promise.all((j.truck_win || []).map(f => load(f.file)))).filter(Boolean);
    PROPS.ready = PROPS.mirror.length > 0 || PROPS.truckRam.length > 0;
  } catch (e) { /* مش موجود: المشاهد بتتشال و اللعبة بتكمل */ }
}

async function loadAssets(onProgress) {
  const IN = window.__INLINE;
  const j = (u, key) => IN && IN[key] ? Promise.resolve(IN[key]) : fetch(u + '?v=' + BUILD, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u); return r.json(); });
  const [roster, reg, cats, stages] = await Promise.all([
    j('assets/roster.json', 'roster'), j('assets/reg.json', 'reg'),
    j('assets/cats.json', 'cats'), j('assets/stages.json', 'stages').catch(() => [])]);
  ASSETS.roster = roster; ASSETS.reg = reg; ASSETS.cats = cats; ASSETS.stages = stages || [];
  // توحيد الطول: كل الشخصيات بتترسم بنفس طول الأطول (نعنع) بتكبير nearest-neighbor
  ASSETS.maxH = Math.max(...Object.values(roster).map(c => c.h || 0));
  const ids = Object.keys(roster);
  onProgress(0.35);
  // الصور (أطالس الشخصيات، القطة، خلفيات المراحل) بتتحمّل في الخلفية و اللعبة بتفتح على طول.
  // أي صورة تفشل بتتخطى بهدوء: الشخصية بتترسم بفريماتها أو ببورتريهها. مفيش شاشة خطأ بسبب صورة.
  ASSETS.artPromise = (async () => {
    let done = 0;
    await Promise.all(ids.map(async id => {
      if (!roster[id].atlas) { done++; onProgress(0.35 + 0.5 * (done / ids.length)); return; }   // شخصية بفريمات بس: مفيش أطلس تتحمّل
      const img = await loadImage(roster[id].atlas, { timeout: 12000, retries: 2 });
      if (img) ASSETS.chars[id] = img;
      done++; onProgress(0.35 + 0.5 * (done / ids.length));
    }));
    const catImg = await loadImage((window.__INLINE && window.__INLINE.catsImg) || 'assets/chars/cats.webp', { timeout: 12000, retries: 2 });
    if (catImg) ASSETS.cats.img = catImg;
    await Promise.all(ASSETS.stages.map(async st => {
      const im = await loadImage(st.image, { timeout: 12000, retries: 1 });
      if (im) ASSETS.stageImgs[st.id] = im;
    }));
    ASSETS.artReady = true;
    onProgress(1);
  })().catch(e => { console.warn('[art] background load ended with', e && e.message); ASSETS.artReady = true; });
  onProgress(1);
}

/* ==========================================================================
   3) الحركات: بيانات اللعب لكل حركة (الضرر، المدى، التوقيت)
   ========================================================================== */

const ATK = {
  // cd = وقفة إجبارية بعد الحركة (وزن الضرب). heavy = ليها أولوية على الضربات العادية
  punch1:   { dmg: 6,  reach: 165, top: 215, bot: 55, win: [0.25, 0.50], hitstun: 0.24, blockstun: 0.13, knock: 150, meter: 10,  sfx: 'punch1',  cancel: ['punch2'], cd: 0.26 },
  punch2:   { dmg: 7,  reach: 172, top: 215, bot: 55, win: [0.25, 0.50], hitstun: 0.26, blockstun: 0.13, knock: 175, meter: 10,  sfx: 'punch2',  cancel: ['punch3'], cd: 0.30 },
  punch3:   { dmg: 11, reach: 188, top: 225, bot: 40, win: [0.238, 0.405], hitstun: 0.40, blockstun: 0.19, knock: 330, meter: 12,  sfx: 'punch3',  launch: 520, cd: 0.52 },
  special1: { dmg: 13, reach: 215, top: 235, bot: 35, win: [0.286, 0.429], hitstun: 0.42, blockstun: 0.20, knock: 250, meter: 14,  sfx: 'special1', heavy: true, cd: 0.50 },
  special2: { dmg: 0,  reach: 0,   top: 0,   bot: 0,  win: [9, 9],       hitstun: 0,    knock: 0,   meter: 12,  sfx: 'special2', projectile: true, heavy: true, cd: 0.50 },   // نعنع بس (catthrow)
  special2m:{ dmg: 12, reach: 200, top: 240, bot: 30, win: [0.298, 0.447], hitstun: 0.42, blockstun: 0.20, knock: 240, meter: 12,  sfx: 'special2', heavy: true, cd: 0.50 },
  // فوكس: مهارة ٢ = تحول لثعلب و عضة (أنيميشن أطول: ٨ فريمات) فالفريم الضارب متأخر
  special2fox:{ dmg: 12, reach: 215, top: 240, bot: 30, win: [0.43, 0.57], hitstun: 0.45, blockstun: 0.20, knock: 280, meter: 12, sfx: 'special2', heavy: true, cd: 0.60 },
  special1fox:{ dmg: 14, reach: 0, top: 0, bot: 0, win: [9, 9], hitstun: 0.38, blockstun: 0.22, knock: 300, meter: 12, sfx: 'special1', projectile: true, proj: 'fox', heavy: true, cd: 0.62 },   // فوكس: مهارة ١ = رمي الثعلب                      // مهارة ٢ لأي شخصية تانية
  ultimate: { dmg: 28, reach: 265, top: 265, bot: 0,  win: [0.364, 0.545], hitstun: 0.75, blockstun: 0.30, knock: 470, meter: 0,  sfx: 'ultimate', launch: 380, ult: true, heavy: true, cd: 0.80 },
  // داكي: الالتميت نيزك بينزل من السما على مكان الخصم (مش ضربة يد)
  ultimateMeteor: { dmg: 30, reach: 0, top: 0, bot: 0, win: [9, 9], hitstun: 0.85, blockstun: 0.32, knock: 520, meter: 0, sfx: 'ultimate', launch: 420, ult: true, heavy: true, meteor: true, projectile: true, cd: 0.90 },
  // عبد الرحمن (قدرات غوجو): كور طاقه أزرق و بنفسجي + Domain Expansion
  special1abdel: { dmg: 20, reach: 0, top: 0, bot: 0, win: [9, 9], hitstun: 0.60, blockstun: 0.26, knock: 420, meter: 14, sfx: 'special1', projectile: true, proj: 'kame', heavy: true, cd: 0.95 },   // كاميهاميها
  special2abdel: { dmg: 6, reach: 0, top: 0, bot: 0, win: [9, 9], hitstun: 0.28, blockstun: 0.16, knock: 150, meter: 8, sfx: 'special2', projectile: true, proj: 'kiBurst', heavy: false, cd: 0.62 },   // كي بلاست سريع
  ultimateDomain: { dmg: 40, reach: 0, top: 0, bot: 0, win: [3, 9], hitstun: 1.20, blockstun: 0.40, knock: 300, meter: 0, sfx: 'ultimate', launch: 420, ult: true, heavy: true, spirit: true, cd: 0.95 }
};

// مين بيرمي بروجيكتايل وإيه نوعه (نعنع: قطة، ليفو: كود). أي شخصية جديدة = سطر واحد هنا
// أو حقل "proj" في assets/reg.json للحركة special2.

/* مدى الضربات حسب طبيعة الشخصية (قريب/متوسط/بعيد) — البعيد بيوصل، القريب لازم يبقى لاصق */
const REACH = {
  'nanaa-small':  { ultimate: 150, special1: 160, special2: 160 },
  'ziad-mohamed': { ultimate: 200, special1: 190, special2: 180 },
  'seif':         { ultimate: 225, special1: 200, special2: 185 },
  'roma':         { ultimate: 230, special1: 205, special2: 190 },
  'mr-ali':       { ultimate: 235, special1: 210, special2: 195 },
  'saiko':        { ultimate: 240, special1: 210, special2: 195 },
  'ziad':         { ultimate: 250, special1: 230, special2: 210 },
  'nanaa':        { ultimate: 255, special1: 220, special2: 200 },
  'ahmed':        { ultimate: 265, special1: 225, special2: 205 },
  'fox':          { ultimate: 280, special1: 220, special2: 200 },
  'livo':         { ultimate: 275, special1: 225, special2: 200 },
  'daki':         { ultimate: 270, special1: 215, special2: 195 },
  'abdelrahman':  { ultimate: 300, special1: 240, special2: 250 }
};


// ===== فروق الشخصيات: ضرر / سرعة / صحة =====
// كل شخصية ليها نقطة قوة واضحة. الأرقام مقارنة بالمتوسط (نعنع = ١.٠٠)
const CH_STATS = {
  'nanaa':        { dmg: 1.00, spd: 1.00, hp: 100, tag: 'متوازن' },
  'ahmed':        { dmg: 0.90, spd: 1.16, hp: 94,  tag: 'سريع' },
  'fox':          { dmg: 1.10, spd: 1.00, hp: 106, tag: 'قوي' },
  'livo':         { dmg: 0.94, spd: 0.92, hp: 114, tag: 'متين' },
  'mr-ali':       { dmg: 1.18, spd: 0.90, hp: 100, tag: 'ضربات تقيلة' },
  'roma':         { dmg: 0.88, spd: 1.12, hp: 96,  tag: 'سريع' },
  'saiko':        { dmg: 1.04, spd: 0.98, hp: 98,  tag: 'مدى طويل' },
  'seif':         { dmg: 0.92, spd: 1.22, hp: 88,  tag: 'أسرع واحد' },
  'ziad':         { dmg: 1.06, spd: 1.06, hp: 96,  tag: 'هجومي' },
  'nanaa-small':  { dmg: 0.86, spd: 1.26, hp: 84,  tag: 'صغير و سريع' },
  'ziad-mohamed': { dmg: 1.20, spd: 0.94, hp: 102, tag: 'أعلى ضرر' },
  'faris':        { dmg: 1.02, spd: 1.08, hp: 98,  tag: 'مدى بعيد' },
  'daki':         { dmg: 1.12, spd: 1.15, hp: 92,  tag: 'قوي و سريع' },
  'mazen':        { dmg: 1.16, spd: 1.02, hp: 104, tag: 'ملاكم' },
  'abdelrahman':  { dmg: 1.10, spd: 1.04, hp: 98,  tag: 'قدرات غوجو' }
};
function chStats(id) { return CH_STATS[id] || { dmg: 1, spd: 1, hp: 100, tag: '' }; }

// أطلس الشخصية لازم يكون شيت ٢٥٦×٢٥٦ (صفوف/أعمدة). لو مش كده، الشخصية لازم ترسم من فريماتها هي بس.
function isSheetImg(img) { return !!img && img.width >= 256 && img.height >= 256 && img.width % 256 === 0 && img.height % 256 === 0; }

const MV_LABEL = { punch1: 'لكمة ١', punch2: 'لكمة ٢', punch3: 'لكمة ٣', special1: 'مهارة ١', special2: 'مهارة ٢', special2m: 'مهارة ٢', ultimate: 'الالتميت', idle: 'وقوف', walk: 'مشي', jump: 'نطة', mobility: 'داش', hurt: 'استقبال ضربة', down: 'على الأرض', win: 'فوز', death: 'موت' };
const PROJ_TYPE = { nanaa: 'cat', livo: 'code', daki: 'rock', mazen: 'dumbbell' };
const PROJ_LABEL = { cat: 'قطة', code: 'كود', rock: 'حجر' };

const MOVE_AR = {
  idle: 'ثبات', walk: 'مشي', jump: 'نطة', punch1: 'لكمة ١', punch2: 'لكمة ٢', punch3: 'لكمة ٣',
  mobility: 'حركة سريعة', special1: 'مهارة ١', special2: 'مهارة ٢', ultimate: 'الالتميت', win: 'فوز', death: 'موت', hurt: 'متأذي'
};

/* ==========================================================================
   4) المقاول (Fighter)
   ========================================================================== */

let NEXT_UID = 1;

class Fighter {
  constructor(id, x, facing, opts = {}) {
    const def = ASSETS.roster[id];
    this.uid = NEXT_UID++;
    this.id = id;
    this.def = def;
    this.name = def.name;
    this.atlas = ASSETS.chars[id];
    this.moves = ASSETS.reg[id];
    this.frames = null;      // يتحدد بعد تحميل الفريمات المستقلة (لو موجودة)
    this.framesOnly = !!(ASSETS.framesOnly && ASSETS.framesOnly[id]);   // ممنوع ترجع لأطلس شخصية تانية
    this.needsFrames = this.framesOnly || !isSheetImg(this.atlas);      // مفيش أطلس صالح: لازم فريمات مستقلة
    const s2 = this.moves.special2 || {};
    this.projType = s2.proj || PROJ_TYPE[id] || (s2.src === 'catthrow' ? 'cat' : null);   // نعنع: قطة، ليفو: كود، الباقي مفيش
    this.catMove = this.projType === 'cat';
    this.x = x; this.y = GROUND;
    this.vx = 0; this.vy = 0;
    this.facing = facing;
    const st = chStats(id);
    this.dmgMul = st.dmg; this.spdMul = st.spd; this.tag = st.tag;
    this.maxhp = st.hp; this.hp = this.maxhp;
    this.meter = 0;
    this.onGround = true;
    this.isCPU = !!opts.isCPU;
    this.ai = opts.ai || null;
    // توحيد الطول لكل الشخصيات… إلا الصغير: ده مرسوم أقصر و لازم يفضل أقصر
    const smallRatio = def.small ? 0.5 : 1;
    this.k = def.small ? 1 : (ASSETS.maxH || def.h) / def.h;
    this.bodyH = (ASSETS.maxH || def.h) * S * 0.94 * smallRatio;
    this.halfW = 56 * this.k;
    this.state = 'idle';       // idle | walk | jump | attack | hit | block | dash | ko | win | intro
    this.move = 'idle';
    this.mt = 0;
    this.act = null;           // الحركة الحالية
    this.hitDone = false;
    this.hitstun = 0;
    this.blocking = false;
    this.blockHold = 0;
    this.invuln = 0;
    this.dashCD = 0;
    this.atkCD = 0;        // كولداون الضرب: مفيش سبام
    this.dmgVoiceCD = 0;   // كولداون صوت الضرر
    this.downT = 0;        // مرمي على الأرض (فريمات down)
    this.carT = 0;         // متخبوط من عربية فوكس (فريمات hitcar)
    this.flash = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.input = { left: false, right: false, up: false, down: false, light: false, special1: false, special2: false, ult: false, dash: false };
    this.queued = [];
    this.afterimages = [];
    this.ghostHp = 100;
    this.dead = false;
    this.winPose = false;
  }

  get moveLen() {
    const m = this.moves[this.move];
    return m ? m.dur / 1000 : 0.4;
  }

  setMove(name, keepT = false) {
    // الحركة ممكن تكون من جدول الحركات أو فريمات بس (زي الوقفة والضربة)
    if (!this.moves[name] && !(this.frames && this.frames[name])) name = 'idle';
    this.move = name;
    this.lastMoveName = name;   // لشاشة التدريب
    if (!keepT) this.mt = 0;
  }

  frameIndex(name = this.move) {
    const m = this.moves[name];
    if (!m) {
      const f = this.frames && this.frames[name];
      if (!f || !f.frames.length) return 0;
      return Math.min(f.frames.length - 1, Math.floor(this.mt / 0.18));
    }
    const dur = m.dur / 1000;
    let t = m.loop ? (this.mt % dur) : Math.min(this.mt, dur - 0.0001);
    let acc = 0;
    for (let i = 0; i < m.frame_ms.length; i++) {
      acc += m.frame_ms[i] / 1000;
      if (t < acc) return i;
    }
    return m.frame_ms.length - 1;
  }

  /* كلام الشخصية: مرة واحدة كل كولداون، و بس لو فيه ملف صوت فعلاً */
  say(slot, gain = 0.55, cd = 0.4, dur = 0) {
    this._sayT = this._sayT || {};
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (this._sayT[slot] && now - this._sayT[slot] < cd * 1000) return false;
    const opt = { gain: gain };
    if (dur) opt.dur = dur;
    const ok = SFX.playIf('voice-' + this.id + '-' + slot, opt);
    if (ok) this._sayT[slot] = now;
    return ok;
  }

  /* ---------- رسم ---------- */
  setDown(t) { if (this.frames && this.frames.down) { this.downT = t; this.vx = 0; } }
  // متخبوط من عربية فوكس: فريمين hitcar قبل ما يقع على الأرض
  setCar(t) { if (this.frames && this.frames.hitcar) { this.carT = t; this.carDur = t; this.vx = 0; } }

  // الفريمات بتتحمّل في الخلفية: لو وصلت بعد بداية الماتش، بنربطها هنا
  syncFrames() {
    if (this.frames || !this.needsFrames) return !!this.frames;   // اللي عنده أطلس سليم بيفضل عليه (مفيش تبديل في نص الماتش)
    const set = framesFor(this.id);
    if (set && Object.keys(set).length) { this.frames = set; return true; }
    return false;
  }

  draw(ctx, alpha = 1) {
    if (this.hidden) return;
    this.syncFrames();                 // جوه المراية: مش بيتـرسم
    // فريمات المراية: سحب (mirror-in) أو طلوع (mirror-out)
    if (this.mirrorPhase && this.frames) {
      const set = this.frames['mirror-' + this.mirrorPhase];
      if (set && set.frames.length) {
        const idx = (this.mirrorT || 0) < 0.5 ? 0 : 1;
        const fr = set.frames[Math.min(idx, set.frames.length - 1)];
        if (fr) {
          ctx.save();
          ctx.globalAlpha *= alpha;
          ctx.translate(this.x, this.y);
          ctx.imageSmoothingEnabled = false;
          ctx.scale(this.facing < 0 ? -S : S, S);
          const sc = set.scale || 1;
          ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
          ctx.restore();
          return;
        }
      }
    }
    // متخبوط من العربية: فريمات hitcar (٠ = لحظة الخبطة، ١ = متطير في الهوا)
    if (this.carT > 0 && this.frames && this.frames.hitcar) {
      const set = this.frames.hitcar;
      const idx = this.carT > (this.carDur || 0.42) * 0.5 ? 0 : 1;
      const fr = set.frames[Math.min(idx, set.frames.length - 1)];
      if (fr) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        if (this.flash > 0) ctx.filter = `brightness(${1 + this.flash * 2.4}) saturate(${1 - this.flash * 0.8})`;
        ctx.translate(this.x, this.y);
        ctx.imageSmoothingEnabled = false;
        ctx.scale(this.facing < 0 ? -S : S, S);
        const sc = set.scale || 1;
        ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
        ctx.restore();
        return;
      }
    }
    // مرمي على الأرض: بنرسم فريمات down بدل الحركة الحالية
    if (this.downT > 0 && this.frames && this.frames.down) {
      const set = this.frames.down;
      const idx = this.downT > 1.1 ? 0 : (this.downT > 0.45 ? 1 : 2);
      const fr = set.frames[Math.min(idx, set.frames.length - 1)];
      if (fr) {
        ctx.save();
        ctx.globalAlpha *= alpha;
        if (this.flash > 0) ctx.filter = `brightness(${1 + this.flash * 2.4}) saturate(${1 - this.flash * 0.8})`;
        ctx.translate(this.x, this.y);
        ctx.imageSmoothingEnabled = false;
        ctx.scale(this.facing < 0 ? -S : S, S);
        const sc = set.scale || 1;
        ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
        ctx.restore();
        return;
      }
    }
    // التميت (سبيريت بوم): ssj1 وقت الشحن و ssj2 وقت الإطلاق. فريمات بس — التوقيت و الهيت بوكس زي ما هما
    let dm = this.move;
    if (this.frames && match && match.scenes && match.scenes.length) {
      for (const sc of match.scenes) {
        if (sc.kind !== 'spirit' || sc.owner !== this || !sc.dur) continue;
        const want = (sc.t / sc.dur) < 0.66 ? 'ssj1' : 'ssj2';
        if (this.frames[want]) dm = want;
      }
    }
    let m = this.moves[dm];
    if (!m) {
      // حركة بفريمات بس (زي الوقفة واستقبال الضربة): مفيش صف في جدول الحركات
      const own = this.frames && this.frames[dm];
      if (!own) return;
      m = { row: 0, dur: 1000 / (own.fps || 6), dx: null };
    }
    const idx = this.frameIndex(dm);
    const dx = (m.dx && m.dx[idx]) || 0;
    ctx.save();
    ctx.globalAlpha *= alpha;
    if (this.flash > 0) ctx.filter = `brightness(${1 + this.flash * 2.4}) saturate(${1 - this.flash * 0.8})`;
    ctx.translate(this.x, this.y);
    ctx.imageSmoothingEnabled = false;      // بكسل حاد بدون تبهيج
    ctx.scale(this.facing < 0 ? -this.k : this.k, this.k);
    const fm = this.frames && this.frames[dm];
    const fidx = fm ? Math.min(idx, fm.frames.length - 1) : 0;   // جدول الحركة ممكن يكون أطول من عدد الفريمات
    if (fm && fm.frames[fidx]) {
      // فريم مستقل: كل فريم بيرسم بارتكازه الخاص (خط القدمين) وبمقاس محسوب من الطول الأصلي
      const fr = fm.frames[fidx];
      const sc = S * (fm.scale || 1) * (fm.fs || 1);
      ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
    } else if (this.framesOnly && this.frames && this.frames.idle) {
      // شخصية بفريمات مستقلة: الحركة مش موجودة؟ نرسم من فريماتها هي (idle) — مش أطلس شخصية تانية
      const own = this.frames.idle;
      const fr = own.frames[Math.min(idx, own.frames.length - 1)];
      const sc = S * (own.scale || 1) * (own.fs || 1);
      if (fr) ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
    } else {
      if (this.needsFrames) {
        // احتياطي: صورة الشخصية (أطلس لو وصل، و إلا بورتريهها) بدل ما تختفي أو تبقى مربع
        const im = (this.atlas && this.atlas.width) ? this.atlas : portraitImg(this.def);
        if (im && im.width) {
          const h = this.bodyH, w = h * (im.width / im.height);
          ctx.drawImage(im, -w / 2, -h, w, h);
        }
        ctx.restore(); return;
      }
      if (!this.atlas || !this.atlas.width) { ctx.restore(); return; }   // الأطلس لسه مجاش: منرسمش حاجة غلط
      ctx.drawImage(this.atlas, idx * 256, m.row * 256, 256, 256, (-128 + dx) * S, -252 * S, 256 * S, 256 * S);
    }
    ctx.restore();
  }

  drawShadow(ctx) {
    const air = clamp((GROUND - this.y) / 260, 0, 1);
    const w = (58 - air * 20) * 1.6, h = 13 - air * 5;
    ctx.save();
    ctx.globalAlpha = 0.42 * (1 - air * 0.55);
    ctx.fillStyle = '#08030e';
    ctx.beginPath();
    ctx.ellipse(this.x, GROUND + 4, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  hurtbox() {
    return { x: this.x - this.halfW, y: this.y - this.bodyH, w: this.halfW * 2, h: this.bodyH };
  }

  attackBox(a) {
    const mv = this.move === 'special2m' ? 'special2' : this.move;
    const ov = REACH[this.id] && REACH[this.id][mv];
    const reach = (ov && ov > 0) ? ov : a.reach, top = a.top, bot = a.bot;
    const x = this.facing > 0 ? this.x + 18 : this.x - 18 - reach;
    return { x, y: this.y - top, w: reach, h: top - bot };
  }

  isAttacking() { return this.state === 'attack'; }
  canAct() { return this.state !== 'ko' && this.state !== 'hit' && this.state !== 'win' && !this.dead; }

  /* ---------- الطلبات ---------- */
  request(action) {
    // بافر إدخال: بنسجّل وقت كل ضغطة، و بنقبل لحد ٣ ضغطات في آخر ٢٥٠ms
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    this.queued.push({ action, t: now });
    while (this.queued.length > 3) this.queued.shift();
  }

  startAttack(name, opts = {}) {
    // مهارة ٢: القطة لنعنع بس، والباقي ضربة من أنيميشن الشخصية نفسها
    let a;
    if (name === 'ultimate' && this.id === 'daki') a = ATK.ultimateMeteor;
    else if (name === 'ultimate' && this.id === 'abdelrahman') a = ATK.ultimateDomain;
    else if (name === 'special1' && this.id === 'abdelrahman') a = ATK.special1abdel;
    else if (name === 'special2' && this.id === 'abdelrahman') a = ATK.special2abdel;
    else if (name === 'special2' && this.id === 'fox') a = ATK.special2fox;
    else if (name === 'special1' && this.id === 'fox') a = ATK.special1fox;
    else if (name === 'special2' && !this.projType) a = ATK.special2m;
    else a = ATK[name];
    if (!a) return false;
    if (!opts.chain && this.atkCD > 0) return false;     // لسه في الريكفري: مفيش ضربة جديدة
    if (a.ult && this.meter < 100) { SFX.play('ui'); return false; }
    if (a.ult) this.meter = 0;
    this.state = 'attack';
    this.setMove(name);
    this.act = { name, data: a, hit: false, fired: false };
    this.hitDone = false;
    this.transFlashed = false;
    this.vx = 0;
    SFX.play(a.sfx);
    if (a.ult) {
      // صوت التميت: شحن في الأول، و الصرخة الكبيرة وقت الإطلاق (شوف updateScenes)
      if (!this.say('charge', 0.55, 0.2)) SFX.play('voice-' + this.id + '-ult', { gain: 0.45 });
    }
    if (a.ult && this.id === 'ziad-mohamed') this.dragonCharge = (this.moveLen || 1.1) * 0.36;   // وقفة تنين: رجوع لورا
    if (a.ult && match) {
      if (this.id === 'fox') this.sceneDelay = { t: (this.moveLen || 0.36) * 0.9, kind: 'truck' };   // العربية بعد الحركة، مش معاها
      if (this.id === 'mazen') this.sceneDelay = { t: (this.moveLen || 0.36) * 0.05, kind: 'gym' };   // كابتن جيم بيظهر على طول
      if (this.id === 'abdelrahman') this.sceneDelay = { t: (this.moveLen || 0.5) * 0.30, kind: 'spirit' };   // Spirit Bomb
      else match.startScene(this, this.id === 'ahmed' ? 'mirror' : null);
    }
    return true;
  }

  startDash(dir) {
    if (this.dashCD > 0 || !this.onGround) return false;
    if (this.id === 'abdelrahman') {          // تيليپورت: يختفي و يظهر ورا الخصم
      this.state = 'dash'; this.setMove('mobility');
      this.dashDir = dir; this.dashCD = 1.9; this.invuln = 0.30;
      spawnRing(this.x, this.y - this.bodyH * 0.5, '170,220,255', 14, 170, 0.35);
      spawnSparks(this.x, this.y - this.bodyH * 0.5, 1, 10, '170,220,255');
      spawnSparks(this.x, this.y - this.bodyH * 0.5, -1, 10, '170,220,255');
      const op = match ? (this === match.p1 ? match.p2 : match.p1) : null;
      if (op) { const side = op.facing > 0 ? 1 : -1; this.x = clamp(op.x + side * 120, 160, VW - 160); this.facing = op.x >= this.x ? 1 : -1; }
      else this.x = clamp(this.x + dir * 320, 160, VW - 160);
      spawnRing(this.x, this.y - this.bodyH * 0.5, '170,220,255', 14, 170, 0.35);
      spawnSparks(this.x, this.y - this.bodyH * 0.5, 1, 10, '170,220,255');
      spawnSparks(this.x, this.y - this.bodyH * 0.5, -1, 10, '170,220,255');
      this.vx = 0; SFX.play('dash');
      return true;
    }
    this.state = 'dash';
    this.setMove('mobility');
    this.dashDir = dir;
    this.dashCD = 1.9;
    this.invuln = 0.26;
    this.vx = dir * 1600 * (this.spdMul || 1);   // الداش بيعدّي مسافة معقولة (كان قصير أوي)
    SFX.play('dash');
    return true;
  }

  takeHit(a, attacker, blocked) {
    // تناقص الضرر مع طول الكومبو: ١٠٠٪ / ٩٠ / ٨٠ / ٧٠ / ٦٠ / ٥٠ و بعد كده ثابت (منع الإنفينيت)
    const COMBO_SCALE = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
    const scale = COMBO_SCALE[Math.min(COMBO_SCALE.length - 1, attacker.combo || 0)];
    const mul = (attacker && attacker.dmgMul) || 1;
    const dmg = blocked ? Math.max(1, a.dmg * 0.15 * mul) : Math.round(a.dmg * scale * mul);
    this.hp = clamp(this.hp - dmg, 0, this.maxhp);
    // الشريط بيقرّب لعدد صحيح: لو الصحة أقل من نص، الشريط بيبان فاضي — لازم تبقى KO فعلاً
    if (this.hp < 0.5) this.hp = 0;
    this.ghostDelay = 0.35;
    this.flash = 1;
    this.meter = clamp(this.meter + (blocked ? 3 : 6), 0, 100);
    attacker.meter = clamp(attacker.meter + a.meter, 0, 100);
    if (blocked) {
      this.blockHold = Math.max(this.blockHold || 0, a.blockstun || 0.13);   // blockstun: اللي اتصد يقدر يرد بعد الضربة التقيلة
      this.vx = attacker.facing * 110;
      SFX.play('block');
      return dmg;
    }
    // أولوية الحركات: startup + active لمهارة/التميت ميتقطعوش بضربة عادية
    const mine = this.state === 'attack' && this.act && this.act.data;
    if (mine && (mine.heavy || mine.ult) && !(a.heavy || a.ult)) {
      const p = this.mt / Math.max(this.moveLen, 0.001);
      if (p <= Math.max((mine.win && mine.win[1]) || 0.7, 0.78)) {
        this.vx += attacker.facing * (a.knock || 0) * 0.2;
        spawnSparks(this.x, this.y - this.bodyH * 0.55, -attacker.facing, 8, '120,255,180');
        spawnFloat(this.x, this.y - this.bodyH * 1.02, 'ما بينكسرش', '#8effc0');
        return dmg;                                        // الضرر بيمشي، لكن الحركة بتكمل
      }
    }
    if ((a.heavy || a.ult) && this.dmgVoiceCD <= 0) { this.dmgVoiceCD = 0.8; SFX.playIf('voice-' + this.id + '-dmg', { gain: 0.6 }); }   // لو الشخصية مالها ملف، مفيش نغمة غريبة
    this.hitstun = a.hitstun;
    this.say('hurt', 0.6, 1.2, 0.9);          // صوته لما ياخد ضربة (كولداون ١.٢ ثانية)
    this.queued.length = 0;                                // مفيش بافر بيطلع بعد الضربة
    this.state = 'hit';
    this.setMove((this.frames && this.frames.hurt) ? 'hurt' : (this.moves.hurt ? 'hurt' : 'idle'));   // صف استقبال الضربة
    this.combo = 0;
    this.vx = attacker.facing * a.knock;
    if (a.launch) { this.vy = -a.launch; this.onGround = false; }
    if (this.hp <= 0) { this.die(); }
    return dmg;
  }

  die() {
    this.dead = true;
    this.state = 'ko';
    this.say('lose', 0.7, 1.5);
    this.setMove('death');
    this.vx = 0;
    this.vy = 0;
    SFX.play('ko');
  }

  celebrate() {
    this.state = 'win';
    this.setMove('win');
    this.vx = 0;
  }

  /* ---------- التحديث ---------- */
  update(dt, opp, match) {
    this.mt += dt;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 5);
    // فوكس: ومضة التحول لثعلب متزامنة مع فريم التحول (الفريم ١)
    if (this.id === 'fox' && this.move === 'special2' && !this.transFlashed && this.mt > 0.06) {
      this.transFlashed = true;
      this.flash = 0.7;
      try { spawnRing(this.x, this.y - this.bodyH * 0.45, '255,209,102', 12, 120, 0.3); spawnDust(this.x, this.y, 10); } catch (e) { }
      SFX.play('ui');
    }
    if (this.dashCD > 0) this.dashCD -= dt;
    if (this.atkCD > 0) this.atkCD = Math.max(0, this.atkCD - dt);
    if (this.dmgVoiceCD > 0) this.dmgVoiceCD = Math.max(0, this.dmgVoiceCD - dt);
    if (this.downT > 0) this.downT = Math.max(0, this.downT - dt);
    if (this.sceneDelay) { this.sceneDelay.t -= dt; if (this.sceneDelay.t <= 0) { const kk = this.sceneDelay.kind; this.sceneDelay = null; if (match) match.startScene(this, kk); } }
    if (this.carT > 0) this.carT = Math.max(0, this.carT - dt);
    if (this.invuln > 0) this.invuln -= dt;
    if (this.dragonCharge > 0) {   // وقفة تنين: الجسم بيرجع لورا قبل الدفعة
      this.dragonCharge -= dt;
      this.x -= this.facing * 130 * dt;
      this.x = clamp(this.x, 60, VW - 60);
    }
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }
    // بار الضرر المتأخر: بينزل بعد وقفة صغيرة و ببطء
    if (this.ghostHp > this.hp) {
      this.ghostDelay = (this.ghostDelay || 0);
      if (this.ghostDelay > 0) this.ghostDelay -= dt;
      else this.ghostHp = Math.max(this.hp, this.ghostHp - 26 * dt);
    } else this.ghostHp = this.hp;

    // ارتداد و جاذبية
    if (!this.onGround) {
      this.vy += GRAV * dt;
      this.y += this.vy * dt;
      if (this.y >= GROUND) {
        this.y = GROUND; this.vy = 0; this.onGround = true;
        if (this.state === 'jump') { this.state = 'idle'; this.setMove('idle'); }
        if (this.state === 'hit') { this.hitstun = Math.min(this.hitstun, 0.18); SFX.play('land'); }
        if (!spawnHitFx('dust', this.x, GROUND + 6, 210, 'bottom')) spawnDust(this.x, GROUND, 8);
        SFX.play('land');
      }
    }
    this.x += this.vx * dt;
    if (this.onGround && this.state !== 'dash') this.vx *= Math.pow(0.0015, dt);
    else if (this.state === 'dash') this.vx *= Math.pow(0.02, dt);
    this.x = clamp(this.x, 160, VW - 160);

    // وشه ناحية الخصم
    if (this.canAct() && this.onGround && opp && this.state !== 'attack') {
      this.facing = opp.x >= this.x ? 1 : -1;
    }

    switch (this.state) {
      case 'hit':
        this.hitstun -= dt;
        if (this.hitstun <= 0 && this.onGround) { this.state = 'idle'; this.setMove('idle'); }
        break;

      case 'attack': {
        const a = this.act;
        const len = this.moveLen;
        const p = this.mt / len;
        // ضربة القطة
        if (a.data.projectile && !a.fired && p > 0.42) {
          a.fired = true;
          if (a.data.meteor) match.spawnMeteor(this);
          else if (a.data.proj === 'fox') match.spawnFox(this);
          else if (a.data.proj === 'orbBlue') match.spawnOrb(this, 'blue');
          else if (a.data.proj === 'orbPurple') match.spawnOrb(this, 'purple');
          else if (a.data.proj === 'kame') match.spawnBeam(this);
          else if (a.data.proj === 'kiBurst') match.spawnKiBurst(this);
          else if (this.projType === 'rock') match.spawnRock(this);
          else if (this.projType === 'dumbbell') match.spawnDumbbell(this);
          else if (this.projType === 'code') match.spawnCode(this); else match.spawnCat(this);
        }
        // صوت الضربة على أول فريم فعّال (مرة واحدة لكل ضربة)
        if (!a.voiced && p >= a.data.win[0]) {
          a.voiced = true;
          const vslot = a.name === 'punch3' ? 'kick' : ((a.name === 'punch1' || a.name === 'punch2') ? 'punch' : null);
          if (vslot) this.say(vslot, 0.5, 0.35, vslot === 'punch' ? 0.75 : 0.8);
        }
        const truckUlt = a.data.ult && (this.id === 'fox' || this.id === 'mazen');   // فوكس: العربية، مازن: المشاية — الضرر منهم بس
        if (!a.data.projectile && !truckUlt && !a.hit && p >= a.data.win[0] && p <= a.data.win[1]) {
          const hb = this.attackBox(a.data);
          const hu = opp.hurtbox();
          if (rectHit(hb, hu)) {
            a.hit = true;
            if (a.data.ult && this.projType === 'code') match.codeDrown(opp, this);   // التميت ليفو: يغرق الخصم في كود
            const blocked = opp.blocking && opp.onGround && Math.sign(opp.x - this.x) !== opp.facing * -1 ? false : (opp.blocking && opp.onGround);
            const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);   // اللي بيتصد لازم يكون قدام وش الخصم
            const didBlock = opp.blocking && opp.onGround && facingThem;
            const dmg = opp.takeHit(a.data, this, didBlock);
            this.meter = clamp(this.meter + a.data.meter, 0, 100);
            if (!didBlock) {
              this.combo = Math.min(6, this.combo + 1); this.comboTimer = 1.4;
              if (this.combo === 4) SFX.play('voice-' + this.id + '-combo', { gain: 0.6 });   // جملة الكومبو العالي
              match.onHit(this, opp, a.data, dmg, hb);
            } else {
              match.onBlock(this, opp, hb);
            }
          }
        }
        // سلسلة الكومبو: كانسل مسموح بس لو الضربة وصلت و إحنا جوه نافذة الريكفري المسموحة
        if (a.hit && this.mt > len * 0.45 && this.mt < len * 0.88 && this.queued.length) {
          let q = this.queued[0].action;
          if (q === 'ult') q = 'ultimate';
          if (a.data.cancel && a.data.cancel.includes(q)) {
            this.queued.shift();
            this.startAttack(q, { chain: true });
            break;
          }
        }
        if (this.mt >= len) {
          // وزن الضربة: وقفة بعد الحركة، و أطول لو ضاعت في الهوا (whiff)
          this.atkCD = Math.max(0.03, (a.data.cd || 0.16) * 0.22) * ((a.hit || a.fired) ? 1 : 1.4);   // الريكفري بقت جوه الحركة نفسها: مفيش وقفة زيادة
          this.state = this.onGround ? 'idle' : 'jump'; this.setMove(this.onGround ? 'idle' : 'jump'); this.act = null;
        }
        break;
      }

      case 'dash':
        if (this.mt >= this.moveLen) { this.state = this.onGround ? 'idle' : 'jump'; this.setMove(this.onGround ? 'idle' : 'jump'); }
        if (QUAL.ghost && this.invuln > 0.05 && Math.random() < 0.6) this.afterimages.push({ x: this.x, y: this.y, move: this.move, mt: this.mt, facing: this.facing, life: 0.22 });
        break;

      case 'ko':
        this.vx *= 0.9;
        break;

      case 'win':
        break;
    }

    if (this.afterimages.length) {
      this.afterimages = this.afterimages.filter(im => (im.life -= dt) > 0);
    }

    // استقبال الأوامر
    if (this.canAct() && !this.dead) this.handleInput(opp, match);
  }

  handleInput(opp, match) {
    const inp = this.input;
    if (match && match.training && this === match.p2 && !match.p2Responds) { this.blocking = false; return; }
    // حركة
    if (this.state === 'attack' || this.state === 'hit') return;
    // أولوية الحركة السريعة: startup/active بتاعها ميتقطعوش بأي إدخال
    if (this.state === 'dash' && this.mt < this.moveLen * 0.75) return;
    if (inp.down && this.onGround) {
      this.blocking = true;
      this.state = 'block';
      const blockMove = (this.frames && this.frames.block) ? 'block' : 'idle';
      if (this.move !== blockMove) this.setMove(blockMove);
      this.vx = 0;
    } else {
      this.blocking = false;
      if (this.onGround) {
        const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        if (dir !== 0) {
          this.vx = dir * 250 * (this.spdMul || 1);
          if (this.state !== 'walk') { this.state = 'walk'; this.setMove('walk'); }
        } else if (this.state === 'walk' || this.state === 'block') {
          this.state = 'idle'; this.setMove('idle');
        }
      }
      if (inp.up && this.onGround) {
        this.vy = -1080; this.onGround = false;
        this.state = 'jump'; this.setMove('jump');
        SFX.play('jump');
        inp.up = false;
      }
    }

    const nowMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    while (this.queued.length) {
      const item = this.queued[0];
      if (nowMs - item.t > 400) { this.queued.shift(); continue; }   // ضغطة قديمة: تتشال (٤٠٠ms نافذة)
      let q = item.action;
      if (q === 'ult') q = 'ultimate';        // اسم الحركة في ATK هو ultimate
      if (q === 'ultimate' && this.meter < 100) { this.queued.shift(); continue; }   // الميتر مش كامل: الطلب يتلغي
      if (this.atkCD > 0) return;             // لسه في وقفة الضربة: الطلب يفضل مستني لحد ما الريكفري يخلص
      let ok = false;
      if (q === 'dash') ok = this.startDash(this.facing);
      else if (ATK[q]) ok = this.startAttack(q);
      if (ok) { this.queued.shift(); return; }
      this.queued.shift();
    }
  }
}

function rectHit(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/* ==========================================================================
   5) المؤثرات و الحلبة
   ========================================================================== */

const FX = { parts: [], rings: [], floats: [], sprites: [] };

// هل احنا شغالين جوه تطبيق الأندرويد؟ (WebView بتاعنا، مش Capacitor)
// التطبيق بيحط العلامة دي في shim قبل أي سكربت، و بيحط NanaaApp/<version> في الـUser-Agent.
function isNativeApp() {
  try {
    if (window.__NANAA_APP__ && window.__NANAA_APP__.native) return true;
    if (/NanaaApp\//.test(navigator.userAgent || '')) return true;
    if (window.__NANAA_APK__) return true;   // اسم قديم، بنقبله للاحتياط
  } catch (e) { }
  return false;
}

// هل فيه نسخة APK منشورة فعلاً؟ الفحص مرة واحدة عند فتح القايمة.
// أول حاجة: HEAD على لينك التحميل. لو المتصفح منع قراءة الرد (CORS من github.com)
// بنسأل GitHub API و نتأكد إن فيه أصل اسمه nanaa-fight.apk — و إلا الزرار يفضل مخفي.
async function apkAvailable() {
  try {
    const r = await fetch(APK_URL, { method: 'HEAD', cache: 'no-store' });
    return r.status === 200 || r.ok;
  } catch (e) { /* CORS بيمنع قراءة الحالة: بنكمل بالبديل */ }
  try {
    const r = await fetch(APK_API, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return false;
    const j = await r.json();
    return (j.assets || []).some(a => a.name === APK_FILE);
  } catch (e) { return false; }
}

/* شيتات إفكت الإصابة المرسومة (spark-light / heavy / ult / block / dust) */
const FXS = { ready: false, sparkLight: [], sparkHeavy: [], sparkUlt: [], sparkBlock: [], dust: [], faris: [], ziadWind: [], rock: [], dumbbell: [], treadmill: [], captain: [], trashcan: [], chair: [], human: [], meteor: [] };
async function loadFXSheets() {
  try {
    const res = await fetch('assets/fx/index.json?v=' + BUILD, { cache: 'no-cache' });
    const j = await res.json();
    const map = { 'spark-light': 'sparkLight', 'spark-heavy': 'sparkHeavy', 'spark-ult': 'sparkUlt', 'spark-block': 'sparkBlock', 'dust': 'dust', 'faris': 'faris', 'ziadwind': 'ziadWind', 'rock': 'rock', 'dumbbell': 'dumbbell', 'treadmill': 'treadmill', 'captain': 'captain', 'trashcan': 'trashcan', 'chair': 'chair', 'human': 'human', 'meteor': 'meteor' };
    for (const [slug, def] of Object.entries(j)) {
      const key = map[slug];
      if (!key) continue;
      const imgs = await Promise.all(def.frames.map(src => loadImage('assets/fx/' + src, { fallback: false })));
      const loaded = imgs.filter(Boolean);
      // مفيش رسم غير لما كل فريمات المؤثر تتحمّل — مجموعة ناقصة بتطلع مربعات ملهاش معنى
      FXS[key] = loaded.length === def.frames.length ? loaded : [];
      FXS[key].fps = def.fps || 12;
      FXS[key].canvas = def.canvas || 192;
    }
    FXS.ready = true;
  } catch (e) { FXS.ready = false; }
}
function spawnHitFx(tier, x, y, size, anchor = 'center') {
  const set = FXS[tier];
  if (!set || !set.length) return false;
  FX.sprites.push({ set, x, y, t: 0, fps: set.fps || 12, size, anchor });
  return true;
}

function spawnDust(x, y, n = 6) {
  n = Math.max(1, Math.round(n * QUAL.parts));
  for (let i = 0; i < n; i++) FX.parts.push({
    x: x + rnd(-22, 22), y: y - rnd(0, 8), vx: rnd(-90, 90), vy: rnd(-70, -10),
    life: rnd(0.25, 0.5), max: 0.5, r: rnd(2, 5), c: 'rgba(220,200,235,'
  });
}
function spawnSparks(x, y, dir, n = 12, color = '255,209,102') {
  n = Math.max(1, Math.round(n * QUAL.parts));
  for (let i = 0; i < n; i++) {
    const a = rnd(-0.9, 0.9);
    FX.parts.push({
      x, y: y + rnd(-16, 16), vx: dir * rnd(160, 520) * Math.cos(a), vy: rnd(-320, 260) * Math.sin(a) - 60,
      life: rnd(0.18, 0.42), max: 0.42, r: rnd(2, 5), c: `rgba(${color},`
    });
  }
}
function spawnRing(x, y, color = '255,209,102', r0 = 10, r1 = 130, dur = 0.32) {
  FX.rings.push({ x, y, r0, r1, life: dur, max: dur, color });
}
function spawnFloat(x, y, text, color = '#ffd166') {
  FX.floats.push({ x, y, text, life: 0.9, max: 0.9, color });
}

function updateFX(dt) {
  if (FX.parts.length > 300) FX.parts.splice(0, FX.parts.length - 300);
  FX.parts = FX.parts.filter(p => {
    p.life -= dt;
    p.vy += 1500 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    return p.life > 0;
  });
  FX.rings = FX.rings.filter(r => (r.life -= dt) > 0);
  FX.floats = FX.floats.filter(f => { f.life -= dt; f.y -= 60 * dt; return f.life > 0; });
  FX.sprites = FX.sprites.filter(s => { s.t += dt; return s.t * s.fps < s.set.length; });
}

function drawFX(ctx) {
  ctx.save();
  for (const s of FX.sprites) {
    const idx = Math.min(s.set.length - 1, Math.floor(s.t * s.fps));
    const im = s.set[idx];
    if (!im) continue;
    const w = s.size, h = s.size * im.height / im.width;
    const y = s.anchor === 'bottom' ? s.y - h : s.y - h / 2;
    ctx.globalAlpha = 1;
    ctx.drawImage(im, s.x - w / 2, y, w, h);
  }
  for (const p of FX.parts) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.c + a.toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * a, 0, 7); ctx.fill();
  }
  for (const r of FX.rings) {
    const k = 1 - r.life / r.max;
    ctx.strokeStyle = `rgba(${r.color},${(1 - k) * 0.9})`;
    ctx.lineWidth = 6 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(r.x, r.y, lerp(r.r0, r.r1, k), 0, 7); ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  for (const f of FX.floats) {
    const a = clamp(f.life / f.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.font = '900 40px Cairo, sans-serif';
    ctx.fillStyle = f.color;
    ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 6;
    ctx.strokeText(f.text, f.x, f.y); ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/* ---------- الحلبة ---------- */
const ARENA = { built: false, buildings: [], crowd: [], motes: [] };

function buildArena() {
  const r = mulberry(20261212);
  ARENA.buildings = [];
  let x = -40;
  while (x < VW + 60) {
    const w = 40 + r() * 90, h = 90 + r() * 210;
    ARENA.buildings.push({ x, w, h, win: Math.floor(r() * 3) });
    x += w + 6 + r() * 18;
  }
  ARENA.crowd = [];
  for (let i = 0; i < 90; i++) ARENA.crowd.push({ x: r() * VW, y: 452 + r() * 46, s: 12 + r() * 16, ph: r() * 6.28, sp: 0.6 + r() * 1.4 });
  ARENA.motes = [];
  for (let i = 0; i < 46; i++) ARENA.motes.push({ x: r() * VW, y: r() * VH, sp: 6 + r() * 22, s: 0.6 + r() * 1.8, ph: r() * 6.28 });
  ARENA.built = true;
}
function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

async function loadFrameSets() {
  let idx = null;
  try {
    const inline = window.__INLINE && window.__INLINE.framesIndex;
    idx = inline || await (await fetch('assets/frames/index.json?v=' + BUILD, { cache: 'no-cache' })).json();
  } catch (e) { return; }                       // مفيش فريمات: نكمل بالأطلس
  if (!idx || !idx.characters) return;
  const base = idx.base || 'assets/frames/';
  const anchor = idx.anchor || [128, 252];
  ASSETS.framesAnchor = anchor;
  const loadImg = (src) => loadImage(src, { fallback: false, timeout: 15000 });
  const jobs = [];
  ASSETS.framesOnly = ASSETS.framesOnly || {};
  ASSETS.frameWait = ASSETS.frameWait || {};
  for (const [cid, ch] of Object.entries(idx.characters)) {
    ASSETS.frames[cid] = {};
    if (ch.framesOnly) ASSETS.framesOnly[cid] = true;   // شخصية كل حركاتها من فريماتها هي
    let markDone; ASSETS.frameWait[cid] = new Promise(r => { markDone = r; });
    const mine = [];
    for (const [mv, m] of Object.entries(ch.moves || {})) {
      const job = ((async () => {
        // كل فريم ممكن يكون صورة مستقلة بمقاسها وارتكازها، أو اسم ملف بسيط
        const list = m.frames || [];
        const imgs = await Promise.all(list.map(f => loadImg(base + cid + '/' + (typeof f === 'string' ? f : f.file) + '?v=' + BUILD)));
        if (!imgs.length || imgs.some(i => !i)) return;      // مجموعة ناقصة: نسيب الأطلس لهذه الحركة
        const fps = m.fps || 10, loop = !!m.loop;
        const frame_ms = imgs.map(() => 1000 / fps);
        const frames = imgs.map((im, i) => {
          const f = list[i];
          if (typeof f === 'string') return { img: im, ax: anchor[0], ay: anchor[1], w: im.width, h: im.height };
          return { img: im, ax: f.ax, ay: f.ay, w: f.w || im.width, h: f.h || im.height };
        });
        ASSETS.frames[cid][mv] = {
          frames, loop, fps, frame_ms, dur: frame_ms.reduce((a, b) => a + b, 0),
          scale: ch.scale || (ch.height ? ((ASSETS.roster[cid] && ASSETS.roster[cid].h) || ch.height) / ch.height : 1)
        };
      })());
      mine.push(job);
    }
    jobs.push(Promise.all(mine).then(() => markDone(true)));
  }
  // فريمات السكنات: نفس أسماء الحركات و نفس الارتكاز، الصور بس من فولدر السكن
  const skinDefs = (idx && idx.skins) || (window.__INLINE && window.__INLINE.skins) || null;
  if (skinDefs) {
    ASSETS.skinFrames = ASSETS.skinFrames || {};
    for (const [cid, list] of Object.entries(skinDefs)) {
      const ch = idx.characters[cid];
      if (!ch || !ch.moves || !list) continue;
      SKINS.defs[cid] = list;
      ASSETS.skinFrames[cid] = ASSETS.skinFrames[cid] || {};
      for (const [sid, sk] of Object.entries(list)) {
        jobs.push((async () => {
          const dir = (sk && sk.dir) || (cid + '-' + sid);
          const firstMv = ch.moves.idle ? 'idle' : Object.keys(ch.moves)[0];
          const firstF = ch.moves[firstMv] && ch.moves[firstMv].frames && ch.moves[firstMv].frames[0];
          if (!firstF) return;
          // فحص سريع: لو أول فريم مش موجود، السكن لسه مش متولّد — منعملش ٧٠ طلب فاشل
          const probe = await loadImg(base + dir + '/' + (typeof firstF === 'string' ? firstF : firstF.file) + '?v=' + BUILD);
          if (!probe) return;
          const out = {};
          for (const [mv, m] of Object.entries(ch.moves)) {
            const list2 = m.frames || [];
            const imgs = await Promise.all(list2.map(f => loadImg(base + dir + '/' + (typeof f === 'string' ? f : f.file) + '?v=' + BUILD)));
            if (!imgs.length || imgs.some(i => !i)) continue;
            const fps = m.fps || 10, loop = !!m.loop;
            const frame_ms = imgs.map(() => 1000 / fps);
            const frames = imgs.map((im, i) => {
              const f = list2[i];
              if (typeof f === 'string') return { img: im, ax: anchor[0], ay: anchor[1], w: im.width, h: im.height };
              return { img: im, ax: f.ax, ay: f.ay, w: f.w || im.width, h: f.h || im.height };
            });
            out[mv] = {
              frames, loop, fps, frame_ms, dur: frame_ms.reduce((a, b) => a + b, 0),
              scale: ch.scale || (ch.height ? ((ASSETS.roster[cid] && ASSETS.roster[cid].h) || ch.height) / ch.height : 1)
            };
          }
          if (out.idle) ASSETS.skinFrames[cid][sid] = out;
        })());
      }
    }
  }
  await Promise.all(jobs);
}

function drawStage(ctx, t, stage) {
  const img = stage && ASSETS.stageImgs[stage.id];
  if (!img) return drawArena(ctx, t);
  // تغطية الشاشة مع الحفاظ على النسب
  let sc, oy;
  if (stage.ground) {
    // خط الأرض اللي في الصورة بيتظبط على خط أرض اللعبة (GROUND)
    sc = Math.max(VW / img.width, GROUND / stage.ground);
    oy = GROUND - stage.ground * sc;
  } else {
    sc = Math.max(VW / img.width, VH / img.height);
    oy = VH - img.height * sc;
  }
  const w = img.width * sc, h = img.height * sc;
  ctx.drawImage(img, (VW - w) / 2, oy, w, h);
  // جو
  const warm = ctx.createRadialGradient(VW / 2, GROUND - 120, 60, VW / 2, GROUND - 60, VW * 0.7);
  warm.addColorStop(0, 'rgba(255,190,110,.10)');
  warm.addColorStop(1, 'rgba(60,10,40,0)');
  ctx.fillStyle = warm; ctx.fillRect(0, 0, VW, VH);
  // خط الأرض
  ctx.strokeStyle = 'rgba(255,220,150,.18)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, GROUND + 6); ctx.lineTo(VW, GROUND + 6); ctx.stroke();
  // غبار خفيف
  if (!ARENA.built) buildArena();
  for (const m of ARENA.motes) {
    const y = (m.y - t * m.sp * 0.6) % VH;
    const yy = y < 0 ? y + VH : y;
    ctx.fillStyle = `rgba(255,220,170,${0.05 + 0.06 * Math.sin(t + m.ph)})`;
    ctx.beginPath(); ctx.arc(m.x + Math.sin(t * 0.5 + m.ph) * 12, yy, m.s * 0.8, 0, 7); ctx.fill();
  }
}

function drawArena(ctx, t) {
  if (!ARENA.built) buildArena();
  // سما
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#160a24');
  sky.addColorStop(0.45, '#3d1245');
  sky.addColorStop(0.78, '#7d1b52');
  sky.addColorStop(1, '#b8246b');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, VW, GROUND);

  // قمر / وهج
  const mx = 980, my = 150;
  const glow = ctx.createRadialGradient(mx, my, 10, mx, my, 300);
  glow.addColorStop(0, 'rgba(255,190,230,.55)');
  glow.addColorStop(0.35, 'rgba(255,120,190,.18)');
  glow.addColorStop(1, 'rgba(255,80,160,0)');
  ctx.fillStyle = glow; ctx.fillRect(mx - 320, my - 320, 640, 640);
  ctx.fillStyle = '#ffe6f4';
  ctx.beginPath(); ctx.arc(mx, my, 52, 0, 7); ctx.fill();

  // عمارات
  for (const b of ARENA.buildings) {
    ctx.fillStyle = '#200e2b';
    ctx.fillRect(b.x, 470 - b.h, b.w, b.h + 40);
    ctx.fillStyle = 'rgba(255,120,190,.16)';
    for (let wy = 470 - b.h + 14; wy < 460; wy += 26) {
      for (let wx = b.x + 8; wx < b.x + b.w - 8; wx += 18) {
        if ((wx * 7 + wy * 13) % 5 < 2) ctx.fillRect(wx, wy, 7, 10);
      }
    }
  }

  // جمهور
  for (const c of ARENA.crowd) {
    const bob = Math.sin(t * c.sp + c.ph) * 3;
    ctx.fillStyle = '#170a20';
    ctx.beginPath(); ctx.arc(c.x, c.y + bob, c.s * 0.5, 0, 7); ctx.fill();
    ctx.fillRect(c.x - c.s * 0.5, c.y + bob + c.s * 0.3, c.s, c.s * 0.9);
  }
  // حاجز
  ctx.fillStyle = '#0d0512'; ctx.fillRect(0, 500, VW, 12);
  ctx.fillStyle = 'rgba(255,95,168,.35)'; ctx.fillRect(0, 500, VW, 3);

  // أرضية
  const fl = ctx.createLinearGradient(0, 512, 0, VH);
  fl.addColorStop(0, '#2a1136');
  fl.addColorStop(0.5, '#1b0a26');
  fl.addColorStop(1, '#0d0413');
  ctx.fillStyle = fl; ctx.fillRect(0, 512, VW, VH - 512);
  // خطوط منظورية
  ctx.save();
  ctx.strokeStyle = 'rgba(255,95,168,.12)'; ctx.lineWidth = 2;
  for (let i = -6; i <= 6; i++) {
    const x = VW / 2 + i * 150;
    ctx.beginPath(); ctx.moveTo(VW / 2 + i * 40, 512); ctx.lineTo(x * 1.35 - VW * 0.18, VH); ctx.stroke();
  }
  for (let i = 0; i < 5; i++) {
    const y = 512 + Math.pow(i / 5, 1.7) * (VH - 512);
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VW, y); ctx.stroke();
  }
  ctx.restore();
  // خط الأرض
  ctx.strokeStyle = 'rgba(255,209,102,.22)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, GROUND + 6); ctx.lineTo(VW, GROUND + 6); ctx.stroke();

  // كشافات
  for (const [sx, dir] of [[210, 1], [1070, -1]]) {
    const sway = Math.sin(t * 0.6 + sx) * 26;
    const g = ctx.createLinearGradient(sx, 0, sx + sway * 3, GROUND);
    g.addColorStop(0, 'rgba(255,220,240,.18)');
    g.addColorStop(1, 'rgba(255,120,190,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(sx - 16, 0); ctx.lineTo(sx + 16, 0);
    ctx.lineTo(sx + sway + 210 * dir, GROUND); ctx.lineTo(sx + sway - 210 * dir, GROUND);
    ctx.closePath(); ctx.fill();
  }

  // ذرات
  for (const m of ARENA.motes) {
    const y = (m.y - t * m.sp) % VH;
    const yy = y < 0 ? y + VH : y;
    ctx.fillStyle = `rgba(255,200,235,${0.10 + 0.12 * Math.sin(t + m.ph)})`;
    ctx.beginPath(); ctx.arc(m.x + Math.sin(t * 0.7 + m.ph) * 14, yy, m.s, 0, 7); ctx.fill();
  }
}

/* ---------- القطة الطايرة ---------- */
class CodeShot {
  constructor(owner) {
    this.owner = owner;
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 90;
    this.y = owner.y - owner.bodyH * 0.6;
    this.vx = owner.facing * 780;
    this.t = 0;
    this.spin = 0;
    this.dead = false;
    this.hit = false;
    this.trail = [];
    SFX.play('special2');
  }
  explode(match, opp, didBlock) {
    spawnRing(this.x, this.y, '120,255,180', 10, 90, 0.3);
    spawnSparks(this.x, this.y, this.facing, 16, '120,255,180');
    spawnSparks(this.x, this.y, -this.facing, 10, '255,255,255');
    if (opp) {
      const dmg = opp.takeHit({ dmg: 12, hitstun: 0.34, knock: 230, launch: 0, meter: 0 }, this.owner, didBlock);
      this.owner.meter = clamp(this.owner.meter + 10, 0, 100);
      const box = { x: this.x - 50, y: this.y - 50, w: 100, h: 100 };
      if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: 12 }, dmg, box, true); }
      else match.onBlock(this.owner, opp, box);
    }
  }
  update(dt, opp, match) {
    this.t += dt; this.spin += dt * 9;
    this.x += this.vx * dt;
    this.y += Math.sin(this.t * 7) * 14 * dt;
    this.trail.push({ x: this.x, y: this.y, l: 1 });
    if (this.trail.length > 10) this.trail.shift();
    for (const p of this.trail) p.l -= dt * 3.2;
    if (!this.hit) {
      const box = { x: this.x - 42, y: this.y - 42, w: 84, h: 84 };
      if (opp && rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);   // اللي بيتصد لازم يكون قدام وش الخصم
        const didBlock = opp.blocking && opp.onGround && facingThem;
        this.explode(match, opp, didBlock);
        this.dead = true;
      }
    }
    if (this.x < -90 || this.x > VW + 90 || this.t > 2.6) { if (!this.hit) this.explode(match, null, false); this.dead = true; }
  }
  draw(ctx) {
    for (const p of this.trail) {
      if (p.l <= 0) continue;
      ctx.fillStyle = `rgba(120,255,180,${p.l * 0.25})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, 10 * p.l, 0, 7); ctx.fill();
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.spin * this.facing);
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 58);
    g.addColorStop(0, 'rgba(120,255,180,.55)');
    g.addColorStop(1, 'rgba(120,255,180,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 58, 0, 7); ctx.fill();
    const r = 26;
    ctx.fillStyle = '#0d1a16';
    ctx.strokeStyle = '#6dffb0'; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-r, -r); ctx.lineTo(r, -r); ctx.lineTo(r, r); ctx.lineTo(-r, r); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.rotate(-this.spin * this.facing);
    ctx.fillStyle = '#b6ffd6';
    ctx.font = 'bold 30px monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('</>', 0, 1);
    ctx.restore();
  }
}

class Cat {
  constructor(owner) {
    this.owner = owner;
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 90;
    this.y = owner.y - owner.bodyH * 0.82;   // القطة بتطير على وش الخصم
    this.vx = owner.facing * 720;
    this.t = 0;
    this.dead = false;
    this.hit = false;
    SFX.play('cat');
  }
  update(dt, opp, match) {
    this.t += dt;
    this.x += this.vx * dt;
    this.y += Math.sin(this.t * 10) * 22 * dt;
    if (!this.hit) {
      const box = { x: this.x - 40, y: this.y - 55, w: 80, h: 70 };
      if (opp && rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);   // اللي بيتصد لازم يكون قدام وش الخصم
        const didBlock = opp.blocking && opp.onGround && facingThem;
        const dmg = opp.takeHit({ dmg: 10, hitstun: 0.3, knock: 210, launch: 0, meter: 0 }, this.owner, didBlock);
        this.owner.meter = clamp(this.owner.meter + 10, 0, 100);
        if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: 10 }, dmg, box, true); }
        else match.onBlock(this.owner, opp, box);
        spawnRing(this.x, this.y, '255,160,60', 8, 60, 0.25);
        this.dead = true;
      }
    }
    if (this.x < -80 || this.x > VW + 80 || this.t > 2.4) this.dead = true;
  }
  draw(ctx) {
    // فريمات قطط مستقلة لو موجودة، وإلا الأطلس القديم
    const cf = ASSETS.frames && ASSETS.frames.cats && ASSETS.frames.cats.thrown;
    if (cf) {
      const n = cf.frames.length;
      const i = Math.min(n - 1, Math.floor(this.t * (cf.fps || 10)) % n);
      const fr = cf.frames[i];
      // الحجم: ٤٢٪ من طول الشخصية (اللي بيترسم بنفس الطول لكل الشخصيات) — مش رقم ثابت للأطلس القديم
      const catH = (ASSETS.maxH || 186) * S * 0.42;
      const sc = (catH / (cf.contentH || 240)) * (cf.scale || 1) * (cf.fs || 1);
      ctx.save();
      ctx.translate(this.x, this.y);
      if (this.facing < 0) ctx.scale(-1, 1);
      ctx.rotate(Math.sin(this.t * 14) * 0.12);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
      ctx.restore();
    } else {
    const cm = ASSETS.cats.thrown || ASSETS.cats[Object.keys(ASSETS.cats)[3]];
    if (!cm) return;
    const idx = Math.min(cm.frame_ms.length - 1, Math.floor((this.t * 1000) / cm.frame_ms[0]) % cm.frame_ms.length);
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing < 0) ctx.scale(-1, 1);
    ctx.rotate(Math.sin(this.t * 14) * 0.12);
    const sc = 1.15;
    if (ASSETS.cats.img && ASSETS.cats.img.width) ctx.drawImage(ASSETS.cats.img, idx * 256, cm.row * 256, 256, 256, -128 * sc, -230 * sc, 256 * sc, 256 * sc);
    ctx.restore();
    }
    // خط سرعة
    ctx.strokeStyle = 'rgba(255,190,120,.35)'; ctx.lineWidth = 3;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(this.x - this.facing * i * 26, this.y - 40 + i * 6);
      ctx.lineTo(this.x - this.facing * (i * 26 + 16), this.y - 40 + i * 6);
      ctx.stroke();
    }
  }
}

/* ---------- الثعلب المرمي (مهارة ١ بتاعة فوكس) ---------- */
class FoxShot {
  constructor(owner) {
    this.owner = owner;
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 96;
    this.y = owner.y - owner.bodyH * 0.86;
    this.vx = owner.facing * 700;
    this.t = 0;
    this.dead = false;
    this.hit = false;
    this.spin = 0;
    this.life = 1.6;
  }
  update(dt, opp, match) {
    this.t += dt;
    this.x += this.vx * dt;
    this.y += Math.sin(this.t * 9) * 26 * dt;
    this.spin = Math.sin(this.t * 12) * 0.10;
    if (!this.hit) {
      const box = { x: this.x - 52, y: this.y - 62, w: 104, h: 90 };
      if (opp && rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);
        const didBlock = opp.blocking && opp.onGround && facingThem;
        const dmg = opp.takeHit({ dmg: 14, hitstun: 0.38, knock: 300, launch: 0, meter: 0 }, this.owner, didBlock);
        this.owner.meter = clamp(this.owner.meter + 12, 0, 100);
        if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: 14 }, dmg, box, true); }
        else match.onBlock(this.owner, opp, box);
        spawnRing(this.x, this.y, '255,140,60', 9, 70, 0.25);
        this.dead = true;
      }
    }
    if (this.x < -90 || this.x > VW + 90 || this.t > this.life) this.dead = true;
  }
  draw(ctx) {
    const cf = ASSETS.frames && ASSETS.frames.cats && ASSETS.frames.cats.foxthrown;
    if (!cf) return;
    const fr = cf.frames[0];
    const targetH = (ASSETS.maxH || 186) * S * 0.38;   // ثعلب صغير واضح في الهوا (أكبر من القطة شوية)
    const sc = targetH / fr.h;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing < 0) ctx.scale(-1, 1);
    ctx.rotate(this.spin);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,150,70,.40)'; ctx.lineWidth = 3;
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(this.x - this.facing * i * 26, this.y - 34 + i * 5);
      ctx.lineTo(this.x - this.facing * (i * 26 + 16), this.y - 34 + i * 5);
      ctx.stroke();
    }
  }
}

/* ---------- حجر داكي (بروجيكتايل بقوس) ---------- */
const THROW_KINDS = ['rock', 'chair', 'trashcan', 'human'];
const THROW_SIZE = { rock: 78, chair: 104, trashcan: 96, human: 184 };
class Orb {
  constructor(owner, color) {
    this.owner = owner;
    this.color = color || 'blue';
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 70;
    this.y = owner.y - owner.bodyH * 0.72;
    this.vx = owner.facing * 720;
    this.t = 0; this.dead = false; this.hit = false;
    this.rgb = this.color === 'purple' ? '178,110,255' : '90,180,255';
    SFX.play(this.color === 'purple' ? 'special2' : 'special1');
  }
  update(dt, opp, match) {
    this.t += dt;
    this.x += this.vx * dt;
    if (Math.random() < 0.7) FX.parts.push({ x: this.x, y: this.y + rnd(-10, 10), vx: rnd(-40, 40), vy: rnd(-40, 40), life: rnd(0.12, 0.28), max: 0.28, r: rnd(2, 5), c: 'rgba(' + this.rgb + ',' });
    if (!this.hit && opp) {
      const box = { x: this.x - 34, y: this.y - 34, w: 68, h: 68 };
      if (rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);
        const didBlock = opp.blocking && opp.onGround && facingThem;
        const dmg = this.color === 'purple' ? 15 : 13;
        const dealt = opp.takeHit({ dmg, hitstun: 0.45, knock: 320, launch: 150, meter: 0 }, this.owner, didBlock);
        this.owner.meter = clamp(this.owner.meter + 10, 0, 100);
        const b = { x: this.x - 40, y: this.y - 40, w: 80, h: 80 };
        if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg }, dealt, b, true); }
        else match.onBlock(this.owner, opp, b);
        spawnSparks(this.x, this.y, this.facing, 14, this.rgb);
        spawnRing(this.x, this.y, this.rgb, 10, 110, 0.3);
        this.dead = true;
      }
    }
    if (this.x < -80 || this.x > VW + 80) this.dead = true;
  }
  draw(ctx) {
    const pulse = 1 + Math.sin(this.t * 22) * 0.12;
    const r = 26 * pulse;
    ctx.save();
    const g = ctx.createRadialGradient(this.x, this.y, 2, this.x, this.y, r * 2.1);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(' + this.rgb + ',0.90)');
    g.addColorStop(1, 'rgba(' + this.rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(this.x, this.y, r * 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath(); ctx.arc(this.x, this.y, r * 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

/* كاميهاميها: شعاع أزرق طويل من الإيدين */
class Beam {
  constructor(owner) {
    this.owner = owner;
    this.facing = owner.facing;
    this.t = 0; this.dead = false; this.hit = false;
    this.x0 = owner.x + owner.facing * 62;
    this.y = owner.y - owner.bodyH * 0.72;
    this.len = 0; this.maxLen = VW * 0.92; this.dur = 0.62;
    this.rgb = '90,180,255';
    SFX.play('special1');
  }
  update(dt, opp, match) {
    this.t += dt;
    this.len = this.maxLen * Math.min(1, this.t / 0.11);
    if (Math.random() < 0.9) {
      const px = this.x0 + this.facing * Math.random() * this.len;
      FX.parts.push({ x: px, y: this.y + rnd(-18, 18), vx: this.facing * rnd(60, 240), vy: rnd(-70, 70), life: rnd(0.10, 0.26), max: 0.26, r: rnd(2, 6), c: 'rgba(' + this.rgb + ',' });
    }
    if (!this.hit && opp && this.t > 0.06) {
      const x2 = this.x0 + this.facing * this.len;
      const box = { x: Math.min(this.x0, x2), y: this.y - 42, w: Math.abs(x2 - this.x0), h: 84 };
      if (rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x0 > opp.x) || (opp.facing < 0 && this.x0 < opp.x);
        const didBlock = opp.blocking && opp.onGround && facingThem;
        const dealt = opp.takeHit({ dmg: ATK.special1abdel.dmg, hitstun: 0.60, knock: 420, launch: 120, meter: 0 }, this.owner, didBlock);
        this.owner.meter = clamp(this.owner.meter + 14, 0, 100);
        const b = { x: opp.x - 50, y: opp.y - opp.bodyH, w: 100, h: opp.bodyH };
        if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: ATK.special1abdel.dmg }, dealt, b, true); }
        else match.onBlock(this.owner, opp, b);
        spawnSparks(opp.x, this.y, this.facing, 28, this.rgb);
        spawnRing(opp.x, this.y, this.rgb, 14, 200, 0.4);
        if (match) { match.shake = 18; match.shakeT = 0.3; }
      }
    }
    if (this.t > this.dur) this.dead = true;
  }
  draw(ctx) {
    const fade = this.t < 0.11 ? this.t / 0.11 : Math.max(0, 1 - (this.t - 0.11) / (this.dur - 0.11));
    if (fade <= 0) return;
    const h = 52 * (0.65 + 0.35 * fade);
    const x1 = this.x0, x2 = this.x0 + this.facing * this.len;
    ctx.save();
    const g = ctx.createLinearGradient(x1, this.y, x2, this.y);
    g.addColorStop(0, 'rgba(200,240,255,' + (0.95 * fade) + ')');
    g.addColorStop(0.65, 'rgba(' + this.rgb + ',' + (0.85 * fade) + ')');
    g.addColorStop(1, 'rgba(' + this.rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(x1, this.y - h); ctx.lineTo(x2, this.y - h * 0.42); ctx.lineTo(x2, this.y + h * 0.42); ctx.lineTo(x1, this.y + h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,' + (0.92 * fade) + ')';
    ctx.beginPath(); ctx.moveTo(x1, this.y - h * 0.30); ctx.lineTo(x2, this.y - h * 0.13); ctx.lineTo(x2, this.y + h * 0.13); ctx.lineTo(x1, this.y + h * 0.30); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(x1, this.y, h * 0.55, 0, Math.PI * 2); ctx.fillStyle = 'rgba(210,245,255,' + (0.9 * fade) + ')'; ctx.fill();
    ctx.restore();
  }
}

/* كي بلاست صغير سريع */
class KiBlast {
  constructor(owner) {
    this.owner = owner;
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 66;
    this.y = owner.y - owner.bodyH * 0.72;
    this.vx = owner.facing * 780;
    this.t = 0; this.dead = false; this.hit = false;
    this.rgb = '120,200,255';
    SFX.play('special2');
  }
  update(dt, opp, match) {
    this.t += dt;
    this.x += this.vx * dt;
    if (Math.random() < 0.6) FX.parts.push({ x: this.x, y: this.y + rnd(-6, 6), vx: rnd(-30, 30), vy: rnd(-30, 30), life: rnd(0.08, 0.18), max: 0.18, r: rnd(1, 3), c: 'rgba(' + this.rgb + ',' });
    if (!this.hit && opp) {
      const box = { x: this.x - 16, y: this.y - 16, w: 32, h: 32 };
      if (rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);
        const didBlock = opp.blocking && opp.onGround && facingThem;
        const dealt = opp.takeHit({ dmg: ATK.special2abdel.dmg, hitstun: 0.26, knock: 140, launch: 40, meter: 0 }, this.owner, didBlock);
        this.owner.meter = clamp(this.owner.meter + 6, 0, 100);
        const b = { x: this.x - 24, y: this.y - 24, w: 48, h: 48 };
        if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: ATK.special2abdel.dmg }, dealt, b, true); }
        else match.onBlock(this.owner, opp, b);
        spawnSparks(this.x, this.y, this.facing, 8, this.rgb);
        this.dead = true;
      }
    }
    if (this.x < -60 || this.x > VW + 60) this.dead = true;
  }
  draw(ctx) {
    const r = 13;
    ctx.save();
    const g = ctx.createRadialGradient(this.x, this.y, 1, this.x, this.y, r * 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.4, 'rgba(' + this.rgb + ',0.85)');
    g.addColorStop(1, 'rgba(' + this.rgb + ',0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(this.x, this.y, r * 2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

class Rock {
  constructor(owner, kind) {
    this.owner = owner;
    this.kind = kind || 'rock';
    this.facing = owner.facing;
    this.x = owner.x + owner.facing * 84;
    this.y = owner.y - owner.bodyH * 0.78;
    this.vx = owner.facing * 660;
    this.vy = -170;
    this.t = 0;
    this.spin = 0;
    this.dead = false;
    this.hit = false;
    SFX.play('special2');
  }
  explode(match, opp, didBlock) {
    spawnDust(this.x, this.y + 26, 9);
    spawnSparks(this.x, this.y, this.facing, 12, '208,196,176');
    spawnRing(this.x, this.y, '214,204,186', 8, 84, 0.26);
    spawnHitFx('spark-light', this.x, this.y, 130);
    if (opp) {
      const dmg = opp.takeHit({ dmg: 14, hitstun: 0.42, knock: 300, launch: 140, meter: 0 }, this.owner, didBlock);
      this.owner.meter = clamp(this.owner.meter + 10, 0, 100);
      const box = { x: this.x - 46, y: this.y - 46, w: 92, h: 92 };
      if (!didBlock) { this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4; match.onHit(this.owner, opp, { dmg: 14 }, dmg, box, true); }
      else match.onBlock(this.owner, opp, box);
    }
  }
  update(dt, opp, match) {
    this.t += dt; this.spin += dt * 13;
    this.vy += 1500 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    if (Math.random() < 0.4) FX.parts.push({ x: this.x - this.facing * 12, y: this.y + rnd(-8, 8), vx: rnd(-40, 40), vy: rnd(-30, 10), life: rnd(0.15, 0.3), max: 0.3, r: rnd(1, 3), c: 'rgba(210,200,182,' });
    if (!this.hit) {
      const box = { x: this.x - 38, y: this.y - 38, w: 76, h: 76 };
      if (opp && rectHit(box, opp.hurtbox())) {
        this.hit = true;
        const facingThem = (opp.facing > 0 && this.x > opp.x) || (opp.facing < 0 && this.x < opp.x);
        const didBlock = opp.blocking && opp.onGround && facingThem;
        this.explode(match, opp, didBlock);
        this.dead = true;
        return;
      }
    }
    if (this.y >= GROUND - 4) { this.y = GROUND - 4; if (!this.hit) this.explode(match, null, false); this.dead = true; return; }
    if (this.x < -90 || this.x > VW + 90 || this.t > 3) this.dead = true;
  }
  draw(ctx) {
    const set = FXS[this.kind] || FXS.rock;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing < 0) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = false;
    if (set && set.length) {
      const im = set[Math.floor(this.t * (set.fps || 14)) % set.length];
      const size = THROW_SIZE[this.kind] || 92;
      const hh = size * (im.height / im.width);
      ctx.rotate(this.spin * 0.5);
      ctx.drawImage(im, -size / 2, -hh / 2, size, hh);
    } else {
      ctx.fillStyle = '#8f8a83'; ctx.strokeStyle = '#1b1a22'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
}

// دمبل مازن: نفس فيزياء الصخرة بتاعة داكي، بس الرسمة عرضية و بتلف
class Dumbbell extends Rock {
  draw(ctx) {
    const set = FXS.dumbbell;
    ctx.save();
    ctx.translate(this.x, this.y);
    if (this.facing < 0) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = false;
    if (set && set.length) {
      const im = set[0];
      const w = 116, h = w * (im.height / im.width);
      ctx.rotate(this.spin * 0.8);
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
    } else {
      ctx.fillStyle = '#6f6a63'; ctx.strokeStyle = '#1b1a22'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.rect(-40, -10, 80, 20); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
}

/* ---------- نيزك التميت بتاع داكي ---------- */
class Meteor {
  constructor(owner, targetX) {
    this.owner = owner;
    this.facing = owner.facing;
    this.x = targetX;
    this.y = -320;
    this.vy = 520;
    this.t = 0;
    this.impacted = false;
    this.dead = false;
    this.flash = 0;
    SFX.play('ultimate');
  }
  impact(match, opp) {
    this.impacted = true;
    this.flash = 0.32;
    match.shake = 34; match.shakeT = 0.42;
    spawnHitFx('spark-ult', this.x, GROUND - 90, 420);
    spawnDust(this.x, GROUND, 16);
    spawnSparks(this.x, GROUND - 60, 1, 26, '255,196,92');
    spawnSparks(this.x, GROUND - 60, -1, 26, '255,196,92');
    spawnRing(this.x, GROUND - 40, '255,180,80', 20, 300, 0.4);
    spawnRing(this.x, GROUND - 40, '255,240,200', 10, 190, 0.28);
    const opp2 = opp && !opp.dead ? opp : null;
    if (opp2 && Math.abs(opp2.x - this.x) < 210) {
      const facingThem = (opp2.facing > 0 && this.x > opp2.x) || (opp2.facing < 0 && this.x < opp2.x);
      const didBlock = opp2.blocking && opp2.onGround && facingThem;
      const data = { dmg: 30, hitstun: 0.85, knock: 520, launch: 420, meter: 0, ult: true, heavy: true };
      const dmg = opp2.takeHit(data, this.owner, didBlock);
      const box = { x: this.x - 190, y: GROUND - 240, w: 380, h: 240 };
      if (!didBlock) {
        this.owner.combo = Math.min(6, this.owner.combo + 1); this.owner.comboTimer = 1.4;
        match.onHit(this.owner, opp2, data, dmg, box, true);
      } else match.onBlock(this.owner, opp2, box);
    }
  }
  update(dt, opp, match) {
    this.t += dt;
    if (this.flash > 0) this.flash -= dt;
    if (!this.impacted) {
      this.vy += 2600 * dt;
      this.y += this.vy * dt;
      for (let i = 0; i < 3; i++) FX.parts.push({ x: this.x + rnd(-26, 26), y: this.y - rnd(0, 40), vx: rnd(-60, 60), vy: rnd(-160, -40), life: rnd(0.2, 0.45), max: 0.45, r: rnd(3, 8), c: 'rgba(255,150,60,' });
      if (this.y >= GROUND - 46) { this.y = GROUND - 46; this.impact(match, opp); }
    } else if (this.t > 0.45 + 0.0 && this.flash <= 0) {
      this.dead = true;
    }
  }
  draw(ctx) {
    const set = (FXS.meteor && FXS.meteor.length) ? FXS.meteor : FXS.rock;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.imageSmoothingEnabled = false;
    const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 130);
    g.addColorStop(0, 'rgba(255,170,70,.55)');
    g.addColorStop(1, 'rgba(255,120,40,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 130, 0, 7); ctx.fill();
    if (set && set.length) {
      const im = set[Math.floor(this.t * 18) % set.length];
      const size = 300;
      ctx.rotate(Math.sin(this.t * 9) * 0.25);
      ctx.drawImage(im, -size / 2, -size / 2, size, size);
    } else {
      ctx.fillStyle = '#8f8a83'; ctx.beginPath(); ctx.arc(0, 0, 62, 0, 7); ctx.fill();
    }
    ctx.restore();
    if (this.flash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, this.flash * 2.4);
      ctx.fillStyle = 'rgba(255,236,190,.9)';
      ctx.beginPath(); ctx.arc(this.x, GROUND - 60, 150 * (1 - this.flash), 0, 7); ctx.fill();
      ctx.restore();
    }
  }
}

/* ==========================================================================
   6) الكمبيوتر
   ========================================================================== */

const DIFF = {
  easy:   { react: 0.30, block: 0.16, aggro: 0.45, think: 0.30, sp: 0.14, ult: 0.30, dash: 0.10, retreat: 0.22 },
  normal: { react: 0.45, block: 0.38, aggro: 0.62, think: 0.20, sp: 0.26, ult: 0.55, dash: 0.18, retreat: 0.28 },
  hard:   { react: 0.62, block: 0.62, aggro: 0.80, think: 0.13, sp: 0.40, ult: 0.80, dash: 0.30, retreat: 0.34 }
};

class AI {
  constructor(level) {
    this.p = DIFF[level] || DIFF.normal;
    this.t = 0; this.mode = 'approach';
    this.atkCD = 0; this.spCD = 0; this.blockT = 0; this.jumpCD = 0;
  }
  update(f, opp, dt, match) {
    if (!f.canAct() || match.phase !== 'fight') { this.clear(f); return; }
    const inp = f.input;
    const dist = Math.abs(opp.x - f.x);
    const dir = Math.sign(opp.x - f.x) || 1;
    this.t -= dt; this.atkCD -= dt; this.spCD -= dt; this.jumpCD -= dt;

    // عقاب: الخصم لسه في ريكفري بعد ضربة اتصدّت → اضرب فوراً
    const punishWindow = (opp.atkCD > 0.04 || (opp.state === 'attack' && opp.mt > opp.moveLen * 0.55)) && dist < 250;
    if (punishWindow && this.atkCD <= 0 && Math.random() < 0.85) {
      this.clear(f);
      f.request('punch1');
      this.atkCD = 0.35 + Math.random() * 0.25;
      return;
    }
    // رد فعل للضربة: يدفع
    if (opp.isAttacking() && dist < 240 && this.blockT <= 0 && Math.random() < this.p.react) {
      this.blockT = 0.30 + Math.random() * 0.25;
    }
    if (this.blockT > 0) {
      this.blockT -= dt;
      this.clear(f);
      inp.down = true;
      return;
    }

    // قرار جديد كل شوية
    if (this.t <= 0) {
      this.t = this.p.think * (0.7 + Math.random() * 0.8);
      if (dist > 420) this.mode = Math.random() < 0.85 ? 'approach' : 'special';
      else if (dist > 240) this.mode = Math.random() < this.p.aggro ? 'approach' : (Math.random() < 0.5 ? 'special' : 'wait');
      else if (dist > 170) this.mode = Math.random() < this.p.aggro ? 'approach' : 'special';
      else this.mode = Math.random() < this.p.aggro ? 'attack' : (Math.random() < this.p.retreat ? 'retreat' : 'attack');
      if (f.hp < 30 && Math.random() < 0.35) this.mode = 'retreat';
    }

    this.clear(f);
    switch (this.mode) {
      case 'approach':
        inp[dir > 0 ? 'right' : 'left'] = true;
        if (dist > 300 && this.jumpCD <= 0 && Math.random() < 0.012) { inp.up = true; this.jumpCD = 1.6; }
        if (dist > 340 && Math.random() < this.p.dash * 0.04) f.request('dash');
        break;
      case 'retreat':
        inp[dir > 0 ? 'left' : 'right'] = true;
        break;
      case 'wait':
        if (Math.random() < 0.02) inp[dir > 0 ? 'right' : 'left'] = true;
        break;
      case 'special':
        if (f.meter >= 100 && dist < 270 && Math.random() < this.p.ult) { f.request('ultimate'); this.mode = 'approach'; }
        else if (this.spCD <= 0 && dist > 260) { f.request('special2'); this.spCD = 2.2 + Math.random(); this.mode = 'approach'; }
        else inp[dir > 0 ? 'right' : 'left'] = true;
        break;
      case 'attack':
        if (dist > 175) { inp[dir > 0 ? 'right' : 'left'] = true; }
        else if (this.atkCD <= 0) {
          if (f.meter >= 100 && Math.random() < this.p.ult * 0.5) f.request('ultimate');
          else if (Math.random() < this.p.sp * 0.5) f.request('special1');
          else f.request('punch1');
          this.atkCD = 0.28 + Math.random() * 0.35;
        }
        break;
    }
  }
  clear(f) {
    const i = f.input;
    i.left = i.right = i.up = i.down = false;
  }
}

/* ==========================================================================
   7) المباراة
   ========================================================================== */

class Match {
  constructor(cfg) {
    this.cfg = cfg;
    this.mode = cfg.mode || 'cpu';
    this.training = this.mode === 'training';
    this.net = this.mode === 'net' ? 'host' : this.mode === 'netguest' ? 'guest' : null;   // هوت سبوت
    this.p1 = new Fighter(cfg.p1, 400, 1, {});
    this.p2 = new Fighter(cfg.p2, 880, -1, { isCPU: cfg.mode === 'cpu', ai: cfg.mode === 'cpu' ? new AI(cfg.difficulty) : null });
    if (this.mode === 'training') { this.p2.isCPU = false; this.p2.ai = null; }
    this.cats = [];
    this.drowns = [];   // غرق الكود (التميت ليفو)
    this.scenes = [];   // مشاهد التميت (عربية فوكس / مراية أحمد)
    this.shake = 0; this.shakeT = 0;
    this.freeze = 0;
    this.round = 1;
    this.wins = [0, 0];
    this.needWins = cfg.rounds >= 3 ? 2 : 1;
    this.phase = 'intro';
    this.phaseT = 0;
    this.timer = 99;
    this.ann = null;
    this.paused = false;
    this.over = false;
    this.result = null;
    this.time = 0;
    this.koFlash = 0;
    this.stage = pickStage(cfg.stage);
    this.startRound(true);
  }

  startRound(first) {
    for (const f of [this.p1, this.p2]) {
      f.hp = f.maxhp; f.ghostHp = f.maxhp;
      f.meter = first ? 0 : Math.min(60, f.meter);
      f.x = f === this.p1 ? 400 : 880;
      f.y = GROUND; f.vx = 0; f.vy = 0; f.onGround = true;
      f.state = 'idle'; f.setMove('idle'); f.mt = 0;
      f.dead = false; f.hitstun = 0; f.combo = 0; f.blocking = false;
      f.facing = f === this.p1 ? 1 : -1;
      f.invuln = 0; f.dashCD = 0; f.queued.length = 0; f.afterimages.length = 0;
      f.act = null;
    }
    this.cats.length = 0;
    this.spawnProps();
    this.timer = 99;
    this.fin = null;                     // مشهد الفتاليتي/الفريندشيب
    this.finPrompted = false;
    this.training = this.mode === 'training';
    this.p2Responds = false;
    this.trainStats = { dmg: 0, hits: 0, move: '—' };
    this.phase = 'intro'; this.phaseT = 0;
    this.announce(this.wins[0] + this.wins[1] === 0 ? 'استعد' : `الجولة ${this.round}`, 1.0);
    SFX.play('round');
    // جملة بداية الجولة بصوت اللاعب (تتقال مرة واحدة في الماتش)
    if (first) {
      // التعريف بالنفس: بنستنى شوية لو الصوت لسه بيفتح (الطابور بيشغله أول ما يوصل)
      setTimeout(() => SFX.play('voice-' + this.p1.id + '-intro', { gain: 0.55 }), 250);
      setTimeout(() => SFX.play('voice-' + this.p2.id + '-intro', { gain: 0.55 }), 1500);
    }
    MUSIC.play('fight');
  }

  announce(text, dur = 1.2, sub = '') {
    this.ann = { text, sub, t: 0, dur };
  }

  /* عناصر المرحلة اللي بتترمي */
  spawnProps() {
    this.props = [];
    if (!PROPSET.ready) return;
    const kinds = [['chair', 'rock'], ['barrel', 'bottle'], ['chair', 'bottle'], ['barrel', 'rock']];
    const idx = Math.max(0, (ASSETS.stages || []).findIndex(s => s.id === (this.stage && this.stage.id)));
    const pick = kinds[idx % kinds.length];
    const xs = [250, 1030];
    pick.forEach((kind, i) => {
      if (!PROPSET[kind]) return;
      this.props.push({ kind, state: 'stand', x: xs[i], y: GROUND, t: 0, vx: 0, vy: 0, owner: null, face: 1 });
    });
  }
  tryGrab(f) {
    if (!this.props) return;
    // بيرمي اللي في إيده
    const held = this.props.find(p => p.state === 'held' && p.owner === f);
    if (held) {
      held.state = 'air'; held.vx = f.facing * 780; held.vy = -300; held.t = 0;
      held.owner = f; held.face = f.facing;
      SFX.play('dash');
      return;
    }
    if (!f.onGround) return;
    const near = this.props.find(p => p.state === 'stand' && Math.abs(p.x - f.x) < 95);
    if (near) { near.state = 'held'; near.owner = f; SFX.play('ui'); }
  }
  updateProps(dt) {
    if (!this.props) return;
    for (const p of this.props) {
      p.t += dt;
      if (p.state === 'held') {
        const o = p.owner;
        if (!o || o.state === 'ko' || o.dead) { p.state = 'stand'; p.owner = null; continue; }
        p.x = o.x + o.facing * 26; p.y = o.y - o.bodyH * 0.5;
      } else if (p.state === 'air') {
        p.vy += 1600 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const opp = p.owner === this.p1 ? this.p2 : this.p1;
        const hb = opp.hurtbox();
        if (opp.state !== 'ko' && rectHit({ x: p.x - 34, y: p.y - 34, w: 68, h: 68 }, hb)) {
          const dmg = opp.takeHit({ dmg: 14, hitstun: 0.5, knock: 320, launch: 260, meter: 12, blockstun: 0.2 }, p.owner, opp.blocking);
          this.onHit(p.owner, opp, { dmg: 14, heavy: true }, dmg, hb);
          p.state = 'break'; p.t = 0;
        } else if (p.y >= GROUND) { p.y = GROUND; p.state = 'break'; p.t = 0; }
        else if (p.x < 40 || p.x > VW - 40) { p.state = 'break'; p.t = 0; }
      } else if (p.state === 'break') {
        if (p.t > 3 / 8) { p.state = 'gone'; }
      }
    }
    this.props = this.props.filter(p => p.state !== 'gone');
  }
  drawProps(ctx, layer = 'back') {
    if (!this.props) return;
    for (const p of this.props) {
      const front = (p.state === 'held' || p.state === 'air');
      if ((layer === 'front') !== front) continue;
      const key = p.state === 'held' ? 'hold' : p.state;   // الحالة held = فريمات hold
      const set = PROPSET[p.kind] && PROPSET[p.kind][key];
      if (!set || !set.length) continue;
      let fr;
      if (p.state === 'air') fr = set[Math.floor(p.t * 12) % set.length];
      else if (p.state === 'break') fr = set[Math.min(set.length - 1, Math.floor(p.t * 8))];
      else fr = set[0];
      if (!fr) continue;
      const h = p.state === 'held' ? 150 : 196;
      const w = h * fr.w / fr.h;
      const bx = p.x - (fr.ax / fr.w) * w;
      const by = p.state === 'air' || p.state === 'break' ? p.y - (fr.ay / fr.h) * h : p.y - h;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (p.state === 'air') { ctx.translate(p.x, p.y); ctx.rotate(p.t * 9 * (p.face || 1)); ctx.drawImage(fr.img, -w / 2, -h / 2, w, h); }
      else ctx.drawImage(fr.img, bx, by, w, h);
      ctx.restore();
    }
  }

  spawnCat(f) { this.cats.push(new Cat(f)); }
  spawnFox(f) { this.cats.push(new FoxShot(f)); }
  spawnCode(f) { this.cats.push(new CodeShot(f)); }
  spawnRock(f) { this.cats.push(new Rock(f, THROW_KINDS[Math.floor(Math.random() * THROW_KINDS.length)])); }
  spawnDumbbell(f) { this.cats.push(new Dumbbell(f)); }
  spawnOrb(f, color) { this.cats.push(new Orb(f, color)); }
  spawnBeam(f) { this.cats.push(new Beam(f)); }
  spawnKiBurst(f) {
    for (let i = 0; i < 4; i++) {
      const b = new KiBlast(f);
      b.x = f.x + f.facing * (66 + i * 30);
      b.y = f.y - f.bodyH * 0.72 + (i % 2 ? -14 : 12);
      b.vx = f.facing * (780 + i * 55);
      this.cats.push(b);
    }
  }
  spawnMeteor(f) {
    const opp = f === this.p1 ? this.p2 : this.p1;
    this.cats.push(new Meteor(f, clamp(opp.x, 90, VW - 90)));
  }

  /* مشاهد التميت: عربية فوكس و مراية أحمد */
  startScene(attacker, kind) {
    const opp = attacker === this.p1 ? this.p2 : this.p1;
    if (kind === 'domain') { this.scenes.push({ kind, owner: attacker, target: opp, t: 0, dur: 2.2, hit: false }); return; }
    if (kind === 'spirit') { this.scenes.push({ kind, owner: attacker, target: opp, t: 0, dur: 2.7, hit: false }); return; }
    if (!PROPS.ready || !kind) return;
    if (kind === 'truck' && !PROPS.truckRam.length) return;
    if (kind === 'mirror' && !PROPS.mirror.length) return;
    if (kind === 'gym' && !(FXS.captain && FXS.captain.length)) return;
    this.scenes.push({ kind, owner: attacker, target: opp, t: 0, dur: kind === 'truck' ? 1.15 : (kind === 'gym' ? 2.45 : 1.9), hit: false });
  }
  updateScenes(dt) {
    for (const sc of this.scenes) {
      sc.t += dt;
      const k = sc.t / sc.dur;
      if (sc.kind === 'truck') {
        if (!sc.hit && k >= 0.45) {
          sc.hit = true;
          const f = sc.owner, o = sc.target;
          if (o && o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimate.dmg, hitstun: 0.75, knock: 470, launch: 380, meter: 0, ult: true }, f, false);   // نفس ضرر الألتميت للكل
            f.meter = clamp(f.meter + 8, 0, 100);
            o.setCar(0.42); o.setDown(1.92);
            this.shake = 22; this.shakeT = 0.3;
            spawnSparks(o.x, o.y - o.bodyH * 0.6, f.facing, 26, '255,160,60');
            spawnRing(o.x, o.y - o.bodyH * 0.5, '255,160,60', 12, 190, 0.4);
          }
        }
      } else if (sc.kind === 'gym') {
        if (!sc.hit && k >= 0.56) {
          sc.hit = true;
          const f = sc.owner, o = sc.target;
          if (o && o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimate.dmg, hitstun: 1.15, knock: 40, launch: 520, meter: 0, ult: true }, f, false);
            f.meter = clamp(f.meter + 8, 0, 100);
            o.vx = 0; o.vy = 0;                 // بينزل في مكانه تحت الماكينة
            o.setCar(0.42); o.setDown(1.9);     // وقعة على الأرض على طول
            this.shake = 22; this.shakeT = 0.3;
            spawnSparks(o.x, o.y - o.bodyH * 0.6, f.facing, 26, '255,170,80');
            spawnRing(o.x, o.y - o.bodyH * 0.5, '255,170,80', 12, 190, 0.4);
          }
        }
      } else if (sc.kind === 'domain') {
        if (!sc.hit && k >= 0.52) {
          sc.hit = true;
          const f = sc.owner, o = sc.target;
          if (o && o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimateDomain.dmg, hitstun: 1.10, knock: 220, launch: 360, meter: 0, ult: true }, f, false);
            f.meter = clamp(f.meter + 8, 0, 100);
            o.setCar(0.36); o.setDown(1.60);
            this.shake = 26; this.shakeT = 0.35;
            spawnSparks(o.x, o.y - o.bodyH * 0.6, f.facing, 30, '190,120,255');
            spawnRing(o.x, o.y - o.bodyH * 0.5, '190,120,255', 14, 320, 0.5);
          }
        }
      } else if (sc.kind === 'spirit') {
        if (!sc.hit && k >= 0.66) {
          sc.hit = true;
          const f = sc.owner, o = sc.target;
          if (f) f.say('ult', 0.8, 0.2);      // الصرخة الكبيرة مع الإطلاق
          if (o && o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimateDomain.dmg, hitstun: 1.20, knock: 300, launch: 420, meter: 0, ult: true }, f, false);
            f.meter = clamp(f.meter + 8, 0, 100);
            o.setDown(1.7);
            this.shake = 30; this.shakeT = 0.45;
            spawnSparks(o.x, o.y - o.bodyH * 0.6, f.facing, 34, '150,215,255');
            spawnRing(o.x, o.y - o.bodyH * 0.5, '150,215,255', 16, 360, 0.6);
          }
        }
      } else if (sc.kind === 'mirror') {
        const o = sc.target;
        if (!o) continue;
        if (sc.mirrorX == null) { sc.mirrorX = o.x + (sc.owner.facing > 0 ? 150 : -150); sc.startX = o.x; }
        if (k < 0.22) {
          // ١) السحب: بيتزحلق ناحية المراية و هو مرمي لورا
          o.mirrorPhase = 'in'; o.mirrorT = k / 0.22;
          o.vx = 0; o.state = 'hit';
          o.x = lerp(sc.startX, sc.mirrorX, k / 0.22);
        } else if (k < 0.45) {
          // ٢) الاختفاء جوه المراية
          o.mirrorPhase = 'in'; o.mirrorT = 1;
          o.x = sc.mirrorX;
          if (!sc.vanished) { sc.vanished = true; o.hidden = true; this.shake = 14; this.shakeT = 0.25;
            spawnRing(sc.mirrorX, o.y - o.bodyH * 0.5, '190,120,255', 10, 170, 0.4); }
        } else if (!sc.hit) {
          // ٣) طلوع من الناحية التانية (خلف أحمد) + الخبطة
          sc.hit = true;
          o.hidden = false;
          o.mirrorPhase = 'out'; o.mirrorT = 0;
          o.x = sc.owner.x - sc.owner.facing * 150;
          o.facing = sc.owner.facing > 0 ? -1 : 1;
          if (o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimate.dmg, hitstun: 0.75, knock: 470, launch: 380, meter: 0, ult: true }, sc.owner, false);
            o.setDown(1.9);
          }
          this.shake = 20; this.shakeT = 0.3;
          spawnSparks(o.x, o.y - o.bodyH * 0.6, sc.owner.facing, 24, '190,120,255');
          spawnRing(o.x, o.y - o.bodyH * 0.5, '190,120,255', 12, 190, 0.4);
        } else {
          // ٤) استقر في القرفصا و بعدها الوقعة
          o.mirrorPhase = 'out'; o.mirrorT = Math.min(1, (k - 0.45) / 0.2);
          if (k > 0.68 && o.mirrorPhase) { o.mirrorPhase = null; }
        }
      }
    }
    for (const sc of this.scenes) {
      if (sc.kind === 'mirror' && sc.t >= sc.dur - 0.02 && sc.target) { sc.target.mirrorPhase = null; sc.target.hidden = false; }
    }
    this.scenes = this.scenes.filter(sc => sc.t < sc.dur);
  }
  drawScenes(ctx, front) {
    for (const sc of this.scenes) {
      const k = sc.t / sc.dur;
      if (sc.kind === 'spirit') {
        if (!front) continue;
        const f = sc.owner, o = sc.target;
        const grow = Math.min(1, k / 0.55);
        const fadeIn = Math.min(1, k / 0.12);
        const fadeOut = k > 0.92 ? Math.max(0, (1 - k) / 0.08) : 1;
        const al = fadeIn * fadeOut;
        // هالة سوبر سايان ذهبية حوالين اللاعب
        const ax = f.x, ay = f.y - f.bodyH * 0.5, ar = f.bodyH * (0.62 + 0.06 * Math.sin(sc.t * 18));
        const ag = ctx.createRadialGradient(ax, ay, ar * 0.25, ax, ay, ar);
        ag.addColorStop(0, 'rgba(255,225,120,' + (0.42 * al) + ')');
        ag.addColorStop(0.6, 'rgba(255,190,40,' + (0.26 * al) + ')');
        ag.addColorStop(1, 'rgba(255,160,0,0)');
        ctx.save();
        ctx.fillStyle = ag;
        ctx.beginPath(); ctx.ellipse(ax, ay, ar * 0.85, ar, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(255,235,150,' + (0.55 * al) + ')';
        ctx.lineWidth = 3;
        for (let i = 0; i < 9; i++) {
          const a2 = i * Math.PI * 2 / 9 + sc.t * 5;
          const r1 = ar * 0.55, r2 = ar * (0.95 + 0.08 * Math.sin(sc.t * 22 + i));
          ctx.beginPath();
          ctx.moveTo(ax + Math.cos(a2) * r1, ay + Math.sin(a2) * r1);
          ctx.lineTo(ax + Math.cos(a2) * r2, ay + Math.sin(a2) * r2);
          ctx.stroke();
        }
        ctx.restore();
        // كورة السپيريت بومب
        const bx = k < 0.66 ? f.x : lerp(f.x, o ? o.x : f.x + f.facing * 300, Math.min(1, (k - 0.66) / 0.22));
        const by = k < 0.66 ? (f.y - f.bodyH - 90 - 70 * grow) : lerp(f.y - f.bodyH - 160, o ? o.y - o.bodyH * 0.5 : f.y - 200, Math.min(1, (k - 0.66) / 0.22));
        const br = 26 + 104 * grow;
        ctx.save();
        const bg = ctx.createRadialGradient(bx, by, br * 0.1, bx, by, br);
        bg.addColorStop(0, 'rgba(255,255,255,' + (0.98 * al) + ')');
        bg.addColorStop(0.45, 'rgba(150,215,255,' + (0.92 * al) + ')');
        bg.addColorStop(0.8, 'rgba(60,150,255,' + (0.55 * al) + ')');
        bg.addColorStop(1, 'rgba(40,90,220,0)');
        ctx.fillStyle = bg;
        ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(200,240,255,' + (0.8 * al) + ')';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(bx, by, br * 0.92, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
        if (Math.random() < 0.6) FX.parts.push({ x: bx + rnd(-br, br) * 0.7, y: by + rnd(-br, br) * 0.7, vx: rnd(-40, 40), vy: rnd(-60, 20), life: rnd(0.15, 0.35), max: 0.35, r: rnd(2, 5), c: 'rgba(170,225,255,' });
        continue;
      }
      if (sc.kind === 'domain') {
        if (!front) continue;
        const a1 = k < 0.2 ? k / 0.2 : (k > 0.85 ? clamp((1 - k) / 0.15, 0, 1) : 1);
        const r = 160 + 620 * Math.min(1, k / 0.5);
        ctx.save();
        ctx.fillStyle = 'rgba(18,4,32,' + (0.55 * a1) + ')';
        ctx.fillRect(0, 0, VW, VH);
        const g = ctx.createRadialGradient(VW / 2, VH / 2, r * 0.12, VW / 2, VH / 2, r);
        g.addColorStop(0, 'rgba(165,95,255,' + (0.46 * a1) + ')');
        g.addColorStop(0.55, 'rgba(95,30,190,' + (0.32 * a1) + ')');
        g.addColorStop(1, 'rgba(20,4,40,0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
        ctx.strokeStyle = 'rgba(215,170,255,' + (0.5 * a1) + ')';
        ctx.lineWidth = 2;
        for (let i = 0; i < 10; i++) {
          const ang = i * Math.PI / 5 + k * 1.4;
          ctx.beginPath();
          ctx.moveTo(VW / 2 + Math.cos(ang) * r * 0.18, VH / 2 + Math.sin(ang) * r * 0.18);
          ctx.lineTo(VW / 2 + Math.cos(ang) * r, VH / 2 + Math.sin(ang) * r);
          ctx.stroke();
        }
        ctx.restore();
      } else if (sc.kind === 'truck') {
        if (!front) continue;
        const f = sc.owner, o = sc.target;
        const fi = k < 0.24 ? 0 : (k < 0.45 ? 1 : (k < 0.62 ? 2 : 3));   // جاي / جاي / خبطة / عدّى
        const im = PROPS.truckRam[Math.min(fi, PROPS.truckRam.length - 1)];
        if (!im) continue;
        const h = 440, w = h * im.width / im.height;
        // مسار واحد متصل: تيجي من بره الشاشة → تخبط الخصم → تكمّل و تخرج
        const tx = o ? o.x : f.x + f.facing * 300;
        const kHit = 0.45;
        const xStart = f.x + f.facing * 1050, xHit = tx + f.facing * (w / 2 - 100), xEnd = tx - f.facing * 1250;
        const x = k <= kHit ? lerp(xStart, xHit, k / kHit) : lerp(xHit, xEnd, (k - kHit) / (1 - kHit));
        ctx.save();
        ctx.translate(x, GROUND + 6);
        ctx.scale(f.facing > 0 ? 1 : -1, 1);   // وش العربية شمال في الأصل
        ctx.globalAlpha = k > 0.9 ? clamp((1 - k) / 0.1, 0, 1) : 1;
        ctx.drawImage(im, -w / 2, -h, w, h);
        ctx.restore();
      } else if (sc.kind === 'gym') {
        const f = sc.owner, o = sc.target;
        if (!front) continue;
        // ١) كابتن جيم بيظهر جنب مازن و يقول جملته
        if (k < 0.40 && FXS.captain && FXS.captain.length) {
          const im = FXS.captain[0];
          const ch = f.bodyH * 1.06, cw = ch * im.width / im.height;
          const appear = clamp(k / 0.05, 0, 1);
          const fade = k > 0.28 ? clamp((0.40 - k) / 0.11, 0, 1) : 1;
          const cx = f.x - f.facing * (cw * 0.52 + (1 - appear) * 45);
          ctx.save();
          ctx.globalAlpha = appear * fade;
          ctx.translate(cx, GROUND + 4);
          ctx.scale(f.facing > 0 ? 1 : -1, 1);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(im, -cw / 2, -ch, cw, ch);
          ctx.restore();
          if (k > 0.045 && k < 0.31) {
            const txt = 'هتتمرن غصب!';
            const bx = cx + f.facing * 10, by = GROUND - ch - 14;
            ctx.save();
            ctx.font = 'bold 30px Cairo, Tahoma, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            const pad = 18, bw = ctx.measureText(txt).width + pad * 2, bh = 54;
            const bx0 = bx - bw / 2, by0 = by - bh;
            ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.strokeStyle = '#1b1a22'; ctx.lineWidth = 4;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx0, by0, bw, bh, 16); else ctx.rect(bx0, by0, bw, bh);
            ctx.fill(); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(bx - 14, by0 + bh - 1); ctx.lineTo(bx + 2, by0 + bh + 22); ctx.lineTo(bx + 18, by0 + bh - 1); ctx.closePath();
            ctx.fillStyle = 'rgba(255,255,255,0.96)'; ctx.fill(); ctx.strokeStyle = '#1b1a22'; ctx.stroke();
            ctx.fillStyle = '#141018';
            ctx.fillText(txt, bx, by0 + bh / 2 + 2);
            ctx.restore();
          }
        }
        // ٢) الماكينة بتنزل من فوق على الخصم
        if (k >= 0.34 && FXS.treadmill && FXS.treadmill.length) {
          const im = FXS.treadmill[0];
          const th = 300, tw = th * im.width / im.height;
          const tx = o ? o.x : f.x + f.facing * 300;
          const p = clamp((k - 0.34) / 0.22, 0, 1);
          const y = lerp(GROUND - 640, GROUND + 4, Math.pow(p, 1.5));
          ctx.save();
          ctx.translate(tx, y);
          ctx.rotate((1 - p) * 0.20);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(im, -tw / 2, -th, tw, th);
          ctx.restore();
        }
      } else if (sc.kind === 'spirit') {
        if (!sc.hit && k >= 0.66) {
          sc.hit = true;
          const f = sc.owner, o = sc.target;
          if (f) f.say('ult', 0.8, 0.2);      // الصرخة الكبيرة مع الإطلاق
          if (o && o.state !== 'ko') {
            o.takeHit({ dmg: ATK.ultimateDomain.dmg, hitstun: 1.20, knock: 300, launch: 420, meter: 0, ult: true }, f, false);
            f.meter = clamp(f.meter + 8, 0, 100);
            o.setDown(1.7);
            this.shake = 30; this.shakeT = 0.45;
            spawnSparks(o.x, o.y - o.bodyH * 0.6, f.facing, 34, '150,215,255');
            spawnRing(o.x, o.y - o.bodyH * 0.5, '150,215,255', 16, 360, 0.6);
          }
        }
      } else if (sc.kind === 'mirror') {
        const o = sc.target, f = sc.owner;
        const im = k < 0.55 ? PROPS.mirror[0] : (PROPS.mirror[1] || PROPS.mirror[0]);
        if (!im) continue;
        const h = 300, w = h * im.width / im.height;
        const bx = (sc.mirrorX != null) ? sc.mirrorX : (o ? o.x : f.x) + (f.facing > 0 ? 150 : -150);   // المراية ثابتة في مكانها
        if (!front) {
          ctx.save();
          ctx.globalAlpha = k > 0.94 ? clamp((1 - k) / 0.06, 0, 1) : 1;
          ctx.drawImage(im, bx - w / 2, GROUND - h, w, h);
          ctx.restore();
        } else if (k > 0.6 && PROPS.mirror[1]) {
          ctx.save();
          ctx.globalAlpha = 0.35 * clamp(1 - (k - 0.6) / 0.4, 0, 1);
          ctx.globalCompositeOperation = 'lighter';
          const g = ctx.createRadialGradient(bx, GROUND - h * 0.55, 10, bx, GROUND - h * 0.55, w);
          g.addColorStop(0, 'rgba(190,120,255,.9)');
          g.addColorStop(1, 'rgba(120,40,200,0)');
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.ellipse(bx, GROUND - h * 0.55, w * 0.7, h * 0.6, 0, 0, 7); ctx.fill();
          ctx.restore();
        }
      }
    }
  }
  /* غرق الكود (التميت ليفو): شعاع من إيده → الأكواد بتطلع من تحت لفوق و تغرقه → مطر كود لوب
     كلها أصول مرسومة (code-stream / code-drown / code-rain) على كانفس موحّد،
     و الضرر بيحصّل على مدار الغرق (damage over time) */
  codeDrown(target, owner) {
    this.drowns = this.drowns.filter(d => d.target !== target);
    this.drowns.push({ target, owner, t: 0, dur: 2.4, tick: 0.18 });
    spawnRing(target.x, target.y - target.bodyH * 0.5, '120,255,180', 24, 190, 0.45);
    SFX.play('special2');
  }
  updateDrowns(dt) {
    for (const d of this.drowns) {
      d.t += dt;
      d.tick += dt;
      if (d.tick >= 0.32 && d.t < d.dur - 0.4 && d.target && d.target.state !== 'ko') {
        d.tick = 0;
        const dmg = d.target.takeHit({ dmg: 2, hitstun: 0.08, knock: 0, launch: 0, meter: 0 }, d.owner, false);
        d.owner.meter = clamp(d.owner.meter + 1, 0, 100);
        spawnFloat(d.target.x + rnd(-34, 34), d.target.y - d.target.bodyH * 0.75, String(dmg), '#7dffb8');
        spawnSparks(d.target.x, d.target.y - d.target.bodyH * 0.5, 0, 3, '90,255,160');
      }
    }
    this.drowns = this.drowns.filter(d => d.t < d.dur);
  }
  drawDrowns(ctx) {
    for (const d of this.drowns) {
      const f = d.target, o = d.owner;
      if (!f) continue;
      const fade = clamp((d.dur - d.t) / 0.35, 0, 1);
      const h = f.bodyH * 1.34, w = h * 635 / 813;
      const cx = f.x, cy = f.y - f.bodyH * 0.52;

      // ١) شعاع الأكواد من إيد ليفو ناحية الخصم
      if (o && d.t < 0.42 && CODE_ART.stream.length) {
        const im = CODE_ART.stream[Math.min(CODE_ART.stream.length - 1, Math.floor(d.t / 0.1))];
        const ox = o.x + o.facing * 26, oy = o.y - o.bodyH * 0.62;
        const dist = Math.max(170, Math.abs(cx - ox) + w * 0.4);
        const sh = dist * 180 / 420 * 1.25;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.scale(o.facing > 0 ? 1 : -1, 1);
        ctx.globalAlpha = (d.t < 0.34 ? 1 : Math.max(0, (0.42 - d.t) / 0.08)) * 0.95;
        ctx.drawImage(im, 0, -sh * 0.62, dist, sh);
        ctx.restore();
      }

      // ٢) غرق من تحت لفوق مرة واحدة، بعدها مطر كود لوب
      let im = null;
      if (CODE_ART.ready && d.t >= 0.22) {
        if (d.t < 0.94) {
          const k = (d.t - 0.22) / 0.72;
          im = CODE_ART.drown[Math.min(CODE_ART.drown.length - 1, Math.floor(k * CODE_ART.drown.length))];
        } else {
          im = CODE_ART.rain[Math.floor((d.t - 0.94) * 13) % CODE_ART.rain.length];
        }
      }
      if (im) {
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h);
        ctx.restore();
      }

      // ٣) لمسة خضرا على الجسم نفسه عشان يبان مغرق
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.06 * fade;
      ctx.fillStyle = '#39ff9c';
      ctx.beginPath();
      ctx.ellipse(cx, f.y - f.bodyH * 0.45, w * 0.4, f.bodyH * 0.48, 0, 0, 7);
      ctx.fill();
      ctx.restore();
    }
  }

  onHit(attacker, target, data, dmg, box, silentDmg) {
    this.freeze = data.ult ? 0.16 : 0.075;
    this.shake = Math.min(26, 6 + dmg * 1.5);
    this.shakeT = 0.26;
    const cx = (box.x + box.w / 2 + target.x) / 2, cy = target.y - target.bodyH * 0.6;
    if (attacker.id === 'faris' && FXS.faris && FXS.faris.length) {   // بصمة فارس: القوس الفضي
      spawnHitFx('faris', cx, cy, data.ult ? 260 : 190);
    }
    const dragon = attacker.id === 'ziad-mohamed' && data.ult;   // وقفة تنين: الدوامة هي المؤثر
    const tier = dragon ? null : (data.ult ? 'sparkUlt' : (data.heavy ? 'sparkHeavy' : 'sparkLight'));
    const size = data.ult ? 300 : (data.heavy ? 215 : 160);
    if (!dragon && !spawnHitFx(tier, cx, cy, size)) spawnSparks(cx, cy, attacker.facing, data.ult ? 26 : 14, data.ult ? '255,120,60' : '255,209,102');
    if (!dragon) spawnSparks(cx, cy, attacker.facing, data.ult ? 10 : 5, data.ult ? '255,120,60' : '255,209,102');
    spawnRing(cx, cy, data.ult ? '255,140,60' : '255,209,102', 8, data.ult ? 190 : 100, data.ult ? 0.45 : 0.28);
    if (attacker.id === 'ziad-mohamed' && data.ult) {   // وقفة تنين: دوامة الريح الخضرا + موجة صدمة
      spawnHitFx('ziadWind', cx, cy, 300);              // مرة واحدة لكل ضربة
      spawnRing(cx, cy, '255,70,150', 20, 320, 0.55);
      spawnSparks(cx, cy, attacker.facing, 12, '120,255,170');   // شرارات خضرا من نفس الدوامة
      this.shake = 30; this.shakeT = 0.36;
      this.announce('وقفة تنين!', 0.85);   // نص HTML عشان العربي يبان مظبوط
    }
    SFX.play(data.ult ? 'ultimate' : 'hit');
    if (data.ult || data.heavy) SFX.play('voice-' + attacker.id + '-hit', { gain: 0.7 });   // صوت الشخصية مع الضربة التقيلة بس
    if (this.training && attacker === this.p1) { this.trainStats.dmg += Math.round(dmg || 0); this.trainStats.hits++; this.trainStats.move = (target.lastHurtBy || ''); }
    if (!silentDmg && dmg) spawnFloat(target.x + rnd(-30, 30), target.y - target.bodyH - 20 - rnd(0, 30), String(Math.round(dmg)), data.ult ? '#ff8a3d' : '#ffd166');
    if (data.ult) { this.koFlash = 0.35; }
  }

  onBlock(attacker, target, box) {
    // عقاب: الضربة على البلوك بتحمّل صاحبها ريكفري أطول، فاللي اتصد يقدر يرد
    if (attacker) attacker.atkCD = (attacker.atkCD || 0) + 0.22;   // عقاب: ~١٣ فريم زيادة على البلوك
    this.freeze = 0.04;
    this.shake = Math.max(this.shake, 5);
    this.shakeT = 0.14;
    const bx = target.x + attacker.facing * 30, by = target.y - target.bodyH * 0.6;
    if (!spawnHitFx('sparkBlock', bx, by, 150)) spawnSparks(bx, by, attacker.facing, 7, '150,210,255');
    // (مفيش نص عربي على الكانفس — شرارات البلوك الزرقا كفاية)
  }

  endRound(winner) {
    this.phase = 'roundover';
    this.phaseT = 0;
    if (winner === 'p1') this.wins[0]++; else if (winner === 'p2') this.wins[1]++;
    const w = winner === 'p1' ? this.p1 : winner === 'p2' ? this.p2 : null;
    const l = winner === 'p1' ? this.p2 : winner === 'p2' ? this.p1 : null;
    if (w) { w.celebrate(); SFX.play('win'); SFX.play('voice-' + w.id + '-win'); }
    this.announce(winner === 'draw' ? 'تعادل' : (w ? `${w.name} كسب الجولة` : 'خلص الوقت'), 1.8);
  }

  /* ---------- هوست: ضغطات الضيف + إرسال الحالة ---------- */
  netHostUpdate(dt) {
    const p = this.p2, r = NET.remote;
    p.input.left = !!r.l; p.input.right = !!r.r; p.input.up = !!r.u; p.input.down = !!r.d;
    if (r.a && !this._na) p.request(p.isAttacking() && p.act && p.act.data.cancel ? p.act.data.cancel[0] : 'punch1');
    if (r.s1 && !this._ns1) p.request('special1');
    if (r.s2 && !this._ns2) p.request('special2');
    if (r.b && !this._nb) p.request('ultimate');
    this._na = r.a; this._ns1 = r.s1; this._ns2 = r.s2; this._nb = r.b;
    this._sendT = (this._sendT || 0) + dt * 1000;
    if (this._sendT >= NET_STATE_MS) {
      this._sendT = 0;
      const snap = f => ({
        x: Math.round(f.x), st: f.move, hp: Math.round(f.hp), d: f.facing,
        f: Math.round(100 * clamp((f.mt || 0) / Math.max(0.001, f.moveLen || 0.4), 0, 1))
      });
      netSend({ t: 'state', tick: ++NET.tick, p1: snap(this.p1), p2: snap(this.p2), fx: [], t: Date.now(), tm: Math.round(this.timer) });
    }
    // مهلة قطع الاتصال بتتحسب بعد أول ضغطة فعلية من الضيف
    if (NET.gotInput && performance.now() - NET.lastHeard > NET_TIMEOUT_MS) netLost();
  }

  /* ---------- جيست: بنرندر اللي وصله بس ---------- */
  netGuestUpdate(dt) {
    netGuestTick(dt);
    const b = NET.next;
    if (!b) { this.time += dt; return; }
    const a = NET.prev;
    const now = performance.now() - NET_DELAY_MS;
    const k = a ? clamp((now - a.at) / Math.max(1, b.at - a.at), 0, 1) : 1;
    const put = (f, sa, sb) => {
      f.x = sa ? sa.x + (sb.x - sa.x) * k : sb.x;
      f.hp = sb.hp;
      if (sb.d) f.facing = sb.d;
      if (sb.st && sb.st !== f.move) f.setMove(sb.st, true);
      f.mt = (sb.f / 100) * (f.moveLen || 0.4);
    };
    put(this.p1, a && a.p1, b.p1);
    put(this.p2, a && a.p2, b.p2);
    if (typeof b.tm === 'number') this.timer = b.tm;
    this.phase = 'fight';
    this.time += dt;
  }

  /* ---------- شاشة نهاية الجيست ---------- */
  netShowEnd(winner) {
    this.result = winner;
    const t = winner === 'p2' ? 'كسبت!' : winner === 'p1' ? 'خسرت' : 'تعادل';
    if ($('#resultTitle')) $('#resultTitle').textContent = t;
    if ($('#resultSub')) $('#resultSub').textContent = 'لعبة هوت سبوت';
    showScreen('result');
  }

  update(dt) {
    this.time += dt;
    if (this.paused) return;
    if (this.shakeT > 0) { this.shakeT -= dt; this.shake = Math.max(0, this.shake - dt * 90); }
    if (this.koFlash > 0) this.koFlash -= dt;

    if (this.freeze > 0) { this.freeze -= dt; return; }

    if (this.ann) { this.ann.t += dt; if (this.ann.t > this.ann.dur) this.ann = null; }

    if (this.net === 'guest') { this.netGuestUpdate(dt); return; }
    if (this.net === 'host') this.netHostUpdate(dt);

    // ضبط وش الشخصيات
    const opp1 = this.p2, opp2 = this.p1;

    switch (this.phase) {
      case 'intro':
        this.phaseT += dt;
        this.p1.update(dt, opp1, this); this.p2.update(dt, opp2, this);
        if (this.phaseT > 1.05 && !this.saidFight) { this.saidFight = true; this.announce('قاتل!', 0.9); SFX.play('round'); }
        if (this.phaseT > 1.7) { this.phase = 'fight'; this.saidFight = false; }
        break;

      case 'fight': {
        // "Finish Him": الخصم في آخر صحة و الميتر كامل
        for (const [me] of [[this.p1], [this.p2]]) {
          if (!this.finPrompted && me.meter >= 100) {
            this.finPrompted = true;
            this.announce('الالتميت جاهز!', 1.2);
          }
        }
        if (this.training) { this.timer = 99; }        // التدريب: الوقت مفتوح
        if (this.p2.isCPU && this.p2.ai && !this.training) this.p2.ai.update(this.p2, this.p1, dt, this);
        this.p1.update(dt, opp1, this);
        this.p2.update(dt, opp2, this);
        this.cats.forEach(c => c.update(dt, c.owner === this.p1 ? this.p2 : this.p1, this));
        this.updateDrowns(dt);
        this.updateScenes(dt);
        this.updateProps(dt);
        this.cats = this.cats.filter(c => !c.dead);

        this.timer -= dt;
        if (this.timer <= 0) {
          this.timer = 0;
          const a1 = Math.round(this.p1.hp), a2 = Math.round(this.p2.hp);
          const w = a1 === a2 ? 'draw' : (a1 > a2 ? 'p1' : 'p2');
          this.endRound(w);
        }
        // خسارة: اللي صحة صفره هو اللي بيخسر (نفس تقريب الشريط: أقل من نص = صفر)
        const dead1 = this.p1.hp < 0.5, dead2 = this.p2.hp < 0.5;
        if (dead1 || dead2) {
          const w = dead1 && dead2 ? 'draw' : (dead2 ? 'p1' : 'p2');
          this.endRound(w);
        }
        // منع التراكب
        const d = this.p2.x - this.p1.x;
        if (Math.abs(d) < 152 && this.p1.onGround && this.p2.onGround) {
          const push = (152 - Math.abs(d)) / 2 * Math.sign(d || 1);
          this.p1.x -= push; this.p2.x += push;
          this.p1.x = clamp(this.p1.x, 160, VW - 160);
          this.p2.x = clamp(this.p2.x, 160, VW - 160);
        }
        break;
      }

      case 'roundover': {
        this.phaseT += dt;
        this.p1.update(dt, opp1, this);
        this.p2.update(dt, opp2, this);
        this.cats.forEach(c => c.update(dt, null, this));
        this.updateDrowns(dt);
        this.updateScenes(dt);
        if (this.phaseT > 2.4) {
          const maxRounds = this.needWins * 2 + 1;
          if (this.wins[0] >= this.needWins || this.wins[1] >= this.needWins || this.round >= maxRounds) {
            this.phase = 'over';
            this.over = true;
            this.result = this.wins[0] > this.wins[1] ? 'p1' : this.wins[1] > this.wins[0] ? 'p2' : 'draw';
            onMatchOver(this);
          } else {
            this.round++;
            this.startRound(false);
          }
        }
        break;
      }
    }
    updateFX(dt);
  }

  render(ctx) {
    const t = this.time;
    ctx.save();
    if (this.shake > 0) {
      ctx.translate(rnd(-this.shake, this.shake) * 0.5, rnd(-this.shake, this.shake) * 0.4);
    }
    drawStage(ctx, t, this.stage);
    this.drawProps(ctx, 'back');   // العناصر الواقفة على الأرض

    // انعكاس
    ctx.save();
    ctx.beginPath(); ctx.rect(0, GROUND, VW, VH - GROUND); ctx.clip();
    for (const f of [this.p1, this.p2]) {
      ctx.save();
      ctx.translate(0, GROUND * 2); ctx.scale(1, -1);
      ctx.globalAlpha = 0.14;
      f.draw(ctx, 0.6);
      ctx.restore();
    }
    ctx.restore();
    this.drawProps(ctx, 'front');   // اللي في الإيد و اللي في الهوا قدام اللاعبين
    const fade = ctx.createLinearGradient(0, GROUND, 0, VH);
    fade.addColorStop(0, 'rgba(13,4,19,0.15)');
    fade.addColorStop(0.6, 'rgba(13,4,19,0.85)');
    fade.addColorStop(1, 'rgba(13,4,19,1)');
    ctx.fillStyle = fade; ctx.fillRect(0, GROUND, VW, VH - GROUND);

    // ظل
    this.p1.drawShadow(ctx); this.p2.drawShadow(ctx);

    // أشباح الحركة السريعة
    for (const f of [this.p1, this.p2]) {
      for (const im of f.afterimages) {
        ctx.save();
        ctx.globalAlpha = (im.life / 0.22) * 0.5;
        ctx.translate(im.x, im.y);
        ctx.imageSmoothingEnabled = false;
        ctx.scale(im.facing < 0 ? -f.k : f.k, f.k);
        const m = f.moves[im.move];
        const fm = f.frames && f.frames[im.move];
        if (m) {
          const idx = Math.min(3, Math.floor(im.mt / (m.dur / 4000)) % 4);
          const dx = (m.dx && m.dx[idx]) || 0;
          ctx.filter = 'brightness(1.08)';   // نسخة باهتة من الشخصية نفسه، مفيش تغيير لون
          const fr = fm && fm.frames[Math.min(idx, fm.frames.length - 1)];
          if (fr) {
            // الشبح من فريمات الشخصية نفسها (الأطلس مش بتاع كل الشخصيات — زي نعنع الصغنن)
            const sc = S * (fm.scale || 1) * (fm.fs || 1);
            ctx.drawImage(fr.img, -fr.ax * sc, -fr.ay * sc, fr.w * sc, fr.h * sc);
          } else {
            ctx.drawImage(f.atlas, idx * 256, m.row * 256, 256, 256, (-128 + dx) * S, -252 * S, 256 * S, 256 * S);
          }
        }
        ctx.restore();
      }
    }

    // فوز فوكس: عربية الفوز (أصل منفصل truck-win)
    if (PROPS.truckWin.length) {
      for (const f of [this.p1, this.p2]) {
        if (f.id !== 'fox' || f.state !== 'win') continue;
        const im = PROPS.truckWin[Math.min(PROPS.truckWin.length - 1, Math.floor(f.mt * 7) % PROPS.truckWin.length)];
        if (!im) continue;
        const set = f.frames && f.frames.ultimate;
        const sc = S * ((set && set.scale) || 1);
        ctx.save();
        const tsc = sc * 2.4;                 // العربية أكبر من الشخصية زي الواقع
        ctx.translate(f.x - f.facing * 210, GROUND);
        ctx.scale(f.facing > 0 ? -1 : 1, 1);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(im, -327 * tsc, -458 * tsc, 654 * tsc, 468 * tsc);
        ctx.restore();
      }
    }

    // ترتيب الرسم: اللي ورا الأول
    const order = this.p1.y <= this.p2.y ? [this.p1, this.p2] : [this.p2, this.p1];
    for (const f of order) f.draw(ctx);

    this.drawScenes(ctx, false);
    for (const c of this.cats) c.draw(ctx);
    this.drawDrowns(ctx);
    this.drawScenes(ctx, true);
    drawFX(ctx);

    if (this.koFlash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.koFlash * 0.8})`;
      ctx.fillRect(0, 0, VW, VH);
    }

    // إعلان
    if (this.ann) {
      const k = this.ann.t / this.ann.dur;
      const pop = k < 0.18 ? lerp(1.6, 1, k / 0.18) : 1;
      const alpha = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(VW / 2, VH * 0.36);
      ctx.scale(pop, pop);
      ctx.textAlign = 'center';
      ctx.font = '400 96px Lalezar, Cairo, sans-serif';
      ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(30,4,20,.9)';
      ctx.strokeText(this.ann.text, 0, 0);
      const g = ctx.createLinearGradient(0, -70, 0, 30);
      g.addColorStop(0, '#fff'); g.addColorStop(0.55, '#ffd166'); g.addColorStop(1, '#e5257d');
      ctx.fillStyle = g;
      ctx.fillText(this.ann.text, 0, 0);
      ctx.restore();
    }

    // فينييت
    const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.35, VW / 2, VH / 2, VH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
    ctx.restore();
  }
}


/* ==========================================================================
   7.5) الهوت سبوت: الهوست هو اللي بيحسب كل حاجة، الجيست بيرندر اللي وصله
   ========================================================================== */
const NET = {
  role: null,            // 'host' | 'guest'
  slot: 1,
  bridge: null,
  ws: null,
  status: 'idle',        // idle | waiting | connected | ready | error
  clients: 0,
  hostChar: null,
  guestChar: null,
  tick: 0,
  remote: { l: 0, r: 0, u: 0, d: 0, a: 0, b: 0, s1: 0, s2: 0 },
  prev: null, next: null,
  lastHeard: 0,
  sendT: 0,
  info: null,
  err: '',
};
const NET_STATE_MS = 40;      // ٢٥ snapshot في الثانية
const NET_INPUT_MS = 33;      // ٣٠ input في الثانية
const NET_TIMEOUT_MS = 5000;  // ٥ ثواني من غير أي رسالة = الاتصال قطع
const NET_DELAY_MS = 70;      // تأخير الرندر عند الجيست عشان الحركة تبقى ناعمة

function netBridge() {
  const b = window.__NANAA_NET__;
  return (b && typeof b.send === 'function') ? b : null;
}
function netSend(obj) {
  const s = JSON.stringify(obj);
  if (NET.bridge) { try { NET.bridge.send(s); } catch (e) { } return; }
  if (NET.ws && NET.ws.readyState === 1) { try { NET.ws.send(s); } catch (e) { } }
}
function netParse(d) {
  if (typeof d === 'string') { try { return JSON.parse(d); } catch (e) { return null; } }
  return (d && typeof d === 'object') ? d : null;
}
function netOpenWs(url, onOpen, onClose) {
  try {
    NET.ws = new WebSocket(url);
    NET.ws.addEventListener('open', () => { if (onOpen) onOpen(); });
    NET.ws.addEventListener('close', () => { if (onClose) onClose(); });
    NET.ws.addEventListener('error', () => { if (onClose) onClose(); });
    return true;
  } catch (e) { return false; }
}

/* ---------- الهوست ---------- */
function netHostStart(charId) {
  NET.role = 'host'; NET.slot = 1; NET.hostChar = charId; NET.guestChar = null;
  if (NET.bridge && typeof NET.bridge.setRole === 'function' && !NET.roleChosen) {
    try { NET.info = NET.bridge.setRole('host') || NET.info; } catch (e) { }
  }
  NET.status = 'waiting'; NET.clients = 1; NET.err = '';
  NET.bridge = netBridge();
  if (NET.bridge) {
    try { NET.info = NET.bridge.info ? NET.bridge.info() : null; } catch (e) { NET.info = null; }
    netBindBridge();
  } else {
    // مفيش bridge (اختبار في المتصفح): بنفتح WebSocket على سيرفر الهوست
    const relay = new URLSearchParams(location.search).get('netrelay') || ('ws://' + location.host + '/ws');
    netOpenWs(relay, () => { netSend({ t: 'host' }); }, () => { if (NET.role === 'host') netLost(); });
  }
  netRefresh();
}
function netClientCount() {
  try { const c = NET.bridge && NET.bridge.clients ? NET.bridge.clients() : null; return Array.isArray(c) ? c.length : (typeof c === 'number' ? c : 0); } catch (e) { return 0; }
}
function netHostMessage(m) {
  if (NET.role !== 'host') return;
  if (m.t === 'join') {
    if (m.v && m.v !== BUILD) {          // نسختين مختلفتين: نرفض بدل ما اللعبة تفصل
      NET.status = 'error'; NET.err = 'النسخة مختلفة، نزّلوا نفس النسخة';
      netSend({ t: 'reject', reason: 'version', v: BUILD });
      netRefresh();
      return;
    }
    NET.clients = 2; NET.status = 'connected'; NET.lastHeard = performance.now();
    netSend({ t: 'welcome', slot: 2, v: BUILD });
    netRefresh();
    if (!match) netHostBegin();
  } else if (m.t === 'input') {
    const k = m.k || {};
    NET.remote = { l: k.l ? 1 : 0, r: k.r ? 1 : 0, u: k.u ? 1 : 0, d: k.d ? 1 : 0, a: k.a ? 1 : 0, b: k.b ? 1 : 0, s1: k.s1 ? 1 : 0, s2: k.s2 ? 1 : 0 };
    NET.lastHeard = performance.now(); NET.gotInput = true;
    if (NET.status !== 'ready') { NET.status = 'ready'; netRefresh(); }
  }
}
function netHostBegin() {
  if (!NET.hostChar) return;
  const pool = Object.keys(ASSETS.roster).filter(x => x !== NET.hostChar);
  NET.guestChar = NET.guestChar || pick(pool);
  if (NET.readyTimer) { clearInterval(NET.readyTimer); NET.readyTimer = null; }   // الماتش بدأ: بلاش بولينج
  netSend({ t: 'start', stage: SETTINGS.stage || 'random', chars: [NET.hostChar, NET.guestChar] });
  UI.picks = [NET.hostChar, NET.guestChar];
  UI.mode = 'net';
  startMatch();
  NET.lastHeard = performance.now();
}

/* ---------- الجيست ---------- */
function netGuestConnect(url) {
  NET.role = 'guest'; NET.slot = 2; NET.status = 'connecting'; NET.err = '';
  const target = url || ('ws://' + location.host + '/ws');
  const ok = netOpenWs(target, () => { netSend({ t: 'join', v: BUILD }); }, () => { netLost(); });
  if (!ok) { netLost(); return; }
  if (NET.ws) {
    NET.ws.addEventListener('message', ev => { const d = netParse(ev.data); if (d && d.t) netGuestMessage(d); });
  }
}
function netGuestMessage(m) {
  if (NET.role !== 'guest') return;
  NET.lastHeard = performance.now();
  if (m.t === 'welcome') { NET.slot = m.slot || 2; NET.status = 'connected'; }
  else if (m.t === 'start') {
    NET.hostChar = m.chars[0]; NET.guestChar = m.chars[1];
    UI.picks = [NET.hostChar, NET.guestChar];
    UI.mode = 'netguest';
    startMatch();
  } else if (m.t === 'state') {
    NET.prev = NET.next;
    NET.next = { at: performance.now(), p1: m.p1, p2: m.p2, fx: m.fx || [], tm: m.tm };
  } else if (m.t === 'end') {
    if (match) match.netShowEnd(m.winner);
  } else if (m.t === 'reject') {
    NET.status = 'error';
    NET.err = m.reason === 'version' ? 'النسخة مختلفة، نزّلوا نفس النسخة' : 'الهوست رفض الاتصال';
    if (NET.ws) { try { NET.ws.close(); } catch (e) { } }
    showScreen('net');
    netRefresh();
  }
}

/* ---------- قطع الاتصال ---------- */
function netLost() {
  if (!NET.role) return;
  const playing = !!(match && match.net);
  if (NET.ws) { try { NET.ws.close(); } catch (e) { } }
  NET.status = playing ? 'error' : 'idle';
  NET.err = playing ? 'الاتصال قطع' : '';
  if (playing) {
    match = null;
    showScreen('net');
    netRefresh();
  } else {
    NET.role = null; NET.clients = 0;
  }
}

/* ---------- شاشة الهوت سبوت ---------- */
function netRefresh() {
  const st = $('#netStatus'), ct = $('#netCount'), urlEl = $('#netUrl'), qrEl = $('#netQr'), wait = $('#netWait');
  if (!st) return;
  if (wait) wait.classList.toggle('hidden', NET.role !== 'host' || NET.status === 'idle');
  const info = NET.info || {};
  const addr = info.ip ? (info.ip + (info.port ? ':' + info.port : '')) : '';
  const url = addr || info.url || '';
  const ready = info.ready === true && !!url;
  // لو الشبكة وقعت بعد ما كانت جاهزة: نرجّع «بجهّز الشبكة» و نمسح اللينك القديم
  if (!ready) { NET.wasReady = false; delete (qrEl && qrEl.dataset || {}).url; }
  if (urlEl) {
    urlEl.textContent = ready ? url : (NET.role === 'host' ? '—' : '');
    urlEl.classList.toggle('big', ready && !(qrEl && qrEl.dataset.url));
  }
  if (qrEl) {
    if (!ready) { qrEl.removeAttribute('src'); qrEl.dataset.url = ''; qrEl.style.display = 'none'; }
    else if (addr && !qrEl.dataset.url && NET.bridge && typeof NET.bridge.qr === 'function') {
      let src = '';
      try { src = NET.bridge.qr(addr) || ''; } catch (e) { src = ''; }
      if (src) { qrEl.src = src; qrEl.dataset.url = addr; qrEl.style.display = 'block'; }
      else { qrEl.style.display = 'none'; qrEl.dataset.url = ''; }   // qr مش موجود: نخفي الصورة و نكبّر اللينك
    }
  }
  const label = NET.status === 'error' ? (NET.err || 'الاتصال قطع — ارجع و ابدأ من جديد')
    : NET.status === 'ready' ? 'جاهز — يلا نلعب'
      : NET.status === 'connected' ? 'اتوصل — بجهّز الماتش'
        : NET.status === 'waiting' ? (ready ? 'مستني حد يفتح اللينك' : 'بجهّز الشبكة…')
          : NET.status === 'connecting' ? 'بتصل…'
          : 'بجهّز الشبكة…';
  st.textContent = label;
  if (ct) ct.textContent = String(Math.max(1, NET.clients));
}

function netOpenScreen() {
  NET.role = null; NET.status = 'idle'; NET.clients = 1; NET.info = null; NET.err = ''; NET.roleChosen = false;
  if (NET.readyTimer) { clearInterval(NET.readyTimer); NET.readyTimer = null; }
  const nativeBox = $('#netNative'), guestBox = $('#netGuestBox'), pickBox = $('#netPick'), wait = $('#netWait'), roleBox = $('#netRole');
  const bridge = netBridge();
  NET.bridge = bridge;
  if (bridge) netBindBridge();
  const inApp = isNativeApp() || !!bridge;
  if (nativeBox) nativeBox.classList.toggle('hidden', inApp);
  if (guestBox) guestBox.classList.add('hidden');
  if (pickBox) pickBox.classList.add('hidden');
  if (wait) wait.classList.add('hidden');
  if (roleBox) roleBox.classList.toggle('hidden', !inApp);
  const sub = $('#netSub');
  if (sub) sub.textContent = inApp
    ? 'جهازين على نفس الشبكة — كل واحد يشوف شاشته'
    : 'على المتصفح مفيش شبكة — نزّل التطبيق و العب مع صاحبك على الهوت سبوت';
  if (!inApp) {
    const a = $('#netApk');
    if (a) { a.style.display = 'none'; apkAvailable().then(ok => { a.style.display = ok ? 'inline-flex' : 'none'; }); }
    showScreen('net');
    return;
  }
  showScreen('net');
  netRefresh();
}

// ربط الـbridge مرة واحدة: الرسايل و العملاء
function netBindBridge() {
  const b = netBridge();
  NET.bridge = b;
  if (!b || NET.bound) return;
  NET.bound = true;
  if (typeof b.onMessage === 'function') {
    b.onMessage(m => {
      const d = netParse(m && m.data);
      if (!d || !d.t) return;
      if (NET.role === 'host' || NET.pendingRole === 'host') netHostMessage(d);
      else netGuestMessage(d);
    });
  }
  if (typeof b.onClient === 'function') {
    b.onClient(m => {
      const ev = (m && m.event) || '';
      if (ev === 'connect' || ev === 'open' || ev === 'join') { NET.clients = Math.max(2, netClientCount()); netRefresh(); }
      else if (ev === 'reject') {
        NET.status = 'error';
        NET.err = (m && m.message) || 'الهوست رفض الاتصال';
        const gs = $('#netGuestStatus');
        if (gs && $('#netGuestBox') && !$('#netGuestBox').classList.contains('hidden')) gs.textContent = NET.err;
        netRefresh();
      } else if (ev === 'close' || ev === 'disconnect' || ev === 'leave') netLost();
    });
  }
}

// الدور: بنقول للتطبيق هو مين قبل أي قراءة لـinfo()
function netChooseRole(role) {
  NET.pendingRole = role;
  NET.roleChosen = true;
  NET.err = ''; NET.status = role === 'host' ? 'waiting' : 'connecting';
  const bridge = netBridge();
  NET.bridge = bridge;
  netBindBridge();
  if (bridge && typeof bridge.setRole === 'function') {
    try { NET.info = bridge.setRole(role) || null; } catch (e) { NET.info = null; }
  }
  if (!NET.info && bridge && typeof bridge.info === 'function') {
    try { NET.info = bridge.info(); } catch (e) { }
  }
  const roleBox = $('#netRole'), guestBox = $('#netGuestBox'), pickBox = $('#netPick');
  if (roleBox) roleBox.classList.add('hidden');
  if (role === 'host') {
    if (guestBox) guestBox.classList.add('hidden');
    if (pickBox) pickBox.classList.remove('hidden');
    renderNetPick();
    netPollReady();
  } else {
    if (pickBox) pickBox.classList.add('hidden');
    if (guestBox) guestBox.classList.remove('hidden');
    const st = $('#netGuestStatus'); if (st) st.textContent = 'اكتب عنوان الهوست و اضغط اتصل';
    // جوه التطبيق: الاتصال بيتم بالـbridge. في المتصفح (اختبار): WebSocket مباشر.
    if (!bridge) { const ip = $('#netIp'); if (ip) ip.value = new URLSearchParams(location.search).get('netguest') || ''; }
  }
  netRefresh();
}

// الهوست: بنستنى info().ready تبقى true قبل ما نعرض لينك
function netPollReady() {
  if (NET.readyTimer) { clearInterval(NET.readyTimer); NET.readyTimer = null; }
  const tick = () => {
    if (NET.bridge && typeof NET.bridge.info === 'function') {
      try { NET.info = NET.bridge.info() || NET.info; } catch (e) { }
    }
    netRefresh();   // بنفضل نسأل: لو الشبكة وقعت بعد ما كانت جاهزة نرجّع «بجهّز الشبكة»
  };
  tick();
  NET.readyTimer = setInterval(tick, 700);
}

function netGuestConnect(addr) {
  NET.role = 'guest'; NET.slot = 2; NET.status = 'connecting'; NET.err = '';
  NET.bridge = netBridge();
  const status = txt => { const el = $('#netGuestStatus'); if (el) el.textContent = txt; };
  let target = String(addr || '').trim();
  if (!target) { status('اكتب عنوان الهوست الأول'); return; }
  // جوه التطبيق: التطبيق هو اللي بيتصل (و بيفحص النسخة بنفسه)
  if (NET.bridge && typeof NET.bridge.connect === 'function') {
    netBindBridge();
    status('بتصل…');
    Promise.resolve(NET.bridge.connect(target))
      .then(() => { NET.status = 'connected'; status('اتوصل — مستني الهوست يبدأ'); netSend({ t: 'join', v: BUILD }); })
      .catch(err => {
        NET.status = 'error';
        NET.err = (err && err.message) || 'مقدرتش أتصل بالهوست';
        status(NET.err);
      });
    return;
  }
  // متصفح (اختبار): WebSocket مباشر
  if (!/^[a-z]+:\/\//i.test(target)) target = 'ws://' + target + '/ws';
  target = target.replace(/^http/i, 'ws');
  if (!/\/ws$/.test(target)) target = target.replace(/\/$/, '') + '/ws';
  const ok = netOpenWs(target, () => { netSend({ t: 'join', v: BUILD }); status('اتوصل — مستني الهوست يبدأ'); }, () => { netLost(); });
  if (!ok) { status('مقدرتش أتصل'); return; }
  // لو مفيش رد خلال ٤ ثواني: نرجع بهدوء (مش نسيب الحالة معلّقة)
  setTimeout(() => { if (NET.role === 'guest' && NET.status === 'connecting') netLost(); }, 4000);
  if (NET.ws) NET.ws.addEventListener('message', ev => { const d = netParse(ev.data); if (d && d.t) netGuestMessage(d); });
}

function renderNetPick() {
  const box = $('#netPick');
  if (!box) return;
  box.innerHTML = '';
  Object.entries(ASSETS.roster).forEach(([id, c]) => {
    const b = document.createElement('button');
    b.dataset.id = id;
    b.innerHTML = `<img src="${c.portrait || ''}" alt=""><span>${c.name}</span>`;
    b.addEventListener('click', () => {
      SFX.play('confirm');
      $$('#netPick button').forEach(x => x.classList.toggle('on', x === b));
      netHostStart(id);
    });
    box.appendChild(b);
  });
}

/* ---------- ضغطات الجيست ---------- */
function netGuestInput(act, down) {
  if (!match || match.net !== 'guest') return false;
  const map = { left: 'l', right: 'r', up: 'u', down: 'd', light: 'a', special1: 's1', special2: 's2', ult: 'b', dash: 'b', grab: 'a' };
  const key = map[act];
  if (!key) return false;
  if (down) NET.remote[key] = 1;
  else if (key === 'l' || key === 'r' || key === 'u' || key === 'd') NET.remote[key] = 0;
  return true;
}
function netGuestTick(dt) {
  if (NET.role !== 'guest') return;
  NET.sendT += dt * 1000;
  if (NET.sendT >= NET_INPUT_MS) {
    NET.sendT = 0;
    netSend({ t: 'input', seq: ++NET.tick, k: Object.assign({}, NET.remote) });
    // الضغطات اللحظية بتتبعت مرة واحدة
    NET.remote.a = 0; NET.remote.b = 0; NET.remote.s1 = 0; NET.remote.s2 = 0;
  }
  if (performance.now() - NET.lastHeard > NET_TIMEOUT_MS) netLost();
}

/* ==========================================================================
   8) الواجهة و الحالة
   ========================================================================== */

const SETTINGS = { sound: true, music: true, diff: 'normal', rounds: 3, shake: true, volume: 0.8, touch: 'auto', control: 'both', dpad: 'stick', quality: 'high', stage: 'random', };
const SKEY = 'nanaa-fight-settings-v1';
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(SKEY) || '{}');
    Object.assign(SETTINGS, s);
    // ترقية الإعدادات القديمة: وضع التحكم بقى له خيار مستقل
    if (!s.control) SETTINGS.control = s.touch === 'on' ? 'touch' : s.touch === 'off' ? 'keys' : 'both';
  } catch (e) { }
}
function saveSettings() {
  try { localStorage.setItem(SKEY, JSON.stringify(SETTINGS)); } catch (e) { }
}

/* ---------- السكنات: نفس الحركات و نفس الإحصاءات بالظبط — فريمات مختلفة بس ----------
   تعريف السكنات في assets/frames/skins.json، و الفريمات في نفس شكل فريمات الشخصية
   بس في فولدر تاني (مثال: assets/frames/nanaa-green/idle/0.webp).
   لو فريمات السكن لسه مش موجودة، اللعبة بتكمل بفريمات الشخصية الأساسية زي ما هي. */
const SKINS = { defs: {}, ready: {} };
function skinIdFor(id) { return (SETTINGS.skins && SETTINGS.skins[id]) || 'default'; }
function skinIds(id) { const d = SKINS.defs[id]; return d ? Object.keys(d) : []; }
function skinSet(id, sid) {
  if (!sid || sid === 'default') return null;
  const s = ASSETS.skinFrames && ASSETS.skinFrames[id] && ASSETS.skinFrames[id][sid];
  return (s && s.idle) ? s : null;                 // لازم idle على الأقل عشان نعتبره جاهز
}
function skinReady(id, sid) { return sid === 'default' || !!skinSet(id, sid); }
function framesFor(id) { return skinSet(id, skinIdFor(id)) || (ASSETS.frames && ASSETS.frames[id]) || null; }

const UI = { mode: 'cpu', picks: [null, null], turn: 0, hover: null, screen: 'loading', tower: { level: 1, max: 8, active: false } };

const screens = {};
/* ==========================================================================
   المقدمة السينمائية (أول تشغيل بس + زرار «شوف المقدمة تاني»)
   ========================================================================== */
const INTRO_KEY = 'nanaa-intro-seen';
const INTRO_AUDIO = 'assets/audio/intro-nanaa.mp3';
// كل سطر مع ميعاده في الصوت (ثواني) — الأوقات متقاسة من الصوت نفسه بالـsilence detection
const INTRO_LINES = [
  { t: 0.30,  text: 'أعزائي اللاعبين… و اللاعبات!' },
  { t: 4.15,  text: 'أظن مفيش لاعبة هتلعب اللعبة دي… بس أقدم لكم:' },
  { t: 9.10,  title: true },
  { t: 11.05, text: 'هنا صحاب هيتقاتلوا بعض، و نشوف مين الأقوى…' },
  { t: 15.00, text: 'اللي هو أنا. أكيد.' },
  { t: 18.25, text: 'المهم! استمتعوا باللعب أظن. سلام.' }
];
const INTRO_TITLE_END = 10.75;     // اسم اللعبة يقعد لحد هنا و بعدها يكمل كلام
const INTRO_END = 21.40;           // آخر الصوت: بعد «سلام» ندخل على شاشة الاختيار
const INTRO = { playing: false, t0: 0, raf: 0, audio: null, from: 'boot', built: false, dust: [], dustRAF: 0 };

function introSeen() {
  try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; }
}
function markIntroSeen() {
  try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) { }
}

function introBuild() {
  if (INTRO.built) return;
  const box = $('#inLines');
  if (!box) return;
  // سطر واحد بس في الشاشة: بنبدّل نصه، فمفيش أي فرصة لسطرين يركبوا فوق بعض
  box.innerHTML = '<p class="in-line" id="inLine"></p>';
  INTRO.lastLine = -1;
  INTRO.audio = new Audio(INTRO_AUDIO);
  INTRO.audio.preload = 'auto';
  INTRO.built = true;
}

function introDust() {
  const cv = $('#inDust');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  if (!INTRO.dust.length) {
    for (let i = 0; i < 70; i++) INTRO.dust.push({
      x: Math.random() * cv.width, y: Math.random() * cv.height,
      r: 0.7 + Math.random() * 2.1, vx: -6 + Math.random() * 16, vy: -4 - Math.random() * 12,
      a: 0.15 + Math.random() * 0.45, ph: Math.random() * 6.28
    });
  }
  let last = performance.now();
  const step = (now) => {
    if (UI.screen !== 'intro') { INTRO.dustRAF = 0; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const d of INTRO.dust) {
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.y < -10) { d.y = cv.height + 8; d.x = Math.random() * cv.width; }
      if (d.x < -10) d.x = cv.width + 8;
      const tw = 0.65 + 0.35 * Math.sin(now / 700 + d.ph);
      ctx.fillStyle = `rgba(255,236,200,${(d.a * tw).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill();
    }
    INTRO.dustRAF = requestAnimationFrame(step);
  };
  if (!INTRO.dustRAF) INTRO.dustRAF = requestAnimationFrame(step);
}

function showIntro(opts) {
  opts = opts || {};
  introBuild();
  INTRO.from = opts.from || 'boot';
  INTRO.playing = false;
  cancelAnimationFrame(INTRO.raf);
  const scr = $('#scr-intro');
  scr.classList.remove('fadeout');
  const l0 = $('#inLine'); if (l0) { l0.classList.remove('show'); l0.textContent = ''; }
  INTRO.lastLine = -1;
  $('#inTitle').classList.remove('show');
  $('#inStart').classList.remove('hidden');
  MUSIC.stop();
  showScreen('intro');
  introDust();
  // نحاول نشغّل الصوت على طول (لو الصفحة خدت لمسة قبل كده) و إلا نظهر زرار «ابدأ»
  introStart(true);
}

function introStart(silentTry) {
  const a = INTRO.audio;
  if (!a) return;
  a.currentTime = 0;
  const p = a.play();
  const go = () => {
    $('#inStart').classList.add('hidden');
    INTRO.playing = true;
    INTRO.t0 = performance.now();
    cancelAnimationFrame(INTRO.raf);
    INTRO.raf = requestAnimationFrame(introTick);
  };
  if (p && p.then) {
    p.then(go).catch(() => {
      if (!silentTry) go();          // مفيش صوت مسموح: نكمل بالصورة و النص بس
      else $('#inStart').classList.remove('hidden');
    });
  } else go();
}

function introNow() {
  const a = INTRO.audio;
  if (a && INTRO.playing && !a.paused && a.currentTime > 0) return a.currentTime;
  return (performance.now() - INTRO.t0) / 1000;
}

function introTick() {
  if (UI.screen !== 'intro') return;
  const t = introNow();
  let active = -1;
  INTRO_LINES.forEach((ln, i) => { if (t >= ln.t) active = i; });
  const lineEl = $('#inLine');
  if (lineEl && active !== INTRO.lastLine) {
    INTRO.lastLine = active;
    const ln = INTRO_LINES[active];
    if (!ln || ln.title) { lineEl.classList.remove('show'); lineEl.textContent = ''; }
    else {
      lineEl.classList.remove('show');
      lineEl.textContent = ln.text;
      lineEl.classList.toggle('quote', active === 1 || active === 4);
      void lineEl.offsetWidth;             // نعيد تشغيل الأنيميشن
      lineEl.classList.add('show');
    }
  }
  $('#inTitle').classList.toggle('show', active === 2 && t < INTRO_TITLE_END);
  if (t >= INTRO_END) { introFinish(); return; }
  INTRO.raf = requestAnimationFrame(introTick);
}

function introFinish() {
  cancelAnimationFrame(INTRO.raf);
  cancelAnimationFrame(INTRO.dustRAF);
  INTRO.dustRAF = 0;
  INTRO.playing = false;
  if (INTRO.audio) { try { INTRO.audio.pause(); INTRO.audio.currentTime = 0; } catch (e) { } }
  markIntroSeen();
  const scr = $('#scr-intro');
  scr.classList.add('fadeout');
  const go = INTRO.from === 'settings' ? 'settings' : 'select';
  setTimeout(() => {
    scr.classList.remove('fadeout');
    const l1 = $('#inLine'); if (l1) { l1.classList.remove('show'); l1.textContent = ''; }
    INTRO.lastLine = -1;
    $('#inTitle').classList.remove('show');
    showScreen(go);
    if (go === 'select') { UI.picks = [null, null]; UI.turn = 0; renderSelect(); }
  }, 560);
}

function showScreen(name) {
  UI.screen = name;
  Object.entries(screens).forEach(([k, el]) => el.classList.toggle('active', k === name));
  $('#hud').classList.toggle('hidden', name !== 'fight');
  $('#touch').classList.toggle('hidden', !(name === 'fight' && TOUCH));
  $('#pause').classList.add('hidden');
  if (name === 'settings') Object.values(UI.syncSegs || {}).forEach(f => { try { f(); } catch (e) { } });
  if (name === 'menu') MUSIC.play('menu');
  if (name === 'select') { MUSIC.play('menu'); renderSelect(); }
}

/* ---------- شاشة الاختيار ---------- */
let previewRAF = 0, pvT = 0;

function buildSelectGrid() {
  // صفّين متساويين، والمسرح في النص للبريفيو
  const top = $('#selGridTop'), bot = $('#selGridBottom');
  top.innerHTML = ''; bot.innerHTML = '';
  const ids = Object.keys(ASSETS.roster);
  const topCount = Math.ceil(ids.length / 2);        // عدد كروت الصف الأول (بيكبر مع الشخصيات الجديدة)
  top.style.gridTemplateColumns = `repeat(${topCount},1fr)`;
  ids.forEach((id, i) => {
    const c = ASSETS.roster[id];
    const card = document.createElement('button');
    card.className = 'card';
    card.dataset.id = id;
    const pic = c.selPortrait || c.portrait;      // بورتريه شاشة الاختيار (لو مش موجود نرجع للقديم)
    card.innerHTML = `<span class="pick"></span><div class="pimg" style="background-image:url('${pic}')"></div><b>${c.name}</b>`;
    const hoverOn = () => { UI.hover = id; markHover(); updatePreview(); };
    card.addEventListener('mouseenter', hoverOn);
    card.addEventListener('focus', hoverOn);
    card.addEventListener('click', () => pickChar(id));
    (i < topCount ? top : bot).appendChild(card);   // نص فوق و نص تحت
  });
  // كروت الصف التاني بنفس عرض كروت الصف الأول عشان الصفين يتطابقوا
  const w = `calc((100% - ${topCount - 1} * 1.1%) / ${topCount})`;
  bot.querySelectorAll('.card').forEach(c => { c.style.flexBasis = w; c.style.maxWidth = w; });
}

function markHover() {
  $$('#scr-select .card').forEach(card => card.classList.toggle('sel', card.dataset.id === UI.hover));
}

function pickChar(id) {
  SFX.play('select');
  SFX.playIf('voice-' + id + '-select');    // صوت الشخصية لما تختارها (لو ليها ملف)
  UI.hover = id;
  if (UI.picks[0] && UI.picks[1]) { UI.picks = [null, null]; UI.turn = 0; }
  UI.picks[UI.turn] = id;
  if ((UI.mode === 'cpu' || UI.mode === 'training') && UI.turn === 0) {
    // الخصم يختار لوحده (ضد الكمبيوتر و التدريب)
    setTimeout(() => {
      if (UI.picks[0] && !UI.picks[1]) {
        const others = Object.keys(ASSETS.roster).filter(x => x !== UI.picks[0]);
        UI.picks[1] = pick(others);
        renderSelect();
        SFX.play('confirm');
      }
    }, 420);
  } else if (UI.turn === 0) {
    UI.turn = 1;
  }
  renderSelect();
  updatePreview();
  SFX.play('confirm');
}

function renderSelect() {
  $$('#scr-select .card').forEach(card => {
    const id = card.dataset.id;
    card.classList.toggle('p1', UI.picks[0] === id);
    card.classList.toggle('p2', UI.picks[1] === id);
    card.classList.toggle('sel', UI.hover === id);
    const p = card.querySelector('.pick');
    p.textContent = UI.picks[0] === id ? '١' : UI.picks[1] === id ? '٢' : '';
  });
  const n1 = UI.picks[0] ? ASSETS.roster[UI.picks[0]].name : '—';
  const n2 = UI.picks[1] ? ASSETS.roster[UI.picks[1]].name : '—';
  $('#slot1').innerHTML = `<span>لاعب ١</span><b>${n1}</b>`;
  $('#slot2').innerHTML = `<span>${UI.mode === 'cpu' ? 'الكمبيوتر' : UI.mode === 'tower' ? 'الخصم (عشوائي)' : 'لاعب ٢'}</span><b>${n2}</b>`;
  // التاور و التدريب: الخصم بيتحدد عشوائي جوه startMatch، فمش محتاجين اختيار لاعب ٢
  const need2 = UI.mode !== 'tower' && UI.mode !== 'training';
  const ready = !!(UI.picks[0] && (UI.picks[1] || !need2));
  $('#btnStart').disabled = !ready;
  $('#selTurn').textContent = ready ? 'جاهزين' : (UI.turn === 0 ? 'لاعب ١ يختار' : 'لاعب ٢ يختار');
  updatePreview();
}

function updatePreview() {
  const id = UI.hover || UI.picks[0] || Object.keys(ASSETS.roster)[0];
  if (!id) return;
  const c = ASSETS.roster[id];
  $('#pvName').textContent = c.name;
  $('#pvTag').textContent = UI.picks[0] === id ? 'لاعب ١' : UI.picks[1] === id ? 'لاعب ٢' : 'استعراض';
  const st = chStats(id);
  $('#pvStats').innerHTML = `<span>الطول ${ASSETS.maxH || c.h}</span><span>١٢ حركة</span>` +
    (st.tag ? `<span class="pv-tagline">${st.tag}</span>` : '') +
    `<span>ضرر ×${st.dmg.toFixed(2)}</span><span>سرعة ×${st.spd.toFixed(2)}</span><span>صحة ${st.hp}</span>`;
  const moves = ASSETS.reg[id];
  const HIDDEN_MOVES = { fatality: 1, friend: 1 };
  $('#pvMoves').innerHTML = Object.keys(moves).filter(k => !HIDDEN_MOVES[k]).map(k => `<span>${MOVE_AR[k] || k}</span>`).join('');
  updateSkinBtn(id);
  startPreviewAnim(id);
}

/* زرار السكن: بيظهر بس لما يبقى فيه سكن تاني فريماته متحمّلة فعلاً،
   عشان محدش يدوس على حاجة مش بتغيّر حاجة. أول ما فريمات السكن توصل، بيظهر لوحده. */
function skinChoices(id) {
  return ['default'].concat(skinIds(id).filter(sid => skinReady(id, sid)));
}
function updateSkinBtn(id) {
  const btn = $('#pvSkin');
  if (!btn) return;
  const list = skinChoices(id || '');
  if (list.length < 2) { btn.hidden = true; return; }
  const cur = skinIdFor(id);
  const def = (SKINS.defs[id] || {})[cur] || {};
  btn.hidden = false;
  btn.querySelector('b').textContent = cur === 'default' ? 'السكن الأساسي' : (def.name || cur);
}
function cycleSkin() {
  const id = UI.hover || UI.picks[0] || Object.keys(ASSETS.roster)[0];
  if (!id) return;
  const list = skinChoices(id);
  if (list.length < 2) return;
  const cur = skinIdFor(id);
  const at = Math.max(0, list.indexOf(cur));
  const next = list[(at + 1) % list.length];
  SETTINGS.skins = SETTINGS.skins || {};
  SETTINGS.skins[id] = next;
  saveSettings();
  SFX.play('ui');
  updatePreview();
  const btn = $('#pvSkin');
  if (btn && !btn.hidden) btn.classList.add('pop');
  setTimeout(() => { const b = $('#pvSkin'); if (b) b.classList.remove('pop'); }, 220);
}

const PV_PORTRAITS = {};
function pvPortrait(src) {
  if (!src) return null;
  if (!PV_PORTRAITS[src]) { const im = new Image(); im.decoding = 'async'; im.src = src; PV_PORTRAITS[src] = im; }
  return PV_PORTRAITS[src];
}

function startPreviewAnim(id) {
  cancelAnimationFrame(previewRAF);
  const cv = $('#pvcanvas');
  const ctx = cv.getContext('2d');
  const img = ASSETS.chars[id];
  const moves = ASSETS.reg[id];
  const def = ASSETS.roster[id];
  pvT = 0;
  let last = performance.now();
  const step = (now) => {
    try {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    pvT += dt;
    const W = cv.width, H = cv.height;
    ctx.clearRect(0, 0, W, H);
    // خلفية
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 20, W / 2, H * 0.5, H * 0.75);
    g.addColorStop(0, 'rgba(229,37,125,.30)');
    g.addColorStop(1, 'rgba(20,6,30,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // حلقة
    ctx.strokeStyle = 'rgba(255,209,102,.25)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(W / 2, H - 42, W * 0.32, 16, 0, 0, 7); ctx.stroke();
    const m = moves.idle;
    const dur = m.dur / 1000;
    const tt = pvT % dur;
    let acc = 0, idx = 0;
    for (let i = 0; i < m.frame_ms.length; i++) { acc += m.frame_ms[i] / 1000; if (tt < acc) { idx = i; break; } idx = i; }
    const dx = (m.dx && m.dx[idx]) || 0;
    ctx.save();
    ctx.translate(W / 2, H - 38);
    ctx.imageSmoothingEnabled = false;
    const fs = framesFor(id);
    const setF = fs && fs.idle;   // فريمات الشخصية نفسها (أو فريمات السكن المختار)
    if (setF && setF.frames.length) {
      // الفريمات المستقلة عندها fps مش frame_ms — قبل كده كان بيكسر الرسم و الكادر يفضل فاضي
      const fms = setF.frame_ms || setF.frames.map(() => 1000 / (setF.fps || 6));
      let acc2 = 0, i2 = 0;
      for (let i = 0; i < fms.length; i++) { acc2 += fms[i] / 1000; if (tt < acc2) { i2 = i; break; } i2 = i; }
      const fr = setF.frames[Math.min(i2, setF.frames.length - 1)];
      const okImg = fr && fr.img && fr.img.complete && fr.img.naturalWidth > 0;
      if (okImg) {
        const ay = fr.ay || 816;
        const s = (H * 0.92) / ay;
        ctx.drawImage(fr.img, -fr.ax * s, -ay * s, fr.w * s, fr.h * s);
      } else {
        // الفريمات لسه بتتحمّل (موبايل بطيء): نعرض البورتريه بدل ما الكادر يفضل فاضي
        const pi = pvPortrait(def.selPortrait || def.portrait);
        if (pi && pi.complete && pi.naturalWidth) {
          const s2 = Math.min((H * 0.94) / pi.naturalHeight, (W * 0.92) / pi.naturalWidth);
          ctx.drawImage(pi, -pi.naturalWidth * s2 / 2, -pi.naturalHeight * s2, pi.naturalWidth * s2, pi.naturalHeight * s2);
        }
      }
    } else if (img && isSheetImg(img)) {
      const sc = (H * 0.80) / (def.h);
      ctx.drawImage(img, idx * 256, m.row * 256, 256, 256, (-128 + dx) * sc, -252 * sc, 256 * sc, 256 * sc);
    } else {
      // شخصية فريماتها لسه بتتحمّل: نعرض بورتريهها بدل ما الكادر يبقى فاضي
      const pi = pvPortrait(def.selPortrait || def.portrait);
      if (pi && pi.complete && pi.naturalWidth) {
        const s2 = Math.min((H * 0.94) / pi.naturalHeight, (W * 0.92) / pi.naturalWidth);
        ctx.drawImage(pi, -pi.naturalWidth * s2 / 2, -pi.naturalHeight * s2, pi.naturalWidth * s2, pi.naturalHeight * s2);
      }
    }
    ctx.restore();
    } catch (e) { console.warn('[preview]', e && e.message); }
    previewRAF = requestAnimationFrame(step);
  };
  previewRAF = requestAnimationFrame(step);
}

/* ---------- الإعدادات ---------- */
UI.syncSegs = {};
function bindSeg(sel, key, cast = v => v) {
  const box = $(sel);
  const sync = () => $$('button', box).forEach(b => b.classList.toggle('on', cast(b.dataset.v) === SETTINGS[key]));   // مقارنة بالقيمة بعد التحويل (صح للصح/غلط و للأرقام)
  $$('button', box).forEach(b => b.addEventListener('click', () => {
    SETTINGS[key] = cast(b.dataset.v);
    saveSettings(); applySettings(); sync(); SFX.play('ui');
  }));
  sync();
  UI.syncSegs[key] = sync;
  return sync;
}
function buildMoveTable() {
  const sel = $('#mvChar'), box = $('#mvTable');
  if (!sel || !box || !ASSETS.roster) return;
  const ids = Object.keys(ASSETS.roster);
  if (!sel.options.length) {
    ids.forEach(id => { const o = document.createElement('option'); o.value = id; o.textContent = ASSETS.roster[id].name; sel.appendChild(o); });
    sel.addEventListener('change', () => buildMoveTable());
  }
  const id = sel.value || ids[0];
  const reg = (ASSETS.reg && ASSETS.reg[id]) || {};
  const names = { punch1: 'لكمة ١', punch2: 'لكمة ٢', punch3: 'لكمة ٣', special1: 'مهارة ١', special2: 'مهارة ٢', ultimate: 'الالتميت' };
  const reach = REACH[id] || {};
  box.innerHTML = '<div class="mv-row head"><span>الحركة</span><span>ضرر</span><span>فريمات</span><span>مدى</span></div>';
  for (const mv of ['punch1', 'punch2', 'punch3', 'special1', 'special2', 'ultimate']) {
    const a = ATK[mv]; const m = reg[mv];
    if (!a || !m) continue;
    const dur = m.dur || 300;
    const su = Math.round(dur * a.win[0]), ac = Math.round(dur * (a.win[1] - a.win[0])), rc = dur - su - ac;
    const r = reach[mv] || a.reach;
    const row = document.createElement('div');
    row.className = 'mv-row';
    row.innerHTML = `<span>${names[mv]}</span><span>${a.dmg || '—'}</span><span>${su}/${ac}/${rc}</span><span>${r}</span>`;
    box.appendChild(row);
  }
}

function buildStagePicker() {
  const box = $('#setStage');
  if (!box) return;
  const list = ASSETS.stages || [];
  box.innerHTML = '';
  const add = (v, label) => {
    const b = document.createElement('button');
    b.dataset.v = v; b.textContent = label;
    b.addEventListener('click', () => { SETTINGS.stage = v; saveSettings(); buildStagePicker(); SFX.play('ui'); });
    box.appendChild(b);
  };
  add('random', 'عشوائي');
  list.forEach(st => add(st.id, st.name));
  $$('button', box).forEach(b => b.classList.toggle('on', (SETTINGS.stage || 'random') === b.dataset.v));
}

const QUAL = { parts: 1, ghost: true };
function applyQuality() {
  const q = SETTINGS.quality || 'high';
  QUAL.parts = q === 'low' ? 0.25 : q === 'mid' ? 0.6 : 1;
  QUAL.ghost = q !== 'low';
  if (document.body) document.body.dataset.q = q;
}
function applySettings() {
  applyQuality();
  TOUCH = SETTINGS.control === 'touch' || (SETTINGS.control === 'both' && TOUCH_CAPABLE);
  applyPadMode();
  if ($('#touch')) $('#touch').classList.toggle('hidden', !(UI.screen === 'fight' && TOUCH));
  SFX.setEnabled(SETTINGS.sound);
  SFX.setVolume(SETTINGS.volume);
  MUSIC.setEnabled(SETTINGS.music);
  MUSIC.setVolume(SETTINGS.volume * 0.55);
}
function bindSettingsUI() {
  const bt = $('#buildTag');
  if (bt) bt.textContent = BUILD + ' · ' + (isNativeApp() ? 'تطبيق' : 'متصفح');
  bindSeg('#setSound', 'sound', v => v === 'on');
  bindSeg('#setMusic', 'music', v => v === 'on');
  bindSeg('#setDiff', 'diff');
  bindSeg('#setRounds', 'rounds', v => parseInt(v, 10));
  bindSeg('#setShake', 'shake', v => v === 'on');
  bindSeg('#setControl', 'control', v => v);
  bindSeg('#setDpad', 'dpad', v => v);
  bindSeg('#setQuality', 'quality', v => v);

  buildStagePicker();
  const vol = $('#setVol');
  vol.value = Math.round(SETTINGS.volume * 100);
  vol.addEventListener('input', () => {
    SETTINGS.volume = vol.value / 100; saveSettings(); applySettings();
    const pv = $('#pauseVol'); if (pv) pv.value = vol.value;
  });
}

/* ---------- الإدخال ---------- */
const KEYS = {
  KeyA: [0, 'left'], KeyD: [0, 'right'], KeyW: [0, 'up'], KeyS: [0, 'down'],
  KeyF: [0, 'light'], KeyG: [0, 'special1'], KeyH: [0, 'special2'], KeyR: [0, 'ult'], KeyQ: [0, 'dash'], KeyE: [0, 'grab'],
  ArrowLeft: [1, 'left'], ArrowRight: [1, 'right'], ArrowUp: [1, 'up'], ArrowDown: [1, 'down'],
  KeyK: [1, 'light'], KeyL: [1, 'special1'], Semicolon: [1, 'special2'], KeyO: [1, 'ult'], KeyI: [1, 'dash'], Comma: [1, 'grab']
};
const TOUCH_CAPABLE = (navigator.maxTouchPoints || 0) > 0 || matchMedia('(pointer: coarse)').matches;
let TOUCH = TOUCH_CAPABLE;

let match = null;

function fighterFor(player) { return player === 0 ? (match && match.p1) : (match && match.p2); }

window.addEventListener('keydown', e => {
  if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); e.preventDefault(); return; }
  if (UI.screen === 'fight' && match && match.training) {
    if (e.code === 'KeyT') {   // إعادة ضبط التدريب
      match.p1.x = 400; match.p2.x = 880; match.p1.hp = match.p1.maxhp; match.p2.hp = match.p2.maxhp;
      match.p1.ghostHp = match.p1.maxhp; match.p2.ghostHp = match.p2.maxhp;
      match.p1.combo = 0; match.p2.combo = 0; match.trainStats = { dmg: 0, hits: 0, move: '—' };
      match.p1.state = 'idle'; match.p2.state = 'idle'; match.p1.setMove('idle'); match.p2.setMove('idle');
      SFX.play('ui'); e.preventDefault(); return;
    }
    if (e.code === 'KeyY') { match.p2Responds = !match.p2Responds; SFX.play('ui'); e.preventDefault(); return; }
  }
  if (UI.screen === 'select') {
    if (e.code === 'KeyA' || e.code === 'KeyD') { cyclePick(e.code === 'KeyA' ? -1 : 1); e.preventDefault(); return; }
    if (e.code === 'KeyF' || e.code === 'KeyK') { confirmPick(); e.preventDefault(); return; }
  }
  const k = KEYS[e.code];
  if (!k || !match || UI.screen !== 'fight') return;
  if (match.net === 'guest') { e.preventDefault(); netGuestInput(k[1], true); return; }
  e.preventDefault();
  const f = fighterFor(k[0]);
  if (!f) return;
  const act = k[1];
  if (act === 'left' || act === 'right' || act === 'down') { f.input[act] = true; return; }
  if (act === 'up') { f.input.up = true; return; }
  if (e.repeat) return;
  if (act === 'grab') { if (window.__game && window.__game.match) window.__game.match.tryGrab(f); return; }
  if (act === 'dash') f.request('dash');
  else if (act === 'light') f.request(f.isAttacking() && f.act && f.act.data.cancel ? f.act.data.cancel[0] : 'punch1');
  else f.request(act);
});

window.addEventListener('keyup', e => {
  const k = KEYS[e.code];
  if (!k || !match) return;
  if (match.net === 'guest') { netGuestInput(k[1], false); return; }
  const f = fighterFor(k[0]);
  if (!f) return;
  const act = k[1];
  if (act === 'up') f.input.up = false;
  else if (act in f.input) f.input[act] = false;
});

function cyclePick(d) {
  const ids = Object.keys(ASSETS.roster);
  const cur = UI.hover || UI.picks[UI.turn] || ids[0];
  let i = ids.indexOf(cur) + d;
  i = (i + ids.length) % ids.length;
  UI.hover = ids[i];
  renderSelect();
  SFX.play('ui');
}
function confirmPick() {
  pickChar(UI.hover || UI.picks[UI.turn] || Object.keys(ASSETS.roster)[0]);
}

/* لمس: جويستيك أو أزرار اتجاهات — الاختيار من الإعدادات و بيتحفظ */
function applyPadMode() {
  const stick = $('#tstick'), dpad = $('#tdpad');
  if (!stick || !dpad) return;
  const useDpad = SETTINGS.dpad === 'dpad';
  stick.classList.toggle('hidden', useDpad);
  dpad.classList.toggle('hidden', !useDpad);
  if (useDpad && window.__stickReset) window.__stickReset();
}
function bindStick() {
  const stick = $('#tstick'), knob = $('#tknob');
  if (!stick) return;
  const f0 = () => (match && match.p1);
  let last = { left: false, right: false, up: false, down: false };
  const apply = (st) => {
    const f = f0();
    if (f) { f.input.left = st.left; f.input.right = st.right; f.input.up = st.up; f.input.down = st.down; }
    if (match && match.net === 'guest') {
      ['left', 'right'].forEach(k => { if (st[k] !== last[k]) netGuestInput(k, st[k]); });
    }
    last = st;
  };
  const reset = () => { if (knob) knob.style.transform = 'translate(0px,0px)'; apply({ left: false, right: false, up: false, down: false }); };
  window.__stickReset = reset;
  let active = null;
  const move = (e) => {
    if (active === null || e.pointerId !== active) return;
    const r = stick.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const R = r.width * 0.42, d = Math.hypot(dx, dy) || 1, k = Math.min(1, R / d);
    if (knob) knob.style.transform = 'translate(' + (dx * k).toFixed(1) + 'px,' + (dy * k).toFixed(1) + 'px)';
    const th = R * 0.42;
    apply({ left: dx < -th, right: dx > th, up: dy < -th, down: dy > th });
  };
  stick.addEventListener('pointerdown', (e) => { e.preventDefault(); active = e.pointerId; stick.setPointerCapture(e.pointerId); move(e); });
  stick.addEventListener('pointermove', move);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => stick.addEventListener(ev, (e) => { if (e.pointerId === active) { active = null; reset(); } }));
}
/* لمس */
function bindTouch() {
  if (!TOUCH) return;
  $$('#touch .tbtn').forEach(btn => {
    const act = btn.dataset.act;
    const on = (e) => {
      e.preventDefault();
      btn.classList.add('press');
      if (match && match.net === 'guest') { netGuestInput(act, true); return; }
      const f = match && match.p1;
      if (!f) return;
      if (act === 'left' || act === 'right' || act === 'down') f.input[act] = true;
      else if (act === 'up') f.input.up = true;
      else if (act === 'dash') f.request('dash');
      else if (act === 'light') f.request('punch1');
      else f.request(act);
    };
    const off = (e) => {
      e.preventDefault();
      btn.classList.remove('press');
      if (match && match.net === 'guest') { netGuestInput(act, false); return; }
      const f = match && match.p1;
      if (!f) return;
      if (act === 'left' || act === 'right' || act === 'down') f.input[act] = false;
      if (act === 'up') f.input.up = false;
    };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('pointerleave', off);
  });
  bindStick();
  applyPadMode();
}

/* ---------- بدء المباراة ---------- */
// تحميل الباقي في الخلفية: فريمات الحركات و المؤثرات و المشاهد.
// اللعبة شغالة قبل ما يخلص، و أي ملف بيفشل بيتخطّى.
let REST_PROMISE = null;
function loadRestAssets() {
  if (REST_PROMISE) return REST_PROMISE;
  REST_PROMISE = (async () => {
    const step = async (fn, name) => { try { await fn(); } catch (e) { console.warn('[load] ' + name + ':', e && e.message); } };
    await step(loadFrameSets, 'frames');
    await step(loadCodeArt, 'codeArt');
    await step(loadProps, 'props');
    await step(loadFXSheets, 'fx');
    await step(loadPropSet, 'propSet');
    ASSETS.restReady = true;
    if (UI.screen === 'select') updatePreview();      // ممكن السكن بقى جاهز بعد ما الفريمات حمّلت
  })();
  return REST_PROMISE;
}

function attachFrames(f) {
  if (!f) return;
  const set = framesFor(f.id);
  f.frames = (set && Object.keys(set).length) ? set : null;
}

function startMatch() {
  // شخصيات ملهاش أطلس صالح (زياد محمد، فارس، نعنع الصغنن): لازم نستنى فريماتها قبل ما نبدأ
  if (!startMatch._waiting) {
    const need = [UI.picks[0], UI.picks[1]].filter(id => id && (!ASSETS.chars[id] || !isSheetImg(ASSETS.chars[id])));
    const missing = need.filter(id => !(ASSETS.frames[id] && Object.keys(ASSETS.frames[id]).length));
    if (missing.length) {
      startMatch._waiting = true;
      showScreen('loading');
      const lt = $('#loadtxt'); if (lt) lt.textContent = 'بنحمّل حركات ' + missing.map(id => (ASSETS.roster[id] || {}).name || id).join(' و ') + '…';
      const t0 = Date.now();
      const iv = setInterval(() => {
        const still = need.filter(id => !(ASSETS.frames[id] && Object.keys(ASSETS.frames[id]).length));
        if (!still.length || Date.now() - t0 > 12000) {
          clearInterval(iv); startMatch._waiting = false;
          if (lt) lt.textContent = 'بنجهّز الشخصيات…';
          startMatch();
        }
      }, 150);
      return;
    }
  }
  setTimeout(() => { if (match) { attachFrames(match.p1); attachFrames(match.p2); } }, 0);
  // اسم زر مهارة ٢ على التابلت حسب الشخصية (نعنع = قطة)
  { const tb = document.querySelector('.tbtn.atk.a3');
    if (tb) { const id0 = UI.picks[0]; const pt = id0 ? ((ASSETS.reg[id0].special2 || {}).proj || PROJ_TYPE[id0] || ((ASSETS.reg[id0].special2 || {}).src === 'catthrow' ? 'cat' : null)) : null;
      tb.textContent = PROJ_LABEL[pt] || 'مهارة ٢'; } }
  if (UI.mode === 'tower') {
    const pool = Object.keys(ASSETS.roster).filter(id => id !== UI.picks[0]);
    UI.picks[1] = pool[Math.floor(Math.random() * pool.length)];
    const lv = UI.tower.level;
    SETTINGS.diff = lv <= 3 ? 'easy' : lv <= 6 ? 'normal' : 'hard';
  } else if (UI.mode === 'training' && !UI.picks[1]) {
    const pool = Object.keys(ASSETS.roster).filter(id => id !== UI.picks[0]);
    UI.picks[1] = pool[Math.floor(Math.random() * pool.length)];
  }
  if (!UI.picks[0] || !UI.picks[1]) return;
  match = new Match({
    p1: UI.picks[0], p2: UI.picks[1], mode: UI.mode,
    difficulty: SETTINGS.diff, rounds: UI.mode === 'tower' ? 1 : SETTINGS.rounds, stage: SETTINGS.stage
  });
  $('#name1').textContent = match.p1.name;
  $('#name2').textContent = match.p2.name;
  // بورتريه صغير جنب البار
  const po1 = $('#port1'), po2 = $('#port2');
  if (po1) po1.src = (ASSETS.roster[match.p1.id] || {}).portrait || '';
  if (po2) po2.src = (ASSETS.roster[match.p2.id] || {}).portrait || '';
  $('#combo1').classList.remove('show');
  $('#combo2').classList.remove('show');
  showScreen('fight');
  SFX.boot();
  SFX.play('confirm');
}

function onMatchOver(m) {
  if (m && m.net === 'host') netSend({ t: 'end', winner: m.result || 'draw' });
  setTimeout(() => {
    if (!match || match !== m) return;
    if (UI.mode === 'tower') {
      const best = parseInt(localStorage.getItem('nanaa-tower-best') || '0', 10);
      if (m.result === 'p1' && UI.tower.level < UI.tower.max) {
        UI.tower.level++;
        if (UI.tower.level > best) localStorage.setItem('nanaa-tower-best', String(UI.tower.level));
        $('#resultTitle').textContent = `عدّيت المرحلة ${UI.tower.level - 1}`;
        $('#resultSub').textContent = `المرحلة الجاية ${UI.tower.level} من ${UI.tower.max} — صعوبة أعلى`;
        showScreen('result');
        setTimeout(() => { if (UI.mode === 'tower') startMatch(); }, 1800);
        return;
      }
      const reached = m.result === 'p1' ? UI.tower.max : UI.tower.level;
      if (reached > best) localStorage.setItem('nanaa-tower-best', String(reached));
      $('#resultTitle').textContent = m.result === 'p1' ? 'خلصت التاور!' : `وصلت للمرحلة ${reached}`;
      $('#resultSub').textContent = `أفضل نتيجة: المرحلة ${Math.max(best, reached)} من ${UI.tower.max}`;
      UI.tower.level = 1;
      showScreen('result');
      MUSIC.play('menu');
      return;
    }
    const p1w = m.result === 'p1', p2w = m.result === 'p2';
    $('#resultTitle').textContent = m.result === 'draw' ? 'تعادل' : `${p1w ? m.p1.name : m.p2.name} كسب`;
    $('#resultSub').textContent = `${m.p1.name} ${m.wins[0]} — ${m.wins[1]} ${m.p2.name}`;
    if (m.finMessage) $('#resultTitle').textContent = (p1w ? m.p1.name : m.p2.name) + ' — ' + m.finMessage;   // فتاليتي / فوز ودي
    showScreen('result');
    MUSIC.play('menu');
  }, 900);
}

function togglePause() {
  if (UI.screen !== 'fight' || !match) return;
  match.paused = !match.paused;
  const pv = $('#pauseVol');
  if (pv) pv.value = Math.round(SETTINGS.volume * 100);
  $('#pause').classList.toggle('hidden', !match.paused);
}

/* ---------- HUD ---------- */
function updateHUD() {
  if (!match) return;
  const { p1, p2 } = match;
  $('#hp1').style.width = (p1.hp / p1.maxhp * 100) + '%';
  $('#ghost1').style.width = (p1.ghostHp / p1.maxhp * 100) + '%';
  $('#hp2').style.width = (p2.hp / p2.maxhp * 100) + '%';
  $('#ghost2').style.width = (p2.ghostHp / p2.maxhp * 100) + '%';
  $('#hp1').parentElement.classList.toggle('low', p1.hp < 30);
  $('#hp2').parentElement.classList.toggle('low', p2.hp < 30);
  // رعشة + وميض لحظة الإصابة
  for (const [el, f] of [[$('#hp1').parentElement, p1], [$('#hp2').parentElement, p2]]) {
    const prev = parseFloat(el.dataset.hp || f.maxhp);
    if (f.hp < prev - 0.01) {
      el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit');
      clearTimeout(el.__hitT); el.__hitT = setTimeout(() => el.classList.remove('hit'), 200);
    }
    el.dataset.hp = String(f.hp);
  }
  for (const [id, f] of [['#meter1', p1], ['#meter2', p2]]) {
    const segs = $$('i', $(id));
    segs.forEach((s, i) => s.classList.toggle('on', i === 2 ? f.meter >= 99.9 : f.meter >= (i + 1) * 33.4));
    $(id).classList.toggle('full', f.meter >= 99.9);
  }
  $('#timer').textContent = Math.ceil(match.timer);
  const th = $('#trainhud');
  if (th) {
    th.classList.toggle('hidden', !match.training);
    if (match.training) {
      const p1 = match.p1;
      const mv = p1.state === 'attack' && p1.act ? p1.act.name : (p1.lastMoveName || p1.move || 'idle');
      const R = ASSETS.reg[p1.id] || {};
      const REGALIAS = { special2m: 'special2' };   // مفيش تايمنج مستقل للحركة دي، بتاخد تايمنج مهارة ٢
      const reg = R[mv] || R[REGALIAS[mv]] || null;
      const a = ATK[mv] || null;
      // الفريمات = مدة الكليب على 60 فريم/ثانية (مش الميلي ثانية)
      let fr = '—';
      if (reg) {
        const total = Math.max(1, Math.round((reg.dur || 300) / 1000 * 60));
        const melee = a && a.win && a.win[1] > a.win[0] && a.win[1] <= 1;   // ضربة قريبة ليها ستارت/أكتيف/ريكفري
        if (melee) {
          const su = Math.round(total * a.win[0]);
          const ac = Math.max(1, Math.round(total * (a.win[1] - a.win[0])));
          const rc = Math.max(0, total - su - ac);
          fr = `${su}/${ac}/${rc}`;
        } else {
          fr = String(total);   // مش ضربة قريبة (رمية/وقوف/مشي): طول الكليب بالفريمات
        }
      }
      const pt = a && a.projectile ? ((R[mv] || {}).proj || PROJ_TYPE[p1.id] || null) : null;
      const pn = pt ? (PROJ_LABEL[pt] || '') : '';
      $('#trMove').textContent = pn ? `${MV_LABEL[mv] || mv} — ${pn}` : (MV_LABEL[mv] || mv);
      $('#trFrames').textContent = fr;
      $('#trCombo').textContent = String(p1.combo || 0);
      $('#trDmg').textContent = String(match.trainStats.dmg);
    }
  }
  const pips = (n, el) => {
    el.innerHTML = '';
    for (let i = 0; i < match.needWins; i++) {
      const s = document.createElement('i');
      if (i < n) s.className = 'on';
      el.appendChild(s);
    }
  };
  pips(match.wins[0], $('#pips1'));
  pips(match.wins[1], $('#pips2'));
  const c1 = $('#combo1'), c2 = $('#combo2');
  const showCombo = (el, f) => {
    if (f.combo >= 2) {
      if (el.dataset.n !== String(f.combo)) {
        el.dataset.n = String(f.combo);
        el.textContent = '×' + f.combo;
        el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
        SFX.play('combo' + Math.min(f.combo, 6));
      }
      el.classList.add('show');
    }
    else el.classList.remove('show');
  };
  showCombo(c1, p1); showCombo(c2, p2);
}

/* ---------- الحلقة الرئيسية ---------- */
const canvas = $('#game');
const ctx = canvas.getContext('2d');

let acc = 0, lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  if (match && UI.screen === 'fight' && (!document.body.classList.contains('portrait') || document.body.classList.contains('skiprot'))) {
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard++ < 5 && match) {   // match ممكن تتشال في نص التحديث (قطع اتصال)
      match.update(STEP);
      acc -= STEP;
    }
    if (!match) { acc = 0; requestAnimationFrame(loop); return; }
    if (!SETTINGS.shake) match.shake = 0;
    match.render(ctx);
    updateHUD();
  } else {
    acc = 0;
  }
  requestAnimationFrame(loop);
}

function pickStage(pref) {
  const list = ASSETS.stages || [];
  if (!list.length) return null;
  if (pref && pref !== 'random') { const f = list.find(s => s.id === pref); if (f) return f; }
  return pick(list);
}

/* ---------- مقاس الشاشة ---------- */
function layout() {
  const portrait = window.innerHeight > window.innerWidth * 1.06;
  document.body.classList.toggle('portrait', portrait);
  if (!portrait) document.body.classList.remove('skiprot');   // رجع أفقي: التخطي بيتصفّر
  const stage = $('#stage');
  const w = window.innerWidth, h = window.innerHeight;
  const sCover = Math.max(w / VW, h / VH), sContain = Math.min(w / VW, h / VH);
  const s = (sCover / sContain) <= 1.12 ? sCover : sContain;
  stage.style.width = Math.round(VW * s) + 'px';
  stage.style.height = Math.round(VH * s) + 'px';
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 150));

/* ---------- تشغيل ---------- */
async function boot() {
  layout();
  loadSettings();
  bindSettingsUI();
  applySettings();

  screens.loading = $('#scr-loading');
  screens.intro = $('#scr-intro');
  screens.menu = $('#scr-menu');
  screens.select = $('#scr-select');
  screens.net = $('#scr-net');            // شاشة الهوت سبوت
  screens.settings = $('#scr-settings');
  screens.help = $('#scr-help');
  screens.result = $('#scr-result');
  screens.fight = document.createElement('div');   // شاشة فارغة للقتال
  screens.fight.className = 'screen';

  MUSIC.init();
  // المتصفح و الـWebView بيمنعوا الصوت قبل لمسة: أول لمسة بتفتح الـAudioContext
  {
    const unlock = () => {
      try { SFX.boot(); if (SFX.ctx && SFX.ctx.state === 'suspended') SFX.ctx.resume(); } catch (e) { }
      try { MUSIC.play(UI.screen === 'fight' ? 'fight' : 'menu'); } catch (e) { }
    };
    ['pointerdown', 'touchstart', 'keydown', 'mousedown'].forEach(ev =>
      window.addEventListener(ev, unlock, { passive: true }));
  }
  // لو الصفحة دي متفتوحة من سيرفر الهوست (مش جوه تطبيق الأندرويد و مش على جيت هَب)
  // بنحاول نتصل كضيف. لو مفيش سيرفر، بنكمل لعب عادي من غير أي رسالة.
  (function netAutoGuest() {
    try {
      if (netBridge()) return;                       // جوه الـAPK: فيه bridge
      if (isNativeApp()) return;                     // جوه التطبيق من غير bridge: مش ضيف
      if (location.protocol !== 'http:' && location.protocol !== 'https:') return;   // file:// مفيش شبكة
      if (!location.hostname) return;
      if (/github\.io$/.test(location.hostname)) return;
      const q = new URLSearchParams(location.search);
      if (q.get('netrelay')) return;                 // ده هوست اختبار
      if (!q.get('netguest')) return;                // الضيف بيدخل من شاشة الهوت سبوت، مش تلقائي
      const target = q.get('netguest');
      setTimeout(() => { if (!NET.role && !match) netGuestConnect(target); }, 700);
    } catch (e) { }
  })();
  SFX.boot();

  try { await Promise.all([document.fonts.load('900 40px Cairo'), document.fonts.load('800 20px Cairo'), document.fonts.load('600 16px Cairo'), document.fonts.load('400 20px Lalezar')]); } catch (e) { }
  await SFX.loadManifest();

  const fill = $('#loadfill'), txt = $('#loadtxt');
  try {
    await loadAssets(p => {
      fill.style.width = (p * 100).toFixed(0) + '%';
      txt.textContent = p < 0.98 ? `بنجهّز الشخصيات… ${(p * 100) | 0}%` : 'جاهز!';
    });
  } catch (e) {
    const f = IMG_ERR.first;
    const why = (e && e.message) || 'unknown';
    const detail = f ? `أول ملف فشل: ${f.src} (${f.err})` : `الخطأ: ${why}`;
    const where = `الصفحة: ${location.protocol}//${location.host}${location.pathname}`;
    txt.innerHTML = 'اللعبة مش قادرة تحمّل ملفاتها.<br>' +
      `<span style="font-size:.8em;opacity:.85;direction:ltr;display:block">${detail}</span>` +
      `<span style="font-size:.8em;opacity:.85;direction:ltr;display:block">${where}</span>`;
    console.error('[boot] failed', { why, first: f, protocol: location.protocol, href: location.href });
    return;
  }
  buildSelectGrid();
  {
    const tc = document.getElementById('tagChars');
    if (tc) tc.textContent = String(Object.keys(ASSETS.roster).length).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  }
  buildStagePicker();   // المراحل بقت محمّلة: ابني القايمة تاني
  buildMoveTable();
  if (introSeen()) showScreen('menu'); else showIntro({ from: 'boot' });   // أول تشغيل: المقدمة
  setTimeout(() => loadRestAssets(), 60);   // الباقي في الخلفية، مبيوقفش اللعب
  requestAnimationFrame(loop);

  // الموسيقى بتبدأ بأول لمسة
  const kick = () => {
    SFX.boot();
    if (UI.screen === 'menu') MUSIC.play('menu');
    window.removeEventListener('pointerdown', kick);
    window.removeEventListener('keydown', kick);
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
  MUSIC.play('menu');

  // أزرار
  $('#btn-play').addEventListener('click', () => { SFX.play('confirm'); UI.picks = [null, null]; UI.turn = 0; showScreen('select'); });
  // زرار تنزيل الـAPK: بيظهر في المتصفح بس، و بعد ما يتأكد إن فيه نسخة منشورة فعلاً.
  // جوه تطبيق الأندرويد (أوفلاين و من غير نت) بيتشال خالص.
  {
    const apk = $('#btn-apk');
    const inApk = isNativeApp();
    if (apk && !inApk) {
      apk.addEventListener('click', () => SFX.play('ui'));
      // فحص واحد عند فتح القايمة: الزرار مبيظهرش غير لما النسخة تكون موجودة فعلاً
      apkAvailable().then(ok => apk.classList.toggle('show', ok));
    }
  }
  $('#btn-net').addEventListener('click', () => { SFX.play('confirm'); netOpenScreen(); });
  $('#netConnect').addEventListener('click', () => {
    SFX.play('confirm');
    netGuestConnect(($('#netIp') && $('#netIp').value) || '');
  });
  $('#netRoleHost').addEventListener('click', () => { SFX.play('confirm'); netChooseRole('host'); });
  // رجوع صريح: مش معتمد على أي handler تاني، و بيقفل أي محاولة اتصال
  {
    const back = $('#netBack');
    if (back) back.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      SFX.play('ui');
      if (NET.readyTimer) { clearInterval(NET.readyTimer); NET.readyTimer = null; }
      if (NET.ws) { try { NET.ws.close(); } catch (e) { } }
      NET.role = null; NET.status = 'idle'; NET.err = '';
      showScreen('menu');
    });
  }
  $('#netRoleGuest').addEventListener('click', () => { SFX.play('confirm'); netChooseRole('guest'); });
  $('#btn-settings').addEventListener('click', () => { SFX.play('ui'); showScreen('settings'); });
  $('#btnIntroPlay').addEventListener('click', () => { SFX.play('confirm'); introStart(false); });
  $('#btnIntroSkip').addEventListener('click', () => { SFX.play('ui'); introFinish(); });
  $('#btnIntroAgain').addEventListener('click', () => { SFX.play('ui'); showIntro({ from: 'settings' }); });
  $('#btn-help').addEventListener('click', () => { SFX.play('ui'); showScreen('help'); });
  $$('[data-nav]').forEach(b => b.addEventListener('click', () => {
    SFX.play('ui');
    const to = b.dataset.nav;
    if (to === 'menu' && UI.settingsFrom === 'pause') {   // الإعدادات اللي اتفتحت من الوقفة ترجع للوقفة
      UI.settingsFrom = null; showScreen('fight'); $('#pause').classList.remove('hidden'); return;
    }
    showScreen(to);
  }));
  $$('.mode').forEach(b => b.addEventListener('click', () => {
    UI.mode = b.dataset.mode;
    if (UI.mode === 'tower') { UI.tower.level = 1; UI.tower.active = true; }
    $$('.mode').forEach(x => x.classList.toggle('active', x === b));
    UI.picks = [null, null]; UI.turn = 0;
    renderSelect(); SFX.play('ui');
  }));
  $('#btnRandom').addEventListener('click', () => {
    const ids = Object.keys(ASSETS.roster);
    // عشوائي = يختار الخصم. اختيار اللاعب نفسه ميتغيّرش لو هو مختار بالفعل.
    if (!UI.picks[0]) UI.picks[0] = pick(ids);
    const pool = ids.filter(x => x !== UI.picks[0]);
    UI.picks[1] = pick(pool);
    UI.turn = 0; UI.hover = UI.picks[1];
    renderSelect(); SFX.play('confirm');
  });
  $('#btnStart').addEventListener('click', startMatch);
  $('#btnRematch').addEventListener('click', () => { SFX.play('confirm'); startMatch(); });
  const skinBtn = $('#pvSkin');
  if (skinBtn) skinBtn.addEventListener('click', cycleSkin);
  $('#btnChangeChar').addEventListener('click', () => { SFX.play('ui'); UI.picks = [null, null]; UI.turn = 0; showScreen('select'); });
  $('#btnToMenu').addEventListener('click', () => { SFX.play('ui'); match = null; showScreen('menu'); });
  $('#pausebtn').addEventListener('click', togglePause);
  const mb = $('#musicbtn');
  const syncMusicBtn = () => { if (mb) mb.classList.toggle('off', !SETTINGS.music); };
  if (mb) {
    syncMusicBtn();
    mb.addEventListener('click', () => {
      SETTINGS.music = !SETTINGS.music; saveSettings(); applySettings(); syncMusicBtn();
      if (UI.syncSegs && UI.syncSegs.music) UI.syncSegs.music();
      SFX.play('ui');
    });
  }
  $$('[data-pause]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.pause;
    SFX.play('ui');
    if (a === 'resume') togglePause();
    if (a === 'restart') { togglePause(); startMatch(); }
    if (a === 'settings') { UI.settingsFrom = 'pause'; $('#pause').classList.add('hidden'); showScreen('settings'); }
    if (a === 'menu') { match = null; $('#pause').classList.add('hidden'); showScreen('menu'); }
  }));
  const pv = $('#pauseVol');
  if (pv) {
    pv.value = Math.round(SETTINGS.volume * 100);
    pv.addEventListener('input', () => {
      SETTINGS.volume = pv.value / 100; saveSettings(); applySettings();
      const sv = $('#setVol'); if (sv) sv.value = pv.value;
    });
  }
  bindTouch();
  const rs = $('#rotSkip');
  if (rs) rs.addEventListener('click', () => { document.body.classList.add('skiprot'); SFX.play('ui'); });
  initMenu();

  // حماية: أي تفاعل يشغّل الصوت
  document.addEventListener('pointerdown', () => { if (SFX.ctx && SFX.ctx.state === 'suspended') SFX.ctx.resume(); }, { passive: true });
}


/* ==========================================================================
   القايمة الرئيسية: حركة (شخصيات بتتنفس + نجوم + نيون)
   ========================================================================== */
const MENU = { l: null, r: null, t: 0, swapT: 0, parts: [] };
function menuFrameSet(id) {
  const f = ASSETS.frames && ASSETS.frames[id];
  const set = f && f.idle;
  return set && set.frames && set.frames.length ? set : null;
}
function menuDrawChar(cv, id, t) {
  const set = menuFrameSet(id);
  if (!set) return false;
  const fps = set.fps || 8;
  let idx = Math.floor((t || 0) * fps) % set.frames.length;
  if (!(idx >= 0)) idx = 0;
  const fr = set.frames[idx];
  if (!fr) { window.__menuErr = { id, t, idx, len: set.frames.length, fps }; return false; }
  const cw = Math.max(fr.ax, fr.w - fr.ax) * 2;
  if (cv.width !== cw || cv.height !== fr.ay) { cv.width = cw; cv.height = fr.ay; }
  // الطول على الشاشة بيتناسب مع طول الفريم نفسه: نعنع الصغنن يفضل أقصر من الكل
  const baseH = Math.min(window.innerHeight * 0.58, 430);
  const hCss = Math.round(baseH * fr.ay / 800);
  if (cv.dataset.h !== String(hCss)) { cv.dataset.h = String(hCss); cv.style.height = hCss + 'px'; }
  const ctx2 = cv.getContext('2d');
  ctx2.clearRect(0, 0, cv.width, cv.height);
  ctx2.drawImage(fr.img, cw / 2 - fr.ax, 0, fr.w, fr.h);
  return true;
}
function menuPool() {
  const ids = Object.keys(ASSETS.roster || {}).filter(id => menuFrameSet(id) && id !== 'cats');
  return ids.length ? ids : [];
}
function menuPick(pool, not) {
  const list = pool.filter(id => id !== not);
  return list[Math.floor(Math.random() * list.length)] || pool[0];
}
function initMenu() {
  const cvL = $('#menuCharL'), cvR = $('#menuCharR'), fx = $('#menuFx');
  if (!cvL || !cvR || !fx) return;
  const fctx = fx.getContext('2d');
  let seed = 20260801; const rnd2 = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 150; i++) MENU.parts.push({
    x: rnd2() * 1280, y: rnd2() * 720, r: 0.6 + rnd2() * 1.9,
    vy: -4 - rnd2() * 12, vx: -4 + rnd2() * 8, a: 0.2 + rnd2() * 0.7, ph: rnd2() * 6.28
  });
  const pool = menuPool();
  if (!pool.length) return;
  MENU.l = pool[0]; MENU.r = pool[1] || pool[0];
  let last = performance.now();
  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (UI.screen === 'menu') {
      MENU.t += dt; MENU.swapT += dt;
      menuDrawChar(cvL, MENU.l, MENU.t);
      menuDrawChar(cvR, MENU.r, MENU.t + 0.37);
      // نجوم و جزيئات
      fctx.clearRect(0, 0, 1280, 720);
      for (const p of MENU.parts) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.ph += dt * 2;
        if (p.y < -6) { p.y = 726; p.x = rnd2() * 1280; }
        if (p.x < -6) p.x = 1286; if (p.x > 1286) p.x = -6;
        const al = p.a * (0.55 + 0.45 * Math.sin(p.ph));
        fctx.fillStyle = `rgba(210,235,255,${al.toFixed(3)})`;
        fctx.beginPath(); fctx.arc(p.x, p.y, p.r, 0, 7); fctx.fill();
      }
      // تبديل الشخصيات كل شوية
      if (MENU.swapT > 7) {
        MENU.swapT = 0;
        cvL.classList.add('fade'); cvR.classList.add('fade');
        setTimeout(() => {
          MENU.l = menuPick(pool, MENU.l); MENU.r = menuPick(pool, MENU.r);
          cvL.classList.remove('fade'); cvR.classList.remove('fade');
        }, 400);
      }
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

window.__menu = { menuDrawChar, menuFrameSet, MENU };
window.__game = { get match() { return match; }, set match(v) { match = v; }, startMatch, Match, UI, SETTINGS, ASSETS, ATK, GROUND, S, VW, SFX, PROPS, NET, netSend, netGuestInput, isNativeApp };
boot();
