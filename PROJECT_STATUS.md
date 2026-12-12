# État du projet EduMind AI

Préparation d’un déploiement Vercel pour la démonstration académique avec backend Windows local, tunnel HTTPS et base dédiée. La vérification locale du mode proxy ne vaut pas recette d’un déploiement public.

Stabilisation Windows. Le profil ML contrôle l’import du moteur natif avant d’activer le laboratoire. Les événements CodeIntegrity 3033 et 3077 ont confirmé le blocage des deux extensions scikit-learn du venv neuf sur ce poste. L’assistant guidé prépare le premier compte et son MFA.

Le parcours d’invitation permet au super administrateur de créer un code pour un collaborateur et au destinataire de choisir son propre mot de passe. Voir le manuel pour le périmètre de l’installation locale.

Jalon 0.2.0 préparé le 11 décembre 2026. Voir [la matrice de finalisation](docs/finalisation-matrice.md), [la recette vidéo externe](docs/cv-objectron.md) et [le manuel](docs/manuel-utilisateur.md). La CI publiée sur 16c878e est verte sur Ubuntu et Windows.

La chaîne vidéo locale utilise NanoDet dans une file bornée et conserve les observations sans images. Chrome couvre la webcam synthétique, l’arrêt et une revue SQLite. Les requêtes HTTP réelles ont réussi sur CPU, CUDA et CPU de secours après masquage de CUDA.

Le 11 décembre, le catalogue matières a passé 43 tests API et le parcours Chrome de réservation et d’archivage. La migration préserve les anciens libellés et le journal enregistre les actions du catalogue.

Audit local sur la base du commit d3a360b. Le port 3100 était occupé par un processus Node déjà actif. Les vérifications ont utilisé des instances de test dédiées. Aucun fichier de la base utilisateur n'a été modifié.

| Domaine | État observé | Critère restant |
|---|---|---|
| Salles, examens et affectations | API et interface présentes. Conflits, capacité et affectation déterministe couverts côté API. | CRUD métier complet, import/export et parcours navigateur. |
| Revue | Alertes simulées et ML distinguées, revue humaine et contrôle d'identifiant. | Journal des décisions, commentaires et permissions. |
| SQLite | Initialisation atomique, migration conservatrice, rollback et concurrence. | Sauvegarde/restauration vérifiées avant livraison. |
| Vidéo et laboratoire | Vidéo locale, cadrage manuel, annotation et quatre modèles. | Flux autorisés, suivi temporaire et étude CPU/GPU évalués. |
| Évaluation OEP | Pilotes et évaluation sur neuf examens complets publiés. | Mesurer la généralisation et valider les trois classes du laboratoire. |
| Sécurité | Écoute locale, connexion et sessions SQLite, RBAC API, périmètre des examens pour les surveillants. | Audit métier, sauvegarde/restauration de la clé MFA et validation navigateur. |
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

## Audit du développement avancé

Base inspectée : 1947c10. Les 24 tests métier de référence ont été relancés avec succès. OEP : neuf enregistrements, 1 679 images de test sur 3 355,08 s. Le CNN retrouve 18 des 49 événements avec six fausses alertes. État Git initial : seul « import sqlite3 » était non suivi. Le fichier a été préservé.

| Domaine | Critères fermés et critères restant à vérifier |
|---|---|
| Fonctionnel | Réservations, capacité et affectations vérifiées côté API. CRUD étudiants, CSV, groupes et calendrier complet à réaliser. |
| Sécurité | Session locale, expiration, déconnexion, droits des cinq rôles, contrôle des examens affectés. MFA, récupération opérateur et révocation ajoutés. Audit métier et validation navigateur restent ouverts. |
| Qualité | Suites métier, SQLite et ML. Couverture, navigateur, restauration et CI multiplateforme restent ouverts. |
| ML | Benchmark OEP complet et rapport reproductible. Généralisation, calibration, trois classes et mesures GPU restent ouvertes. |
| Interface | Connexion locale et écrans historiques. Administration web, contrôle d'accessibilité, responsive et validation navigateur restent ouverts. |
| Documentation | README, UML, état et matrice d'accès. Guides complets et scénario jury restent ouverts. |
| Démonstration | Installation historique, vidéo locale et revue humaine disponibles. Recette complète d'une installation neuve reste ouverte. |
| Production | Aucun déploiement réseau. MFA, HTTPS, procédures de restauration, validation scientifique et conformité restent à vérifier. |

Chaque domaine ci-dessus est suivi par critères vérifiés plutôt que par un pourcentage d'effort estimé.

