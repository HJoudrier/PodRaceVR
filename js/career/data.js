// Données de la carrière : ligues, pilotes rivaux, querelles, catalogue de l'atelier. Aucune logique ici.

// offset : décalage des caractéristiques des adversaires (1..10) ; ai : niveau de pilotage ; pack : rancune ajoutée envers le
// joueur (plus il monte, plus on se ligue contre lui) ; need : points à réunir (sur 40) pour défier le champion.
export const LEAGUES = [
  {
    id: 'bordure', name: 'Ligue de la Bordure', short: 'Bordure', champion: 'gorvak',
    desc: 'Des pistes oubliées, des épaves rafistolées. Tout le monde commence ici.',
    tracks: ['oumzara', 'ruxhal', 'moorvash', 'halkarim'], duel: 'halkarim', laps: 2, prize: 1200, need: 22, offset: -2.6, ai: 0.9, duelAi: 1.15, pack: 0,
    raiders: { cooldown: 1.6, spread: 1.6 }, rubber: 0.6,
  },
  {
    id: 'confederation', name: 'Confédération', short: 'Confédération', champion: 'fenn',
    desc: 'Les premiers sponsors, les premières caméras, les premiers coups bas.',
    tracks: ['ayurelle', 'tahuriki', 'kaldrun', 'tirnavel'], duel: 'kaldrun', laps: 2, prize: 3000, need: 22, offset: -1.5, ai: 0.955, duelAi: 1.02, pack: 8,
    raiders: { cooldown: 1.2, spread: 1.2 }, rubber: 0.5,
  },
  {
    id: 'elite', name: 'Ligue Élite', short: 'Élite', champion: 'orvane',
    desc: 'Ici, personne ne lève le pied. Les places se gagnent au contact.',
    tracks: ['marlowai', 'hukkaroth', 'orokhal', 'ixmaru'], duel: 'orokhal', laps: 3, prize: 7000, need: 24, offset: -0.4, ai: 0.97, duelAi: 1, pack: 18,
    raiders: { cooldown: 1.0, spread: 1.0 }, rubber: 0.4,
  },
  {
    id: 'couronne', name: 'Couronne galactique', short: 'Couronne', champion: 'valt',
    desc: 'Quatre courses, un trône. Et toute la grille contre toi.',
    tracks: ['elorun', 'karrokhesh', 'hyphael', 'nexahl'], duel: 'nexahl', laps: 3, prize: 15000, need: 24, offset: 0.6, ai: 0.98, duelAi: 1.01, pack: 30,
    raiders: { cooldown: 0.85, spread: 0.85 }, rubber: 0.3,
  },
];

export const POINTS = [10, 7, 5, 3, 2, 1, 0];
export const PRIZE_SHARE = [1, 0.7, 0.5, 0.38, 0.3, 0.24, 0.2];

// ram : tendance à percuter, block : à fermer la porte, spite : vitesse à laquelle la rancune monte.
export const TRAITS = {
  brute: { name: 'Brutal', desc: 'Percute dès qu\'il en a l\'occasion.', ram: 1, block: 0.4, spite: 1.2 },
  mur: { name: 'Verrouilleur', desc: 'Ferme toutes les portes.', ram: 0.25, block: 1, spite: 1 },
  honneur: { name: 'Loyal', desc: 'Respecte qui le bat proprement.', ram: 0, block: 0.3, spite: 0.4 },
  rancune: { name: 'Rancunier', desc: 'N\'oublie jamais un accrochage.', ram: 0.7, block: 0.6, spite: 2 },
  froid: { name: 'Glacial', desc: 'Calcule tout, y compris tes erreurs.', ram: 0.15, block: 0.7, spite: 0.8 },
  frime: { name: 'Fanfaron', desc: 'Parle beaucoup, supporte mal de perdre.', ram: 0.45, block: 0.5, spite: 1.5 },
};

const col = (c1, c2, c3, flame) => ({ c1, c2, c3, flame });

