# Démonstration ExamWatch sur Vercel

Vercel sert l’interface et transmet les requêtes `/api` à un tunnel HTTPS. Le serveur Node.js, le moteur Python, le fichier SQLite et les clés demeurent sur le PC hôte. Utiliser une base vide et des données fictives pour la première recette. Cette configuration ne nécessite pas de serveur loué. Le PC doit rester allumé et le serveur doit tourner pour que le lien Vercel fonctionne. Le plan Vercel Hobby est réservé à un usage personnel et non commercial. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Réécritures vers une API externe](https://vercel.com/docs/routing/rewrites#rewrites-to-external-origins)

## Préparer l’instance du PC hôte

Utiliser PowerShell depuis le dépôt. Réserver un domaine Vercel stable au projet et relever l’origine HTTPS de Tailscale Funnel. Le tunnel vise le port 3103. Créer les comptes dans la base dédiée après avoir configuré les deux adresses.

```powershell
$env:EXAMWATCH_PUBLIC_ORIGIN = 'https://nom-du-projet.vercel.app'
$env:EXAMWATCH_PROXY_ORIGIN = 'https://nom-du-pc.nom-du-reseau.ts.net'
$env:EXAMWATCH_DATA_DIR = Join-Path $env:LOCALAPPDATA 'EduMindAI/VercelDemo'
$env:EXAMWATCH_ML_DATA = Join-Path $env:EXAMWATCH_DATA_DIR 'ml'
```

Créer le premier super administrateur et inscrire son MFA selon le manuel dans cette même console. Pour le laboratoire, définir `EXAMWATCH_PYTHON` sur un Python déjà vérifié par `ml/check_runtime.py`. Pour la vision, définir aussi `EXAMWATCH_CV_PYTHON`, `EXAMWATCH_CV_MODEL`, `EXAMWATCH_CV_RUNTIME` et `EXAMWATCH_CV_DEVICE` comme dans le guide du détecteur. Ajouter les chemins dans l’environnement du serveur avant le lancement. [Premier compte et invitations](manuel-utilisateur.md) · [Configuration du moteur vidéo](cv-pilot.md#capture-et-revue-dans-examwatch)

```powershell
.\start.ps1 -Port 3103 -DataDirectory $env:EXAMWATCH_DATA_DIR
```

Configurer ensuite Funnel sur ce port depuis le compte Tailscale du propriétaire. Le serveur ExamWatch écoute en boucle locale. Il compare l’origine des requêtes d’écriture à l’adresse Vercel configurée et marque ses cookies de session `Secure`. [Configurer Funnel](https://tailscale.com/docs/features/tailscale-funnel)

## Publier l’interface

Depuis le dépôt, générer un dossier neuf qui ne contient que le frontend et la réécriture vers le tunnel.

```powershell
node deployment/prepare-vercel.js $env:EXAMWATCH_PROXY_ORIGIN work/vercel-preview
```

Sélectionner ce dossier pour le déploiement Vercel. Utiliser le domaine exact configuré dans `EXAMWATCH_PUBLIC_ORIGIN`. Chaque autre domaine de prévisualisation nécessite sa propre configuration et une base distincte. Vérifier la connexion MFA, le catalogue, l’invitation, l’analyse d’un court fichier vidéo synthétique et la conservation des données après redémarrage. Garder le tunnel réservé à l’instance de démonstration. Les modèles, clés, comptes et vidéos de la base locale restent sur le poste.