### Indicateurs mesurables du lot de reprise

Barème local : chaque critère ci-dessous pèse un point dans son domaine. Le total par domaine est la somme des points vérifiés divisée par son nombre de critères. Le barème porte sur les critères listés et ne mesure ni la couverture de code ni l'effort total de la mission.

| Indicateur | Vérifiés | Restants | Score |
|---|---|---|---:|
| Fonctionnel | conflits horaires, capacité, affectation, revue API | CRUD étudiants, CSV, calendrier complet | 4/7 |
| Sécurité | session et expiration, déconnexion, matrice RBAC et affectation, MFA, récupération, révocation administrative | audit métier | 6/7 |
| Qualité | tests métier, migrations SQLite et rollback | couverture, restauration, tests navigateur, CI Windows/Linux | 2/6 |
| Machine Learning | séparation par participant, quatre modèles, faux positifs par heure | calibration, validation trois classes, mesures GPU et généralisation | 3/6 |
| Interface | écrans salles, affectations, revue présents dans le code | parcours de connexion vérifié en navigateur, accessibilité, administration web, responsive vérifié | 3/7 |
| Documentation | README, UML, rapport OEP, matrice des droits, reprise | guides utilisateur et administrateur, manuel de sauvegarde, scénario jury | 5/8 |
| Démonstration | API métier et ML testées sur données isolées | recette navigateur intégrale, scénario jury, installation neuve validée | 1/4 |
| Production | service limité à la boucle locale, MFA administrateur | déploiement HTTPS, procédure de sauvegarde validée, validation externe | 2/5 |

Vérification après intégration : 26 tests métier, 2 tests Node d'authentification, 2 tests du pipeline ML et 8 contrôles HTTP/ML réussis. Une régression 404/403 détectée par les tests a été corrigée et la suite a été relancée. Écran non vérifié dans un navigateur.


### Renforcement des comptes privilégiés

Le socle d'authentification 7e7947f est publié. Le lot suivant ajoute le MFA TOTP des administrateurs, la protection des secrets par clé locale, l'anti-rejeu transactionnel et le rejet des anciens cookies administrateur. L'opérateur local peut remplacer un mot de passe ou un enrôlement MFA. Le changement révoque les sessions. L'usager peut fermer ses propres sessions et le super administrateur celles d'un autre compte.

Vérifications de ce lot : quatre tests unitaires d'authentification et 29 tests métier réussis. Aucune action menée sur les comptes de la base utilisateur. L'audit métier exhaustif, la validation navigateur et la recette de sauvegarde/restauration restent à faire.

Régression ML après MFA : 2 tests de pipeline et 8 contrôles d'intégration HTTP/ML réussis, authentification effectuée avec un compte temporaire inscrit au MFA.

### Recette de sauvegarde/restauration et du MFA

Publication confirmée pour dfb2639. Le test Playwright sur Chrome a détecté que le menu remplaçait les gestionnaires de déconnexion et de révocation. Le sélecteur a été limité aux boutons de navigation, puis tout le parcours MFA a réussi sur une instance temporaire.

Le test SQLite a réussi avec un instantané en ligne, contrôle d'intégrité, restauration des salles/examens/affectations, et restauration séparée de la clé. Il vérifie les refus d'une mauvaise clé, d'un cookie de la sauvegarde et d'un code utilisé, puis accepte une nouvelle connexion. Le test supprime les sessions de la copie restaurée avant mise en ligne. La base utilisateur et sa clé n'ont pas servi aux essais.

Indicateurs concernés : qualité 4/6 après validation du test navigateur MFA et de la restauration, interface 4/7 après connexion et déconnexion dans Chrome, production 3/5 après recette de restauration isolée. La recette navigateur de tous les modules métier reste ouverte.

Régression finale : 30 tests Python et 4 tests Node réussis, ainsi que le scénario automatisé Chrome.

### Journal des opérations métier

a367b07 est publié sur main. Le lot suivant ajoute un journal SQLite pour huit actions courantes, une lecture paginée réservée à l'administration et à l'audit, et des écritures atomiques avec les objets métier. Les tests ciblés vérifient l'attribution, les permissions, le rollback et la présence du journal après restauration.

Critère clôturé pour les mutations métier SQLite actuellement disponibles. Restent la politique de rétention, l'archivage et les futurs modules métier. La consultation de ce lot se fait par API.

Validation finale du journal : 33 tests Python, 4 tests Node et 9 contrôles HTTP/ML réussis. Les analyses réussies produisent chacune une entrée et le rollback ML laisse les compteurs SQLite et le journal inchangés.

