/**
 * Règles de modération indépendantes de Discord et de MariaDB.
 * Les fonctions sont testables sans connexion au serveur.
 */

/**
 * Uniformise un message avant de comparer son contenu.
 * NFKC harmonise certaines variantes Unicode ; la casse et les espaces
 * superflus sont ensuite neutralisés.
 * @param {string} text Message à normaliser.
 * @returns {string} Texte normalisé.
 */
export function normalize(text) {
    return text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

/**
 * Recherche des indices locaux de liens suspects.
 * Cette heuristique ne constitue pas une vérification de réputation.
 * @param {string} text Contenu du message.
 * @returns {boolean} Présence d'au moins une URL jugée suspecte.
 */
export function suspicious(text) {
    // Extrait les liens HTTP et HTTPS du message.
    const urls = text.match(/https?:\/\/[^\s<>]+/gi) || [];
    return urls.some(raw => {
        try {
            const u = new URL(raw);
            const h = u.hostname.toLowerCase();
            // Identifiants dans l'URL, domaine punycode, adresse IPv4 ou
            // imitation de marques hors des domaines autorisés.
            return !!u.username || !!u.password || h.includes('xn--') || /^(\d{1,3}\.){3}\d{1,3}$/.test(h) || (/discord|steam|nitro/.test(h) && !['discord.com', 'discord.gg', 'discord.gift', 'steampowered.com', 'steamcommunity.com'].some(d => h === d || h.endsWith('.' + d)));
        }
        catch {
            // Une URL extraite mais impossible à analyser est jugée suspecte.
            return true;
        }
    });
}

/**
 * Évalue le flood et la répétition de messages dans une fenêtre temporelle.
 * @param {Array<{time: number, text: string}>} history Historique précédent.
 * @param {string} text Nouveau message.
 * @param {number} now Horodatage courant en millisecondes.
 * @param {number} seconds Durée de la fenêtre en secondes.
 * @param {number} flood Seuil de messages dans la fenêtre.
 * @param {number} spam Seuil de répétitions du même contenu.
 * @returns {{recent: Array, flood: boolean, spam: boolean}} Résultat de la détection.
 */
export function detect(history, text, now, seconds, flood, spam) {
    // Écarte les messages trop anciens sans modifier le tableau d'origine.
    const recent = history.filter(x => now - x.time < seconds * 1000);
    const normalized = normalize(text);
    // Le message courant compte dans les deux seuils.
    recent.push({ time: now, text: normalized });
    // Le spam exige un contenu non vide ; le flood compte tous les messages.
    return { recent: recent.slice(-100), flood: recent.length >= flood, spam: !!normalized && recent.filter(x => x.text === normalized).length >= spam };
}
