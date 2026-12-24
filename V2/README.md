# Invocateur (V2, nom provisoire)

Prototype à la troisième personne : un personnage fait apparaître des objets dans sa main et les utilise, dans le vide ou sur des cibles. Three.js + TypeScript + Vite.

## Objets

| Touche | Objet   | Utilisation                                         |
| ------ | ------- | --------------------------------------------------- |
| 1      | Épée    | Large coup de taille                                |
| 2      | Marteau | Lent, écrase tout devant                            |
| 3      | Lance   | Se lance, se plante, puis réapparaît                |
| 4      | Bombe   | Lancer en cloche, explose au contact ou après 1,6 s |
| 5      | Blaster | Tir rapide en restant appuyé                        |

Cibles : trois mannequins fixes, un mobile et trois disques. Un tir dans la tête fait le double de dégâts ; les cibles se relèvent après 2,5 s.

## Commandes

- **Souris** : premier clic pour capturer le pointeur, puis viser et cliquer pour utiliser (ou `F`)
- **1-5 ou molette** : faire apparaître un objet ; **X** : le ranger
- **ZQSD / WASD / flèches** : bouger ; **Espace** : sauter
- **Tactile** : moitié gauche pour bouger, moitié droite pour viser, boutons à l'écran

## Développement

```bash
npm install
npm run dev
npm test
npm run lint
npm run build
```

- `src/sim/` : règles du jeu à pas fixe, sans rendu (testées dans `tests/`)
- `src/render/` : personnage, objets, effets et décor
- `src/ui/` : commandes et interface

Pour ajouter un objet : une entrée dans `src/sim/items.ts`, un modèle dans `src/render/itemModels.ts`, une pose dans `src/render/armPoses.ts`.

Le personnage vient de la Universal Animation Library de [Quaternius](https://quaternius.com/packs/universalanimationlibrary.html) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) ; `character.glb` est le `fighter.glb` généré par la V1.
