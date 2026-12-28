/** Validation des annonces et conversion de l'heure locale de La Réunion (UTC+4). */
export function reunionDate(value) {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) throw new RangeError('Format attendu : AAAA-MM-JJ HH:mm.');
    const date = new Date(value.replace(' ', 'T') + ':00+04:00');
    if (!Number.isFinite(+date) || new Date(+date+14400000).toISOString().slice(0,16).replace('T',' ')!==value)
        throw new RangeError('Date invalide.');
    return +date;
}
export function validateAnnouncement(data) {
    if (!data.title?.trim() || !data.description?.trim() || data.title.length>256 || data.description.length>4000 || (data.footer?.length??0)>1500 || data.title.length+data.description.length+(data.footer?.length??0)>5700)
        throw new RangeError('Titre ou contenu invalide, ou limite Discord dépassée.');
    if (!/^#?[0-9a-f]{6}$/i.test(data.color)) throw new RangeError('Couleur invalide : utilisez #3498DB.');
    if(data.image){let url;try{url=new URL(data.image);}catch{throw new RangeError('URL image invalide.');}if(!['http:','https:'].includes(url.protocol))throw new RangeError('URL HTTP(S) requise.');}
    return data;
}
