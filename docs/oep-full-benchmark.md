# Évaluation OEP sur neuf enregistrements complets

Le [corpus OEP de Michigan State University](https://cvlab.cse.msu.edu/project-OEP.html) fournit des vidéos webcam avec des intervalles annotés. Nous utilisons les AVI webcam de la [version Kaggle du corpus](https://www.kaggle.com/datasets/raajanwankhade/oep-dataset). Les trois sujets de test ont passé une épreuve avec des comportements provoqués par le surveillant, selon la documentation OEP.

Le protocole conserve les participants du pilote. L’entraînement utilise les sujets 1, 2, 3, 10 et 11. Le sujet 12 sert à sélectionner l’époque du CNN. Le test utilise uniquement les sujets 13, 14 et 15. Tous les modèles prennent une image toutes les deux secondes. La vidéo est parcourue jusqu’à la fin et le nombre d’images lues est comparé à l’index de l’AVI.

Une alerte correspond à une suite d’au moins deux prédictions positives consécutives, espacées de deux secondes. Une suite compte comme fausse alerte quand aucune de ses images échantillonnées ne correspond à un intervalle annoté. Le taux global divise la somme des fausses alertes par la durée totale des trois vidéos de test en heures. Les alertes sont regroupées séparément pour chaque vidéo. Le rappel est calculé par image et mesure une autre propriété que le taux d’alertes.

Pour reproduire, placer les AVI webcam complets et leurs fichiers `gt.txt` dans leurs dossiers `subjectN`, puis lancer le benchmark sans limite de durée.

```powershell
python -m pip install -r ml/requirements-test.txt
python ml/benchmark_oep.py "chemin/vers/OEP database" docs/oep-full-results.json --tune
```


## Résultats sur les neuf participants

Les neuf AVI complets ont été vérifiés et décodés jusqu'à leur dernière image. Le test couvre **55.92 minutes** et **1679 images**. L'entraînement contient 2672 images, la validation 683.

Les réglages KNN, SVM et CART sont choisis au F1 macro du sujet de validation parmi trois candidats par modèle. Le CNN choisit son époque à la perte de validation, après équilibrage de l'entraînement uniquement. Les références prédisent toujours la majorité ou toujours la classe positive. Le [JSON intégral](oep-full-results.json) conserve les essais de validation, les empreintes, les matrices de confusion et les résultats par vidéo.

| Modèle | Exactitude | Précision positive | Rappel positif | F1 macro | Exactitude équilibrée | Fausses alertes / h | Rappel événements |
|---|---:|---:|---:|---:|---:|---:|---:|
| KNN | 63.2% | 39.9% | 62.9% | 0.600 | 0.631 | 48.28 | 71.4% |
| SVM | 28.7% | 28.2% | 100.0% | 0.230 | 0.505 | 0.00 | 100.0% |
| CART | 45.3% | 28.6% | 64.0% | 0.448 | 0.510 | 53.65 | 83.7% |
| CNN | 75.8% | 64.5% | 29.4% | 0.626 | 0.616 | 6.44 | 36.7% |
| Majoritaire | 72.1% | 0.0% | 0.0% | 0.419 | 0.500 | 0.00 | 0.0% |
| Toujours positif | 27.9% | 27.9% | 100.0% | 0.218 | 0.500 | 0.00 | 100.0% |

| Modèle | Fausses alertes | Durée des fausses alertes (s) | Temps négatif sous alerte (s) | Latence lot (ms/image) |
|---|---:|---:|---:|---:|
| KNN | 45 | 588.0 | 820.0 | 0.049 |
| SVM | 0 | 0.0 | 2393.4 | 0.693 |
| CART | 50 | 886.0 | 1451.4 | 0.001 |
| CNN | 6 | 38.0 | 128.0 | 0.013 |
| Majoritaire | 0 | 0.0 | 0.0 | 0.000 |
| Toujours positif | 0 | 0.0 | 2419.4 | 0.000 |

![Comparaison sur les vidéos OEP complètes](images/oep-full-metrics.svg)

Le CNN obtient le meilleur F1 macro (0,626) mais manque 31 des 49 événements de référence. Le KNN présente la meilleure exactitude équilibrée (0,631) avec 45 fausses alertes. Le SVM a presque 40 minutes de temps négatif sous alerte malgré zéro fausse alerte isolée.

L'exposition négative sous alerte mesure le temps passé sous alerte sur des échantillons négatifs, même à l'intérieur d'une suite comptée comme vraie. Elle met en évidence l'effet d'une alerte trop longue. La latence est le temps observé sur un lot déjà prétraité et échauffé, rapporté au nombre d'images. Elle exclut le décodage et l'interface.

L'expérience repose sur trois participants de test, une seule personne de validation et des annotations à partir d'un contexte d'examen contrôlé. Les métriques dépendent du pas d'échantillonnage, de la règle d'agrégation et de la qualité des annotations. La généralisation à d'autres personnes, salles ou caméras reste à mesurer. Les fichiers vidéo, images et poids restent locaux. Les métadonnées du miroir Kaggle indiquent une licence inconnue. Le dépôt publie exclusivement le protocole, les mesures agrégées et les empreintes de vérification.

## Reproduction historique sur le sous-ensemble


Les sujets 1, 2 et 3 servent à l'entraînement, le sujet 12 à la validation et les sujets 14 et 15 au test. Les enregistrements de test totalisent 950 images échantillonnées sur 1 897,72 secondes. Les sujets 10 et 13 ne sont pas disponibles sous forme d'AVI complets localement. Le sujet 11, disponible, reste hors de cette reproduction pour conserver les partitions du rapport historique.

| Modèle | F1 macro | Exactitude équilibrée | Rappel positif | Fausses alertes/h | Durée des fausses alertes (s) | Rappel des événements | Latence en lot (ms/image) |
|---|---:|---:|---:|---:|---:|---:|---:|
| KNN | 0.514 | 0.525 | 34.5% | 34.15 | 300.0 | 56.5% | 0.082 |
| SVM | 0.170 | 0.500 | 100.0% | 0.00 | 0.0 | 100.0% | 0.195 |
| CART | 0.459 | 0.469 | 32.0% | 81.57 | 400.0 | 34.8% | 0.001 |
| Majoritaire | 0.443 | 0.500 | 0.0% | 0.00 | 0.0 | 0.0% | 0.000 |
| CNN | 0.557 | 0.558 | 13.4% | 3.79 | 16.0 | 13.0% | 0.013 |

Le rappel événementiel mesure la proportion de suites de référence échantillonnées qui chevauchent une alerte. La durée des alertes est estimée par pas de deux secondes. La durée négative sous alerte est également consignée dans le JSON. Elle couvre le temps négatif à l'intérieur d'une longue alerte qui chevauche un événement annoté. Ce cas explique pourquoi un taux de fausses alertes isolées égal à zéro peut coexister avec une mauvaise discrimination. La latence mesure un lot déjà prétraité après échauffement, sans décodage vidéo.

![Rappel événementiel et fausses alertes par heure](images/oep-full-subset-metrics.svg)

[Rapport reproduit](oep-full-subset-reproduced.json) · [Rapport historique](oep-full-subset-results.json)

La reproduction utilise les configurations historiques et ne constitue pas encore l'optimisation d'hyperparamètres demandée. Le dépôt contient des agrégats et des empreintes, sans vidéos ou images des participants.
