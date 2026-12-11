# Recette GPU sous Windows — 11 décembre 2026

| Vérification | Observation |
|---|---|
| CPU et RAM | Intel Core i7-12650H, 10 cœurs et 16 processeurs logiques. 15,7 Gio de RAM visibles. |
| NVIDIA | RTX 4070 Laptop, capacité de calcul 8.9, 8 188 Mio annoncés, 7 117 Mio libres au relevé initial. Pilote 621.47. |
| Capacité annoncée | nvidia-smi affiche CUDA UMD 13.5. nvcc et le dossier standard du toolkit CUDA étaient absents. |
| Python et OpenCV de travail | Python 3.12.12, OpenCV 5.1.0. Aucun fournisseur CUDA DNN dans cette construction d’OpenCV. |
| Profil GPU isolé | ONNX Runtime GPU 1.32.0, bibliothèques CUDA 13 et cuDNN 9 installées dans work/cv-gpu-env après autorisation. Le pilote et le Python principal restent inchangés. |
| PyTorch | Absent lors de l’inventaire. Aucun essai PyTorch réalisé. |

## Mesure du même graphe ONNX

La sonde cv_runtime_probe.py a exécuté NanoDet sur le même tenseur synthétique 416 × 416, avec cinq inférences d’échauffement et 60 inférences mesurées par fournisseur. Les temps comprennent l’appel ONNX Runtime et ses transferts. Ils excluent le décodage vidéo et l’interface. La sonde effectue un profil séparé pour identifier le fournisseur effectivement utilisé par les nœuds. CUDA utilise FP32, avec TF32 désactivé pour la comparaison numérique.

| Fournisseur | Médiane | p95 | Inférences/s | Nœuds observés dans le profil |
|---|---:|---:|---:|---:|
| CPUExecutionProvider | 14,14 ms | 17,37 ms | 68,9 | 177 CPU |
| CUDAExecutionProvider | 7,33 ms | 9,00 ms | 153,7 | 225 CUDA |

Les sorties respectent la tolérance prédéfinie. L’écart absolu maximal est de 3,10 × 10⁻⁶. Le processus Python atteint 844,6 Mio de working set. La VRAM globale du GPU a été échantillonnée à 812 Mio avant, 977 Mio au pic et 812 Mio après la sortie. Ce relevé agrège tous les processus du GPU. La première comparaison à 30 inférences a aussi exécuté CUDA. Elle a vérifié que le mode TF32 par défaut produisait des écarts au-delà de la tolérance avant le passage au profil FP32.

Le CLI CUDA a également décodé et analysé les trois images du WebM synthétique de test. Ces mesures établissent la présence du fournisseur et les performances sur l’entrée technique utilisée. La performance scientifique et les erreurs sur des vidéos d’examen restent à mesurer. [Configuration CUDA officielle ONNX Runtime](https://onnxruntime.ai/docs/execution-providers/CUDA-ExecutionProvider.html#use_tf32)
