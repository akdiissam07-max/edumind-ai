# Matrice de finalisation · 11 décembre 2026

Chaque critère vaut un point dans son périmètre. Les pourcentages mesurent l’état de cette liste de vérification, avec des dénominateurs différents. Ils n’expriment aucune probabilité de détection.

| Périmètre | Critères vérifiés | Critères ouverts | Score |
|---|---|---|---:|
| Fonctionnel | Salles et calendrier. Registre, inscriptions, places et CSV. Catalogue, historique et audit. Connexion, MFA et rôles. Capture/analyse, file et repli. Persistance et revue par examen. | — | 6/6 · 100 % |
| Académique | Rapport OEP et quatre modèles. Schémas et scénario fictif. Essai externe reproductible sur deux classes. | Enrichir le corpus vidéo avec les trois autres classes et plusieurs scènes par classe. | 3/4 · 75 % |
| Pilote | Installation locale guidée. Recette SQLite, backup, restauration et ACL. Chaîne CPU/CUDA/repli et séparation des permissions. | Recette sur webcam physique en conditions représentatives. Corpus d’examen autorisé et seuils de qualité par classe. | 3/5 · 60 % |
| Production | Socle local MFA, audit et cloisonnement des examens. | Approbation institutionnelle pour les données. Validation prolongée et exploitation. Gestion du cycle de conservation des observations CV. Audit indépendant et distribution signée. | 1/5 · 20 % |

- [CI des cinq commits déjà publiés](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48848364624) verte sur Windows Server 2022 et Ubuntu 24.04.
- Recette locale du code 0.2.0. 61 tests Python, 18 tests Node, 11 contrôles HTTP du laboratoire et deux tests du pipeline. Playwright couvre les parcours métier, MFA, audit, catalogue, arrêt de la webcam synthétique et revue. Trois contrôles ACL et validation statique du workflow.
- Tests Node ciblés instrumentés. 83,15 % des lignes et 77,92 % des branches pour les modules chargés. Couverture Python vision instrumentée. 53 % en combinant instructions et branches sur les trois modules chargés. Ces taux excluent le serveur Node lancé en sous-processus, le frontend et les workers Python lancés en sous-processus. Les parcours HTTP, navigateur et GPU complètent cette instrumentation.
- [Rapport Objectron](cv-objectron.md) · [Rapport OEP](oep-full-benchmark.md) · [Manuel Windows](manuel-utilisateur.md) · [Soutenance](soutenance.md)
