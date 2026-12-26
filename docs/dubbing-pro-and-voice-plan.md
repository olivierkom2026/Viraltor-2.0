# Viraltor — Plan barrière PRO et voix clonée (à valider, non activé)

Document de décision du 26/12/2026. Rien ici n'est activé : pas de faux paywall,
aucun nouveau service payant branché sans l'accord d'Olivier.

## 1. Barrière PRO minimale (le doublage est aujourd'hui gratuit et anonyme)

État actuel : Supabase est présent mais le schéma ne contient que recherches et
favoris. Aucune table profil/abonnement, aucun contrôle dans `/api/dubbing/*`.

Plan minimal, dans l'ordre :
1. Auth Supabase (email + Google) côté client, session SSR déjà en place.
2. Tables : `profiles` (id, country, default_lang) et `subscriptions`
   (user_id, plan, status, current_period_end, provider, provider_ref).
3. Contrôle serveur dans `/api/dubbing/script` et `/api/dubbing/tts` :
   session requise + abonnement actif, sinon `402` avec message d'upsell.
   Le contrôle doit être serveur : un badge UI ne protège rien.
4. Paiement adapté au marché : Mobile Money (Orange/MTN) via un agrégateur
   local d'abord, carte ensuite. Ne pas lancer Stripe seul pour le Cameroun.
5. Quotas par plan (minutes de doublage/mois) pour maîtriser le coût TTS,
   compteur d'usage par utilisateur.
6. Essai gratuit limité (ex. 3 doublages) plutôt qu'accès anonyme illimité.

## 2. Voix clonée / fournisseur supérieur (option, coût estimé)

Aujourd'hui : Gemini TTS (direction de prosodie ajoutée) + relais Edge Neural.
Pour rapprocher la voix de l'original (clonage de la voix du créateur dans la
langue cible), l'option de référence est ElevenLabs. Tarifs API publics
relevés fin décembre 2026 (à revérifier avant engagement) :
- TTS qualité (v4/v3/Multilingual) : ~0,08 $ / 1 000 caractères
  (≈ 0,08 $ par minute de parole, soit ~1,35 $ pour une vidéo de 17 min).
- TTS rapide (Flash/Turbo) : ~0,04 $ / 1 000 caractères.
- Dubbing v1 (préserve la voix) : ~0,50 $/min sans filigrane
  (≈ 8,50 $ pour 17 min) ; Dubbing v2 : ~2,20 $/min.
- Plans : Starter 6 $/mois, Creator 22 $/mois, Pro 99 $/mois.

