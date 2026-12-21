const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
const sandbox={console,Math,Date};
vm.createContext(sandbox);
const boot=`
const {sin,cos,round,floor,ceil,min,max,abs}=Math,TAU=Math.PI*2;
const clamp=(n,a,b)=>min(b,max(a,n)),mod=(n,d)=>(n%d+d)%d;
const rng=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
let profile={mode:1,records:[0,0,0,0],coins:0},run,state='play',scene=0,W=300,X=67;
const still=true,sound={play(){}},$=()=>({style:{}}),save=()=>{},buildSky=()=>{},buildCity=()=>{},finish=()=>{state='over'};
`;
const src=['difficulty','engine'].map(f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8')).join('\n');
vm.runInContext(boot+src+`
function reset(mode=1,seed=42){profile.mode=mode;state='play';run=newRun();run.rand=rng(seed);return run}
this.api={reset,tick,jump,dash,createMonster,moveMonster,defeat,pickup,difficulties,monsterKinds,pace,
 get state(){return state},get run(){return run},get profile(){return profile},
 viewport(w){W=w;X=min(w*.225,135)},
 single(mode,kind){const r=reset(mode);r.next=1e9;r.pickups=[];r.traps=[];r.holes=[];r.bridges=[];r.monsters=[createMonster(kind,r.config.base*2,r)];return r}
};`,sandbox);
const api=sandbox.api;
let checks=0;
function check(c,msg){assert(c,msg);checks++}
for(let mode=0;mode<4;mode++){
 const r=api.reset(mode);
 check(r.hp===api.difficulties[mode].hp,'Initial HP');
 api.dash();check(r.cool===r.config.cool,'Difficulty cooldown');
 const d=r.dash;api.dash();check(r.dash===d,'No repeated dash before cooldown');
 r.dash=0;r.cool=0;
 for(let j=0;j<r.config.goal;j++)api.pickup({x:r.d,y:18,kind:'coin'});
 check(r.fever===r.config.fever&&r.energy===0,'Difficulty-specific fever');
 const o=api.createMonster('patrol',0,r);o.h=0;o.height=21;
 const coins=api.profile.coins;
 api.defeat(o,true);api.defeat(o,true);
 check(r.kills===1&&api.profile.coins===coins+2&&r.vy>0,'One reward and stomp bounce');
 api.jump();check(r.jumps===2,'Extra jump after stomp');
}
const solos=[];
for(let mode=0;mode<4;mode++)for(const kind of api.monsterKinds){
 let successes=0,winning=[];
 for(const style of ['run','jump','double','dash'])for(let lead=.08;lead<=1.01;lead+=.06){
  const r=api.single(mode,kind),hp=r.hp,at=2-lead;let jumped=false,second=false;
  for(let t=0;t<3.3&&api.state==='play';t+=1/120){
   if(t>=at&&!jumped){jumped=true;if(style==='dash')api.dash();else if(style!=='run')api.jump()}
   if(style==='double'&&t>=at+.3&&!second){second=true;api.jump()}
   api.tick(1/120)
  }
  if(r.hp===hp){successes++;if(!winning.includes(style))winning.push(style)}
 }
 check(successes>0,'No safe strategy for '+mode+' '+kind);
 solos.push({mode:api.difficulties[mode].name,kind,safe:winning.join(',')})
}
console.table(solos);
const trials=[];
for(const w of [300,570])for(let mode=0;mode<4;mode++)for(const style of ['idle','active']){
 let total=0,coins=0,kills=0,biggest=0;
 for(let seed=0;seed<12;seed++){
  api.viewport(w);const r=api.reset(mode,seed);let nextJump=0;
  for(let t=0;t<120&&api.state==='play';t+=1/120){
   if(style==='active'){
    const near=r.monsters.filter(o=>!o.dead&&o.x>r.d-18&&o.x-r.d<r.speed*.55);
    if(near.some(o=>o.warn||o.kind==='hopper')&&r.cool<=0)api.dash();
    if(r.ground&&t>nextJump){
     const m=near.find(o=>o.kind!=='flyer');
     const trap=r.traps.find(o=>!o.spent&&o.kind!=='pad'&&o.x>r.d&&o.x-r.d<r.speed*.45);
     const gap=r.holes.find(o=>!o.safe&&o.left>r.d&&o.left-r.d<r.speed*.31);
     if(m||trap||gap){api.jump();nextJump=t+.2}
    }
   }
   api.tick(1/120);
   check(Number.isFinite(r.d+r.h+r.vy)&&r.hp>=0&&r.hp<=r.config.hp,'Invalid physics state');
   biggest=Math.max(biggest,r.monsters.length+r.traps.length+r.holes.length+r.pickups.length+r.particles.length);
  }
  total+=r.time;coins+=r.coins;kills+=r.kills;
 }
 trials.push({width:w,mode:api.difficulties[mode].name,style,seconds:Math.round(total/12),coins:Math.round(coins/12),kills:Math.round(kills/12),objects:biggest})
 check(biggest<220,'Entity lists grow without bound');
}
console.table(trials);
check(api.difficulties.every((m,i,a)=>!i||(m.base>a[i-1].base&&m.minSpace<a[i-1].minSpace)),'Monotonic difficulty');
console.log('PASS '+checks+' assertions');
