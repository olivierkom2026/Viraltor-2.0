export type ViraltorDict = {
  dir?: "ltr" | "rtl";
  accessOlikartor: string;
  heroBadge: string;
  heroTitlePre: string;
  heroTitleHighlight: string;
  heroTitlePost: string;
  heroSubtitle: string;
  searchPlaceholder: string;
  searchBtn: string;
  searchingBtn: string;
  worldwideToggle: string;
  langLabel: string;
  originalLangOption: string;
  translatingLabel: string;
  agoDays: (n: number) => string;
  agoMonths: (n: number) => string;
  agoYears: (n: string) => string;
  suggestions: string[];
  loadingTitle: string;
  loadingSub: string;
  resultsCountLabel: string;
  scannedQueriesLabel: string;
  sortLabel: string;
  sortScore: string;
  sortVelocity: string;
  sortApproval: string;
  sortComments: string;
  channelAgeLabel: string;
  channelAll: string;
  channelEstablished: string;
  channelRising: string;
  channelNew: string;
  periodLabel: string;
  periodAll: string;
  period2y: string;
  period90d: string;
  verdictBadge: string;
  verdictWatchBtn: string;
  precursorBadge: string;
  bestSolutionBadge: string;
  scoreAiLabel: string;
  velocityLabel: string;
  viewsPerDayUnit: string;
  viewsUnit: string;
  approvalLabel: string;
  positivePct: string;
  sentimentLabel: string;
  sentimentPositive: string;
  sentimentMixed: string;
  sentimentNegative: string;
  commentsUnit: string;
  translatedToggleOriginal: string;
  translatedToggleAi: string;
  channelCreatedPrefix: string;
  yearsUnit: string;
  saveBtn: string;
  savedBtn: string;
  openYoutubeBtn: string;
  watchGeminiBtn: string;
  emptyFilterMsg: string;
  // Sidebar & Workspace (Viraltor 2.0)
  newSearchBtn: string;
  navExplore: string;
  navLibrary: string;
  recentSearchesTitle: string;
  recentSearchesEmpty: string;
  exploreDomainsLabel: string;
  libraryTitle: string;
  librarySubtitle: string;
  libraryEmptyTitle: string;
  libraryEmptySub: string;
  darkMode: string;
  lightMode: string;
  // Modal Lecteur + Gemini
  originLabel: string;
  tabGemini: string;
  tabStudy: string;
  geminiTitle: string;
  geminiSub: string;
  liveAnalysisBadge: string;
  geminiEmptyTitle: string;
  geminiEmptySub: string;
  geminiThinking: string;
  geminiPlaceholder: string;
  audioTitle: string;
  proSoon: string;
  audioSub: string;
  listenAudioBtn: string;
  stopAudioBtn: string;
  generatingStudy: string;
  keyTakeawaysTitle: string;
  actionPlanTitle: string;
  quickChips: { label: string; prompt: string }[];
  pillars: { title: string; desc: string }[];
};