### Rétention du journal métier

47f8c46 est publié sur main. Le lot local ajoute une fenêtre active de 90 jours, des lots AES-256-GCM à clé séparée, une purge explicite après vérification et un inventaire des échéances à 365 jours. Aucun traitement périodique et aucune suppression de fichier ne sont activés. Validation : 4 tests de rétention, 4 tests Node d'authentification et 33 tests Python réussis. Les dates de conservation et la garde des clés restent à valider institutionnellement avant utilisation réelle.

### Audit avancé et cycle de vie des comptes

Référence locale 0ae2fb2. Les 33 tests métier et 8 tests Node de départ ont réussi. Le lot ajoute gestion des rôles et de l'état des comptes, changement du mot de passe et révocation transactionnelle, ainsi que le budget de connexion persistant. Détails, couverture mesurée et limites : docs/security-validation.md. L'interface d'administration, le durcissement des erreurs et les contrôles de déploiement restent ouverts.

Vérification du lot : 37 tests Python, 9 tests Node et le parcours Chrome réussis. Couverture V8 mesurée sur les modules des tests unitaires : 81,06 % des lignes et 67,63 % des branches.

## Durcissement HTTP, ML, HTTPS et NTFS

Les commits 0ae2fb2, 54cec63 et 85ada99 sont sur main distant. Le lot local ajoute le traitement des erreurs internes avec identifiant, des quotas SQLite et des plafonds de travail ML, HTTPS en boucle locale et un contrôle des ACL Windows. Les commandes de configuration et les limites figurent dans docs/security.md.

Vérifications sur données temporaires ou synthétiques : 12 tests Node, 38 tests Python, 11 contrôles HTTP/ML, 2 tests du pipeline et 3 contrôles ACL Windows. Le test HTTPS fait confiance à un certificat généré pour le scénario. Les permissions des fichiers de déploiement restent à vérifier dans leur environnement cible.

## Administration des comptes

Le durcissement HTTP, ML, TLS et NTFS (01fcf69) est publié sur main. Le nouveau lot ajoute la rubrique **Administration des comptes** réservée au super administrateur. La liste signale l'état MFA. La création, la modification de rôle ou d'état et la révocation utilisent l'API existante.

La recette Chrome utilise une base temporaire. Elle couvre la création, le refus d'accès d'un surveillant, la révocation, le changement de rôle, la désactivation, la réactivation, le refus de modifier le dernier super administrateur et la pagination sur un écran de 390 px. Les 12 tests Node et les 38 tests Python passent également.

## Consultation du journal d’audit

L’administration des comptes (e3ab590) est publiée sur main. La rubrique **Journal d’audit** permet aux super administrateurs, administrateurs et auditeurs de consulter le journal métier actif, en lecture seule. Elle affiche le rôle historique, les références de ressources et les détails disponibles, avec pagination et actualisation.

La recette Chrome couvre le journal vide, la lecture après création, la décision de revue, la pagination pendant de nouvelles opérations, l’écran de 390 px, l’accès de l’auditeur et le refus du surveillant. Le test utilise une base temporaire. Les 12 tests Node et les 38 tests Python passent également.

## Export de présence adapté du ZIP

L’export de présence de l’archive edumind-ai.zip a été adapté au schéma et à l’interface d’ExamWatch. Le bouton de téléchargement dans **Étudiants & places** produit un CSV par examen, trié par place. L’export utilise les noms et prénoms présents dans SQLite. La colonne Présence est laissée vide pour le pointage.

Le test HTTP vérifie le format, le tri, les caractères spéciaux, le cas sans affectation et les droits par rôle et par examen. Le scénario Chrome vérifie le téléchargement depuis la page métier sur une instance temporaire.

## Registre des étudiants et inscriptions par examen

Les commits 38c0efd et 8734e88 sont publiés sur main. Le lot suivant adapte la séparation entre fiche étudiante, inscription et place du ZIP à ExamWatch. La liste explicite appartient à un examen et peut être vide. Les réservations existantes sans liste poursuivent le fonctionnement historique. Une nouvelle réservation web démarre avec une liste vide.

Le registre permet de créer, modifier et supprimer une fiche libre. Les mutations sont auditées par identifiant. Les listes empêchent les doublons, les inscriptions explicites sur deux créneaux qui se chevauchent et le dépassement de la capacité. L’affectation vérifie aussi les conflits pour le mode Tous les étudiants. Une désinscription retire sa place dans la même transaction. Le plan et l’export CSV utilisent les places des inscrits.

