# Évaluation pilote sur des vidéos d’examen OEP

Le [corpus OEP de Michigan State University](https://cvlab.cse.msu.edu/project-OEP.html), distribué dans [cette version Kaggle](https://www.kaggle.com/datasets/raajanwankhade/oep-dataset), fournit des vidéos webcam et des intervalles annotés. Le fichier READ_ME du corpus distingue les acteurs des participants qui passent une épreuve réelle avec des comportements provoqués par le surveillant. Les trois participants de test appartiennent à ce second groupe. Les résultats décrivent la correspondance aux annotations du corpus.

## Protocole

- Entraînement sur les sujets 1, 2, 3, 10 et 11. Validation du CNN sur le sujet 12. Test sur les sujets 13, 14 et 15. Chaque sujet apparaît dans une seule partition.
- Premières 18 secondes de neuf enregistrements webcam. Cette limite vient de la quantité de vidéo décodable dans le préfixe téléchargé pour chaque fichier. Échantillonnage toutes les 2 secondes, de 0 à 16 secondes incluses.
- 45 images d’entraînement (5 positives), 9 de validation (4 positives) et 27 de test (13 positives). Une image est positive si son horodatage se trouve dans un intervalle annoté `gt.txt`. Les temps d’origine sont lus en minutes et secondes.
- Les trois méthodes classiques réutilisent les caractéristiques et configurations du laboratoire. Le CNN est entraîné à partir de zéro, en équilibrant les classes sur l’entraînement uniquement. Son époque est choisie sur la validation. La référence majoritaire prédit la classe dominante de l’entraînement.

## Résultats sur les 27 images de test

Les colonnes précision et rappel concernent les périodes annotées.

| Modèle | Exactitude | F1 macro | Précision positive | Rappel positif | Vrais positifs | Faux positifs |
|---|---:|---:|---:|---:|---:|---:|
| KNN | 51,9 % | 0,341 | 0 % | 0 % | 0 | 0 |
| SVM | 51,9 % | 0,341 | 0 % | 0 % | 0 | 0 |
| Arbre de décision | 48,1 % | 0,481 | 46,2 % | 46,2 % | 6 | 7 |
| CNN | 51,9 % | 0,341 | 0 % | 0 % | 0 | 0 |
| Référence majoritaire | 51,9 % | 0,341 | 0 % | 0 % | 0 | 0 |

Les métriques et matrices par vidéo sont dans [oep-results.json](oep-results.json). L’arbre obtient le F1 macro le plus élevé dans cet essai, avec 7 faux positifs sur 14 images négatives. Les autres modèles reproduisent la prédiction majoritaire. L’échantillon est limité au début des vidéos et les images voisines sont corrélées. Sur notre extrait, les trois sujets jouant un examen contribuent uniquement à la classe négative, ce qui peut confondre les conditions de prise de vue avec la classe. Ces résultats ne permettent pas d’estimer les performances sur un examen complet.

## Reproduire

Récupérer les fichiers webcam `*1.avi` et les annotations `gt.txt` pour les neuf sujets depuis [OEP sur Kaggle](https://www.kaggle.com/datasets/raajanwankhade/oep-dataset). Conserver les dossiers originaux `OEP database/subjectN`. Les préfixes utilisés ici correspondent aux octets 0 à 4194303 de chaque ZIP individuel renvoyé par le téléchargement Kaggle. Le script peut lire ces préfixes enregistrés sous `*1.avi.zip`, ou les AVI complets une fois décompressés.

```powershell
python -m pip install -r ml/requirements-test.txt
python ml/benchmark_oep.py "chemin/vers/OEP database" docs/oep-results.json --seconds 18
```

Les versions, les empreintes SHA-256 des préfixes et des annotations et la composition des partitions figurent dans le JSON. Le benchmark est binaire et indépendant du laboratoire à trois classes. Les vidéos, les images et les poids du benchmark restent hors du dépôt et les modèles de l’application ne sont pas activés par cet essai.