const FR: ViraltorDict = {
  dir: "ltr",
  accessOlikartor: "Accéder à Olikartor",
  heroBadge: "Moteur IA de recherche YouTube mondial · 12 langues en parallèle",
  heroTitlePre: "Trouve ",
  heroTitleHighlight: "LA meilleure solution",
  heroTitlePost: " sur YouTube du premier coup.",
  heroSubtitle:
    "Viraltor scanne YouTube dans les 12 langues en parallèle et classe les meilleures solutions mondiales par vélocité (vues/période), ratio likes/dislikes et sentiment IA des commentaires.",
  searchPlaceholder: "Ex. : apprendre DaVinci Resolve, créer un SaaS, produits gagnants e-commerce…",
  searchBtn: "Trouver la meilleure solution",
  searchingBtn: "Analyse mondiale IA…",
  worldwideToggle: "Recherche mondiale (12 langues en parallèle) + traduction auto",
  langLabel: "Langue :",
  originalLangOption: "🌐 Original (YouTube)",
  translatingLabel: "Traduction IA…",
  agoDays: (n) => `il y a ${n} j`,
  agoMonths: (n) => `il y a ${n} mois`,
  agoYears: (n) => `il y a ${n} ans`,
  suggestions: [
    "Apprendre le montage vidéo sur DaVinci Resolve",
    "Créer une chaîne YouTube faceless rentable",
    "Maîtriser Excel et tableaux croisés dynamiques",
    "Débuter en Python et IA de zéro",
    "Trouver des produits gagnants e-commerce",
  ],
  loadingTitle: "Viraltor scanne YouTube dans les 12 langues du monde…",
  loadingSub:
    "Traduction 12 langues · Calcul vues/période · Ratio likes/dislikes · Analyse IA des commentaires",
  resultsCountLabel: "meilleures solutions mondiales pour",
  scannedQueriesLabel: "Langues scannées en parallèle :",
  sortLabel: "Trier :",
  sortScore: "Score Viraltor (Global)",
  sortVelocity: "Vélocité (Vues/jour)",
  sortApproval: "Ratio Likes/Dislikes",
  sortComments: "Nb. Commentaires",
  channelAgeLabel: "Option pour trancher — Date de création de la chaîne :",
  channelAll: "Toutes les chaînes",
  channelEstablished: "Chaînes établies (> 3 ans)",
  channelRising: "Nouvelles pépites (< 3 ans)",
  channelNew: "Très récentes (< 18 mois)",
  periodLabel: "Période des solutions :",
  periodAll: "Toute période",
  period2y: "Focus 2 dernières années",
  period90d: "⚡ Tendances 90 jours",
  verdictBadge: "Verdict Mondial IA · Solution #1 recommandée",
  verdictWatchBtn: "Regarder + Gemini",
  precursorBadge: "Précurseur mondial",
  bestSolutionBadge: "Meilleure solution",
  scoreAiLabel: "Score IA",
  velocityLabel: "Vélocité (50 %)",
  viewsPerDayUnit: "vues/jour",
  viewsUnit: "vues",
  approvalLabel: "Approbation (25 %)",
  positivePct: "positif",
  sentimentLabel: "Avis IA",
  sentimentPositive: "Positif",
  sentimentMixed: "Mitigé",
  sentimentNegative: "Négatif",
  commentsUnit: "commentaires",
  translatedToggleOriginal: "Traduit auto · voir original",
  translatedToggleAi: "Voir traduction IA",
  channelCreatedPrefix: "chaîne créée en",
  yearsUnit: "ans",
  saveBtn: "Sauvegarder",
  savedBtn: "Sauvegardée",
  openYoutubeBtn: "Ouvrir sur YouTube",
  watchGeminiBtn: "Regarder + Gemini",
  emptyFilterMsg:
    "Aucune vidéo ne correspond à ce filtre. Clique sur « Toutes les chaînes » ou « Toute période ».",
  newSearchBtn: "Nouvelle recherche IA",
  navExplore: "Moteur de recherche IA",
  navLibrary: "Ma Bibliothèque",
  recentSearchesTitle: "Recherches récentes",
  recentSearchesEmpty: "Tes dernières recherches apparaîtront ici.",
  exploreDomainsLabel: "Explorer par domaine",
  libraryTitle: "Ma Bibliothèque Viraltor",
  librarySubtitle:
    "Retrouve tes meilleures solutions sauvegardées et regarde-les directement ici avec Gemini.",
  libraryEmptyTitle: "Aucune solution sauvegardée pour l'instant",
  libraryEmptySub:
    "Lance une recherche et clique sur le signet pour conserver les meilleures formations ici.",
  darkMode: "Mode sombre",
  lightMode: "Mode clair",
  originLabel: "Origine",
  tabGemini: "Demander à Gemini",
  tabStudy: "Fiche IA & Audio",
  geminiTitle: "Gemini · Assistant Vidéo",
  geminiSub: "Pose n'importe quelle question sur cette vidéo",
  liveAnalysisBadge: "Analyse live",
  geminiEmptyTitle: "Clique sur une suggestion ou pose ta question",
  geminiEmptySub:
    "Gemini analyse directement le contenu de la vidéo et te répond dans ta langue.",
  geminiThinking: "Gemini analyse la vidéo et rédige sa réponse…",
  geminiPlaceholder: "Demander à Gemini à propos de cette vidéo…",
  audioTitle: "Audio & Doublage IA",
  proSoon: "PRO bientôt",
  audioSub: "Synthèse vocale traduite en direct + sous-titres automatiques dans le lecteur.",
  listenAudioBtn: "Écouter le résumé traduit",
  stopAudioBtn: "Arrêter la lecture audio",
  generatingStudy: "Gemini génère ta fiche IA…",
  keyTakeawaysTitle: "Points clés à retenir",
  actionPlanTitle: "Plan d'action rapide",
  quickChips: [
    {
      label: "Résumer la vidéo",
      prompt: "Résume cette vidéo de façon claire et structurée : quel est le message principal ?",
    },
    {
      label: "Outils & secrets cités",
      prompt: "Quels sont les outils, méthodes, chiffres ou astuces clés mentionnés dans cette vidéo ?",
    },
    {
      label: "Étapes concrètes",
      prompt: "Donne-moi un plan d'action étape par étape pour appliquer ce que montre cette vidéo dès aujourd'hui.",
    },
    {
      label: "Avis des commentaires",
      prompt: "Que disent les commentaires de cette vidéo ? Y a-t-il des limites ou des précautions à connaître ?",
    },
  ],
  pillars: [
    {
      title: "1. Vélocité Vues / Période",
      desc: "Le critère roi (50 %) : détecte les solutions qui explosent le plus vite dans les 12 langues.",
    },
    {
      title: "2. Ratio Likes / Dislikes",
      desc: "Vérifie l'approbation réelle de la communauté pour écarter les vidéos clickbait.",
    },
    {
      title: "3. Sentiment IA Commentaires",
      desc: "Lit les commentaires pour classer chaque solution : Positif, Mitigé ou Négatif.",
    },
  ],
};

