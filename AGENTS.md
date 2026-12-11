# Instructions du projet EduMind AI

- EduMind AI est le nom officiel. ExamWatch est le nom technique historique. Conserver le dépôt et le répertoire local actuels.
- Préserver les modifications existantes et inspecter les diffs indexés et non indexés avant chaque lot. Aucun reset destructif ni nettoyage automatique.
- Définir les critères, reproduire les défauts par des tests, corriger, vérifier puis commiter par lot. Utiliser des bases temporaires et des ports isolés.
- Conserver le serveur sur 127.0.0.1 et préserver les protections Windows. Ne jamais publier de secrets, bases utilisateur, vidéos privées ni données personnelles.
- Garder les quatre modèles académiques. Séparer les participants et vidéos par partition, sélectionner sur la validation et publier les mesures réellement observées.
- L'IA produit des observations expérimentales pour revue humaine. Pas de biométrie, d'inférence d'intention ni de sanction automatique.
- Demander une autorisation pour les opérations destructives, architectures majeures, gros téléchargements, dépenses, publications distantes, connexions externes et données sensibles.
- Actualiser PROJECT_STATUS.md et docs/HANDOFF.md à chaque lot.

## Outils et méthode

- Découvrir et vérifier les outils réellement disponibles. Consulter Context7 pour les API, GitHub MCP pour le dépôt et la CI, Playwright ou Chrome DevTools pour les parcours et les outils UI/UX et d'analyse statique quand ils apportent une vérification concrète.
- Solliciter les agents spécialisés autorisés pour les revues ML, vision, sécurité ou QA. Appliquer le TDD aux changements de comportement. Nommer seulement les outils effectivement utilisés.
- Suivre les critères explicites dans PROJECT_STATUS.md et tenir un état de reprise vérifié dans docs/HANDOFF.md.

- Consigner la distinction entre CI publiée, recette locale et évaluation scientifique. Pour chaque livraison, tester l’archive dans un dossier neuf et relever son SHA-256.
- Garder les tests ordinaires indépendants des poids et d’un GPU. Pour la vision, identifier l’artefact exact, la licence, le SHA-256, le fournisseur et les conditions de mesure. Stocker les poids autorisés dans un dossier local ignoré par Git.
