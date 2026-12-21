const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
const sandbox={console,Math,Date};
vm.createContext(sandbox);
const boot=`
const {sin,cos,round,floor,ceil,min,max,abs}=Math,TAU=Math.PI*2;
const clamp=(n,a,b)=>min(b,max(a,n)),mod=(n,d)=>(n%d+d)%d;
const rng=seed=>()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
let profile={mode:1,speed:1,records:[0,0,0,0],scores:[0,0,0,0],coins:0},run,state='play',scene=0,W=300,X=67;
const still=true,sound={play(){}},$=()=>({style:{}}),save=()=>{},buildSky=()=>{},buildCity=()=>{},finish=()=>{state='over'};
`;
const src=['difficulty','terrain','engine'].map(f=>fs.readFileSync(path.join(__dirname,'../src',f),'utf8')).join('\n');
vm.runInContext(boot+src+`
function reset(mode=1,seed=42){profile.mode=mode;state='play';run=newRun();run.rand=rng(seed);return run}
this.api={reset,tick,jump,dash,createMonster,moveMonster,defeat,pickup,difficulties,monsterKinds,pace,groundAt,
 get state(){return state},get run(){return run},get profile(){return profile},
 viewport(w){W=w;X=min(w*.225,135)},
 single(mode,kind){const r=reset(mode);r.next=1e9;r.terrain=[{l:-1e9,u:1e9,a:0,b:0}];r.terrainEnd=1e9;r.pickups=[];r.traps=[];r.holes=[];r.bridges=[];r.monsters=[createMonster(kind,r.config.base*2,r)];return r}
};`,sandbox);
const api=sandbox.api;
let checks=0;
function check(c,msg){assert(c,msg);checks++}
for(let mode=0;mode<4;mode++){
 const r=api.reset(mode);
 check(r.hp===api.difficulties[mode].hp,'Initial HP');
 api.dash();check(r.cool===r.config.cool,'Difficulty cooldown');
 const d=r.dash;api.dash();check(r.dash===d,'No repeated dash before cooldown');
 api.jump();check(r.dash===0&&r.vy===285,'Jump immediately interrupts dash');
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
     const rise=r.terrain.find(o=>o.step&&o.l>r.d&&o.l-r.d<r.speed*.38&&o.a>api.groundAt(r,r.d)+10);
     if(m||trap||gap||rise){api.jump();nextJump=t+.2}
    }
   }
   api.tick(1/120);
   check(Number.isFinite(r.d+r.h+r.vy+r.score)&&r.hp>=0&&r.hp<=r.config.hp,'Invalid physics state');
   biggest=Math.max(biggest,r.monsters.length+r.traps.length+r.holes.length+r.pickups.length+r.particles.length);
  }
  total+=r.time;coins+=r.coins;kills+=r.kills;
 }
 trials.push({width:w,mode:api.difficulties[mode].name,style,seconds:Math.round(total/12),coins:Math.round(coins/12),kills:Math.round(kills/12),objects:biggest})
 check(biggest<220,'Entity lists grow without bound');
}
console.table(trials);
for(let mode=0;mode<4;mode++)for(const factor of [.75,1,1.25,1.6,2]){
 const r=api.reset(mode,23);r.factor=factor;
 const previousScore=r.score,previousDistance=r.d;api.tick(.02);
 check(Math.abs(r.score-previousScore-(r.d-previousDistance)*factor*[1,1.4,1.9,2.5][mode]/10)<1e-8,'Score uses actual speed');
 const s=r.score;r.factor=2;check(r.score===s,'Speed change does not alter past score');
 r.immune=10000;
 for(let i=0;i<120*180;i++){
  if(i%31===0)api.jump();if(i%167===0)api.dash();api.tick(1/120);
  check(Number.isFinite(r.d+r.h+r.score)&&r.terrain.length<50&&r.bullets.length<60,'High speed and varied ground stability')
 }
 check(r.maxPack>=2,'Random groups occur');
 check(r.terrain.some(s=>s.a!==s.b)&&r.terrain.some(s=>s.step),'Both ramps and steps occur');
}
{
 const r=api.reset(1);r.cool=.10;api.dash();check(r.dash===0&&r.dashBuffer>0,'Dash request buffers at cooldown end');
 for(let i=0;i<14;i++)api.tick(1/120);
 check(r.dash>0,'Buffered dash fires at cooldown end');
}
{
 const r=api.single(1,'flyer');r.monsters=[];r.h=1;r.vy=-140;r.ground=false;r.hang=0;r.jumps=2;
 api.jump();check(r.buffer>0,'Third jump queues just before landing');
 api.tick(1/120);check(r.vy===285&&r.jumps===1,'Queued jump starts on landing');
 const s=api.single(1,'flyer');s.monsters=[];s.ground=false;s.hang=.10;s.jumps=0;api.jump();
 check(s.vy===285&&s.jumps===1,'Coyote jump starts immediately');
}
check(api.difficulties.every((m,i,a)=>!i||(m.base>a[i-1].base&&m.minSpace<a[i-1].minSpace)),'Monotonic difficulty');
console.log('PASS '+checks+' assertions');
