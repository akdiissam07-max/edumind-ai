# Pipeline ML réellement implémenté

La vidéo locale est décodée par HTMLVideoElement ; Canvas extrait la région définie par le surveillant. Les images PNG sont envoyées à l’API locale. Le moteur normalise chaque image en niveaux de gris 32×32 avec Pillow, exactement de la même façon en entraînement et en inférence.

## Les quatre algorithmes

- KNN : réduction en 16×16, intensités et gradients horizontaux/verticaux concaténés (768 caractéristiques), StandardScaler ajusté uniquement sur train, 5 voisins pondérés par distance.
- SVM : mêmes caractéristiques et standardisation, noyau RBF, C=1, pondération équilibrée des classes. Aucun score probabiliste n’est fabriqué.
- Arbre de décision CART : mêmes caractéristiques, profondeur maximum 6, au moins 2 exemples par feuille, classes équilibrées.
- CNN : huit filtres convolutionnels 5×5, pas 2, ReLU, couche dense 32 neurones, ReLU, sortie softmax. Rétropropagation réelle en NumPy ; descente de gradient avec clipping, 40 époques. Choix de l’époque par perte sur validation. Initialisation aléatoire reproductible ; aucun poids ImageNet.

Les scores KNN, arbre et CNN ne sont pas calibrés. Le CNN compact et les caractéristiques simples sont des références pédagogiques, pas des détecteurs validés pour une salle d’examen.

```mermaid
flowchart LR
  Video[Vidéo locale] --> Region[Région sélectionnée]
  Region --> PNG[Image PNG horodatée]
  PNG --> Dataset[Annotation + groupe + partition + empreinte vidéo]
  Dataset --> Train[Entraînement des 4 modèles]
  Train --> Validation[Validation CNN]
  Train --> Test[Test indépendant]
  Test --> Rapport[Précision / rappel / F1 / confusion]
  PNG --> Predict[Inférence avec modèle entraîné]
  Predict --> SQLite[Analyse persistée dans SQLite]
  SQLite --> Review[Revue humaine de l’alerte expérimentale]
```

## Routes

GET `/api/ml/status` : état, effectifs, métriques de la version active.

POST `/api/ml/sample` : image, classe, partition, groupe anonyme, empreinte vidéo.

POST `/api/ml/train` : entraînement complet ; publication atomique d’une version seulement si tous les modèles réussissent.

POST `/api/ml/predict` : session, modèle, 1 à 30 images horodatées ; retourne les prédictions et l’identifiant de l’analyse. Les classes autres que `normal` créent des événements `ml_experimental`, jamais des accusations confirmées.

Les opérations ML sont sérialisées dans le serveur. Les artefacts locaux ne sont pas servis sur HTTP. Les modèles scikit-learn sérialisés ne sont chargés que depuis le dossier généré par notre entraînement ; ne pas y copier de fichiers joblib non fiables.

## État des essais

- Gradients du CNN comparés aux différences finies.
- Entraînement / sauvegarde / chargement / inférence des quatre modèles.
- Trois vidéos synthétiques MJPEG : 30 images décodées, 120 prédictions.
- Refus de fuite entre groupes/vidéos et refus des doublons.
- Tests HTTP isolés : annotation, entraînement, inférence, persistance des alertes, refus sans modèles.
- [Évaluation pilote binaire OEP](oep-benchmark.md) sur des extraits webcam, avec partitions séparées par participant.

Source envisagée, non utilisée : Sucianna Ghadati Rabiha (2024), *Cheating Scenario Dataset in Online Exam*, version 1, DOI 10.17632/mjrfmvsh7d.1, https://data.mendeley.com/datasets/mjrfmvsh7d/1 . La fiche annonce 3 sujets et des classes de posture/regard ; elle ne valide pas notre classe téléphone. Une correspondance d’annotations documentée ou un autre corpus sera nécessaire avant entraînement réel.
