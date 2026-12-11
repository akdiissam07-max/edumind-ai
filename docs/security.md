# Authentification locale et autorisations

La file vidéo limite les lots locaux en taille et en durée. Un lot n’est visible que pour son propriétaire habilité. Avant toute écriture d’observations, le serveur revérifie la session et le périmètre de l’examen. Seuls les scores, boîtes, horodatages et revues sont enregistrés. Les notes de revue restent dans l’historique de l’observation. Le journal métier enregistre l’auteur, l’action et les identifiants sans copier la note.

Le serveur écoute sur l'adresse de boucle locale. Les routes API exigent une session par défaut. Le fichier HTML et ses ressources publiques permettent d'afficher l'écran de connexion. La base contient des mots de passe dérivés avec scrypt, des sels indépendants, des empreintes de jetons, les expirations et les affectations. Les sessions expirent après huit heures et la déconnexion révoque le jeton en base. Le cookie est HttpOnly et SameSite=Strict. Les écritures HTTP exigent une origine locale identique et un corps JSON. La limite de tentatives de connexion est de 30 par minute et par processus local.

## Premier compte

Dans le dépôt, sous PowerShell, choisir une phrase secrète d'au moins 14 octets. Remplacer « administrateur » par le nom souhaité. Le programme lit la phrase sur l'entrée standard et refuse de créer un premier compte si un compte existe déjà.

```powershell
$secret = Read-Host -MaskInput 'Phrase secrète du premier compte'
try { $secret | node auth-admin.js administrateur } finally { Remove-Variable secret }
node auth-admin.js --enroll-mfa administrateur
npm start
```

Le terminal affiche une seule fois la clé d'inscription en Base32. À l'abri des regards, l'ajouter à un authentificateur TOTP avec SHA-1, 6 chiffres et une période de 30 secondes. Ne pas consigner la clé de configuration dans un ticket ou un journal. Ouvrir http://localhost:3100 et saisir le code affiché par l'authentificateur. Les comptes admin et superadmin existants doivent aussi être inscrits. Une ancienne session administrateur, ouverte avant le MFA, cesse de donner accès à l'API au redémarrage du nouveau serveur. Pour une autre base, définir EXAMWATCH_DATA_DIR avant le provisionnement et le lancement. Les comptes supplémentaires et affectations passent par les routes ci-dessous.

| Opération | Super administrateur | Administrateur | Responsable des examens | Surveillant | Auditeur |
|---|---|---|---|---|---|
| État et résultats de revue | Tous | Tous | Tous | Examens affectés | Lecture sans fiches étudiantes |
| Créer un compte | Oui | | | | |
| Gérer examens, créer salles, affecter étudiants et surveillants | Oui | Oui | Oui | | |
| Supprimer une salle | Oui | Oui | | | |
| Annotation et entraînement | Oui | Oui | | | |
| Analyse, simulation et revue | Oui | Oui | | Examens affectés | |

- POST /api/auth/login avec username, password et otp pour les comptes administrateurs. Le cookie est renvoyé avec le profil.
- GET /api/auth/me, puis POST /api/auth/logout avec un objet JSON vide.
- POST /api/auth/accounts avec username, role et password. Rôles acceptés : superadmin, admin, exam_manager, proctor, auditor. Nom en minuscules de 3 à 40 caractères.
- POST /api/auth/assign avec session_id et account_id. Le compte doit être un surveillant.

- POST /api/auth/revoke-sessions avec un objet vide ferme toutes les sessions du compte courant. Le super administrateur peut fournir account_id pour révoquer les sessions d'un autre compte.

## Récupération et révocation

Un opérateur local qui contrôle la machine et les fichiers du service doit vérifier l'identité du demandeur par la procédure de l'établissement. Il peut ensuite remplacer le mot de passe sans l'inscrire dans la ligne de commande. Utiliser PowerShell 7 et le même EXAMWATCH_DATA_DIR que le serveur.

```powershell
$secret = Read-Host -MaskInput 'Nouvelle phrase secrète'
try { $secret | node auth-admin.js --recover-password nom-du-compte } finally { Remove-Variable secret }
```

Le changement de mot de passe révoque toutes les sessions du compte et conserve son inscription MFA. En cas de perte de l'authentificateur, l'opérateur peut renouveler l'inscription avec `node auth-admin.js --enroll-mfa nom-du-compte`. Cette opération invalide l'ancienne clé TOTP et toutes les sessions. Elle exige la remise de la nouvelle clé sur un canal de confiance. Il n'existe pas de récupération à distance en libre-service.

