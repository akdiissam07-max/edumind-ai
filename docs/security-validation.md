# Recette de sécurité et écarts

Référence de départ : 0ae2fb2. Le serveur continue d'écouter sur la boucle locale. Les tests utilisent des comptes fictifs, SQLite temporaire et un navigateur headless sur une instance isolée.

| Critère | Vérification et preuve |
|---|---|
| Connexion, mot de passe incorrect et MFA | Tests HTTP, Node et parcours Chrome avec code absent, incorrect, déjà utilisé et valide. |
| Stockage des secrets | Lecture du code scrypt et AES-256-GCM. Tests du vecteur TOTP, du stockage scellé, de la clé de restauration et du rejeu concurrent. |
| Sessions | Test Node de l'expiration. Tests HTTP de déconnexion, révocation, désactivation, changement de rôle, remplacement de mot de passe et récupération locale. |
| RBAC et périmètre des examens | Tests HTTP des rôles et du refus d'accéder à un examen ou à une observation non affectés. |
| Requêtes et CSRF | Tests HTTP existants de provenance étrangère, JSON invalide, taille et route inconnue. Les mutations exigent une origine locale concordante. |
| Accès SQLite | Paramètres des requêtes métier, avec tests de régression existants. |
| Budget de connexion | Tests Node du budget après réinitialisation du composant et de son plafond de délai. Test HTTP de réponse 429 et de continuité après redémarrage. |
| Sauvegarde et journal | Recettes SQLite, clé correcte et erronée, contrôle d'intégrité, restauration du journal, refus de cookies anciens et rollback des changements de comptes si l'audit échoue. |
| CSP et rendu | En-têtes de restriction inspectés. Le parcours Chrome couvre le formulaire de connexion. Les autres écrans restent à recetter. |
| HTTPS local | Certificat temporaire approuvé par le client de test, connexion MFA sous HTTPS, cookie Secure et rejet d'une origine HTTP. Le serveur refuse la configuration partielle. |
| Permissions Windows | Le contrôle ACL réussit sur un fichier privé et rejette un fichier lisible par Everyone et un chemin absent. Les chemins de déploiement restent à vérifier lors de l'installation. |
| Réponses d'erreur et limites ML | Masquage d'une erreur SQLite avec identifiant de requête, rejet d'un corps trop grand et d'un lot de 31 images. Test HTTP du 429 avec Retry-After. |
| CI | Vérification des dépendances et détection de secrets à automatiser. |

## API de gestion des comptes

- GET /api/auth/accounts : super administrateur uniquement. Liste paginée par after, jusqu'à 100 comptes, avec identifiant, nom de compte, rôle, état actif et présence d'un enrôlement MFA.
- POST /api/auth/accounts/update : super administrateur uniquement. account_id, et role ou enabled (booléen). La désactivation ou le changement de rôle invalide les sessions dans la même transaction que l'audit. Le dernier super administrateur actif avec MFA est protégé. Un compte réactivé doit se reconnecter. Une promotion administrateur impose le MFA.
- POST /api/auth/password : compte courant uniquement. current_password et new_password. Le mot de passe actuel est vérifié, le hachage renouvelé, toutes les sessions révoquées. L'enrôlement MFA est conservé. Une confirmation MFA fraîche sur cette opération privilégiée reste à étudier.

Le budget est limité à 30 tentatives globales par minute UTC pour cette instance locale. La base mémorise les compteurs entre redémarrages. Les répétitions pour un même identifiant soumis ajoutent un délai maximal de 400 ms, sans bannissement ciblé. Le plafond partagé peut être atteint par un autre client local. Cette limite ne constitue pas une stratégie réseau multi-utilisateur. Le journal actuel couvre les mutations métier disponibles et les événements d'authentification du lot.

## Couverture

La mesure Node V8 des neuf tests unitaires donne 81,06 % des lignes et 67,63 % des branches sur les modules instrumentés. Elle ne couvre pas le service HTTP exécuté par Python, ni le navigateur. Reproduction : node --experimental-test-coverage --test tests/auth.test.js tests/audit-retention.test.js tests/login-limiter.test.js.

Références : [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) et [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
