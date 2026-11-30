#!/usr/bin/env node
/**
 * The Chimes pass-rate model: replays the judge of client/src/activities/games/chimes.ts (charts, hit windows, credit,
 * stray penalty, pass rule) BEFORE and AFTER the first-timer fairness pass, for simulated players (2000 runs each).
 * The in-browser bot (node scripts/qa/games.cjs --only=chimes --jitter=80 --repeat=N) confirms it on the real game.
 * Usage: node scripts/qa/chimes_model.cjs
 */
const A1=[[3,.5],[4,.5],[5,.75],[4,.25],[3,.5],[1,.5],[1,.5],[0,.5],[4,.75],[3,.25],[2,.5],[3,.5],[4,2]];
const A2=[[3,.5],[4,.5],[5,.75],[4,.25],[3,.5],[1,.5],[1,.5],[0,.5],[4,.75],[5,.25],[4,.5],[2,.5],[3,1.5],[-1,.5]];
const W4=[[3,5,4,0],[3,4,5,3],[5,3,4,0],[0,4,5,3]].flatMap(c=>[[c[0],1],[c[1],1],[c[2],1],[c[3],3]]);
const ODE=[[5,1],[5,1],[6,1],[7,1],[7,1],[6,1],[5,1],[4,1],[3,1],[3,1],[4,1],[5,1],[5,1.5],[4,.5],[4,2],[5,1],[5,1],[6,1],[7,1],[7,1],[6,1],[5,1],[4,1],[3,1],[3,1],[4,1],[5,1],[4,1.5],[3,.5],[3,2]];
const CAY=[...A1,...A2,...A1,...A2];
const V={
 before:{tunes:[{bpm:[96,84],notes:W4},{bpm:[72,60],notes:CAY},{bpm:[112,96],notes:ODE}],W:{normal:{p:.06,g:.11,o:.17},easy:{p:.09,g:.15,o:.22}},C:{p:1,g:.75,o:.4,stray:.25},pass:(o)=>o.acc>=.5},
 after:{tunes:[{bpm:[66,60],warm:1,notes:[[0,2],[4,2],[7,2],[4,2],[0,2]]},{bpm:[84,72],notes:W4},{bpm:[104,88],notes:ODE},{bpm:[72,60],notes:CAY}],W:{normal:{p:.075,g:.13,o:.2},easy:{p:.1,g:.17,o:.25}},C:{p:1,g:.8,o:.55,stray:.1},pass:(o)=>o.rung>=Math.ceil(o.nPlay*.5)},
};
function build(v,easy){const notes=[];let t=0;v.tunes.forEach((tu,ti)=>{const spb=60/tu.bpm[easy?1:0];if(ti>0)t+=spb*3;for(const[l,b]of tu.notes){if(l>=0)notes.push({t,lane:l,ghost:easy&&b<0.5,warm:!!tu.warm});t+=b*spb;}});return {notes,end:t+1.2};}
function gauss(r){let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r());}
function play(v,easy,bot,r){const {notes,end}=build(v,easy),W=v.W[easy?"easy":"normal"],C=v.C;
 const pr=[];for(const n of notes){if(n.ghost)continue;if(r()<bot.drop)continue;let lane=n.lane;if(r()<bot.slip)lane=Math.max(0,Math.min(7,lane+(r()<.5?-1:1)));pr.push({t:n.t+Math.max(-2.5*bot.sigma,Math.min(2.5*bot.sigma,bot.mu+bot.sigma*gauss(r))),lane});}
 pr.sort((a,b)=>a.t-b.t);let sum=0,strays=0,rung=0,maxC=0,c=0;const nPlay=notes.filter(n=>!n.ghost&&!n.warm).length;let last=-9;
 for(const p of pr){ // misses between presses break the combo
  for(const n of notes)if(!n.j&&!n.ghost&&!n.warm&&p.t-n.t>W.o&&n.t>last){n.j=1;c=0;}
  last=p.t;let best=null,bd=9;for(const n of notes){if(n.j||n.ghost||n.lane!==p.lane)continue;const d=Math.abs(p.t-n.t);if(d<=W.o&&d<bd){bd=d;best=n;}}
  if(best){best.j=1;if(best.warm)continue;sum+=bd<=W.p?C.p:bd<=W.g?C.g:C.o;rung++;c++;maxC=Math.max(maxC,c);}else{if(v.tunes[0].warm&&p.t<notes.find(n=>!n.warm).t-1)continue;strays++;c=0;}}
 const acc=Math.max(0,Math.min(1,(sum-C.stray*strays)/nPlay));const o={acc,rung,nPlay,end};o.passed=v.pass(o);o.score=Math.min(5000,Math.round((4000*acc+1000*maxC/nPlay)*(easy?.8:1)));return o;}
const BOTS={perfect:{mu:0,sigma:.012,slip:0,drop:0},"casual ±80 (σ80, 5% slip, 3% drop)":{mu:0,sigma:.08,slip:.05,drop:.03},"casual ±80, +40 ms late":{mu:.04,sigma:.08,slip:.05,drop:.03},"first-timer (σ90, +40 late, 15% slip, 8% drop)":{mu:.04,sigma:.09,slip:.15,drop:.08},"lost (σ130, 25% slip, 25% drop)":{mu:.06,sigma:.13,slip:.25,drop:.25},"button-masher (σ250, 40% slip, 30% drop)":{mu:.0,sigma:.25,slip:.4,drop:.3}};
let seed=11;const r=()=>(seed=(seed*16807)%2147483647)/2147483647;
for(const ver of ["before","after"])for(const easy of [false,true]){const b0=build(V[ver],easy);console.log(`\n${ver} ${easy?"Easy":"Normal"}: ${b0.notes.filter(n=>!n.ghost&&!n.warm).length} scored notes, ${b0.end.toFixed(1)} s`);
 for(const [k,bot] of Object.entries(BOTS)){let p=0,a=0,s=0;const N=2000;for(let i=0;i<N;i++){const o=play(V[ver],easy,bot,r);p+=o.passed;a+=o.acc;s+=o.score;}console.log(`  ${k.padEnd(48)} pass ${(100*p/N).toFixed(0).padStart(3)}%  acc ${(100*a/N).toFixed(0)}%  score ${Math.round(s/N)}`);}}