const EN: ViraltorDict = {
  dir: "ltr",
  accessOlikartor: "Open Olikartor",
  heroBadge: "Global AI YouTube Search Engine · 12 languages in parallel",
  heroTitlePre: "Find ",
  heroTitleHighlight: "THE best solution",
  heroTitlePost: " on YouTube on the first try.",
  heroSubtitle:
    "Viraltor scans YouTube across 12 languages in parallel and ranks the world's best tutorials by velocity (views/period), like/dislike ratio, and AI comment sentiment.",
  searchPlaceholder: "e.g., learn DaVinci Resolve, build a SaaS, winning e-commerce products…",
  searchBtn: "Find the best solution",
  searchingBtn: "Global AI scan…",
  worldwideToggle: "Worldwide search (12 languages in parallel) + auto-translation",
  langLabel: "Language:",
  originalLangOption: "🌐 Original (YouTube)",
  translatingLabel: "AI translating…",
  agoDays: (n) => `${n}d ago`,
  agoMonths: (n) => `${n}mo ago`,
  agoYears: (n) => `${n}y ago`,
  suggestions: [
    "Learn video editing on DaVinci Resolve",
    "Build a profitable faceless YouTube channel",
    "Master Excel and pivot tables",
    "Start Python and AI from scratch",
    "Find winning e-commerce products",
  ],
  loadingTitle: "Viraltor is scanning YouTube across 12 global languages…",
  loadingSub: "12-language translation · Views/period velocity · Like/dislike ratio · AI comment analysis",
  resultsCountLabel: "top global solutions for",
  scannedQueriesLabel: "Languages scanned in parallel:",
  sortLabel: "Sort:",
  sortScore: "Viraltor Score (Global)",
  sortVelocity: "Velocity (Views/day)",
  sortApproval: "Like/Dislike Ratio",
  sortComments: "Comments Count",
  channelAgeLabel: "Tie-breaker filter — Channel creation date:",
  channelAll: "All channels",
  channelEstablished: "Established (> 3 yrs)",
  channelRising: "Rising gems (< 3 yrs)",
  channelNew: "Brand new (< 18 mo)",
  periodLabel: "Video timeframe:",
  periodAll: "All time",
  period2y: "Last 2 years focus",
  period90d: "⚡ Trending 90 days",
  verdictBadge: "Global AI Verdict · #1 Recommended Solution",
  verdictWatchBtn: "Watch + Gemini",
  precursorBadge: "Global Precursor",
  bestSolutionBadge: "Best Solution",
  scoreAiLabel: "AI Score",
  velocityLabel: "Velocity (50%)",
  viewsPerDayUnit: "views/day",
  viewsUnit: "views",
  approvalLabel: "Approval (25%)",
  positivePct: "positive",
  sentimentLabel: "AI Reviews",
  sentimentPositive: "Positive",
  sentimentMixed: "Mixed",
  sentimentNegative: "Negative",
  commentsUnit: "comments",
  translatedToggleOriginal: "Auto-translated · view original",
  translatedToggleAi: "View AI translation",
  channelCreatedPrefix: "channel created in",
  yearsUnit: "yrs",
  saveBtn: "Save",
  savedBtn: "Saved",
  openYoutubeBtn: "Open on YouTube",
  watchGeminiBtn: "Watch + Gemini",
  emptyFilterMsg: "No video matches this filter. Click 'All channels' or 'All time'.",
  newSearchBtn: "New AI Search",
  navExplore: "AI Search Engine",
  navLibrary: "My Library",
  recentSearchesTitle: "Recent searches",
  recentSearchesEmpty: "Your recent searches will appear here.",
  exploreDomainsLabel: "Explore by category",
  libraryTitle: "My Viraltor Library",
  librarySubtitle: "Access your saved global solutions and watch them here with Gemini.",
  libraryEmptyTitle: "No saved solutions yet",
  libraryEmptySub: "Run a search and click Save to keep the best tutorials here.",
  darkMode: "Dark mode",
  lightMode: "Light mode",
  originLabel: "Origin",
  tabGemini: "Ask Gemini",
  tabStudy: "AI Notes & Audio",
  geminiTitle: "Gemini · Video Assistant",
  geminiSub: "Ask anything about this video",
  liveAnalysisBadge: "Live analysis",
  geminiEmptyTitle: "Click a prompt or ask your question",
  geminiEmptySub: "Gemini analyzes the video directly and answers in your language.",
  geminiThinking: "Gemini is analyzing the video…",
  geminiPlaceholder: "Ask Gemini about this video…",
  audioTitle: "AI Audio & Dubbing",
  proSoon: "PRO soon",
  audioSub: "Live translated voice summary + automatic subtitles in the player.",
  listenAudioBtn: "Listen to translated summary",
  stopAudioBtn: "Stop audio playback",
  generatingStudy: "Gemini is generating your study guide…",
  keyTakeawaysTitle: "Key takeaways",
  actionPlanTitle: "Quick action plan",
  quickChips: [
    { label: "Summarize video", prompt: "Summarize this video clearly and concisely: what is the main takeaway?" },
    { label: "Tools & secrets", prompt: "What tools, methods, numbers, or key tips are mentioned in this video?" },
    { label: "Action steps", prompt: "Give me a step-by-step action plan to apply what this video teaches today." },
    { label: "Comment insights", prompt: "What do viewers say in the comments? Are there any caveats or limits?" },
  ],
  pillars: [
    { title: "1. Views / Period Velocity", desc: "The #1 criterion (50%): spots solutions exploding fastest across 12 languages." },
    { title: "2. Like / Dislike Ratio", desc: "Verifies real community approval to filter out clickbait videos." },
    { title: "3. AI Comment Sentiment", desc: "Reads comments to classify every solution: Positive, Mixed, or Negative." },
  ],
};

