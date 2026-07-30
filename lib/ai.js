// Accès au modèle de langage, en gratuit.
//
// Deux chemins possibles, dans cet ordre :
//   1. Mistral (La Plateforme)                 -> MISTRAL_API_KEY
//   2. OpenRouter + un modèle en ":free"       -> OPENROUTER_API_KEY
//   3. l'API xAI directe                       -> XAI_API_KEY
// AI_PROVIDER (mistral|openrouter|xai) force le choix quand plusieurs clés existent.
// Si aucune clé n'est présente, l'appelant bascule sur le mode dégradé (lib/fallback.js).

const PROVIDERS = {
  mistral: {
    url: 'https://api.mistral.ai/v1/chat/completions',
    // Alias maison de Mistral : suit toujours la dernière version de Small,
    // donc rien à changer ici quand la suivante sort.
    defaultModel: 'mistral-small-latest',
    keyEnv: 'MISTRAL_API_KEY',
  },
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    catalogUrl: 'https://openrouter.ai/api/v1/models',
    // Dernier recours seulement : en temps normal le modèle est découvert dans
    // le catalogue. Les identifiants gratuits sont dépréciés régulièrement.
    defaultModel: 'x-ai/grok-4.3:free',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  xai: {
    url: 'https://api.x.ai/v1/chat/completions',
    defaultModel: 'grok-4.3',
    keyEnv: 'XAI_API_KEY',
  },
};

// Ordre de préférence quand plusieurs clés cohabitent. AI_PROVIDER force la main.
const ORDRE = ['mistral', 'openrouter', 'xai'];

export function resolveProvider() {
  const impose = process.env.AI_PROVIDER;
  if (impose) {
    const p = PROVIDERS[impose];
    return p && process.env[p.keyEnv] ? { name: impose, ...p } : null;
  }
  for (const nom of ORDRE) {
    if (process.env[PROVIDERS[nom].keyEnv]) return { name: nom, ...PROVIDERS[nom] };
  }
  return null;
}

// Catalogue des modèles gratuits, rafraîchi au plus une fois toutes les six heures.
const CATALOGUE_TTL = 6 * 60 * 60 * 1000;
let catalogue = { modeles: [], choisi: null, expire: 0 };

export function oublierCatalogue() {
  catalogue = { modeles: [], choisi: null, expire: 0 };
}

// Modèles mis de côté après un échec : le catalogue continue parfois de lister
// un modèle déprécié, et un modèle qui ne répond pas est inutilisable ici.
// Une dépréciation est durable, une lenteur peut être passagère — d'où deux durées.
const ECART_DEPRECIATION = 6 * 60 * 60 * 1000;
const ECART_LENTEUR = 30 * 60 * 1000;
const perimes = new Map();

function ecarter(id, duree) {
  perimes.set(id, Date.now() + duree);
}

function estEcarte(id) {
  const jusqua = perimes.get(id);
  if (!jusqua) return false;
  if (Date.now() > jusqua) {
    perimes.delete(id);
    return false;
  }
  return true;
}

export function modelesEcartes() {
  return [...perimes]
    .filter(([id]) => estEcarte(id))
    .map(([id, jusqua]) => ({ id, jusqua: new Date(jusqua).toISOString() }));
}

// Un modèle est gratuit si son tarif prompt ET complétion vaut zéro.
function estGratuit(m) {
  const p = m?.pricing;
  return Number(p?.prompt) === 0 && Number(p?.completion) === 0;
}

// Le catalogue gratuit ne contient pas que des modèles de conversation : on y
// trouve aussi de la génération d'images, de musique ou de la vidéo, qui
// acceptent volontiers une requête de chat pour ne jamais y répondre. Le seul
// critère fiable est la modalité déclarée par le fournisseur.
function ecritDuTexte(m) {
  const archi = m?.architecture ?? {};
  const entrees = archi.input_modalities ?? [];
  const sorties = archi.output_modalities ?? [];

  if (sorties.length) return sorties.includes('text') && (!entrees.length || entrees.includes('text'));
  if (typeof archi.modality === 'string') return /^text.*->.*text/.test(archi.modality);
  return false;
}

export async function modelesGratuits({ force = false } = {}) {
  const provider = resolveProvider();
  if (!provider?.catalogUrl) return [];
  if (!force && catalogue.modeles.length && Date.now() < catalogue.expire) return catalogue.modeles;

  const response = await fetch(process.env.AI_CATALOG_URL || provider.catalogUrl, {
    headers: { Authorization: `Bearer ${process.env[provider.keyEnv]}` },
  });
  if (!response.ok) {
    throw new AIError(`Catalogue indisponible (${response.status})`, 502);
  }

  const payload = await response.json();
  const gratuits = (payload?.data ?? []).filter(estGratuit);

  // Si le catalogue ne déclare aucune modalité (format inattendu), on garde tout
  // plutôt que de se retrouver sans aucun candidat.
  const conversationnels = gratuits.filter(ecritDuTexte);
  const modeles = (conversationnels.length ? conversationnels : gratuits)
    .map((m) => ({ id: m.id, nom: m.name, contexte: m.context_length ?? 0 }))
    .sort((a, b) => b.contexte - a.contexte);

  catalogue = { modeles, choisi: catalogue.choisi, expire: Date.now() + CATALOGUE_TTL };
  return modeles;
}

// Grok d'abord — c'est l'esprit du projet — puis les familles généralistes
// connues. Le contexte le plus grand ne départage qu'en dernier recours : sur un
// catalogue gratuit, c'est un mauvais indicateur de qualité conversationnelle.
const FAMILLES = [
  /^x-ai\//,
  /^(google\/gemini|google\/gemma)/,
  /^(meta-llama|meta)\//,
  /^deepseek\//,
  /^mistralai\//,
  /^qwen\//,
  /^openai\//,
  /^anthropic\//,
];

