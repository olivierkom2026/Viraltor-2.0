# Viraltor mobile — PWA, Play Store, App Store (vision long terme)

État au 27 décembre 2026 : responsive téléphone en place (cibles tactiles
≥ 44 px, anti-zoom iOS, modale vidéo plein écran portrait, safe areas) et
PWA de base installable (manifest, icônes 192/512 + maskable générées par le
serveur, `display: standalone`, theme-color). Rien n'est activé ni payé sur
les stores : ce document décrit la voie, à lancer quand l'outil sera
commercialisable (comptes utilisateurs + base de données + barrière pro
d'abord, voir `docs/dubbing-pro-and-voice-plan.md`).

## Android — Play Store (voie TWA)

1. La PWA actuelle suffit comme socle : manifest valide, icônes 192/512,
   HTTPS (Vercel), `start_url` et `display: standalone`.
2. Empaqueter en **Trusted Web Activity** via PWABuilder (pwabuilder.com)
   ou Bubblewrap : génère un projet Android qui ouvre le site en plein écran.
3. Publier le fichier **Digital Asset Links**
   (`/.well-known/assetlinks.json`) sur le domaine pour prouver la propriété
   et retirer la barre d'adresse.
4. Compte **Google Play Console** (frais unique de 25 $US, à revérifier),
   fiche store (captures téléphone, description, politique de
   confidentialité obligatoire), piste de test interne puis production.
5. Points de vigilance : règles Play sur les abonnements (paiement via Google
   Play Billing pour les biens numériques vendus dans l'app — à arbitrer avec
   Mobile Money côté web), contenu YouTube tiers (lecteur officiel intégré,
   pas de téléchargement de vidéos), cible API Android à jour chaque année.

## iPhone — App Store (voie Capacitor)

1. iOS ne supporte pas les TWA : empaqueter le même code web avec
   **Capacitor** (coquille native WKWebView + plugins), ou à terme une app
   React Native si le besoin natif grandit.
2. Compte **Apple Developer** (99 $US/an, à revérifier), Mac ou service CI
   macOS pour compiler/signier, certificats et profils de provisionnement.
3. Revue Apple : l'app doit apporter une valeur native suffisante (règle
   4.2 « minimum functionality » — une simple coquille de site peut être
   refusée), achats intégrés via StoreKit pour l'abonnement pro vendu dans
   l'app (commission Apple), politique de confidentialité et étiquettes de
   confidentialité, suppression de compte dans l'app si comptes créés.
4. En attendant : la PWA s'installe aussi sur iPhone via Safari
   « Ajouter à l'écran d'accueil » (icône + plein écran), sans store.

## Ordre recommandé

1. Identité et cœur du produit, comptes + base de données, barrière pro.
2. PWA installable testée sur vrais téléphones Android/iPhone.
3. Play Store via TWA (le plus rapide, réutilise la PWA).
4. App Store via Capacitor quand le revenu justifie le compte Apple et la
   maintenance native.