const ES: ViraltorDict = {
  ...EN,
  accessOlikartor: "Ir a Olikartor",
  heroBadge: "Buscador IA global de YouTube · 12 idiomas en paralelo",
  heroTitlePre: "Encuentra ",
  heroTitleHighlight: "LA mejor solución",
  heroTitlePost: " en YouTube al primer intento.",
  heroSubtitle:
    "Viraltor analiza YouTube en 12 idiomas en paralelo y clasifica los mejores tutoriales por velocidad (vistas/período), ratio likes/dislikes y sentimiento IA.",
  searchPlaceholder: "Ej.: aprender DaVinci Resolve, crear un SaaS, productos ganadores e-commerce…",
  searchBtn: "Encontrar la mejor solución",
  searchingBtn: "Análisis global IA…",
  worldwideToggle: "Búsqueda mundial (12 idiomas en paralelo) + traducción automática",
  langLabel: "Idioma:",
  originalLangOption: "🌐 Original (YouTube)",
  translatingLabel: "Traduciendo con IA…",
  agoDays: (n) => `hace ${n} d`,
  agoMonths: (n) => `hace ${n} meses`,
  agoYears: (n) => `hace ${n} años`,
  suggestions: [
    "Aprender edición de video en DaVinci Resolve",
    "Crear un canal de YouTube rentable sin mostrar tu cara",
    "Dominar Excel y tablas dinámicas",
    "Aprender Python e IA desde cero",
    "Encontrar productos ganadores de e-commerce",
  ],
  loadingTitle: "Viraltor está analizando YouTube en 12 idiomas del mundo…",
  loadingSub: "Traducción 12 idiomas · Velocidad vistas/período · Likes/dislikes · Sentimiento IA",
  resultsCountLabel: "mejores soluciones mundiales para",
  scannedQueriesLabel: "Idiomas analizados en paralelo:",
  sortLabel: "Ordenar:",
  sortScore: "Puntuación Viraltor",
  sortVelocity: "Velocidad (Vistas/día)",
  sortApproval: "Ratio Likes/Dislikes",
  sortComments: "Nº Comentarios",
  channelAgeLabel: "Filtro opcional — Fecha de creación del canal:",
  channelAll: "Todos los canales",
  channelEstablished: "Establecidos (> 3 años)",
  channelRising: "Nuevas joyas (< 3 años)",
  channelNew: "Muy recientes (< 18 meses)",
  periodLabel: "Período:",
  periodAll: "Cualquier fecha",
  period2y: "Últimos 2 años",
  period90d: "⚡ Tendencias 90 días",
  verdictBadge: "Veredicto Mundial IA · Solución #1 recomendada",
  verdictWatchBtn: "Ver + Gemini",
  precursorBadge: "Precursor mundial",
  bestSolutionBadge: "Mejor solución",
  scoreAiLabel: "Nota IA",
  velocityLabel: "Velocidad (50 %)",
  viewsPerDayUnit: "vistas/día",
  viewsUnit: "vistas",
  approvalLabel: "Aprobación (25 %)",
  positivePct: "positivo",
  sentimentLabel: "Opinión IA",
  sentimentPositive: "Positivo",
  sentimentMixed: "Mixto",
  sentimentNegative: "Negativo",
  commentsUnit: "comentarios",
  translatedToggleOriginal: "Traducido · ver original",
  translatedToggleAi: "Ver traducción IA",
  channelCreatedPrefix: "canal creado en",
  yearsUnit: "años",
  saveBtn: "Guardar",
  savedBtn: "Guardado",
  openYoutubeBtn: "Abrir en YouTube",
  watchGeminiBtn: "Ver + Gemini",
  newSearchBtn: "Nueva búsqueda IA",
  navExplore: "Buscador IA",
  navLibrary: "Mi Biblioteca",
  recentSearchesTitle: "Búsquedas recientes",
  exploreDomainsLabel: "Explorar por categoría",
  tabGemini: "Preguntar a Gemini",
  tabStudy: "Guía IA y Audio",
  geminiPlaceholder: "Pregunta a Gemini sobre este video…",
  listenAudioBtn: "Escuchar resumen traducido",
  stopAudioBtn: "Detener audio",
  keyTakeawaysTitle: "Puntos clave",
  actionPlanTitle: "Plan de acción rápido",
};

