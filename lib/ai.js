// Accès au modèle de langage, en gratuit.
//
// Deux chemins possibles, dans cet ordre :
//   1. OpenRouter + un modèle en ":free"       -> OPENROUTER_API_KEY
//   2. l'API xAI directe                       -> XAI_API_KEY
// Si aucune clé n'est présente, l'appelant bascule sur le mode dégradé (lib/fallback.js).

const PROVIDERS = {
  openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'x-ai/grok-4-fast:free',
    keyEnv: 'OPENROUTER_API_KEY',
  },
  xai: {
    url: 'https://api.x.ai/v1/chat/completions',
    defaultModel: 'grok-4-fast',
    keyEnv: 'XAI_API_KEY',
  },
};

export function resolveProvider() {
  if (process.env.OPENROUTER_API_KEY) return { name: 'openrouter', ...PROVIDERS.openrouter };
  if (process.env.XAI_API_KEY) return { name: 'xai', ...PROVIDERS.xai };
  return null;
}

export function aiStatus() {
  const provider = resolveProvider();
  if (!provider) return { enabled: false, provider: null, model: null };
  return {
    enabled: true,
    provider: provider.name,
    model: process.env.AI_MODEL || provider.defaultModel,
  };
}

export class AIError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'AIError';
    this.status = status;
  }
}

export async function askModele({ system, user, timeoutMs = 25000 }) {
  const provider = resolveProvider();
  if (!provider) throw new AIError('Aucun fournisseur IA configuré', 503);

  const model = process.env.AI_MODEL || provider.defaultModel;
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
    const response = await fetch(provider.url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.9,
        max_tokens: 700,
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
    const content = payload?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new AIError('Réponse vide du modèle', 502);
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
