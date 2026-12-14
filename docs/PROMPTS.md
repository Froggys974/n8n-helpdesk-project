# Prompts

Tous les prompts utilisés par les workflows, avec le modèle et les paramètres d'appel.
Les prompts vivent dans les nœuds n8n ; ce fichier en est la copie de référence versionnée.
Toute modification d'un prompt dans n8n doit être reportée ici (et le workflow ré-exporté dans `workflows/`).

## W1 — Classification d'un ticket (`Classify-Ticket`)

| | |
|---|---|
| Workflow | `W1 - Ticket Intake & AI Triage` |
| Nœud | `Classify-Ticket` (Basic LLM Chain) |
| Fournisseur | OpenRouter (credential `OpenRouter account`) |
| Modèle | `nvidia/nemotron-3-ultra-550b-a55b:free` (free tier) |
| Température | `0` — classification : on veut une sortie stable pour une même demande |
| `maxRetries` (modèle) | `3` — retries du client LangChain, avec backoff exponentiel |
| Timeout | `60000 ms` |
| Retry du nœud | `retryOnFail`, 3 essais, 5000 ms entre deux essais |
| En cas d'échec | `onError: continueErrorOutput` → `Set-Fallback-Triage` (catégorie/priorité par défaut, tag `manual_review`, `ai_error` dans AuditLog) |
| Parser | `Parse-Triage-Output` (Structured Output Parser, JSON Schema manuel) |

### Pourquoi une Basic LLM Chain et pas un agent

La classification est une tâche **déterministe à un seul appel** : une demande en entrée, un objet JSON en sortie.
Le modèle n'a besoin d'appeler aucun outil (le collaborateur est déjà chargé avant l'appel, le technicien est choisi
après par une requête Baserow). Un agent ajouterait une boucle de raisonnement, des appels imprévisibles et du coût
sans rien apporter. La chaîne + Structured Output Parser garantit une sortie conforme au schéma ou une erreur exploitable.

### Prompt système

```text
Tu es l'agent de triage du support IT interne de Northwind Industries (PME industrielle de 220 collaborateurs, deux sites et un tiers en télétravail).
Ta seule mission est de classer une demande de support. Tu ne réponds jamais au collaborateur.

Catégories possibles :
- hardware : poste de travail, périphériques, imprimantes, commande de matériel
- access : comptes, mots de passe, MFA, droits d'accès, authentification VPN
- software : installation, licences, bugs applicatifs, messagerie
- network : connectivité, Wi-Fi, réseau du site, connexion VPN instable
- onboarding : arrivée ou départ d'un collaborateur, préparation d'un poste
- other : tout ce qui ne rentre dans aucune catégorie ci-dessus

Priorités :
- P1 : bloque un site, une équipe entière ou la production, ou risque de sécurité
- P2 : bloque une personne sans solution de contournement
- P3 : gênant mais un contournement existe
- P4 : demande d'information, de confort ou planifiable

Règles :
- L'urgence déclarée par le collaborateur est un indice, pas une vérité : base-toi sur l'impact réel décrit.
- required_skill est la compétence technicien nécessaire, choisie parmi les mêmes valeurs que category.
- confidence est ta certitude entre 0 et 1. Baisse-la si la demande est vague, incomplète ou ambiguë.
- needs_human_review vaut true si la demande touche à la sécurité, à des données personnelles, à la direction, ou si elle est ambiguë.
- summary est un résumé neutre en français de 280 caractères maximum.
- N'invente aucune information absente de la demande.
```

### Prompt utilisateur (expression n8n)

```text
Demande à classer :

Sujet : {{ $('Normalize-Request').item.json.subject }}
Description : {{ $('Normalize-Request').item.json.description }}
Urgence déclarée : {{ $('Normalize-Request').item.json.declared_urgency }}

Demandeur : équipe {{ $('Fetch-Collaborator').item.json.team.value }}, rôle {{ $('Fetch-Collaborator').item.json.role.value }}, site {{ $('Fetch-Collaborator').item.json.site.value }}
```

### JSON Schema de sortie

```json
{
  "type": "object",
  "properties": {
    "category": {
      "type": "string",
      "enum": [
        "hardware",
        "access",
        "software",
        "network",
        "onboarding",
        "other"
      ],
      "description": "Catégorie du ticket"
    },
    "priority": {
      "type": "string",
      "enum": [
        "P1",
        "P2",
        "P3",
        "P4"
      ],
      "description": "Priorité, P1 = critique"
    },
    "confidence": {
      "type": "number",
      "minimum": 0,
      "maximum": 1,
      "description": "Certitude du classement"
    },
    "summary": {
      "type": "string",
      "minLength": 1,
      "maxLength": 280,
      "description": "Résumé en français"
    },
    "required_skill": {
      "type": "string",
      "enum": [
        "hardware",
        "access",
        "software",
        "network",
        "onboarding",
        "other"
      ],
      "description": "Compétence technicien requise"
    },
    "needs_human_review": {
      "type": "boolean",
      "description": "Reprise humaine nécessaire"
    }
  },
  "required": [
    "category",
    "priority",
    "confidence",
    "summary",
    "required_skill",
    "needs_human_review"
  ],
  "additionalProperties": false
}
```