const PT: ViraltorDict = {
  ...EN,
  accessOlikartor: "Acessar Olikartor",
  heroBadge: "Buscador IA global do YouTube · 12 idiomas em paralelo",
  heroTitlePre: "Encontre ",
  heroTitleHighlight: "A melhor solução",
  heroTitlePost: " no YouTube de primeira.",
  searchPlaceholder: "Ex.: aprender DaVinci Resolve, criar um SaaS, produtos vencedores…",
  searchBtn: "Encontrar a melhor solução",
  searchingBtn: "Análise global IA…",
  worldwideToggle: "Busca mundial (12 idiomas em paralelo) + tradução automática",
  langLabel: "Idioma:",
  translatingLabel: "Traduzindo com IA…",
  resultsCountLabel: "melhores soluções mundiais para",
  sortLabel: "Ordenar:",
  channelAgeLabel: "Filtro opcional — Data de criação do canal:",
  channelAll: "Todos os canais",
  channelEstablished: "Estabelecidos (> 3 anos)",
  channelRising: "Em ascensão (< 3 anos)",
  channelNew: "Recentes (< 18 meses)",
  periodLabel: "Período:",
  periodAll: "Qualquer período",
  period2y: "Últimos 2 anos",
  period90d: "⚡ Tendências 90 dias",
  verdictBadge: "Veredito Mundial IA · Solução #1 recomendada",
  verdictWatchBtn: "Assistir + Gemini",
  precursorBadge: "Precursor mundial",
  bestSolutionBadge: "Melhor solução",
  velocityLabel: "Velocidade (50%)",
  viewsPerDayUnit: "views/dia",
  approvalLabel: "Aprovação (25%)",
  sentimentLabel: "Opinião IA",
  sentimentPositive: "Positivo",
  sentimentMixed: "Misto",
  sentimentNegative: "Negativo",
  saveBtn: "Salvar",
  savedBtn: "Salvo",
  openYoutubeBtn: "Abrir no YouTube",
  watchGeminiBtn: "Assistir + Gemini",
  tabGemini: "Perguntar ao Gemini",
  tabStudy: "Resumo IA & Áudio",
  geminiPlaceholder: "Pergunte ao Gemini sobre este vídeo…",
};

