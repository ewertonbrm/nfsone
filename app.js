(() => {
const { unzip, patchGame } = window.CorridaPatch;
const CDN = 'https://v8.js-dos.com/latest/';
const $ = id => document.getElementById(id);
const msg = t => $('msg').textContent = t;

// Armazenamento do jogo no aparelho
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('corrida-dos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('jogo');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function idb(mode, run) {
  const tx = (await db).transaction('jogo', mode);
  const req = run(tx.objectStore('jogo'));
  return new Promise((ok, fail) => { tx.oncomplete = () => ok(req.result); tx.onabort = tx.onerror = () => fail(tx.error); });
}
const saved = () => idb('readonly', s => s.get('files'));

// Salvar o jogo: o DOSBox-X grava o estado inteiro neste arquivo, e o app guarda uma cópia no aparelho
const STATE_FILE = 'lotus.sav';
const STATE_CONF = '[dosbox]\nsavefile=/home/web_user/' + STATE_FILE + '\nsaveremark=false\nforceloadstate=true\n';
const savedState = () => idb('readonly', s => s.get('state'));
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
let toastTimer;
function toast(t, ms = 3500) {
  $('toast').textContent = t;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => $('toast').hidden = true, ms);
}
function setupStates(ci, state) {
  const save = $('save'), load = $('load');
  save.hidden = load.hidden = false;
  load.disabled = !state;
  save.onclick = async () => {
    if (state && !confirm('Substituir o jogo salvo?')) return;
    save.disabled = load.disabled = true;
    toast('Salvando…', 0);
    try {
      ci.sendBackendEvent({ type: 'wc-trigger-event', event: 'hand_savestate' });
      let fresh = null;
      // O emulador demora um pouco para gravar; só vale um arquivo novo e com zip completo
      for (let i = 0; i < 8 && !fresh; i++) {
        await sleep(1500);
        const changes = await ci.persist(true);
        if (!changes) continue;
        const file = (await unzip(changes.slice().buffer).catch(() => ({})))[STATE_FILE];
        if (!file?.length || (state && same(file, state))) continue;
        if (await unzip(file.slice().buffer).then(f => Object.keys(f).length > 0, () => false)) fresh = file;
      }
      if (!fresh) throw Error('o emulador não gravou o arquivo');
      await idb('readwrite', s => s.put(fresh, 'state'));
      navigator.storage?.persist?.();
      state = fresh;
      log('jogo salvo: ' + fresh.length + ' bytes');
      toast('Jogo salvo neste aparelho.');
    } catch (e) {
      log('falha ao salvar: ' + e.message);
      toast('Não consegui salvar: ' + e.message + '.', 6000);
    }
    save.disabled = false;
    load.disabled = !state;
  };
  load.onclick = () => {
    if (!confirm('Carregar o jogo salvo? O que você fez depois dele se perde.')) return;
    ci.sendBackendEvent({ type: 'wc-trigger-event', event: 'hand_loadstate' });
    log('pedido para carregar o jogo salvo');
  };
}

function showReady() {
  $('play').disabled = false;
  $('drop').classList.add('ready');
  $('dropTitle').textContent = 'Jogo pronto';
  $('dropHint').textContent = 'Toque para trocar o arquivo.';
}

async function pick(file) {
  if (!file) return;
  try {
    msg('Lendo o arquivo…');
    const files = await unzip(await file.arrayBuffer());
    const exe = files['lotus.exe'], dat = files['lotus.dat'];
    if (!exe || !dat) throw Error('Esse zip não tem lotus.exe e lotus.dat.');
    await idb('readwrite', s => s.put({ exe, dat }, 'files'));
    navigator.storage?.persist?.();
    showReady();
    msg('');
  } catch (e) { msg(e.message); }
}
$('file').onchange = e => { pick(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer.files[0]); };

// Diagnóstico: registra cada etapa para saber onde a abertura parou
const lines = [];
function log(t) { lines.push(new Date().toLocaleTimeString() + '  ' + t); $('log').textContent = lines.join('\n'); }
function fail(t) {
  log('ERRO: ' + t);
  $('boot').hidden = false;
  $('bootText').textContent = 'O jogo não abriu. ' + t;
  $('log').hidden = $('copy').hidden = false;
}
let playing = false;
addEventListener('error', e => playing && log('script: ' + e.message + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno + ':' + e.colno : '')));
addEventListener('unhandledrejection', e => playing && log('promessa: ' + (e.reason?.message || e.reason)));
$('copy').onclick = () => navigator.clipboard.writeText(navigator.userAgent + '\n' + lines.join('\n'))
  .then(() => $('copy').textContent = 'Copiado', () => $('copy').textContent = 'Selecione o texto e copie');

