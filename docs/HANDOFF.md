# Reprise du développement

Le projet demeure dans le dossier historique ExamWatch. Le commit SQLite doit contenir exclusivement server.js et tests/test_business_api.py. La documentation de reprise est un lot séparé.

Les modifications locales du benchmark dans ml/benchmark_oep.py, docs/oep-full-benchmark.md et docs/oep-full-subset-results.json sont à préserver. Le fichier non suivi nommé import sqlite3 est laissé intact et hors des commits.

## Ordre de travail et critères

1. SQLite : toutes les suites pertinentes passent sur bases temporaires. Le correctif est isolé du benchmark.
2. OEP : inventorier les AVI locaux, vérifier l'intégrité et les partitions avant entraînement. Publier uniquement les résultats exécutés, avec métriques d'images, d'événements, de durée et de latence. Autorisation requise avant un gros téléchargement ou une publication distante selon la mission.
3. Vision et gestion d'examens : tester la détection sur des sources autorisées et couvrir les règles métier de création, modification, recherche, affectation et export.
4. Authentification et revue humaine : tester positivement et négativement chaque rôle et chaque accès par ressource. Vérifier la traçabilité et la rétention.
5. Interface et livraison : valider connexion, salles, examens, vidéo et revue dans le navigateur. Obtenir la réussite de l'intégration continue et documenter installation, sauvegarde, restauration et scénario de démonstration.

Prochaine action : inventorier les vidéos complètes déjà présentes, vérifier le rapport de sous-ensemble et reprendre le benchmark sans modifier les partitions au vu des résultats de test.

Le correctif SQLite est validé et commité (fedf32d). Audit et règles : f791fa3. Le benchmark du sous-ensemble a été reproduit et enrichi (90315eb). Prochaine action après autorisation : récupérer les AVI complets des sujets 10 et 13, vérifier leur intégrité et lancer le protocole à neuf sujets. Les commits sont locaux en attente d'autorisation de publication.


Le benchmark sur les neuf AVI OEP complets a été exécuté. Les résultats et critères de reproduction figurent dans docs/oep-full-benchmark.md. La généralisation à d’autres salles et le benchmark des trois classes du laboratoire restent à évaluer.

## Développement avancé — authentification locale

Le serveur maintient son écoute sur 127.0.0.1. Fichiers principaux : auth.js, auth-admin.js, server.js, public/auth-ui.js et tests/auth*. Le premier compte se provisionne hors ligne. Les clients de tests métier et ML passent par la même connexion que le navigateur. Le dépôt contient un guide de connexion avec matrice de permissions dans docs/security.md.

Prochaine action : partir des nouveaux tests de sessions, définir les critères de révocation administrative et de récupération de compte avec MFA, puis ajouter leurs tests avant leur intégration. Toutes les vérifications doivent conserver la base utilisateur intacte. La publication distante de ce lot nécessite une autorisation distincte.

Tests exécutés : node --test tests/auth.test.js ; Python unittest discover -s tests ; ml/test_api.py ; ml/test_pipeline.py. Résultats : 2 Node, 26 métier, 8 contrôles d'intégration et 2 pipeline réussis. Tests sur SQLite isolée et données synthétiques. Lot local : « feat(auth): protect local API with sessions and scoped roles ». Le fichier non suivi import sqlite3 reste intact.