const DE: ViraltorDict = {
  ...EN,
  accessOlikartor: "Zu Olikartor",
  heroBadge: "Globale KI-YouTube-Suche · 12 Sprachen parallel",
  heroTitlePre: "Finde ",
  heroTitleHighlight: "DIE beste Lösung",
  heroTitlePost: " auf YouTube beim ersten Versuch.",
  searchBtn: "Beste Lösung finden",
  searchingBtn: "KI-Analyse läuft…",
  worldwideToggle: "Weltweite Suche (12 Sprachen parallel) + Auto-Übersetzung",
  langLabel: "Sprache:",
  translatingLabel: "KI übersetzt…",
  resultsCountLabel: "beste globale Lösungen für",
  sortLabel: "Sortieren:",
  channelAll: "Alle Kanäle",
  periodAll: "Alle Zeiträume",
  period2y: "Letzte 2 Jahre",
  period90d: "⚡ Trends 90 Tage",
  verdictBadge: "Globales KI-Urteil · Lösung #1",
  verdictWatchBtn: "Ansehen + Gemini",
  precursorBadge: "Weltweiter Vorreiter",
  bestSolutionBadge: "Beste Lösung",
  velocityLabel: "Geschwindigkeit (50 %)",
  viewsPerDayUnit: "Aufrufe/Tag",
  approvalLabel: "Zustimmung (25 %)",
  sentimentLabel: "KI-Stimmung",
  sentimentPositive: "Positiv",
  sentimentMixed: "Gemischt",
  sentimentNegative: "Negativ",
  saveBtn: "Speichern",
  savedBtn: "Gespeichert",
  openYoutubeBtn: "Auf YouTube öffnen",
  watchGeminiBtn: "Ansehen + Gemini",
  tabGemini: "Gemini fragen",
  tabStudy: "KI-Notizen & Audio",
};