// lines : pre (avant la course), beaten (le joueur a fini devant), win (a fini devant le joueur), hit (radio après un choc).
export const RIVALS = [
  // --- Bordure
  {
    id: 'kerrig', name: 'Pax Kerrig', pod: 'renard', look: col(0xc7a23a, 0x5a4a34, 0x3b2e22, 0xffa040), league: 0, trait: 'honneur', skill: 0.95,
    bio: 'Livrait du courrier entre les dunes. Court avec le même glisseur, sacoches comprises.', enemies: ['malley'], allies: ['zuu'],
    lines: {
      pre: ['Bienvenue sur la grille. Fais attention à la première courbe, elle a mangé du monde.', 'Une course propre, d\'accord ? On en a si peu.'],
      beaten: ['Bien couru. Vraiment.', 'Là, tu m\'as appris quelque chose.'],
      win: ['Tu freines trop tôt. Fais confiance à ta machine.', 'Ça viendra. J\'ai mis trois saisons, moi.'],
      hit: ['Eh, doucement !', 'Il y a de la place pour deux !'],
    },
  },
  {
    id: 'zuu', name: 'Zuu Okkan', pod: 'mammouth', look: col(0x5b7a46, 0xd8c48a, 0x33291e, 0xffb050), league: 0, trait: 'rancune', skill: 0.95,
    bio: 'Gorvak a envoyé sa fratrie dans un pilier. Depuis, Zuu tient une liste.', enemies: ['gorvak'], allies: ['kerrig'],
    lines: {
      pre: ['J\'ai une liste de noms. Le tien n\'y est pas. Pas encore.', 'Reste loin de mes réacteurs et tout ira bien.'],
      beaten: ['Je note. Je note tout.', 'Une page rien que pour toi, maintenant.'],
      win: ['Rayé. Au suivant.', 'Ton nom vient de perdre une étoile.'],
      hit: ['Noté !', 'Ça, tu vas le payer.'],
    },
  },
  {
    id: 'malley', name: 'Dorn Malley', pod: 'sirocco', look: col(0x8a3f6a, 0xe6d8c8, 0x2b1d2a, 0xff8ad8), league: 0, trait: 'frime', skill: 0.96,
    bio: 'Affirme avoir couru en Couronne. Personne n\'a retrouvé la course en question.', enemies: ['kerrig'], allies: ['gorvak'],
    lines: {
      pre: ['Tu veux un autographe avant ou après la défaite ?', 'En Couronne, on m\'appelait l\'Éclair. Si, si.'],
      beaten: ['Problème de carburant. Et de vent. Et de soleil.', 'Je t\'ai laissé passer, pour le spectacle.'],
      win: ['Tu vois cette poussière ? C\'était moi.', 'Respire, je signe aussi les casques.'],
      hit: ['Ma peinture !', 'Tu sais ce que ça coûte, un aileron ?'],
    },
  },
  {
    id: 'gorvak', name: 'Gorvak le Rouge', pod: 'scarabee', look: col(0xa3201a, 0x2c2a2a, 0x191516, 0xff5a20), league: 0, trait: 'brute', skill: 0.99,
    bio: 'Champion de la Bordure depuis neuf ans, parce que les autres finissent dans les rochers.', enemies: ['zuu', 'toum'], allies: ['malley'],
    lines: {
      pre: ['La Bordure est à moi. Toi, tu es un caillou sur ma route.', 'Je te laisse choisir le rocher.'],
      beaten: ['Profite. Je sais où tu ranges ton glisseur.', 'Personne ne me double deux fois.'],
      win: ['Retourne livrer de l\'eau.', 'Encore un tas de tôle pour ma collection.'],
      hit: ['HA ! Encore !', 'C\'était pour te dire bonjour.'],
      duel: 'Neuf ans que personne n\'ose. Rien que toi et moi, et beaucoup de rochers.',
    },
  },
  // --- Confédération
  {
    id: 'tremm', name: 'Silla Tremm', pod: 'mirage', look: col(0x2f8f86, 0xf3e6c0, 0x1c2f33, 0x8affea), league: 1, trait: 'froid', skill: 0.98,
    bio: 'A quitté l\'écurie de Ven Darro avec les plans du moteur. Ou l\'inverse, selon qui raconte.', enemies: ['darro'], allies: ['sorne'],
    lines: {
      pre: ['J\'ai étudié tes courses. Trois minutes ont suffi.', 'Tu élargis toujours à gauche. Juste pour information.'],
      beaten: ['Donnée inattendue. Je corrige.', 'Une anomalie. Elle ne se reproduira pas.'],
      win: ['Exactement comme prévu.', 'Résultat conforme.'],
      hit: ['Contact enregistré.', 'Inefficace.'],
    },
  },
  {
    id: 'darro', name: 'Ven Darro', pod: 'comete', look: col(0xd8d3c6, 0xb3261e, 0x2a2a30, 0xff9a3a), league: 1, trait: 'rancune', skill: 0.98,
    bio: 'Cherche à récupérer ses plans, son honneur et une clé de douze.', enemies: ['tremm'], allies: ['toum'],
    lines: {
      pre: ['On m\'a déjà volé une fois. Ne touche ni à ma place, ni à mes outils.', 'Si tu gênes Silla, je te paie un verre. Si tu me gênes, moi, non.'],
      beaten: ['Toi aussi, alors. Très bien.', 'Je croyais qu\'on était du même côté.'],
      win: ['Voilà ce qui arrive quand on me tourne le dos.', 'Un de moins sur ma route.'],
      hit: ['Traître !', 'Encore un coup dans le dos !'],
    },
  },
  {
    id: 'sorne', name: 'Ilka Sorne', pod: 'lame', look: col(0x1f2f5c, 0xc9d4e6, 0x10182b, 0x7fc8ff), league: 1, trait: 'mur', skill: 0.98,
    bio: 'Ancienne garde-frontière. Son record : quarante et un tours sans se faire doubler.', enemies: ['fenn'], allies: ['tremm'],
    lines: {
      pre: ['On ne passe pas. C\'est tout.', 'J\'ai tenu une frontière douze ans. Tu crois tenir combien de tours ?'],
      beaten: ['Par où es-tu passé ?', 'Je refermerai cette porte.'],
      win: ['Passage refusé.', 'Circulez.'],
      hit: ['Halte !', 'Zone interdite !'],
    },
  },
  {
    id: 'fenn', name: 'Ma\'Dura Fenn', pod: 'leviathan', look: col(0xe0c07a, 0x6b2f8a, 0x2c2030, 0xffc060), league: 1, trait: 'frime', skill: 1.0,
    bio: 'Star de la Confédération : trois parfums, un hymne et une statue. La statue sourit moins.', enemies: ['sorne', 'orvane'], allies: ['quill'],
    lines: {
      pre: ['Souris, la caméra tourne. C\'est moi qu\'elle regarde.', 'On m\'a dit que tu venais de la Bordure. J\'ai cru à une livraison.'],
      beaten: ['On coupera ça au montage.', 'Mon public va vouloir une revanche. Moi aussi.'],
      win: ['Applaudissez, c\'est gratuit.', 'Une photo avec le perdant ? Allez, une seule.'],
      hit: ['Pas le visage !', 'Tu sais qui je suis ?!'],
      duel: 'Un duel en direct devant quarante planètes. Je te laisse le profil gauche.',
    },
  },
  // --- Élite
  {
    id: 'vash', name: 'Oona Vash', pod: 'sirocco', look: col(0xe4e8ec, 0x2aa0c8, 0x23303a, 0x9fe8ff), league: 2, trait: 'honneur', skill: 1.0,
    bio: 'A arrêté une finale pour sortir un rival des flammes. Le rival a gagné la suivante.', enemies: ['toum'], allies: ['voss'],
    lines: {
      pre: ['Que le meilleur gagne. Ça a l\'air bête, mais j\'y tiens.', 'On t\'a déjà dit du mal de moi ? Bien. Compare.'],
      beaten: ['Magnifique. J\'aurais aimé la voir des tribunes.', 'Tu mérites ta place ici.'],
      win: ['Belle bataille. On remet ça ?', 'Tu étais à une courbe de m\'avoir.'],
      hit: ['Ce n\'est pas ton genre, ça.', 'Reste propre !'],
    },
  },
  {
    id: 'toum', name: 'Brask Toum', pod: 'mammouth', look: col(0x3c3f44, 0xe07a1f, 0x1b1c1f, 0xff7b2a), league: 2, trait: 'brute', skill: 0.99,
    bio: 'Démolisseur de métier. A gardé les habitudes, et une partie du matériel.', enemies: ['vash', 'gorvak'], allies: ['darro'],
    lines: {
      pre: ['Trois choses me détendent : casser, casser, et gagner.', 'Joli glisseur. Je le préfère en petits morceaux.'],
      beaten: ['La prochaine fois, je vise mieux.', 'Tu glisses entre les doigts. Ça ne durera pas.'],
      win: ['Chantier terminé.', 'Fallait mettre un casque.'],
      hit: ['BOUM !', 'Encore un et ça tombe !'],
    },
  },
  {
    id: 'quill', name: 'Teodor Quill', pod: 'lame', look: col(0x6a1430, 0xd9b45a, 0x1e0f16, 0xffcf7a), league: 2, trait: 'mur', skill: 1.0,
    bio: 'Aristocrate sans planète. Ouvre la route à Rekko Valt et ferme la tienne.', enemies: ['voss'], allies: ['valt', 'fenn'],
    lines: {
      pre: ['Son Excellence Valt m\'a demandé de t\'empêcher de monter. J\'obéis toujours.', 'Tu n\'as pas été présenté. Cela me suffit.'],
      beaten: ['Valt en sera informé.', 'Quelle vulgarité, cette vitesse.'],
      win: ['Le service est rendu.', 'Chacun à sa place. La tienne est derrière.'],
      hit: ['Quelle éducation !', 'Mon carrossier vous écrira.'],
    },
  },
  {
    id: 'orvane', name: 'Nyx Orvane', pod: 'mirage', look: col(0x15161c, 0x7a2fd0, 0x0c0c10, 0xb46cff), league: 2, trait: 'froid', skill: 1.02,
    bio: 'Ne parle presque pas. Ses adversaires non plus, après.', enemies: ['fenn', 'lun'], allies: ['kaal'],
    lines: {
      pre: ['Tu fais du bruit.', 'Je serai derrière toi. Puis non.'],
      beaten: ['...Intéressant.', 'Encore.'],
      win: ['Silence, enfin.', 'C\'est tout ?'],
      hit: ['Non.', 'Mauvaise idée.'],
      duel: 'Toi. Moi. La lave. Pas de témoins.',
    },
  },
  // --- Couronne
  {
    id: 'voss', name: 'Hadrik Voss', pod: 'scarabee', look: col(0x4d5a68, 0xe8e2d2, 0x20262d, 0xffd9a0), league: 3, trait: 'rancune', skill: 1.01,
    bio: 'Portait la couronne avant Valt. Une avarie « accidentelle » la lui a prise au dernier tour.', enemies: ['valt', 'quill'], allies: ['vash'],
    lines: {
      pre: ['Valt est à moi. Si tu passes avant moi, je passerai sur toi.', 'J\'ai porté cette couronne. Elle pèse plus que ton glisseur.'],
      beaten: ['Tu voles ma revanche.', 'Je te retrouverai sur la même corde.'],
      win: ['Écarte-toi de mon histoire.', 'La patience, c\'est aussi une vitesse.'],
      hit: ['Tu veux finir comme les autres ?', 'Ça aussi, je m\'en souviendrai.'],
    },
  },
  {
    id: 'lun', name: 'Séraphe Lun', pod: 'comete', look: col(0xf2ece0, 0xd8a93a, 0x4a4038, 0xfff0b0), league: 3, trait: 'honneur', skill: 1.02,
    bio: 'Prie avant chaque départ, pour ses adversaires. Ils en ont besoin.', enemies: ['orvane', 'kaal'], allies: ['voss'],
    lines: {
      pre: ['J\'ai prié pour ton train arrière.', 'Va en paix. Mais va moins vite que moi.'],
      beaten: ['La lumière a choisi. Je m\'incline.', 'Quelle grâce dans ce dernier tour.'],
      win: ['Relève la tête, la route est longue.', 'Tu as couru avec ton cœur. Il manquait un cylindre.'],
      hit: ['Je te pardonne. Une fois.', 'Contrôle ta colère !'],
    },
  },
  {
    id: 'kaal', name: 'Jorrim Kaal', pod: 'leviathan', look: col(0x1c3a2a, 0xb9c4a0, 0x0f1a14, 0x9bff7a), league: 3, trait: 'brute', skill: 1.01,
    bio: 'Chasseur de primes. Quelqu\'un paie pour que tu n\'atteignes pas la finale.', enemies: ['lun'], allies: ['orvane', 'valt'],
    lines: {
      pre: ['Rien de personnel. Ta tête vaut simplement plus cher que la course.', 'On m\'a payé la moitié d\'avance. Devine pour quoi.'],
      beaten: ['Mon client va demander un remboursement.', 'Le prix vient de doubler.'],
      win: ['Contrat rempli.', 'Livraison effectuée.'],
      hit: ['Travail en cours.', 'Bouge pas.'],
    },
  },
  {
    id: 'valt', name: 'Rekko Valt', pod: 'lame', look: col(0x0f1013, 0xe0b23c, 0x060607, 0xffd060), league: 3, trait: 'froid', skill: 1.04,
    bio: 'Meilleur pilote de la galaxie, onze titres. N\'a jamais appris le nom de ses adversaires.', enemies: ['voss'], allies: ['quill', 'kaal'],
    lines: {
      pre: ['On me dit que tu montes. Les bulles aussi.', 'Retiens la vue, derrière moi. C\'est la tienne.'],
      beaten: ['Qui es-tu, déjà ? Non. Cette fois, je vais retenir.', 'Une course n\'est pas un règne.'],
      win: ['Suivant.', 'Tu as fait de ton mieux. C\'est bien le problème.'],
      hit: ['Tu oses ?', 'Ôte ta ferraille de ma trajectoire.'],
      duel: 'Onze titres. Onze pilotes comme toi. Personne ne se souvient de leur nom. Viens.',
    },
  },
];

