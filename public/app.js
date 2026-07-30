const $ = (sel) => document.querySelector(sel);

const els = {
  texte: $('#texte'),
  compteur: $('#compteur'),
  registres: $('#registres'),
  intensite: $('#intensite'),
  labels: document.querySelectorAll('.intensite-labels span'),
  convertir: $('#btn-convertir'),
  exemple: $('#btn-exemple'),
  sortie: $('#sortie'),
  resultat: $('#resultat'),
  badges: $('#badges'),
  note: $('#note'),
  erreur: $('#erreur'),
  copier: $('#btn-copier'),
  relancer: $('#btn-relancer'),
  statutIa: $('#statut-ia'),
  piedIa: $('#pied-ia'),
};

let registreActif = 'corporate';
let enCours = false;

const EXEMPLES = [
  "Ce dossier est nul à chier, tu l'as fait avec les pieds.",
  "T'es encore en retard, ça fait la quatrième fois ce mois-ci.",
  'Arrête de parler en réunion, personne ne comprend rien à ce que tu racontes.',
  "Ta réorganisation, c'est du grand n'importe quoi.",
  "Je ne viendrai pas à ton séminaire de team building, c'est hors de question.",
  "Tu m'as volé mon idée en comité et tu le sais très bien.",
  "Ras-le-bol de faire le boulot des autres, franchement.",
  'Ton fichier Excel est une catastrophe absolue.',
];

const CHARGEMENT = [
  'Convocation du comité de pilotage…',
  'Recherche de synergies…',
  'Alignement des parties prenantes…',
  'Ajout de « bien à toi » en fin de message…',
  'Traduction des gros mots en anglicismes…',
  'Mise en copie de votre N+2…',
  'Consultation de la charte de bienveillance…',
  'Arrondissement des angles (surtout les vôtres)…',
];

// Termes surlignés dans le résultat : c'est le cœur de la blague, autant les montrer.
const JARGON = [
  'process', 'périmètre', 'alignement', 'point de vigilance', 'boucler la boucle', 'synergie',
  'synergies', 'parties prenantes', 'livrable', 'livrables', 'axe d’amélioration',
  "axe d'amélioration", 'montée en compétence', 'feedback', 'ownership', 'quick win', 'quick wins',
  'pain point', 'benchmark', 'roadmap', 'as-is', 'to-be', 'mindset', 'scalable', 'disruptif',
  'bandwidth', 'ASAP', 'sync', 'blocker', 'challenge', 'challenger', 'steerco', 'call', 'meeting',
  'deadline', 'workshop', 'brainstorm', 'onboarding', 'reporting', 'debrief', 'template',
  'best practice', 'value', 'impact', 'KPI', 'ROI', 'MVP', 'proactif', 'proactive', 'bienveillance',
  'bienveillant', 'bienveillante', 'constructif', 'posture', 'ressenti', 'safe', 'no worries',
  'slot', 'team', 'follow-up', 'stand-up', 'daily', 'backlog', 'itération', 'delta', 'irritant',
  'transverse', 'capitaliser', 'adresser le sujet', 'en tout état de cause', 'nonobstant',
  // Le vocabulaire de Jean-Pierre.
  'deep dive', 'deep divé', 'topic', 'bottleneck', 'delivery', 'heads-up', 'touch base', 'EOD',
  'forward', 'deck', 'next steps', 'key learnings', 'assessment', 'framing', 'game changer',
  'basically', 'honestly', 'per se', 'scope', 'available', 'spotté', 'schedulé', 'shippé',
  'keep me posted', 'best', 'cheers',
];

const ANGLICISMES = new Set(
  [
    'process', 'feedback', 'ownership', 'quick win', 'quick wins', 'pain point', 'benchmark',
    'roadmap', 'as-is', 'to-be', 'mindset', 'scalable', 'bandwidth', 'ASAP', 'sync', 'blocker',
    'challenge', 'challenger', 'steerco', 'call', 'meeting', 'deadline', 'workshop', 'brainstorm',
    'onboarding', 'reporting', 'debrief', 'template', 'best practice', 'KPI', 'ROI', 'MVP', 'safe',
    'no worries', 'slot', 'team', 'follow-up', 'stand-up', 'daily', 'backlog',
    'deep dive', 'deep divé', 'topic', 'bottleneck', 'delivery', 'heads-up', 'touch base', 'EOD',
    'forward', 'deck', 'next steps', 'key learnings', 'assessment', 'framing', 'game changer',
    'basically', 'honestly', 'per se', 'scope', 'available', 'spotté', 'schedulé', 'shippé',
    'keep me posted', 'best', 'cheers',
  ].map((t) => t.toLowerCase()),
);

