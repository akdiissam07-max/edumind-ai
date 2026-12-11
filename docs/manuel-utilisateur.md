# Manuel utilisateur d’EduMind AI sur Windows

EduMind AI organise les examens, les salles et les listes de présence. Il fonctionne sur le PC où il est démarré. Les observations vidéo sont expérimentales et passent par une vérification humaine.

## Première installation

Double-cliquez sur `installer-examwatch.cmd` et choisissez le profil de gestion des examens ou le profil avec laboratoire. Vous pourrez créer le premier compte et inscrire son MFA à la fin de l’installation.

Pour une installation en ligne de commande :

1. Extrayez l’archive dans un dossier local, par exemple `Documents\EduMind AI`. Conservez le dossier des données hors de ce dossier d’application.
2. Ouvrez PowerShell 7 dans le dossier extrait. Vérifiez avec `node --version` que Node.js 24 ou plus récent est accessible. Pour le laboratoire, vérifiez aussi que l’exécutable Python choisi correspond à Python 3.12.
3. Exécutez l’une des commandes ci-dessous. Si Windows bloque un script, faites vérifier la provenance et l’intégrité de l’archive par votre responsable informatique.

Gestion des examens seule.

```powershell
.\install-windows.ps1 -WithoutMl
```

Gestion des examens et laboratoire ML, avec le chemin de Python 3.12 à adapter.

```powershell
.\install-windows.ps1 -PythonExecutable 'C:\Chemin\Python312\python.exe'
```

L’installateur affiche le dossier des données et l’inscrit dans `install-config.json`. Par défaut, il utilise `%LOCALAPPDATA%\EduMindAI\Data`. Avant d’y stocker des données réelles, faites [vérifier les permissions Windows](security.md). Pour réutiliser une base avec des comptes existants, conservez son dossier et utilisez les identifiants existants. [Guide technique d’installation](windows-installation.md)

## Créer le premier compte et inscrire le MFA

Après installation, double-cliquez sur `configurer-compte.cmd`. Saisissez un identifiant et une phrase secrète en privé. L’assistant affiche ensuite la clé à inscrire dans votre application TOTP.

Pour la procédure en ligne de commande, dans PowerShell 7 et dans le dossier extrait, exécutez les commandes suivantes sur une installation neuve. Remplacez `administrateur` par votre nom de compte et choisissez à l’invite une phrase secrète d’au moins 14 octets.

```powershell
$configuration = Get-Content -LiteralPath .\install-config.json -Raw | ConvertFrom-Json
$env:EXAMWATCH_DATA_DIR = $configuration.DataDirectory
$secret = Read-Host -MaskInput 'Phrase secrète du premier compte'
try { $secret | node auth-admin.js administrateur } finally { Remove-Variable secret }
```

Quand la création a réussi, inscrivez le compte depuis une console à l’abri des regards.

```powershell
node auth-admin.js --enroll-mfa administrateur
```