Recommandation : rester sur Gemini + Edge tant que le doublage est gratuit ;
n'activer ElevenLabs (TTS v4 avec voix clonée ou Dubbing v1) que derrière la
barrière PRO, avec quotas, car le coût par vidéo devient réel. Attention
juridique : cloner la voix d'un créateur tiers pour un usage commercial
demande un cadre (consentement/conditions d'utilisation) à valider.

## Diarisation multi-intervenants (26/12/2026)

Constat avant renforcement : partiellement intégré. Chaque segment portait
déjà sexe + tranche d'âge et la voix TTS en dépendait, mais sans identifiant
d'intervenant : deux personnes du même sexe/âge partageaient la même voix,
le ton/rythme étaient globaux, et rien ne garantissait la cohérence entre
tranches de 2 minutes.

Renforcement (stack existante, aucun service payant ajouté) :
- Registre d'intervenants stable sur toute la vidéo (`src/lib/viraltor/speakers.ts`) :
  id S1/S2/…, sexe apparent, âge/maturité, ton, rythme, rôle ; transmis de
  tranche en tranche, borné à 8 intervenants (au-delà : voix la plus proche).
- Prompt de script : diarisation explicite, coupe à chaque changement de
  personne, voix off = intervenant à part, réutilisation des ids connus.
- Voix distincte et stable par intervenant : catalogues Gemini et Edge
  tournés selon la variante (rang parmi les semblables), hauteur Edge
  différenciée quand le catalogue d'une langue est épuisé, direction vocale
  par personnage (sexe + maturité + ton + rythme propres).
- Fusion de segments uniquement au sein du même intervenant ; clé de cache
  audio incluant intervenant + variante.
- Vérification sans clés : `node scripts/verify-speakers.mjs`
  (mono-intervenant, dialogue F/H, multi-âges, réapparition, registre borné).

Limites honnêtes : la détection des intervenants repose sur l'écoute de
Gemini par tranche (pas de modèle de diarisation dédié) ; le catalogue de
voix par langue reste fini, surtout hors fr/en/es/pt/de/it/zh côté Edge ;
les chevauchements de voix sont attribués à la voix dominante.

## Téléchargement premium (26/12/2026)

Demande d'Olivier : après le doublage, télécharger la vidéo avec l'audio
doublé, en respectant ses paramètres (volume original baissé/coupé, volume
du doublage), accessible uniquement aux utilisateurs premium.

### Ce qui est implémenté : export de la piste audio doublée (PRO)

- Bouton « Télécharger l'audio doublé » avec badge PRO dans l'espace vidéo.
- Export WAV de la piste doublée complète et synchronisée : segments
  assemblés à leurs timecodes exacts, silences préservés, même calibration
  de vitesse que la lecture (0,92–1,12), volume du curseur Doublage appliqué.
- Assemblage côté client (OfflineAudioContext), aucune dépendance lourde,
  aucun coût serveur. Nom de fichier : titre + langue (+ `-partiel` si le
  doublage n'est pas encore complet, état signalé honnêtement à l'écran).
- Pas de faux paywall : l'auth/abonnement n'existant pas encore, le bouton
  est visible PRO et l'export fonctionne pour tester. Point d'accroche de
  la future barrière : vérifier l'abonnement dans `exportDubbedAudio()`
  (et côté serveur quand l'export passera par une route API).

### Pourquoi pas la vidéo YouTube muxée

Télécharger la vidéo YouTube pour la remuxer avec l'audio doublé violerait
les conditions d'utilisation de YouTube et les droits d'auteur des
créateurs, avec un risque direct pour le SaaS (blocage API, retrait,
responsabilité). Le curseur « volume original » ne peut donc pas être
appliqué à un fichier exporté : l'export ne contient que l'audio généré
par Viraltor, qui appartient au produit.

### Voie « vidéo muxée » légitime, à construire plus tard

Pour les vidéos appartenant à l'utilisateur (uploadées par lui, ou dont il
détient les droits) : upload -> extraction audio -> doublage Viraltor ->
muxage ffmpeg (piste originale duckée selon le curseur + piste doublée)
-> fichier vidéo téléchargeable. C'est là, et seulement là, que les deux
curseurs de volume s'appliqueront au fichier final. À brancher derrière la
barrière PRO avec quotas (coût de calcul/stockage réel).

## Historique recherches + visionnage (26/12/2026)

Demande d'Olivier : en plus de la Bibliothèque (solutions sauvegardées),
voir les recherches faites et les vidéos/solutions sélectionnées, comme
l'historique YouTube.

État avant : bibliothèque locale (`viraltor.saved.v1`, 50 max) et simple
liste de requêtes récentes en barre latérale (`viraltor.history.v1`,
12 chaînes, sans date ni visionnage). Supabase ne stocke que des
recherches anonymes côté serveur (`viraltor_searches`), pas d'historique
utilisateur.

Implémenté, 100 % local navigateur (aucun compte requis, données chez
l'utilisateur) :
- Recherches : requête, date/heure, nombre de solutions, relance en un
  clic ; 50 max, déduplication avec remontée en tête
  (`viraltor.history.searches.v2`, migration automatique depuis la v1).
- Visionnage : vidéos ouvertes (miniature, titre, chaîne, durée, date
  d'ouverture, langue de doublage), réouverture en un clic dans l'espace
  vidéo ; 100 max, déduplication par vidéo
  (`viraltor.history.watch.v2`).
- Entrée « Historique » à côté de la Bibliothèque, sections Recherches /
  Vidéos ouvertes, effacement par élément ou total, libellés dans les
  12 langues de l'interface. Logique pure dans
  `src/lib/viraltor/history.ts`, vérifiée par `scripts/verify-history.mjs`.

Passage futur au compte utilisateur (documenté, non activé) : quand
l'auth Supabase de la barrière PRO existera, créer
`user_search_history` (user_id, query, result_count, lang, created_at) et
`user_watch_history` (user_id, video_id, snapshot JSON, dub_lang,
created_at), synchroniser à la connexion (fusion locale + serveur,
déduplication par requête/vidéo, la plus récente gagne), RLS par
utilisateur, et garder le local comme cache hors-ligne. Ne pas activer
avant l'auth : sans compte, un historique serveur serait anonyme et
non rattachable.
