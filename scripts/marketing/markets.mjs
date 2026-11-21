// markets.mjs — pasar cold reach (id, eu, us) dan bahan kueri database luar negeri. MURNI, dites.
// Keputusan owner 20 Nov 2026: saat jam emas luar negeri mendekat/aktif, database mencari perusahaan luar negeri dengan cara yang sama seperti Indonesia.
export const KATEGORI_EN = ['dental clinic', 'law firm', 'interior design studio', 'yoga studio', 'accounting firm', 'real estate agency', 'architecture firm', 'photography studio', 'physiotherapy clinic', 'furniture store'];
export const KOTA_EU = ['London', 'Manchester', 'Amsterdam', 'Dublin', 'Madrid', 'Barcelona', 'Lisbon', 'Milan', 'Stockholm', 'Copenhagen', 'Brussels', 'Edinburgh'];
export const KOTA_US = ['Austin', 'Denver', 'Miami', 'Seattle', 'Chicago', 'Atlanta', 'Nashville', 'Portland', 'Boston', 'Phoenix', 'Charlotte', 'Raleigh'];

/** Pasar yang dicari database pada jam WIB tertentu: EU 13:00-17:59 (mendekati dan selama jendela 15:00-17:30), US 19:00-22:59 (jendela 21:00-23:30); selain itu Indonesia. Akhir pekan: Indonesia. */
export function mapsMarketAt(nowMs) {
  const w = new Date(nowMs + 7 * 3600e3); const h = w.getUTCHours(); const dow = w.getUTCDay();
  if (dow === 0) return 'id';
  if (h >= 13 && h < 18) return 'eu';
  if (h >= 19 && h < 23) return 'us';
  return 'id';
}
/** Kueri ke-n untuk pasar luar negeri (berputar kategori lalu kota). */
export function foreignQuery(pasar, n) {
  const kota = pasar === 'eu' ? KOTA_EU : KOTA_US;
  return `${KATEGORI_EN[n % KATEGORI_EN.length]} in ${kota[Math.floor(n / KATEGORI_EN.length) % kota.length]}`;
}
