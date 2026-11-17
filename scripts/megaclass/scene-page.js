// scene-page.js — animasi adegan (berjalan di Chromium). Fungsi MURNI dari waktu t: window.__update(t) menata semua elemen; deterministik.
(() => {
  const SB = window.__SB; const PAL = window.__PAL; const ICONS = window.__ICONS; const CFG = window.__CFG;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let acc = 0;
  const scenes = SB.scenes.map((s) => { const st = acc; acc += s.seconds; return Object.assign({}, s, { start: st, end: acc, pal: PAL[s.palette || SB.palette] }); });
  window.__TOTAL = acc; window.__SCENES = scenes.map((s) => ({ start: s.start, end: s.end, type: s.type }));
  const root = document.getElementById('root');
  const words = (t) => String(t).split(/\s+/).filter(Boolean);
  const icon = (n) => (ICONS[n] || '');
  const brand = '<div class="brand"><span class="mc">MC</span><span><i class="a">MEGA</i> <i class="b">CLASS</i> <i class="c">DIGITAL</i></span></div>';
  const wordSpans = (t) => words(t).map((w) => '<span class="w">' + esc(w) + '</span>').join(' ');
  function body(s) {
    const d = s.data || {};
    if (s.type === 'hook') return '<div class="bigicon">' + icon(d.icon) + '</div><h1 class="ttl hook">' + wordSpans(d.title) + '</h1><div class="ul"></div>' + (d.subtitle ? '<p class="hsub">' + esc(d.subtitle) + '</p>' : '');
    if (s.type === 'angka') {
      const pts = [];
      for (let i = 0; i < 26; i++) { const a = (i * 137.5) * Math.PI / 180; const r = 40 + ((i * 53) % 230); pts.push('<circle class="dot" data-i="' + i + '" cx="' + (310 + Math.cos(a) * r).toFixed(1) + '" cy="' + (310 + Math.sin(a) * r).toFixed(1) + '" r="' + (5 + (i % 4) * 2) + '" fill="' + (i % 3 ? 'var(--accent2)' : '#fb7185') + '"/>'); }
      const hex = (r, st, c) => '<polygon class="hx" points="' + [0, 1, 2, 3, 4, 5].map((k) => (310 + Math.cos(k * Math.PI / 3) * r).toFixed(1) + ',' + (310 + Math.sin(k * Math.PI / 3) * r).toFixed(1)).join(' ') + '" fill="none" stroke="' + c + '" stroke-width="' + st + '"/>';
      return '<div class="hud"><svg viewBox="0 0 620 620">' + hex(290, 10, 'var(--accent)') + hex(215, 7, 'var(--accent2)') + hex(140, 5, 'var(--accent)') + pts.join('') + '</svg></div><div class="num">0</div><p class="unit">' + esc(d.unit) + '</p>' + (d.source ? '<p class="src">' + esc(d.source) + '</p>' : '');
    }
    if (s.type === 'alur') return '<div class="chain">' + d.nodes.map((n, i) => (i ? '<div class="link"></div>' : '') + '<div class="node">' + esc(n) + '</div>').join('') + '</div>';
    if (s.type === 'perbandingan') { const side = (x) => '<div class="card"><h3>' + esc(x.title) + '</h3><ul>' + (x.items || []).map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul></div>'; return '<div class="cmp">' + side(d.left) + '<div class="vs">VS</div>' + side(d.right) + '</div>'; }
    if (s.type === 'bar') return '<div class="bars">' + d.bars.map((b) => '<div class="bar" data-v="' + b.value + '"><div class="lb">' + esc(b.label) + '</div><div class="tr"><div class="fl"></div><div class="tx">' + esc(b.text || '') + '</div></div></div>').join('') + '</div>';
    if (s.type === 'ikon') return '<div class="bigicon" style="width:380px;height:380px">' + icon(d.icon) + '</div>' + (d.title ? '<h2 class="ttl small">' + esc(d.title) + '</h2>' : '') + '<div class="calls">' + (d.callouts || []).map((c) => '<div class="call">' + esc(c) + '</div>').join('') + '</div>';
    if (s.type === 'iso') {
      const W = 150; const G = 60; const n = d.bars.length; const tot = n * W + (n - 1) * G;
      const cols = d.bars.map((b, i) => '<div class="col' + (i % 2 ? ' b' : '') + '" data-i="' + i + '" data-v="' + b.value + '" style="left:' + (i * (W + G) - tot / 2).toFixed(0) + 'px;top:' + (-W / 2) + 'px"><div class="ft"></div><div class="ff"></div><div class="fr"></div></div>').join('');
      const legend = d.bars.map((b, i) => '<div class="lg"><i class="lgdot' + (i % 2 ? ' b' : '') + '"></i><b>' + esc(b.label) + '</b><span>' + esc(b.text || '') + '</span></div>').join('');
      return '<div class="isowrap"><div class="iso"><div class="isofloor" style="left:' + (-tot / 2 - 40).toFixed(0) + 'px;top:' + (-W / 2 - 40) + 'px;width:' + (tot + 80) + 'px;height:' + (W + 80) + 'px"></div>' + cols + '</div></div><div class="legend">' + legend + '</div>';
    }
    if (s.type === 'kubus3d') {
      const faces = ['f', 'b', 'r', 'l', 't', 'u'].map((k) => '<div class="cf ' + k + '">' + (icon(d.icon) || '<span class="mcmark">MC</span>') + '</div>').join('');
      return '<div class="s3d"><div class="cube">' + faces + '</div>' + d.nodes.map((t) => '<div class="orb"><div class="orbc">' + esc(t) + '</div></div>').join('') + '</div>' + (d.title ? '<h2 class="ttl small">' + esc(d.title) + '</h2>' : '');
    }
    if (s.type === 'cta') return '<h1 class="ttl cta">' + wordSpans(d.title) + '</h1>' + (d.subtitle ? '<p class="hsub">' + esc(d.subtitle) + '</p>' : '') + '<div class="ctabox"><div>' + esc(CFG.site) + '</div><div>WhatsApp ' + esc(CFG.whatsapp) + '</div></div>';
    return '';
  }
  const bare = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  scenes.forEach((s, i) => {
    s.idx = i; const el = document.createElement('section'); el.className = 'sc' + (s.type === 'dunia' ? ' dunia' : ''); el.style.zIndex = String(i + 1);
    for (const k of Object.keys(s.pal)) el.style.setProperty('--' + k, s.pal[k]);
    const hl = (s.highlight || []).flatMap((h) => words(h).map(bare)).filter(Boolean);
    const sub = words(s.caption).map((w) => '<span class="sw' + (hl.includes(bare(w)) ? ' h' : '') + '">' + esc(w) + '</span>').join(' ');
    el.innerHTML = '<div class="circ c1"></div><div class="circ c2"></div>' + brand + (s.label ? '<div class="pill">' + esc(s.label) + '</div>' : '') + '<div class="stage">' + body(s) + '</div><div class="sub"><div class="subbox">' + sub + '</div></div><div class="flash"></div>';
    root.appendChild(el); s.el = el;
  });
  const q = (el, sel) => Array.prototype.slice.call(el.querySelectorAll(sel));
  const fmtNum = (v) => { const m = /^([^\d]*)([\d.,]+)(.*)$/.exec(v) || ['', '', v, '']; const raw = m[2]; const thousands = /[.,]\d{3}(?!\d)/.test(raw); const n = thousands ? Number(raw.replace(/[.,]/g, '')) : Number(raw.replace(',', '.')); const dec = thousands ? 0 : (raw.split(/[.,]/)[1] || '').length; return { pre: m[1], suf: m[3], n: n, dec: dec }; };
  const group = (x, dec) => { const s = x.toFixed(dec); const p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return p.join(','); };
  function anim(s, l) {
    const el = s.el; const p = clamp(l / s.seconds); const st = el.querySelector('.stage');
    st.style.transform = 'scale(' + (1 + 0.035 * p).toFixed(4) + ')';
    q(el, '.c1').forEach((c) => { c.style.transform = 'translate(' + (-40 * p).toFixed(1) + 'px,' + (50 * p).toFixed(1) + 'px)'; });
    q(el, '.c2').forEach((c) => { c.style.transform = 'translate(' + (60 * p).toFixed(1) + 'px,' + (-40 * p).toFixed(1) + 'px)'; });
    const d = s.data || {};
    const set = (e, a, y) => { e.style.opacity = a.toFixed(3); e.style.transform = 'translateY(' + ((1 - a) * (y || 0)).toFixed(1) + 'px)'; };
    if (s.type === 'hook' || s.type === 'cta') {
      q(el, '.ttl .w').forEach((w, i) => { const a = easeOut((l - 0.15 - i * 0.08) / 0.45); w.style.opacity = a.toFixed(3); w.style.transform = 'translateY(' + ((1 - a) * 44).toFixed(1) + 'px)'; });
      q(el, '.ul').forEach((u) => { u.style.width = (easeOut((l - 0.6) / 0.6) * 360).toFixed(1) + 'px'; });
      q(el, '.hsub').forEach((e) => set(e, ease((l - 0.9) / 0.5), 20));
      q(el, '.bigicon').forEach((e) => { const a = easeOut(l / 0.7); e.style.opacity = a.toFixed(3); e.style.transform = 'scale(' + ((0.6 + 0.4 * a) * (1 + 0.025 * Math.sin(l * 3))).toFixed(4) + ')'; });
      q(el, '.ctabox').forEach((e) => { const a = ease((l - 1.1) / 0.5); e.style.opacity = a.toFixed(3); e.style.transform = 'scale(' + ((0.92 + 0.08 * a) * (1 + 0.012 * Math.sin(l * 4))).toFixed(4) + ')'; });
    }
    if (s.type === 'angka') {
      const f = fmtNum(d.value); const cur = f.n * easeOut(l / Math.min(2.4, s.seconds * 0.6));
      q(el, '.num').forEach((e) => { e.textContent = f.pre + group(cur, f.dec) + f.suf; e.style.opacity = easeOut(l / 0.4).toFixed(3); });
      q(el, '.hx').forEach((h, i) => { h.style.transformOrigin = '310px 310px'; h.style.transform = 'rotate(' + ((i % 2 ? -1 : 1) * l * (14 + i * 9)).toFixed(2) + 'deg)'; });
      q(el, '.dot').forEach((c) => { const i = Number(c.getAttribute('data-i')); c.style.opacity = (0.35 + 0.65 * Math.abs(Math.sin(l * 2.2 + i))).toFixed(3); });
      q(el, '.hud').forEach((e) => { e.style.opacity = easeOut(l / 0.5).toFixed(3); });
      q(el, '.unit').forEach((e) => set(e, ease((l - 0.6) / 0.5), 18));
      q(el, '.src').forEach((e) => set(e, ease((l - 1.2) / 0.5), 10));
    }
    if (s.type === 'alur') {
      const ns = q(el, '.node'); const ls = q(el, '.link'); let last = -1;
      ns.forEach((n, i) => { const a = easeOut((l - 0.3 - i * 0.7) / 0.45); if (a > 0.5) last = i; n.style.opacity = a.toFixed(3); n.style.transform = 'translateY(' + ((1 - a) * 40).toFixed(1) + 'px) scale(' + (0.9 + 0.1 * a).toFixed(3) + ')'; });
      ns.forEach((n, i) => n.classList.toggle('act', i === last));
      ls.forEach((e, i) => { e.style.height = (easeOut((l - 0.55 - i * 0.7) / 0.35) * 56).toFixed(1) + 'px'; });
    }
    if (s.type === 'perbandingan') {
      q(el, '.card').forEach((c, i) => { const a = easeOut((l - 0.3 - i * 1.1) / 0.5); c.style.opacity = a.toFixed(3); c.style.transform = 'translateX(' + ((i ? 1 : -1) * (1 - a) * 120).toFixed(1) + 'px)'; q(c, 'li').forEach((li, j) => { li.style.opacity = easeOut((l - 0.7 - i * 1.1 - j * 0.35) / 0.4).toFixed(3); }); });
      q(el, '.vs').forEach((e) => { const a = easeOut((l - 0.9) / 0.4); e.style.opacity = a.toFixed(3); e.style.transform = 'scale(' + (0.6 + 0.4 * a).toFixed(3) + ')'; });
    }
    if (s.type === 'bar') q(el, '.bar').forEach((b, i) => { const a = easeOut((l - 0.3 - i * 0.3) / 0.9); b.style.opacity = clamp(a * 3).toFixed(3); b.querySelector('.fl').style.width = (Number(b.getAttribute('data-v')) * a).toFixed(1) + '%'; });
    if (s.type === 'ikon') {
      q(el, '.bigicon').forEach((e) => { const a = easeOut(l / 0.6); e.style.opacity = a.toFixed(3); e.style.transform = 'scale(' + ((0.7 + 0.3 * a) * (1 + 0.03 * Math.sin(l * 3.2))).toFixed(4) + ')'; });
      q(el, '.ttl').forEach((e) => set(e, ease((l - 0.5) / 0.5), 24));
      q(el, '.call').forEach((e, i) => set(e, easeOut((l - 1 - i * 0.7) / 0.45), 30));
    }
    if (s.type === 'iso') {
      q(el, '.isowrap').forEach((e) => { e.style.opacity = easeOut(l / 0.4).toFixed(3); });
      q(el, '.iso').forEach((e) => { e.style.transform = 'rotateX(58deg) rotateZ(' + (45 + Math.sin(l * 0.9) * 7).toFixed(2) + 'deg)'; });
      q(el, '.col').forEach((c, i) => { const a = easeOut((l - 0.3 - i * 0.35) / 0.9); const h = Number(c.getAttribute('data-v')) / 100 * 340 * a + 2; c.querySelector('.ft').style.transform = 'translateZ(' + h.toFixed(1) + 'px)'; c.querySelector('.ff').style.height = h.toFixed(1) + 'px'; c.querySelector('.fr').style.width = h.toFixed(1) + 'px'; });
      q(el, '.lg').forEach((e, i) => set(e, easeOut((l - 0.8 - i * 0.3) / 0.45), 24));
    }
    if (s.type === 'kubus3d') {
      q(el, '.cube').forEach((e) => { const a = easeOut(l / 0.7); e.style.transform = 'rotateX(' + (-22 + Math.sin(l * 1.1) * 8).toFixed(2) + 'deg) rotateY(' + (l * 55).toFixed(2) + 'deg) scale(' + (0.6 + 0.4 * a).toFixed(3) + ')'; });
      q(el, '.orb').forEach((e, i, all) => { const ang = i * 360 / all.length + l * 38; const a = easeOut((l - 0.5 - i * 0.25) / 0.5); e.style.opacity = a.toFixed(3); e.style.transform = 'rotateX(-12deg) rotateY(' + ang.toFixed(2) + 'deg) translateZ(310px) rotateY(' + (-ang).toFixed(2) + 'deg)'; });
      q(el, '.ttl').forEach((e) => set(e, ease((l - 0.6) / 0.5), 24));
    }
    if (s.type === 'dunia' && window.__world) window.__world.show(s.idx, l, s);
    const sw = q(el, '.sw'); const shown = Math.ceil(sw.length * clamp((l - 0.25) / (s.seconds * 0.7)));
    sw.forEach((w, i) => w.classList.toggle('on', i < shown));
  }
  window.__update = (t) => {
    let duniaOn = false;
    scenes.forEach((s, i) => {
      const vis = t >= s.start && t < s.end + 0.5 && !(i < scenes.length - 1 && t >= scenes[i + 1].start + 0.5);
      s.el.style.display = vis ? 'block' : 'none'; if (!vis) return; if (s.type === 'dunia') duniaOn = true;
      const l = Math.max(0, t - s.start); const e = i === 0 ? 1 : ease(l / 0.45); const tr = s.transition || 'fade';
      let op = 1; let tf = ''; let fl = 0;
      if (tr === 'fade') op = e;
      else if (tr === 'slide') { op = Math.max(e, 0.01); tf = 'translateX(' + ((1 - e) * 160).toFixed(1) + 'px)'; }
      else if (tr === 'zoom') { op = e; tf = 'scale(' + (1.1 - 0.1 * e).toFixed(4) + ')'; }
      else if (tr === 'flash') { fl = (1 - e) * 0.9; }
      s.el.style.opacity = op.toFixed(3); s.el.style.transform = tf; s.el.querySelector('.flash').style.opacity = fl.toFixed(3);
      anim(s, l);
    });
    if (!duniaOn && window.__world) window.__world.hide();
  };
  window.__measure = () => {
    const bad = [];
    scenes.forEach((s, i) => {
      window.__update(s.start + s.seconds * 0.95);
      const st = s.el.querySelector('.stage'); const sb = s.el.querySelector('.subbox').getBoundingClientRect(); const pl = s.el.querySelector('.pill');
      let over = st.scrollHeight - st.clientHeight > 2;
      q(st, '*').forEach((c) => { const b = c.getBoundingClientRect(); if (b.width && (b.right > 1080 - 50 || b.left < 50)) over = true; });
      if (over) bad.push('adegan ' + (i + 1) + ': isi tidak muat di area tengah (ringkas teks atau kurangi butir)');
      if (sb.bottom > 1750) bad.push('adegan ' + (i + 1) + ': subtitle terlalu panjang (melewati area aman bawah)');
      if (pl && pl.scrollWidth > pl.clientWidth + 1) bad.push('adegan ' + (i + 1) + ': label terlalu panjang');
    });
    return bad;
  };
  window.__play = () => { const t0 = performance.now(); const tick = () => { const t = (performance.now() - t0) / 1000; window.__update(Math.min(t, window.__TOTAL - 0.001)); if (t >= window.__TOTAL + 0.3) { window.__done = true; return; } requestAnimationFrame(tick); }; requestAnimationFrame(tick); };
  window.__update(0);
})();
