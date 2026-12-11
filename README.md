# EduMind AI

**Prototype intelligent de surveillance des examens et de gestion des salles.**

ExamWatch assiste le surveillant en signalant des événements expérimentaux à vérifier. Une prédiction ne constitue jamais une preuve de fraude.

## Fonctionnalités

- Gestion des salles, capacités, examens, créneaux et affectations.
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
