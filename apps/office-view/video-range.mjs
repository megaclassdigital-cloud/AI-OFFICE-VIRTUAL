// video-range.mjs — kirim video dengan Content-Length dan Range (206) supaya pemutar bisa langsung tampil dan digeser.

/** Murni: null = tanpa Range (kirim utuh); false = Range di luar berkas; selain itu {start,end} inklusif. */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); // "-N" = N byte terakhir
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : { start, end };
}

export function sendVideo(req, res, type, size, open) {
  const range = parseRange(req.headers?.range, size);
  if (range === false) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return; }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  res.writeHead(range ? 206 : 200, { 'content-type': type, 'content-length': end - start + 1, 'accept-ranges': 'bytes', 'cache-control': 'no-store', ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  const stream = open({ start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