// Querelles entre pilotes : jouées avant la course quand les deux sont engagés. heat : haine de départ.
export const FEUDS = [
  { a: 'zuu', b: 'gorvak', heat: 70, talk: [['zuu', 'Gorvak ! Le pilier de la dernière fois t\'attend.'], ['gorvak', 'Il attend ta famille au complet, Okkan.']] },
  { a: 'kerrig', b: 'malley', heat: 40, talk: [['malley', 'Kerrig, toujours avec tes sacoches ? Tu livres ta défaite ?'], ['kerrig', 'Je livre surtout la facture de ton dernier « incident », Dorn.']] },
  { a: 'tremm', b: 'darro', heat: 65, talk: [['darro', 'Rends-moi mes plans, Silla.'], ['tremm', 'Tes plans contenaient onze erreurs. Je t\'ai rendu service.']] },
  { a: 'sorne', b: 'fenn', heat: 50, talk: [['fenn', 'Sorne, tu bloques ma lumière.'], ['sorne', 'C\'est mon métier.']] },
  { a: 'fenn', b: 'orvane', heat: 50, talk: [['fenn', 'Nyx, mon chou, un mot pour la presse ?'], ['orvane', 'Cours.']] },
  { a: 'vash', b: 'toum', heat: 60, talk: [['vash', 'Tu as failli tuer quelqu\'un, Brask.'], ['toum', '« Failli ». Je manque d\'entraînement.']] },
  { a: 'gorvak', b: 'toum', heat: 55, talk: [['toum', 'Gorvak ! On m\'a dit que tu cassais aussi. Amateur.'], ['gorvak', 'Viens plus près, le démolisseur.']] },
  { a: 'quill', b: 'voss', heat: 60, talk: [['voss', 'C\'est toi qui as saboté mon injecteur, Quill.'], ['quill', 'Des preuves, Voss ? Non ? Alors une révérence.']] },
  { a: 'orvane', b: 'lun', heat: 50, talk: [['lun', 'Nyx, il n\'est pas trop tard pour ton âme.'], ['orvane', 'Pour la tienne, si.']] },
  { a: 'voss', b: 'valt', heat: 85, talk: [['voss', 'Regarde-moi, Valt. Regarde-moi !'], ['valt', 'Je devrais te connaître ?']] },
  { a: 'lun', b: 'kaal', heat: 45, talk: [['kaal', 'Séraphe, quelqu\'un paie aussi pour toi. Moins cher.'], ['lun', 'Alors je prierai pour ta retraite, Jorrim.']] },
];

