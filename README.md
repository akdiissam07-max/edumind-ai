# EduMind AI

**Guide du projet et des modèles** · [Lire le PDF](docs/EduMind-AI-Guide.pdf) · [Télécharger le document Word](docs/EduMind-AI-Guide.docx)

**Prototype intelligent de surveillance des examens et de gestion des salles.**

ExamWatch assiste le surveillant en signalant des événements expérimentaux à vérifier. Une prédiction ne constitue jamais une preuve de fraude.

Version 0.2.0 pour la démonstration académique. [Manuel Windows](docs/manuel-utilisateur.md) · [Scénario de soutenance](docs/soutenance.md) · [Résultats vidéo annotés](docs/cv-objectron.md)

## Contexte et problématique

Une session d’examen mobilise des salles, des surveillants et des listes d’étudiants. Quand ces informations sont réparties entre plusieurs fichiers, il devient difficile de repérer les conflits de réservation, de savoir qui est inscrit et de retrouver les décisions prises pendant la surveillance. ExamWatch rassemble ces opérations dans une application locale et permet aux surveillants de revoir les observations vidéo associées à leurs examens.

## Objectifs du projet

- Planifier les examens, gérer le catalogue des matières et attribuer les places selon les inscriptions et la capacité des salles.
- Donner à chaque membre de l’équipe un accès individuel adapté à son rôle et à ses examens.
- Détecter des objets visibles sur des vidéos autorisées et enregistrer les observations pour une revue humaine.
- Évaluer les modèles et leurs limites à partir de données annotées et de mesures reproductibles.

## Fonctionnalités

- Gestion des salles, catalogue des matières, examens, inscriptions, places et listes de présence.
- Capture vidéo locale autorisée, détection expérimentale et revue humaine par examen.
- Lecture de vidéos locales et sélection manuelle d'une région contenant un étudiant.
- Annotation d'images, entraînement et comparaison de quatre modèles ML.
- Enregistrement des alertes expérimentales et examen humain.

## Architecture

```mermaid
flowchart LR
 U[Utilisateurs] --> W[Interface HTML CSS JavaScript]
 V[Vidéo locale] --> W
 W <-->|HTTP local| A[API Node.js 24+]
 A <--> D[(SQLite)]
 A <--> B[ml-bridge.js]
 B <--> P[Moteur Python 3.12]
 P <--> F[Annotations et modèles locaux]
 P --> M[KNN / SVM / CART / CNN]
 A --> W
 W --> H[Vérification humaine]
```

![Illustration conceptuelle de l’architecture](docs/images/architecture-illustrative.png)

L'illustration est indicative : Express et les connexions directes entre Python et SQLite ou entre SQLite et le stockage de fichiers ne sont pas établis par les sources. Le schéma Mermaid ci-dessus fait référence. L’accès API local exige un compte et une session.

## Technologies

| Couche | Technologies |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js 24+, API HTTP locale |
| Persistance | SQLite |
| IA | Python 3.12, NumPy, scikit-learn, Pillow |
| Benchmark vidéo | OpenCV |
| Versionnement | Git |

## Démarrage local

Depuis le dépôt applicatif existant :

```powershell
npm ci --ignore-scripts
python -m venv .venv
.venv\Scripts\python -m pip install -r ml/requirements.txt
$env:EXAMWATCH_PYTHON = (Resolve-Path .venv\Scripts\python.exe).Path
npm start
```

Créer d’abord un compte en suivant le [guide de connexion locale](docs/security.md). Ouvrir http://localhost:3100. Si le port est occupé : `./start.ps1 -Port 3102`. Ne pas désactiver les protections Windows en cas de blocage d'une dépendance.

## Documentation

- [Connexion locale et matrice des permissions](docs/security.md)
- [Diagrammes UML](docs/uml.md)
- [Architecture et fonctionnement](docs/architecture.md)
- [Évaluation scientifique](docs/evaluation.md)
- [Benchmark OEP sur neuf vidéos complètes](docs/oep-full-benchmark.md)
- [Limites, sécurité et feuille de route](docs/roadmap.md)
- [Fiche technique Word](docs/ExamWatch_Fiche_technique.docx)

## Statut

Prototype local. Aucun modèle entraîné sur des examens n'est livré ou activé selon le README source. Pas de flux caméra direct, de reconnaissance faciale, de localisation automatique des étudiants ni de mise à disposition publique. Les résultats sont préliminaires. Licence du projet et droits de redistribution des données à confirmer avant publication.

