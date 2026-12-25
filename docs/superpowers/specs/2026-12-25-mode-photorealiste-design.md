# Mode « Photoréaliste » pour PC avec carte graphique

## Intention

Une version à part du jeu, dans le navigateur, sans les compromis du mobile et du casque, avec une image proche de la photo.
Raison supposée (à corriger si besoin) : montrer le jeu sous son meilleur jour sur une machine puissante.

## Objectifs

- Surfaces scannées avec un vrai relief ; glisseurs très détaillés, rayés et poussiéreux ; végétation et éboulis denses.
- Rebonds de lumière et reflets calculés en direct ; mode photo où l'image s'affine jeu en pause.
- Un seul circuit d'abord, **Oumzara**, jugé par l'utilisateur sur sa machine avant toute extension.

## Hors périmètre

- Consoles, application installée, DLSS et ray tracing matériel (absents du navigateur).
- Les 15 autres circuits, tant qu'Oumzara n'est pas validé.

## À éviter absolument

- Dégrader ou alourdir les versions mobile, casque et ordinateur existantes : aucune ressource du mode n'y est chargée.
- Annoncer une fluidité non mesurée : ici tout tourne en rendu logiciel, seule la machine de l'utilisateur fait foi.

## Approches

| Voie | Pour | Contre |
|---|---|---|
| **PC dans le navigateur (choisie par l'utilisateur)** | un lien suffit, reprend le jeu, images vérifiables ici | ni DLSS ni ray tracing matériel |
| Unreal ou Unity, PC et consoles | meilleure image, vraie sortie console | tout à refaire, moteur absent ici, validation du constructeur |

## Ce que l'utilisateur a décidé

Cible PC dans le navigateur ; mode séparé ; Oumzara d'abord.

## Choix techniques (les miens)

- **Page distincte `photo.html`, code dans `js/photo/`**, ouverte depuis le menu quand WebGPU est disponible. Les shaders actuels sont
  en GLSL et ne fonctionnent pas en WebGPU : le moteur d'image est donc neuf. La course, la physique, l'IA, les tracés, les commandes,
  le son et le HUD sont réutilisés sans copie.
- **three.js récent (version WebGPU, shaders TSL)** embarqué dans `lib/photo/`, isolé par la carte d'import de `photo.html`.
- **Surfaces scannées CC0 (Poly Haven, ambientCG)**, réduites et compressées par un script ; source et licence notées par fichier.
- **Lumière indirecte** : base précalculée existante, complétée par un calcul en direct autour du joueur.
- **Mode photo** : tracé de chemins progressif par calcul sur la carte graphique.
- **Réglage de charge** : trois niveaux et résolution dynamique ; panneau de mesures pour les essais.
- Sans WebGPU : message clair et retour au jeu normal.

## Critères de réussite

- Une course complète se joue sur Oumzara dans `photo.html`, sans erreur de console.
- L'utilisateur juge l'image et la fluidité sur sa carte graphique, panneau de mesures à l'appui.
- Le jeu existant passe toujours ses tests et ne télécharge rien de plus.
