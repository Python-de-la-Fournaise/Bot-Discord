export function normalize(text) { return text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' '); }
export function suspicious(text) {
 const urls = text.match(/https?:\/\/[^\s<>]+/gi) || [];
 return urls.some(raw => { try { const u = new URL(raw); const h=u.hostname.toLowerCase(); return !!u.username || !!u.password || h.includes('xn--') || /^(\d{1,3}\.){3}\d{1,3}$/.test(h) || (/discord|steam|nitro/.test(h) && !['discord.com','discord.gg','discord.gift','steampowered.com','steamcommunity.com'].some(d=>h===d||h.endsWith('.'+d))); } catch { return true; } });
}
export function detect(history, text, now, seconds, flood, spam) {
 const recent=history.filter(x=>now-x.time<seconds*1000); const normalized=normalize(text);
 recent.push({time:now,text:normalized});
 return {recent:recent.slice(-100), flood:recent.length>=flood, spam:!!normalized&&recent.filter(x=>x.text===normalized).length>=spam};
}
