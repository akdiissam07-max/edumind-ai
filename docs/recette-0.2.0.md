# EduMind AI 0.2.0 · Rapport du 11 décembre 2026

La version de démonstration académique est publiée à partir du commit `cad643c`. La livraison comprend les trois lots catalogue, analyse vidéo et distribution. GitHub Actions 48852031174 a réussi sur Ubuntu 24.04 et Windows Server 2022. [Dépôt GitHub](https://github.com/akdiissam07-max/edumind-ai/tree/cad643c) · [Intégration continue](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48852031174)

## Fonctionnalités

- Catalogue des matières avec archivage, lien vers les examens et libellés historiques. Gestion des salles, inscriptions, affectations, calendrier et export de présence.
- Webcam autorisée et fichiers locaux, traitement par lots, annulation, repli CPU et boîtes sur la dernière image analysée.
- Stockage des observations et de la revue par examen. Le commentaire de revue reste dans le dossier de l’observation. Le journal d’audit conserve l’action, la ressource et l’auteur.
- KNN, SVM, CART et CNN restent disponibles dans le laboratoire. NanoDet fournit séparément des observations d’objets à examiner.

## Recette et distribution

- 61 tests Python et 18 tests Node ont réussi localement. Le laboratoire a passé 11 contrôles HTTP et deux tests de pipeline dans l’environnement déjà installé. Le parcours Playwright couvre le catalogue, le MFA, les affectations, l’audit, la webcam synthétique et la revue. Trois contrôles ACL ont réussi.
- L’installation métier a réussi à partir du ZIP extrait dans un dossier vierge. La recette a vérifié la création du compte, le MFA obligatoire, le démarrage, la base externe, le catalogue et une réservation.
- Dans un nouvel environnement Python issu de l’archive, le contrôle d’applications Windows bloque une DLL de scikit-learn à l’import. Sur ce poste, la recette du laboratoire en installation neuve reste ouverte.
- Couverture des suites instrumentées. Node, 83,15 % des lignes et 77,92 % des branches dans les modules chargés. Python vision, 53 % combinant instructions et branches. Le serveur Node lancé séparément, le frontend et les workers Python en sous-processus sont vérifiés par tests d’intégration hors de ces taux.

## Résultats scientifiques

Objectron, deux vidéos de test autorisées et annotées pour livre et ordinateur portable. Sur 407 images décodées, 42 échantillons ont été évalués. CPU et CUDA donnent 7 vrais positifs, 35 faux négatifs et 0 faux positif, soit 16,7 % de rappel. La latence médiane CPU/CUDA est de 25,06/19,43 ms sur le livre et 45,19/22,31 ms sur le portable. Le débit, le temps CPU et les limites d’interprétation sont détaillés dans le rapport scientifique. L’absence de faux positif sur ces deux clips ne permet pas d’estimer les fausses alertes par heure en salle. [Protocole et résultats](https://github.com/akdiissam07-max/edumind-ai/blob/cad643c/docs/cv-objectron.md)

## Avancement par liste de critères

| Périmètre | Score |
|---|---:|
| Fonctionnel | 6/6 · 100 % |
| Académique | 3/4 · 75 % |
| Pilote | 3/5 · 60 % |
| Production | 1/5 · 20 % |

Les prochaines preuves concernent une webcam physique en conditions représentatives et un corpus d’examens annoté et autorisé. [Matrice détaillée](https://github.com/akdiissam07-max/edumind-ai/blob/cad643c/docs/finalisation-matrice.md)

Archive `ExamWatch-Windows-0.2.0.zip`. SHA-256 `5d147781accc8b8bddf780e78c10c9751c027733068e7e17968a646be2793387`.