// ------------------------------------------------------------------ atelier
export const UPGRADES = [
  { id: 'engine', name: 'Moteurs', stat: 'accel', desc: 'Accélération', from: 3, step: 1.25 },
  { id: 'turbine', name: 'Turbines', stat: 'topSpeed', desc: 'Vitesse maximale', from: 3, step: 1.25 },
  { id: 'steering', name: 'Direction', stat: 'handling', desc: 'Vivacité en virage, adhérence', from: 3.5, step: 1.1 },
  { id: 'brakes', name: 'Freins', stat: 'braking', desc: 'Aérofreins', from: 3, step: 1.2 },
  { id: 'cooling', name: 'Refroidissement', stat: null, desc: 'Boost plus long, moins de pannes', from: 0, step: 1 },
];
export const LEVEL_COST = [400, 1000, 2400, 5500, 10500];

// kg : masse de la zone en version standard ; light / heavy : écart de masse et prix.
export const ZONES = [
  { id: 'engine', name: 'Moteurs', kg: 520, light: { kg: -95, cost: 1300 }, heavy: { kg: 135, cost: 900 }, systems: ['engineL', 'engineR'], sys: 'les moteurs' },
  { id: 'cockpit', name: 'Cockpit', kg: 230, light: { kg: -50, cost: 700 }, heavy: { kg: 80, cost: 500 }, systems: ['steering'], sys: 'la direction' },
  { id: 'hull', name: 'Coque', kg: 450, light: { kg: -80, cost: 1100 }, heavy: { kg: 125, cost: 800 }, systems: ['hull'], sys: 'la coque' },
];
export const KIT_NAMES = { '-1': 'Allégé', 0: 'Standard', 1: 'Renforcé' };

