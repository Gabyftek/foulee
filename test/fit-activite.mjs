// Fabrique un petit fichier .FIT d'activité (séance, tours, points) et le range dans un .zip, comme Garmin.
const EPOCH = 631065600;
const TYPES = {
  u8: [0x02, 1, 'setUint8'],
  en: [0x00, 1, 'setUint8'],
  u16: [0x84, 2, 'setUint16'],
  u32: [0x86, 4, 'setUint32'],
  s32: [0x85, 4, 'setInt32'],
};
export function fitActivity({ start, km, sec, hr = 150, sport = 1, lapM = 1000, every = 1, gps = false, reps = false }) {
  const out = [];
  const def = (local, global, fields) => {
    out.push(0x40 | local, 0, 0, global & 255, global >> 8, fields.length);
    for (const [num, t] of fields) out.push(num, TYPES[t][1], TYPES[t][0]);
  };
  const data = (local, fields, values) => {
    out.push(local);
    fields.forEach(([, t], i) => {
      const b = new ArrayBuffer(TYPES[t][1]);
      new DataView(b)[TYPES[t][2]](0, values[i], true);
      out.push(...new Uint8Array(b));
    });
  };
  const t0 = start - EPOCH,
    pace = sec / km;
  const REC = [
      [253, 'u32'],
      [2, 'u16'],
      [3, 'u8'],
      [5, 'u32'],
      [6, 'u16'],
      ...(gps
        ? [
            [0, 's32'],
            [1, 's32'],
          ]
        : []),
    ],
    LAP = [
      [253, 'u32'],
      [2, 'u32'],
      [7, 'u32'],
      [8, 'u32'],
      [9, 'u32'],
      [15, 'u8'],
      [16, 'u8'],
      [21, 'u16'],
      [22, 'u16'],
    ],
    SES = [
      [253, 'u32'],
      [2, 'u32'],
      [5, 'en'],
      [6, 'en'],
      [7, 'u32'],
      [8, 'u32'],
      [9, 'u32'],
      [16, 'u8'],
      [17, 'u8'],
    ];
  def(0, 20, REC);
  let dm = 0,
    pul = hr - 12;
  for (let s = 0; s <= sec; s += every) {
    // reps : efforts de 3 minutes, plus vite, que la FC suit avec du retard.
    const fast = reps && s > sec * 0.2 && s < sec * 0.85 && s % 300 < 180,
      v = reps ? (fast ? 1.22 : 0.9) * (1 + 0.03 * Math.sin(s / 7)) : 1,
      k = (2 * Math.PI * dm) / 3200,
      deg = x => Math.round((x * 2 ** 31) / 180);
    pul += ((fast ? hr + 22 : hr - 8) + (reps ? (s / sec) * 8 : 0) - pul) / 28;
    data(0, REC, [
      t0 + s,
      reps ? Math.round((500 + 210 + 14 * Math.sin(k)) * 5) : 2500 + Math.round(50 * Math.sin(s / 300)),
      reps ? Math.round(pul) : hr,
      reps ? Math.round(dm * 100) : Math.round((s / pace) * 1e5),
      3000,
      ...(gps ? [deg(45.76 + 0.0045 * Math.sin(k) + 0.0012 * Math.sin(3 * k)), deg(4.83 + 0.0062 * Math.cos(k))] : []),
    ]);
    dm += (v * 1000 * every) / pace;
  }
  def(1, 19, LAP);
  const n = Math.ceil((km * 1000) / lapM);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const m = Math.min(lapM, km * 1000 - i * lapM),
      d = Math.round((m / 1000) * pace);
    data(1, LAP, [t0 + at + d, t0 + at, d * 1000, d * 1000, Math.round(m * 100), hr, hr + 8, 6, 4]);
    at += d;
  }
  def(2, 18, SES);
  data(2, SES, [t0 + sec, t0, sport, 0, sec * 1000, sec * 1000, Math.round(km * 1e5), hr, hr + 15]);
  const head = new Uint8Array(12),
    h = new DataView(head.buffer);
  h.setUint8(0, 12);
  h.setUint8(1, 16);
  h.setUint32(4, out.length, true);
  h.setUint32(8, 0x2e464954, false);
  return Buffer.concat([head, Buffer.from(out), Buffer.from([0, 0])]);
}
export function zip(name, bytes) {
  const n = Buffer.from(name),
    local = Buffer.alloc(30),
    central = Buffer.alloc(46),
    end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt32LE(bytes.length, 18);
  local.writeUInt32LE(bytes.length, 22);
  local.writeUInt16LE(n.length, 26);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt32LE(bytes.length, 20);
  central.writeUInt32LE(bytes.length, 24);
  central.writeUInt16LE(n.length, 28);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12);
  end.writeUInt32LE(local.length + n.length + bytes.length, 16);
  return Buffer.concat([local, n, bytes, central, n, end]);
}
