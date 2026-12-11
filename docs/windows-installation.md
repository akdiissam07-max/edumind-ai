# Installation Windows d’ExamWatch

La distribution est une archive du code ExamWatch avec un installateur PowerShell. Elle requiert Node.js 24 ou plus récent et Python 3.12 pour le laboratoire ML. Elle conserve le serveur sur 127.0.0.1.

Le [manuel utilisateur](manuel-utilisateur.md) couvre la configuration initiale, le MFA et le lanceur `demarrer-examwatch.cmd`. Le [scénario de soutenance](soutenance.md) utilise une base fictive indépendante.

## Installer et démarrer

Extraire l’archive dans un nouveau dossier d’application. Dans PowerShell, depuis ce dossier, exécuter la commande suivante. L’installation des paquets se fait dans le dossier de la version et la configuration locale est écrite dans install-config.json.

```powershell
.\install-windows.ps1 -PythonExecutable 'C:\Chemin\Python312\python.exe'
```

Pour une installation métier sans laboratoire, utiliser -WithoutMl. Le dossier de données par défaut est LocalAppData/EduMindAI/Data. Le paramètre -DataDirectory permet d’indiquer un autre dossier hors de l’arborescence de la version. La base, la clé MFA et les annotations ML restent dans ce dossier. Vérifier les ACL Windows avant d’utiliser des données réelles.

Pour le premier compte, définir EXAMWATCH_DATA_DIR sur la même valeur que DataDirectory dans install-config.json, puis suivre la [procédure de création et d’inscription MFA](security.md#premier-compte). Les comptes existants sont repris si le dossier pointe vers une ancienne base.

```powershell
.\start.ps1 -Port 3100
```

Ouvrir http://127.0.0.1:3100 ou suivre la configuration HTTPS du guide de sécurité. Arrêter l’application avec Ctrl+C dans la console de lancement. L’installateur ne crée pas de service permanent.

## Mise à jour, sauvegarde et retour arrière

Arrêter la version en cours et appliquer la [procédure de sauvegarde SQLite et de la clé MFA](security.md#sauvegarde-et-restauration-vérifiées). Installer la nouvelle version dans un dossier distinct, en conservant le dossier de l’ancienne version. Tester la nouvelle version avec une copie restaurée et des données fictives avant de lui confier la base courante.

En cas de rollback après une migration, redémarrer l’ancienne version sur une copie de la sauvegarde d’avant mise à jour, avec la clé MFA correspondante. Les archives d’audit et le répertoire ML suivent leurs procédures de sauvegarde. Garder les secrets de configuration hors de l’archive applicative.

Pour désinstaller une version, arrêter sa console et retirer uniquement son dossier d’application. Le dossier de données externe reste disponible pour une autre version. L’installateur ne propose aucune suppression des données.

## Démonstration académique

Utiliser un dossier de données neuf et un compte test avec MFA. Créer une salle et un examen, importer un CSV aux noms fictifs, enregistrer les inscrits et exporter les places. Ouvrir le tableau de bord et le journal d’audit. Pour la partie vidéo, choisir la fixture WebM synthétique et générer le rapport avec le pilote documenté. Les outils de démonstration utilisent la boucle locale et des données dédiées.
