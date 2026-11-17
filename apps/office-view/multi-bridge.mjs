// multi-bridge.mjs — menggabungkan beberapa bridge (satu per company Paperclip) menjadi satu aliran event untuk Office View.
// Bridge utama (EdukasiAI) tidak berubah. Bridge tambahan (mis. Mega Class Digital) hanya menyumbang keadaan dan gerak agent;
// antrean owner (owner.queue) tetap milik bridge utama supaya hitungan approval tidak tertimpa. Hanya baca; tidak ada tulis ke Paperclip.
export function createMultiBridge(primary, secondaries = [], { log = () => {} } = {}) {
  const st = { epoch: 1, seq: 0, events: [] };
  const RING = 500;
  const all = [{ b: primary, main: true, epoch: null, seq: 0 }, ...secondaries.map((b) => ({ b, main: false, epoch: null, seq: 0 }))];
  const keep = (e, main) => main || e.type !== 'owner.queue';
  const push = (e) => { st.seq += 1; st.events.push({ ...e, seq: st.seq }); if (st.events.length > RING) st.events.shift(); };

  function ingest() {
    for (const s of all) {
      const r = s.b.eventsSince(s.seq);
      if (s.epoch === null) { s.epoch = r.epoch; s.seq = r.seq; continue; } // pembacaan pertama: snapshot yang mengurus
      if (r.epoch !== s.epoch) { s.epoch = r.epoch; s.seq = r.seq; st.epoch += 1; st.events = []; continue; } // pulih dari putus: klien sinkron ulang lewat snapshot
      for (const e of r.events) if (keep(e, s.main)) push(e);
      s.seq = r.seq;
    }
  }

  async function poll() {
    // Berurutan, bukan serentak: tiga company x tiga pembacaan sekaligus menghantam Paperclip yang sedang kekurangan RAM (puluhan detik per jawaban).
    // Bila yang utama gagal, sisanya dilewati pada putaran ini (tidak ada gunanya menambah beban ke server yang tidak menjawab).
    for (const s of all) {
      await s.b.poll().catch((e) => log(`multi-bridge: ${e?.message ?? e}`));
      if (s.main && !s.b.status().connected && s.b.status().error) break;
    }
    ingest();
  }
  function snapshot() {
    const events = [];
    let primarySnap = null;
    for (const s of all) {
      const sn = s.b.snapshot();
      if (s.main) primarySnap = sn;
      for (const e of sn.events) if (keep(e, s.main)) events.push(e);
    }
    return { epoch: st.epoch, seq: st.seq, connected: primarySnap.connected, error: primarySnap.error, company: primarySnap.company, events };
  }
  const eventsSince = (since) => { const p = primary.status(); return { epoch: st.epoch, seq: st.seq, connected: p.connected, error: p.error, events: st.events.filter((e) => e.seq > since) }; };
  const status = () => ({ ...primary.status(), epoch: st.epoch, seq: st.seq, companies: all.map((s) => ({ ...s.b.status(), company: s.b._state?.company?.name ?? null })) });
  const isBusy = () => all.some((s) => s.b.isBusy());
  return { poll, snapshot, eventsSince, status, isBusy, _state: primary._state };
}
