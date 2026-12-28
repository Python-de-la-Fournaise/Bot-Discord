/** Moteur PNG autonome avec typographie anticrénelée, sans dépendance native.
 * L'atlas de glyphes DejaVu est embarqué avec sa licence.
 */
import {deflateSync,gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
const atlas=JSON.parse(gunzipSync(readFileSync(new URL('./assets/fonts.json.gz',import.meta.url))));
for(const fonts of Object.values(atlas))for(const g of Object.values(fonts))g[5]=Buffer.from(g[5],'base64');

const C={ink:[9,17,29],navy:[13,33,50],cream:[255,244,218],white:[233,242,250],muted:[154,180,200],gold:[255,192,77],orange:[255,118,67],blue:[75,177,223]};
function chunk(type,data){
    const name=Buffer.from(type),bytes=Buffer.concat([name,data]);let crc=0xffffffff;
    for(const byte of bytes){crc^=byte;for(let b=0;b<8;b++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    const header=Buffer.alloc(4),tail=Buffer.alloc(4);header.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
    return Buffer.concat([header,bytes,tail]);
}
function canvas(w,h,accent=C.gold){
    const pixels=Buffer.alloc(w*h*3);
    const blend=(x,y,c,a=1)=>{
        x=Math.floor(x);y=Math.floor(y);if(x<0||y<0||x>=w||y>=h||a<=0)return;
        const i=(y*w+x)*3;
        for(let k=0;k<3;k++)pixels[i+k]=Math.round(pixels[i+k]*(1-a)+c[k]*a);
    };
    // Dégradé nuit volcanique, halos doux et texture de grille discrète.
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=(y*w+x)*3,t=x/w;
        const glow=Math.exp(-((x-w*.82)**2/(w*.24)**2+(y-h*.42)**2/(h*.68)**2));
        const glow2=Math.exp(-((x-w*.13)**2/(w*.25)**2+(y-h*.95)**2/(h*.75)**2));
        for(let k=0;k<3;k++)pixels[i+k]=Math.min(255,Math.round(C.ink[k]+(C.navy[k]-C.ink[k])*t+accent[k]*glow*.105+C.blue[k]*glow2*.065));
        if((x%48===0||y%48===0))blend(x,y,C.blue,.035);
    }
    function rect(x,y,rw,rh,c,a=1,r=0){
        for(let yy=Math.max(0,Math.floor(y));yy<Math.min(h,y+rh);yy++)for(let xx=Math.max(0,Math.floor(x));xx<Math.min(w,x+rw);xx++){
            const dx=Math.max(x+r-xx,xx-(x+rw-r-1),0),dy=Math.max(y+r-yy,yy-(y+rh-r-1),0);
            if(!r||dx*dx+dy*dy<=r*r)blend(xx,yy,c,a);
        }
    }
    function line(x1,y1,x2,y2,c,a=1,width=1){
        const steps=Math.max(1,Math.ceil(Math.hypot(x2-x1,y2-y1)));
        for(let s=0;s<=steps;s++){const x=x1+(x2-x1)*s/steps,y=y1+(y2-y1)*s/steps;rect(x-width/2,y-width/2,width,width,c,a);}
    }
    function circle(cx,cy,r,c,a=.3,width=1){
        for(let y=Math.max(0,cy-r-width);y<Math.min(h,cy+r+width);y++)for(let x=Math.max(0,cx-r-width);x<Math.min(w,cx+r+width);x++){
            const d=Math.hypot(x-cx,y-cy);if(Math.abs(d-r)<=width)blend(x,y,c,a*Math.min(1,width+.5-Math.abs(d-r)));
        }
    }
    function textWidth(value,key){
        const font=atlas[key];return [...String(value)].reduce((s,c)=>s+(font[c]?.[4]??font['?']?.[4]??20),0);
    }
    function text(value,x,baseline,key,c,maxWidth=Infinity){
        const font=atlas[key];let str=String(value).normalize('NFC');
        if(textWidth(str,key)>maxWidth){
            while(str.length&&textWidth(str+'…',key)>maxWidth)str=str.slice(0,-1);
            str+='…';
        }
        for(const letter of str){const g=font[letter]??font['?'];if(!g)continue;
            const [dx,dy,gw,gh,advance,raw]=g;
            for(let yy=0;yy<gh;yy++)for(let xx=0;xx<gw;xx++)if(raw[yy*gw+xx])blend(x+dx+xx,baseline+dy+yy,c,raw[yy*gw+xx]/255);
            x+=advance;
        }
    }
    function png(){
        const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)pixels.copy(raw,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
        const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
        return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
    }
    // Signature géométrique originale : lignes de crête et losange volcanique.
    function badge(x,y){
        line(x,y+15,x+16,y-10,accent,.95,3);line(x+16,y-10,x+31,y+15,accent,.95,3);
        line(x+31,y+15,x+25,y+7,accent,.95,3);line(x+25,y+7,x+16,y+12,accent,.95,3);
        line(x+16,y+12,x+8,y+7,accent,.95,3);
    }
    return {rect,line,circle,text,textWidth,png,badge};
}
const format=n=>Number(n).toLocaleString('fr-FR').replace(/\u202f/g,' ');

// Image de célébration : pas de barre de progression ni de fraction de niveau.
export function xpCard(p,oldLevel=0,name='Membre PDLF'){
    const w=1040,h=400,q=canvas(w,h,C.gold);
    q.rect(0,0,w,5,C.orange);q.rect(48,39,45,38,C.gold,.10,10);q.badge(55,58);
    q.text('PYTHON DE LA FOURNAISE',108,67,'label',C.gold);
    q.line(48,92,992,92,C.muted,.18);
    q.rect(48,118,214,34,C.gold,.13,17);q.text('NIVEAU DÉBLOQUÉ',62,142,'small',C.gold);
    q.text('Félicitations !',48,202,'heading',C.cream);
    q.text(name,48,244,'body',C.white,520);
    q.text('NIVEAU '+oldLevel+'  →  '+p.level,48,289,'label',C.muted);
    q.text(format(p.total)+' XP  ·  '+p.title,48,332,'body',C.gold,520);
    const cx=800,cy=233;
    q.circle(cx,cy,147,C.gold,.11,1);q.circle(cx,cy,131,C.gold,.23,2);
    q.circle(cx,cy,117,C.gold,.13,1);q.circle(cx,cy,156,C.orange,.08,4);
    for(let a=0;a<12;a++){const r=a*Math.PI/6;const x=cx+Math.cos(r)*144,y=cy+Math.sin(r)*144; q.rect(x-2,y-2,4,4,C.gold,.85,2);}
    const num=String(p.level),font=num.length>5?'numberTiny':num.length>3?'numberSmall':'number';
    q.text(num,cx-q.textWidth(num,font)/2,cy+35,font,C.cream,260);
    q.text('NOUVEAU NIVEAU',cx-q.textWidth('NOUVEAU NIVEAU','small')/2,cy+68,'small',C.gold);
    q.line(48,365,992,365,C.muted,.18); return q.png();
}
// Bannières originales complémentaires aux embeds Discord.
export function boardBanner(kind){
    const monthly=kind==='mensuel',accent=monthly?C.orange:C.blue;
    const q=canvas(1040,250,accent);
    q.rect(0,0,1040,4,accent);q.badge(48,44);
    q.text('PYTHON DE LA FOURNAISE  /  XP',96,55,'label',C.gold);
    q.text(monthly?'CHALLENGE':'HALL OF FAME',48,133,'banner',C.cream);
    q.text(monthly?'Classement mensuel · Activité du mois':'Classement permanent · Toute activité',48,190,'body',C.muted,780);
    // Trois barres podium et halo pour identifier immédiatement le classement.
    q.circle(878,132,90,accent,.2,2);
    q.rect(809,126,43,76,accent,.45,6);q.rect(857,90,43,112,C.gold,.94,6);q.rect(905,145,43,57,accent,.62,6);
    q.text('2',823,151,'label',C.cream);q.text('1',871,116,'label',C.ink);q.text('3',919,170,'label',C.cream);
    q.line(48,222,992,222,accent,.32);return q.png();
}

// Bandeau des communications : identité graphique commune, sans texte utilisateur.
export function announcementBanner(){
    const q=canvas(1040,250,C.blue);
    q.rect(0,0,1040,4,C.gold);q.badge(48,44);
    q.text('PYTHON DE LA FOURNAISE',96,55,'label',C.gold);
    q.text('COMMUNICATION',48,133,'banner',C.cream);
    q.text('Communauté informatique · La Réunion',48,190,'body',C.muted,780);
    q.circle(880,130,88,C.gold,.18,2);q.circle(880,130,70,C.blue,.25,2);
    q.line(815,174,880,66,C.gold,.9,5);q.line(880,66,945,174,C.gold,.9,5);
    q.line(815,174,945,174,C.blue,.8,3);q.line(48,222,992,222,C.gold,.32);
    return q.png();
}
