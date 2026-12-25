// Sons du jeu, entièrement synthétisés (WebAudio) : moteurs, air, bruitages, ambiance, acoustique des lieux,
// musique adaptative. Ce fichier assemble les modules de js/feel/audio/ et garde l'interface publique du jeu.
import { clamp } from './util.js';
import { T } from './gfx/tier.js';
import { Param, place } from './feel/audio/param.js';
import { pinkNoise, grainLoop, misfireLoop, turbineHarmonics, ambienceLoop } from './feel/audio/dsp.js';
import { EngineVoice, RivalVoice, AirVoice, shareVoices, updateOcclusion } from './feel/audio/engines.js';
import { Reverb, zoneAt } from './feel/audio/acoustics.js';
import { Mixer, SfxPool } from './feel/audio/mixer.js';
import { Music } from './feel/audio/music.js';

// Paysage sonore de chaque circuit (boucles de dsp.js)
const SOUNDSCAPE = {
  oumzara: 'wind', kaldrun: 'cold', tirnavel: 'forest', orokhal: 'lava', ayurelle: 'forest', nexahl: 'city', marlowai: 'rain', moorvash: 'swamp',
  karrokhesh: 'wind', elorun: 'cold', hukkaroth: 'jungle', ruxhal: 'wind', halkarim: 'wind', tahuriki: 'ocean', ixmaru: 'jungle', hyphael: 'spores',
  nerevoss: 'cold', orbea: 'city', cascavel: 'ocean', ossuaria: 'wind', chronaxis: 'lava', tempestria: 'rain',
};
const HIT = { rock: 'hitRock', metal: 'hitMetal', ice: 'hitIce', sand: 'hitSand' };

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.musicVolume = 0.5;
    this.covered = false; // sous un tunnel (écrit par main.js)
    this.running = false;
    this.track = null;
    this.race = null;
    this.hint = -1;
    this.repairT = 0;
    this.acc = 0;
    this.tick = 0;
    this._order = [];
    this.bindUI();
  }

  // ------------------------------------------------------------------ démarrage
  // Doit être appelé pendant un geste de l'utilisateur. external : contexte hors ligne (tests).
  init(external = null) {
    if (this.ctx) {
      // « interrupted » : état propre à iOS (appel téléphonique, verrouillage)
      if (this.ctx.state !== 'running' && !external) this.ctx.resume().catch(() => {});
      this.napping = false;
      this.rest();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!external && !AC) return;
    let ctx;
    try { ctx = external || new AC({ latencyHint: 'interactive' }); } catch (e) { return; } // sortie audio indisponible
    this.ctx = ctx;
    const lite = (this.lite = T.name === 'basse');
    const mx = (this.mixer = new Mixer(ctx));
    mx.master.gain.value = this.volume;
    this.masterP = new Param(mx.master.gain, 0.002);
    mx.setLevel('music', this.musicVolume * 2, 0);

    const sr = lite ? 22050 : 32000;
    const buf = (d, rate = sr) => { const b = ctx.createBuffer(1, d.length, rate); b.copyToChannel(d, 0); return b; };
    const wave = (im) => ctx.createPeriodicWave(new Float32Array(im.length), im);
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 1023) * 2 - 1) * 2.4) * 0.8;
    const bank = (this.bank = {
      pink: buf(pinkNoise(sr, 3, 3)), grain: buf(grainLoop(sr, 2.4, 21)), misfire: buf(misfireLoop(8000, 3.1, 8), 8000),
      turbine: wave(turbineHarmonics(lite ? 14 : 28)), whine: wave(new Float32Array([0, 1, 0.35, 0.12, 0.22])), curve,
    });

    const eng = mx.bus.engine;
    this.air = new AirVoice(ctx, bank, eng);
    this.engines = [-1, 1].map((s) => new EngineVoice(ctx, bank, eng, s, lite));
    this.rivals = [];
    this.pool = new SfxPool(ctx, mx, lite ? { hrtf: 0, voices3d: 4, voices2d: 4 } : T.touch ? { hrtf: 1, voices3d: 4, voices2d: 5 } : { hrtf: 3, voices3d: 4, voices2d: 6 });
    // réverbération : moteurs et effets passent par le lieu, pas l'interface ni la musique
    this.reverb = new Reverb(ctx, mx.world, lite);
    eng.connect(this.reverb.input);
    mx.bus.sfx.connect(this.reverb.input);
    this.music = new Music(ctx, mx.bus.music);
    this.buildAmbience();

    // onglet caché : la boucle de jeu s'arrête, le son aussi
    if (!external) {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.ctx.state === 'running') { this.napping = true; this.ctx.suspend(); } else if (!document.hidden) this.wake();
      });
    }
  }

  wake() { if (this.napping || this.ctx.state === 'interrupted') { this.napping = false; this.ctx.resume().catch(() => {}); } }

  // Au hangar, plus rien ne joue : le contexte audio est mis en veille après quelques secondes (batterie).
  rest() {
    clearTimeout(this.restT);
    if (!this.running) this.restT = setTimeout(() => { if (!this.running && this.ctx.state === 'running') this.ctx.suspend(); }, 4000);
  }

  // Lit d'ambiance : deux haut-parleurs virtuels à direction fixe dans le monde (ouest et est). Tourner la tête
  // ou prendre un virage fait donc tourner l'ambiance autour de l'auditeur.
  buildAmbience() {
    const ctx = this.ctx;
    this.amb = [-1, 1].map((x) => {
      const pn = ctx.createPanner(), g = ctx.createGain();
      pn.panningModel = 'equalpower'; pn.rolloffFactor = 0;
      g.gain.value = 0.8;
      g.connect(pn).connect(this.mixer.bus.ambience);
      return { x, pn, g, gp: new Param(g.gain, 0.03), src: null };
    });
    this.ambId = null;
  }

  loadAmbience(id) {
    if (this.ambId === id) return;
    this.ambId = id;
    const sr = 22050, d = ambienceLoop(sr, this.lite ? 6 : 9, SOUNDSCAPE[id] || 'wind', 40);
    const b = this.ctx.createBuffer(1, d.length, sr);
    b.copyToChannel(d, 0);
    this.amb.forEach((a, k) => {
      if (a.src) { a.src.stop(); a.src.disconnect(); }
      a.src = this.ctx.createBufferSource();
      a.src.buffer = b; a.src.loop = true;
      a.src.connect(a.g);
      a.src.start(0, k * d.length / sr / 2); // décalage d'une demi-boucle : les deux côtés sont décorrélés
    });
    this.thunderT = SOUNDSCAPE[id] === 'rain' ? 6 : Infinity;
  }

  // ------------------------------------------------------------------ réglages
  setVolume(v) {
    this.volume = v;
    if (this.ctx) this.masterP.to(v, this.ctx.currentTime, 0.05);
  }

  // 0 = musique coupée, 1 = au plus fort
  setMusicVolume(v) {
    this.musicVolume = clamp(v, 0, 1);
    if (!this.ctx) return;
    this.mixer.setLevel('music', this.musicVolume * 2, this.ctx.currentTime);
    if (this.musicVolume > 0 && this.track) this.music.load(this.track.def.id);
  }

  // Circuit et course en cours (appelé par Race) : acoustique, occlusion, musique.
  setWorld(track, race) {
    this.track = track;
    this.race = race;
    this.hint = -1;
    if (this.pool) this.pool.track = track;
  }

  // ------------------------------------------------------------------ course
  startRace(aiCount) {
    if (!this.ctx) return;
    clearTimeout(this.restT);
    const t = this.ctx.currentTime;
    // réserve de voix : au plus 5 adversaires audibles, dont les premiers en HRTF selon l'appareil
    const max = this.lite ? 2 : T.touch ? 3 : 5, hrtf = this.lite ? 0 : T.touch ? 1 : 3;
    while (this.rivals.length < Math.min(max, aiCount)) this.rivals.push(new RivalVoice(this.ctx, this.bank, this.mixer.bus.engine, this.rivals.length, this.rivals.length < hrtf));
    for (const v of this.rivals) { v.racer = v.next = null; v.G.to(0, t, 0.02); }
    if (this.track) {
      this.pool.track = this.track;
      this.reverb.prepare(this.track);
      this.loadAmbience(this.track.def.id);
      if (this.musicVolume > 0) this.music.load(this.track.def.id);
      if (this.race) this.race.racers.forEach((r, i) => { r.voicePitch = (i % 5) * 3.1; });
    }
    this.running = true;
  }

  stopRace() {
    if (!this.ctx) return;
    this.running = false;
    this.silence();
    this.music.stop(this.ctx.currentTime);
    this.rest();
    for (const v of this.rivals) v.racer = v.next = null;
  }

  // Coupe le monde (moteurs, effets, ambiance) en fondu ; l'interface reste audible.
  silence() {
    if (!this.ctx) return;
    this.mixer.worldP.to(0, this.ctx.currentTime, 0.08);
  }

  // listener : { pos, fwd, vel } ; player : concurrent joueur ; ais : adversaires
  update(dt, listener, player, ais, paused) {
    if (!this.ctx) return;
    this.wake();
    const t = this.ctx.currentTime;
    this.pool.warm();
    if (paused) {
      this.silence();
      this.music.update(dt, t, this.race, true);
      return;
    }
    if (!player || !this.running) return;
    this.mixer.worldP.to(1, t, 0.12);
    // 30 mises à jour par seconde suffisent : tous les paramètres sont lissés par le navigateur
    this.acc += dt;
    if (this.acc < 0.03) return;
    dt = Math.min(this.acc, 0.1);
    this.acc = 0;
    this.tick++;

    const L = this.ctx.listener, { pos, fwd } = listener;
    place(L, pos.x, pos.y, pos.z, t);
    if (L.forwardX) {
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
    } else L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);

    // lieu : zone de réverbération et position de l'auditeur sur la piste
    const tr = this.track;
    let zone = this.covered ? 'tunnel' : 'open';
    if (tr) {
      this.hint = player.hint;
      zone = zoneAt(tr, player.hint);
    }
    this.pool.listener = listener;
    this.pool.hint = this.hint;
    this.reverb.update(dt, zone, t);
    const tunnel = zone === 'tunnel' || (zone === 'ice' && this.covered);

    for (const e of this.engines) e.update(dt, t, player, tunnel ? 1.18 : 1);
    this.air.update(t, player, tunnel, tr ? tr.railed || !!tr.deck[player.hint] : false);

    if (this.tick % 6 === 0 || this.tick < 3) shareVoices(this.rivals, ais, listener, this._order);
    // occlusion : une voix par passage, à tour de rôle
    if (tr && this.rivals.length) updateOcclusion(this.rivals[this.tick % this.rivals.length], tr, listener, this.hint);
    for (const v of this.rivals) v.update(dt, t, listener);

    // ambiance : étouffée dans les tunnels, couverte par le vent relatif à grande vitesse
    const k = clamp(Math.abs(player.speed) / 200, 0, 1);
    for (const a of this.amb) {
      place(a.pn, pos.x + a.x * 10, pos.y, pos.z, t);
      a.gp.to((tunnel ? 0.12 : 0.8) * (1 - 0.45 * k), t, 0.3);
    }
    if ((this.thunderT -= dt) < 0) { this.thunderT = 9 + Math.random() * 16; this.pool.play('thunder', { pan: Math.random() * 1.6 - 0.8, rate: 0.8 + Math.random() * 0.3 }); }

    if (this.musicVolume > 0) this.music.update(dt, t, this.race, false);

    // cliquet de réparation
    if (player.damage.repairing && !player.destroyed) {
      this.repairT -= dt;
      if (this.repairT <= 0) { this.click(); this.repairT = 0.11; }
    }
  }

  // ------------------------------------------------------------------ bruitages
  play(name, o) { if (this.ctx) this.pool.play(name, o); }
  duck(depth, hold, buses = DUCK_ALL) { if (this.ctx) this.mixer.duck(this.ctx.currentTime, depth, hold, buses); }

  laser(pos) { this.play('laser', { pos }); }
  nearMiss(pos) { this.play('nearMiss', { pos }); }
  boltImpact(pos) { this.play('boltImpact', { pos }); }
  // strong : 0..1 ; surface : rock | metal | ice | sand ; side : côté touché
  hit(strong = 0.5, surface = 'rock', side = 0) {
    this.play(HIT[surface] || 'hitRock', { gain: clamp(0.35 + strong * 0.75, 0.3, 1.1), rate: 1.12 - strong * 0.24, pan: side * 0.45 });
    if (strong > 0.4) this.duck(0.45 * strong, 0.12);
  }
  land(strong, surface) {
    this.play('landing', { gain: 0.35 + 0.75 * strong, rate: 1.1 - 0.2 * strong });
    this.play(surface === 'metal' ? 'hitMetal' : surface === 'ice' || surface === 'snow' ? 'hitIce' : 'hitSand', { gain: 0.35 * strong });
  }
  laserHit() { this.play('laserHit'); this.duck(0.35, 0.15); }
  explosion(pos) { this.play('explosion', { pos, gain: 1.3 }); this.duck(0.6, 0.45); }
  whoosh() { this.play('whoosh'); }
  graze(side, speed) { this.play('graze', { pan: side * 0.8, rate: 0.8 + clamp(speed / 230, 0, 1) * 0.4 }); }
  flameBurst(pos) { this.play('flame', { pos, gain: 1.1 }); }
  splash(pos) { this.play('splash', { pos, gain: 1.1 }); }
  boostOn() { this.play('boost'); }
  click() { this.play('ratchet'); }

  // ------------------------------------------------------------------ interface
  // kind : 'Hover' | 'Click' | 'Confirm' | 'Back'
  ui(kind = 'Click') { this.play('ui' + kind, { bus: 'ui' }); }
  beep(go = false) { this.play(go ? 'go' : 'beep', { bus: 'ui' }); }
  alarm() { this.play('alarm', { bus: 'ui' }); this.duck(0.25, 0.6, DUCK_MUSIC); }
  done() { this.play('done', { bus: 'ui' }); }
  lap() { this.play('lap', { bus: 'ui' }); this.duck(0.3, 0.4, DUCK_MUSIC); }
  finish() { this.play('finish', { bus: 'ui' }); this.duck(0.4, 1); }

  // Sons des menus : un seul écouteur délégué, rien à brancher bouton par bouton.
  bindUI() {
    if (typeof document === 'undefined') return;
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('button, select, input, label, [role=button]');
      if (!b || b.disabled || b.closest('#touch')) return;
      this.init();
      this.ui(/quit|menu|close/.test(b.id) ? 'Back' : b.classList.contains('big') ? 'Confirm' : 'Click');
    }, true);
  }
}
const DUCK_ALL = ['engine', 'ambience', 'music'], DUCK_MUSIC = ['music', 'engine'];
