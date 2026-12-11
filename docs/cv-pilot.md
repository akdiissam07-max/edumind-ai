# Pilote Computer Vision et lecture locale

NanoDet OpenCV Zoo analyse les boîtes des personnes, téléphones, ordinateurs portables, livres et sacs à dos. Les modèles KNN, SVM, CART et CNN NumPy constituent toujours le laboratoire de classification de régions d’image. NanoDet détecte des objets et fournit leurs boîtes. Le regroupement temporel associe des boîtes proches d’une même classe pendant une courte durée et conserve un identifiant propre à l’analyse. Les observations durables requièrent deux échantillons au minimum. Aucun identifiant étudiant n’est demandé.

## Reproduire le pilote

Construire un environnement de vision séparé avec Python 3.12 et ml/requirements-cv.txt. Pour ONNX Runtime CUDA sous Windows, utiliser ml/requirements-cv-gpu.txt dans l’environnement GPU isolé. Les tests ordinaires utilisent des tenseurs synthétiques et ont besoin d’OpenCV, sans installer le profil GPU.

Télécharger l’artefact Apache-2.0 de 3 800 954 octets depuis la révision indiquée et le placer dans work/cv-models/nanodet-2022nov.onnx. Le CLI contrôle la taille et le SHA-256 avant chargement. La CI et l’archive Windows ne distribuent pas les poids. [NanoDet OpenCV Zoo, fichier et licence](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/object_detection_nanodet)

```powershell
python cv_video.py tests/fixtures/vision-synthetic.webm --model work/cv-models/nanodet-2022nov.onnx --device cpu |
  Set-Content -Encoding utf8 work/observations.json

.\work\cv-gpu-env\Scripts\python.exe cv_runtime_probe.py --model work/cv-models/nanodet-2022nov.onnx --rounds 60
```

Le mode facultatif ONNX utilise les options --runtime onnxruntime --device auto ou --device cuda. En mode auto, le CLI peut charger le moteur CPU si CUDA est absent ou si son exécution échoue. Le rapport indique le moteur sélectionné et la raison du repli. Interrompre le CLI depuis sa console pour arrêter la lecture. La capture est libérée à la sortie. Le CLI accepte une vidéo locale de 256 Mio maximum et limite l’analyse à 120 secondes, 300 échantillons et 64 boîtes par image.

Dans **Observations vidéo**, charger la vidéo et le rapport JSON correspondant pour afficher les zones, les heures et les scores du détecteur. Les fichiers restent dans le navigateur. Cette visionneuse est distincte du journal métier. La revue humaine à partir de cette visionneuse demeure une consultation locale.

## Capture et revue dans ExamWatch

Utiliser les chemins absolus vers l’environnement de vision séparé et l’artefact NanoDet vérifié. Sur une machine sans GPU, le profil OpenCV peut utiliser le mode CPU par défaut.

```powershell
$env:EXAMWATCH_CV_PYTHON = (Resolve-Path work/cv-gpu-env/Scripts/python.exe).Path
$env:EXAMWATCH_CV_MODEL = (Resolve-Path work/cv-models/nanodet-2022nov.onnx).Path
$env:EXAMWATCH_CV_RUNTIME = 'onnxruntime'
$env:EXAMWATCH_CV_DEVICE = 'auto'
.\start.ps1
```

Dans **Analyse vidéo locale**, choisir un examen puis activer la webcam ou ouvrir un fichier. La webcam demande l'autorisation du navigateur et fonctionne sans audio. L'analyse échantillonne jusqu'à trois images par lot, environ toutes les 650 ms lorsqu'un lot est en cours de capture. Elle attend ensuite le résultat avant de reprendre. L'affichage juxtapose l'aperçu et la dernière image analysée avec ses boîtes. Les identifiants de suivi sont temporaires et propres à chaque lot. Les observations en base contiennent classe, temps, coordonnées, score et revue humaine. Les lots PNG transitent vers le serveur local et restent en mémoire le temps du traitement.

L’arrêt annule le lot en file ou en cours et libère la webcam. Le serveur limite la file à quatre lots, un lot par compte, un processus d’analyse à la fois et 45 secondes par processus. La requête HTTP est limitée à 2,5 Mo, l'image à un mégapixel côté worker et les calculs CPU à deux threads. Le paramètre ONNX limite à 1 Gio l’arène mémoire CUDA du fournisseur. En mode automatique, le résultat indique le repli CPU s’il a lieu. Les observations déjà enregistrées restent disponibles pour revue.

## Preuves obtenues

- OpenCV sur CPU, version 5.1.0 et deux threads. AVI synthétique à 12 FPS de 320 × 240, 20 images échantillonnées après trois inférences d’échauffement. Médiane 26,33 ms, p95 27,35 ms et débit de bout en bout 36,70 échantillons/s. Aucune observation retenue sur cette scène géométrique.
- ONNX Runtime CUDA a effectué une analyse effective du WebM synthétique de trois images. Les profils CPU/GPU et les mesures mémoire figurent dans [la recette GPU](gpu-environment.md).
- Chrome affiche le tableau d’observations et la boîte superposée à la vidéo. La fixture WebM contient trois images synthétiques 64 × 64 de niveaux 0, 100 et 200, créées avec OpenCV à 3 FPS.
- Les tests synthétiques couvrent les seuils, le regroupement, la projection, le décodage et l’intégrité des poids. La précision objets, la posture et la généralisation aux examens attendent un corpus annoté autorisé. [Comparatif des modèles et protocole](cv-options.md)
