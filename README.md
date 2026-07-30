# Smoothify 👔

**Le feedback à chaud, mais en réunion.**

Vous pensez « quel abruti ». Smoothify écrit « je me permets de revenir vers toi sur un point de
vigilance ». C'est gratuit, satirique, et ça ne sert absolument à rien.

Un mini-site qui transforme n'importe quel feedback à chaud — traduction corporate de ce que vous avez
réellement tapé — en message professionnel courtois, en se moquant au passage du jargon d'entreprise et
des anglicismes de bureau.

## Ce qu'il y a dedans

- **7 registres** : Corporate standard, LinkedIn inspirant, Consultant en transformation,
  RH bienveillant, Startup nation, Jean-Pierre du digital, Administration française.
- **3 doses de jargon** : de « Sobre » à « Séminaire à La Baule ».
- **Jargonomètre** : le résultat surligne les termes creux et compte les anglicismes.
- **Mode dégradé** : sans clé IA (ou si le modèle tombe), un dictionnaire maison reformule quand même.
  Le site n'affiche jamais d'erreur sèche.
- **Zéro stockage** : aucun message n'est écrit sur disque ni en base.

## Stack

Node 20 + Express, front en HTML/CSS/JS sans build ni framework. Trois fournisseurs possibles, tous en
API compatible OpenAI : Mistral, OpenRouter (catalogue gratuit) ou xAI.

```
server.js          serveur Express + API
lib/ai.js          appel du modèle (OpenRouter ou xAI) + repli
lib/registers.js   les 7 registres et les prompts système
lib/fallback.js    reformulation hors-ligne (dictionnaire + gabarits)
public/            le site
render.yaml        déploiement Render
```

## Lancer en local

```bash
npm install
cp .env.example .env      # facultatif : sans clé, le mode dégradé prend le relais
npm start                 # http://localhost:3000
```

Node ≥ 20 est requis (le projet utilise `fetch` natif et les modules ES).

## Brancher l'IA gratuitement

Trois options, une seule clé suffit. Si plusieurs sont présentes, l'ordre de priorité est
**Mistral, puis OpenRouter, puis xAI** — `AI_PROVIDER` (`mistral` | `openrouter` | `xai`) force le choix
sans avoir à supprimer une clé.

### Option 1 — Mistral (La Plateforme)

