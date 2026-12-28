# PDLF V1.0.0 — Semaine 2

Cette version remplace la livraison V0.8 qui n'a pas été installée.
Elle s'applique à la V0.7 française et conserve les données de modération.
La création immédiate d'embeds reprend les options et contrôles du patch d'Irham. La planification et le répertoire sont des compléments intégrés à relire en binôme.

## Règles d'expérience

10 XP par message texte ou pièce jointe admissible (gain par message unique, pas
de crédit pour les bots, webhooks, messages système, messages vides ou détectés
par une protection active). Le délai texte est configurable dans rules.js :
COOLDOWN_MS = 0 par défaut, 60000 si le tuteur exige le cahier des charges initial
« une fois par minute ». Les membres exemptés de modération conservent leur exemption.

25 XP par bloc de cinq minutes de présence vocale continue. Au moins deux humains
éligibles dans le même salon vocal normal (hors salon AFK, sans bots ni membres sourds).
Les membres muets mais non sourds peuvent participer : le bot observe la présence,
pas le fait de parler réellement. Aucun enregistrement de voix. Une session est
remise à zéro en cas de départ, changement de salon, passage sous deux ou redémarrage.
Aucun crédit pour une période pendant laquelle le bot est arrêté.
La vérification s'effectue toutes les 15 secondes ; un crédit peut être légèrement
décalé selon la connexion et les tâches serveur.

Les deux sources contribuent au classement général permanent et mensuel.
Le solde permanent peut être administré sans fausser le classement mensuel.
Le vainqueur mensuel obtient jusqu'à 500 XP permanents, une seule fois après la
clôture (minuit à La Réunion + deux minutes), même après redémarrage.
En cas d'égalité, l'identifiant Discord est le critère stable de départage.

