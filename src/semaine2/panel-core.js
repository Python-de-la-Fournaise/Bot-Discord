/** Recherche prudente du panneau : un échec réseau n'autorise jamais un nouvel envoi. */
export function panelMarker(kind){return 'PDLF • Classement XP · '+kind;}
export function isOwnedPanel(message,kind,bot){
    return message?.author?.id===bot&&message.embeds?.some(e=>e.footer?.text===panelMarker(kind));
}
export async function findPanelMessage(channel,row,bot){
    if(row.message_id){
        try{
            const m=await channel.messages.fetch({message:row.message_id,force:true});
            if(!isOwnedPanel(m,row.kind,bot))throw new Error('Le message enregistré ne correspond pas au panneau.');
            return m;
        }catch(e){if(Number(e.code)!==10008)throw e;}
    }
    // Récupère aussi un message envoyé juste avant un arrêt entre publication et écriture SQL.
    const recent=await channel.messages.fetch({limit:100});
    return recent.find(m=>isOwnedPanel(m,row.kind,bot))??null;
}
