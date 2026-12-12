# Reprise du développement

Le guide Vercel décrit le profil HTTPS à origines explicites et la préparation des fichiers statiques. L’API demeure en boucle locale. Il faut un domaine Vercel et un tunnel HTTPS connecté avant la recette distante.

Le profil Windows ML utilise le contrôle d’import de ml/check_runtime.py après pip check. Le blocage local de scikit-learn 1.10.0 est documenté dans windows-installation.md. Le profil métier et l’assistant de premier compte restent utilisables sans le laboratoire.

Les invitations sont émises par un super administrateur présent dans l’installation. Les codes, associés à un identifiant et à un rôle non privilégié, expirent après 24 heures. La base conserve leur empreinte et l’activation crée le compte dans la transaction qui consomme le code. Les tests unitaires et Chrome couvrent l’émission, l’activation et le contrôle du rôle.

Dernière CI publiée validée sur `16c878e`, exécution 48848364624. Les lots suivants restent locaux en attente d’autorisation distincte. Les clips Objectron sont locaux et ignorés. Le banc vérifie leur SHA-256 et les conditions de reproductibilité figurent dans cv-objectron.md.

La nouvelle page Analyse vidéo locale fonctionne avec `EXAMWATCH_CV_PYTHON`, `EXAMWATCH_CV_MODEL`, `EXAMWATCH_CV_RUNTIME` et `EXAMWATCH_CV_DEVICE`. Tests ordinaires sans poids. Recette HTTP optionnelle avec les poids épinglés et la sonde CUDA locale.

Le catalogue SQLite expose les matières actives aux formulaires et conserve le libellé historique de chaque examen. Le test HTTP couvre migration, association et archivage côté serveur. Le test Chrome couvre la gestion et la réservation.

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


## Lot MFA et récupération

Le commit 7e7947f est sur main distant. Le lot suivant ajoute mfa.js, les procédures hors ligne d'auth-admin.js, le contrôle admin dans auth.js, le formulaire OTP et l'endpoint de révocation. Le guide docs/security.md décrit le reprovisionnement des administrateurs existants et la protection de la clé locale. Les 29 tests métier et 4 tests unitaires d'authentification passent. Le navigateur et la restauration de la clé n'ont pas été validés.

Prochaine action : auditer le journal de mutations métier et ajouter une recette de restauration de SQLite et de la clé MFA dans un répertoire temporaire. Pour préparer un essai de connexion sur une instance neuve, provisionner puis inscrire un compte de test via auth-admin.js sur un EXAMWATCH_DATA_DIR isolé. Le nouveau lot reste local jusqu'à autorisation de publication.

Régression ML terminée : 2 tests de pipeline et 8 contrôles d'intégration réussis. Commandes de vérification : node --test tests/auth.test.js ; Python unittest discover -s tests ; ml/test_api.py ; ml/test_pipeline.py avec OpenCV.

## Recette de sécurité

dfb2639 est publié. Le lot local suivant corrige la collision des gestionnaires du menu dans public/app.js et ajoute tests/browser_mfa.cjs et tests/test_backup_restore.py. Le scénario Chrome et le scénario SQLite/clé MFA ont réussi sur bases temporaires. Le guide docs/security.md décrit les commandes, l'invalidation des sessions au moment de la restauration et la protection séparée de la clé.

Prochaine action : étendre l'audit des mutations métier, la recette navigateur des examens et la CI, puis préparer un lot dédié. La publication du lot de recette reste soumise à autorisation.

## Journal d’audit métier

a367b07 est publié sur main. Le lot local suivant ajoute business-audit.js et intègre la journalisation dans server.js et le RBAC dans auth.js. L'API GET /api/audit et les règles d'atomicité figurent dans docs/security.md. Les tests sont dans tests/test_business_api.py, tests/test_backup_restore.py et ml/test_api.py. Les suites utilisent des bases temporaires et les archives de test sont isolées. La publication de ce lot nécessite une autorisation distincte.

Prochaine action : convenir de la rétention et de l'archivage, puis couvrir les mutations des futurs modules étudiants et examens lorsque leurs routes seront ajoutées.

Régression vérifiée : 33 tests Python, 4 tests Node, 9 contrôles HTTP/ML. Commit local du lot : « feat(audit): log business mutations atomically ». L'interface d'audit reste à prévoir si une consultation hors API est souhaitée.

