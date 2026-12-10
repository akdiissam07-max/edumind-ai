# Protocole OEP sur enregistrements complets

Le [corpus OEP de Michigan State University](https://cvlab.cse.msu.edu/project-OEP.html) fournit des vidéos webcam avec des intervalles annotés. Nous utilisons les AVI webcam de la [version Kaggle du corpus](https://www.kaggle.com/datasets/raajanwankhade/oep-dataset). Les trois sujets de test ont passé une épreuve avec des comportements provoqués par le surveillant, selon la documentation OEP.

Le protocole conserve les participants du pilote. L’entraînement utilise les sujets 1, 2, 3, 10 et 11. Le sujet 12 sert à sélectionner l’époque du CNN. Le test utilise uniquement les sujets 13, 14 et 15. Tous les modèles prennent une image toutes les deux secondes. La vidéo est parcourue jusqu’à la fin et le nombre d’images lues est comparé à l’index de l’AVI.

Une alerte correspond à une suite d’au moins deux prédictions positives consécutives, espacées de deux secondes. Une suite compte comme fausse alerte quand aucune de ses images échantillonnées ne correspond à un intervalle annoté. Le taux global divise la somme des fausses alertes par la durée totale des trois vidéos de test en heures. Les alertes sont regroupées séparément pour chaque vidéo. Le rappel est calculé par image et mesure une autre propriété que le taux d’alertes.

Pour reproduire, placer les AVI webcam complets et leurs fichiers `gt.txt` dans leurs dossiers `subjectN`, puis lancer le benchmark sans limite de durée.

```powershell
python -m pip install -r ml/requirements-test.txt
python ml/benchmark_oep.py "chemin/vers/OEP database" docs/oep-full-results.json
```


## Reproduction sur le sous-ensemble disponible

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
