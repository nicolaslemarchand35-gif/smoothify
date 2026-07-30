import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  askModele,
  aiStatus,
  choisirModele,
  modelesGratuits,
  modelesEcartes,
  AIError,
} from './lib/ai.js';
import { fallbackConvert } from './lib/fallback.js';
import { REGISTERS, DEFAULT_REGISTER, buildSystemPrompt, buildUserPrompt } from './lib/registers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

const MAX_INPUT = 600;

// Décale la graine du mode dégradé pour que « Une autre version » change vraiment de version.
const variante = () => Math.floor(Math.random() * 11);

// Garde-fou minimaliste : le quota gratuit du service IA n'est pas extensible à l'infini.
const RATE_LIMIT = { windowMs: 60 * 60 * 1000, max: 40 };
const hits = new Map();

function rateLimit(req, res, next) {
  const now = Date.now();
  const ip = req.ip || 'anonyme';
  const entry = hits.get(ip);

  if (!entry || now > entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_LIMIT.windowMs });
    return next();
  }

  entry.count += 1;
  if (entry.count > RATE_LIMIT.max) {
    return res.status(429).json({
      error:
        "Vous avez atteint votre quota horaire de bienveillance. Merci de revenir vers nous ultérieurement.",
    });
  }
  return next();
}

// Nettoyage périodique pour ne pas transformer la Map en fuite mémoire.
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of hits) {
    if (now > entry.resetAt) hits.delete(ip);
  }
}, 10 * 60 * 1000).unref();

app.get('/api/registres', (_req, res) => {
  res.json({
    registres: Object.entries(REGISTERS).map(([id, r]) => ({
      id,
      label: r.label,
      emoji: r.emoji,
      hint: r.hint,
    })),
    ia: aiStatus().enabled,
  });
});

app.get('/api/sante', (_req, res) => {
  res.json({ ok: true, ...aiStatus() });
});

// Catalogue des modèles gratuits encore disponibles chez le fournisseur.
app.get('/api/modeles', rateLimit, async (_req, res) => {
  if (!aiStatus().enabled) {
    return res.json({ ok: false, diagnostic: "Aucune clé IA configurée sur cette instance." });
  }
  try {
    const modeles = await modelesGratuits();
    if (!modeles.length) {
      const actuel = await choisirModele();
      return res.json({
        ok: true,
        actuel,
        ecartes: modelesEcartes(),
        total: 0,
        diagnostic:
          "Ce fournisseur n'expose pas de catalogue gratuit : le modèle vient de AI_MODEL ou de la valeur par défaut.",
        modeles: [],
      });
    }
    const actuel = await choisirModele();
    return res.json({
      ok: true,
      actuel,
      ecartes: modelesEcartes(),
      total: modeles.length,
      modeles: modeles.slice(0, 40),
    });
  } catch (error) {
    return res.json({ ok: false, diagnostic: String(error.message).slice(0, 400) });
  }
});

// Diagnostic : fait un vrai appel minimal et remonte la réponse exacte du
// fournisseur. Ne divulgue jamais la clé, seulement le message d'erreur reçu.
app.get('/api/diagnostic', rateLimit, async (_req, res) => {
  const status = aiStatus();

  if (!status.enabled) {
    return res.json({
      ok: false,
      etape: 'configuration',
      diagnostic:
        "Aucune variable OPENROUTER_API_KEY ni XAI_API_KEY n'est visible par le processus. " +
        'Vérifiez le nom exact de la variable, puis redéployez : Render ne recharge pas ' +
        "l'environnement d'un service déjà démarré.",
    });
  }

  const debut = Date.now();
  const choix = await choisirModele().catch(() => ({ id: '?', origine: 'indéterminée' }));
  try {
    const { text } = await askModele({
      system: 'Tu réponds exactement le mot OK, rien d\'autre.',
      user: 'Test de connectivité.',
      timeoutMs: 20000,
    });
    return res.json({
      ok: true,
      fournisseur: status.provider,
      modele: choix.id,
      origine_modele: choix.origine,
      duree_ms: Date.now() - debut,
      reponse: text.slice(0, 200),
    });
  } catch (error) {
    return res.json({
      ok: false,
      etape: 'appel',
      fournisseur: status.provider,
      modele: choix.id,
      origine_modele: choix.origine,
      duree_ms: Date.now() - debut,
      statut: error instanceof AIError ? error.status : 502,
      diagnostic: String(error.message).slice(0, 600),
    });
  }
});

app.post('/api/convertir', rateLimit, async (req, res) => {
  const texte = typeof req.body?.texte === 'string' ? req.body.texte.trim() : '';
  const registre = REGISTERS[req.body?.registre] ? req.body.registre : DEFAULT_REGISTER;
  const intensiteBrute = Number.parseInt(req.body?.intensite, 10);
  const intensite = [1, 2, 3].includes(intensiteBrute) ? intensiteBrute : 2;

  if (!texte) {
    return res.status(400).json({ error: "Le champ est vide. Difficile de diplomatiser le néant." });
  }
  if (texte.length > MAX_INPUT) {
    return res.status(400).json({
      error: `${MAX_INPUT} caractères maximum. Au-delà, ce n'est plus un feedback à chaud, c'est un mémoire.`,
    });
  }

  if (!aiStatus().enabled) {
    return res.json({
      resultat: fallbackConvert(texte, registre, variante()),
      mode: 'degrade',
      note: "Aucune clé IA n'est configurée sur cette instance. Votre message a donc été reformulé par le dictionnaire interne : moins inspiré, mais tout aussi poli.",
    });
  }

  try {
    const { text, model, provider } = await askModele({
      system: buildSystemPrompt(registre, intensite),
      user: buildUserPrompt(texte),
    });
    return res.json({ resultat: text, mode: 'ia', model, provider });
  } catch (error) {
    const status = error instanceof AIError ? error.status : 502;
    console.error('[smoothify] échec IA:', error.message);

    // Plutôt qu'une erreur sèche, on sert quand même quelque chose de poli.
    return res.status(200).json({
      resultat: fallbackConvert(texte, registre, variante()),
      mode: 'degrade',
      note:
        status === 429
          ? "Le quota gratuit du service IA est épuisé pour aujourd'hui. Votre message a été reformulé par le dictionnaire interne, en attendant la reconduction du budget."
          : "Le service IA n'a pas répondu à temps. Votre message a été reformulé par le dictionnaire interne, dans l'attente de son retour parmi nous.",
    });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  const status = aiStatus();
  console.log(`Smoothify écoute sur le port ${port}`);
  console.log(
    status.enabled
      ? `IA active — ${status.provider} / ${status.model}`
      : 'IA inactive — mode dégradé (renseignez OPENROUTER_API_KEY ou XAI_API_KEY)',
  );
});
