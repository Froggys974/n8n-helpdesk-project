# Architecture

## Schéma

![Schéma de l'architecture](architecture.png)

Le fichier source est [architecture.drawio](architecture.drawio), il s'ouvre avec draw.io.

Tout tourne dans Docker :

- n8n fait tourner les workflows (port 5678).
- Baserow stocke les données (port 3000).
- Mailpit est un faux serveur mail : tous les e-mails envoyés arrivent sur http://localhost:8025.
- Seule l'IA est en dehors : OpenRouter, avec un modèle gratuit.

## Les tables

| Table | Ce qu'on y met |
|---|---|
| Collaborators | les employés qui peuvent ouvrir un ticket |
| Technicians | les techniciens, leurs compétences et leur nombre de tickets ouverts |
| KnowledgeBase | les articles d'aide (VPN, mot de passe, imprimante...) |
| Tickets | les tickets, liés au collaborateur et au technicien |
| Replies | les brouillons de réponse et leur statut (draft, approved, rejected) |
| AuditLog | une ligne par décision automatique (triage, réponse envoyée, relance...) |
| WeeklyReports | le rapport de chaque semaine |

Les 6 premières viennent du sujet. On a ajouté WeeklyReports pour garder les rapports de W4.
Les tables sont créées par `seed/schema.ts` et remplies par `seed/seed.ts`.

## Comment ça marche

### W1 : formulaire et triage

Un collaborateur remplit le formulaire : e-mail, sujet, description, urgence.

1. n8n cherche le collaborateur dans Baserow. S'il n'existe pas, le workflow s'arrête et l'admin reçoit un mail.
2. Si ce collaborateur a déjà un ticket ouvert avec le même sujet aujourd'hui, on ajoute la description à ce ticket au lieu d'en créer un autre.
3. L'IA donne la catégorie, la priorité et un résumé. Si elle plante ou si elle n'est pas sûre (confiance sous 0.6), le ticket passe en `other` / `P3` avec le tag `manual_review`.
4. n8n choisit le technicien disponible qui a la bonne compétence et le moins de tickets ouverts.
5. Le ticket est créé. Le demandeur reçoit un accusé de réception, le technicien reçoit le ticket (avec `[URGENT P1]` dans le sujet si c'est un P1).
6. W1 lance W2 et n'attend pas qu'il finisse.

### W2 : brouillon et validation

1. n8n lit les articles de la même catégorie que le ticket.
2. L'IA écrit un brouillon avec ces articles seulement. Si aucun article ne répond, il n'y a pas de brouillon.
3. Le brouillon est enregistré dans Replies avec le statut `draft`.
4. Le technicien reçoit un mail avec deux boutons, Approuver et Rejeter. W2 attend son clic.
5. Approuvé : la réponse part au demandeur. Rejeté : rien n'est envoyé.

### W3 : relances SLA

Toutes les heures, n8n lit les tickets ouverts. Si l'échéance est passée ou arrive dans moins d'une heure :

- le ticket passe en `late`,
- le technicien reçoit une relance (l'admin si personne n'est assigné),
- une ligne est ajoutée dans AuditLog.

Un ticket déjà `late` n'est pas relancé une deuxième fois.

### W4 : rapport de la semaine

Le vendredi à 17h (ou à la main pour la démo) :

1. n8n prend les tickets des 7 derniers jours et les compte : total, par catégorie, par priorité, par technicien.
2. L'IA écrit un petit texte à partir de ces chiffres.
3. Le rapport est enregistré dans WeeklyReports et envoyé au DSI. Si l'IA plante, il part avec les chiffres seuls.

### W5 : chat sur la base de connaissance (bonus)

1. Un petit modèle trie le message : question IT, bonjour, question sur l'assistant, hors sujet ou tentative de manipulation. Seules les questions IT vont plus loin, les autres reçoivent une réponse toute faite.
2. n8n lit tous les articles et l'IA répond avec.
3. n8n ajoute sous la réponse les titres des articles utilisés.
4. Si rien ne répond à la question, ou si l'IA plante, le chat donne le lien du formulaire de ticket.

### SW : journal d'audit

Sous-workflow appelé par W1, W2, W4 et W5. Il écrit une ligne dans AuditLog.

| Entrée | Type | Contenu |
|---|---|---|
| ticket_id | number | id du ticket, vide s'il n'y en a pas (W4, W5) |
| action | string | triaged, reply_sent, weekly_report, kb_answer, ai_error... |
| outcome | string | success, failure ou skipped |
| details | object | le détail de la décision |
| source_workflow | string | le workflow qui appelle |
| source_execution_id | string | l'exécution qui appelle |

Il renvoie `logged`, `audit_id` et `error`. Si l'écriture rate, il renvoie `logged = false` et le workflow appelant continue.

### W0 : erreurs

Si un workflow plante, W0 envoie un mail à l'admin avec le nom du workflow et l'erreur.

## Nos choix

### Les valeurs sont dans `.env`

Seuil de confiance, durées SLA, statuts, adresses mail... sont lus avec `$env.HELPDESK_...`. On peut les changer sans toucher aux workflows. Le sujet parle de `$vars`, mais les variables n8n demandent une licence payante.

### Pas d'agent IA

Chaque appel IA fait une seule chose et les données sont lues avant par des nœuds Baserow. Un agent ferait des appels en plus pour rien. Les prompts sont dans [PROMPTS.md](PROMPTS.md).

### Un schéma JSON quand n8n lit la réponse

W1, W2 et W5 utilisent un Structured Output Parser, car la suite du workflow lit les champs (catégorie, priorité, articles utilisés). W4 renvoie juste du texte.

### L'IA ne compte pas

Dans W4, les chiffres sont calculés par des nœuds Summarize, l'IA les met seulement en phrases. Dans W5, c'est n8n qui ajoute les sources sous la réponse, pas l'IA. Il n'y a aucun nœud Code.

### Un humain valide chaque réponse

W2 attend le clic du technicien avant d'envoyer quoi que ce soit au demandeur.

### Les erreurs sont traitées selon le risque

| Quoi | Ce qu'on fait |
|---|---|
| Appel IA | 3 essais, puis une solution de repli (ticket en `manual_review`, rapport sans texte, message d'excuse) |
| Créer le ticket, enregistrer le brouillon, envoyer la réponse validée | 3 essais, puis arrêt et mail à l'admin |
| Mails de notification, journal d'audit | on continue, ça ne doit pas bloquer le ticket |

### Pas de doublon si on relance

W1 complète le ticket du jour au lieu d'en créer un deuxième. W3 ne relance pas un ticket déjà `late`. W4 met à jour la ligne de la semaine. Les scripts `seed/` et `npm run all` peuvent être relancés sans rien créer en double.