## Rétention et archivage du journal

47f8c46 est publié sur main. Le lot local ajoute audit-retention.js, audit-maintenance.js, un registre SQLite et la conservation de la séquence d'identifiants après purge. La CLI distingue plan, archive, verify, inspect, purge confirmée et expired. Procédure et garanties dans docs/security.md.

Tests : node --test tests/audit-retention.test.js tests/auth.test.js (8 réussis) et Python unittest discover -s tests (33 réussis). Tests exclusivement sur données fictives. Prochaine action : valider la politique avec le responsable des données avant toute exécution sur une base utilisateur. La publication de ce lot reste à autoriser.

## Audit avancé et comptes

Lot local sur 0ae2fb2 : auth.js, server.js, login-limiter.js et tests associés. L'API permet de lister les comptes et changer leur rôle ou leur état. Chaque changement effectif invalide leurs sessions. Le changement du mot de passe vérifie l'ancien secret et conserve le MFA. Les nouvelles routes sont réservées aux rôles appropriés. La matrice et la mesure Node V8 sont dans docs/security-validation.md.

Prochaine action : normaliser les erreurs internes sans masquer les régressions, ajouter les limites ML et vérifier HTTPS/ACL, puis réaliser l'interface d'administration. La publication distante reste soumise à autorisation.

Régression finale du lot 54cec63 : les 9 contrôles HTTP/ML et les 2 tests du pipeline ML ont réussi sur des données synthétiques isolées. Le lot et celui de rétention 0ae2fb2 sont locaux en attente d'autorisation de publication.

## Durcissement HTTP, ML, HTTPS et NTFS

Les commits 0ae2fb2, 54cec63 et 85ada99 ont été publiés ensemble. HEAD distant vérifié à 85ada99ed087babcc1941a9e9f26994a77d6fed9. Le lot suivant ajoute http-errors.js, ml-policy.js, le démarrage HTTPS et le contrôle check-windows-acl.ps1. Le guide security.md décrit les limites, les variables TLS et le contrôle en lecture des ACL.

Recette Windows : 12 tests Node, 38 tests Python dont HTTPS, 11 contrôles HTTP/ML dont le quota, 2 tests pipeline et 3 contrôles ACL. Les tests ont utilisé des bases et certificats temporaires et des images synthétiques. La publication de ce lot nécessite une autorisation. Vérifier les ACL des répertoires et des fichiers sensibles avec l'identité utilisée lors de l'installation cible.

## Administration des comptes

01fcf69 est publié sur main et vérifié sur GitHub. Le lot local ajoute public/accounts-ui.js et tests/browser_accounts.cjs, appelé par la recette Chrome MFA. Charger le module d'administration uniquement pour le super administrateur. La validation des rôles et la révocation restent côté serveur. Le premier compte et l'enrôlement MFA continuent d'utiliser auth-admin.js.

Recette Chrome sur base temporaire et comptes fictifs. Vérifier la navigation des rôles, l'ouverture des dialogues au clavier, les mutations et la pagination. Commande et configuration dans docs/security.md. La publication du nouveau lot nécessite une autorisation.

## Consultation du journal d’audit

e3ab590 est publié sur main. Le lot suivant ajoute public/audit-ui.js et tests/browser_audit.cjs, appelé par la recette Chrome MFA. L’interface utilise GET /api/audit et le curseur next_before. Les comptes super administrateur, administrateur et auditeur y ont accès. Les entrées affichées proviennent du journal métier actif. Consulter docs/security.md pour l’utilisation.

Recette Chrome locale réussie sur données temporaires. Le lot reste en attente d’autorisation de publication.

## Export de la liste de présence

Le routeur d’affectation du projet FastAPI dans edumind-ai.zip sert de référence fonctionnelle. ExamWatch implémente l’adaptation par GET /api/attendance.csv?session_id=… et via le lien de l’écran des places. Les rôles de gestion ont accès à cette route. Pour un surveillant, le serveur vérifie l’affectation à l’examen avant de lire les noms. La réponse inclut Cache-Control: no-store.

Les tests test_business_api.py et browser_audit.cjs couvrent l’export sur données fictives. L’archive reste une application distincte. La publication du lot nécessite une autorisation.