const IT: ViraltorDict = {
  ...EN,
  accessOlikartor: "Vai a Olikartor",
  heroBadge: "Motore di ricerca IA globale su YouTube · 12 lingue in parallelo",
  heroTitlePre: "Trova ",
  heroTitleHighlight: "LA migliore soluzione",
  heroTitlePost: " su YouTube al primo colpo.",
  searchBtn: "Trova la soluzione migliore",
  searchingBtn: "Analisi globale IA…",
  worldwideToggle: "Ricerca mondiale (12 lingue in parallelo) + traduzione automatica",
  langLabel: "Lingua:",
  translatingLabel: "Traduzione IA…",
  verdictBadge: "Verdetto Mondiale IA · Soluzione #1",
  verdictWatchBtn: "Guarda + Gemini",
  precursorBadge: "Precursore mondiale",
  bestSolutionBadge: "Migliore soluzione",
  velocityLabel: "Velocità (50%)",
  approvalLabel: "Approvazione (25%)",
  sentimentLabel: "Recensioni IA",
  sentimentPositive: "Positivo",
  sentimentMixed: "Misto",
  sentimentNegative: "Negativo",
  saveBtn: "Salva",
  savedBtn: "Salvato",
  openYoutubeBtn: "Apri su YouTube",
  watchGeminiBtn: "Guarda + Gemini",
  tabGemini: "Chiedi a Gemini",
  tabStudy: "Scheda IA & Audio",
};

const AR: ViraltorDict = {
  ...EN,
  dir: "rtl",
  accessOlikartor: "فتح Olikartor",
  heroBadge: "محرك بحث يوتيوب عالمي بالذكاء الاصطناعي · 12 لغة بالتوازي",
  heroTitlePre: "اكتشف ",
  heroTitleHighlight: "أفضل حل",
  heroTitlePost: " على يوتيوب من المرة الأولى.",
  searchBtn: "ابحث عن أفضل حل",
  searchingBtn: "جاري التحليل العالمي…",
  worldwideToggle: "بحث عالمي (12 لغة بالتوازي) + ترجمة تلقائية",
  langLabel: "اللغة:",
  translatingLabel: "جاري الترجمة…",
  verdictBadge: "الحكم العالمي بالذكاء الاصطناعي · الحل رقم 1",
  verdictWatchBtn: "مشاهدة + Gemini",
  precursorBadge: "رائد عالمي",
  bestSolutionBadge: "أفضل حل",
  velocityLabel: "السرعة (50%)",
  approvalLabel: "الإعجاب (25%)",
  sentimentLabel: "رأي الذكاء الاصطناعي",
  sentimentPositive: "إيجابي",
  sentimentMixed: "متوازن",
  sentimentNegative: "سلبي",
  saveBtn: "حفظ",
  savedBtn: "محفوظ",
  openYoutubeBtn: "فتح في يوتيوب",
  watchGeminiBtn: "مشاهدة + Gemini",
  tabGemini: "اسأل Gemini",
  tabStudy: "ملخص وصوت AI",
};

const HI: ViraltorDict = {
  ...EN,
  accessOlikartor: "Olikartor खोलें",
  heroBadge: "ग्लोबल AI YouTube सर्च इंजन · 12 भाषाएं एक साथ",
  heroTitlePre: "YouTube पर ",
  heroTitleHighlight: "सबसे बेहतरीन समाधान",
  heroTitlePost: " पहली बार में खोजें।",
  searchBtn: "सर्वश्रेष्ठ समाधान खोजें",
  searchingBtn: "ग्लोबल AI विश्लेषण…",
  langLabel: "भाषा:",
  translatingLabel: "AI अनुवाद…",
  verdictWatchBtn: "देखें + Gemini",
  watchGeminiBtn: "देखें + Gemini",
  tabGemini: "Gemini से पूछें",
  tabStudy: "AI नोट्स और ऑडियो",
};