Validation du lot : 41 tests Python, 12 tests Node, 11 contrôles HTTP/ML et 2 tests du pipeline réussis. Chrome vérifie la gestion des fiches, l’inscription, le blocage de la suppression d’une fiche liée, la désinscription, l’affectation, le téléchargement du CSV et l’affichage à 390 px.

## Import CSV et intégration continue

4b37780 est publié sur main. Le lot suivant ajoute l’import UTF-8 dans **Étudiants et inscriptions**, avec contrôle des colonnes, import intégral ou annulé et protection contre le réimport d’un lot identique. Le journal enregistre un identifiant de lot, sans les noms.

Le workflow GitHub Actions couvre Ubuntu et Windows, avec tests Node, API, HTTPS, apprentissage et prédiction, tests navigateur et vérification des ACL sous Windows. La syntaxe a été validée par actionlint. Le lot reste local. Une première exécution hébergée sera possible après publication.

## Première exécution GitHub Actions

e577c62 est publié sur main. L’exécution 48779310245 a réussi sur Ubuntu 24.04. Sous Windows Server 2022, toutes les suites applicatives et navigateur ont réussi. L’étape ACL a produit les trois résultats attendus mais a transmis le code 1 du dernier cas négatif à GitHub Actions. Le correctif local fixe explicitement le code 0 après la recette complète. La seconde exécution hébergée nécessite sa publication.

## CI hébergée et finalisation métier

e577c62 et le correctif 4a38449 sont publiés sur main. L’[exécution GitHub Actions 48841950827](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48841950827) a réussi sur Ubuntu 24.04 et Windows Server 2022.

Le lot local ajoute matricule unique, groupe, promotion, filtres et pagination, archivage et restauration, avec préservation des inscriptions et des places. Les imports partiellement similaires utilisent le matricule pour éviter les doublons. Le calendrier couvre trois périodes, l’édition de l’examen programmé, ses transitions, la place manuelle et les conflits d’étudiants et de surveillants. Le tableau de bord affiche les données de l’API selon le rôle, avec thème persistant.

Les 50 tests Python métier et sécurité, les 12 tests Node et la recette Chrome incluant les nouveaux parcours ont réussi sur des bases et comptes fictifs. Les matières restent des libellés par examen. La prochaine étape métier est un catalogue indépendant si ce référentiel doit être administré séparément.

## Dépendance Pillow

Le minimum Pillow est 13.0.0 après vérification des avis OSV. Les 11 contrôles HTTP/ML et les 2 tests du pipeline passent avec Pillow 13 isolé. Le programme Python installé sur la machine conserve son environnement de travail historique.

## Pilote Computer Vision et GPU

NanoDet est disponible en CLI local, avec modèle vérifié par SHA-256, bornes de vidéo, suivi anonyme et rapport transférable à la visionneuse web. La recette Chrome vérifie le décodage du WebM synthétique et la superposition d’une zone. La CI ordinaire exécute les tests synthétiques sans poids ni GPU.

ONNX Runtime GPU fonctionne dans le venv autorisé. Le profil de 60 inférences de référence mesure 14,14 ms de médiane CPU et 7,33 ms CUDA, avec des sorties concordantes. La VRAM globale revient au niveau initial après le processus. [Mesures et conditions](docs/gpu-environment.md) · [Exigences, preuves et travaux restants](docs/finalisation-matrice.md)

### Tests et couverture

54 tests Python, 12 tests Node, 11 contrôles HTTP/ML, 2 tests du pipeline et le parcours Chrome complet réussissent localement. La mesure Node sur les modules des tests unitaires donne 79,78 % des lignes et 69,51 % des branches. La mesure combinée des lignes et branches des quatre modules Python CV/ML chargés par les tests ciblés donne 71 %. Ces mesures ne couvrent pas l’application entière.

Une archive Windows avec installateur PowerShell est produite à partir de Git. La première recette a démarré une version extraite avec un dossier SQLite temporaire externe. Le [guide Windows](docs/windows-installation.md) décrit le démarrage, le premier compte, la restauration et le rollback.

La vérification depuis une installation neuve a conduit à séparer la lecture des métadonnées ML des bibliothèques d’entraînement. Le premier état du laboratoire fonctionne avec la bibliothèque standard de Python, même lorsqu’aucun modèle n’est prêt.

Guide de soutenance — Les fichiers docs/EduMind-AI-Guide.pdf et .docx présentent le parcours local, NanoDet et les quatre modèles du benchmark OEP. Les liens figurent dans le README. Aucun changement des résultats expérimentaux.
