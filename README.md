# n8n-helpdesk-project

HelpDesk IA : n8n + Baserow (ESGI, NoCode Avancé).

## Démarrage

Il faut Docker Desktop (démarré) et Node 24.

```bash
git clone <url-du-depot>
cd n8n-helpdesk-project
npm run all
```

`npm run all` fait tout en une commande :

1. crée le `.env` et la clé de chiffrement n8n s'ils n'existent pas,
2. démarre n8n, Baserow et Mailpit,
3. crée les tables Baserow et ajoute les données de démo,
4. importe les workflows dans n8n et les active.

Le premier lancement prend 5 à 10 minutes. On peut relancer la commande sans risque, rien n'est créé en double.
Pas besoin de `npm install`.

Pour l'IA, mettre une clé OpenRouter gratuite dans le `.env` (`OPENROUTER_API_KEY=...`), puis relancer `npm run all`.

À la première visite sur n8n, il faut créer le compte propriétaire.

| Service | URL |
|---|---|
| n8n | http://localhost:5678 |
| Formulaire (W1) | http://localhost:5678/form/534d3fdd-7508-4429-a9d7-dc2f097eae1a |
| Chat (W5) | http://localhost:5678/webhook/b7c1e2d4-5f60-4a8b-9c3d-2e1f0a9b8c7d/chat |
| Baserow | http://localhost:3000 (identifiants dans le `.env`) |
| Mailpit | http://localhost:8025 |

Autres commandes :

| Commande | Ce qu'elle fait |
|---|---|
| `npm run stop` | arrête les conteneurs |
| `npm run start` | les redémarre |
| `npm run seed` | remet les données de démo |
| `npm run check` | vérifie le code TypeScript (après un `npm install`) |

Pour tout effacer : `docker compose down`, puis supprimer les dossiers `n8n` et `baserow_data`.

## Captures

Formulaire de demande (W1) et chat sur la base de connaissance (W5) :

![Formulaire W1](docs/screenshots/w1-formulaire.png)
![Chat W5](docs/screenshots/w5-chat.png)

E-mail de validation envoyé au technicien (W2) et rapport du vendredi (W4) :

![Validation W2](docs/screenshots/w2-validation.png)
![Rapport W4](docs/screenshots/w4-rapport.png)

Tables Baserow : tickets, réponses et journal d'audit :

![Tickets](docs/screenshots/baserow-tickets.png)
![Replies](docs/screenshots/baserow-replies.png)
![AuditLog](docs/screenshots/baserow-auditlog.png)

## Workflows

- ~~W1 : Formulaire de demande & triage IA~~
- ~~W2 : Réponse assistée + validation humaine~~
- ~~W3 : SLA & relances~~
- ~~W4 : Rapport hebdomadaire~~
- ~~W5 : Assistant base de connaissance (bonus)~~
- ~~Workflow d'erreur global (Error Trigger)~~
- ~~SW : Sous-workflow de journalisation (AuditLog)~~ (appelé par W1, W2, W4, W5)

## Contraintes techniques

- ~~Valeurs métier hors des nœuds (variables d'environnement)~~
- ~~Structured Output Parser avec vrai JSON Schema~~
- ~~Basic LLM Chain pour la classification (pas d'agent)~~
- ~~Gestion des erreurs du fournisseur IA + branche de repli~~
- ~~onError différent selon le risque~~
- ~~Retry sur l'appel IA et les appels Baserow~~
- ~~Idempotence (pas de doublon)~~
- ~~Secrets dans les Credentials n8n / `.env.example`~~
- ~~Sous-workflow réutilisé par 2 workflows (entrées typées + Edit Fields final)~~ (SW)
- ~~Au moins 3 workflows automatiques en plus de W1~~ (W2, W3, W4)

## Livrables

- ~~`compose.yaml` + `.env.example`~~
- ~~Script d'installation / démarrage en une commande~~ (`npm run all`)
- ~~`workflows/*.json`~~ (W0 à W5, SW)
- ~~`docs/ARCHITECTURE.md`~~
- ~~`docs/PROMPTS.md`~~ (W1, W2, W4, W5)
- ~~`seed/` données + script rejouable~~ (schéma créé par `seed/schema.ts`)
- ~~README complet (démarrage, captures, fonctionnalités)~~
