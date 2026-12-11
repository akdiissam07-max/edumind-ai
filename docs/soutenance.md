# Soutenance académique d’EduMind AI

Déroulé de 8 à 10 minutes. L’application organise la préparation d’un examen et aide un surveillant à examiner des observations vidéo.

## Préparation

- Créez un dossier de démonstration avec un compte et un MFA dédiés. Utilisez uniquement des fiches fictives. Démarrez sur le port 3102 et ouvrez la page dans un profil navigateur distinct. Configurez l’authentificateur avant le partage d’écran. [Démonstration isolée](manuel-utilisateur.md#démonstration-isolée)
- Préparez une salle et un créneau facultatifs pour reprendre la démonstration si une manipulation prend du temps. Gardez le CSV fictif, la vidéo `tests/fixtures/vision-synthetic.webm` et son rapport JSON sur le PC. Le rapport doit correspondre à la vidéo et au modèle local vérifié. [Préparation du rapport vidéo](cv-pilot.md)
- Ouvrez les pages du schéma d’architecture et des résultats scientifiques. Elles peuvent accompagner la démonstration si le fournisseur GPU est indisponible. [Architecture](architecture.md) · [UML](uml.md)

## Déroulé

| Temps | Action | Résultat à montrer |
| --- | --- | --- |
| 0–1 min | Présenter le problème et le schéma | Interface web locale, API Node.js, base SQLite, moteurs Python. |
| 1–2 min | Se connecter avec le compte de présentation | Le compte privilégié exige son code MFA. Garder la clé d’inscription hors écran. |
| 2–5 min | Créer une salle et réserver un examen. Importer deux fiches, inscrire les étudiants, affecter les places et exporter | Le registre, le calendrier, le plan et le CSV reflètent le même examen. Ouvrir le journal d’audit avec un rôle habilité. |
| 5–6 min | Ouvrir **Observations vidéo**, sélectionner la fixture et charger son rapport JSON | Montrer le lecteur, la chronologie et l’état du rapport. Si la scène synthétique ne déclenche aucune détection, montrer le résultat vide. |
| 6–8 min | Présenter le protocole OEP et la mesure technique ONNX | Expliquer la partition par participant, le compromis entre rappel et fausses alertes et le périmètre de la mesure CPU/CUDA. |
| 8–10 min | Ouvrir la revue et conclure | L’opérateur examine les événements et peut les écarter. Les décisions d’examen relèvent de l’équipe de surveillance. |

## Résultats à présenter

Le corpus OEP contient neuf enregistrements complets utilisés pour l’entraînement, la validation et le test sur des personnes distinctes. Le test sur trois participants couvre 55,92 minutes. Le CNN obtient un F1 macro de 0,626, avec 6,44 fausses alertes par heure et 36,7 % de rappel événementiel. Le KNN atteint 71,4 % de rappel événementiel, avec 48,28 fausses alertes par heure. Le SVM cumule 2 393,4 secondes de temps négatif sous alerte malgré zéro fausse alerte isolée au sens du protocole. Le CART produit 53,65 fausses alertes par heure. La petite partition de test limite la généralisation de ces résultats. [Protocole et résultats intégraux](oep-full-benchmark.md)

NanoDet a une fonction distincte de détection d’objets visibles. Sur le même tenseur synthétique, la mesure médiane est de 14,14 ms sur CPU et 7,33 ms avec le fournisseur CUDA d’ONNX Runtime. Le profil CUDA a observé 225 nœuds. Cette mesure de calcul exclut le décodage, l’affichage et l’évaluation de précision sur des vidéos d’examen. [Recette GPU et conditions de mesure](gpu-environment.md)
