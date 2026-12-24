# Power Combat

Jeu de combat 1v1 en 3D low poly, jouable dans le navigateur. Chaque version du projet vit dans son propre dossier.

## Versions

- **[V1](V1/)** : prototype jouable (Three.js + TypeScript + Vite) avec menu, combat IA contre IA et galerie d'animations. C'est la version déployée sur https://tercommit.github.io/power-combat/. Voir son [README](V1/README.md) et ses [spécifications](V1/docs/SPECS.md).
- **[V2](V2/)** : nouveau jeu, « Invocateur » (nom provisoire). Un mage invoque des armes élémentaires et lance des sorts sur des mannequins. Une fois sur `main`, déployé sur https://tercommit.github.io/power-combat/V2/. Voir son [README](V2/README.md).

Le déploiement GitHub Pages (`.github/workflows/deploy.yml`) construit `V1/` à la racine du site et `V2/` sous `/V2/`.