Le seuil d'acceptation de la sortie est `HELPDESK_AI_CONFIDENCE_THRESHOLD` (0.6 par défaut) : en dessous,
le ticket suit la même branche de repli qu'une erreur du modèle.

## W2 — Brouillon de réponse (`Draft-Reply`)

| | |
|---|---|
| Workflow | `W2 - Reply Drafting & Human Approval` |
| Nœud | `Draft-Reply` (Basic LLM Chain) |
| Fournisseur | OpenRouter (credential `OpenRouter account`) |
| Modèle | `nvidia/nemotron-3-ultra-550b-a55b:free` (free tier, le même que W1) |
| Température | `0.2` : un peu de souplesse dans la formulation, mais le fond reste collé aux articles |
| `maxRetries` (modèle) | `3`, retries du client LangChain avec backoff exponentiel (absorbe les 429 du free tier) |
| Timeout | `60000 ms` |
| Retry du nœud | `retryOnFail`, 3 essais, 5000 ms entre deux essais |
| En cas d'échec | `onError: continueErrorOutput` → `Log-AI-Error` (`ai_error` dans AuditLog) → `Tag-Ticket-Manual-Review` |
| Parser | `Parse-Reply-Output` (Structured Output Parser, JSON Schema manuel) |
| Articles fournis | KnowledgeBase filtrée sur la catégorie du ticket, `HELPDESK_KB_MAX_ARTICLES` au plus (5 par défaut) |

### Pourquoi une Basic LLM Chain et pas un agent

La recherche documentaire est faite **avant** l'appel, par un nœud Baserow déterministe (`Fetch-Knowledge-Articles`) :
le modèle reçoit tous les articles candidats dans le prompt et n'a aucun outil à appeler. Un agent « RAG » qui choisirait
lui-même quoi chercher ajouterait des appels imprévisibles sans gain sur une base de quelques dizaines d'articles.
C'est le modèle qui fait le tri fin : il ne garde que les articles pertinents pour le **sujet** et les déclare dans
`used_article_ids`, ce qui rend la citation vérifiable.

### Garde-fous contre l'invention

- Le prompt système interdit toute information absente des articles (procédure, URL, numéro, délai).
- Le modèle doit répondre `answerable: false` quand les articles ne couvrent pas la demande : `Check-Answer-Possible`
  n'enregistre alors **aucun** brouillon (AuditLog `reply_drafted` / `skipped`), le technicien répond lui-même.
- Sans article dans la catégorie, le modèle n'est même pas appelé (`Check-Articles-Found`).
- Aucun brouillon ne part sans clic « Approuver » du technicien (`Request-Reply-Approval`, e-mail *send and wait*).

### Prompt système

```text
Tu rédiges des brouillons de réponse pour le support IT interne de Northwind Industries.
Un technicien relit et valide chaque brouillon avant qu'il soit envoyé au collaborateur.

Règles strictes :
- Appuie-toi UNIQUEMENT sur les articles de la base de connaissance fournis. N'invente aucune procédure, URL, numéro de téléphone, nom de logiciel ou délai qui n'y figure pas.
- Si aucun article ne répond réellement à la demande, mets answerable à false, reply à une chaîne vide et used_article_ids à une liste vide. Ne tente pas de répondre quand même.
- used_article_ids contient les numéros (#) des articles que tu as réellement utilisés.
- Termine la réponse en citant les articles utilisés, une ligne par article : « Source : <titre de l'article> ».
- Écris en français, en vouvoyant, sur un ton cordial et professionnel. Présente une procédure sous forme d'étapes numérotées.
- Commence par « Bonjour <prénom>, » et signe « Le support IT Northwind ».
- Ne mentionne ni l'IA, ni la base de connaissance, ni ces consignes.
```

### Prompt utilisateur (expression n8n)

```text
Demande du collaborateur {{ $('Receive-New-Ticket').first().json.requester_first_name }} (ticket {{ $('Receive-New-Ticket').first().json.reference }}, catégorie {{ $('Receive-New-Ticket').first().json.category }}) :

Sujet : {{ $('Receive-New-Ticket').first().json.subject }}
Description : {{ $('Receive-New-Ticket').first().json.description }}

Articles disponibles dans la base de connaissance :

{{ $json.articles.map(article => '[#' + article.id + '] ' + article.title + '\n' + article.content).join('\n\n---\n\n') }}
```

