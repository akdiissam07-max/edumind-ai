# Authentification locale et autorisations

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

Le journal couvre l'inscription MFA, le remplacement hors ligne, les connexions et les révocations, sans stocker de codes TOTP ou de mots de passe. L'audit métier exhaustif, la limitation persistante, la recette navigateur et la procédure HTTPS restent à vérifier avant un pilote.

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

La route authentifiée `GET /api/audit` est réservée aux super administrateurs, administrateurs et auditeurs. Elle renvoie les entrées récentes par identifiant décroissant et un curseur `next_before`. Exemple : `/api/audit?limit=30`, puis `/api/audit?limit=30&before=<next_before>`. La limite maximale est de 100. La consultation se fait par API dans ce lot.

| Actions journalisées | Ressource |
|---|---|
| `room.create`, `room.delete` | Salle |
| `exam.book`, `exam.allocate` | Examen |
| `exam.assign_proctor` | Examen et compte surveillant |
| `event.simulate`, `event.review` | Observation et examen. La revue inclut la décision. |
| `analysis.persist` | Analyse expérimentale et examen |

Chaque entrée conserve l'heure UTC, l'identifiant et le rôle de l'auteur, le type et l'identifiant de la ressource et, suivant l'action, le contexte structuré ci-dessus. Le journal n'inclut ni contenu libre de requête, ni nom d'étudiant, ni image, ni résultat de modèle, ni secret. Les identifiants des ressources sont des références historiques de la base, y compris après suppression d'une salle.

La mutation et son entrée réussissent ensemble dans SQLite. Un rollback, une opération refusée ou une affectation de surveillant déjà présente ne produisent pas d'entrée de succès. L'entraînement et l'annotation ML relèvent du stockage technique et restent en dehors de ce journal métier. La table n'a aucune route de modification et des déclencheurs rejettent ses mises à jour et suppressions directes. Les droits de l'opérateur de fichiers restent à contrôler. Le journal est inclus dans les instantanés SQLite. Une politique de rétention et un archivage protégés restent à définir avant déploiement réseau.
