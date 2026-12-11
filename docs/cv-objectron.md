# Évaluation exploratoire de NanoDet sur Objectron

Deux extraits officiels de test ont été choisis avant inférence parmi les 14 premiers fichiers de chaque classe, selon la taille. Les vidéos et leurs annotations restent dans `work/objectron-pilot` sur le poste. Les fichiers `annotations/<identifiant>.pbdata` contiennent les projections originales. Objectron autorise cette analyse sous C-UDA 1.0. Les poids NanoDet OpenCV Zoo sont épinglés et distribués sous Apache-2.0. [Objectron et sa licence](https://github.com/google-research-datasets/Objectron#license) · [Modèle NanoDet](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/object_detection_nanodet)

Pour reproduire, récupérer `videos/<identifiant>/video.MOV` et `annotations/<identifiant>.pbdata` dans le compartiment officiel `storage.googleapis.com/objectron`. Les renommer conformément à `cv_objectron_probe.py`, qui contrôle leur SHA-256 avant lecture. Appeler le script avec `--folder`, `--model` et `--device cpu` puis `--device cuda`. La référence 2D est l’enveloppe des huit coins du cuboïde projeté. Le rapprochement des boîtes est effectué par confiance décroissante, au seuil IoU 0,5, sur une image sur dix. Seule la classe annotée de chaque extrait est évaluée. Aucun ajustement du seuil ou réentraînement sur ces clips.

| Extrait | Images évaluées | VP | FP | FN | Rappel |
|---|---:|---:|---:|---:|---:|
| Livre, book/batch-32/0 | 17 | 3 | 0 | 14 | 17,6 % |
| Portable, laptop/batch-0/6 | 25 | 4 | 0 | 21 | 16,0 % |
| Total CPU ou CUDA | 42 | 7 | 0 | 35 | 16,7 % |

| Extrait | Médiane CPU / CUDA | P95 CPU / CUDA | Images évaluées/s CPU / CUDA | Secondes CPU du processus CPU / CUDA |
|---|---:|---:|---:|---:|
| Livre | 25,06 / 19,43 ms | 30,74 / 475,58 ms | 6,80 / 4,77 | 7,06 / 5,97 |
| Portable | 45,19 / 22,31 ms | 63,55 / 27,10 ms | 3,95 / 4,41 | 14,83 / 8,72 |

Les latences incluent le prétraitement et la détection de la trame. Le débit inclut le décodage séquentiel des 407 images et le calcul des métriques. Le processus CUDA utilise le CPU pour décoder. Le premier extrait inclut la première inférence du processus, sans chauffe, ce qui rend les hauts percentiles fragiles. La mémoire des processus sur ces deux extraits n’a pas été mesurée. [Mesures matérielles synthétiques](gpu-environment.md)

Les 42 images proviennent de deux scènes seulement. Le faible rappel mesuré limite l’usage de ce réglage. Les classes personne, téléphone et sac, les fausses alertes par heure en salle et la généralisation aux examens restent à évaluer. Les clips Objectron n’ont ni participants d’examen ni annotations de fraude. Le benchmark OEP appartient à une expérience distincte et conserve ses partitions par participant. [Évaluation OEP](oep-full-benchmark.md)