Le niveau n est atteint pour round(100 × n^1,65) XP cumulés. La difficulté augmente.
Il n'existe pas de dernier niveau de jeu. La seule borne est la précision numérique
de JavaScript (9 007 199 254 740 991 XP, largement au-delà d'une utilisation normale).
Les onze récompenses sont des grades et non une limite de niveau.

| Grade | Niveau débloqué | XP cumulés |
|---|---:|---:|
| Connexion (initial) | 0 | 0 |
| Initialisation | 1 | 100 |
| Téléchargement | 3 | 613 |
| Byte | 5 | 1 423 |
| Ko | 10 | 4 467 |
| Mo | 15 | 8 721 |
| Go | 20 | 14 018 |
| To | 30 | 27 368 |
| 5 To | 40 | 43 995 |
| 10 To | 60 | 85 891 |
| 50 To | 80 | 138 070 |
| 100 To | 100 | 199 526 |

Le barème, les montants et les grades sont des propositions à valider avec le tuteur.
Les rôles de grade sont facultatifs, dédiés, sans permissions et sous la hiérarchie
du bot et de l'administrateur. Aucun rôle universitaire n'est automatiquement retiré.
Les grades atteints restent acquis en cas de retrait XP. Une commande de synchronisation
permet d'attribuer les rôles manqués ou nouvellement configurés.

## Commandes

| Commande | Fonction |
|---|---|
| /niveau [membre] | Profil XP en embed, rangs et montant nécessaire au niveau suivant |
| /classement-xp [periode] [page] | Classement permanent/mensuel paginé, privé |
| /paliers-xp | Grades et seuils |
| /recompenses-mensuelles | Vainqueurs des mois clos |
| /xp-gerer ajout membre montant motif | Crédit permanent |
| /xp-gerer retrait membre montant motif | Débit permanent |
| /xp-gerer transfert source destination montant motif | Transfert atomique |
| /xp-recompense definir niveau role | Associe un rôle au numéro de grade (1–11) |
| /xp-recompense retirer niveau | Retire l'association |
| /xp-recompense liste | Affiche les associations |
| /xp-recompense synchroniser membre | Attribue les grades acquis |
| /xp-salons definir type salon | Configure le salon des classements ou des niveaux |
| /xp-salons etat | Affiche les salons enregistrés |
| /commande-personnalisee creer nom description reponse | Crée une véritable commande slash |
| /commande-personnalisee modifier nom description reponse | Modifie son texte |
| /commande-personnalisee supprimer nom | Supprime cette commande uniquement |
| /commande-personnalisee liste [page] | Inventaire admin des commandes personnalisées |

Les commandes d'administration exigent Gérer le serveur ; les changements de rôles
exigent également Gérer les rôles. Les réponses aux commandes restent privées.
Les noms déjà enregistrés sont protégés contre l'écrasement. Une commande personnalisée
renvoie un embed de texte configurable, pas un moteur d'exécution de code ou un accès
automatique aux données d'emploi du temps.

## Salons et embeds persistants

Créer trois salons textuels (ou choisir ceux validés par le tuteur) :
- #classement-permanent : /xp-salons definir type:Classement permanent salon:...
- #classement-mensuel : /xp-salons definir type:Classement mensuel salon:...
- #level-up : /xp-salons definir type:Montées de niveau salon:...

Le bot doit avoir Voir le salon, Envoyer des messages, Intégrer des liens, Joindre des
fichiers et Voir l'historique. Chaque panneau a son propre message, avec bannière
originale et top 10. Les panneaux restent dans le même message et sont actualisés
au plus toutes les 60 secondes. Les IDs sont conservés dans MariaDB.
Au redémarrage le bot retrouve puis édite l'ancien message, sans en créer un nouveau.
Si le message a été réellement supprimé (code Discord 10008), le bot le recherche
dans les 100 derniers messages puis le recrée si absent. Une indisponibilité réseau ou
une erreur de permissions n'est jamais interprétée comme une suppression.
Si un arrêt survient entre l'envoi initial et l'enregistrement de son ID, la recherche
du marqueur permet normalement de retrouver le panneau dans les 100 derniers messages.
Un changement volontaire de salon crée un panneau dans le nouveau salon puis tente
de supprimer l'ancien message signé. Ne pas exécuter deux instances simultanées du bot.

Le salon de niveau reçoit une vraie annonce lors d'un franchissement, avec carte PNG
de célébration, niveau précédent, nouveau niveau et XP. Plus de barre de progression
ni de limite /11. Le profil /niveau donne uniquement les informations dans un embed.
L'annonce de niveau est un événement unique : elle n'est pas réémise au redémarrage.
En cas d'arrêt ou d'erreur Discord pendant l'annonce, le solde reste enregistré mais
l'annonce peut manquer. Les tickets, signalements et historiques sont des réponses
ou événements ponctuels : ils ne sont pas republiés au redémarrage.
Les annonces programmées sont conservées en base et traitées à leur échéance.
Leur fonctionnement réel reste à vérifier sur Discord.

Les images PNG sont dessinées localement sans dépendance supplémentaire, avec un
atlas de glyphes DejaVu (licence jointe). L'avatar apparaît dans l'embed de level-up.
Les caractères non présents dans l'atlas peuvent être remplacés par un caractère
de substitution dans l'image ; Discord conserve le nom complet dans son embed.

## Export web

MariaDB est la source de vérité. Migration additive au démarrage :
database/migrations/002_semaine2_xp.sql. Cette archive est destinée à la V0.7
n'ayant pas installé la V0.8 antérieure ; ne pas appliquer sur un schéma XP existant
sans contrôle et migration adaptée.

Le fichier privé data/xp/ID_SERVEUR.json (schemaVersion 2) contient rewardTiers,
permanent (userId, rank, xp, level, title), monthly (userId, rank, xp, textXP, voiceXP),
rewards et une date de génération. Actualisé toutes les 15 secondes si changements,
au minimum une fois par minute. Écriture atomique et accès 0600. Les ID sont des
chaînes, aucune donnée de conversation ou aucun secret n'est exporté.
Ne pas exposer l'export directement au public ; le site doit filtrer les données via
un backend autorisé. Le fichier est ignoré par Git.

## Vérification en conditions réelles

1. Installer depuis V0.7, exécuter npm test. Vérifier les 31 tests, sans saut, avec discord.js installé.
2. Redémarrer seulement pdlf-bot après les tests et regarder les logs.
3. Vérifier /ping et /historique-sanctions.
4. Configurer les trois salons avec /xp-salons definir.
5. Envoyer deux messages admissibles distincts : +20 XP, puis contrôler le profil.
6. Rester seul dans un vocal cinq minutes : aucun XP vocal.
7. Rejoindre à deux, rester cinq minutes : +25 XP chacun. Quitter avant cinq minutes :
   aucun crédit de bloc. La présence AFK, d'un bot ou d'un membre sourd ne suffit pas.
8. Créditer un compte de test jusqu'au niveau suivant : vérifier le PNG de level-up.
9. Noter les ID des deux messages de classement, redémarrer puis vérifier que les ID
   sont identiques et que les contenus s'actualisent.
10. Vérifier les commandes personnalisées, les transferts, les droits et l'export.
11. Tester la clôture mensuelle dans une base de test séparée, sans modifier l'horloge
    du serveur de production ni insérer de faux gains dans la vraie base.

Vérifications locales : 24 tests réussis (5 existants et 19 nouveaux), plus 3 tests conditionnels Discord.js à exécuter sur Debian (dépendance absente ici), installation sur une
copie V0.7, validation syntaxique, PNG générés et examinés, transactions SQL et
récupération de panneaux simulées. Les interactions/API Discord et MariaDB réelles
restent à valider sur le serveur de test. Aucun push GitHub ni accès au serveur réel.

## Annonces et répertoire

- `/embed-creer salon titre description [couleur] [image] [pied-de-page] [date]` : envoi immédiat ou date locale `AAAA-MM-JJ HH:mm` (La Réunion).
- `/embed-programmes liste`, `modifier`, `annuler` : suivi des annonces programmées.
- `/commandes [page]` : commandes du bot compatibles avec les permissions par défaut du membre dans le salon. Les restrictions spécifiques d'intégration Discord ne sont pas garanties par ce répertoire.

Les annonces en attente sont reprises après redémarrage. Un envoi interrompu au statut `sending` doit être vérifié manuellement : aucun renvoi automatique ambigu. Les annonces ponctuelles ne sont pas republiées à chaque démarrage.

## Validation avant livraison

Les tests locaux ne remplacent pas les essais sur MariaDB et Discord. Tester les droits du salon, les commandes, les XP texte/vocal, les deux classements après redémarrage, la planification et les rôles. Vérifier le barème avec le tuteur, notamment le délai textuel initial de 60 secondes.
