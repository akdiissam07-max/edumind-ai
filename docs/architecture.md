# Architecture technique

Le navigateur décode la vidéo locale, puis transmet des images de la région sélectionnée à l'API locale. Les images d'inférence ne sont pas conservées selon le README. Les annotations sont stockées dans `data/ml` et les alertes dans `data/examwatch.sqlite`.

| Fichier | Responsabilité documentée ou déduite du nom |
|---|---|
| server.js | API et logique métier |
| ml-bridge.js | Liaison Node.js / Python |
| public/index.html, app.js, style.css | Interface web |
| public/ml-ui.js | Laboratoire ML |
| ml/engine.py, cnn.py | Entraînement et classification |
| ml/video_cli.py | Analyse vidéo en ligne de commande |
| ml/benchmark_oep.py | Benchmark OEP |
| ml/test_pipeline.py, test_api.py | Tests techniques |

## Catalogue et analyse vidéo

Le serveur conserve le lien vers le catalogue et le libellé de la matière au moment de la réservation. Le navigateur échantillonne la source ou la webcam et envoie des lots PNG à la file locale. Un processus Python charge NanoDet. L’accès par examen est vérifié de nouveau avant la persistance des observations. Les décisions de revue et leurs commentaires restent en SQLite. Le laboratoire KNN, SVM, CART et CNN dispose de son propre moteur.

## Pipeline

Vidéo autorisée → région manuelle → extraction d'images → prétraitement → classification → alerte expérimentale → revue humaine.

Le laboratoire propose trois classes : aucun comportement ciblé, téléphone visible, orientation latérale. Le benchmark OEP est une tâche différente, binaire (dans/hors intervalle annoté). Le laboratoire analyse au maximum 30 images à une image par seconde ; le benchmark échantillonne toutes les deux secondes.

KNN et SVM RBF standardisés, arbre CART à profondeur limitée, CNN entraîné depuis zéro. La validation sélectionne l'époque CNN. Les partitions doivent rester indépendantes par participant et vidéo.

## Tests

```powershell
python -m pip install -r ml/requirements-test.txt
python ml/test_pipeline.py
python ml/test_api.py
```

Les tests synthétiques n'établissent pas une capacité réelle de détection de fraude. La validation visuelle automatisée n'était pas disponible selon le README.

## Registre et examens

student-registry.js gère les métadonnées des fiches et les listes d’inscription. exam-operations.js gère l’état des examens, les conflits de planification, l’affectation des surveillants et les places manuelles. Les mutations passent par business-audit.js. Le calendrier, le plan et le tableau de bord s’appuient sur le même état SQLite filtré par rôle.