Les secrets TOTP sont chiffrés par AES-256-GCM. Le fichier local `auth-mfa.key` est exclu de Git et doit être protégé par les permissions du dossier utilisateur sous Windows. Sauvegarder la clé séparément de SQLite sous contrôle d'accès. Sa perte impose une réinscription des comptes privilégiés. Les codes TOTP sont acceptés à une période près pour tolérer un faible décalage d'horloge. Une période acceptée ne peut plus ouvrir une nouvelle session pour le même compte. Une révocation bloque les requêtes suivantes, sans annuler les traitements déjà entrés dans le serveur.

Le journal couvre l'inscription MFA, le remplacement hors ligne, les connexions et les révocations, sans stocker de codes TOTP ou de mots de passe. Les sections suivantes décrivent l’audit métier, la limitation persistante et le démarrage HTTPS local.

Références : [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) et [recommandations OWASP sur la récupération de compte](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

## Sauvegarde et restauration vérifiées

Le test de restauration prend un instantané SQLite pendant que le serveur fictif répond, via l'API SQLite de sauvegarde en ligne. Il sauvegarde la clé MFA dans un emplacement séparé. En exploitation, coordonner l'instantané avec la copie de la clé pour exclure une rotation simultanée et protéger les deux copies par des droits d'accès appropriés.

1. Restaurer l'instantané dans un répertoire isolé. Éviter de remplacer la base courante pendant que le service est ouvert.
2. Vérifier que SQLite répond `ok` à `PRAGMA integrity_check` et que `PRAGMA foreign_key_check` est vide.
3. Activer les clés étrangères dans la connexion SQLite puis supprimer les lignes de `auth_sessions` sur la **copie restaurée**. La suppression en cascade élimine les preuves MFA de ces sessions. Conserver les comptes et compteurs anti-rejeu.
4. Remettre la clé correspondante sous le nom `auth-mfa.key` dans le répertoire restauré et vérifier la connexion avec un code frais avant toute remise en service.
5. Si la clé est perdue ou incorrecte, la connexion privilégiée échoue. Prévoir une réinscription des comptes selon la procédure hors ligne et révoquer les sessions restaurées.

Rejouer le test isolé sous Windows ou Linux :

```powershell
python -m unittest discover -s tests -p test_backup_restore.py -v
```

Le scénario Chrome utilise Playwright Core et Chrome déjà installé. Définir `EXAMWATCH_CHROME` sur l'exécutable Chrome et, si le paquet est installé hors du projet, `EXAMWATCH_PLAYWRIGHT` sur son répertoire absolu. L'exécution `node tests/browser_mfa.cjs` crée son propre serveur et son propre compte fictif. Elle vérifie les refus d'un code absent ou incorrect, la connexion, le cookie, la fermeture de toutes les sessions, le rejet d'un code réutilisé et la déconnexion simple.

## Journal d’audit des opérations métier

La route authentifiée `GET /api/audit` est réservée aux super administrateurs, administrateurs et auditeurs. Elle renvoie les entrées récentes par identifiant décroissant et un curseur `next_before`. Exemple : `/api/audit?limit=30`, puis `/api/audit?limit=30&before=<next_before>`. La limite maximale est de 100. La rubrique Journal d’audit utilise cette route.

| Actions journalisées | Ressource |
|---|---|
| `room.create`, `room.delete` | Salle |
| `exam.book`, `exam.allocate` | Examen |
| `exam.assign_proctor` | Examen et compte surveillant |
| `event.simulate`, `event.review` | Observation et examen. La revue inclut la décision. |
| `analysis.persist` | Analyse expérimentale et examen |

Chaque entrée conserve l'heure UTC, l'identifiant et le rôle de l'auteur, le type et l'identifiant de la ressource et, suivant l'action, le contexte structuré ci-dessus. Le journal n'inclut ni contenu libre de requête, ni nom d'étudiant, ni image, ni résultat de modèle, ni secret. Les identifiants des ressources sont des références historiques de la base, y compris après suppression d'une salle.

La mutation et son entrée réussissent ensemble dans SQLite. Un rollback, une opération refusée ou une affectation de surveillant déjà présente ne produisent pas d'entrée de succès. L'entraînement et l'annotation ML relèvent du stockage technique et restent en dehors de ce journal métier. La table n'a aucune route de modification et des déclencheurs rejettent ses mises à jour et suppressions directes. Les droits de l'opérateur de fichiers restent à contrôler. Le journal est inclus dans les instantanés SQLite. Une politique de rétention et un archivage protégés restent à définir avant déploiement réseau.

## Rétention et archivage du journal d'audit

EduMind AI propose 90 jours de conservation active, puis une archive chiffrée pendant 365 jours à partir de sa création. Ces valeurs sont les paramètres du prototype et doivent être validées par l'établissement avant utilisation réelle. Un litige, une demande de conservation ou une règle institutionnelle impose de suspendre les purges concernées. La commande reste réservée à un opérateur local autorisé et aucune tâche automatique ne purge les données.

L'archive est chiffrée et authentifiée en AES-256-GCM. Sa clé est distincte de celle du MFA. Conserver la clé administrative dans un emplacement protégé et séparé du dossier des archives, avec une copie de secours sous contrôle d'accès. Le mode de création du fichier restreint l'accès sur les systèmes qui le prennent en charge. Sous Windows, vérifier les droits NTFS hérités. La clé et les archives sont exclues de Git. Une archive et sa clé ne doivent pas être placées ensemble dans un partage ou un ticket.

Depuis le dépôt, avec une base initialisée par le nouveau serveur et un répertoire d'archives protégé déjà créé :

```powershell
$env:EXAMWATCH_DATA_DIR = 'C:\Chemin\Base'
$env:EXAMWATCH_AUDIT_KEY = 'C:\Chemin\Cles\audit-archive.key'
node audit-maintenance.js init-key
node audit-maintenance.js plan
node audit-maintenance.js archive C:\Chemin\Archives
node audit-maintenance.js verify C:\Chemin\Archives\identifiant.eduaudit
```

`init-key` ne s'exécute qu'une fois pour cette clé et refuse d'écraser un fichier. `plan` compte les lignes éligibles. `archive` crée un lot d'au plus 1 000 lignes, le synchronise et le relit sans retirer de données de SQLite. `verify` affiche uniquement les métadonnées et l'empreinte. `inspect` donne accès au contenu déchiffré sur un terminal protégé.

Une fois la copie sécurisée et vérifiée, l'opérateur peut demander la purge de ce lot précis :

```powershell
node audit-maintenance.js purge C:\Chemin\Archives\identifiant.eduaudit --confirm
node audit-maintenance.js expired
```

La purge refuse une clé incorrecte, un fichier altéré, un lot d'un autre journal, une entrée encore dans sa période active ou une ligne différente dans SQLite. Elle enregistre l'empreinte de l'archive et le nombre d'entrées retirées dans la même transaction que la purge. Une seconde purge de la même archive retourne zéro. Les identifiants d'entrée continuent de croître après une purge complète.

`expired` liste les lots purgés dont la durée d'archivage est arrivée à échéance. Cette liste sert de support à une revue manuelle, y compris la vérification des obligations de conservation et des copies secondaires. Elle ne supprime aucun fichier. Les archives produites mais jamais purgées doivent aussi être recensées par l'opérateur. Aucune archive réelle ni base utilisateur ne sert aux tests :

```powershell
node --test tests/audit-retention.test.js
```

[Recette de sécurité, API de gestion des comptes et matrice des tests](security-validation.md).

## Erreurs HTTP et limites ML

Une erreur interne inattendue renvoie un message générique et un identifiant de requête. Cet identifiant permet de retrouver l'entrée du journal serveur. Un corps trop volumineux reçoit un 413. Les plafonds du corps JSON sont de 32 000 octets en général, 2 800 000 pour une annotation et 8 000 000 pour une prédiction.

Les quotas SQLite s'appliquent par compte et par opération sur des fenêtres fixes. Ils persistent après redémarrage. La réponse 429 indique dans Retry-After le nombre de secondes avant la prochaine fenêtre.

| Opération | Quota | Délai du processus Python |
|---|---:|---:|
| Consultation du laboratoire | 60 par minute | 30 s |
| Annotation | 60 par minute | 30 s |
| Prédiction | 30 par minute | 90 s |
| Entraînement | 3 par 15 minutes | 5 min |

Une prédiction prend jusqu'à 30 images horodatées. Chaque image est limitée à 2 000 000 octets décodés et 4 mégapixels. Le laboratoire prend jusqu'à 1 500 annotations. Une seule opération Python est admise à la fois par processus serveur. Le 503 indique que le moteur est occupé ou indisponible. Le 504 indique qu'il a dépassé son délai. Les modèles deviennent actifs après l'entraînement complet des quatre classifieurs.

## Démarrage HTTPS local

Fournir un certificat PEM dont le nom ou l'adresse figure dans l'extension SAN, approuvé par le client, et sa clé privée PEM. Avec les deux chemins absolus, EduMind AI sert HTTPS sur 127.0.0.1 et accepte TLS 1.2 ou supérieur. Si les deux variables sont absentes, le lancement utilise HTTP local. Une configuration partielle empêche le démarrage. En HTTPS, le cookie de session porte l'attribut Secure, en plus de HttpOnly et SameSite=Strict.

```powershell
$env:EXAMWATCH_TLS_CERT = 'C:\ExamWatch-Private\tls-cert.pem'
$env:EXAMWATCH_TLS_KEY = 'C:\ExamWatch-Private\tls-key.pem'
node server.js
```

Ouvrir l'adresse HTTPS qui correspond au certificat et au port de l'instance. La recette automatisée génère un certificat temporaire avec OpenSSL et le fait approuver par le seul client Python de test. Pour la rejouer, renseigner EXAMWATCH_OPENSSL si OpenSSL est hors PATH, puis exécuter `python -m unittest discover -s tests -p test_https.py -v`.

## Permissions Windows

Depuis PowerShell, exécuter le contrôle sur le volume NTFS qui héberge les données avant usage. Inclure les répertoires des données et des sauvegardes, SQLite et ses fichiers auxiliaires présents, les clés MFA, audit et TLS, les archives et les artefacts ML. Le compte autorisé par défaut est celui qui exécute la commande. Passer `-ServiceSid` si le serveur utilise un autre compte.

```powershell
.\check-windows-acl.ps1 -LiteralPath @(
    'C:\ExamWatch-Private\Data',
    'C:\ExamWatch-Private\Data\examwatch.sqlite',
    'C:\ExamWatch-Private\Data\auth-mfa.key',
    'C:\ExamWatch-Private\tls-key.pem'
)
```

Le contrôle lit les ACL et les propriétaires. Il signale les chemins absents ou redirigés et les autorisations accordées à d'autres identités que le compte de service, SYSTEM et les administrateurs locaux. Il renvoie 1 si un chemin échoue. Vérifier chaque fichier sensible, les éventuelles règles explicites pouvant différer de celles du dossier. La recette `tests/test-windows-acl.ps1` utilise des fichiers temporaires.

## Administration des comptes

Avec un compte super administrateur et son code MFA, ouvrir **Administration des comptes** dans le menu. La liste affiche l'identifiant, le rôle, l'état actif et l'état d'inscription MFA. Les boutons de pagination parcourent les comptes par groupes de 100 au maximum.

**Créer un compte** demande un identifiant, un rôle et un mot de passe initial d'au moins 14 caractères. Un compte administrateur ou super administrateur doit ensuite être inscrit au MFA par l'opérateur local avec `node auth-admin.js --enroll-mfa nom`. L'indicateur **Inscrit** signifie qu'un enrôlement est enregistré.

**Modifier** permet de changer le rôle ou l'état. Tout changement effectif révoque les sessions du compte. **Révoquer les sessions** force une nouvelle connexion sans modifier ses droits. En cas d'action sur sa propre session, le super administrateur est ramené à la connexion. Le serveur préserve le dernier super administrateur actif inscrit au MFA.

La recette Chrome `node tests/browser_mfa.cjs` utilise une base et des comptes fictifs. Fournir Chrome via `EXAMWATCH_CHROME` et, si nécessaire, le chemin absolu vers le module Playwright Core via `EXAMWATCH_PLAYWRIGHT`.

## Consultation du journal d’audit

Le menu **Journal d’audit** est accessible aux super administrateurs, administrateurs et auditeurs. Il affiche les opérations métier du journal actif, de la plus récente à la plus ancienne. Chaque ligne indique son numéro, l’heure locale du navigateur, l’action, le compte et son rôle au moment de l’opération, la ressource et les détails disponibles.

**Entrées plus anciennes** et **Entrées plus récentes** parcourent les pages de 30 entrées. **Actualiser** revient aux dernières opérations. Les archives chiffrées et le journal d’authentification suivent leurs procédures distinctes. La commande de recette Chrome indiquée pour l’administration vérifie également cet écran.

## Historique des étudiants et des examens

L’archivage conserve la fiche et ses liens historiques, tout en retirant l’étudiant des nouvelles inscriptions. La suppression d’une fiche liée est refusée. Les événements de création, modification, archivage, restauration et placement font référence aux identifiants. Les champs d’identité demeurent hors du journal métier. Les exports de présence contrôlent le périmètre du surveillant et neutralisent les préfixes usuels de formule CSV.

Le matricule protège les imports qui partagent des lignes entre lots, y compris quand un fichier ajoute de nouveaux étudiants. Les imports anciens sans matricule restent compatibles. Les homonymes sans matricule demandent une vérification humaine.

## Revue locale des dépendances

L’interrogation OSV du 11 décembre 2026 a signalé des avis pour Pillow 12.0.0, la version historique installée dans le Python de travail. Pillow 13.0.0 n’a renvoyé aucun avis à cette date. Le minimum passe à 13.0.0. Les onze contrôles HTTP/ML et les deux tests du pipeline ont réussi avec cette version installée dans un dossier de test isolé. Le Python principal de la machine n’a pas été modifié. [Notes de publication Pillow 13](https://pillow.readthedocs.io/en/stable/releasenotes/13.0.0.html)

L’audit npm a renvoyé zéro avis pour les dépendances verrouillées. Le contrôle ciblé des fichiers suivis n’a relevé ni fichier de données versionné ni marqueur standard de clé privée, de jeton GitHub ou de clé AWS. Ce contrôle porte sur les fichiers suivis et les motifs vérifiés.
