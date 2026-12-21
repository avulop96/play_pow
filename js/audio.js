/* Pixel World P4 - audio. No audio files: every sound is synthesised with WebAudio, so it adds 0 bytes to the download.
   Browsers only allow audio after a user gesture, so nothing starts until unlock() runs (first click/key/touch).
   Never throws: if WebAudio is missing or fails, every call is a no-op. */
(function(){
'use strict';
const PW=window.PW=window.PW||{};
const AC=window.AudioContext||window.webkitAudioContext;
const A=PW.audio={enabled:!!AC,ready:false,music:true,sfxOn:true,volume:.6,ctx:null,stats:{sfx:{},muted:0}};
let ctx,master,musicGain,sfxGain,noise,delay,waterGain,timer=0,nextChord=0,ci=0,nextPluck=0;
const lastPlayed={};
// A minor progression: Am F C G (root, third, fifth in Hz)
const CHORDS=[[110,130.8,164.8],[87.3,110,130.8],[130.8,164.8,196],[98,123.5,146.8]];
const PENTA=[440,523.3,587.3,659.3,784,880];

function make(){
  if(ctx||!AC)return;
  try{ctx=new AC();}catch(e){A.enabled=false;return;}
  A.ctx=ctx;
  master=ctx.createGain();master.gain.value=A.volume;master.connect(ctx.destination);
  musicGain=ctx.createGain();musicGain.gain.value=A.music?.5:0;musicGain.connect(master);
  sfxGain=ctx.createGain();sfxGain.gain.value=A.sfxOn?1:0;sfxGain.connect(master);
  noise=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
  // soft echo for the music
  delay=ctx.createDelay(1);delay.delayTime.value=.42;const fb=ctx.createGain();fb.gain.value=.34;const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=1800;
  delay.connect(lp);lp.connect(fb);fb.connect(delay);lp.connect(musicGain);
  // river ambience: looped noise through a band-pass, volume follows the player's distance to the river
  const ws=ctx.createBufferSource();ws.buffer=noise;ws.loop=true;const bp=ctx.createBiquadFilter();bp.type='bandpass';bp.frequency.value=520;bp.Q.value=.7;
  waterGain=ctx.createGain();waterGain.gain.value=0;ws.connect(bp);bp.connect(waterGain);waterGain.connect(sfxGain);ws.start();
  A.ready=true;
}
function env(g,t,a,peak,rel){g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(peak,t+a);g.gain.exponentialRampToValueAtTime(.0001,t+a+rel);}
function tone(f,dur,type,vol,slide,when,dest){
  const t=(when||ctx.currentTime),o=ctx.createOscillator(),g=ctx.createGain();o.type=type||'sine';o.frequency.setValueAtTime(f,t);
  if(slide)o.frequency.exponentialRampToValueAtTime(slide,t+dur);
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);o.connect(g);g.connect(dest||sfxGain);o.start(t);o.stop(t+dur+.02);
}
function burst(dur,vol,f0,f1,type,when){
  const t=(when||ctx.currentTime),s=ctx.createBufferSource();s.buffer=noise;s.playbackRate.value=.8+Math.random()*.4;
  const f=ctx.createBiquadFilter();f.type=type||'bandpass';f.frequency.setValueAtTime(f0,t);f.frequency.exponentialRampToValueAtTime(f1,t+dur);
  const g=ctx.createGain();g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);s.connect(f);f.connect(g);g.connect(sfxGain);s.start(t,Math.random()*.5);s.stop(t+dur+.02);
}
const SFX={
  chop(){burst(.09,.5,1100,280);tone(150,.1,'sine',.35,70);},
  mine(){tone(1250,.07,'square',.07);tone(1870,.05,'square',.05);burst(.06,.3,3500,1500,'highpass');},
  rustle(){burst(.16,.22,2600,1800);},
  pickup(){const t=ctx.currentTime;tone(660,.11,'sine',.2,null,t);tone(990,.16,'sine',.2,null,t+.09);},
  craft(){const t=ctx.currentTime;[523.3,659.3,784,1046.5].forEach((f,i)=>tone(f,.22,'triangle',.18,null,t+i*.08));},
  tonic(){tone(260,.22,'sine',.25,520);const t=ctx.currentTime;tone(700,.12,'sine',.12,null,t+.2);},
  quest(){const t=ctx.currentTime;[392,523.3,659.3,784].forEach((f,i)=>tone(f,.4,'triangle',.16,null,t+i*.11));},
  shrine(){const t=ctx.currentTime;[523.3,659.3,784,1046.5].forEach((f,i)=>{const g=ctx.createGain(),o=ctx.createOscillator();o.type='sine';o.frequency.value=f;env(g,t+i*.06,.05,.12,1.6);o.connect(g);g.connect(sfxGain);o.start(t+i*.06);o.stop(t+2);});},
  error(){tone(170,.2,'sawtooth',.12,105);},
  ui(){tone(880,.045,'sine',.1);},
  step(){burst(.05,.05,450,250,'lowpass');},
};
A.sfx=function(name){
  if(!SFX[name])return;
  if(!A.sfxOn||!ctx||ctx.state!=='running'){A.stats.muted++;return;}
  const now=ctx.currentTime;if(lastPlayed[name]&&now-lastPlayed[name]<.03)return;lastPlayed[name]=now;
  try{SFX[name]();A.stats.sfx[name]=(A.stats.sfx[name]||0)+1;}catch(e){}
};
A.water=function(level){if(waterGain&&ctx.state==='running')waterGain.gain.setTargetAtTime(A.sfxOn?level*level*.2:0,ctx.currentTime,.4);};

