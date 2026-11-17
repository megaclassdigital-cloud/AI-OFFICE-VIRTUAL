// world3d.js — mesin DUNIA 3D untuk adegan type "dunia" (three.js r150, WebGL). Fungsi MURNI dari waktu: window.__world.show(sceneIdx, localT, scene).
// Deterministik: tanpa acak, tanpa pewaktu dinding (lolos lint HyperFrames). Semua bentuk dibuat prosedural (tanpa unduhan, bebas lisensi).
// Video Editor hanya MEMILIH kosakata (set, kamera, aktor+aksi, benda, efek) lewat storyboard.json; geometri, gerak, dan kamera ditentukan kode ini.
(() => {
  if (typeof THREE === 'undefined') { window.__world = { show() { return false; }, hide() {}, ok: false }; return; }
  const W = 1080, H = 1920;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const lerp = (a, b, k) => a + (b - a) * k;
  const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const COL = { biru: 0x2f6fe4, merah: 0xd9433b, hijau: 0x2f9e5b, kuning: 0xf2b630, ungu: 0x7b4fd1, oranye: 0xee7a2b, putih: 0xeeeeee, abu: 0x6b7280, hitam: 0x23262d };
  const SKIN = { terang: 0xf1c9a5, sawo: 0xc68c5c, gelap: 0x8d5a3b };
  const HAIR = { hitam: 0x1d1a1a, coklat: 0x5a3a22, pirang: 0xd1a54a, abu: 0x9a9a9a };
  const AUTO_SHIRT = ['biru', 'merah', 'hijau', 'ungu', 'oranye'];
  const AUTO_SKIN = ['sawo', 'terang', 'gelap'];

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const RS = Math.min(1, Math.max(0.4, window.__WSCALE || 0.75)); renderer.setPixelRatio(1); renderer.setSize(Math.round(W * RS), Math.round(H * RS), false); // render lebih kecil lalu diregangkan CSS: jauh lebih cepat di CPU
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.8;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const cv = renderer.domElement; cv.id = 'world3d'; cv.style.cssText = 'position:absolute;left:0;top:0;width:1080px;height:1920px;z-index:0;display:none';
  const root = document.getElementById('root'); root.insertBefore(cv, root.firstChild);
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, W / H, 0.1, 80); scene.add(cam); // kamera di scene: efek 'kilat' menempel padanya
  cam.setViewOffset(W, H, 0, 110, W, H); // isi naik sedikit: ruang untuk subtitle di bawah
  const hemi = new THREE.HemisphereLight(0xffffff, 0x886644, 0.7); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(5, 9, 6); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; scene.add(sun);
  const fill = new THREE.PointLight(0xffe2b8, 0.5, 14); fill.position.set(-2, 3, 3); scene.add(fill);

  // ---------- tekstur prosedural ----------
  const canvasTex = (w, h, draw, rep) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t; };
  const woodTex = canvasTex(512, 512, (g, w, h) => { const r = rng(7); for (let i = 0; i < 8; i++) { const sh = 150 + Math.floor(r() * 40); g.fillStyle = 'rgb(' + (sh + 30) + ',' + (sh - 20) + ',' + (sh - 70) + ')'; g.fillRect(0, i * (h / 8), w, h / 8); for (let k = 0; k < 14; k++) { g.strokeStyle = 'rgba(80,45,20,' + (0.06 + r() * 0.08).toFixed(2) + ')'; g.beginPath(); const y = i * (h / 8) + r() * (h / 8); g.moveTo(0, y); g.lineTo(w, y + (r() - .5) * 6); g.stroke(); } g.fillStyle = 'rgba(40,20,5,.55)'; g.fillRect(0, i * (h / 8), w, 2); } for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(40,20,5,.4)'; g.fillRect(Math.floor(r() * w), Math.floor(r() * 8) * (h / 8), 2, h / 8); } }, [3, 3]);
  const wallTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#e9e3d6'; g.fillRect(0, 0, w, h); const r = rng(3); for (let i = 0; i < 700; i++) { g.fillStyle = 'rgba(120,110,95,' + (r() * 0.05).toFixed(3) + ')'; g.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3); } }, [3, 1.5]);
  const skyTex = (top, mid, bot) => canvasTex(16, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, top); gr.addColorStop(0.55, mid); gr.addColorStop(1, bot); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const grassTex = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#4c9a3c'; g.fillRect(0, 0, w, h); const r = rng(11); for (let i = 0; i < 1400; i++) { g.fillStyle = 'rgba(' + (30 + Math.floor(r() * 40)) + ',' + (110 + Math.floor(r() * 60)) + ',40,.35)'; g.fillRect(r() * w, r() * h, 2, 6 + r() * 6); } }, [8, 8]);
  const textTex = (txt, o = {}) => canvasTex(512, 128, (g, w, h) => { g.clearRect(0, 0, w, h); let fs = o.size || 70; g.font = '800 ' + fs + 'px Inter, Arial, sans-serif'; while (g.measureText(txt).width > w - 40 && fs > 24) { fs -= 4; g.font = '800 ' + fs + 'px Inter, Arial, sans-serif'; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 14; g.strokeStyle = 'rgba(8,14,28,.95)'; g.strokeText(txt, w / 2, h / 2 + 4); g.fillStyle = o.color || '#ffffff'; g.fillText(txt, w / 2, h / 2 + 4); });
  const screenTex = (seed, accent) => canvasTex(256, 160, (g, w, h) => { g.fillStyle = '#0e1a33'; g.fillRect(0, 0, w, h); const r = rng(seed); g.fillStyle = accent || '#38bdf8'; g.fillRect(10, 10, w - 20, 14); for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(180,210,255,' + (0.35 + r() * 0.4).toFixed(2) + ')'; g.fillRect(14, 36 + i * 18, 40 + r() * (w - 80), 8); } g.fillStyle = '#fbbf24'; g.fillRect(w - 70, h - 50, 50, 34); });

  const M = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, metalness: 0.02 }, o));
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
  const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

  // ---------- set (latar) ----------
  const sets = {};
  { // kantor: ruangan dengan jendela, rak, poster, karpet
    const g = new THREE.Group();
    const floor = mesh(new THREE.PlaneGeometry(22, 22), M(0xffffff, { map: woodTex, roughness: 0.55 }), 0, 0, 2); floor.rotation.x = -Math.PI / 2; g.add(floor);
    const rug = mesh(new THREE.PlaneGeometry(5.2, 3.6), M(0x7a3b3b, { roughness: 1 }), 0, 0.012, 0.6); rug.rotation.x = -Math.PI / 2; rug.castShadow = false; g.add(rug);
    const back = mesh(new THREE.PlaneGeometry(22, 5), M(0xffffff, { map: wallTex }), 0, 2.5, -4); back.castShadow = false; g.add(back);
    const left = mesh(new THREE.PlaneGeometry(22, 5), M(0xffffff, { map: wallTex }), -6.5, 2.5, 2); left.rotation.y = Math.PI / 2; left.castShadow = false; g.add(left);
    g.add(box(22, 0.18, 0.06, M(0x8a6a4a), 0, 0.09, -3.96)); const bl = box(0.06, 0.18, 22, M(0x8a6a4a), -6.47, 0.09, 2); g.add(bl);
    const win = mesh(new THREE.PlaneGeometry(2.6, 1.7), new THREE.MeshBasicMaterial({ map: skyTex('#6db7f2', '#a9d8ff', '#e6f4ff') }), -2.2, 2.55, -3.94); win.castShadow = false; g.add(win);
    for (const [x, y, w, h] of [[-2.2, 3.43, 2.8, 0.1], [-2.2, 1.67, 2.8, 0.1], [-3.55, 2.55, 0.1, 1.8], [-0.85, 2.55, 0.1, 1.8], [-2.2, 2.55, 0.06, 1.7]]) g.add(box(w, h, 0.1, M(0xf4f1ea), x, y, -3.92));
    const frame = (x, y, w, h, c) => { g.add(box(w + 0.1, h + 0.1, 0.05, M(0x2b2b30), x, y, -3.94)); g.add(box(w, h, 0.06, M(c, { roughness: 0.5 }), x, y, -3.92)); };
    frame(1.3, 2.7, 0.9, 1.2, 0x3b82f6); frame(2.5, 2.5, 0.8, 0.6, 0xf2b630);
    const clock = mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 28), M(0xf6f3ec), 3.9, 3.0, -3.93); clock.rotation.x = Math.PI / 2; g.add(clock);
    g.add(box(0.03, 0.2, 0.02, M(0x222), 3.9, 3.06, -3.89)); g.add(box(0.14, 0.03, 0.02, M(0x222), 3.96, 3.0, -3.89));
    sets.kantor = { g, bg: new THREE.Color(0x1d2433), hemi: [0xfff1dc, 0x8a7a66, 0.55], sun: [0xfff4e0, 1.1], fog: null };
  }
  { // studio: panggung gelap seperti adegan diagram di referensi
    const g = new THREE.Group();
    const fl = mesh(new THREE.CircleGeometry(14, 64), M(0x1b2538, { roughness: 0.35, metalness: 0.15 }), 0, 0, 0); fl.rotation.x = -Math.PI / 2; g.add(fl);
    const ring = mesh(new THREE.RingGeometry(3.4, 3.46, 64), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }), 0, 0.01, 0); ring.rotation.x = -Math.PI / 2; ring.castShadow = false; g.add(ring);
    sets.studio = { g, bg: new THREE.Color(0x05080f), hemi: [0x9db6ff, 0x1a2030, 0.45], sun: [0xdbe6ff, 1.0], fog: [0x05080f, 9, 26] };
  }
  { // luar: langit, rumput, pohon, pagar (seperti adegan rumah di referensi)
    const g = new THREE.Group();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(40, 24, 16), new THREE.MeshBasicMaterial({ map: skyTex('#4d8fe0', '#a8d2f5', '#f4efe2'), side: THREE.BackSide, fog: false })); g.add(sky);
    const gr = mesh(new THREE.CircleGeometry(30, 48), M(0xffffff, { map: grassTex, roughness: 1 }), 0, 0, 0); gr.rotation.x = -Math.PI / 2; gr.castShadow = false; g.add(gr);
    const r = rng(21);
    for (let i = 0; i < 9; i++) { const a = -2.7 + i * 0.62, d = 7 + r() * 5; const tr = new THREE.Group(); tr.position.set(Math.sin(a) * d, 0, -Math.cos(a) * d - 2); tr.add(mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.6, 8), M(0x6b4a2b), 0, 0.8, 0)); const s = 1 + r() * 0.5; tr.add(mesh(new THREE.IcosahedronGeometry(1.1 * s, 1), M(0x2f8f45, { roughness: 0.9 }), 0, 2.3, 0)); tr.add(mesh(new THREE.IcosahedronGeometry(0.8 * s, 1), M(0x3aa355, { roughness: 0.9 }), 0.5, 3.0, 0.2)); g.add(tr); }
    for (let i = -7; i <= 7; i++) { g.add(box(0.1, 0.9, 0.1, M(0xf4f1ea), i * 0.9, 0.45, -5.2)); } g.add(box(14, 0.1, 0.06, M(0xf4f1ea), 0, 0.7, -5.2)); g.add(box(14, 0.1, 0.06, M(0xf4f1ea), 0, 0.35, -5.2));
    sets.luar = { g, bg: new THREE.Color(0xa8d2f5), hemi: [0xdbeaff, 0x5a7a3a, 0.6], sun: [0xfff6df, 1.25], fog: null };
  }
  { // voxel_kantor: kantor malam bergaya blok, aksen hijau sinyal (referensi "Automated Engine"): jendela kota, dasbor dinding, rak server, tanaman, lampu hangat + hijau
    const g = new THREE.Group(); const GR = 0x16a34a; const GM = new THREE.MeshBasicMaterial({ color: GR });
    const fl = box(14, 0.2, 14, M(0x161616, { roughness: 0.55, metalness: 0.15 }), 0, -0.1, 0); g.add(fl);
    const bk = box(14, 7, 0.2, M(0x1c1f1c, { roughness: 0.85 }), 0, 3.4, -4); bk.castShadow = false; g.add(bk);
    const lf = box(0.2, 7, 14, M(0x1c1f1c, { roughness: 0.85 }), -5.2, 3.4, 0); lf.castShadow = false; g.add(lf);
    for (let i = -3; i <= 3; i++) for (let j = -2; j <= 3; j++) { const t = box(1.9, 0.02, 1.9, M((i + j) % 2 ? 0x1b1b1b : 0x121312, { roughness: 0.5, metalness: 0.2 }), i * 2, 0.005, j * 2); t.castShadow = false; g.add(t); }
    g.add(box(14, 0.06, 0.06, GM, 0, 0.2, -3.88)); g.add(box(0.06, 0.06, 14, GM, -5.08, 0.2, 0)); g.add(box(14, 0.05, 0.05, GM, 0, 6.2, -3.88)); // strip LED
    const city = canvasTex(512, 256, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#03100a'); gr.addColorStop(1, '#0e2c1c'); c.fillStyle = gr; c.fillRect(0, 0, w, h); const r = rng(31); for (let i = 0; i < 22; i++) { const bw = 20 + r() * 34, bh = 50 + r() * 150, x = i * 24 + r() * 6; c.fillStyle = '#06130c'; c.fillRect(x, h - bh, bw, bh); for (let k = 0; k < bh / 12; k++) for (let j = 0; j < bw / 9; j++) if (r() > 0.55) { c.fillStyle = r() > 0.82 ? '#fbbf24' : '#22c55e'; c.globalAlpha = 0.45 + r() * 0.5; c.fillRect(x + 3 + j * 9, h - bh + 4 + k * 12, 4, 6); c.globalAlpha = 1; } } });
    const win = mesh(new THREE.PlaneGeometry(3.8, 2.3), new THREE.MeshBasicMaterial({ map: city }), -2.6, 3.3, -3.88); win.castShadow = false; g.add(win);
    for (const [x, y, w, h] of [[-2.6, 4.5, 3.95, 0.12], [-2.6, 2.1, 3.95, 0.12], [-4.5, 3.3, 0.12, 2.5], [-0.7, 3.3, 0.12, 2.5], [-2.6, 3.3, 0.06, 2.3]]) g.add(box(w, h, 0.12, M(0x0c0f0c, { roughness: 0.4, metalness: 0.5 }), x, y, -3.84));
    const dash = canvasTex(512, 288, (c, w, h) => { c.fillStyle = '#07110b'; c.fillRect(0, 0, w, h); c.fillStyle = '#16a34a'; c.fillRect(0, 0, w, 34); c.fillStyle = '#04120a'; c.font = '800 20px Inter, Arial, sans-serif'; c.fillText('MEGA CLASS · LIVE', 14, 24); const r = rng(8); for (let i = 0; i < 9; i++) { const bh = 30 + r() * 120; c.fillStyle = i % 3 === 2 ? '#fbbf24' : '#22c55e'; c.fillRect(24 + i * 34, h - 20 - bh, 22, bh); } c.strokeStyle = '#86efac'; c.lineWidth = 3; c.beginPath(); for (let i = 0; i <= 10; i++) { const x = 340 + i * 15, y = 200 - i * 9 - r() * 14; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); c.fillStyle = '#e5ffe9'; c.font = '800 34px Inter, Arial, sans-serif'; c.fillText('+248%', 346, 90); c.font = '600 16px Inter, Arial, sans-serif'; c.fillStyle = '#86efac'; c.fillText('leads otomatis', 348, 112); });
    const board = mesh(new THREE.PlaneGeometry(3.2, 1.8), new THREE.MeshBasicMaterial({ map: dash }), 2.7, 3.2, -3.88); board.castShadow = false; g.add(board); g.add(box(3.34, 1.94, 0.1, M(0x0c0f0c, { metalness: 0.5, roughness: 0.4 }), 2.7, 3.2, -3.92));
    for (const z of [-2.2, -0.3, 1.6]) { const rk = box(0.7, 2.3, 0.9, M(0x101510, { roughness: 0.35, metalness: 0.6 }), -4.7, 1.15, z); g.add(rk); for (let i = 0; i < 9; i++) g.add(box(0.02, 0.07, 0.62, M(i % 3 ? 0x22c55e : 0xfbbf24), -4.34, 0.35 + i * 0.22, z)); }
    for (const [x, z] of [[4.6, -3.2], [-4.2, 3.2], [4.4, 2.6]]) { const pt = new THREE.Group(); pt.position.set(x, 0, z); pt.add(box(0.5, 0.45, 0.5, M(0x1f2a22, { roughness: 0.6 }), 0, 0.22, 0)); const r = rng(Math.floor(x * 7 + z)); for (let i = 0; i < 5; i++) pt.add(mesh(new THREE.IcosahedronGeometry(0.22 + r() * 0.12, 0), M(0x1f9d55, { roughness: 0.85 }), (r() - 0.5) * 0.4, 0.75 + r() * 0.5, (r() - 0.5) * 0.4)); g.add(pt); }
    const lampW = new THREE.PointLight(0xffa24a, 1.3, 11); lampW.position.set(-2.4, 2.6, -1.4); const lampG = new THREE.PointLight(0x22c55e, 1.6, 14); lampG.position.set(1.2, 2.4, -2.4);
    lampW.visible = lampG.visible = false; scene.add(lampW, lampG);
    sets.voxel_kantor = { g, bg: new THREE.Color(0x070a08), hemi: [0x9fb8a4, 0x0c140e, 0.55], sun: [0xd8f0de, 0.85], fog: [0x070a08, 11, 30], lights: [lampW, lampG] };
  }
  { // server_digital: ruang server neon, lantai grid, tiang monolit
    const g = new THREE.Group(); const GR = 0x16a34a;
    const grid = new THREE.GridHelper(36, 36, GR, GR); grid.position.y = 0; grid.material.transparent = true; grid.material.opacity = 0.55; g.add(grid);
    const top = new THREE.GridHelper(36, 36, GR, GR); top.position.y = 8; top.material.transparent = true; top.material.opacity = 0.25; g.add(top);
    for (const [x, z] of [[-4.5, -4], [4.5, -4], [-2.5, -6.5], [2.5, -6.5], [-7, -2], [7, -2]]) { const pg = new THREE.BoxGeometry(0.8, 8, 0.8); const pl = mesh(pg, M(0x111111, { roughness: 0.4, metalness: 0.7 }), x, 4, z); pl.add(new THREE.LineSegments(new THREE.EdgesGeometry(pg), new THREE.LineBasicMaterial({ color: GR }))); g.add(pl); }
    const srvL = new THREE.PointLight(0x22c55e, 2.4, 22); srvL.position.set(0, 5, 3); srvL.visible = false; scene.add(srvL);
    sets.server_digital = { g, bg: new THREE.Color(0x070b08), hemi: [0x66ff99, 0x0a1a10, 0.6], sun: [0xaaffcc, 0.9], fog: [0x070b08, 8, 26], lights: [srvL] };
  }
  for (const k of Object.keys(sets)) { sets[k].g.visible = false; scene.add(sets[k].g); }

  // ---------- orang (karakter prosedural) ----------
  function person(o, idx) {
    const g = new THREE.Group(); const robot = o.peran === 'robot';
    const skin = M(SKIN[o.kulit] ?? SKIN[AUTO_SKIN[idx % 3]], { roughness: 0.6 }); const shirtC = COL[o.baju] ?? COL[AUTO_SHIRT[idx % 5]];
    const shirt = M(robot ? 0xdfe5ee : shirtC, { roughness: robot ? 0.35 : 0.8, metalness: robot ? 0.4 : 0.02 }); const pants = M(o.peran === 'wanita' ? 0x2a2f45 : 0x2b3446); const hairM = M(HAIR[o.rambut] ?? (o.peran === 'wanita' ? HAIR.coklat : HAIR.hitam), { roughness: 0.9 });
    const body = new THREE.Group(); body.position.y = 0.85; g.add(body);
    const V = !!o.vox; // gaya voxel: semua anggota tubuh kotak (sendi sama, jadi pose tetap jalan)
    body.add(robot ? box(0.44, 0.58, 0.28, shirt, 0, 0.36, 0) : V ? box(0.46, 0.62, 0.3, shirt, 0, 0.36, 0) : mesh(new THREE.CapsuleGeometry(0.2, 0.4, 6, 14), shirt, 0, 0.36, 0));
    if (robot) body.add(box(0.2, 0.2, 0.02, M(shirtC, { emissive: shirtC, emissiveIntensity: 0.5 }), 0, 0.42, 0.15));
    const head = new THREE.Group(); head.position.y = 0.9; body.add(head);
    if (robot) { head.add(box(0.34, 0.28, 0.3, shirt, 0, 0.1, 0)); head.add(box(0.28, 0.1, 0.02, M(0x08101c, { emissive: shirtC, emissiveIntensity: 0.6 }), 0, 0.12, 0.16)); head.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), shirt, 0, 0.33, 0)); head.add(mesh(new THREE.SphereGeometry(0.04, 10, 8), M(0xff5a4d, { emissive: 0xff3b30, emissiveIntensity: 0.8 }), 0, 0.44, 0)); }
    else {
      if (V) head.add(box(0.36, 0.36, 0.36, skin, 0, 0.12, 0)); else head.add(mesh(new THREE.SphereGeometry(0.19, 20, 16), skin, 0, 0.1, 0));
      const hair = V ? box(0.38, 0.1, 0.38, hairM, 0, 0.3, -0.01) : mesh(new THREE.SphereGeometry(0.2, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairM, 0, 0.12, -0.02); head.add(hair);
      if (o.peran === 'wanita') { head.add(mesh(new THREE.CapsuleGeometry(0.17, 0.2, 4, 10), hairM, 0, -0.02, -0.1)); }
      for (const s of [-1, 1]) { head.add(mesh(new THREE.SphereGeometry(0.024, 8, 6), M(0x111111, { roughness: 0.3 }), s * 0.085, 0.13, V ? 0.185 : 0.17)); if (V) head.add(box(0.1, 0.02, 0.02, hairM, s * 0.085, 0.19, 0.185)); }
      if (V) { body.add(box(0.48, 0.05, 0.32, M(0x1a1a1f), 0, 0.07, 0)); body.add(box(0.2, 0.06, 0.32, M(0xf4f4f4, { roughness: 0.6 }), 0, 0.64, 0)); }
      head.add(box(0.07, 0.014, 0.02, M(0x7a3030), 0, 0.03, V ? 0.19 : 0.18));
    }
    const arms = [], legs = [];
    for (const s of [-1, 1]) {
      const a = new THREE.Group(); a.position.set(s * 0.27, 0.62, 0); if (V) { a.add(box(0.16, 0.42, 0.16, shirt, 0, -0.22, 0)); a.add(box(0.15, 0.14, 0.15, robot ? shirt : skin, 0, -0.5, 0)); } else { a.add(mesh(new THREE.CapsuleGeometry(0.07, 0.4, 4, 10), shirt, 0, -0.26, 0)); a.add(mesh(new THREE.SphereGeometry(0.065, 10, 8), robot ? shirt : skin, 0, -0.55, 0)); } body.add(a); arms.push(a);
      const l = new THREE.Group(); l.position.set(s * 0.1, 0.02, 0); l.add(V ? box(0.18, 0.62, 0.18, pants, 0, -0.38, 0) : mesh(new THREE.CapsuleGeometry(0.09, 0.56, 4, 10), pants, 0, -0.38, 0)); l.add(box(0.15, 0.08, 0.26, M(0x1a1a1f), 0, -0.79, 0.05)); body.add(l); legs.push(l);
    }
    return { g, body, head, arms, legs };
  }
  // pose = [aLx,aLz,aRx,aRz,lLx,lRx,headX,headY,bodyY,lean]; z positif = lengan terangkat ke samping
  const POSES = {
    diam: (t) => [0, 0.08, 0, 0.08, 0, 0, 0, Math.sin(t * 0.8) * 0.1, Math.sin(t * 2) * 0.008, 0],
    jalan: (t) => { const s = Math.sin(t * 7.5); return [s * 0.7, 0.06, -s * 0.7, 0.06, -s * 0.75, s * 0.75, 0, 0, Math.abs(Math.cos(t * 7.5)) * 0.04, 0.06]; },
    lambai: (t) => [0, 0.08, 0, 2.45 + Math.sin(t * 9) * 0.35, 0, 0, 0, Math.sin(t * 2) * 0.2, 0, 0],
    tunjuk: (t) => [0, 0.08, -1.5, 0.12, 0, 0, -0.05, 0.1 * Math.sin(t * 2), 0, 0],
    ketik: (t) => [-1.05 + Math.sin(t * 15) * 0.07, 0.14, -1.05 + Math.sin(t * 15 + 1.7) * 0.07, 0.14, -1.5, -1.5, 0.3, 0, -0.42, 0.03],
    duduk: (t) => [-0.55, 0.12, -0.55, 0.12, -1.5, -1.5, 0.05, Math.sin(t * 0.7) * 0.15, -0.42, 0],
    berpikir: (t) => [0, 0.08, -2.35, -0.25, 0, 0, -0.12, Math.sin(t * 1.3) * 0.25, Math.sin(t * 2) * 0.01, 0],
    panik: (t) => [-0.3, 2.7 + Math.sin(t * 19) * 0.25, -0.3, 2.7 + Math.sin(t * 19 + 1) * 0.25, 0.1 * Math.sin(t * 17), -0.1 * Math.sin(t * 17), 0.1, Math.sin(t * 15) * 0.4, Math.abs(Math.sin(t * 17)) * 0.03, 0.12],
    rayakan: (t) => [0, 2.65 + Math.sin(t * 8) * 0.15, 0, 2.65 + Math.sin(t * 8 + 1) * 0.15, 0.25 * Math.sin(t * 10), -0.25 * Math.sin(t * 10), -0.15, Math.sin(t * 5) * 0.2, Math.abs(Math.sin(t * 5)) * 0.28, 0],
  };
  const poseOf = (name, t) => (POSES[name] || POSES.diam)(t);
  function applyPose(p, v) {
    p.arms[0].rotation.set(v[0], 0, -v[1]); p.arms[1].rotation.set(v[2], 0, v[3]); p.legs[0].rotation.x = v[4]; p.legs[1].rotation.x = v[5];
    p.head.rotation.set(v[6], v[7], 0); p.body.position.y = 0.85 + v[8]; p.body.rotation.x = v[9];
  }
  const WALK = 1.4;
  function planActor(a) {
    const segs = []; let x = a.di[0], z = a.di[1], yaw = ((a.hadap ?? 0) * Math.PI) / 180;
    const acts = (a.aksi && a.aksi.length ? a.aksi : [{ t: 0, a: 'diam' }]).slice().sort((p, q) => p.t - q.t);
    if (acts[0].t > 0) acts.unshift({ t: 0, a: 'diam' });
    acts.forEach((c, i) => {
      const nxt = i + 1 < acts.length ? acts[i + 1].t : 1e9; let x1 = x, z1 = z, yaw1 = c.hadap != null ? (c.hadap * Math.PI) / 180 : yaw; let dur = 0;
      if (c.a === 'jalan' && c.ke) { const dx = c.ke[0] - x, dz = c.ke[1] - z, d = Math.hypot(dx, dz); if (d > 0.01) { dur = d / WALK; const k = Math.min(1, (nxt - c.t) / dur); x1 = x + dx * k; z1 = z + dz * k; yaw1 = Math.atan2(dx, dz); if (k < 1) dur = nxt - c.t; } }
      segs.push({ t0: c.t, name: c.a, x0: x, z0: z, x1, z1, yaw0: yaw, yaw1, dur }); x = x1; z = z1; yaw = yaw1;
    });
    return segs;
  }
  function actorAt(segs, t) {
    let i = 0; while (i + 1 < segs.length && t >= segs[i + 1].t0) i++; const s = segs[i]; const lt = Math.max(0, t - s.t0);
    const k = s.dur > 0 ? clamp(lt / s.dur) : 1; let name = s.name; if (name === 'jalan' && (s.dur === 0 || lt > s.dur)) name = 'diam';
    let yaw = s.yaw1; if (s.dur > 0) yaw = s.yaw0 + Math.atan2(Math.sin(s.yaw1 - s.yaw0), Math.cos(s.yaw1 - s.yaw0)) * ease(lt / 0.25); else yaw = s.yaw0 + Math.atan2(Math.sin(s.yaw1 - s.yaw0), Math.cos(s.yaw1 - s.yaw0)) * ease(lt / 0.3);
    const prev = i > 0 ? segs[i - 1].name : null;
    return { x: lerp(s.x0, s.x1, k), z: lerp(s.z0, s.z1, k), yaw, name, lt, prev, t0: s.t0 };
  }

  // ---------- benda (prop) ----------
  const WOOD = () => M(0x9a6a3c, { roughness: 0.6 }); const METAL = () => M(0x8c96a6, { roughness: 0.35, metalness: 0.6 });
  function prop(o, idx) {
    const g = new THREE.Group(); let top = 0.8; const accent = new THREE.Color(0x38bdf8);
    switch (o.jenis) {
      case 'meja': g.add(box(1.7, 0.06, 0.85, WOOD(), 0, 0.74, 0)); for (const [x, z] of [[-0.78, -0.37], [0.78, -0.37], [-0.78, 0.37], [0.78, 0.37]]) g.add(box(0.06, 0.72, 0.06, METAL(), x, 0.36, z)); g.add(box(0.5, 0.4, 0.7, WOOD(), 0.55, 0.5, 0)); top = 0.77; break;
      case 'kursi': g.add(box(0.46, 0.06, 0.46, M(0x2b3446), 0, 0.46, 0)); g.add(box(0.46, 0.5, 0.06, M(0x2b3446), 0, 0.74, -0.2)); g.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 8), METAL(), 0, 0.23, 0)); g.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 5), METAL(), 0, 0.03, 0)); top = 1.0; break;
      case 'laptop': { g.add(box(0.4, 0.025, 0.28, METAL(), 0, 0.0125, 0)); const sc = box(0.4, 0.27, 0.015, M(0x1b1f2a), 0, 0.15, -0.14); sc.rotation.x = -0.18; const scr = mesh(new THREE.PlaneGeometry(0.36, 0.23), new THREE.MeshBasicMaterial({ map: screenTex(idx + 3) }), 0, 0, 0.009); scr.castShadow = false; sc.add(scr); g.add(sc); top = 0.35; break; }
      case 'monitor': { g.add(box(0.5, 0.03, 0.22, METAL(), 0, 0.015, 0)); g.add(box(0.05, 0.25, 0.05, METAL(), 0, 0.15, 0)); const sc = box(0.8, 0.5, 0.04, M(0x151922), 0, 0.5, 0); const scr = mesh(new THREE.PlaneGeometry(0.74, 0.44), new THREE.MeshBasicMaterial({ map: screenTex(idx + 9, '#34d399') }), 0, 0, 0.022); scr.castShadow = false; sc.add(scr); g.add(sc); top = 0.8; break; }
      case 'rak': { g.add(box(1.3, 2.0, 0.04, WOOD(), 0, 1.0, -0.15)); for (const x of [-0.64, 0.64]) g.add(box(0.04, 2.0, 0.34, WOOD(), x, 1.0, 0)); const r = rng(40 + idx); for (let s = 0; s < 5; s++) { g.add(box(1.3, 0.04, 0.34, WOOD(), 0, 0.02 + s * 0.48, 0)); let x = -0.58; while (x < 0.55) { const w = 0.05 + r() * 0.06, h = 0.22 + r() * 0.18; g.add(box(w, h, 0.22, M(new THREE.Color().setHSL(r(), 0.5, 0.5)), x + w / 2, 0.04 + s * 0.48 + h / 2, 0)); x += w + 0.01; } } top = 2.0; break; }
      case 'lemari': { g.add(box(0.55, 1.35, 0.62, M(0x7e8da3, { roughness: 0.4, metalness: 0.5 }), 0, 0.675, 0)); g.userData.drawers = []; for (let d = 0; d < 3; d++) { const dr = box(0.5, 0.38, 0.04, M(0x95a4ba, { roughness: 0.35, metalness: 0.5 }), 0, 0.2 + d * 0.43, 0.32); dr.add(box(0.16, 0.03, 0.04, M(0x222), 0, 0.05, 0.03)); g.add(dr); g.userData.drawers.push(dr); } top = 1.35; break; }
      case 'server': { g.add(box(0.62, 1.9, 0.7, M(0x161b27, { roughness: 0.4, metalness: 0.4 }), 0, 0.95, 0)); g.userData.leds = []; for (let i = 0; i < 12; i++) { g.add(box(0.5, 0.06, 0.02, M(0x232a3a), 0, 0.2 + i * 0.145, 0.36)); const led = box(0.04, 0.03, 0.02, M(0x34d399, { emissive: 0x34d399, emissiveIntensity: 1 }), 0.2, 0.2 + i * 0.145, 0.375); g.add(led); g.userData.leds.push(led); } top = 1.9; break; }
      case 'papan': { g.add(box(2.1, 1.3, 0.06, M(0xf5f6f8, { roughness: 0.3 }), 0, 1.45, 0)); g.add(box(2.16, 1.36, 0.04, M(0x707987), 0, 1.45, -0.03)); for (const x of [-0.9, 0.9]) g.add(box(0.06, 0.9, 0.06, METAL(), x, 0.45, -0.05)); if (o.label) { const t = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.48), new THREE.MeshBasicMaterial({ map: textTex(o.label, { color: '#1d4ed8', size: 78 }), transparent: true })); t.position.set(0, 1.5, 0.04); g.add(t); g.userData.noLabel = true; } top = 2.15; break; }
      case 'tanaman': g.add(mesh(new THREE.CylinderGeometry(0.2, 0.15, 0.32, 14), M(0xc2623a), 0, 0.16, 0)); { const r = rng(5 + idx); for (let i = 0; i < 6; i++) g.add(mesh(new THREE.SphereGeometry(0.18 + r() * 0.1, 10, 8), M(0x2f9e5b, { roughness: 0.9 }), (r() - 0.5) * 0.35, 0.5 + r() * 0.5, (r() - 0.5) * 0.35)); } top = 1.15; break;
      case 'kotak': g.add(box(0.5, 0.4, 0.42, M(0xc9a26b, { roughness: 0.9 }), 0, 0.2, 0)); g.add(box(0.52, 0.02, 0.1, M(0xe7d3a8), 0, 0.41, 0)); top = 0.45; break;
      case 'tumpukan': { const r = rng(60 + idx); for (let i = 0; i < 9; i++) { const p = box(0.32, 0.02, 0.24, M(i % 3 === 0 ? 0xf6e7a7 : 0xf4f4f4, { roughness: 0.9 }), (r() - 0.5) * 0.06, 0.012 + i * 0.022, (r() - 0.5) * 0.05); p.rotation.y = (r() - 0.5) * 0.35; g.add(p); } top = 0.25; break; }
      case 'kopi': g.add(mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 14), M(0xf2f2f2), 0, 0.05, 0)); g.add(mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.01, 14), M(0x4a2a14), 0, 0.095, 0)); top = 0.12; break;
      case 'grafik': { const vals = (o.nilai && o.nilai.length ? o.nilai : [40, 70, 95]).slice(0, 4); g.userData.bars = []; const cs = [0x38bdf8, 0x34d399, 0xfbbf24, 0xf472b6]; vals.forEach((v, i) => { const h = Math.max(0.1, (v / 100) * 1.9); const b = box(0.42, 1, 0.42, M(cs[i % 4], { roughness: 0.4 }), (i - (vals.length - 1) / 2) * 0.62, 0, 0); b.userData.h = h; g.add(b); g.userData.bars.push(b); }); g.add(box(vals.length * 0.62 + 0.3, 0.05, 0.7, M(0x2a3550), 0, -0.02, 0)); top = 2.0; break; }
      default: g.add(box(0.4, 0.4, 0.4, M(0xcccccc), 0, 0.2, 0));
    }
    g.userData.top = top; g.userData.jenis = o.jenis; return g;
  }
  const labelSprite = (txt) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTex(txt), transparent: true, depthTest: false })); s.scale.set(1.5, 0.375, 1); s.renderOrder = 20; return s; };

  // ---------- adegan: bangun semua objek sekali ----------
  const built = new Map(); const VOXSET = new Set(['voxel_kantor', 'server_digital']);
  function build(si, s) {
    const d = s.data || {}; const g = new THREE.Group(); g.visible = false; scene.add(g);
    const B = { g, d, set: d.set || 'kantor', actors: [], props: new Map(), fx: [], labels: [] };
    (d.benda || []).map((o, i) => [o, i]).sort((p, q) => (p[0].pada ? 1 : 0) - (q[0].pada ? 1 : 0)).forEach(([o, i]) => { // benda penopang (pada) dibangun setelah induknya, apa pun urutan di brief
      const p = prop(o, i); const di0 = o.di || [0, 0]; let x = di0[0], z = di0[1], y = 0; const base = o.pada ? (d.benda || []).find((q) => q.id === o.pada) : null; let host = null;
      if (base) { host = B.props.get(base.id); x = base.di[0] + (o.geser ? o.geser[0] : 0); z = base.di[1] + (o.geser ? o.geser[1] : 0); y = host.userData.top; }
      p.position.set(x, y, z); p.rotation.y = ((o.putar || 0) * Math.PI) / 180; p.userData.base = new THREE.Vector3(x, y, z); g.add(p); B.props.set(o.id, p);
      if (o.label && !p.userData.noLabel) { const sp = labelSprite(o.label); sp.position.set(x, y + p.userData.top + 0.5, z); g.add(sp); B.labels.push({ sp, t: 0.35 + i * 0.12 }); }
    });
    (d.aktor || []).forEach((a, i) => { const pr = person(Object.assign({ vox: true }, a), i); g.add(pr.g); B.actors.push({ spec: a, pr, segs: planActor(a) }); B.props.set(a.id, pr.g); pr.g.userData.top = 1.9; });
    const find = (id) => { const p = B.props.get(id); return p ? p.position.clone() : new THREE.Vector3(0, 0, 0); };
    (d.efek || []).forEach((f, i) => {
      const r = rng(100 + si * 10 + i); const E = { f, kind: f.jenis, items: [], t0: f.t || 0, t1: f.sampai ?? 99 };
      if (f.jenis === 'kertas' || f.jenis === 'rapikan') {
        const n = clamp(f.n || 18, 4, 36); for (let k = 0; k < n; k++) { const tint = k % 5 === 0 ? 0xbfe0ff : k % 7 === 0 ? 0xfff0a6 : 0xffffff; const m = mesh(new THREE.PlaneGeometry(0.24, 0.32), new THREE.MeshStandardMaterial({ color: tint, roughness: 0.9, side: THREE.DoubleSide }), 0, 0, 0); m.castShadow = true; g.add(m); E.items.push({ m, rad: 0.7 + r() * 1.9, ph: r() * 6.28, sp: 0.5 + r() * 0.9, h: 0.4 + r() * 1.7, tb: 1 + r() * 3, dly: k * 0.11 }); }
      } else if (f.jenis === 'aliran') { for (let k = 0; k < 16; k++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: k % 2 ? 0x38bdf8 : 0xfbbf24 })); g.add(m); E.items.push({ m, k }); } }
      else if (f.jenis === 'panah') { const a = new THREE.Group(); a.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.45, 12), M(0xfacc15, { emissive: 0xf59e0b, emissiveIntensity: 0.5 }), 0, 0.3, 0)); const cone = mesh(new THREE.ConeGeometry(0.2, 0.32, 16), M(0xfacc15, { emissive: 0xf59e0b, emissiveIntensity: 0.5 }), 0, 0, 0); cone.rotation.x = Math.PI; a.add(cone); g.add(a); E.items.push({ m: a }); }
      else if (f.jenis === 'sorot') { const m = mesh(new THREE.TorusGeometry(0.9, 0.04, 8, 48), new THREE.MeshBasicMaterial({ color: 0xfacc15 }), 0, 0.03, 0); m.rotation.x = Math.PI / 2; m.castShadow = false; g.add(m); E.items.push({ m }); }
      else if (f.jenis === 'kilat') { const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0, depthTest: false })); m.renderOrder = 999; m.castShadow = false; cam.add(m); m.position.set(0, 0, -0.6); E.items.push({ m, cam: true }); }
      E.dari = f.dari ?? f.target; E.ke = f.ke ?? f.target; B.fx.push(E);
    });
    built.set(si, B); return B;
  }

  function placeFx(B, l) {
    const find = (id) => { const p = B.props.get(id); return p ? p.position.clone() : new THREE.Vector3(0, 0, 0); };
    const topOf = (id) => { const p = B.props.get(id); return p ? (p.userData.top || 1) : 1; };
    for (const E of B.fx) {
      const on = l >= E.t0 && l < E.t1; for (const it of E.items) it.m.visible = on; if (!on) continue; const lt = l - E.t0;
      if (E.kind === 'kilat') { const span = Math.max(0.2, E.t1 - E.t0), k = lt / span; E.items[0].m.material.opacity = 0.9 * Math.sin(Math.PI * clamp(k)); continue; }
      if (E.kind === 'cahaya') { const k = ease(lt / Math.max(0.3, Math.min(E.t1 - E.t0, 6))); const f2 = lerp(0.25, 1, k); hemi.intensity = B.base.hemi * f2; fill.intensity = B.base.fill * f2; continue; }
      if (E.kind === 'kertas') { const c = E.f.target ? find(E.f.target) : new THREE.Vector3(0, 0, 0); E.items.forEach((it) => { const a = it.ph + l * it.sp; const grow = easeOut((lt - it.dly * 0.3) / 0.7); it.m.scale.setScalar(grow); it.m.position.set(c.x + Math.cos(a) * it.rad * (0.4 + 0.6 * grow), c.y + 0.5 + it.h + Math.sin(l * 1.3 + it.ph) * 0.3, c.z + Math.sin(a) * it.rad * 0.8); it.m.rotation.set(l * it.tb, l * it.tb * 0.7 + it.ph, l * 0.8); }); }
      else if (E.kind === 'rapikan') {
        const tgt = E.ke ? find(E.ke) : new THREE.Vector3(0, 0, 0); const drw = B.props.get(E.ke); let open = 0;
        E.items.forEach((it, k) => { const s0 = lt - 0.7 - it.dly; const hover = (() => { const a = it.ph + l * it.sp; return new THREE.Vector3(Math.cos(a) * it.rad, 0.5 + it.h + Math.sin(l * 1.3 + it.ph) * 0.3, Math.sin(a) * it.rad * 0.8); })(); if (s0 <= 0) { it.m.position.copy(hover); it.m.rotation.set(l * it.tb, l * it.tb * 0.7 + it.ph, l * 0.8); it.m.scale.setScalar(easeOut(lt / 0.6)); return; } const p = clamp(s0 / 0.8); if (p >= 1) { it.m.visible = false; return; } const dest = new THREE.Vector3(tgt.x, tgt.y + 0.9, tgt.z + 0.3); const e = ease(p); it.m.position.set(lerp(hover.x, dest.x, e), lerp(hover.y, dest.y, e) + Math.sin(Math.PI * p) * 0.9, lerp(hover.z, dest.z, e)); it.m.rotation.set(lerp(l * it.tb, 0, e), lerp(l, 0, e), 0); it.m.scale.setScalar(1 - 0.6 * e); open = 1; });
        if (drw && drw.userData.drawers) drw.userData.drawers.forEach((dr, di) => { dr.position.z = 0.32 + (di === 1 ? 0.28 * ease((lt - 0.4) / 0.4) * (1 - ease((lt - 2.4 - E.items.length * 0.11) / 0.5)) : 0); });
      } else if (E.kind === 'aliran') { const A = find(E.dari), Bp = find(E.ke); A.y += 1.0; Bp.y += 1.0; E.items.forEach((it) => { const p = (lt * 0.45 + it.k / 16) % 1; const q = new THREE.Vector3().lerpVectors(A, Bp, p); q.y += Math.sin(Math.PI * p) * 0.8; it.m.position.copy(q); it.m.scale.setScalar(0.6 + 0.6 * Math.sin(Math.PI * p)); }); }
      else if (E.kind === 'panah') { const c = find(E.f.target); const m = E.items[0].m; m.position.set(c.x, c.y + topOf(E.f.target) + 0.7 + Math.sin(lt * 5) * 0.14, c.z); m.scale.setScalar(easeOut(lt / 0.35)); }
      else if (E.kind === 'sorot') { const c = find(E.f.target); const m = E.items[0].m; const pu = 1 + 0.12 * Math.sin(lt * 5); m.position.set(c.x, 0.03, c.z); m.scale.setScalar(easeOut(lt / 0.4) * pu); }
    }
  }

  const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3(), tmp = new THREE.Vector3();
  function placeCam(B, l, secs) {
    const c = B.d.cam || { mode: 'orbit' }; const p = clamp(l / Math.max(0.5, secs)); const e = ease(p);
    if (Array.isArray(c.fokus)) camTarget.set(c.fokus[0], 0, c.fokus[1]); else if (c.fokus && c.fokus !== 'tengah' && B.props.get(c.fokus)) camTarget.copy(B.props.get(c.fokus).position); else camTarget.set(0, 0, 0);
    const dist = c.jarak ?? 6.8; const d2 = c.jarak2 ?? (c.mode === 'dorong' ? dist * 0.62 : dist); const a0 = ((c.dari ?? -18) * Math.PI) / 180, a1 = ((c.ke ?? 18) * Math.PI) / 180;
    let a = lerp(a0, a1, e), dd = lerp(dist, d2, e), hy = c.tinggi ?? 2.2, look = 1.0;
    if (c.mode === 'dorong') { a = a0; } else if (c.mode === 'rendah') { hy = 0.7; look = 1.3; } else if (c.mode === 'atas') { hy = (c.tinggi ?? 6.5); look = 0.4; } else if (c.mode === 'geser') { camPos.set(camTarget.x + lerp(-2.2, 2.2, e), camTarget.y + hy, camTarget.z + dd); cam.position.copy(camPos); cam.lookAt(camTarget.x, camTarget.y + look, camTarget.z); return; }
    camPos.set(camTarget.x + Math.sin(a) * dd, camTarget.y + hy, camTarget.z + Math.cos(a) * dd); cam.position.copy(camPos); cam.lookAt(camTarget.x, camTarget.y + look, camTarget.z);
  }

  function activate(B) {
    for (const k of Object.keys(sets)) { sets[k].g.visible = k === B.set; if (sets[k].lights) sets[k].lights.forEach((l) => { l.visible = k === B.set; }); } const S = sets[B.set] || sets.kantor;
    scene.background = S.bg; scene.fog = S.fog ? new THREE.Fog(S.fog[0], S.fog[1], S.fog[2]) : null;
    hemi.color.setHex(S.hemi[0]); hemi.groundColor.setHex(S.hemi[1]); hemi.intensity = S.hemi[2]; sun.color.setHex(S.sun[0]); sun.intensity = S.sun[1];
    fill.intensity = B.set === 'kantor' ? 0.5 : 0.15; B.base = { hemi: hemi.intensity, fill: fill.intensity };
    built.forEach((o) => { o.g.visible = o === B; for (const E of o.fx) if (E.kind === 'kilat') for (const it of E.items) { it.m.visible = false; it.m.material.opacity = 0; } }); // bidang kilat menempel di kamera: matikan saat adegan lain aktif
  }

  window.__world = {
    ok: true,
    hide() { cv.style.display = 'none'; },
    show(si, l, s) {
      const B = built.get(si) || build(si, s); activate(B); cv.style.display = 'block'; const secs = s.seconds;
      B.actors.forEach((A) => { const st = actorAt(A.segs, l); A.pr.g.position.set(st.x, 0, st.z); A.pr.g.rotation.y = st.yaw; const cur = poseOf(st.name, l); const k = clamp(st.lt / 0.3); const pv = st.prev && st.lt < 0.3 ? poseOf(st.prev, l) : null; applyPose(A.pr, pv ? cur.map((v, i) => lerp(pv[i], v, ease(k))) : cur); });
      B.props.forEach((p) => { if (p.userData.leds) p.userData.leds.forEach((led, i) => { const on = Math.sin(l * 6 + i * 1.7) > -0.3; led.material.emissiveIntensity = on ? 1 : 0.1; }); if (p.userData.bars) { const gs = B.d.efek && B.d.efek.find((f) => f.jenis === 'tumbuh'); const t0 = gs ? gs.t : 0.4; p.userData.bars.forEach((b, i) => { const h = b.userData.h * ease((l - t0 - i * 0.25) / 0.9); b.scale.y = Math.max(0.001, h); b.position.y = h / 2; }); } });
      B.labels.forEach((x) => { const a = easeOut((l - x.t) / 0.4); x.sp.visible = a > 0.01; x.sp.scale.set(1.5 * (0.7 + 0.3 * a), 0.375 * (0.7 + 0.3 * a), 1); x.sp.material.opacity = a; });
      placeFx(B, l); placeCam(B, l, secs); renderer.render(scene, cam); return true;
    },
  };
})();
