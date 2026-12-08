const D=require('../js/rpg-data.js'),C=require('../js/rpg-core.js'),M=require('../js/rpg-meta.js');
const fs=require('fs');
function run(name,pulls,reps){
  const agg={n:0,nw:0,tier:{},ssrN:0,ssrBeat:0,ratio:{R:[],SR:[],SSR:[],UR:[]},pity:0};
  for(let k=0;k<reps;k++){
    const s=name?M.ensure(C.migrateSave(JSON.parse(fs.readFileSync(__dirname+'/../tests/saves/'+name+'.json','utf8')))):M.ensure(C.newSave(0));
    s.created=k+1; s.gacha.tickets=pulls; s.gacha.pity=0; s.gacha.pulls=0;
    const r=C.gachaPull(s,'all').results;
    r.forEach(x=>{agg.n++; if(!x.dup)agg.nw++; agg.tier[x.tier]=(agg.tier[x.tier]||0)+1; if(['SSR','UR'].includes(x.tier)){agg.ssrN++; if(x.delta>0)agg.ssrBeat++;} agg.ratio[x.tier].push(x.to/Math.max(1,x.from)); if(x.pityHit)agg.pity++;});
  }
  const avg=a=>a.length?(a.reduce((p,x)=>p+x,0)/a.length).toFixed(2):'-';
  console.log((name||'new').padEnd(9),pulls+'x'+reps,Object.entries(agg.tier).map(([k,v])=>k+(v/agg.n*100).toFixed(1)).join(' '),'new%',(agg.nw/agg.n*100).toFixed(1),'SSR+強化率',(agg.ssrBeat/agg.ssrN*100).toFixed(0)+'%','to/from平均',['R','SR','SSR','UR'].map(t=>t+':'+avg(agg.ratio[t])).join(' '),'天井',agg.pity);
}
const P=+process.argv[2]||50,R=+process.argv[3]||40;
['day01','day14','ch1end','ch2end','maingoal','postgame'].forEach(n=>run(n,P,R)); run(null,P,R);
