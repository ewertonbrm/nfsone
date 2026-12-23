// Controles de corrida: várias teclas ao mesmo tempo e deslize entre botões
window.CorridaControls = (() => {
  const $ = id => document.getElementById(id);
  // Códigos de tecla do emulador
  const KEYS = { 'Seta ↑': 265, 'Seta ↓': 264, 'Seta ←': 263, 'Seta →': 262, 'Espaço': 32, 'Enter': 257,
    'Esc': 256, 'Ctrl': 341, 'Alt': 342, 'Shift': 340, 'Tab': 258, 'Insert': 260 };
  for (let c = 48; c <= 90; c++) if (c <= 57 || c >= 65) KEYS[String.fromCharCode(c)] = c;
  const DEFAULTS = { left: 263, right: 262, gas: 257, brake: 260, gearUp: 265, gearDown: 264 }; // padrão do próprio jogo
  const NAMES = { left: 'Virar à esquerda', right: 'Virar à direita', gas: 'Acelerar', brake: 'Frear', gearUp: 'Subir marcha', gearDown: 'Reduzir marcha' };
  let map = { ...DEFAULTS }, ci = null, locked = false;
  try { map = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('corrida-teclas-v2')) }; } catch {}

  const held = new Map(), since = new Map(), fingers = new Map();
  function down(code) {
    const n = held.get(code) || 0;
    held.set(code, n + 1);
    if (!n) { since.set(code, performance.now()); ci?.sendKeyEvent(code, true); }
  }
  function up(code) {
    const n = held.get(code);
    if (!n) return;
    if (n > 1) return held.set(code, n - 1);
    held.delete(code);
    // Toques muito curtos ainda precisam ser vistos pelo jogo
    const wait = Math.max(0, 70 - (performance.now() - since.get(code)));
    setTimeout(() => held.has(code) || ci?.sendKeyEvent(code, false), wait);
  }
  const codeOf = b => b.dataset.code ? Number(b.dataset.code) : map[b.dataset.act];

  // Com o automático ligado, um toque em Enter precisa soltar e apertar de novo para os menus notarem
  function pulse(code) {
    if (!autoDown || code !== map.gas) return;
    ci?.sendKeyEvent(code, false);
    setTimeout(() => held.has(code) && ci?.sendKeyEvent(code, true), 80);
  }
  function move(id, button) {
    const old = fingers.get(id);
    if (old?.button === button) return;
    if (old) { fingers.delete(id); up(old.code);
      if (![...fingers.values()].some(f => f.button === old.button)) old.button.classList.remove('on'); }
    if (button) { const code = codeOf(button); fingers.set(id, { button, code }); pulse(code); down(code);
      button.classList.add('on'); navigator.vibrate?.(8); }
    syncAuto();
  }
  const hit = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-act],[data-code]') || null;
  const pad = $('pad');
  pad.addEventListener('pointerdown', e => {
    const b = hit(e); if (!b) return;
    e.preventDefault();
    if (b.hasPointerCapture?.(e.pointerId)) b.releasePointerCapture(e.pointerId);
    pad.setPointerCapture(e.pointerId);
    move(e.pointerId, b);
  });
  pad.addEventListener('pointermove', e => fingers.has(e.pointerId) && move(e.pointerId, hit(e) || fingers.get(e.pointerId).button));
  for (const type of ['pointerup', 'pointercancel']) pad.addEventListener(type, e => move(e.pointerId, null));
  pad.addEventListener('contextmenu', e => e.preventDefault());

  // Acelerador automático: solta sozinho enquanto o freio estiver apertado
  let autoDown = false;
  function syncAuto() {
    const braking = [...fingers.values()].some(f => f.button.dataset.act === 'brake');
    const want = locked && !braking;
    if (want === autoDown) return;
    autoDown = want;
    want ? down(map.gas) : up(map.gas);
  }
  function setLock(on) {
    locked = on;
    $('lock').setAttribute('aria-pressed', on);
    $('lock').textContent = on ? 'Auto: ligado' : 'Auto acelerar';
    syncAuto();
  }
  function releaseAll() { setLock(false); for (const id of [...fingers.keys()]) move(id, null); }
  $('lock').onclick = () => setLock(!locked);
  document.addEventListener('visibilitychange', () => document.hidden && releaseAll());
  addEventListener('blur', releaseAll);

  // Teclado do celular, para menus e nomes
  const typing = $('typing');
  let queue = Promise.resolve();
  const tap = code => queue = queue.then(() => new Promise(ok => { down(code); up(code); setTimeout(ok, 140); }));
  $('keyboard').onclick = () => { releaseAll(); typing.value = ' '; typing.focus(); };
  typing.addEventListener('input', e => {
    if (e.inputType === 'deleteContentBackward') tap(259);
    else for (const ch of (e.data || '').toUpperCase()) if (/[A-Z0-9 ]/.test(ch)) tap(ch.charCodeAt(0));
    if (!e.isComposing) typing.value = ' ';
  });
  for (const type of ['keydown', 'keyup']) typing.addEventListener(type, e => {
    e.stopPropagation();
    if (type === 'keydown' && e.key === 'Enter') { tap(257); typing.blur(); }
  });

  // Troca de teclas
  for (const act in DEFAULTS) {
    const label = document.createElement('label'), select = document.createElement('select');
    label.textContent = NAMES[act];
    select.dataset.for = act;
    for (const [name, code] of Object.entries(KEYS)) select.add(new Option(name, code));
    select.value = map[act];
    select.onchange = () => {
      releaseAll(); map[act] = Number(select.value);
      try { localStorage.setItem('corrida-teclas-v2', JSON.stringify(map)); } catch {}
    };
    label.append(select); $('keyList').append(label);
  }
  $('config').onclick = () => { releaseAll(); $('settings').hidden = false; };
  $('closeConfig').onclick = () => $('settings').hidden = true;
  $('resetKeys').onclick = () => {
    map = { ...DEFAULTS };
    try { localStorage.removeItem('corrida-teclas-v2'); } catch {}
    for (const s of $('keyList').querySelectorAll('select')) s.value = map[s.dataset.for];
  };

  $('full').onclick = async () => {
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      await $('stage').requestFullscreen();
      await screen.orientation.lock('landscape');
    } catch {}
  };

  return { attach(commandInterface) { ci = commandInterface; $('pad').hidden = false; } };
})();
