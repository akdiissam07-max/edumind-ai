# ExamWatch

Le [benchmark OEP](docs/oep-benchmark.md) compare les quatre modèles sur des extraits webcam filmés. Il complète les tests synthétiques du laboratoire.

Prototype local de surveillance d’examens et gestion des salles. Interface française, Node.js 24+ et SQLite intégré. Le laboratoire ML utilise Python 3.12, NumPy, scikit-learn et Pillow.

## Lancement

`npm start` puis http://localhost:3100. Le serveur écoute uniquement sur la machine locale. Les données persistent dans `data/examwatch.sqlite`, exclu de Git.

Pour le ML : `python -m venv .venv`, puis `.venv\Scripts\python -m pip install -r ml/requirements.txt`. Un autre interpréteur peut être sélectionné par la variable `EXAMWATCH_PYTHON`. Sur cette machine, un interpréteur existant compatible est indiqué dans `data/runtime.json` (configuration locale ignorée par Git). Aucun changement des protections Windows n’est nécessaire. La bibliothèque scikit-learn 1.10 téléchargée a été bloquée par le contrôle d’application Windows ; les tests ont utilisé la version 1.5.2 déjà installée dans Orange.

Si le port est occupé : `./start.ps1 -Port 3102`. L’instance de développement ML de cette livraison écoute sur http://localhost:3102.

## Parcours disponible

1. Créer une salle (30 places minimum pour les 28 étudiants fictifs).
2. Réserver un examen avec début et fin. Les chevauchements dans une même salle sont refusés ; des créneaux adjacents sont autorisés.
3. Affecter les étudiants et consulter les places. Une capacité insuffisante est refusée.
4. Lire une vidéo locale ; créer une alerte **simulée** associée à la session.
5. Examiner ou écarter l’alerte. La décision persiste dans SQLite.

## Limites explicites

Les quatre algorithmes et leur entraînement sont implémentés et testés techniquement. Aucun poids entraîné sur des examens n’est livré ou activé. Sans corpus annoté et entraînement réussi, la prédiction est refusée. Les tests synthétiques ne constituent pas une mesure de détection de triche. Pas de reconnaissance faciale, de localisation automatique des étudiants ni d’authentification : prototype local uniquement. Le nom d’une caméra est un inventaire, pas une connexion au flux.

La vidéo est décodée dans le navigateur. Les régions sélectionnées (images) sont envoyées au serveur local : les annotations persistent dans `data/ml`, les images d’inférence ne sont pas conservées. Les résultats et alertes expérimentales persistent dans SQLite. Ni vidéos, ni images, ni modèles locaux ne sont publiés sur GitHub.

## Laboratoire ML

1. Ouvrir « Laboratoire ML · Vidéo » et charger une vidéo autorisée.
2. Définir une région contenant un seul étudiant, vérifier l’aperçu.
3. Annoter des images dans trois classes : aucun comportement ciblé, téléphone visible, orientation latérale. Conserver toutes les vidéos d’une même personne dans un seul groupe et une seule partition.
4. Constituer entraînement, validation et test indépendants. Le moteur rejette les groupes partagés, une même vidéo dans plusieurs partitions et les doublons exacts.
5. Entraîner : KNN standardisé, SVM RBF standardisé, arbre CART limité en profondeur, CNN entraîné depuis zéro. Les quatre modèles partagent exactement les mêmes partitions. La validation choisit l’époque du CNN ; le test ne pilote pas l’entraînement.
6. Consulter précision, rappel, F1 macro. Puis analyser un extrait (maximum 30 images, 1 image/seconde), exporter son JSON et vérifier les alertes.

Le minimum technique de 5/2/2 images par classe n’est PAS une taille suffisante pour un modèle fiable. Les résultats dépendent du corpus, de la salle, du cadrage, de la lumière et de la résolution. Un regard latéral ne prouve pas une triche. La classification porte sur une image isolée, sans raisonnement temporel ni identification biométrique.

## Tests et analyse en ligne de commande

Installer `ml/requirements-test.txt` pour OpenCV, puis lancer `python ml/test_pipeline.py` et `python ml/test_api.py`. Les tests utilisent un répertoire temporaire et n’activent jamais leurs modèles artificiels dans l’application.

Après entraînement sur vos données : `python ml/video_cli.py video.mp4 --model svm --output rapport.json`. Les options `--roi X Y W H` utilisent des coordonnées normalisées de 0 à 1 ; `--interval` contrôle l’intervalle en secondes. La commande refuse de fonctionner sans modèles entraînés.

Les résultats techniques sont dans `docs/ml-test-results.json` et `docs/ml-api-test-results.json`. Le navigateur de test intégré était indisponible : aucune validation visuelle automatisée du nouvel écran n’est revendiquée.

## Prochaines étapes ML

Obtenir un corpus autorisé avec annotations ; entraîner sur des vidéos d’examens, mesurer la généralisation sur des personnes et salles distinctes ainsi que les fausses alertes par heure. Le corpus public Mendeley mjrfmvsh7d/1 (CC BY 4.0 selon sa fiche) a été trouvé, mais le téléchargement des fichiers a renvoyé une vérification Cloudflare. Aucun fichier de ce corpus n’a été utilisé, ni aucune vidéo réelle évaluée dans cette livraison.

Voir `docs/conception.md` pour les classes et sources, et `docs/ml-design.md` pour le pipeline.
