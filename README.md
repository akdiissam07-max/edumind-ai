# ExamWatch

Prototype local de surveillance d’examens et gestion des salles. Interface française, Node.js 24+ et SQLite intégré. Aucun paquet à installer.

## Lancement

`npm start` puis http://localhost:3100. Le serveur écoute uniquement sur la machine locale. Les données persistent dans `data/examwatch.sqlite`, exclu de Git.

## Parcours disponible

1. Créer une salle (30 places minimum pour les 28 étudiants fictifs).
2. Réserver un examen avec début et fin. Les chevauchements dans une même salle sont refusés ; des créneaux adjacents sont autorisés.
3. Affecter les étudiants et consulter les places. Une capacité insuffisante est refusée.
4. Lire une vidéo locale ; créer une alerte **simulée** associée à la session.
5. Examiner ou écarter l’alerte. La décision persiste dans SQLite.

## Limites explicites

Pas de modèle entraîné, pas de détection automatique, pas de reconnaissance faciale, pas de mesure de précision. Pas d’authentification : prototype local uniquement. Les données vidéo ne sont pas téléversées. Le nom d’une caméra est un inventaire, pas une connexion au flux.

## Prochaines étapes ML

Installer Python ; obtenir un corpus autorisé avec annotations ; séparer les partitions par vidéo et par personne ; entraîner et comparer KNN, SVM et arbre de décision sur les mêmes caractéristiques, puis un CNN. Mesurer précision, rappel, F1, confusion et fausses alertes. Ne pas utiliser les images d’une même vidéo à la fois pour entraîner et tester. Brancher uniquement les modèles évalués, et conserver le statut de revue humaine.

Voir `docs/conception.md` pour les classes et sources. Aucun téléchargement ni entraînement de modèle n’est prétendu dans cette version.