## Registre étudiants et inscriptions

8734e88 est le dernier commit publié. Le lot local ajoute student-registry.js et public/students-ui.js. La présence d’une ligne exam_registration_lists signifie que l’examen utilise une liste explicite, y compris si exam_registrations ne contient aucun étudiant. L’absence de ligne conserve l’affectation historique de tous les étudiants du registre. Les réservations de l’interface demandent une liste explicite. L’ancienne API reste compatible si le paramètre registration_mode est omis.

La journalisation et les mutations sont transactionnelles. Les noms restent dans SQLite et ne sont pas écrits dans l’audit métier. Les tests métier et Chrome utilisent des données fictives. La publication du lot local nécessite une autorisation.

## Import CSV et intégration continue

4b37780 est publié sur main. L’import POST /api/students/import est réservé aux rôles de gestion. Il utilise les en-têtes Prénom et Nom, avec validation des noms en amont de l’écriture. L’empreinte du contenu normalisé identifie une répétition. Le lot, les fiches, l’empreinte et l’entrée d’audit sont persistés dans la même transaction. La recette Chrome couvre le rejet, l’import et le réimport.

Le workflow .github/workflows/ci.yml et package-lock.json rendent les commandes de recette disponibles à partir d’une installation propre. Le workflow vérifie la présence d’OpenSSL pour éviter que la recette HTTPS soit ignorée. Restent la publication du lot et la vérification de la première exécution GitHub Actions.

## Correctif du code de sortie ACL

La [première CI hébergée](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48779310245) a validé Ubuntu. Le [journal Windows](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48779310245/job/149963243292) indique trois contrôles ACL réussis, suivis d’un code 1. GitHub Actions propageait le dernier code du sous-processus, attendu pour le fichier absent. Le script retourne désormais 0 une fois tous les contrôles et le nettoyage terminés. Une assertion ratée garde un échec réel.

## Registre, calendrier et tableau de bord

4a38449 est publié et les deux jobs de l’[exécution GitHub Actions 48841950827](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48841950827) sont verts. Les résultats locaux du lot métier ne sont pas des résultats hébergés de ce commit.

Le registre ajoute quatre colonnes SQLite de façon compatible et conserve l’historique pendant l’archivage. Le calendrier ajoute un état à sessions avec programmé comme valeur de migration. Les mutations terminales et les conflits sont contrôlés côté serveur, dans la même transaction que leur audit. Les examens annulés gardent leurs liens et libèrent leurs réservations. Le tableau de bord consomme l’état filtré par rôle et l’état ML uniquement pour les rôles autorisés.

Recettes locales dans tests/test_student_registry.py, tests/test_business_api.py, tests/browser_students.cjs et tests/browser_exams.cjs. Le scénario navigateur vérifie aussi le tableau de bord et le thème à 390 px.

## Mise à jour isolée des dépendances d’images

Installer les exigences depuis ml/requirements.txt dans le venv de l’application. Pillow 13.0.0 a été validé dans work/pillow-13 via PYTHONPATH, sans modification du Python courant. Le dossier temporaire n’est pas nécessaire aux installations neuves.

## Vision expérimentale et profil matériel

Exécuter cv_video.py avec l’artefact NanoDet vérifié et une vidéo autorisée. Importer ensuite le JSON et la vidéo dans Observations vidéo. Aucun média n’est envoyé au serveur. Le profil GPU optionnel est isolé de l’environnement de travail et la sonde cv_runtime_probe.py vérifie la présence de nœuds exécutés sur CUDA avant d’annoncer une mesure GPU.

Les étapes, limites et preuves figurent dans cv-pilot.md, gpu-environment.md et finalisation-matrice.md. Le corpus de validation externe, les flux caméra et l’orchestration de tâches partagée restent à réaliser.

La route GET /api/ml/status lance ml/lab_status.py sans site-packages. L’annotation, l’entraînement et la prédiction continuent d’utiliser ml/engine.py. Le contrat de métadonnées est partagé et vérifié dans tests/test_lab_status.py.

Guide de soutenance — Les fichiers docs/EduMind-AI-Guide.pdf et .docx présentent le parcours local, NanoDet et les quatre modèles du benchmark OEP. Les liens figurent dans le README. Aucun changement des résultats expérimentaux.