function echapper(str) {
  return str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Surligne le jargon et compte les anglicismes. On échappe AVANT d'injecter les <mark>.
function souligner(texte) {
  const motif = new RegExp(
    `(?<![\\p{L}\\p{N}])(${JARGON.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
  let jargonTrouve = 0;
  const anglais = new Set();

  const html = echapper(texte).replace(motif, (match) => {
    jargonTrouve += 1;
    if (ANGLICISMES.has(match.toLowerCase())) anglais.add(match.toLowerCase());
    return `<mark>${match}</mark>`;
  });

  return { html, jargonTrouve, anglicismes: anglais.size };
}

function majCompteur() {
  const n = els.texte.value.length;
  els.compteur.textContent = `${n} / 600`;
  els.compteur.classList.toggle('limite', n > 540);
}

function majIntensite() {
  const val = els.intensite.value;
  els.labels.forEach((span) => {
    span.classList.toggle('actif', span.dataset.niveau === val);
  });
}

async function chargerRegistres() {
  try {
    const res = await fetch('/api/registres');
    const data = await res.json();
    rendreRegistres(data.registres);
    els.piedIa.textContent = data.ia ? 'IA active' : 'mode dégradé';
    if (!data.ia) {
      els.statutIa.hidden = false;
      els.statutIa.textContent =
        "Aucun prestataire IA n'est référencé sur cette instance : la reformulation sera faite par le dictionnaire interne, un peu bête mais très poli.";
    }
  } catch {
    rendreRegistres([{ id: 'corporate', label: 'Corporate standard', emoji: '👔', hint: '' }]);
  }
}

function rendreRegistres(liste) {
  els.registres.innerHTML = '';
  const hint = document.createElement('p');
  hint.className = 'registre-hint';

  liste.forEach((r, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'registre';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(i === 0));
    btn.dataset.id = r.id;
    btn.innerHTML = `<span class="emoji">${echapper(r.emoji)}</span><span>${echapper(r.label)}</span>`;
    btn.addEventListener('click', () => {
      registreActif = r.id;
      els.registres.querySelectorAll('.registre').forEach((b) => {
        b.setAttribute('aria-checked', String(b === btn));
      });
      hint.textContent = r.hint || '';
    });
    els.registres.appendChild(btn);
    if (i === 0) {
      registreActif = r.id;
      hint.textContent = r.hint || '';
    }
  });

  els.registres.after(hint);
}

let timerChargement = null;

function demarrerChargement() {
  let i = 0;
  els.convertir.disabled = true;
  els.convertir.textContent = CHARGEMENT[0];
  timerChargement = setInterval(() => {
    i = (i + 1) % CHARGEMENT.length;
    els.convertir.textContent = CHARGEMENT[i];
  }, 1400);
}

function arreterChargement() {
  clearInterval(timerChargement);
  els.convertir.disabled = false;
  els.convertir.textContent = 'Passer au service communication';
}

async function convertir() {
  if (enCours) return;
  const texte = els.texte.value.trim();

  els.erreur.hidden = true;
  if (!texte) {
    els.erreur.hidden = false;
    els.erreur.textContent = "Il faut bien écrire quelque chose. Même un soupir, à la rigueur.";
    els.texte.focus();
    return;
  }

  enCours = true;
  demarrerChargement();

  try {
    const res = await fetch('/api/convertir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texte,
        registre: registreActif,
        intensite: Number(els.intensite.value),
      }),
    });
    const data = await res.json();

    if (!res.ok) {
      els.erreur.hidden = false;
      els.erreur.textContent = data.error || 'Une erreur inattendue est survenue. Comme en production.';
      return;
    }

    afficherResultat(data);
  } catch {
    els.erreur.hidden = false;
    els.erreur.textContent =
      "Impossible de joindre le serveur. Il est probablement en réunion.";
  } finally {
    enCours = false;
    arreterChargement();
  }
}

function afficherResultat(data) {
  const { html, jargonTrouve, anglicismes } = souligner(data.resultat);
  els.resultat.innerHTML = html;
  els.sortie.hidden = false;

  els.badges.innerHTML = '';
  const badges = [
    `Jargonomètre : ${jargonTrouve}`,
    `Anglicismes : ${anglicismes}`,
    data.mode === 'ia' ? 'Rédigé par IA' : 'Dictionnaire interne',
  ];
  badges.forEach((texte, i) => {
    const span = document.createElement('span');
    span.className = i === 0 && jargonTrouve >= 6 ? 'badge chaud' : 'badge';
    span.textContent = texte;
    els.badges.appendChild(span);
  });

  if (data.note) {
    els.note.hidden = false;
    els.note.textContent = data.note;
  } else {
    els.note.hidden = true;
  }

  els.sortie.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function copier() {
  try {
    await navigator.clipboard.writeText(els.resultat.textContent);
    els.copier.textContent = 'Copié ✓';
  } catch {
    els.copier.textContent = 'Copie refusée par le navigateur';
  }
  setTimeout(() => {
    els.copier.textContent = 'Copier';
  }, 1800);
}

els.texte.addEventListener('input', majCompteur);
els.intensite.addEventListener('input', majIntensite);
els.convertir.addEventListener('click', convertir);
els.relancer.addEventListener('click', convertir);
els.copier.addEventListener('click', copier);
els.exemple.addEventListener('click', () => {
  els.texte.value = EXEMPLES[Math.floor(Math.random() * EXEMPLES.length)];
  majCompteur();
  els.texte.focus();
});
els.texte.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') convertir();
});

majCompteur();
majIntensite();
chargerRegistres();
