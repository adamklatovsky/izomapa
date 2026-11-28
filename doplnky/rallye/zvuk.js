// Rallye (doplněk): zvuky hry, celé vyrobené v prohlížeči (Web Audio), žádné soubory. Motor (tón podle otáček, barva podle plynu),
// kvílení gum ve smyku a při brzdění, šum povrchu a větru, rána při nárazu a dopadu, pípání semaforu, mezičasu a cíle.
// Jediné zvuky na mapě. Jdou vypnout klávesou M nebo tlačítkem, volba se pamatuje.
// smes() je čistá funkce (co má znít pro daný stav vozu), zkouší ji tests/test_rallye.mjs; zbytek potřebuje prohlížeč.
(function (R) {
  'use strict';
  const LS = 'izo-rallye-zvuk', clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  // a = stav vozu z fyzika.js, plyn 0–1, rych m/s -> { hz, motor, filtr, guma, sum, sumHz }: tón a hlasitost motoru, propust, kvílení gum, šum a jeho barva
  function smes(a, plyn, rych) {
    const P = a.povrch || {}, n = clamp(a.n || 0, 0.1, 1), zem = !(a.vzduch > 0), pevny = (P.typ === 'asfalt' || P.typ === 'dlazba') && !P.snih;
    const guma = !zem || rych < 4 || !pevny ? 0 : clamp((a.smyk - 0.14) * 1.6, 0, 0.3) + (a.brzdi && rych > 12 ? 0.1 : 0) + clamp(a.spin * 0.3, 0, 0.15);
    const drsny = P.snih ? 0.1 : P.typ === 'sotolina' ? 0.3 : P.typ === 'trava' ? 0.24 : P.mokro ? 0.14 : 0.04;
    return { hz: 48 + 205 * n, motor: 0.1 + 0.2 * clamp(plyn, 0, 1) + 0.05 * n, filtr: 350 + 2600 * (0.65 * clamp(plyn, 0, 1) + 0.35 * n), guma: clamp(guma, 0, 0.4),
      sum: clamp(rych / 45, 0, 1) * (zem ? drsny : 0.03) + clamp(rych / 47, 0, 1) ** 2 * 0.07, sumHz: P.typ === 'sotolina' || P.typ === 'trava' ? 420 : P.snih ? 700 : 1100 };
  }
  let zap = true; try { zap = localStorage.getItem(LS) !== '0'; } catch {}
  let ac = null, Z = null;
  function postav() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return false;
    ac = new AC();
    const g = (v, kam) => { const n = ac.createGain(); n.gain.value = v; n.connect(kam); return n; };
    const komp = ac.createDynamicsCompressor(); komp.connect(ac.destination);
    const hlavni = g(0, komp);
    // motor: pila na zapalovací frekvenci, o oktávu níž druhá (lehce rozladěná, „bublání“) a čtverec nad nimi; dolní propust se otevírá s plynem
    const filtr = ac.createBiquadFilter(); filtr.type = 'lowpass'; filtr.Q.value = 1.2; const motor = g(0, hlavni); filtr.connect(motor);
    const osc = [['sawtooth', 1, 0.5], ['sawtooth', 0.502, 0.45], ['square', 2.01, 0.12]].map(([typ, nas, hl]) => { const o = ac.createOscillator(); o.type = typ; o.connect(g(hl, filtr)); o.start(); return [o, nas]; });
    // šum (2 s bílého šumu dokola): úzké pásmo = kvílení gum, široké dole = povrch a vítr; z něj i rány
    const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const sumZdroj = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; return s; };
    const s1 = sumZdroj(), gf = ac.createBiquadFilter(); gf.type = 'bandpass'; gf.frequency.value = 1250; gf.Q.value = 9; const guma = g(0, hlavni); s1.connect(gf); gf.connect(guma); s1.start();
    const s2 = sumZdroj(), sf = ac.createBiquadFilter(); sf.type = 'lowpass'; sf.frequency.value = 900; const sum = g(0, hlavni); s2.connect(sf); sf.connect(sum); s2.start();
    Z = { hlavni, filtr, motor, osc, guma, gf, sum, sf, buf };
    return true;
  }
  const k = (param, v, tau = 0.05) => param.setTargetAtTime(v, ac.currentTime, tau);
  // start jízdy: volat přímo z kliknutí nebo stisku klávesy (prohlížeč jinak zvuk nepovolí)
  function start() { if (!zap) return; if (!ac && !postav()) return; if (ac.state !== 'running') ac.resume(); k(Z.hlavni.gain, 0.55, 0.1); }
  function stop() { if (!ac) return; k(Z.motor.gain, 0, 0.08); k(Z.guma.gain, 0); k(Z.sum.gain, 0); }   // motor a gumy ztichnou, znělka cíle dozní
  function pauza(on) { if (!ac) return; if (on) ac.suspend(); else if (zap) ac.resume(); }
  function tik(a, plyn, rych) {                              // každý snímek
    if (!ac || !zap) return;
    const m = smes(a, plyn, rych);
    for (const [o, nas] of Z.osc) k(o.frequency, m.hz * nas, 0.03);
    k(Z.filtr.frequency, m.filtr); k(Z.motor.gain, m.motor); k(Z.guma.gain, m.guma, 0.04); k(Z.gf.frequency, 1150 + 500 * Math.min(1, rych / 40), 0.1); k(Z.sum.gain, m.sum, 0.1); k(Z.sf.frequency, m.sumHz, 0.2);
  }
  function rana(sila, vysoka) {                              // náraz, dopad, šplouchnutí (vysoka): krátký šum + u nárazu hluboké žuchnutí
    if (!ac || !zap) return;
    const t = ac.currentTime, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), hl = clamp(sila, 0.1, 1);
    s.buffer = Z.buf; f.type = vysoka ? 'highpass' : 'lowpass'; f.frequency.value = vysoka ? 1800 : 500 + 1400 * hl;
    g.gain.setValueAtTime(0.9 * hl, t); g.gain.exponentialRampToValueAtTime(0.001, t + (vysoka ? 0.5 : 0.18 + 0.2 * hl));
    s.connect(f); f.connect(g); g.connect(Z.hlavni); s.start(t, Math.random()); s.stop(t + 0.7);
    if (vysoka) return;
    const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.2);
    og.gain.setValueAtTime(0.8 * hl, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.28); o.connect(og); og.connect(Z.hlavni); o.start(t); o.stop(t + 0.3);
  }
  function pip(hz, ms, za = 0) {                             // semafor, mezičas, cíl
    if (!ac || !zap) return;
    const t = ac.currentTime + za, o = ac.createOscillator(), g = ac.createGain(); o.type = 'square'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.01); g.gain.setValueAtTime(0.22, t + ms / 1000 - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g); g.connect(Z.hlavni); o.start(t); o.stop(t + ms / 1000 + 0.02);
  }
  function prepni() { zap = !zap; try { localStorage.setItem(LS, zap ? '1' : '0'); } catch {} if (zap) start(); else if (ac) { k(Z.hlavni.gain, 0, 0.03); } return zap; }
  Object.assign(R, { zvuk: { smes, start, stop, pauza, tik, rana, pip, prepni, zapnuty: () => zap, bezi: () => !!ac && ac.state === 'running' && zap } });
})(globalThis.__rallye = globalThis.__rallye || {});
