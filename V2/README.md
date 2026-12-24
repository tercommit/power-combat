# Invocateur (V2, nom provisoire)

Jeu à la troisième personne : un mage invoque des armes élémentaires et lance des sorts sur des mannequins enchantés, dans un sanctuaire en ruines sous la lune. Three.js + TypeScript + Vite.

## Éléments

| Touche | Élément | Arme             | Sort                                          |
| ------ | ------- | ---------------- | --------------------------------------------- |
| 1      | Feu     | Épée de flammes  | Taille au corps à corps, la cible brûle       |
| 2      | Glace   | Lance de cristal | Se lance, des pics jaillissent et gèlent      |
| 3      | Foudre  | Éclair           | Instantané, saute jusqu'à trois autres cibles |
| 4      | Terre   | Marteau de roche | Fissure devant soi, projette en l'air         |
| 5      | Vent    | Orbe de tempête  | Tornade qui aspire et regroupe                |

## Combos

- **Brisure** : marteau sur une cible gelée (dégâts triplés)
- **Vapeur** : feu sur une cible gelée (dégâts doublés)
- **Tornade de feu** : épée de flammes dans une tornade, ou tornade qui touche une cible en feu

## Commandes

- **Souris** : premier clic pour capturer le pointeur, puis viser et cliquer pour lancer le sort (ou `F`)
- **1-5 ou molette** : invoquer ; **X** : dissiper
- **ZQSD / WASD / flèches** : bouger ; **Espace** : sauter
- **Tactile** : moitié gauche pour bouger, moitié droite pour viser, boutons à l'écran

La résolution baisse automatiquement si la machine ne suit pas ; `?q=max` la fige.

## Développement

```bash
npm install
npm run dev
npm test
npm run lint
npm run build
```

- `src/sim/` : règles du jeu à pas fixe, sans rendu (testées dans `tests/`)
- `src/render/` : `arena/` (décor et cibles), `weapons/` (armes et tenue), `fx/` (effets de sorts), poses et personnage
- `src/ui/` : commandes et interface

Le personnage vient de la Universal Animation Library de [Quaternius](https://quaternius.com/packs/universalanimationlibrary.html) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) ; `character.glb` est le `fighter.glb` généré par la V1.
