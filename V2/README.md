# Invocateur (V2, nom provisoire)

Duel de mages élémentaires à la troisième personne, sans aucune arme : on choisit un élément, on le garde tout le combat, et on affronte un mage rival en deux manches gagnantes. Un mode entraînement propose des mannequins. Three.js + TypeScript + Vite.

## Mages

| Élément | Rôle     | Simple (10)     | Moyenne (25)     | Élaborée (45)    | Ultime           |
| ------- | -------- | --------------- | ---------------- | ---------------- | ---------------- |
| Feu     | Offensif | Boule de feu    | Vague de flammes | Pilier de lave   | Phénix           |
| Foudre  | Offensif | Décharge        | Éclair en chaîne | Orbe foudroyante | Dragon de foudre |
| Glace   | Défensif | Éclats de glace | Mur de glace     | Armure de givre  | Blizzard         |
| Terre   | Défensif | Jet de rocher   | Rempart          | Peau de pierre   | Colosse          |
| Vent    | Les deux | Lame d'air      | Bourrasque       | Tornade          | Ouragan          |

Le chiffre est le coût en énergie. La jauge d'ultime se remplit en touchant et en parant.

- **Parade** : au bon moment, un projectile repart vers son lanceur ; une attaque proche ou au sol désoriente l'adversaire. Ratée, elle laisse à découvert. Les offensifs renvoient plus fort, les défensifs ont plus de temps et désorientent plus longtemps.
- **Esquive** : élan magique, intouchable un court instant.
- **Réactions** : feu contre mur de glace = nuage de vapeur ; feu dans une tornade = tornade de feu ; rocher contre mur de glace = éclats ; foudre contre rempart = absorbée ; bourrasque contre projectile = renvoyé.

## Commandes

- **Souris** : premier clic pour capturer le pointeur ; clic gauche / clic droit / `E` : les trois attaques ; `R` : ultime
- **F** : parade ; **Maj** : esquive ; **Espace** : saut ; **ZQSD / WASD / flèches** : bouger
- **Tab** : verrouiller l'adversaire (toujours actif au doigt)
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
- `src/render/` : `arena/` (décor), `mage/` (corps, tenues, gestes), `fx/` (sorts, parade, `ultimates/`)
- `src/ui/` : commandes et interface

Le personnage vient de la Universal Animation Library de [Quaternius](https://quaternius.com/packs/universalanimationlibrary.html) ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) ; `character.glb` est le `fighter.glb` généré par la V1.