// ---- generative background music: slow pad chords + sparse plucks, scheduled 2 s ahead ----
function pad(freqs,t,dur){
  for(const f of freqs){
    for(const [type,det] of [['triangle',0],['sine',6]]){
      const o=ctx.createOscillator(),g=ctx.createGain(),flt=ctx.createBiquadFilter();o.type=type;o.frequency.value=f;o.detune.value=det;
      flt.type='lowpass';flt.frequency.value=700;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.05,t+2);g.gain.linearRampToValueAtTime(.05,t+dur-2);g.gain.linearRampToValueAtTime(0,t+dur+1);
      o.connect(flt);flt.connect(g);g.connect(musicGain);o.start(t);o.stop(t+dur+1.1);
    }
  }
}
function pluck(f,t){const o=ctx.createOscillator(),g=ctx.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.09,t+.01);g.gain.exponentialRampToValueAtTime(.0001,t+1.6);o.connect(g);g.connect(musicGain);g.connect(delay);o.start(t);o.stop(t+1.7);}
function schedule(){
  if(!ctx||!A.music||ctx.state!=='running')return;
  const now=ctx.currentTime;
  if(nextChord<now)nextChord=now+.1;
  while(nextChord<now+2){pad(CHORDS[ci%CHORDS.length],nextChord,6);ci++;nextChord+=6;}
  if(nextPluck<now)nextPluck=now+.5;
  while(nextPluck<now+2){if(Math.random()<.6)pluck(PENTA[(Math.random()*PENTA.length)|0],nextPluck);nextPluck+=.9+Math.random()*1.6;}
}
function startMusic(){if(!timer)timer=setInterval(schedule,500);schedule();}
function stopMusic(){if(timer){clearInterval(timer);timer=0;}}

A.unlock=function(){
  if(!AC||!A.enabled)return;make();if(!ctx)return;
  if(ctx.state==='suspended')ctx.resume().then(()=>{A.stats.unlocked=(A.stats.unlocked||0)+1;if(A.music)startMusic();}).catch(()=>{});
  else if(A.music)startMusic();
};
// settings: {music,sfx,volume}
A.configure=function(s){
  if(!s)return;A.music=!!s.music;A.sfxOn=!!s.sfx;A.volume=Math.min(1,Math.max(0,s.volume==null?.6:s.volume));
  if(!ctx)return;const t=ctx.currentTime;
  master.gain.setTargetAtTime(A.volume,t,.05);musicGain.gain.setTargetAtTime(A.music?.5:0,t,.2);sfxGain.gain.setTargetAtTime(A.sfxOn?1:0,t,.05);
  if(A.music&&ctx.state==='running')startMusic();else if(!A.music)stopMusic();
};
// save battery: pause everything while the tab is hidden
document.addEventListener('visibilitychange',()=>{if(!ctx)return;if(document.hidden){stopMusic();ctx.suspend();}else if(A.ready){ctx.resume().then(()=>{if(A.music)startMusic();});}});
})();
