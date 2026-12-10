# État du projet EduMind AI

Audit local sur la base du commit d3a360b. Le port 3100 était occupé par un processus Node déjà actif. Les vérifications ont utilisé des instances de test dédiées. Aucun fichier de la base utilisateur n'a été modifié.

| Domaine | État observé | Critère restant |
|---|---|---|
| Salles, examens et affectations | API et interface présentes. Conflits, capacité et affectation déterministe couverts côté API. | CRUD métier complet, import/export et parcours navigateur. |
| Revue | Alertes simulées et ML distinguées, revue humaine et contrôle d'identifiant. | Journal des décisions, commentaires et permissions. |
| SQLite | Initialisation atomique, migration conservatrice, rollback et concurrence. | Sauvegarde/restauration vérifiées avant livraison. |
| Vidéo et laboratoire | Vidéo locale, cadrage manuel, annotation et quatre modèles. | Flux autorisés, suivi temporaire et étude CPU/GPU évalués. |
| Évaluation OEP | Pilotes publiés, rapport local sur un sous-ensemble d'examens complets. | Vérifier les neuf vidéos et produire un rapport de test complet avec mesures événementielles. |
| Sécurité | Écoute locale. Accès applicatif sans authentification. | Vérifier sessions, RBAC, autorisations par ressource et protections HTTP. |
| Interface et CI | Interface locale existante. Pas de suite navigateur ni workflow CI repéré à l'audit. | Tester les parcours et automatiser les contrôles Windows/Linux. |

## Correctif SQLite

Les tests ciblés ont reproduit deux défauts du correctif local : une ancienne base vide était repeuplée et deux démarrages pouvaient provoquer un verrou SQLite. L'initialisation utilise désormais une transaction incluant le schéma et les données, avec un délai d'attente en cas de verrou. Seul un nouveau schéma reçoit les données de démonstration. Toute base préexistante est marquée sans ajout de salles ou d'étudiants, y compris lorsqu'elle est vide. En cas d'échec à l'insertion des étudiants, le test vérifie que le redémarrage peut effectuer l'initialisation complète.

Voir [la reprise](docs/HANDOFF.md) pour les vérifications et les modifications à préserver.

## Vérifications du lot SQLite

- 24 tests métier réussis, dont 8 tests d'initialisation et de migration.
- 2 tests du pipeline ML réussis.
- 8 contrôles d'intégration ML réussis, dont le rollback des écritures d'analyse et d'alertes.
- Commit SQLite local : fedf32d.

## Reproduction OEP

Sept AVI complets sont présents localement. L'essai reproduit les partitions historiques du sous-ensemble et évalue 950 images sur 31 min 38 s de vidéos de test. Le commit local 90315eb ajoute le rapport JSON, le graphique et les mesures d'événements, d'exposition négative et de latence. Les sujets 10 et 13 manquent au protocole à neuf participants. Le réglage d'hyperparamètres sur la validation et la vérification des conditions d'usage demeurent à réaliser.


Le benchmark sur les neuf AVI OEP complets a été exécuté. Les résultats et critères de reproduction figurent dans docs/oep-full-benchmark.md. La généralisation à d’autres salles et le benchmark des trois classes du laboratoire restent à évaluer.