Dans votre application d’authentification, ajoutez manuellement la clé affichée, avec le format TOTP, six chiffres, une période de 30 secondes et SHA-1 si l’application demande le réglage. Gardez la clé hors des captures, des partages et des journaux. À la connexion, saisissez le code courant de l’authentificateur. [Création et récupération d’un compte](security.md#premier-compte)

## Démarrer, se connecter et arrêter

Double-cliquez sur `demarrer-examwatch.cmd`, attendez le message de démarrage, puis ouvrez l’adresse locale [http://127.0.0.1:3100](http://127.0.0.1:3100). Gardez la console ouverte. Si le port est occupé, utilisez `.\start.ps1 -Port 3102` dans PowerShell et ouvrez [http://127.0.0.1:3102](http://127.0.0.1:3102). Votre rôle détermine les menus disponibles.

Après utilisation, déconnectez-vous dans l’interface et appuyez sur **Ctrl+C** dans la console du serveur pour arrêter l’application.

## Inviter un collaborateur du dépôt GitHub

1. Sur GitHub, vérifiez que la personne figure parmi les collaborateurs du dépôt. Choisissez ensuite son identifiant local, par exemple son pseudonyme GitHub en minuscules. Si le pseudonyme ne respecte pas le format affiché, choisissez un identifiant local équivalent.
2. Connectez-vous à ExamWatch comme super administrateur avec votre MFA. Dans **Administration des comptes**, ouvrez **Inviter un collaborateur** et choisissez son rôle. Pour un surveillant, affectez aussi les examens dans le calendrier après l’activation du compte.
3. Transmettez le code d’invitation en privé. Le code expire après 24 heures et peut être utilisé une seule fois. Générer un autre code pour le même identifiant invalide le précédent.
4. Le collaborateur ouvre l’écran de connexion de cette installation, choisit **Activer un compte invité**, saisit le code et choisit son mot de passe. Il se connecte ensuite avec l’identifiant affiché et son mot de passe. Les rôles invités utilisent la connexion sans code MFA. Les administrateurs conservent leur MFA obligatoire.

L’installation actuelle écoute sur l’adresse locale de son poste. Chaque autre poste qui installe une copie dispose de sa propre base. L’accès au dépôt GitHub sert à vérifier l’appartenance à l’équipe. Les comptes ExamWatch sont créés dans l’installation où l’invitation est activée.

## Préparer un examen

1. Dans **Catalogue des matières**, ajoutez les matières utilisées. Dans **Salles & réservations**, créez une salle, puis choisissez une matière du catalogue ou saisissez un libellé libre pour réserver un créneau.
2. Dans **Étudiants et inscriptions**, créez les fiches ou importez un CSV UTF-8. Choisissez l’examen et enregistrez ses inscrits.
3. Dans **Étudiants & places**, sélectionnez l’examen et cliquez sur **Affecter les places**. Le plan affiche la place de chaque étudiant. Utilisez **Attribuer** sur une place libre pour une affectation manuelle, selon vos droits.
4. Cliquez sur **Télécharger la liste de présence** pour exporter les places. Un surveillant peut utiliser ce bouton pour les examens qui lui sont affectés. Gardez le CSV dans un emplacement réservé aux personnes chargées de l’examen.
5. Dans **Calendrier des examens**, ouvrez l’examen pour voir son état, le modifier, affecter un surveillant ou lancer une transition autorisée. Le **Tableau de bord** affiche les informations accessibles à votre rôle.

Exemple de fichier ne contenant que des fiches fictives.

```csv
Prénom;Nom;Matricule;Groupe;Promotion
Lina;Exemple;DEMO-001;A;Démo
Élodie;Exemple;DEMO-002;A;Démo
```

## Consulter une observation

Dans **Analyse vidéo locale**, choisissez un examen et démarrez une source autorisée. Les boîtes s’affichent sur la dernière image analysée. Pour enregistrer une revue, choisissez un état et ajoutez un commentaire. Cliquez sur **Arrêter l’analyse** pour libérer la webcam. [Configurer le détecteur local](cv-pilot.md#capture-et-revue-dans-examwatch)

Dans **Observations vidéo**, chargez la vidéo et son rapport JSON pour voir les boîtes de détection, les horodatages et les scores. Dans **Revue des alertes**, examinez les événements soumis à votre rôle et utilisez **Écarter** ou **Examiner** selon votre constat. Gardez les fichiers autorisés dans leur emplacement local. [Pilote de vision et préparation du rapport](cv-pilot.md)

## Sauvegarder, restaurer et mettre à jour

- Après arrêt du serveur, sauvegardez la base SQLite et sa clé MFA associée selon la procédure de sécurité. Conservez les copies avec un contrôle d’accès, et prévoyez aussi les archives d’audit et les données ML lorsque ces modules sont utilisés. Vérifiez une restauration dans un dossier distinct avant de remplacer une installation courante. [Sauvegarde et restauration](security.md#sauvegarde-et-restauration-vérifiées)
- Extrayez la mise à jour dans un dossier d’application distinct. Conservez la version précédente et testez la nouvelle sur une copie restaurée avant de la relier au dossier courant. [Guide de mise à jour et retour arrière](windows-installation.md#mise-à-jour-sauvegarde-et-retour-arrière)
- Pour désinstaller cette version, arrêtez le serveur puis retirez son seul dossier d’application. Le dossier de données est conservé pour la restauration ou une installation ultérieure.

## Démonstration isolée

Après l’installation, ouvrez une nouvelle fenêtre PowerShell 7 dans le dossier de l’application. Ces commandes créent un espace de démonstration distinct avec un nom unique. Utilisez un compte fictif, une phrase secrète propre à cette démonstration et le MFA normal.

```powershell
$demo = Join-Path $env:LOCALAPPDATA ('EduMindAI\Demos\' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $demo | Out-Null
$env:EXAMWATCH_DATA_DIR = $demo
$env:EXAMWATCH_ML_DATA = Join-Path $demo 'ml'
$secret = Read-Host -MaskInput 'Phrase secrète du compte fictif'
try { $secret | node auth-admin.js demonstration } finally { Remove-Variable secret }
```

Après confirmation de la création, inscrivez le MFA du compte `demonstration` selon la procédure ci-dessus, puis démarrez depuis cette même console.

```powershell
.\start.ps1 -Port 3102 -DataDirectory $demo
```

Ouvrez [http://127.0.0.1:3102](http://127.0.0.1:3102) dans un profil navigateur distinct. Importez le CSV fictif de ce guide et utilisez la vidéo synthétique de la soutenance. À la fin, arrêtez le serveur et fermez cette fenêtre PowerShell pour revenir à votre environnement habituel. [Scénario de soutenance](soutenance.md)