Documentation établie à partir du README, du journal Git et du rapport de benchmark communiqués le 10 décembre 2026 (commit de référence `2d34a43`, avec travaux locaux non commités). Aucun audit indépendant du code ni exécution des tests n'a été réalisé pour ce pack.

## Exporter une liste de présence

Dans **Étudiants & places**, choisir une session puis utiliser **Télécharger la liste de présence**. Après l’affectation, l’export CSV contient les étudiants rangés par place, leur nom, leur prénom et une colonne Présence à renseigner. Le fichier est encodé en UTF-8 avec un séparateur point-virgule.

Les comptes de gestion peuvent exporter les listes. Un surveillant peut exporter celles des examens qui lui sont affectés. Le fichier contient des noms et prénoms. Il est destiné aux personnes chargées de l’examen.

## Gérer les étudiants et les inscriptions

Le menu **Étudiants et inscriptions** est disponible pour les super administrateurs, administrateurs et gestionnaires des examens. Ajoutez ou corrigez les fiches du registre, puis choisissez un examen et enregistrez sa liste d’inscrits. Une fiche liée à un examen ou à une place peut être supprimée après retrait des liens concernés.

Les nouvelles réservations de l’interface commencent avec une liste personnalisée vide. Les examens existants sans liste personnalisée conservent le mode Tous les étudiants. Pour placer les inscrits, ouvrir **Étudiants & places**, choisir l’examen et cliquer sur **Affecter les places**. Le CSV de présence reflète les places effectivement attribuées.

## Importer des étudiants

Dans **Étudiants et inscriptions**, choisissez un fichier CSV UTF-8 avec deux colonnes intitulées **Prénom** et **Nom**. Les colonnes peuvent être inversées. Le séparateur peut être un point-virgule ou une virgule. Exemple.

```csv
Prénom;Nom
Lina;Exemple
Élodie;Exemple
```

L’import accepte entre 1 et 500 lignes étudiantes et jusqu’à 128 Kio. Une ligne invalide annule l’ensemble de l’opération. Réimporter le même ensemble de lignes, même dans un ordre différent, ne crée pas de nouvelles fiches. Les lignes d’un nouveau lot créent chacune une fiche, y compris pour des homonymes. Ajoutez ensuite les étudiants à l’examen de votre choix.

## Tests automatisés

```powershell
npm ci --ignore-scripts
npm test
python -m pip install -r ml/requirements-test.txt
python -m unittest discover -s tests -v
python ml/test_api.py
python ml/test_pipeline.py
npx --no-install playwright-core install chromium
npm run test:browser
```

Pour utiliser Chrome déjà installé, définir EXAMWATCH_CHROME avec le chemin de son exécutable avant la recette navigateur. La recette HTTPS utilise OpenSSL. Les tests Windows incluent `tests/test-windows-acl.ps1`. Le workflow `.github/workflows/ci.yml` exécute les suites sur Ubuntu et Windows lors des mises à jour de main et des demandes de fusion vers main.

## Registre, calendrier et tableau de bord

**Étudiants et inscriptions** permet de filtrer le registre par recherche, groupe, promotion ou état. Le matricule est facultatif et unique lorsqu’il est renseigné. Le CSV accepte aussi les colonnes Matricule, Groupe et Promotion. Un matricule identique déjà présent est ignoré lors d’un nouvel import. Une identité différente sous le même matricule annule le lot. Conservez un matricule stable pour identifier les lignes communes entre plusieurs fichiers.

**Archiver** masque un étudiant des nouvelles inscriptions et conserve ses places et inscriptions existantes. **Restaurer** le rend de nouveau disponible. La suppression définitive reste protégée lorsque des liens existent.

Dans **Calendrier des examens**, choisissez une vue Jour, Semaine ou Mois. Ouvrez un examen pour modifier sa salle, sa matière ou son horaire tant qu’il est programmé. Les gestionnaires peuvent démarrer, terminer ou annuler l’examen selon son état, attribuer une place manuellement et affecter un surveillant. Une place libre du plan ouvre le même formulaire. Le **Tableau de bord** présente les données autorisées pour le rôle actif. Le bouton **Mode sombre** conserve le réglage de ce navigateur.

## Distribution Windows

Suivre le [guide d’installation et de rollback](docs/windows-installation.md) pour préparer une version séparée du dossier de données.

## Vision expérimentale

Le [pilote Computer Vision](docs/cv-pilot.md) produit un rapport local NanoDet à afficher dans **Observations vidéo**. Le [profil GPU](docs/gpu-environment.md) documente le fournisseur CUDA effectivement utilisé.
