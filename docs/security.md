# Authentification locale et autorisations

Le serveur écoute sur l'adresse de boucle locale. Les routes API exigent une session par défaut. Le fichier HTML et ses ressources publiques permettent d'afficher l'écran de connexion. La base contient des mots de passe dérivés avec scrypt, des sels indépendants, des empreintes de jetons, les expirations et les affectations. Les sessions expirent après huit heures et la déconnexion révoque le jeton en base. Le cookie est HttpOnly et SameSite=Strict. Les écritures HTTP exigent une origine locale identique et un corps JSON. La limite de tentatives de connexion est de 30 par minute et par processus local.

## Premier compte

Dans le dépôt, sous PowerShell, choisir une phrase secrète d'au moins 14 octets. Remplacer « administrateur » par le nom souhaité. Le programme lit la phrase sur l'entrée standard et refuse de créer un premier compte si un compte existe déjà.

```powershell
$secret = Read-Host -MaskInput 'Phrase secrète du premier compte'
try { $secret | node auth-admin.js administrateur } finally { Remove-Variable secret }
npm start
```

Ouvrir http://localhost:3100. Pour une autre base, définir EXAMWATCH_DATA_DIR avant le provisionnement et le lancement. Les comptes supplémentaires et affectations passent par les routes ci-dessous.

| Opération | Super administrateur | Administrateur | Responsable des examens | Surveillant | Auditeur |
|---|---|---|---|---|---|
| État et résultats de revue | Tous | Tous | Tous | Examens affectés | Lecture sans fiches étudiantes |
| Créer un compte | Oui | | | | |
| Gérer examens, créer salles, affecter étudiants et surveillants | Oui | Oui | Oui | | |
| Supprimer une salle | Oui | Oui | | | |
| Annotation et entraînement | Oui | Oui | | | |
| Analyse, simulation et revue | Oui | Oui | | Examens affectés | |

- POST /api/auth/login avec username et password. Le cookie est renvoyé avec le profil.
- GET /api/auth/me, puis POST /api/auth/logout avec un objet JSON vide.
- POST /api/auth/accounts avec username, role et password. Rôles acceptés : superadmin, admin, exam_manager, proctor, auditor. Nom en minuscules de 3 à 40 caractères.
- POST /api/auth/assign avec session_id et account_id. Le compte doit être un surveillant.

Les rôles et l'affectation sont contrôlés côté serveur. Le journal couvre les connexions, déconnexions, créations de comptes et affectations de surveillants. Avant un pilote, il reste à ajouter MFA administrateur, réinitialisation sécurisée, désactivation des comptes, gestion de toutes les sessions, audit métier complet, rotation/rétention des journaux, sauvegarde/restauration, limitation persistante et procédure HTTPS.
