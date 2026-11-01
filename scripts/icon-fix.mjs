// icon-fix.mjs — perapian mekanis nama ikon yang tidak ada di set brand kit (kasus EDU-356: Haiku menulis "dollar-sign", "trending-up", "trending-down").
// Nama ikon yang salah dipetakan ke ikon sah terdekat (sinonim, lalu kemiripan token), supaya satu putaran Designer penuh tidak terbuang. Murni; tanpa I/O.

const SYNONYMS = {
  'dollar-sign': 'chart', dollar: 'chart', money: 'chart', coin: 'chart', cash: 'chart', price: 'chart', revenue: 'chart', 'bar-chart': 'chart', 'line-chart': 'chart', graph: 'chart', analytics: 'chart',
  'trending-up': 'trend-up', 'trending-down': 'trend-up', 'trend-down': 'trend-up', growth: 'trend-up', increase: 'trend-up', decrease: 'trend-up', 'arrow-up': 'trend-up',
  warning: 'alert', danger: 'alert', risk: 'alert', 'alert-triangle': 'alert', 'triangle-alert': 'alert',
  check: 'check-circle', 'check-circle-2': 'check-circle', done: 'check-circle', success: 'check-circle', tick: 'check-circle',
  robot: 'bot', ai: 'brain', 'brain-circuit': 'brain', cpu: 'chip', processor: 'chip', 'circuit-board': 'chip',
  idea: 'bulb', lightbulb: 'bulb', 'light-bulb': 'bulb', sparkles: 'spark', sparkle: 'spark', magic: 'spark', lightning: 'zap', bolt: 'zap', flash: 'zap', fast: 'zap', speed: 'zap',
  security: 'shield-check', safe: 'shield-check', privacy: 'lock', 'lock-keyhole': 'lock', key: 'lock',
  people: 'users', team: 'users', person: 'users', user: 'users', community: 'users', 'user-plus': 'user-plus', follow: 'user-plus',
  law: 'gavel', legal: 'gavel', regulation: 'gavel', court: 'gavel', balance: 'scale', compare: 'scale', comparison: 'scale',
  cloud: 'cloud', web: 'globe', world: 'globe', internet: 'globe', global: 'globe', network: 'globe',
  time: 'clock', timer: 'clock', schedule: 'clock', calendar: 'clock', date: 'clock',
  settings: 'gear', cog: 'gear', tool: 'wrench', tools: 'wrench', build: 'wrench',
  launch: 'rocket', release: 'rocket', startup: 'rocket', goal: 'target', aim: 'target', focus: 'target',
  find: 'search', magnifier: 'search', 'magnifying-glass': 'search', research: 'search',
  message: 'chat', comment: 'chat', conversation: 'chat', 'message-circle': 'chat', 'message-square': 'chat',
  newspaper: 'news', article: 'news', document: 'file', doc: 'file', 'file-text': 'file', paper: 'file',
  announce: 'megaphone', promo: 'megaphone', marketing: 'megaphone', company: 'briefcase', business: 'briefcase', work: 'briefcase', job: 'briefcase',
  database: 'database', storage: 'database', data: 'database', 'hard-drive': 'server', hosting: 'server',
  layers: 'layers', stack: 'layers', next: 'arrow-right', arrow: 'arrow-right', 'arrow-up-right': 'arrow-right', forward: 'arrow-right',
  love: 'heart', like: 'heart', favorite: 'star', rating: 'star', save: 'bookmark', book: 'book', learn: 'book', education: 'book',
  view: 'eye', watch: 'eye', see: 'eye', video: 'play', refresh: 'refresh', update: 'refresh', sync: 'loop', cycle: 'loop', repeat: 'loop', workflow: 'loop',
  terminal: 'code', developer: 'code', programming: 'code', link: 'link', url: 'link', chain: 'link',
};

const norm = (n) => String(n ?? '').trim().toLowerCase().replace(/\.svg$/, '').replace(/[_\s]+/g, '-').replace(/-icon$/, '');

/** Ikon sah terdekat untuk `name`, atau null bila tidak ada kecocokan yang masuk akal. */
export function closestIcon(name, valid) {
  const set = new Set(valid); const n = norm(name);
  if (set.has(n)) return n;
  if (SYNONYMS[n] && set.has(SYNONYMS[n])) return SYNONYMS[n];
  const toks = n.split('-').filter((t) => t.length > 2);
  for (const t of toks) { if (set.has(t)) return t; if (SYNONYMS[t] && set.has(SYNONYMS[t])) return SYNONYMS[t]; }
  const prefix = [...set].find((v) => n.startsWith(v) || v.startsWith(n));
  return prefix ?? null;
}

/**
 * Rapikan slot ikon pada seluruh carousel-design. `templates` = templates.json (templates.<nama>.slots.<slot>.type === 'icon'),
 * `valid` = nama ikon sah (tanpa .svg), `fallback` dipakai bila tak ada padanan. Mengembalikan { design, fixes:[{slide, slot, from, to}] }.
 */
export function fixIcons(design, templates, valid, fallback = 'spark') {
  const fixes = [];
  const slides = (design?.slides ?? []).map((s) => {
    const defs = templates?.[s.template]?.slots ?? {};
    const slots = { ...(s.slots ?? {}) };
    for (const [slot, value] of Object.entries(slots)) {
      if (defs[slot]?.type !== 'icon' || valid.includes(value)) continue;
      const to = closestIcon(value, valid) ?? (valid.includes(fallback) ? fallback : null);
      if (to && to !== value) { slots[slot] = to; fixes.push({ slide: s.index, slot, from: value, to }); }
    }
    return { ...s, slots };
  });
  return { design: { ...design, slides }, fixes };
}
