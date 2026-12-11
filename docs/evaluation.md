Voir aussi [l’évaluation de NanoDet sur deux extraits vidéo annotés](cv-objectron.md).

# Évaluation scientifique préliminaire

Source : rapport local `docs/oep-full-subset-results.json` communiqué le 10 décembre 2026, non commité. Corpus [MSU OEP](https://cvlab.cse.msu.edu/project-OEP.html), [version Kaggle](https://www.kaggle.com/datasets/raajanwankhade/oep-dataset). Liens repris du rapport, non vérifiés ici.

Entraînement : sujets 1, 2, 3 ; validation : 12 ; test : 14, 15. Le protocole complet prévu ajoute 10 et 11 à l'entraînement et 13 au test. Le sous-ensemble de test contient 950 images (756 négatives, 194 positives), 1897,72 secondes de vidéo.

| Modèle | Accuracy | Precision positive | Recall positif | F1 macro | Fausses alertes/h |
|---|---:|---:|---:|---:|---:|
| CNN | 80,95 % | 66,67 % | 13,40 % | 55,73 % | 3,79 |
| KNN | 63,05 % | 23,02 % | 34,54 % | 51,41 % | 34,15 |
| CART | 55,79 % | 17,71 % | 31,96 % | 45,91 % | 81,57 |
| SVM | 20,42 % | 20,42 % | 100 % | 16,96 % | 0* |
| Majoritaire | 79,58 % | 0 % | 0 % | 44,31 % | 0 |

Le CNN manque 168 des 194 images positives. Le SVM classe toutes les images positives : son taux nul de fausses alertes est un artefact du regroupement des prédictions consécutives. Le modèle majoritaire ne détecte aucun événement. Aucun modèle ne peut être déclaré fiable sur ces résultats.

Le protocole compte une alerte après au moins deux prédictions positives consécutives ; elle est dite fausse si aucun échantillon de la séquence ne chevauche un intervalle annoté. Cette règle doit être complétée par des métriques événementielles, la durée des alertes et le rappel par événement. Les intervalles annotés ne constituent pas une preuve de fraude.

Reproduction du protocole complet prévu, depuis le dépôt applicatif et avec les données autorisées :

```powershell
python ml/benchmark_oep.py "chemin/vers/OEP database" docs/oep-full-results.json
```

Ne pas publier les vidéos ou annotations personnelles. Vérifier les droits d'utilisation du corpus.

## Analyse récente des erreurs et mesures système

Les six fausses alertes CNN du benchmark complet apparaissent sur un seul des trois sujets de test. La documentation des options CV donne le détail par vidéo et le protocole à appliquer à un corpus indépendant et licite. Le pilote NanoDet a été chronométré sur entrée synthétique avec exécution CUDA attestée par profil. Le débit d’inférence de cette sonde ne sont pas comparées au rappel OEP. [Protocole et limites par modèle](cv-options.md) · [Mesures de la sonde](gpu-environment.md)