// Ceinture et bretelles : même déclarés « text->text », ces modèles ne sont pas
// faits pour rédiger un mail.
const SPECIALISES = /(vision|embed|coder?|guard|rerank|tts|whisper|image|music|audio|video|lyria|imagen|veo|dall|flux|stable-diffusion)/i;

function preferer(modeles) {
  const candidats = modeles.filter((m) => !estEcarte(m.id) && !SPECIALISES.test(m.id));
  const pool = candidats.length ? candidats : modeles.filter((m) => !estEcarte(m.id));

  for (const famille of FAMILLES) {
    const trouve = pool.find((m) => famille.test(m.id));
    if (trouve) return trouve;
  }
  return pool[0] ?? null;
}

export async function choisirModele({ force = false } = {}) {
  if (process.env.AI_MODEL) return { id: process.env.AI_MODEL, origine: 'AI_MODEL' };

  const provider = resolveProvider();
  if (!provider?.catalogUrl) return { id: provider?.defaultModel, origine: 'défaut' };

  if (!force && catalogue.choisi && Date.now() < catalogue.expire) {
    return { id: catalogue.choisi, origine: 'catalogue (cache)' };
  }

  try {
    const retenu = preferer(await modelesGratuits({ force }));
    if (retenu) {
      catalogue.choisi = retenu.id;
      return { id: retenu.id, origine: 'catalogue' };
    }
  } catch {
    // Catalogue injoignable : on tente quand même le dernier recours.
  }
  return { id: provider.defaultModel, origine: 'défaut (catalogue injoignable)' };
}

export function aiStatus() {
  const provider = resolveProvider();
  if (!provider) return { enabled: false, provider: null, model: null };
  const auto = provider.catalogUrl ? 'auto (découverte au premier appel)' : provider.defaultModel;
  return {
    enabled: true,
    provider: provider.name,
    model: process.env.AI_MODEL || catalogue.choisi || auto,
  };
}

export class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'AIError';
    this.status = status;
  }
}

// Un modèle gratuit peut être déprécié du jour au lendemain, ou simplement ne
// jamais répondre. Dans les deux cas on l'écarte et on retente avec le suivant.
const MODELE_PERIME = /deprecat|not a valid model|no endpoints found for|is not available/i;

export async function askModele({ system, user, timeoutMs = 25000 }) {
  const provider = resolveProvider();
  if (!provider) throw new AIError('Aucun fournisseur IA configuré', 503);

  const choix = await choisirModele();
  try {
    return await appeler({ provider, model: choix.id, system, user, timeoutMs });
  } catch (error) {
    const perime = MODELE_PERIME.test(error.message ?? '');
    const muet = error.status === 504;
    if (process.env.AI_MODEL || (!perime && !muet)) throw error;

    console.warn(
      `[smoothify] modèle ${choix.id} ${perime ? 'périmé' : 'sans réponse'}, recherche d'un remplaçant`,
    );
    ecarter(choix.id, perime ? ECART_DEPRECIATION : ECART_LENTEUR);
    catalogue.choisi = null;
    const secours = await choisirModele({ force: true });
    if (secours.id === choix.id) throw error;

    console.warn(`[smoothify] bascule sur ${secours.id}`);
    return appeler({ provider, model: secours.id, system, user, timeoutMs });
  }
}

async function appeler({ provider, model, system, user, timeoutMs }) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${process.env[provider.keyEnv]}`,
  };

  // OpenRouter demande ces en-têtes pour attribuer le trafic (et rester dans le quota gratuit).
  if (provider.name === 'openrouter') {
    headers['HTTP-Referer'] = process.env.PUBLIC_URL || 'https://smoothify.onrender.com';
    headers['X-Title'] = 'Smoothify';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(process.env.AI_API_URL || provider.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.9,
        // Généreux à dessein : les modèles à raisonnement consomment des tokens
        // invisibles avant d'écrire la moindre ligne de réponse.
        max_tokens: 1500,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new AIError(
        `Le fournisseur a répondu ${response.status}: ${detail.slice(0, 300)}`,
        response.status === 429 ? 429 : 502,
      );
    }

    const payload = await response.json();

    // Certains fournisseurs renvoient un 200 contenant une erreur.
    if (payload?.error) {
      throw new AIError(
        `Erreur dans un 200 : ${JSON.stringify(payload.error).slice(0, 300)}`,
        payload.error.code === 429 ? 429 : 502,
      );
    }

    const choice = payload?.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      // Cas classique des modèles à raisonnement : tout le budget de tokens part
      // dans la réflexion et il ne reste rien pour la réponse.
      const cause =
        choice?.finish_reason === 'length'
          ? 'budget de tokens épuisé avant la réponse (raisonnement trop long)'
          : `réponse vide (finish_reason=${choice?.finish_reason ?? 'inconnu'})`;
      throw new AIError(`Le modèle n'a rien renvoyé — ${cause}`, 502);
    }

    return { text: cleanup(content), model, provider: provider.name };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new AIError("Le modèle a dépassé son temps de parole (timeout)", 504);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Les modèles adorent encadrer leur réponse de guillemets ou l'introduire poliment.
function cleanup(raw) {
  let text = raw.trim();
  text = text.replace(/^```(?:\w+)?\s*\n?/, '').replace(/\n?```$/, '');
  text = text.replace(/^(voici|voilà)[^\n:]{0,60}:\s*/i, '');
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith('«') && text.endsWith('»'))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text.trim();
}
