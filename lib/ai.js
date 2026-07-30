// Accès au modèle de langage, en gratuit.
//
// Deux chemins possibles, dans cet ordre :
//   1. OpenRouter + un modèle en ":free"       -> OPENROUTER_API_KEY
//   2. l'API xAI directe                       -> XAI_API_KEY
// Si aucune clé n'est présente, l'appelant bascule sur le mode dégradé (lib/fallback.js).

const PROVIDERS = {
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

export function resolveProvider() {
  if (process.env.OPENROUTER_API_KEY) return { name: 'openrouter', ...PROVIDERS.openrouter };
  if (process.env.XAI_API_KEY) return { name: 'xai', ...PROVIDERS.xai };
  return null;
}

// Catalogue des modèles gratuits, rafraîchi au plus une fois toutes les six heures.
const CATALOGUE_TTL = 6 * 60 * 60 * 1000;
let catalogue = { modeles: [], choisi: null, expire: 0 };

export function oublierCatalogue() {
  catalogue = { modeles: [], choisi: null, expire: 0 };
}

// Modèles qui ont répondu « déprécié » ou « inconnu » depuis le démarrage : le
// catalogue continue parfois de les lister, on les écarte donc nous-mêmes.
const perimes = new Set();

export function modelesEcartes() {
  return [...perimes];
}

// Un modèle est gratuit si son tarif prompt ET complétion vaut zéro.
function estGratuit(m) {
  const p = m?.pricing;
  return Number(p?.prompt) === 0 && Number(p?.completion) === 0;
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
  const modeles = (payload?.data ?? [])
    .filter(estGratuit)
    .map((m) => ({ id: m.id, nom: m.name, contexte: m.context_length ?? 0 }))
    .sort((a, b) => b.contexte - a.contexte);

  catalogue = { modeles, choisi: catalogue.choisi, expire: Date.now() + CATALOGUE_TTL };
  return modeles;
}

// Grok d'abord — c'est l'esprit du projet. À défaut, le modèle gratuit au plus
// grand contexte, en écartant les modèles spécialisés (vision, code, embeddings).
function preferer(modeles) {
  const generalistes = modeles.filter(
    (m) => !perimes.has(m.id) && !/(vision|embed|coder?|guard|rerank|tts|whisper)/i.test(m.id),
  );
  const pool = generalistes.length ? generalistes : modeles.filter((m) => !perimes.has(m.id));
  return pool.find((m) => m.id.startsWith('x-ai/')) ?? pool[0] ?? null;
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
  return {
    enabled: true,
    provider: provider.name,
    model: process.env.AI_MODEL || catalogue.choisi || 'auto (découverte au premier appel)',
  };
}

export class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'AIError';
    this.status = status;
  }
}

// Un modèle gratuit peut être déprécié du jour au lendemain. Dans ce cas on
// rafraîchit le catalogue et on retente une fois avec le remplaçant.
const MODELE_PERIME = /deprecat|not a valid model|no endpoints found for|is not available/i;

export async function askModele({ system, user, timeoutMs = 25000 }) {
  const provider = resolveProvider();
  if (!provider) throw new AIError('Aucun fournisseur IA configuré', 503);

  const choix = await choisirModele();
  try {
    return await appeler({ provider, model: choix.id, system, user, timeoutMs });
  } catch (error) {
    const rejouable = !process.env.AI_MODEL && MODELE_PERIME.test(error.message ?? '');
    if (!rejouable) throw error;

    console.warn(`[smoothify] modèle ${choix.id} périmé, recherche d'un remplaçant`);
    perimes.add(choix.id);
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