// Formes : purement visuelles. id = glisseur d'origine de la pièce.
export const SHAPES = {
  engine: [
    { id: 'comete', name: 'Fuseaux ronds', cost: 0 }, { id: 'renard', name: 'Effilés à longs tubes', cost: 900 }, { id: 'mammouth', name: 'Blocs à défenses', cost: 1200 },
    { id: 'sirocco', name: 'Anneaux carénés', cost: 1500 }, { id: 'scarabee', name: 'Blocs blindés', cost: 1800 }, { id: 'mirage', name: 'Effilés cerclés d\'or', cost: 2400 },
    { id: 'lame', name: 'Longues lances', cost: 3000 }, { id: 'leviathan', name: 'Turbines jumelées', cost: 4000 },
  ],
  cockpit: [{ id: 'capsule', name: 'Capsule', cost: 0 }, { id: 'wedge', name: 'Flèche', cost: 800 }, { id: 'tub', name: 'Cuve', cost: 800 }],
  fin: [
    { id: 'comete', name: 'Classiques', cost: 0 }, { id: 'renard', name: 'Aileron de requin', cost: 500 }, { id: 'mammouth', name: 'Trapus', cost: 500 }, { id: 'scarabee', name: 'En croix', cost: 600 },
    { id: 'sirocco', name: 'Trépied', cost: 800 }, { id: 'leviathan', name: 'Dérives', cost: 900 }, { id: 'lame', name: 'Grands voiliers', cost: 1200 }, { id: 'mirage', name: 'Ailes courbes', cost: 1500 },
  ],
};
export const PAINTS = [
  { id: 'c1', name: 'Carrosserie' }, { id: 'c2', name: 'Bandes et ailerons' }, { id: 'c3', name: 'Châssis' }, { id: 'flame', name: 'Flammes' }, { id: 'binder', name: 'Arc d\'énergie' },
];