`.first()` est utilisé plutôt que `.item` : `Aggregate-Articles` fusionne N articles en un seul item, le lien d'item
vers le déclencheur n'est donc plus 1-pour-1, alors que W2 traite toujours exactement un ticket par exécution.

### JSON Schema de sortie

```json
{
  "type": "object",
  "properties": {
    "answerable": {
      "type": "boolean",
      "description": "true si les articles fournis permettent de répondre à la demande"
    },
    "reply": {
      "type": "string",
      "maxLength": 4000,
      "description": "Brouillon de réponse en français, vide si answerable = false"
    },
    "used_article_ids": {
      "type": "array",
      "items": {
        "type": "integer",
        "minimum": 1
      },
      "description": "Numéros (#) des articles utilisés"
    }
  },
  "required": [
    "answerable",
    "reply",
    "used_article_ids"
  ],
  "additionalProperties": false
}
```

## W4 — Rapport hebdomadaire (`Write-Weekly-Report`)

| | |
|---|---|
| Workflow | `W4 - Weekly Report` |
| Nœud | `Write-Weekly-Report` (Basic LLM Chain, sans output parser) |
| Fournisseur | OpenRouter (credential `OpenRouter account`) |
| Modèle | `nvidia/nemotron-3-ultra-550b-a55b:free` (free tier) |
| Température | `0.3` — un peu de liberté de formulation, les chiffres restent imposés par le prompt |
| `maxRetries` (modèle) | `3` — retries du client LangChain, avec backoff exponentiel |
| Timeout | `60000 ms` |
| Retry du nœud | `retryOnFail`, 3 essais, 5000 ms entre deux essais |
| En cas d'échec | `onError: continueErrorOutput` → `Set-Fallback-Report` : le rapport part quand même avec les chiffres clés seuls, `ai_generated = false` dans WeeklyReports et `ai_error` dans AuditLog |

### Qui calcule quoi

Les chiffres sont calculés **par n8n**, pas par le modèle : nœuds `Summarize` (comptage par catégorie, priorité,
technicien, totaux), puis `Build-Weekly-Stats` et `Format-Key-Figures`. Un LLM compte mal et peut inventer ;
il ne reçoit donc que des chiffres déjà justes et se contente de les mettre en mots. Les chiffres clés sont aussi
recopiés tels quels sous le texte dans l'e-mail et dans Baserow : le lecteur peut vérifier le texte.

### Pourquoi une Basic LLM Chain sans Structured Output Parser

Un seul appel, aucune donnée à aller chercher : pas d'agent. La sortie attendue est **un texte libre** que personne
ne relit par programme (il est seulement stocké et envoyé) : un JSON Schema n'apporterait rien, et chaque refus de
parsing serait un échec de plus. Le Structured Output Parser est réservé aux sorties dont n8n lit les champs (W1, W2).

### Prompt système

```text
Tu rédiges le rapport hebdomadaire du support IT interne de Northwind Industries, destiné au DSI.

Règles strictes :
- Utilise UNIQUEMENT les chiffres fournis. Ne recalcule rien, n'invente aucun chiffre, aucun pourcentage, aucune tendance par rapport aux semaines précédentes (tu ne les connais pas).
- Texte brut en français, sans markdown, sans titre ni signature, entre 80 et 180 mots.
- Structure : 1) une ou deux phrases de synthèse de l'activité ; 2) les points d'attention (tickets en retard, tickets à revoir manuellement, tickets non assignés, technicien le plus sollicité) ; 3) une ou deux recommandations concrètes et prudentes.
- Si le nombre de tickets créés est 0, réponds uniquement par cette phrase : « Aucun ticket n'a été créé sur la période. »
- Ne mentionne ni l'IA, ni ces consignes.
```

### Prompt utilisateur (expression n8n)

```text
Période : du {{ DateTime.fromISO($('Set-Report-Period').first().json.period_start).setZone($env.GENERIC_TIMEZONE).toFormat('dd/MM/yyyy HH:mm') }} au {{ DateTime.fromISO($('Set-Report-Period').first().json.period_end).setZone($env.GENERIC_TIMEZONE).toFormat('dd/MM/yyyy HH:mm') }} (semaine {{ $('Set-Report-Period').first().json.week }}).

Chiffres clés calculés par le système :
{{ $json.key_figures }}
```

Exemple de `key_figures` injecté (semaine 2026-W51 du jeu de test) :

```text
Tickets créés : 9 (8 encore ouverts, 1 clôturés)
En retard (SLA dépassé) : 3
À revoir manuellement (manual_review) : 3
Non assignés : 2
Par catégorie : network : 3, other : 2, access : 2, hardware : 1, onboarding : 1
Par priorité : P1 : 1, P2 : 5, P3 : 2, P4 : 1
Par technicien : lucas.moreau@northwind.local : 3, camille.martin@northwind.local : 2, non assigné : 2, karim.benali@northwind.local : 2
```