1. Créez une clé sur [console.mistral.ai](https://console.mistral.ai).
2. Renseignez `MISTRAL_API_KEY`.

Le modèle est `mistral-small-latest`, alias maison de Mistral qui suit toujours la dernière version de
Small : rien à changer quand la suivante sort. Pour figer une version précise, passez son identifiant
exact dans `AI_MODEL`.

Mistral propose un palier gratuit sur La Plateforme, soumis à des limites de débit et à une
vérification du compte — à confirmer sur leur page de tarifs, elle bouge.

### Option 2 — OpenRouter (catalogue entièrement gratuit)

1. Créez un compte sur [openrouter.ai](https://openrouter.ai).
2. Générez une clé dans **Settings → Keys**.
3. Renseignez `OPENROUTER_API_KEY`.

Aucun modèle n'est codé en dur : au premier appel, le serveur interroge le catalogue OpenRouter et
sélectionne en trois temps.

1. **Tarif nul** sur le prompt et la complétion.
2. **Modalité `text -> text`** telle que déclarée par le fournisseur. Le catalogue gratuit contient
   aussi de la génération d'images, de musique et de vidéo : ces modèles acceptent volontiers une
   requête de chat pour ne jamais y répondre. C'est le filtre qui compte le plus.
3. **Famille**, dans l'ordre : Grok, puis Gemini/Gemma, Llama, DeepSeek, Mistral, Qwen, GPT, Claude.
   La taille du contexte ne départage qu'en dernier recours — sur un catalogue gratuit, c'est un
   mauvais indicateur de qualité conversationnelle.

Le choix est mis en cache six heures. Si le modèle retenu est déprécié ou ne répond pas, l'appel échoue
une fois, le serveur l'écarte et retente immédiatement avec le suivant : six heures d'écart pour une
dépréciation, trente minutes pour une absence de réponse, qui peut être passagère. Aucune intervention
n'est nécessaire. `GET /api/modeles` montre le catalogue vu par le serveur, le modèle retenu et ceux
qui ont été écartés.

Pour figer un modèle précis, renseignez `AI_MODEL` : la découverte automatique est alors désactivée,
y compris la bascule en cas de dépréciation.

### Option 3 — API xAI directe

1. Compte sur [console.x.ai](https://console.x.ai), puis une clé API.
2. Renseignez `XAI_API_KEY`. xAI n'expose pas de catalogue équivalent : le modèle est `grok-4.3` par
   défaut, ou celui que vous fixez avec `AI_MODEL`.

xAI offre des crédits à l'inscription ; au-delà, c'est facturé. Si les deux clés sont présentes,
OpenRouter gagne.

### Variables d'environnement

| Variable             | Obligatoire | Rôle                                                        |
| -------------------- | ----------- | ----------------------------------------------------------- |
| `MISTRAL_API_KEY`    | non\*       | Clé Mistral — prioritaire sur les autres                     |
| `OPENROUTER_API_KEY` | non\*       | Clé OpenRouter (catalogue gratuit et découverte automatique) |
| `XAI_API_KEY`        | non\*       | Clé xAI, utilisée si OpenRouter est absent                   |
| `AI_PROVIDER`        | non         | Force `mistral`, `openrouter` ou `xai`                       |
| `AI_MODEL`           | non         | Fige un modèle et désactive la découverte automatique        |
| `PUBLIC_URL`         | non         | URL du site, envoyée dans les en-têtes OpenRouter            |
| `PORT`               | non         | Port d'écoute (fourni par Render)                            |

\* Sans aucune clé, le site tourne en mode dégradé — il fonctionne, il est juste moins drôle.

## Déployer sur Render

### Via le Blueprint (le plus simple)

1. Poussez ce dépôt sur GitHub.
2. Sur [Render](https://render.com) : **New → Blueprint**, sélectionnez le dépôt. Le `render.yaml` est
   détecté automatiquement (plan `free`, région Francfort, health check sur `/api/sante`).
3. Render demande les valeurs marquées `sync: false` : collez votre `OPENROUTER_API_KEY`, laissez le
   reste vide.
4. **Apply**. Le premier déploiement prend une poignée de minutes.

### À la main

**New → Web Service**, puis :

- Runtime : `Node`
- Build command : `npm install`
- Start command : `npm start`
- Health check path : `/api/sante`
- Environment : ajoutez `OPENROUTER_API_KEY` (et `NODE_VERSION` = `20`)

Une fois en ligne, renseignez `PUBLIC_URL` avec l'URL Render définitive.

> Le plan gratuit Render met le service en veille après ~15 minutes d'inactivité : la première visite
> peut mettre 30 à 50 secondes à répondre. C'est normal, et thématiquement cohérent avec un service
> support d'entreprise.

## API

| Méthode | Route             | Description                                              |
| ------- | ----------------- | -------------------------------------------------------- |
| `GET`   | `/api/registres`  | Liste des registres + état de l'IA                        |
| `GET`   | `/api/sante`      | Health check (fournisseur et modèle actifs)               |
| `GET`   | `/api/diagnostic` | Appel de test réel : remonte l'erreur exacte du fournisseur |
| `GET`   | `/api/modeles`    | Modèles gratuits du catalogue, modèle retenu, modèles écartés |
|         |                   | (les fournisseurs sans catalogue renvoient simplement le modèle utilisé) |
| `POST`  | `/api/convertir`  | `{ texte, registre, intensite }` → `{ resultat, mode }`   |

```bash
curl -X POST http://localhost:3000/api/convertir \
  -H 'Content-Type: application/json' \
  -d '{"texte":"Ton fichier Excel est une catastrophe","registre":"consultant","intensite":3}'
```

Limites : 600 caractères par message, 40 conversions par heure et par IP (le quota gratuit du
fournisseur n'est pas extensible à l'infini).

## Dépannage : le site répond toujours en mode dégradé

Ouvrez `/api/diagnostic` : il déclenche un vrai appel au modèle et renvoie l'erreur exacte du
fournisseur. Les causes, par fréquence :

| Ce que dit le diagnostic | Cause | Correctif |
| --- | --- | --- |
| `"etape":"configuration"` | La clé n'est pas visible par le processus | Nom de variable exact, puis **redéployer** — Render ne recharge pas l'environnement d'un service déjà démarré |
| `404 ... No endpoints found matching your data policy` | Les modèles `:free` exigent d'autoriser l'entraînement sur vos prompts | Activer l'option sur `openrouter.ai/settings/privacy` |
| `400 ... is not a valid model ID` / `deprecated` | Le modèle a été retiré du catalogue | Rien à faire : le serveur bascule seul, sauf si `AI_MODEL` fige le choix |
| `401 ... No auth credentials` | Clé fausse, révoquée, ou espace parasite collé avec | Régénérer la clé |
| `429 ... Rate limit exceeded` | Quota gratuit épuisé | Attendre le lendemain, ou débloquer le palier supérieur |
| `budget de tokens épuisé avant la réponse` | Modèle à raisonnement qui consomme tout avant d'écrire | Augmenter `max_tokens` dans `lib/ai.js`, ou choisir une variante sans raisonnement |
| `Le modèle a dépassé son temps de parole` | Modèle gratuit saturé, ou pas fait pour la conversation | Rien à faire : le serveur l'écarte trente minutes et bascule |

Les mêmes messages sont écrits dans les logs Render, préfixés `[smoothify] échec IA:`.

`AI_API_URL` et `AI_CATALOG_URL` permettent de pointer vers un serveur compatible OpenAI quelconque —
pratique pour rejouer une panne sans clé réelle, comme le fait le faux fournisseur utilisé en
développement.

## Personnaliser

- **Ajouter un registre** : une entrée dans `REGISTERS` (`lib/registers.js`) suffit — le front se met à
  jour tout seul via `/api/registres`. Pensez à ajouter les gabarits correspondants dans
  `lib/fallback.js` pour que le mode dégradé suive.
- **Changer le ton** : tout se joue dans `buildSystemPrompt()`.
- **Enrichir le jargonomètre** : les listes `JARGON` et `ANGLICISMES` dans `public/app.js`.

## Garde-fous

Le prompt système interdit tout gros mot en sortie et refuse de reformuler les messages visant une
personne pour son origine, sa religion, son genre, son orientation ou son handicap : le modèle répond
alors par un refus poli et absurdement corporate. La blague porte sur la novlangue d'entreprise, pas sur
les gens.

## Licence

MIT. Inspiré par les innombrables mails qu'on aurait mieux fait de ne pas envoyer.
