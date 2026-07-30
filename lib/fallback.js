// Mode dégradé : si aucune clé IA n'est configurée (ou si le modèle fait la grève),
// on reformule quand même, à l'ancienne, avec un dictionnaire et des templates.
// C'est moins fin qu'un LLM, mais c'est déjà plus poli que l'original.

const LEXICON = [
  { re: /\b(con(ne|nard|nasse)?s?|abrutis?|imb[ée]ciles?|cr[ée]tins?|d[ée]bile?s?|bou?lets?)\b/i,
    soft: 'une marge de progression significative sur le plan de la montée en compétence' },
  { re: /\b(nul(le|s)?|null?ard|incomp[ée]tents?|inutiles?|bon\s+[àa]\s+rien)\b/i,
    soft: "un écart persistant entre le niveau attendu et le niveau constaté" },
  { re: /\b(feignants?|fain[ée]ants?|glandeurs?|branleurs?|flemmards?)\b/i,
    soft: "une allocation de ton temps qui mériterait d'être challengée" },
  { re: /\b(menteur(s|se)?|hypocrites?|faux[- ]culs?|traitres?|tra[îi]tres?)\b/i,
    soft: "un delta notable entre le discours porté et les actes observés" },
  { re: /\b(chiants?|lourds?|relou(s)?|p[ée]nibles?|saoulants?|soulants?)\b/i,
    soft: 'un impact non négligeable sur la charge mentale collective' },
  { re: /\b(voleurs?|escrocs?|arnaqueurs?|profiteurs?)\b/i,
    soft: "une répartition de la valeur créée qui interroge le comité d'éthique" },
  { re: /\b(ferme[-\s]?la|tais[-\s]?toi|la\s+ferme|ta\s+gueule)\b/i,
    soft: "une invitation à laisser davantage d'espace de parole aux autres parties prenantes" },
  { re: /\b(d[ée]gage|casse[-\s]?toi|va\s+te\s+faire|vire[zr]?|foutez?[-\s]?le\s+camp)\b/i,
    soft: "une réflexion de fond sur la pertinence de ton positionnement au sein du dispositif" },
  { re: /\b(j'?en\s+ai\s+marre|ras[-\s]?le[-\s]?bol|j'?en\s+peux\s+plus|saturé|marre)\b/i,
    soft: "un point de vigilance sur la soutenabilité du rythme actuel" },
  { re: /\b(merde|bordel|n'?importe\s+quoi|catastrophe|d[ée]sastre|honte)\b/i,
    soft: "un niveau de qualité en deçà des standards que nous nous sommes collectivement fixés" },
  { re: /\b(sale|dégueulasse|degueulasse|pourri(e|s)?|craignos?)\b/i,
    soft: "un livrable qui n'a pas encore atteint le niveau de finition cible" },
  { re: /\b(retard|jamais\s+[àa]\s+l'?heure|en\s+retard|toujours\s+en\s+retard)\b/i,
    soft: 'un glissement récurrent du planning par rapport au jalon initial' },
  { re: /\b(menteries|foutaises?|baratin|blabla|bullshit)\b/i,
    soft: 'un storytelling dont la robustesse factuelle reste à consolider' },
];

const GENERIC = [
  "un différentiel de perception sur le sujet évoqué",
  "un point de friction opérationnel qu'il conviendrait d'adresser",
  "un irritant récurrent identifié dans le cadre de nos échanges",
  "un axe d'amélioration qui n'a pas encore trouvé son porteur",
];

const OPENERS = {
  corporate: [
    'Bonjour,\n\nJe me permets de revenir vers toi',
    'Bonjour,\n\nSuite à nos derniers échanges, je souhaitais te faire un retour',
  ],
  linkedin: ['Il y a des semaines qui vous apprennent des choses.\n\nCelle-ci en fait partie.'],
  consultant: ["Suite à l'analyse de la situation as-is, voici les premiers constats :"],
  rh: ["Bonjour,\n\nJ'aimerais te proposer un temps d'échange en toute bienveillance."],
  startup: ["Hello team 👋\n\nPetit sync rapide avant que ça ne devienne un blocker."],
  jeanpierre: [
    "Hi team,\n\nJust a quick heads-up before le daily.",
    "Hello,\n\nJe wanted juste to flag un truc, basically avant que ça n'escalate.",
  ],
  administration: [
    "Madame, Monsieur,\n\nNous avons l'honneur d'appeler votre attention sur la situation suivante :",
  ],
};

const BODIES = {
  corporate: [
    "sur un point de vigilance qui remonte de plusieurs côtés : nous observons {constat}.",
    "au sujet d'un irritant qui n'a pas encore été adressé : il ressort en effet {constat}.",
  ],
  linkedin: [
    "J'ai constaté {constat}.\n\nJ'aurais pu me taire.\n\nJ'ai choisi de partager.\n\nParce qu'au fond, chaque friction est un apprentissage déguisé. 💡",
    "Ce matin, j'ai observé {constat}.\n\nSilence.\n\nPuis une question m'a traversé : et si le vrai sujet, c'était nous ?\n\nSpoiler : oui. 🌱",
  ],
  consultant: [
    "• Constat n°1 : {constat}.\n• Root cause : un manque d'ownership sur le périmètre concerné.\n• Quick win identifié : un réalignement rapide des attendus.",
    "• Diagnostic as-is : {constat}.\n• Impact : une dégradation mesurable de l'expérience collaborateur.\n• Recommandation : la mise en place d'un comité de suivi hebdomadaire (livrable J+15).",
  ],
  rh: [
    "Plusieurs éléments remontés pointent {constat}. Rien de grave à ce stade — il s'agit simplement d'un feedback constructif que je souhaitais te restituer dans un cadre safe.",
    "J'ai eu un retour évoquant {constat}. Je tiens à préciser que ce n'est en aucun cas une remise en cause : c'est un simple partage de ressenti, dans une logique de progression partagée.",
  ],
  startup: [
    "On a spotté {constat}. C'est pas un problème, c'est clairement un challenge — mais il nous faut un peu de bandwidth dessus ASAP.",
    "Quick point : on a identifié {constat}. Rien de bloquant sur la vision long terme, mais côté execution c'est un vrai pain point.",
  ],
  jeanpierre: [
    "On a deep divé le topic et honestly, j'ai spotté {constat}. C'est pas un blocker per se, mais côté delivery ça reste un vrai bottleneck. Faut qu'on le fix avant que ça percole dans le reste du scope.",
    "Basically, mon assessment du sujet fait ressortir {constat}. J'ai schedulé un workshop pour brainstormer les next steps — l'idée c'est d'extraire les key learnings avant que la machine ne s'arrête complètement.",
  ],
  administration: [
    "il apparaît, à l'examen du dossier, {constat}. Cette situation ne saurait perdurer en l'état, nonobstant les circonstances invoquées.",
    "il a été porté à notre connaissance {constat}. Il vous appartient d'y remédier dans les meilleurs délais, sans préjudice des suites qui pourraient y être données.",
  ],
};

const CLOSERS = {
  corporate: [
    "\n\nJe reste évidemment disponible pour en échanger de vive voix si tu le souhaites.\n\nBien à toi,",
    "\n\nJe te propose qu'on se cale un point de 15 minutes pour boucler la boucle.\n\nBien cordialement,",
  ],
  linkedin: [
    '\n\nEt vous, comment gérez-vous ce type de situation ?\n\n#Leadership #Bienveillance #Apprentissage',
    "\n\nJe n'ai pas de leçon à donner. Juste une conviction.\n\n#Résilience #SoftSkills #OnAvanceEnsemble",
  ],
  consultant: [
    "\n\nCes éléments seront consolidés dans la roadmap to-be et présentés en steerco.\n\nBien à vous,",
  ],
  rh: ["\n\nN'hésite pas à revenir vers moi, ma porte est toujours ouverte.\n\nPrends soin de toi,"],
  startup: ["\n\nLet's sync demain 10 min ? No worries si c'est chaud, on trouvera un slot. 🙏"],
  jeanpierre: [
    "\n\nLet's touch base EOD, je te forward le deck en attendant. Best,",
    "\n\nJe reste available si tu veux challenger le framing. Keep me posted — et passe prendre un café, il est chaud. Cheers,",
  ],
  administration: [
    "\n\nÀ défaut de régularisation dans un délai de quinze jours, il en sera tiré toutes conséquences utiles.\n\nNous vous prions d'agréer, Madame, Monsieur, l'expression de nos salutations distinguées.",
  ],
};

// Petit hash maison : sert de graine pour choisir les gabarits.
function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function pick(list, seed) {
  return list[seed % list.length];
}

// `variante` permet au bouton « Une autre version » de ne pas resservir le même plat.
export function fallbackConvert(text, registerKey = 'corporate', variante = 0) {
  const key = OPENERS[registerKey] ? registerKey : 'corporate';
  const seed = hash(text) + variante;

  const matches = LEXICON.filter((entry) => entry.re.test(text)).map((entry) => entry.soft);
  const constat = matches.length
    ? matches.slice(0, 2).join(", ainsi qu'") // tous les constats commencent par « un(e) »
    : pick(GENERIC, seed);

  const opener = pick(OPENERS[key], seed);
  const body = pick(BODIES[key], seed * 7 + 3).replace('{constat}', constat);
  const closer = pick(CLOSERS[key], seed * 13 + 5);

  const separator = key === 'linkedin' || key === 'consultant' ? '\n\n' : ' ';
  return `${opener}${separator}${body}${closer}`;
}
