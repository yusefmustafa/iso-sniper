const fs=require('fs');const dir=process.argv[2];
let D=[],S=[],G=0,R=0,RK={};
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json'))){const j=JSON.parse(fs.readFileSync(dir+'/'+f));D.push(...j.deaths);S.push(...j.starts);G+=j.games;R+=j.respawns;Object.assign(RK,j.respByKey);}
const W=[1,2,2.5,3.5,5];const pct=x=>(100*x).toFixed(1)+'%';
const row=(l,ds,r)=>`${l.padEnd(10)} resp ${String(r).padStart(5)} `+W.map(w=>`<${w}s ${pct(ds.filter(d=>d.since<w).length/r)}`).join(' ');
console.log(row('ALL',D,R));
for(const n of [2,4,6])console.log(row(n+'p',D.filter(d=>d.n===n),Object.entries(RK).filter(([k])=>k.endsWith('/'+n)).reduce((a,[,v])=>a+v,0)));
const maps=[...new Set(D.map(d=>d.map))];
for(const m of maps)console.log(row(m,D.filter(d=>d.map===m),Object.entries(RK).filter(([k])=>k.startsWith(m+'/')).reduce((a,[,v])=>a+v,0)));
const e=D.filter(d=>d.since<3.5);const by={};for(const d of e)by[d.cause]=(by[d.cause]||0)+1;console.log('causes <3.5s',JSON.stringify(by));
console.log('seen at spawn',e.filter(d=>d.seenAtSpawn).length,'/',e.length,'shot first',e.filter(d=>d.shotFirst).length);
const h=Array(10).fill(0);for(const d of D)if(d.since<5)h[Math.floor(d.since*2)]++;console.log('hist .5s',h.join(' '));
console.log('games',G,'start deaths per game <1s',(S.filter(x=>x<1).length/G).toFixed(2),'<2s',(S.filter(x=>x<2).length/G).toFixed(2),'<3s',(S.filter(x=>x<3).length/G).toFixed(2));
