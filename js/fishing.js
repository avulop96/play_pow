/* Pixel World — Native Atlas Fishing System & Fish Shadow Engine (js/fishing.js).
   Player rod poses are registered from measured player_character_sheet_03.webp frames in assets/atlas.js. */
(function(){
'use strict';
const PW=window.PW=window.PW||{};

const FISH_TABLE=[
  {id:'fish_minnow',name:'Silver Minnow',tier:'Common',rarity:'common',size:'small',weight:20,icon:'🐟',stamina:45,aggro:0.85},
  {id:'fish_carp',name:'River Carp',tier:'Common',rarity:'common',size:'medium',weight:18,icon:'🐠',stamina:60,aggro:1.0},
  {id:'fish_perch',name:'Golden Perch',tier:'Common',rarity:'common',size:'small',weight:12,icon:'🐡',stamina:52,aggro:0.95},
  {id:'fish_catfish',name:'Mud Catfish',tier:'Common',rarity:'common',size:'large',weight:10,icon:'🐋',stamina:78,aggro:1.15},
  {id:'fish_trout',name:'Brook Trout',tier:'Rare',rarity:'rare',size:'medium',weight:13,icon:'🦈',stamina:92,aggro:1.3},
  {id:'fish_eel',name:'Electric Eel',tier:'Rare',rarity:'rare',size:'large',weight:10,icon:'🐍',stamina:105,aggro:1.45},
  {id:'fish_koi',name:'Sunburst Koi',tier:'Rare',rarity:'rare',size:'medium',weight:7,icon:'🎏',stamina:98,aggro:1.35},
  {id:'fish_crystal',name:'Crystal Pike',tier:'Legendary',rarity:'legendary',size:'rare',weight:7,icon:'💎',stamina:130,aggro:1.65},
  {id:'fish_spirit',name:'Spirit Leviathan',tier:'Legendary',rarity:'legendary',size:'rare',weight:3,icon:'🐉',stamina:155,aggro:1.85}
];

const SHADOW_PROFILES={
  small:{len:11,wid:4.2,speed:0.75,alpha:0.34,color:'#091826',finGlow:null},
  medium:{len:16,wid:5.8,speed:0.62,alpha:0.40,color:'#07131f',finGlow:null},
  large:{len:23,wid:8.0,speed:0.48,alpha:0.46,color:'#050e17',finGlow:null},
  rare:{len:21,wid:7.2,speed:0.82,alpha:0.52,color:'#0b192c',finGlow:'rgba(56,189,248,0.65)'}
};

const CAST_TIME=1.2;
const tipCache=new WeakMap();

function detectFrameTip(animId,frameIndex){
  const AS=PW.assets;
  const a=AS&&AS.anim(animId);
  if(!a||!a.im)return null;
  const e=a.e,im=a.im;
  let byAnimation=tipCache.get(im);
  if(!byAnimation){byAnimation=new Map();tipCache.set(im,byAnimation);}
  let frames=byAnimation.get(animId);
  if(frames===undefined){
    try{
      const cv=document.createElement('canvas');
      cv.width=im.naturalWidth||im.width;
      cv.height=im.naturalHeight||im.height;
      const c=cv.getContext('2d',{willReadFrequently:true});
      c.drawImage(im,0,0);
      const pixels=c.getImageData(0,0,cv.width,cv.height).data;
      frames=new Array(e.n);
      for(let i=0;i<e.n;i++){
        const fr=e.frames&&e.frames[i];
        const isObject=fr&&!Array.isArray(fr);
        const gridX=(i%e.cols)*e.fw,gridY=(Math.floor(i/e.cols)+(e.row0||0))*e.fh;
        const sourceX=isObject?fr.sx:fr?fr[0]:gridX;
        const sourceY=isObject?fr.sy:fr?fr[1]:gridY;
        const sourceW=isObject?fr.sw:fr?fr[2]:e.fw;
        const sourceH=isObject?fr.sh:fr?fr[3]:e.fh;
        const cellX=isObject?(fr.cellX!=null?fr.cellX:sourceX-(fr.spriteSourceSize?.x||0)):fr?((e.fw>1)?gridX:sourceX):gridX;
        const cellY=isObject?(fr.cellY!=null?fr.cellY:sourceY-(fr.spriteSourceSize?.y||0)):fr?((e.fh>1)?gridY:sourceY):gridY;
        const cellW=isObject?(fr.sourceSize?.w||e.fw):e.fw;
        const left=sourceX,top=sourceY;
        const right=Math.min(cv.width,left+sourceW),bottom=Math.min(cv.height,top+sourceH);
        const y0=top+Math.floor(sourceH*0.28),y1=top+Math.floor(sourceH*0.92);
        let minX=right,maxX=left-1,minY=bottom,maxY=top-1;
        for(let y=y0;y<Math.min(y1,bottom);y++){
          for(let x=left;x<right;x++){
            const p=(y*cv.width+x)*4;
            if(pixels[p+3]<96)continue;
            if(x<minX){minX=x;minY=y;}
            if(x>maxX){maxX=x;maxY=y;}
          }
        }
        const minLocalX=minX-cellX,maxLocalX=maxX-cellX;
        const centerX=isObject
          ?(fr.anchorX??fr.anchorSource?.x??(fr.sourceSize?.w||cellW)/2)
          :(Array.isArray(fr)&&fr[4]!=null?fr[4]:(e.fax&&e.fax[i]!=null?e.fax[i]:(e.ax??cellW/2)));
        frames[i]=(centerX-minLocalX>maxLocalX-centerX)
          ?{x:minLocalX,y:minY-cellY}
          :{x:maxLocalX,y:maxY-cellY};
      }
    }catch(err){
      console.warn(`Unable to measure fishing rod tip for ${animId}`,err);
      frames=null;
    }
    byAnimation.set(animId,frames);
  }
  return frames?frames[frameIndex%frames.length]||null:null;
}

class FishShadowPool{
  constructor(){
    this.shadows=[];
    this.seeded=false;
  }

  seedWorld(){
    const api=PW.worldApi;
    if(!api||this.seeded)return;
    this.seeded=true;
    this.shadows=[];

    const zones=[
      {cx:21,cy:50,rx:5.8,ry:6.2,count:8},
      {cx:79,cy:50,rx:5.8,ry:6.2,count:8},
      {cx:50,cy:66,rx:16.0,ry:0.8,count:6}
    ];
    const sizeOrder=['small','medium','small','large','medium','rare','small','medium'];
    let id=1;
    for(const z of zones){
      for(let i=0;i<z.count;i++){
        const ang=(i/z.count)*Math.PI*2+id*0.7;
        const rad=0.35+((id*37)%60)/100;
        const x=z.cx+Math.cos(ang)*z.rx*rad;
        const y=z.cy+Math.sin(ang)*z.ry*rad;
        if(!api.inWater(x,y))continue;
        const sizeKey=sizeOrder[(id+i)%sizeOrder.length];
        this.shadows.push({
          id:id++,
          x,y,
          homeX:z.cx,homeY:z.cy,rx:z.rx,ry:z.ry,
          size:sizeKey,
          heading:ang+Math.PI*0.5,
          turnTimer:1.5+(id%4),
          wagPhase:id*1.3
        });
      }
    }
  }

  update(dt,bobber,isWaiting){
    const api=PW.worldApi;
    if(!api)return;
    if(!this.seeded)this.seedWorld();

    for(const s of this.shadows){
      const prof=SHADOW_PROFILES[s.size]||SHADOW_PROFILES.medium;
      s.wagPhase+=dt*(5.5+prof.speed*4);
      s.turnTimer-=dt;

      if(isWaiting&&bobber&&Math.hypot(bobber.x-s.x,bobber.y-s.y)<5.2){
        const desired=Math.atan2(bobber.y-s.y,bobber.x-s.x);
        let diff=desired-s.heading;
        while(diff>Math.PI)diff-=Math.PI*2;
        while(diff<-Math.PI)diff+=Math.PI*2;
        s.heading+=diff*Math.min(1,dt*2.4);
      }else if(s.turnTimer<=0){
        s.turnTimer=1.8+Math.random()*3.2;
        s.heading+=(Math.random()-0.5)*1.8;
      }

      const nx=s.x+Math.cos(s.heading)*prof.speed*dt;
      const ny=s.y+Math.sin(s.heading)*prof.speed*dt;
      if(api.inWater(nx,ny)&&Math.hypot((nx-s.homeX)/Math.max(1,s.rx),(ny-s.homeY)/Math.max(1,s.ry))<=1.05){
        s.x=nx;
        s.y=ny;
      }else{
        s.heading+=Math.PI*0.75;
        s.turnTimer=1.2;
      }
    }
  }

  drawShadowEntity(ctx,sx,sy,heading,sizeKey,elapsed,wagPhase){
    const prof=SHADOW_PROFILES[sizeKey]||SHADOW_PROFILES.medium;
    const wag=Math.sin(wagPhase)*0.32;

    ctx.save();
    ctx.translate(Math.round(sx),Math.round(sy));
    ctx.scale(1,0.56);
    ctx.rotate(heading);

    if(prof.finGlow){
      ctx.save();
      ctx.globalAlpha=0.35+0.2*Math.sin(elapsed*5);
      ctx.fillStyle=prof.finGlow;
      ctx.beginPath();ctx.ellipse(0,0,prof.len*0.85,prof.wid*0.95,0,0,Math.PI*2);ctx.fill();
      ctx.restore();
    }

    ctx.globalAlpha=prof.alpha;
    ctx.fillStyle=prof.color;
    ctx.beginPath();
    ctx.ellipse(0,0,prof.len*0.55,prof.wid*0.5,0,0,Math.PI*2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(1,-prof.wid*0.35);ctx.lineTo(-3,-prof.wid*0.95);ctx.lineTo(-4,-prof.wid*0.35);
    ctx.moveTo(1,prof.wid*0.35);ctx.lineTo(-3,prof.wid*0.95);ctx.lineTo(-4,prof.wid*0.35);
    ctx.fill();

    ctx.save();
    ctx.translate(-prof.len*0.48,0);
    ctx.rotate(wag);
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(-prof.len*0.42,-prof.wid*0.62);
    ctx.lineTo(-prof.len*0.28,0);
    ctx.lineTo(-prof.len*0.42,prof.wid*0.62);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  drawAll(ctx,elapsed){
    const api=PW.worldApi;
    if(!api)return;
    for(const s of this.shadows){
      const p=api.screenPos(s.x,s.y);
      if(p.x<-80||p.x>api.W+80||p.y<-80||p.y>api.H+80)continue;
      this.drawShadowEntity(ctx,p.x,p.y,s.heading,s.size,elapsed,s.wagPhase);
    }
  }
}

class FishingSystem{
  constructor(){
    this.state='IDLE';
    this.timer=0;
    this.stateElapsed=0;
    this.bobber={x:0,y:0};
    this.previewSpot=null;
    this.ripple=0;
    this.shadows=new FishShadowPool();

    this.targetFish=null;
    this.cursor=0.5;
    this.cursorVel=0.65;
    this.greenStart=0.36;
    this.greenWidth=0.28;
    this.progress=0.28;
    this.tension=0.22;
    this.fightTimer=16.0;
    this.fightMax=16.0;
    this.strugglePulse=0;
  }

  rollFish(){
    let r=Math.random()*100;
    for(const f of FISH_TABLE){
      r-=f.weight;
      if(r<=0)return f;
    }
    return FISH_TABLE[0];
  }

  findWaterSpots(player){
    const api=PW.worldApi;
    if(!api)return[];
    const dirMap={
      up:[{dx:0,dy:-1.8},{dx:-1.2,dy:-1.8},{dx:1.2,dy:-1.8},{dx:0,dy:-2.6}],
      down:[{dx:0,dy:1.8},{dx:-1.2,dy:1.8},{dx:1.2,dy:1.8},{dx:0,dy:2.6}],
      left:[{dx:-1.8,dy:0},{dx:-1.8,dy:-1.1},{dx:-1.8,dy:1.1},{dx:-2.6,dy:0}],
      right:[{dx:1.8,dy:0},{dx:1.8,dy:-1.1},{dx:1.8,dy:1.1},{dx:2.6,dy:0}]
    };
    const list=dirMap[player.face]||dirMap.down;
    const valid=[];
    for(const o of list){
      const wx=player.x+o.dx,wy=player.y+o.dy;
      if(api.inWater(wx,wy))valid.push({x:wx,y:wy});
    }
    return valid;
  }

  getActiveSpot(player){
    const spots=this.findWaterSpots(player);
    if(spots.length===0){this.previewSpot=null;return null;}
    if(!this.previewSpot||!spots.some(s=>Math.hypot(s.x-this.previewSpot.x,s.y-this.previewSpot.y)<0.5)){
      this.previewSpot=spots[0];
    }
    return this.previewSpot;
  }

  cycleSpot(player){
    const spots=this.findWaterSpots(player);
    if(spots.length<=1)return false;
    const idx=this.previewSpot?spots.findIndex(s=>Math.hypot(s.x-this.previewSpot.x,s.y-this.previewSpot.y)<0.5):0;
    this.previewSpot=spots[(idx+1)%spots.length];
    return true;
  }

  setState(next){
    this.state=next;
    this.stateElapsed=0;
    const hud=document.getElementById('fishHud');
    const actBtn=document.getElementById('act');
    if(hud)hud.hidden=(next!=='FIGHT');
    if(actBtn){
      if(next==='BITE'){actBtn.classList.add('bite');actBtn.textContent='HOOK!';}
      else if(next==='FIGHT'){actBtn.classList.add('bite');actBtn.textContent='PULL!';}
      else{actBtn.classList.remove('bite');actBtn.textContent='ACT';}
    }
  }

  cast(player,hasRod){
    const api=PW.worldApi;
    if(!api)return false;
    const spot=this.getActiveSpot(player);
    if(!spot)return false;
    if(!hasRod){
      api.toast('Craft a Fishing Rod at the campfire first (2 Wood + 1 Stone)!',3200,true);
      api.AU.sfx('error');
      return true;
    }
    const dx=((spot.x-spot.y)-(player.x-player.y))*32;
    if(Math.abs(dx)>4){
      player.face=dx<0?'left':'right';
      player.sideDir=player.face;
    }

    this.bobber={x:spot.x,y:spot.y};
    this.ripple=0;
    this.timer=CAST_TIME;
    player.walk=0;
    this.setState('CAST');
    api.AU.sfx('rustle');
    api.toast('Casting fishing line…',1200);
    return true;
  }

  startFight(){
    const api=PW.worldApi;
    const fish=this.rollFish();
    this.targetFish=fish;
    this.cursor=0.5;
    this.cursorVel=0.62*fish.aggro;
    this.greenWidth=Math.max(0.16,0.34-fish.aggro*0.08);
    this.greenStart=0.5-this.greenWidth*0.5;
    this.progress=0.26;
    this.tension=0.22;
    this.fightMax=16.0;
    this.fightTimer=16.0;
    this.strugglePulse=0;
    this.setState('FIGHT');
    if(api){
      api.AU.sfx('quest');
      api.toast(`Hooked [${fish.tier}] ${fish.name}! Press E / Space / Pull inside the green zone!`,2600);
    }
  }

  pullAction(){
    const api=PW.worldApi;
    if(this.state==='BITE'){
      this.startFight();
      return;
    }
    if(this.state==='FIGHT'){
      const inGreen=this.cursor>=this.greenStart&&this.cursor<=(this.greenStart+this.greenWidth);
      if(inGreen){
        this.progress=Math.min(1,this.progress+0.19);
        this.tension=Math.max(0.05,this.tension-0.08);
        if(api){
          api.AU.sfx('pickup');
          api.fx.push({x:this.bobber.x,y:this.bobber.y,t:0});
        }
        if(this.progress>=1){
          this.completeCatch();
        }
      }else{
        this.tension=Math.min(1,this.tension+0.24);
        this.progress=Math.max(0,this.progress-0.05);
        if(api)api.AU.sfx('error');
        if(this.tension>=1){
          this.cancel('Line snapped! Too much tension!');
        }
      }
      return;
    }
    if(this.state==='CAST'||this.state==='FISHING_IDLE'){
      this.cancel('Reeled in too early!');
    }
  }

  completeCatch(){
    const api=PW.worldApi;
    const caught=this.targetFish||this.rollFish();
    this.setState('CATCH');
    this.timer=0.65;
    if(api){
      api.addItem(caught.id,1);
      api.game.stats.fishCaught=(api.game.stats.fishCaught||0)+1;
      if(caught.rarity==='rare'||caught.rarity==='legendary'){
        api.game.stats.rareFishCaught=(api.game.stats.rareFishCaught||0)+1;
      }
      api.fx.push({x:this.bobber.x,y:this.bobber.y,t:0,big:caught.rarity!=='common'});
      api.AU.sfx(caught.rarity==='legendary'?'shrine':'pickup');
      api.toast(`Caught [${caught.tier}] ${caught.icon} ${caught.name}!`,3200);
      api.autosave();
    }
  }

  cancel(msg){
    const api=PW.worldApi;
    this.targetFish=null;
    this.setState('IDLE');
    this.timer=0;
    if(msg&&api){
      api.toast(msg,2000,true);
      api.AU.sfx('error');
    }
  }

  update(dt,player){
    this.shadows.update(dt,this.bobber,this.state==='FISHING_IDLE'||this.state==='BITE');
    if(this.state==='IDLE')return;

    this.stateElapsed+=dt;
    this.timer-=dt;
    this.ripple+=dt*3.6;

    if(this.state==='CAST'&&this.timer<=0){
      this.timer=2.2+Math.random()*3.0;
      this.setState('FISHING_IDLE');
    }else if(this.state==='FISHING_IDLE'&&this.timer<=0){
      this.timer=2.2;
      this.setState('BITE');
      if(PW.worldApi)PW.worldApi.AU.sfx('quest');
    }else if(this.state==='BITE'&&this.timer<=0){
      this.cancel('The fish got away!');
    }else if(this.state==='FIGHT'){
      this.fightTimer-=dt;
      this.strugglePulse+=dt*3.2;
      const fish=this.targetFish||FISH_TABLE[0];

      this.cursor+=this.cursorVel*dt;
      if(this.cursor>=0.98){this.cursor=0.98;this.cursorVel=-Math.abs(this.cursorVel);}
      else if(this.cursor<=0.02){this.cursor=0.02;this.cursorVel=Math.abs(this.cursorVel);}

      const wave=Math.sin(this.strugglePulse)*0.12;
      this.greenStart=Math.max(0.06,Math.min(0.94-this.greenWidth,0.5-this.greenWidth*0.5+wave));

      const struggling=Math.sin(this.strugglePulse)>0.45;
      if(struggling){
        this.tension=Math.min(1,this.tension+0.11*fish.aggro*dt);
        this.progress=Math.max(0,this.progress-0.06*dt);
      }else{
        this.tension=Math.max(0.05,this.tension-0.05*dt);
      }

      this.syncFightHud();

      if(this.tension>=1){
        this.cancel('The fish broke free! Tension maxed out!');
      }else if(this.fightTimer<=0){
        this.cancel('Time ran out! The fish escaped!');
      }
    }else if(this.state==='CATCH'&&this.timer<=0){
      this.targetFish=null;
      this.setState('IDLE');
    }
  }

  syncFightHud(){
    const z=document.getElementById('fhZone');
    const c=document.getElementById('fhCursor');
    const pb=document.getElementById('fhProgBar');
    const pt=document.getElementById('fhProgTxt');
    const tb=document.getElementById('fhTensBar');
    const tt=document.getElementById('fhTensTxt');
    const tmb=document.getElementById('fhTimeBar');
    const tmt=document.getElementById('fhTimeTxt');
    const title=document.getElementById('fhTitle');

    if(title&&this.targetFish)title.textContent=`🎣 ${this.targetFish.icon} ${this.targetFish.name} [${this.targetFish.tier}]`;
    if(z){z.style.left=(this.greenStart*100)+'%';z.style.width=(this.greenWidth*100)+'%';}
    if(c)c.style.left=(this.cursor*100)+'%';
    if(pb)pb.style.width=Math.round(this.progress*100)+'%';
    if(pt)pt.textContent=Math.round(this.progress*100)+'%';
    if(tb){
      tb.style.width=Math.round(this.tension*100)+'%';
      tb.style.background=this.tension>0.75?'#ef4444':'#f59e0b';
    }
    if(tt)tt.textContent=Math.round(this.tension*100)+'%';
    const tr=Math.max(0,this.fightTimer/this.fightMax);
    if(tmb)tmb.style.width=Math.round(tr*100)+'%';
    if(tmt)tmt.textContent=Math.ceil(Math.max(0,this.fightTimer))+'s';
  }

  getAtlasAnim(player){
    if(this.state==='IDLE'||this.state==='CATCH')return null;
    const AS=PW.assets,api=PW.worldApi;
    const flip=api
      ?(api.screenPos(this.bobber.x,this.bobber.y).x<api.screenPos(player.x,player.y).x)
      :(player.sideDir==='left');

    if((this.state==='CAST'||this.state==='FIGHT')&&AS&&AS.anim('player_fish_loop')){
      return{id:'player_fish_loop',once:false,t:this.stateElapsed,fps:10,flip,scale:0.15,clock:'elapsed'};
    }
    if((this.state==='FISHING_IDLE'||this.state==='BITE')&&AS&&AS.anim('player_fish_idle')){
      return{id:'player_fish_idle',once:false,t:0,flip,scale:0.15};
    }
    return null;
  }

  getRodTipScreen(player,elapsed){
    const api=PW.worldApi,AS=PW.assets,SP=PW.sprites;
    if(!api)return{x:0,y:0};
    const pp=api.screenPos(player.x,player.y);
    const bp=api.screenPos(this.bobber.x,this.bobber.y);
    const flip=bp.x<pp.x;
    const pa=this.getAtlasAnim(player);
    const animId=pa?pa.id:'player_idle_staff';
    const animAsset=AS&&AS.anim(animId);
    const frameTime=pa&&pa.once?pa.t:Math.max(0,elapsed-(player.animT0||elapsed));
    const frame=animAsset&&SP?SP.frame(animId,frameTime,pa&&pa.fps?pa.fps:undefined):null;
    const tip=frame?detectFrameTip(animId,frame.i):null;
    if(tip&&animAsset){
      const e=animAsset.e,fr=e.frames&&e.frames[frame.i],isObject=fr&&!Array.isArray(fr);
      const anchorX=isObject
        ?(fr.anchorX??fr.anchorSource?.x??e.ax)
        :(Array.isArray(fr)&&fr[4]!=null?fr[4]:(e.fax&&e.fax[frame.i]!=null?e.fax[frame.i]:e.ax));
      const anchorY=isObject
        ?(fr.anchorY??fr.anchorSource?.y??e.ay)
        :(Array.isArray(fr)&&fr[5]!=null?fr[5]:(e.fay&&e.fay[frame.i]!=null?e.fay[frame.i]:e.ay));
      const scale=(pa&&pa.scale?pa.scale:0.15)/(animAsset.e.scale||1);
      const mirror=animAsset.e.faces==='left'?!flip:flip;   // sheets tagged faces:'left' are mirrored the other way round (see sprites.js)
      return{
        x:pp.x+(mirror?anchorX-tip.x:tip.x-anchorX)*scale,
        y:pp.y+(tip.y-anchorY)*scale
      };
    }
    const dir=flip?-1:1;
    return{x:pp.x+dir*18,y:pp.y-46+(this.state==='FIGHT'?Math.sin(elapsed*18)*2:0)};
  }

  drawPreviewReticle(ctx,player,hasRod,elapsed){
    const api=PW.worldApi;
    if(!api||this.state!=='IDLE'||!hasRod)return;
    const spot=this.getActiveSpot(player);
    if(!spot)return;
    const p=api.screenPos(spot.x,spot.y);
    const pulse=1+Math.sin(elapsed*5)*0.12;
    ctx.save();
    ctx.strokeStyle='rgba(56,189,248,0.85)';
    ctx.lineWidth=1.5;
    ctx.setLineDash([4,3]);
    ctx.beginPath();
    ctx.ellipse(p.x,p.y,13*pulse,6.5*pulse,0,0,Math.PI*2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle='rgba(186,230,253,0.9)';
    ctx.beginPath();ctx.arc(p.x,p.y,2.2,0,Math.PI*2);ctx.fill();
    ctx.restore();
  }

  drawWorldLineAndBobber(ctx,player,elapsed){
    const api=PW.worldApi;
    if(!api||this.state==='IDLE'||this.state==='CAST')return;
    const pp=api.screenPos(player.x,player.y);
    const bp=api.screenPos(this.bobber.x,this.bobber.y);
    const tip=this.getRodTipScreen(player,elapsed);

    ctx.save();
    const tension=this.state==='BITE'||this.state==='FIGHT'||this.state==='CATCH';
    const sag=tension?Math.sin(elapsed*20)*1.2:Math.min(18,Math.max(3,(bp.y-tip.y)*0.08))+Math.sin(elapsed*4)*1.5;

    ctx.lineCap='round';
    ctx.strokeStyle='rgba(9,28,42,0.55)';
    ctx.lineWidth=1.8;
    ctx.beginPath();
    ctx.moveTo(tip.x,tip.y);
    ctx.quadraticCurveTo((tip.x+bp.x)*0.5,Math.max(tip.y,bp.y)+sag,bp.x,bp.y);
    ctx.stroke();

    ctx.strokeStyle=this.state==='FIGHT'&&this.tension>0.75?'#fca5a5':'rgba(244,248,255,0.92)';
    ctx.lineWidth=0.8;
    ctx.beginPath();
    ctx.moveTo(tip.x,tip.y);
    ctx.quadraticCurveTo((tip.x+bp.x)*0.5,Math.max(tip.y,bp.y)+sag,bp.x,bp.y);
    ctx.stroke();

    const r1=((this.ripple%1)*16)+4;
    ctx.strokeStyle=(this.state==='BITE'||this.state==='FIGHT')?'rgba(254,240,138,0.88)':'rgba(224,242,254,0.58)';
    ctx.lineWidth=1.4;
    ctx.beginPath();ctx.ellipse(bp.x,bp.y,r1,r1*0.5,0,0,Math.PI*2);ctx.stroke();

    const jitterX=this.state==='FIGHT'?Math.sin(elapsed*22)*4:0;
    const bobY=bp.y+((this.state==='BITE'||this.state==='FIGHT')?Math.sin(elapsed*28)*3:Math.sin(elapsed*4)*1.5);
    ctx.fillStyle='#ef4444';ctx.beginPath();ctx.arc(bp.x+jitterX,bobY-2,3.6,Math.PI,0);ctx.fill();
    ctx.fillStyle='#f8fafc';ctx.beginPath();ctx.arc(bp.x+jitterX,bobY-2,3.6,0,Math.PI);ctx.fill();

    if(this.state==='BITE'){
      const ay=Math.round(pp.y)-68;
      ctx.fillStyle='#f59e0b';ctx.strokeStyle='#121621';ctx.lineWidth=3;
      ctx.font='bold 18px ui-monospace,monospace';ctx.textAlign='center';
      ctx.strokeText('!',Math.round(pp.x),ay);ctx.fillText('!',Math.round(pp.x),ay);
      ctx.textAlign='left';
    }
    ctx.restore();
  }

  renderReviewBoard(canvas,animIndex,elapsed){
    if(!canvas)return;
    const c=canvas.getContext('2d');
    const SP=PW.sprites;
    const w=canvas.width,h=canvas.height;
    c.clearRect(0,0,w,h);

    c.fillStyle='#162231';c.fillRect(0,0,w*0.44,h);
    const wg=c.createLinearGradient(w*0.44,0,w,h);
    wg.addColorStop(0,'#2b8bb3');wg.addColorStop(1,'#1e6082');
    c.fillStyle=wg;c.fillRect(w*0.44,0,w*0.56,h);
    c.fillStyle='#5ec8e5';c.fillRect(w*0.44-4,0,8,h);

    const states=['player_idle_staff','player_fish_rod','player_idle_staff','player_fish_rod'];
    const activeAnim=states[animIndex%states.length];
    const pxX=74,pxY=136;
    if(SP){
      SP.shadow(c,pxX,pxY,15);
      SP.anim(c,activeAnim,elapsed,pxX,pxY,{flip:false,scale:.15});
    }
    c.fillStyle='#4ade80';c.font='bold 10px ui-monospace,monospace';
    c.fillText(activeAnim,16,158);
    c.fillStyle='#94a3b8';
    c.fillText('Auto-calibrated WebP sheet',16,172);

    const tipX=pxX+18,tipY=pxY-46,bx=220,by=96;
    c.strokeStyle='rgba(244,241,222,0.9)';c.lineWidth=1.2;
    c.beginPath();c.moveTo(tipX,tipY);
    c.quadraticCurveTo((tipX+bx)*0.5,Math.max(tipY,by)+10,bx,by);c.stroke();
    c.fillStyle='#ef4444';c.beginPath();c.arc(bx,by,3.5,0,Math.PI*2);c.fill();

    const demos=[
      {key:'small',label:'Small Shadow',x:265,y:45,h:0.2},
      {key:'medium',label:'Medium Shadow',x:335,y:82,h:2.8},
      {key:'large',label:'Large Shadow',x:270,y:125,h:-0.3},
      {key:'rare',label:'Rare Shadow',x:340,y:160,h:2.6}
    ];
    for(let i=0;i<demos.length;i++){
      const d=demos[i];
      const swimX=d.x+Math.sin(elapsed*1.5+i)*12;
      this.shadows.drawShadowEntity(c,swimX,d.y,d.h+Math.sin(elapsed*2+i)*0.25,d.key,elapsed,elapsed*7+i);
      c.fillStyle=d.key==='rare'?'#7dd3fc':'#e2e8f0';
      c.font='9px ui-monospace,monospace';
      c.fillText(d.label,d.x-34,d.y-12);
    }
  }
}

PW.fishing={
  FISH_TABLE,
  SHADOW_PROFILES,
  system:new FishingSystem()
};
})();