# Bot Discord — Python de la Fournaise

## Présentation

Ce projet s'inscrit dans le cadre de notre stage
de troisième année de Licence Informatique à
l'Université de La Réunion.

L'objectif est de développer et de maintenir un bot
Discord répondant aux besoins de l'association
Python de la Fournaise (PDLF).

## Technologies utilisées

- JavaScript
- Node.js 24
- Discord.js 14
- MariaDB
- Debian 12
- Git et GitHub
- PM2

## Répartition des contributions

### Rafaël LABACHE LAW-HANG

J'ai mis en place l'environnement de développement,
la structure du projet et la base de données.

Mes contributions concernent :

- La protection contre le flood.
- La protection contre le spam.
- La détection des liens suspects.
- Le système de signalement.
- La gestion des sanctions administratives.
- Le système de tickets.
- La configuration des salons de réception.
- L'environnement de développement collaboratif.
- L'intégration et les tests des fonctionnalités.

### Irham

Irham a développé la consultation de l'historique
des sanctions d'un membre.

Sa contribution comprend :

- La récupération des sanctions depuis MariaDB.
- La vérification des permissions.
- La pagination des résultats.
- L'affichage détaillé des sanctions.
- La création de la migration SQL correspondante.

## Commandes disponibles

| Commande | Description |
|---|---|
| /ping | Vérifier la disponibilité du bot |
| /antiflood | Configurer la protection contre le flood |
| /antispam | Configurer la protection contre le spam |
| /antilink | Configurer la détection des liens suspects |
| /signaler | Transmettre un signalement |
| /config-signalements | Configurer le salon de signalement |
| /ticket | Transmettre une demande d'assistance |
| /config-tickets | Configurer le salon de réception |
| /warn | Adresser un rappel à l'ordre |
| /kick | Expulser un membre |
| /ban | Bannir un membre |
| /historique-sanctions | Consulter les sanctions d'un membre |

## Installation

Prérequis : Node.js 24 et MariaDB.

    npm ci
    cp .env.example .env

Renseigner les variables d'environnement nécessaires
dans le fichier .env.

## Exécution

    npm start

Les tables nécessaires sont initialisées au démarrage.

## Tests unitaires

    npm test

Les tests couvrent la normalisation des messages,
le spam, le flood, l'expiration des historiques
et la détection des liens suspects.

## Sécurité

- Les identifiants sont stockés hors du code source.
- Les permissions sont vérifiées avant les actions.
- Les requêtes SQL utilisent des paramètres.
- Les sanctions sont enregistrées en base de données.
- Les réponses aux commandes sont éphémères.
- Les protections sont désactivées par défaut.

La détection des liens repose sur une heuristique locale.
Les tickets sont transmis à un salon de réception,
sans création de salons individuels.

## Organisation du développement

Le développement est réparti entre plusieurs branches Git.

- main : branche principale.
- dev/rafael : développement de Rafaël.
- dev/irham : développement d'Irham.

Les contributions sont intégrées après vérification
de leur compatibilité et réalisation des tests.

## Fonctionnalités de la semaine 2

- XP textuel et vocal, niveaux évolutifs et onze grades de récompense.
- Classements permanent et mensuel, panneaux persistants et export JSON privé.
- Commandes personnalisées et administration des XP.
- Annonces immédiates et programmées, répertoire des commandes.

La création immédiate des embeds reprend le travail d'Irham ; les compléments
et l'intégration sont à relire et tester en binôme.

## Utilisation de l'intelligence artificielle

Dans le cadre de ce projet, je me suis appuyé sur
l'intelligence artificielle comme outil d'assistance
au développement.

Son utilisation a notamment contribué à :

- Améliorer la lisibilité et la qualité du code.
- Approfondir les commentaires techniques en français.
- Simplifier certaines portions du code lorsque cela
  était pertinent, sans modifier les fonctionnalités
  attendues.
- Faciliter la compréhension et la maintenance du projet.

Les modifications ont fait l'objet de vérifications
syntaxiques et de tests unitaires afin de limiter
les risques de régression.

## État du projet

Version actuelle : 1.0.0

Projet en cours de développement dans le cadre du stage.
Les fonctionnalités restent soumises à la validation
du tuteur.

## Semaine 2 — V1.0

Consulter [la documentation XP et commandes personnalisées](docs/SEMAINE_2.md).
