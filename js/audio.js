// Sons du jeu, entièrement synthétisés (WebAudio) : moteurs, air, bruitages, ambiance, acoustique des lieux,
// musique adaptative. Ce fichier assemble les modules de js/feel/audio/ et garde l'interface publique du jeu.
import { clamp } from './util.js';
import { T } from './gfx/tier.js';
import { Param } from './feel/audio/param.js';
import { Bank, loopKeys, preload } from './feel/audio/bank.js';
import { EngineVoice, FlameVoice, RivalVoice, AirVoice, shareVoices, updateOcclusion } from './feel/audio/engines.js';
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
    preload(); // synthèse dans un worker pendant que le joueur est au hangar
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
    // 40 ms de réserve au lieu du minimum : une image longue ou un coup de chaud ne vide plus la carte son
    try { ctx = external || new AC({ latencyHint: 0.04 }); } catch (e) { return; } // sortie audio indisponible
    this.ctx = ctx;
    const lite = (this.lite = T.name === 'basse');
    const mx = (this.mixer = new Mixer(ctx));
    mx.master.gain.value = this.volume;
    this.masterP = new Param(mx.master.gain, 0.002);
    mx.setLevel('music', this.musicVolume * 2, 0);

    const bank = (this.bank = new Bank(ctx, !!external));
    if (external) for (const k of loopKeys()) bank.now(k);
    const eng = mx.engineIn;
    this.air = new AirVoice(ctx, bank, mx.bus.air);
    this.engines = [-1, 1].map((s) => new EngineVoice(ctx, bank, eng, s));
    this.flames = new FlameVoice(ctx, bank, eng, mx.bus.sfx);
    this.rivals = [];
    this.pool = new SfxPool(ctx, mx, bank, lite ? 8 : 14);
    // réverbération : moteurs et effets passent par le lieu, pas l'interface ni la musique
    this.reverb = new Reverb(ctx, bank, mx.world, lite);
    for (const k of ['engine', 'air', 'sfx']) mx.bus[k].connect(this.reverb.input);
    this.music = new Music(ctx, mx.bus.music);
    this.buildAmbience();

    // onglet caché : la boucle de jeu s'arrête, le son aussi
    if (!external) {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.ctx.state === 'running') { this.napping = true; this.ctx.suspend(); } else if (!document.hidden) this.wake();
      });
      // certains navigateurs n'acceptent de relancer le son que pendant un geste : le premier venu suffit, commandes tactiles comprises
      const poke = () => { if (this.running) this.wake(true); };
      for (const k of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(k, poke, { capture: true, passive: true });
    }
  }

  // Relance le son si le système l'a suspendu (notification, appel, changement de sortie audio, onglet caché).
  // Appelé à chaque image en course : au plus deux essais par seconde.
  wake(now = false) {
    const s = this.ctx.state;
    if (s === 'running' || s === 'closed' || !(this.running || this.napping)) return;
    const n = performance.now();
    if (!now && n - (this.wakeAt || 0) < 500) return;
    this.wakeAt = n;
    this.napping = false;
    const p = this.ctx.resume();
    if (p) p.catch(() => {});
  }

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
      const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(), g = ctx.createGain();
      g.gain.value = 0.8;
      g.connect(pn).connect(this.mixer.bus.ambience);
      return { x, pan: pn.pan && new Param(pn.pan, 0.02), g, gp: new Param(g.gain, 0.03), src: null };
    });
    this.ambId = null;
  }

  loadAmbience(id) {
    if (this.ambId === id) return;
    this.ambId = id;
    for (const a of this.amb) if (a.src) { a.src.stop(); a.src.disconnect(); a.src = null; }
    this.bank.when(`amb:${SOUNDSCAPE[id] || 'wind'}:${this.lite ? 6 : 9}`, (b) => {
      if (this.ambId !== id) return; // autre circuit choisi entre-temps
      this.amb.forEach((a, k) => {
        a.src = this.ctx.createBufferSource();
        a.src.buffer = b; a.src.loop = true;
        a.src.connect(a.g);
        a.src.start(0, (k * b.duration) / 2); // décalage d'une demi-boucle : les deux côtés sont décorrélés
      });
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
    // réserve de voix : au plus 5 adversaires audibles
    const max = this.lite ? 2 : T.touch ? 3 : 5;
    while (this.rivals.length < Math.min(max, aiCount)) this.rivals.push(new RivalVoice(this.ctx, this.bank, this.mixer.bus.engine, this.rivals.length));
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

    const { fwd } = listener;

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
    this.air.update(t, player, tunnel);
    this.flames.update(dt, t, player, tr ? tr.railed || !!tr.deck[player.hint] : false);
    if (this.boosting && !player.boost && !player.destroyed) this.play('boostOff');
    this.boosting = player.boost && !player.destroyed;
    this.pool.update(t);

    if (this.tick % 6 === 0 || this.tick < 3) shareVoices(this.rivals, ais, listener, this._order);
    // occlusion : une voix par passage, à tour de rôle
    if (tr && this.rivals.length) updateOcclusion(this.rivals[this.tick % this.rivals.length], tr, listener, this.hint);
    for (const v of this.rivals) v.update(dt, t, listener);

    // ambiance : étouffée dans les tunnels, couverte par le vent relatif à grande vitesse
    const k = clamp(Math.abs(player.speed) / 200, 0, 1);
    for (const a of this.amb) {
      if (a.pan) a.pan.to((-fwd.z * a.x * 0.8) / (Math.hypot(fwd.x, fwd.z) || 1), t, 0.05);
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
    const pan = side * 0.45;
    this.play(HIT[surface] || 'hitRock', { gain: clamp(0.45 + strong * 0.95, 0.4, 1.4), rate: 1.15 - strong * 0.3, pan });
    // gros choc : la carlingue se froisse et les débris retombent
    if (strong > 0.4) { this.play('crumple', { gain: 0.35 + 0.6 * strong, rate: 1.1 - 0.2 * strong, pan: pan * 1.4, delay: 0.05 }); this.duck(0.5 * strong, 0.14); }
  }
  // choc d'un adversaire, entendu depuis sa position
  crash(pos, strong, surface = 'rock') { this.play(HIT[surface] || 'hitRock', { pos, gain: 0.4 + 0.7 * strong, rate: 1.05 - 0.2 * strong, ref: 14 }); }
  burn() { this.play('burn', { gain: 1.1 }); this.duck(0.3, 0.2); }
  land(strong, surface) {
    this.play('landing', { gain: 0.4 + 0.9 * strong, rate: 1.1 - 0.2 * strong });
    this.play(surface === 'metal' ? 'hitMetal' : surface === 'ice' || surface === 'snow' ? 'hitIce' : 'hitSand', { gain: 0.35 * strong });
  }
  laserHit() { this.play('laserHit'); this.duck(0.35, 0.15); }
  // le mixage ne s'efface que devant une explosion proche : une épave à l'autre bout du circuit ne touche à rien
  explosion(pos) {
    const L = this.pool && this.pool.listener, far = L ? Math.hypot(pos.x - L.pos.x, pos.z - L.pos.z) : 0;
    this.play('explosion', { pos, gain: 1.5, ref: 32 });
    this.duck(0.6 * clamp(1 - far / 160, 0, 1), 0.4);
  }
  whoosh() { this.play('whoosh'); }
  graze(side, speed) { this.play('graze', { pan: side * 0.8, rate: 0.8 + clamp(speed / 230, 0, 1) * 0.4 }); }
  flameBurst(pos) { this.play('flame', { pos, gain: 1.5, ref: 30 }); }
  splash(pos) { this.play('splash', { pos, gain: 1.1 }); }
  boostOn() { this.play('boost', { gain: 1.25 }); this.duck(0.35, 0.3, DUCK_BACK); }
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
const DUCK_ALL = ['engine', 'ambience', 'music'], DUCK_MUSIC = ['music'], DUCK_BACK = ['ambience', 'music'];