function loadEmulator() {
  if (window.Dos) return Promise.resolve();
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = CDN + 'js-dos.css';
  document.head.prepend(css);
  // Com CORS o navegador informa o erro real; sem CORS é a segunda tentativa
  const add = cors => new Promise((ok, no) => {
    const s = document.createElement('script');
    if (cors) s.crossOrigin = 'anonymous';
    s.src = CDN + 'js-dos.js';
    s.onload = ok;
    s.onerror = () => { s.remove(); no(Error('Não consegui baixar o emulador de v8.js-dos.com. Verifique a internet ou bloqueadores.')); };
    document.head.append(s);
  });
  return add(true).catch(() => add(false)).then(() => {
    if (typeof window.Dos !== 'function') throw Error('O emulador foi baixado, mas falhou ao iniciar.');
  });
}

$('play').onclick = async () => {
  playing = true;
  $('menu').hidden = true;
  $('stage').hidden = false;
  let timer;
  try {
    const { exe, dat } = await saved();
    let data = dat;
    data = patchGame(dat, { slow: $('slow').checked, fuel: $('fuel').checked });
    log('arquivos prontos; adversários ' + ($('slow').checked ? 'a 50%' : 'normais') + '; consumo ' + ($('fuel').checked ? 'a 50%' : 'normal'));
    const states = $('states').checked;
    const state = states ? await savedState() : null;
    const initFs = [{ path: 'lotus.exe', contents: exe }, { path: 'lotus.dat', contents: data }];
    // Vai uma cópia: o emulador pode transferir o buffer e esvaziar o original
    if (state) initFs.push({ path: STATE_FILE, contents: state.slice() });
    await loadEmulator();
    log('js-dos carregado');
    timer = setTimeout(() => fail('O emulador não respondeu em 40 segundos.'), 40000);
    Dos($('game'), {
      pathPrefix: CDN + 'emulators/',
      dosboxConf: (states ? STATE_CONF : '') + '[cpu]\ncycles=auto\n[autoexec]\nmount c .\nc:\nlotus.exe\n',
      initFs,
      autoStart: true,
      // O salvamento de estado só existe no DOSBox-X; os botões são os do próprio app
      backend: states ? 'dosboxX' : 'dosbox',
      kiosk: true,
      quickSave: false,
      onEvent: (event, ci) => {
        log('emulador: ' + event);
        if (event !== 'ci-ready') return;
        clearTimeout(timer);
        $('boot').hidden = true;
        CorridaControls.attach(ci);
        if (states) setupStates(ci, state);
        ci?.events?.().onStdout?.(t => log('dos: ' + t.trim()));
      },
    });
  } catch (e) { clearTimeout(timer); fail(e.message); }
};
$('exit').onclick = () => confirm('Sair? O que não foi salvo se perde.') && location.reload();
// Lembra a opção de salvamento entre visitas
try { $('states').checked = localStorage.getItem('corrida-estados') === '1'; } catch {}
$('states').onchange = () => { try { localStorage.setItem('corrida-estados', $('states').checked ? '1' : '0'); } catch {} };

// Instalação
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  $('install').hidden = false;
  $('install').onclick = async () => { $('install').hidden = true; await e.prompt(); };
});
addEventListener('appinstalled', () => $('install').hidden = true);
if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone) $('ios').hidden = false;

saved().then(v => v && showReady()).catch(e => msg(e.message));
if (location.protocol === 'file:') msg('Abra por um endereço http ou https, não direto do arquivo.');
else navigator.serviceWorker?.register('sw.js');
})();
