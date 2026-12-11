# Matrice de finalisation

État au 11 décembre 2026. Chaque ligne indique les critères vérifiés et le travail restant d’après les preuves disponibles.

| Phase | Critères vérifiés et preuves | À vérifier ou compléter |
|---|---|---|
| Publication et CI | e577c62 et 4a38449 publiés. [Exécution 48841950827](https://github.com/akdiissam07-max/edumind-ai/actions/runs/48841950827) réussie sur Ubuntu et Windows. | Relancer GitHub Actions sur les lots locaux après leur publication. |
| Métier | Matricule unique lorsqu’il est renseigné, groupe/promotion, archive et restauration, filtres, pagination. Calendrier jour/semaine/mois, modification, états, place manuelle, conflits, capacité, export. Tests HTTP et Chrome. | Catalogue indépendant des matières et administration autonome des groupes et promotions. |
| Tableau de bord | État SQLite filtré par rôle, occupation, prochains examens, file à examiner et état ML. Chrome couvre le thème persistant et 390 px. | Recette d’accessibilité approfondie. |
| GPU | RTX 4070, pilote, VRAM, Python, OpenCV et ONNX vérifiés. Profil CUDA de nœuds et mesures CPU/GPU. [Audit GPU](gpu-environment.md) | Essai PyTorch et tests CUDA sur Linux. |
| Computer Vision | NanoDet vérifié par empreinte, régions normalisées, objets, suivi anonyme et agrégation. Essais synthétiques et mesures. [Pilote](cv-pilot.md) | Posture si un protocole et un corpus la justifient, mesure de qualité par objet. |
| Intégration ML | Pipelines académiques conservés, CLI distinct, registre épinglé, moteur facultatif et limites de fichiers/images. | File partagée avec le serveur, annulation applicative et intégration complète au laboratoire. |
| Science | Analyse par vidéo des erreurs OEP, candidats externes documentés. [Options CV](cv-options.md) | Corpus externe autorisé et partitions par participant pour les classes du laboratoire et la détection des objets. |
| Vidéo | Lecture locale, score, boîtes et repères temporels vérifiés dans Chrome. | Webcam locale soumise à autorisation, plusieurs flux, commentaires et revue persistante des observations CV. |
| Industrialisation | Suites Python, Node, navigateur, ML, ACL et CI sans poids. Couverture locale instrumentée et audit ciblé. | Première CI hébergée intégrant les nouveaux lots, audit de déploiement. |
| Distribution | Installateur PowerShell, dossier de données externe et procédure d’arrêt et rollback. Recette locale de l’installation métier. [Installation](windows-installation.md) | Validation d’une installation complète ML sur machine cible et éventuelle distribution signée. |
