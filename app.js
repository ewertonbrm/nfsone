
const msg = t => document.getElementById('msg').textContent = t;

async function unzip(buf) {
  const u = new Uint8Array(buf), v = new DataView(buf), files = {};
  let e = u.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error('Este arquivo não é um zip válido.');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true), skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)).split('/').pop().toLowerCase();
    const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    let data = u.slice(start, start + size);
    if (method === 8) data = new Uint8Array(await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw Error('Compressão de zip não suportada.');
    if (name) files[name] = data;
    p += 46 + nl + skip;
  }
  return files;
}

// Formato do lotus.dat: tabela de pares de bytes + sequências RLE
function unpack(d, off) {
  const n = d[off], esc = d[off + 1], table = [], out = [];
  let p = off + 2, queue = [], q = 0;
  for (let i = 0; i < n; i++, p += 3)
    table[d[p]] = (table[d[p+1]] || [d[p+1]]).concat(table[d[p+2]] || [d[p+2]]);
  const next = () => {
    if (q === queue.length) {
      if (p >= d.length) throw Error('lotus.dat truncado.');
      const a = d[p++];
      queue = (n && a === esc) ? [d[p++]] : (table[a] || [a]); q = 0;
    }
    return queue[q++];
  };
  for (let c; (c = next()) !== 0; ) {
    let count = c & 0x3f;
    if (c & 0x40) count = count << 8 | next();
    if (c & 0x80) { const b = next(); while (count--) out.push(b); }
    else while (count--) out.push(next());
  }
  return Uint8Array.from(out);
}

// Regrava sem compressão (o carregador original aceita)
function store(data) {
  const out = [0, 0];
  for (let i = 0; i < data.length; i += 0x3000) {
    const part = data.subarray(i, i + 0x3000);
    out.push(0x40 | part.length >> 8, part.length & 255, ...part);
  }
  out.push(0, 0, 0);
  return out;
}

const hex = s => s.split(' ').map(x => parseInt(x, 16));
const TAIL = '8b c3 2b 06 66 63 c1 e8 07 40 01 06 66 63 3b 1e 66 63 73 04 89 1e 66 63';
const PATCHES = [ // [posição no código, bytes originais, bytes novos]
  [0x62cc, '8b 4c 08 89 0e 5c 63', '8b 5c 08 89 1e 5c 63'],
  [0x62ed, '8b 1e 5c 63 03 1e f8 23 ' + TAIL, '03 1e f8 23 d1 eb ' + TAIL + ' 90 90'],
];

function halveOpponents(dat) {
  const name = String.fromCharCode(...dat.subarray(2, 10)).trim();
  if (name !== 'LOTUS') throw Error('lotus.dat diferente do esperado.');
  const exe = unpack(dat, (dat[10] | dat[11] << 8) * 512);
  const header = (exe[8] | exe[9] << 8) * 16;
  for (const [at, from, to] of PATCHES) {
    const a = hex(from), b = hex(to);
    if (a.some((x, i) => exe[header + at + i] !== x))
      throw Error('Esta versão do jogo é diferente; o ajuste de velocidade não foi aplicado.');
    exe.set(b, header + at);
  }
  const packed = store(exe), base = Math.ceil(dat.length / 512) * 512;
  const out = new Uint8Array(base + packed.length);
  out.set(dat); out.set(packed, base);
  out[10] = (base / 512) & 255; out[11] = (base / 512) >> 8;
  return out;
}

// Guarda o jogo no aparelho para não pedir o zip de novo
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('corrida-dos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('jogo');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function idb(mode, run) {
  const tx = (await db).transaction('jogo', mode);
  const req = run(tx.objectStore('jogo'));
  return new Promise((ok, fail) => { tx.oncomplete = () => ok(req.result); tx.onerror = () => fail(tx.error); });
}
const $ = id => document.getElementById(id);

async function refresh() { $('play').disabled = !(await idb('readonly', s => s.get('files'))); }

$('file').onchange = async ev => {
  try {
    const f = ev.target.files[0]; if (!f) return;
    msg('Lendo…');
    const files = await unzip(await f.arrayBuffer());
    const exe = files['lotus.exe'], dat = files['lotus.dat'];
    if (!exe || !dat) throw Error('O zip precisa ter lotus.exe e lotus.dat.');
    halveOpponents(dat); // confere se a versão é compatível
    await idb('readwrite', s => s.put({ exe, dat }, 'files'));
    navigator.storage?.persist?.();
    await refresh();
    msg('Jogo salvo neste aparelho.');
  } catch (e) { msg(e.message); }
  ev.target.value = '';
};

$('play').onclick = async () => {
  try {
    if (typeof Dos !== 'function') throw Error('Emulador indisponível. Conecte à internet e recarregue.');
    const { exe, dat } = await idb('readonly', s => s.get('files'));
    const contents = $('slow').checked ? halveOpponents(dat) : dat;
    $('menu').style.display = 'none';
    $('game').style.display = 'block';
    Dos($('game'), {
      dosboxConf: '[cpu]\ncycles=auto\n[autoexec]\nmount c .\nc:\nlotus.exe\n',
      initFs: [{ path: 'lotus.exe', contents: exe }, { path: 'lotus.dat', contents }],
      autoStart: true,
    });
  } catch (e) { msg(e.message); }
};

refresh().catch(e => msg(e.message));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