const ZH: ViraltorDict = {
  ...EN,
  accessOlikartor: "打开 Olikartor",
  heroBadge: "全球 AI YouTube 搜索引擎 · 12种语言并行扫描",
  heroTitlePre: "一键找到 YouTube 上",
  heroTitleHighlight: "全球最佳解决方案",
  heroTitlePost: "。",
  searchBtn: "寻找最佳方案",
  searchingBtn: "全球 AI 分析中…",
  worldwideToggle: "全球搜索（12种语言并行）+ 自动翻译",
  langLabel: "语言：",
  translatingLabel: "AI 翻译中…",
  verdictBadge: "全球 AI 裁决 · 第 1 名推荐方案",
  verdictWatchBtn: "观看 + Gemini",
  precursorBadge: "全球先驱",
  bestSolutionBadge: "最佳方案",
  velocityLabel: "增速 (50%)",
  approvalLabel: "好评率 (25%)",
  sentimentLabel: "AI 评论分析",
  sentimentPositive: "好评",
  sentimentMixed: "中立",
  sentimentNegative: "差评",
  saveBtn: "收藏",
  savedBtn: "已收藏",
  openYoutubeBtn: "在 YouTube 打开",
  watchGeminiBtn: "观看 + Gemini",
  tabGemini: "向 Gemini 提问",
  tabStudy: "AI 笔记与语音",
};

const JA: ViraltorDict = {
  ...EN,
  accessOlikartor: "Olikartor を開く",
  heroBadge: "グローバル AI YouTube 検索エンジン · 12言語を同時分析",
  heroTitlePre: "YouTubeで",
  heroTitleHighlight: "世界最高の解決策",
  heroTitlePost: "を一発で見つける。",
  searchBtn: "最適な解決策を探す",
  searchingBtn: "グローバル AI 分析中…",
  langLabel: "言語:",
  translatingLabel: "AI 翻訳中…",
  verdictWatchBtn: "視聴 + Gemini",
  watchGeminiBtn: "視聴 + Gemini",
  tabGemini: "Gemini に質問",
  tabStudy: "AI 要約 & 音声",
};

const KO: ViraltorDict = {
  ...EN,
  accessOlikartor: "Olikartor 열기",
  heroBadge: "글로벌 AI YouTube 검색 엔진 · 12개 언어 동시 분석",
  heroTitlePre: "YouTube에서 ",
  heroTitleHighlight: "세계 최고의 해결책",
  heroTitlePost: "을 한 번에 찾으세요.",
  searchBtn: "최고의 해결책 찾기",
  searchingBtn: "글로벌 AI 분석 중…",
  langLabel: "언어:",
  translatingLabel: "AI 번역 중…",
  verdictWatchBtn: "시청 + Gemini",
  watchGeminiBtn: "시청 + Gemini",
  tabGemini: "Gemini에게 질문",
  tabStudy: "AI 요약 및 오디오",
};

const TR: ViraltorDict = {
  ...EN,
  accessOlikartor: "Olikartor'a Git",
  heroBadge: "Küresel Yapay Zeka YouTube Arama Motoru · 12 dil paralel",
  heroTitlePre: "YouTube'daki ",
  heroTitleHighlight: "EN iyi çözümü",
  heroTitlePost: " tek seferde bul.",
  searchBtn: "En iyi çözümü bul",
  searchingBtn: "Küresel YZ analizi…",
  langLabel: "Dil:",
  translatingLabel: "YZ çeviriyor…",
  verdictWatchBtn: "İzle + Gemini",
  watchGeminiBtn: "İzle + Gemini",
  tabGemini: "Gemini'ye Sor",
  tabStudy: "YZ Özeti & Ses",
};

const DICTIONARIES: Record<string, ViraltorDict> = {
  fr: FR,
  en: EN,
  es: ES,
  pt: PT,
  de: DE,
  it: IT,
  ar: AR,
  hi: HI,
  zh: ZH,
  ja: JA,
  ko: KO,
  tr: TR,
};

export function getDict(lang: string): ViraltorDict {
  const code = (lang || "fr").toLowerCase().slice(0, 2);
  return DICTIONARIES[code] ?? EN;
}

export function detectBrowserLang(): string {
  if (typeof navigator === "undefined") return "fr";
  const raw = (navigator.language || "fr").toLowerCase().slice(0, 2);
  return raw in DICTIONARIES ? raw : "fr";
}
