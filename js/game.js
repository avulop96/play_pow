(() => {
'use strict';
const canvas=document.getElementById('game'),ctx=canvas.getContext('2d');
ctx.imageSmoothingEnabled=false;
const PW=window.PW,SP=PW.sprites,AS=PW.assets,WM=PW.worldMap,MU=PW.mapUtils;
const $=id=>document.getElementById(id);

const C={
  outline:'#1a1c2c',grassLight:'#5fa84a',grass:'#468c3c',grassDark:'#2f6b35',
  dirt:'#a8774a',dirtDark:'#7a5232',stone:'#9aa0a8',stoneDark:'#686e7a',
  wood:'#8a5a34',woodDark:'#5c3a22',leaf:'#6bb552',leafDark:'#34763a',
  skin:'#e8b98a',cloth:'#3b6fc4',clothDark:'#27478a',cream:'#f4f1de'
};

// Pull Map Constants & Helpers from js/worldmap.js
const MAP=WM.MAP,SEED=WM.SEED,SPAWN=WM.SPAWN,BRIDGES=WM.BRIDGES;
const {hash,iso,distIso,inWater,onBridge,migrateLegacyPosition}=MU;
const npc=WM.npc,anglerNpc=WM.anglerNpc,femaleNpc=WM.femaleNpc,maleNpc=WM.maleNpc;

const AU=window.PW&&window.PW.audio||{sfx(){},unlock(){},water(){},configure(){},stats:{sfx:{}}};
let rawDt=0,W=640,H=360,dpr=1,last=0,elapsed=0,fps=0,frames=0,fpsTime=0,dprCap=2;
function resize(){
  const d=Math.min(devicePixelRatio||1,2,dprCap);
  canvas.width=Math.max(1,Math.floor(innerWidth*d));
  canvas.height=Math.max(1,Math.floor(innerHeight*d));
  canvas.style.width=innerWidth+'px';
  canvas.style.height=innerHeight+'px';
  ctx.setTransform(d,0,0,d,0,0);
  ctx.imageSmoothingEnabled=false;
  W=Math.max(1,innerWidth);
  H=Math.max(1,innerHeight);
  dpr=d;
}
addEventListener('resize',resize);resize();

let fx=[];
const CHUNK_SIZE=20,CHUNKS_PER_SIDE=Math.ceil(MAP/CHUNK_SIZE);
const groundChunks=new Map();

function buildWorld(){
  groundChunks.clear();
  WM.build({
    openCraft,
    shrinePrompt,
    shrineUse
  });
}
buildWorld();

// 2. PLAYER, CAMERA & PROJECTION
const perf={draw:0,low:0,drops:0};
const player={
  x:SPAWN.x,y:SPAWN.y,px:0,py:0,face:'down',sideDir:'right',dir8:'down',walk:0,
  hp:100,maxHp:100,invuln:0,
  inventory:{},hotbar:['fishing_rod','berries',null,null,null,null,null,null],slot:0,
  target:null,action:null,dialogue:false,tonic:0,sprint:false,wphase:0,animId:'player_walk_down',animT0:0
};
const cam={x:0,y:0,init:false};

const ELEV_PX=WM.ELEV_PX||9;
const PLAYER_FRAME=AS.atlas.anims.player_walk_down;
const BUILDING_SCALE=1.15*(PLAYER_FRAME.fh*.25/PLAYER_FRAME.scale)/42;
function updateCamera(dt){
  const t=iso(player.x,player.y);t.y-=WM.elevAt(player.x,player.y)*ELEV_PX;
  if(!cam.init||Math.hypot(t.x-cam.x,t.y-cam.y)>700){cam.x=t.x;cam.y=t.y;cam.init=true;}
  else{const k=1-Math.exp(-dt*9);cam.x+=(t.x-cam.x)*k;cam.y+=(t.y-cam.y)*k;}
}
function screenPos(x,y){const p=iso(x,y);return{x:W/2+p.x-cam.x,y:H/2+p.y-cam.y+12-WM.elevAt(x,y)*ELEV_PX};}
function poly(points,fill,stroke=C.outline,c=ctx){
  c.beginPath();c.moveTo(points[0][0],points[0][1]);
  for(let i=1;i<points.length;i++)c.lineTo(points[i][0],points[i][1]);
  c.closePath();c.fillStyle=fill;c.fill();
  if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke();}
}

const GROUND_TILES={
  grass:['terrain_ground_003','terrain_ground_004','terrain_ground_005','terrain_ground_006','terrain_ground_007','terrain_ground_008','terrain_ground_083','terrain_ground_084','terrain_ground_085','terrain_ground_086','terrain_ground_087','terrain_ground_088','terrain_ground_089'],
  grass2:['terrain_ground_013','terrain_ground_014','terrain_ground_016','terrain_ground_017','terrain_ground_018','terrain_ground_019'],
  straw:['terrain_ground_023','terrain_ground_024','terrain_ground_026','terrain_ground_027','terrain_ground_028','terrain_ground_029'],
  dirt:['terrain_ground_033','terrain_ground_034','terrain_ground_035','terrain_ground_036','terrain_ground_037','terrain_ground_038','terrain_ground_039'],
  sand:['terrain_ground_043','terrain_ground_044','terrain_ground_045','terrain_ground_046','terrain_ground_047','terrain_ground_048','terrain_ground_049'],
  stone:['terrain_ground_053','terrain_ground_054','terrain_ground_055','terrain_ground_056','terrain_ground_057','terrain_ground_058','terrain_ground_059'],
  mud:['terrain_ground_063','terrain_ground_064','terrain_ground_065','terrain_ground_066','terrain_ground_067','terrain_ground_068','terrain_ground_069'],
  gravel:['terrain_ground_073','terrain_ground_074','terrain_ground_075','terrain_ground_076','terrain_ground_077','terrain_ground_078','terrain_ground_079']
};
const GROUND_TRACKS={
  grass:'terrain_ground_009',grass2:'terrain_ground_015',straw:'terrain_ground_025',
  dirt:'terrain_ground_034',sand:'terrain_ground_046',stone:'terrain_ground_058',
  mud:'terrain_ground_065',gravel:'terrain_ground_077'
};
const CLIFF_TILES={
  grass:['terrain_ground_000','terrain_ground_001','terrain_ground_002'],
  grassAlt:['terrain_ground_080','terrain_ground_081','terrain_ground_082'],
  grass2:['terrain_ground_010','terrain_ground_011','terrain_ground_012'],
  straw:['terrain_ground_020','terrain_ground_021','terrain_ground_022'],
  dirt:['terrain_ground_030','terrain_ground_031','terrain_ground_032'],
  sand:['terrain_ground_040','terrain_ground_041','terrain_ground_042'],
  stone:['terrain_ground_050','terrain_ground_051','terrain_ground_052'],
  mud:['terrain_ground_060','terrain_ground_061','terrain_ground_062'],
  gravel:['terrain_ground_070','terrain_ground_071','terrain_ground_072']
};
const WATER_BASE={
  shallow:['terrain_water_000','terrain_water_001','terrain_water_002','terrain_water_003','terrain_water_004','terrain_water_005','terrain_water_006','terrain_water_007'],
  deep:['terrain_water_008','terrain_water_009','terrain_water_010','terrain_water_011','terrain_water_012','terrain_water_013','terrain_water_014','terrain_water_015'],
  flow:['terrain_water_016','terrain_water_017','terrain_water_018','terrain_water_019','terrain_water_020','terrain_water_021','terrain_water_022','terrain_water_023'],
  ripples:['terrain_water_024','terrain_water_025','terrain_water_026','terrain_water_027','terrain_water_028','terrain_water_029','terrain_water_030','terrain_water_031'],
  bed:['terrain_water_042','terrain_water_043','terrain_water_044','terrain_water_045','terrain_water_046','terrain_water_047','terrain_water_048','terrain_water_049','terrain_water_050','terrain_water_051']
};
const WATER_FEATURES={
  shallows:['terrain_water_072','terrain_water_073','terrain_water_079'],
  banks:['terrain_water_077','terrain_water_078'],
  deep:['terrain_water_074','terrain_water_075','terrain_water_080','terrain_water_081'],
  river:['terrain_water_074','terrain_water_075','terrain_water_076','terrain_water_080','terrain_water_081']
};
const WATERFALL_TILES=['terrain_water_062','terrain_water_063','terrain_water_064','terrain_water_065','terrain_water_066','terrain_water_067','terrain_water_068','terrain_water_069','terrain_water_070','terrain_water_071'];
const GRASS_SHORE_TILES={
  4:['terrain_water_038','terrain_water_039'],
  5:['terrain_water_032'],9:['terrain_water_041'],
  6:['terrain_water_035'],10:['terrain_water_033'],
  12:['terrain_water_037'],13:['terrain_water_036'],
  14:['terrain_water_034','terrain_water_040']
};
const SAND_SHORE_TILES={
  4:['terrain_water_053'],6:['terrain_water_054','terrain_water_057','terrain_water_059'],
  8:['terrain_water_058'],9:['terrain_water_052','terrain_water_060'],
  12:['terrain_water_055','terrain_water_056']
};
const DIRT_PATH_TILES=['terrain_ground_033','terrain_ground_035','terrain_ground_036','terrain_ground_037'];
const STONE_PATH_TILES=['terrain_ground_053','terrain_ground_054','terrain_ground_055','terrain_ground_056','terrain_ground_057','terrain_ground_058','terrain_ground_059'];
const BRIDGE_ASSETS={
  completeDecks:['building_parts_001','building_parts_005'],
  modularParts:{swEnd:'building_parts_002',middle:'building_parts_003',neEnd:'building_parts_004'},
  short:'building_parts_001',
  rail:'fence'
};
const WATER_NEIGHBORS=[[0,-1,1],[1,0,2],[0,1,4],[-1,0,8]]; // Logical N/E/S/W; catalog-compatible bit mask 1/2/4/8.
const TERRAIN_SPRITE_SCALE=0.62;
function neighborMask(t,predicate){
  let mask=0;
  for(const [dx,dy,bit] of WATER_NEIGHBORS){
    const nx=t.x+dx,ny=t.y+dy;
    if(nx<0||ny<0||nx>=MAP||ny>=MAP)continue;
    if(predicate(WM.tileGrid[ny*MAP+nx]))mask|=bit;
  }
  return mask;
}
// Convert the catalog-compatible N/E/S/W mask to legacy shoreline-table keys.
function legacyShoreMask(mask){
  let legacy=0;
  if(mask&1)legacy|=2; // north -> north
  if(mask&2)legacy|=4; // east -> east
  if(mask&4)legacy|=8; // south -> south
  if(mask&8)legacy|=1; // west -> west
  return legacy;
}
function pathConnectionMask(t){
  return t.pathMask||0;
}
function terrainVariant(t){
  if(t.pathKind==='mainRoad'||t.pathKind==='farmSoil'){
    const variant=hash(t.x+491,t.y+829)>>>0;
    const mask=pathConnectionMask(t);
    return DIRT_PATH_TILES[(variant+mask)%DIRT_PATH_TILES.length];
  }
  if(t.pathKind==='villagePlaza'||t.pathKind==='sanctuaryCourt'){
    const variant=hash(t.x+617,t.y+233)>>>0;
    const mask=pathConnectionMask(t);
    return STONE_PATH_TILES[(variant+mask)%STONE_PATH_TILES.length];
  }
  const pool=GROUND_TILES[t.type]||GROUND_TILES.grass;
  const cardinal=WATER_NEIGHBORS.map(([dx,dy])=>{
    const nx=t.x+dx,ny=t.y+dy;
    return nx<0||ny<0||nx>=MAP||ny>=MAP?null:WM.tileGrid[ny*MAP+nx];
  }).filter(Boolean);
  const detail=hash(t.x+11,t.y+7);
  const variant=hash(t.x+491,t.y+829)>>>0;
  const patch=hash(Math.floor(t.x/4),Math.floor(t.y/4)+(t.biome||0)*997)>>>0;
  return pool[(detail%4===0?variant:patch+variant%3)%pool.length];
}
function cliffVariant(t){
  const idx=t.y*MAP+t.x,h=WM.elevationLayer[idx];
  if(!h)return null;
  const right=t.x+1<MAP?WM.elevationLayer[idx+1]:h;
  const down=t.y+1<MAP?WM.elevationLayer[idx+MAP]:h;
  const edgeMask=(right<h?1:0)|(down<h?2:0);
  if(!edgeMask)return null;
  const variants=t.type==='grass'&&t.biome===7?CLIFF_TILES.grassAlt:CLIFF_TILES[t.type];
  if(!variants)return null;
  return variants[(hash(t.x+61,t.y+37)>>>0)%variants.length];
}
function waterVariant(t){
  const idx=t.y*MAP+t.x,depth=WM.waterDepth[idx],detail=hash(t.x,t.y)>>>0;
  const variant=hash(t.x+971,t.y+313)>>>0;
  const mask=neighborMask(t,n=>n&&n.type==='water');
  if(t.waterKind==='waterfall')return WATERFALL_TILES[variant%WATERFALL_TILES.length];
  const sandBank=WATER_NEIGHBORS.some(([dx,dy])=>{
    const nx=t.x+dx,ny=t.y+dy;
    return nx>=0&&ny>=0&&nx<MAP&&ny<MAP&&WM.tileGrid[ny*MAP+nx].type==='sand';
  });
  if(depth===1){
    const shore=(sandBank?SAND_SHORE_TILES:GRASS_SHORE_TILES)[legacyShoreMask(mask)];
    if(shore)return shore[variant%shore.length];
    if(detail%13===0)return WATER_FEATURES.shallows[variant%WATER_FEATURES.shallows.length];
    if(!sandBank&&detail%17===0&&(mask===6||mask===9||mask===12||mask===14)){
      return WATER_FEATURES.banks[variant%WATER_FEATURES.banks.length];
    }
    if(detail%4===0)return WATER_BASE.bed[variant%WATER_BASE.bed.length];
    return WATER_BASE.shallow[variant%WATER_BASE.shallow.length];
  }
  if(t.waterKind==='river'){
    if(detail%13===1)return WATER_FEATURES.river[variant%WATER_FEATURES.river.length];
    return WATER_BASE.flow[variant%WATER_BASE.flow.length];
  }
  if(mask===15&&detail%53===0)return'terrain_water_061';
  if(detail%31===0)return WATER_FEATURES.deep[variant%WATER_FEATURES.deep.length];
  if(detail%7===0)return WATER_BASE.ripples[variant%WATER_BASE.ripples.length];
  if(detail%5===0)return WATER_BASE.bed[variant%WATER_BASE.bed.length];
  return WATER_BASE.deep[variant%WATER_BASE.deep.length];
}
function terrainSpriteFor(t){
  return t.type==='water'?waterVariant(t):(cliffVariant(t)||terrainVariant(t));
}
PW.terrainAssets={
  ground:GROUND_TILES,
  groundTracks:GROUND_TRACKS,
  paths:{dirt:DIRT_PATH_TILES,stone:STONE_PATH_TILES},
  cliffs:CLIFF_TILES,
  water:WATER_BASE,
  waterFeatures:WATER_FEATURES,
  grassShoreTransitions:GRASS_SHORE_TILES,
  sandShoreTransitions:SAND_SHORE_TILES,
  waterfalls:WATERFALL_TILES,
  bridges:BRIDGE_ASSETS
};
PW.terrainSpriteFor=terrainSpriteFor;
PW.terrainConnectionFor=t=>t.pathKind?pathConnectionMask(t):t.type==='water'?neighborMask(t,n=>n&&n.type==='water'):0;
function tile(t,c=ctx,x,y){
  if(x===undefined){const p=screenPos(t.x,t.y);x=Math.round(p.x);y=Math.round(p.y);}
  const id=terrainSpriteFor(t);
  // Tile crop is anchored at the measured visual top-face centre; 0.62 maps the 103px crop width to ~64px world pitch.
  const ok=id&&SP.still(c,id,x,y,{scale:TERRAIN_SPRITE_SCALE});
  if(!ok){
    poly([[x,y-16],[x+32,y],[x,y+16],[x-32,y]],t.type==='dirt'?C.dirt:(t.type==='water'?'#247ba0':C.grass),C.outline,c);
    c.fillStyle=t.type==='dirt'?C.dirtDark:C.grassLight;c.fillRect(x-16,y-4,3,2);
  }
}

// 3. CHUNKED GROUND CACHE (20x20 CHUNKS) & PROCEDURAL WATER SHADER
let waterFr=null;

function getOrBuildChunk(cx,cy){
  const key=cx+','+cy;
  let ch=groundChunks.get(key);
  if(ch&&ch.dpr===dpr)return ch;

  const x0=cx*CHUNK_SIZE,y0=cy*CHUNK_SIZE;
  const x1=Math.min(MAP,x0+CHUNK_SIZE),y1=Math.min(MAP,y0+CHUNK_SIZE);
  const cIso=iso((x0+x1)*0.5,(y0+y1)*0.5);
  const w=CHUNK_SIZE*64+140,h=CHUNK_SIZE*32+140;
  const ox=cIso.x-w*0.5,oy=cIso.y-h*0.5;

  const cv=document.createElement('canvas');
  cv.width=Math.ceil(w*dpr);cv.height=Math.ceil(h*dpr);
  const c=cv.getContext('2d');
  c.imageSmoothingEnabled=false;
  c.scale(dpr,dpr);c.translate(-ox,-oy);

  const tiles=[];
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)tiles.push(WM.tileGrid[y*MAP+x]);
  tiles.sort((a,b)=>(a.x+a.y)-(b.x+b.y));

  for(const t of tiles){
    const p=iso(t.x,t.y),idx=t.y*MAP+t.x;
    if(t.type==='water'){
      // Water base sprites carry their own depth/shore details; sink them slightly below adjacent ground.
      const by=p.y+5;
      tile(t,c,p.x,by);
      const d=WM.waterDepth[idx];
      c.fillStyle=d===1?'rgba(18,60,70,.08)':'rgba(6,34,52,.13)';
      c.beginPath();c.moveTo(p.x,by-16);c.lineTo(p.x+32.5,by);c.lineTo(p.x,by+16.5);c.lineTo(p.x-32.5,by);c.closePath();c.fill();
    }else{
      tile(t,c,p.x,p.y-WM.elevationLayer[idx]*ELEV_PX);
    }
  }
  ch={cv,ox,oy,w,h,dpr};
  groundChunks.set(key,ch);
  return ch;
}

function drawGround(){
  const baseDx=Math.round(W/2-cam.x),baseDy=Math.round(H/2-cam.y+12);
  for(let cy=0;cy<CHUNKS_PER_SIDE;cy++){
    for(let cx=0;cx<CHUNKS_PER_SIDE;cx++){
      const cIso=iso((cx+0.5)*CHUNK_SIZE,(cy+0.5)*CHUNK_SIZE);
      const sx=baseDx+cIso.x,sy=baseDy+cIso.y;
      if(sx<-780||sx>W+780||sy<-450||sy>H+450)continue;
      const ch=getOrBuildChunk(cx,cy);
      ctx.drawImage(ch.cv,Math.round(baseDx+ch.ox),Math.round(baseDy+ch.oy),ch.w,ch.h);
    }
  }
}

function elevationWallItem(x,y,side){
  const E=WM.elevationLayer,h=E[y*MAP+x];
  if(!h||cliffVariant(WM.tileGrid[y*MAP+x]))return null;
  const nx=x+side.dx,ny=y+side.dy;
  if(nx>=MAP||ny>=MAP)return null;
  const drop=(h-E[ny*MAP+nx])*ELEV_PX;
  return drop>0?{x,y,side,h,drop}:null;
}
function drawElevationWall(o){
  const baseDx=Math.round(W/2-cam.x),baseDy=Math.round(H/2-cam.y+12);
  const p=iso(o.x,o.y);p.x+=baseDx;p.y+=baseDy;
  const topY=p.y-o.h*ELEV_PX;
  const edge=o.side.edge;
  const ax=p.x+edge[0][0],ay=topY+edge[0][1];
  const bx=p.x+edge[1][0],by=topY+edge[1][1];
  ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineTo(bx,by+o.drop);ctx.lineTo(ax,ay+o.drop);
  ctx.closePath();ctx.fillStyle=o.side.shade;ctx.fill();
  ctx.strokeStyle='rgba(26,28,44,.68)';ctx.lineWidth=1;ctx.stroke();
  if(o.drop>3){
    ctx.strokeStyle='rgba(220,190,145,.24)';ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(ax,ay+Math.min(3,o.drop));ctx.lineTo(bx,by+Math.min(3,o.drop));ctx.stroke();
  }
}

function getVisibleBounds(pad=3){
  const corners=[[0,0],[W,0],[0,H],[W,H]];
  let minX=MAP,maxX=0,minY=MAP,maxY=0;
  for(const [sx,sy] of corners){
    const dx=sx-W*0.5+cam.x,dy=sy-H*0.5+cam.y-12;
    const gx=(dx/32+dy/16)*0.5,gy=(dy/16-dx/32)*0.5;
    if(gx<minX)minX=gx;if(gx>maxX)maxX=gx;
    if(gy<minY)minY=gy;if(gy>maxY)maxY=gy;
  }
  return{
    x0:Math.max(0,Math.floor(minX-pad)),
    x1:Math.min(MAP-1,Math.ceil(maxX+pad)),
    y0:Math.max(0,Math.floor(minY-pad)),
    y1:Math.min(MAP-1,Math.ceil(maxY+pad))
  };
}

// Water is a 4-layer stack: (1) bed tiles baked into the ground chunks, (2) one translucent tint pass (union path = no seams),
// (3) animated ripple strokes, (4) shoreline foam where shallow water meets land.
function buildWater(){
  waterFr={ripple:[],dpr};
  const N=8;
  for(let f=0;f<N;f++){
    const cv=document.createElement('canvas');
    cv.width=Math.ceil(68*dpr);cv.height=Math.ceil(36*dpr);
    const c=cv.getContext('2d');
    c.scale(dpr,dpr);c.translate(34,18);
    c.beginPath();c.moveTo(0,-16);c.lineTo(32,0);c.lineTo(0,16);c.lineTo(-32,0);c.closePath();c.clip();
    c.lineWidth=1.2;c.lineCap='round';
    for(let k=0;k<2;k++){
      const ph=(f/N+k*.5)%1,yy=-8+k*14+Math.sin(ph*6.283)*2.2,len=10+Math.cos(ph*6.283)*3;
      c.strokeStyle=`rgba(235,248,255,${.22+.2*Math.sin(ph*3.1416)})`;
      c.beginPath();c.moveTo(-len,yy);c.quadraticCurveTo(0,yy-2.4,len,yy);c.stroke();
    }
    waterFr.ripple.push(cv);
  }
}
const SHORE_EDGES=[[1,0,32,0,0,16],[-1,0,0,-16,-32,0],[0,1,-32,0,0,16],[0,-1,0,-16,32,0]];
function diamondPath(c,x,y,e){c.moveTo(x,y-16-e);c.lineTo(x+32+e,y);c.lineTo(x,y+16+e);c.lineTo(x-32-e,y);c.closePath();}
function drawWater(){
  if(!waterFr||waterFr.dpr!==dpr)buildWater();
  const b=getVisibleBounds(2),WD=WM.waterDepth;
  const fi=Math.floor(elapsed*3.2);
  // pass 1: translucent tint (shallow, deep, deep core) -- each class is ONE path so adjacent tiles never double-blend
  const pS=new Path2D(),pD=new Path2D(),pC=new Path2D();
  const tiles=[];
  for(let y=b.y0;y<=b.y1;y++){
    for(let x=b.x0;x<=b.x1;x++){
      const idx=y*MAP+x,d=WD[idx];
      if(d===0)continue;
      const p=screenPos(x,y),px=Math.round(p.x),py=Math.round(p.y);
      tiles.push(x,y,px,py,d);
      const path=d===1?pS:pD;
      path.moveTo(px,py-16.5);path.lineTo(px+32.5,py);path.lineTo(px,py+16.5);path.lineTo(px-32.5,py);path.closePath();
      if(d===2&&x>0&&y>0&&x<MAP-1&&y<MAP-1&&WD[idx-1]===2&&WD[idx+1]===2&&WD[idx-MAP]===2&&WD[idx+MAP]===2){
        pC.moveTo(px,py-16.5);pC.lineTo(px+32.5,py);pC.lineTo(px,py+16.5);pC.lineTo(px-32.5,py);pC.closePath();
      }
    }
  }
  ctx.fillStyle='rgba(88,196,224,.48)';ctx.fill(pS);
  ctx.fillStyle='rgba(34,120,160,.58)';ctx.fill(pD);
  ctx.fillStyle='rgba(10,52,96,.26)';ctx.fill(pC);
  // pass 2 + 3: ripples and shoreline foam
  for(let i=0;i<tiles.length;i+=5){
    const x=tiles[i],y=tiles[i+1],px=tiles[i+2],py=tiles[i+3],d=tiles[i+4];
    ctx.drawImage(waterFr.ripple[(fi+x*2+y)&7],px-34,py-18,68,36);
    if(d!==1)continue;
    for(const [dx,dy,x0,y0,x1,y1] of SHORE_EDGES){
      const nx=x+dx,ny=y+dy;
      if(nx<0||ny<0||nx>=MAP||ny>=MAP||WD[ny*MAP+nx]!==0)continue;
      const wave=.5+.5*Math.sin(elapsed*2.1+x*.8+y*.6);
      ctx.lineCap='round';
      ctx.strokeStyle=`rgba(244,252,255,${.55+.25*wave})`;ctx.lineWidth=2.2;
      ctx.beginPath();ctx.moveTo(px+x0,py+y0);ctx.lineTo(px+x1,py+y1);ctx.stroke();
      // lapping wave: a second, fainter line that drifts inward from the bank
      const k=wave*3,ix=-dx*k*1.2,iy=-dy*k*.6;
      ctx.strokeStyle=`rgba(220,244,255,${.2+.18*(1-wave)})`;ctx.lineWidth=1.4;
      ctx.beginPath();ctx.moveTo(px+x0+ix,py+y0+iy);ctx.lineTo(px+x1+ix,py+y1+iy);ctx.stroke();
    }
  }
}

// Bridges: shadow on the water, side beams, plank deck, steps at both banks, posts + rails. The far rail is drawn with the
// deck; the near rail is queued in the y-sorted entity list so walkers pass BEHIND it correctly.
const BRIDGE_H=4,RAIL_H=12;
function bridgeGeom(b){
  const ns=b.dir==='ns';
  return{ns,len:ns?b.hh:b.hw,wid:ns?b.hw:b.hh};
}
function bpt(b,along,across,h){ // along = travel axis, across = side axis (world units, relative to bridge centre)
  const ns=b.dir==='ns',p=screenPos(ns?b.x+across:b.x+along,ns?b.y+along:b.y+across);
  return[p.x,p.y-(h||0)];
}
function quad(pts,fill,stroke){ctx.beginPath();pts.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();}}
function railPoints(b){
  const g=bridgeGeom(b),a0=-g.len+.9,a1=g.len-.9,n=Math.max(2,Math.round((a1-a0)/1.15)+1),pts=[];
  for(let i=0;i<n;i++)pts.push(a0+(a1-a0)*i/(n-1));
  return pts;
}
function railSegment(b,side,al0,al1){ // one span between two posts (both posts drawn)
  const g=bridgeGeom(b),across=g.wid*.9*side;
  const mid=(al0+al1)*.5,q=bpt(b,mid,across,BRIDGE_H+3);
  if(!SP.still(ctx,BRIDGE_ASSETS.rail,q[0],q[1],{flip:g.ns,scale:.34})){
    ctx.lineCap='round';
    const q0=bpt(b,al0,across,BRIDGE_H+RAIL_H),q1=bpt(b,al1,across,BRIDGE_H+RAIL_H);
    ctx.strokeStyle=C.outline;ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(q0[0],q0[1]);ctx.lineTo(q1[0],q1[1]);ctx.stroke();
    ctx.strokeStyle='#c58b52';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(q0[0],q0[1]);ctx.lineTo(q1[0],q1[1]);ctx.stroke();
  }
}
function drawBridges(){
  for(const b of BRIDGES){
    const c=screenPos(b.x,b.y);
    if(c.x<-260||c.x>W+260||c.y<-180||c.y>H+180)continue;
    const g=bridgeGeom(b),L=g.len,Wd=g.wid;
    // water shadow
    quad([bpt(b,-L,-Wd,-3),bpt(b,L,-Wd,-3),bpt(b,L,Wd,-3),bpt(b,-L,Wd,-3)],'rgba(4,24,40,.28)');
    const assetId=b.deckSprite||BRIDGE_ASSETS.short;
    const completeDeck=BRIDGE_ASSETS.completeDecks.includes(assetId);
    const asset=AS.still(assetId);
    const deck=bpt(b,0,0,BRIDGE_H);
    const sourceWidth=asset?.e.sw||asset?.e.w||143;
    const deckScale=L*64/sourceWidth;
    if(!SP.still(ctx,assetId,deck[0],deck[1],{flip:!g.ns,scale:deckScale})){
      // Documented fallback: only used if a measured bridge asset fails to load.
      quad([bpt(b,-L,-Wd,BRIDGE_H),bpt(b,L,-Wd,BRIDGE_H),bpt(b,L,Wd,BRIDGE_H),bpt(b,-L,Wd,BRIDGE_H)],'#b07a46',C.outline);
    }
    if(!completeDeck){
      const pts=railPoints(b);
      for(let i=0;i<pts.length-1;i++)railSegment(b,-1,pts[i],pts[i+1]);
    }
  }
}
function drawBridgeNearRail(o){railSegment(o.b,1,o.a0,o.a1);}

// 4. SPRITES & ENTITY RENDERERS
function pixel(x,y,w,h,c){ctx.fillStyle=c;ctx.fillRect(Math.round(x),Math.round(y),w,h);}
function spriteTree(x,y,depleted=false){
  const p=screenPos(x,y),cx=Math.round(p.x),base=Math.round(p.y);
  if(depleted){pixel(cx-5,base-10,5,8,C.wood);pixel(cx,base-10,5,8,C.woodDark);pixel(cx-5,base-12,10,2,C.dirt);return;}
  pixel(cx-3,base-28,3,26,C.wood);pixel(cx,base-28,3,26,C.woodDark);
  for(let yy=-18;yy<=18;yy+=4)for(let xx=-18;xx<=18;xx+=4)if(xx*xx+yy*yy<340){const n=hash(x*9+xx,y*9+yy)%9;pixel(cx+xx,base-48+yy,4,4,n===0?C.leaf:n<3?C.grass:C.leafDark);}
  pixel(cx-19,base-48,4,4,C.outline);pixel(cx+16,base-48,4,4,C.outline);
}
function spriteRock(x,y,depleted=false){const p=screenPos(x,y),cx=Math.round(p.x),b=Math.round(p.y);if(depleted){pixel(cx-8,b-5,7,4,C.stoneDark);pixel(cx+2,b-4,6,3,C.stone);}else{pixel(cx-11,b-9,22,9,C.stoneDark);pixel(cx-7,b-13,14,8,C.stone);pixel(cx-6,b-12,7,3,C.cream);}}
function spriteBush(x,y,depleted=false){const p=screenPos(x,y),cx=Math.round(p.x),b=Math.round(p.y);pixel(cx-11,b-9,22,8,C.leafDark);pixel(cx-6,b-13,13,8,C.leaf);if(!depleted){pixel(cx-5,b-12,2,2,C.cloth);pixel(cx+3,b-9,2,2,C.cloth);pixel(cx,b-15,2,2,C.cloth);}}
function spriteCrystal(x,y,d){const p=screenPos(x,y),cx=Math.round(p.x),b=Math.round(p.y);pixel(cx-11,b-9,22,9,C.stoneDark);pixel(cx-7,b-13,14,8,C.stone);if(!d){pixel(cx-3,b-18,3,8,'#58d6d0');pixel(cx+2,b-16,3,6,'#f0a050');}}
function character(x,y,face,walk,main=C.cloth,dark=C.clothDark){
  const p=screenPos(x,y),cx=Math.round(p.x),b=Math.round(p.y),bob=walk?Math.floor(elapsed*10)%2:0;
  pixel(cx-4,b-13-bob,3,12,dark);pixel(cx+1,b-13+bob,3,12,dark);pixel(cx-5,b-2,4,2,C.woodDark);pixel(cx+1,b-2,4,2,C.woodDark);
  pixel(cx-5,b-27-bob,10,13+bob,main);pixel(cx+3,b-27-bob,2,12,dark);pixel(cx-4,b-36-bob,8,9,face==='up'?C.woodDark:C.skin);
  if(face!=='up'){pixel(cx-4,b-36-bob,8,3,C.woodDark);pixel(cx-2,b-31-bob,1,1,C.outline);pixel(cx+1,b-31-bob,1,1,C.outline);}
  pixel(cx-7,b-26,2,8,dark);pixel(cx+5,b-26,2,8,dark);
}
const ph=(x,y,len)=>(hash(x*7+3,y*13+5)%1000)/1000*len;

// 3 Tree Animations (measured tree sway sheets); depleted stumps retain the procedural fallback.
function drawTree(x,y,depleted,flip,variant=1){
  const p=screenPos(x,y);
  if(depleted){
    SP.shadow(ctx,p.x,p.y,14);
    spriteTree(x,y,true);
    return;
  }
  const treeKey=variant===0?'tree_small_sway':variant===2?'tree_large_sway':'tree_medium_sway';
  const shRad=variant===0?36:variant===2?52:44;
  SP.shadow(ctx,p.x,p.y,shRad);
  if(!SP.anim(ctx,treeKey,elapsed,p.x,p.y,{phase:ph(x,y,5),flip}))
    if(!SP.still(ctx,'tree_oak',p.x,p.y,{flip}))spriteTree(x,y,false);
}

function drawRock(o){
  const p=screenPos(o.x,o.y),stage=Math.max(0,Math.min(3,3-(o.charges||0))),flip=(hash(o.x,o.y)&1)===1;
  SP.shadow(ctx,p.x,p.y,stage===3?10:22);
  const id=`ore_${o.mineral||'stone'}_stage_${stage}`;
  if(!SP.still(ctx,id,p.x,p.y,{flip,scale:stage===3?.9:1}))spriteRock(o.x,o.y,stage===3);
}

// Berry bush uses the dedicated 8-frame berry-bearing strip from tree_top_variants_sheet.webp.
function drawBush(o){
  const p=screenPos(o.x,o.y),d=o.charges===0;SP.shadow(ctx,p.x,p.y,d?10:24);
  if(d){
    if(!SP.still(ctx,'bush_berry_depleted',p.x,p.y,{alpha:.96}))spriteBush(o.x,o.y,true);
    return;
  }
  if(!SP.anim(ctx,'bush_berry_sway',elapsed,p.x,p.y,{phase:ph(o.x,o.y,1.6)}))spriteBush(o.x,o.y,false);
}

// Decorative flora are static crops from the environment plant sheet; each is grounded at its measured bbox bottom.
function drawFlora(o){
  const p=screenPos(o.x,o.y),id=o.flora||'flora_fern_small';
  const radius=id==='flora_fern_small'?8:id.includes('mushroom')?10:14;
  SP.shadow(ctx,p.x,p.y,radius,.18);
  if(!SP.still(ctx,id,p.x,p.y,{flip:!!o.flip,scale:o.scale||1})){
    const w=radius*1.5;pixel(Math.round(p.x-w/2),Math.round(p.y-radius),w,radius,C.leaf);
  }
}

function drawCrystal(o){
  const p=screenPos(o.x,o.y),stage=Math.max(0,Math.min(3,3-(o.charges||0))),flip=(hash(o.x,o.y)&1)===1;
  SP.shadow(ctx,p.x,p.y,stage===3?9:20);
  if(stage<3)SP.glow(ctx,p.x,p.y-22,44,.13+.05*Math.sin(elapsed*3+o.x),'rgba(110,235,225,1)');
  const id='ore_crystal_stage_'+stage;
  if(!SP.still(ctx,id,p.x,p.y,{flip,scale:stage===3?.9:1}))spriteCrystal(o.x,o.y,stage===3);
}

function drawFarmPlot(fp){
  // Farm tiles/crop sprites have no verified measurement sheet in the repo;
  // preserve the original procedural renderer instead of calling absent atlas IDs.
  const p=screenPos(fp.x,fp.y);
  const fill=fp.soil==='watered'?'#4a2f1d':fp.soil==='plowed'?'#6e472b':'#8a5d3b';
  const border=fp.soil==='watered'?'#1e3a5f':'#2a1a10';
  poly([[p.x,p.y-13],[p.x+26,p.y],[p.x,p.y+13],[p.x-26,p.y]],fill,border);
  if(fp.stage===1){
    pixel(p.x-2,p.y-4,4,4,'#38bdf8');
  }else if(fp.stage===2){
    pixel(p.x-3,p.y-8,6,8,'#4ade80');
  }else if(fp.stage===3){
    pixel(p.x-4,p.y-12,8,12,'#22c55e');
  }else if(fp.stage===4){
    pixel(p.x-5,p.y-14,10,14,'#f59e0b');
    SP.glow(ctx,p.x,p.y-12,24,0.16+0.06*Math.sin(elapsed*4+fp.id),'rgba(250,204,21,1)');
  }
}

// Player movement animation: V3.1 measured sheet 04 is an 8x8 grid.
// Each row is one direction (down, down_left, left, up_left, up,
// up_right, right, down_right); each row contains eight frames.
// The sheet is drawn at 0.25 scale and uses the measured per-frame foot pivots.
const ONCE_FPS_MIN=10,ONCE_FPS_MAX=24,SPRINT_ANIM_RATE=1.5;
const ACTION_ANIM={tree:{left:'player_chop_left',right:'player_chop_right'},rock:{left:'player_mine_left',right:'player_mine_right'},crystal:{left:'player_mine_left',right:'player_mine_right'},bush:{left:'player_gather_berry',right:'player_gather_berry'}};
const PLAYER_ANIM={idleDown:'player_idle_down',idleUp:'player_idle_up',walkDown:'player_walk_down',walkUp:'player_walk_up',walkSide:'player_walk_side',
  runDown:'player_carry_walk_down',runUp:'player_gather_up',greeting:'player_greeting',gathering:'player_gathering',attack:'player_attack_sword'};
function playerAnim(){
  const fishAnim=PW.fishing&&PW.fishing.system?PW.fishing.system.getAtlasAnim(player):null;
  if(fishAnim)return fishAnim;

  // ATK sword swing (damage is applied at the strike frame by applyAttackHit()).
  if(player.attackAnim){
    return {id:PLAYER_ANIM.attack,once:true,t:player.attackAnim.time,fps:16,scale:0.125,flip:player.attackAnim.flip||false};
  }

  const a=player.action,PA=PLAYER_ANIM;
  const isLeft=(player.face==='left'||(player.face!=='right'&&player.sideDir==='left'));
  const o={flip:false};
  let id;

  if(player.dialogue){
    id=PA.greeting;
    o.scale=0.25; // player_greeting aliases the measured sheet_01 idle row
    o.flip=isLeft;
  }else if(a){
    const actKey=a.anim;
    id=(actKey&&AS.anim(actKey))?actKey:PA.gathering;
    if(id===actKey){
      o.once=true;o.t=a.time;o.fps=AS.anim(id).e.fps||Math.max(ONCE_FPS_MIN,Math.min(ONCE_FPS_MAX,AS.anim(id).e.n/Math.max(.05,a.total)));
      o.scale=64/AS.anim(id).e.fw;o.flip=!!a.flip;
    }else{
      // The fallback alias is the measured 704px gather pose; preserve the same 48–50px body scale.
      o.scale=AS.anim(id)?64/AS.anim(id).e.fw:0.090909;
      o.flip=isLeft;
    }
  }else{
    // V3.1 measured sheet 04: eight rows, one direction per row,
    // eight frames per row. dir8 values are assigned by the movement
    // vector map below and match the atlas IDs exactly.
    const validDirs=['down','down_left','left','up_left','up','up_right','right','down_right'];
    const dir=validDirs.includes(player.dir8)?player.dir8:'down';
    id=(player.walk<=0?'player_idle_':'player_walk_')+dir;
    o.scale=0.25;
  }
  o.id=id;
  return o;
}

function drawPlayer(){
  const p=screenPos(player.x,player.y),pa=playerAnim(),id=pa.id;
  SP.shadow(ctx,p.x,p.y,15);
  if(id!==player.animId){player.animId=id;player.animT0=elapsed;}
  const t=pa.idle?0:(pa.clock==='elapsed'?pa.t:(pa.once?pa.t:(player.wphase||0)));
  if(!SP.anim(ctx,id,t,p.x,p.y,{flip:pa.flip,fps:pa.fps,scale:pa.scale})){
    const sh=SHIRTS[game.profile.shirt]||SHIRTS[0];
    character(player.x,player.y,player.face,player.walk>0,sh.main,sh.dark);
  }
}

function drawNpc(){
  const p=screenPos(npc.x,npc.y);SP.shadow(ctx,p.x,p.y,15);
  const dir=npc.face||'down';
  let key,t=elapsed;
  if(npc.talking)key='moss_talk_'+dir;
  else if(npc.walk>0)key='moss_walk_'+dir;
  else key='moss_idle_'+dir;
  if(!SP.anim(ctx,key,t,p.x,p.y))character(npc.x,npc.y,dir,false,C.wood,C.woodDark);
  ctx.font='bold 9px ui-monospace,monospace';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle=C.outline;
  ctx.strokeText(npc.name,Math.round(p.x),Math.round(p.y)-66);ctx.fillStyle='#a7f3d0';ctx.fillText(npc.name,Math.round(p.x),Math.round(p.y)-66);ctx.textAlign='left';
}

function drawAngler(){
  const p=screenPos(anglerNpc.x,anglerNpc.y);SP.shadow(ctx,p.x,p.y,15);
  const key=anglerNpc.talking?'npc_angler_finn_talk':(anglerNpc.walk>0?'npc_angler_finn_walk':'npc_angler_finn_idle');
  if(!SP.anim(ctx,key,anglerNpc.talking?elapsed:0,p.x,p.y,{phase:anglerNpc.talking?0.15:0}))
    character(anglerNpc.x,anglerNpc.y,'down',false,'#d97706','#92400e');
  ctx.font='bold 9px ui-monospace,monospace';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle=C.outline;
  ctx.strokeText(anglerNpc.name,Math.round(p.x),Math.round(p.y)-66);ctx.fillStyle='#fdba74';ctx.fillText(anglerNpc.name,Math.round(p.x),Math.round(p.y)-66);ctx.textAlign='left';
}

// 4-Directional Animated Female NPC (npc_female_idle_*, npc_female_walk_*, npc_female_run_*)
function drawFemaleNpc(){
  const p=screenPos(femaleNpc.x,femaleNpc.y);SP.shadow(ctx,p.x,p.y,15);
  const mode=(femaleNpc.talkTimer>0)?'talk':(femaleNpc.walk>0?(femaleNpc.running?'run':'walk'):'idle');
  const dir=femaleNpc.face||'down';
  const animKey=`npc_female_${mode}_${dir}`;
  if(!SP.anim(ctx,animKey,elapsed,p.x,p.y,{phase:0.2}))
    character(femaleNpc.x,femaleNpc.y,dir,femaleNpc.walk>0,'#db2777','#9d174d');
  ctx.font='bold 9px ui-monospace,monospace';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle=C.outline;
  ctx.strokeText(femaleNpc.name,Math.round(p.x),Math.round(p.y)-66);ctx.fillStyle='#f9a8d4';ctx.fillText(femaleNpc.name,Math.round(p.x),Math.round(p.y)-66);ctx.textAlign='left';
}

// 4-Directional Animated Male NPC (npc_male_idle_*, npc_male_walk_*, npc_male_run_*)
function drawMaleNpc(){
  const p=screenPos(maleNpc.x,maleNpc.y);SP.shadow(ctx,p.x,p.y,15);
  const mode=(maleNpc.talkTimer>0)?'talk':(maleNpc.walk>0?(maleNpc.running?'run':'walk'):'idle');
  const dir=maleNpc.face||'down';
  const animKey=`npc_male_${mode}_${dir}`;
  if(!SP.anim(ctx,animKey,elapsed,p.x,p.y,{phase:0.7}))
    character(maleNpc.x,maleNpc.y,dir,maleNpc.walk>0,'#d97706','#92400e');
  ctx.font='bold 9px ui-monospace,monospace';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle=C.outline;
  ctx.strokeText(maleNpc.name,Math.round(p.x),Math.round(p.y)-68);ctx.fillStyle='#fde68a';ctx.fillText(maleNpc.name,Math.round(p.x),Math.round(p.y)-68);ctx.textAlign='left';
}

function drawHpBar(p,t,yOff){
  if(!(t.hpShowT>0)||t.maxHp==null)return;
  const w=26,h=4,x=Math.round(p.x-w/2),y=Math.round(p.y-yOff);
  ctx.globalAlpha=Math.min(1,t.hpShowT);
  ctx.fillStyle=C.outline;ctx.fillRect(x-1,y-1,w+2,h+2);
  ctx.fillStyle='#3b1d1d';ctx.fillRect(x,y,w,h);
  ctx.fillStyle=t.hp/t.maxHp>.5?'#4ade80':t.hp/t.maxHp>.25?'#facc15':'#ef4444';
  ctx.fillRect(x,y,Math.max(0,Math.round(w*t.hp/t.maxHp)),h);
  ctx.globalAlpha=1;
}
function hitFlash(p,t,yOff){if(t.hitT>0)SP.glow(ctx,p.x,p.y-yOff,22,Math.min(.85,t.hitT/.24),'rgba(255,255,255,1)');}
function drawDeer(d){
  if(d.dead)return;
  const p=screenPos(d.x,d.y);SP.shadow(ctx,p.x,p.y,18);
  SP.anim(ctx,'animal_deer_'+(d.state==='run'?'run':d.state==='walk'?'walk':d.state==='look'?'look':'idle'),d.state==='idle'?0:elapsed,p.x,p.y,{phase:d.id*1.7,flip:d.flip,scale:.28});
  hitFlash(p,d,22);drawHpBar(p,d,58);
}

function drawAnimal(a){
  if(a.dead)return;
  const p=screenPos(a.x,a.y),fish=a.species.startsWith('fish_')||a.species.startsWith('aquatic_');
  const id=a.species==='boar'?(a.state==='attack'?'animal_boar_attack':a.state==='charge'?'animal_boar_charge':a.state==='walk'?'animal_boar_walk':'animal_boar_idle'):
    fish?`animal_${a.species}_swim`:`animal_${a.species}_${['idle','look','walk','run','settle'].includes(a.state)?a.state:'idle'}`;
  const radius=fish?10:a.species==='boar'?24:a.species==='deer'?18:a.species==='fox'?10:a.species==='rabbit'?8:8;
  SP.shadow(ctx,p.x,p.y,radius,fish?.10:.22);
  const scale=fish?.22:a.species==='boar'?.42:a.species==='rabbit'?.26:a.species==='fox'?.30:a.species==='chicken'?.32:.28;
  const animTime=a.state==='attack'?Math.max(0,.42-a.attackT):elapsed;
  if(!SP.anim(ctx,id,animTime,p.x,p.y,{phase:a.id*.73,flip:!!a.flip,scale}))return;
  if(a.hostile&&a.state==='charge')SP.glow(ctx,p.x,p.y-18,18,.08,'rgba(248,90,60,1)');
  if(!fish){hitFlash(p,a,16);drawHpBar(p,a,a.species==='boar'?50:a.species==='fox'?36:30);}
}

// Campfire: every crop is a measured frame of fire_and_flame_effects_sheet. Draw order (z-sort, back to front):
// ground glow -> stone ring -> glowing coals -> logs -> big flame -> main flame loop -> flame tongues -> smoke puffs -> sparks -> bloom.
const FLAME_LOOP=['vfx_fire_008','vfx_fire_010','vfx_fire_011','vfx_fire_012','vfx_fire_014','vfx_fire_015','vfx_fire_017','vfx_fire_018'];
const FLAME_BIG=['vfx_fire_024','vfx_fire_025','vfx_fire_026','vfx_fire_028','vfx_fire_029'];
const FLAME_SMALL=['vfx_fire_021','vfx_fire_022','vfx_fire_020'];
const SMOKE_PUFFS=['vfx_fire_044','vfx_fire_046','vfx_fire_039','vfx_fire_040','vfx_fire_048','vfx_fire_049'];
const SPARKS=['vfx_fire_054','vfx_fire_055','vfx_fire_056'];
function fireStill(id,x,y,px,o){ // px = display pixels per source pixel (consistent scale across crops with different atlas scales)
  const st=AS.still(id);if(!st)return false;
  return SP.still(ctx,id,x,y,Object.assign({scale:px*(st.e.scale||1)},o||{}));
}
function drawCampfire(x,y){
  const t=elapsed,flick=.5+.5*Math.sin(t*9.3)*Math.sin(t*5.1+1.3);
  SP.glow(ctx,x,y-4,70,.12+.05*flick,'rgba(255,140,50,1)');
  SP.shadow(ctx,x,y+4,26,.2);
  fireStill('vfx_fire_003',x,y+4,.44);
  fireStill('vfx_fire_001',x,y+4,.44,{alpha:.55+.35*flick});
  fireStill('vfx_fire_004',x,y+1,.42);
  const f=Math.floor(t*11);
  fireStill(FLAME_BIG[Math.floor(t*7)%FLAME_BIG.length],x,y-3,.4,{alpha:.78});
  fireStill(FLAME_LOOP[f%FLAME_LOOP.length],x+Math.sin(t*6)*.8,y-2,.52);
  fireStill(FLAME_SMALL[Math.floor(t*14)%FLAME_SMALL.length],x-6+Math.sin(t*8)*1.5,y,.42,{alpha:.9});
  fireStill(FLAME_SMALL[Math.floor(t*12+1)%FLAME_SMALL.length],x+7+Math.sin(t*7+2)*1.5,y+1,.38,{alpha:.9});
  for(let i=0;i<4;i++){
    const life=(t*.32+i*.25)%1,id=SMOKE_PUFFS[(i*2+Math.floor(t*.32+i*.25))%SMOKE_PUFFS.length];
    fireStill(id,x+Math.sin(t*1.1+i*1.7)*5+life*4,y-34-life*38,.5+life*.5,{alpha:.5*(1-life)*(life<.12?life/.12:1)});
  }
  for(let i=0;i<5;i++){
    const life=(t*.7+i*.2)%1;
    fireStill(SPARKS[i%SPARKS.length],x+Math.sin(t*2.3+i*2.1)*9,y-22-life*34,.7,{alpha:(1-life)*.95});
  }
  SP.glow(ctx,x,y-16,40,.2+.06*flick,'rgba(255,170,70,1)');
}

function drawMeasuredFence(o){
  const entry=PW.construction.entry(o.fenceId),frame=PW.construction.frame(o.fenceId);
  if(!entry||!frame)return;
  const scale=entry.scale*BUILDING_SCALE/2;
  const anchor=entry.anchor,k=o.kind==='fenceGate'&&o.orientation==='backslash'
    ?entry.shear_backslash:entry.shear;
  const vertex=(i,j)=>({x:(i-j)*32,y:(i+j-1)*16});
  const v=o.kind==='fenceGate'||o.orientation==='slash'?vertex(o.i,o.j):vertex(o.i+2,o.j);
  const x=W/2+v.x-cam.x,y=H/2+v.y-cam.y+12;
  ctx.save();
  if(o.kind==='fenceGate'||o.orientation==='slash'){
    ctx.transform(scale,scale*k,0,scale,x-scale*anchor[0],y-scale*(anchor[1]+k*anchor[0]));
  }else{
    ctx.transform(-scale,scale*k,0,scale,x+scale*anchor[0],y-scale*(anchor[1]+k*anchor[0]));
  }
  const e=frame.e;
  ctx.drawImage(frame.im,e.sx||0,e.sy||0,e.sw||e.w,e.sh||e.h,0,0,entry.w,entry.h);
  ctx.restore();
}

// Campfire Animation (campfire) + Fence Set (fence_set) + Structures
function drawStruct(s){
  if(s.kind==='fenceSegment'||s.kind==='fenceGate'){drawMeasuredFence(s);return;}
  if(s.kind==='building'){
    const meta=PW.construction.entry(s.buildingId),{col,row}=s.frontCell;
    const vx=(col-row)*32,vy=(col+row+1)*16;
    const p={x:W/2+vx-cam.x,y:H/2+vy-cam.y+12-WM.elevAt(col,row)*ELEV_PX};
    const scale=BUILDING_SCALE;
    PW.construction.draw(ctx,s.buildingId,p.x-meta.anchor[0]*scale,p.y-meta.anchor[1]*scale,
      meta.w*scale,meta.h*scale);
    return;
  }
  const p=screenPos(s.x,s.y);
  if(s.kind==='world_tree'||s.kind==='ancient'){
    const key=s.kind==='world_tree'?'world_tree_awake':'world_tree_idle';
    SP.shadow(ctx,p.x,p.y,s.kind==='world_tree'?66:42,.24);
    if(SP.anim(ctx,key,elapsed,p.x,p.y,{phase:ph(s.x,s.y,2.5),scale:s.kind==='world_tree'?1.25:1.0}))return;
  }
  if(s.kind==='campfire'){drawCampfire(p.x,p.y);return;}
  if(s.kind==='fence'){SP.still(ctx,'fence',p.x,p.y+4,{flip:!!s.flip,scale:s.scale||1});return;}
  if(s.shadow)SP.shadow(ctx,p.x,p.y+2,s.shadow,.22);
  if(s.animSheet&&SP.anim(ctx,s.animSheet,0,p.x,p.y,{cell:s.cell||0,flip:s.flip,scale:s.scale||1}))return;
  SP.still(ctx,s.still,p.x,p.y,{flip:s.flip,scale:s.scale||1});
}

let vig=null,vigKey='';
function vignette(){
  const k=W+'x'+H;
  if(vigKey!==k){
    vigKey=k;
    const g=ctx.createRadialGradient(W/2,H/2,Math.min(W,H)*.38,W/2,H/2,Math.hypot(W,H)*.56);
    g.addColorStop(0,'rgba(8,14,20,0)');g.addColorStop(1,'rgba(8,14,20,.42)');
    vig=g;
  }
  ctx.fillStyle=vig;ctx.fillRect(0,0,W,H);
}
const onScreen=(x,y)=>{const p=screenPos(x,y);return p.x>-260&&p.x<W+260&&p.y>-90&&p.y<H+380;};

// 5. FISHING SYSTEM BRIDGE
const FISH_TABLE=(PW.fishing&&PW.fishing.FISH_TABLE)||[];
const fishSys=PW.fishing&&PW.fishing.system;

function hasRod(){
  return (player.inventory.fishing_rod||0)>0||player.hotbar.includes('fishing_rod');
}
function facingWaterSpot(){return fishSys?fishSys.getActiveSpot(player):null;}
function castFishing(){return fishSys?fishSys.cast(player,hasRod()):false;}
function reelFishing(){if(fishSys)fishSys.pullAction();}
function cancelFishing(msg){if(fishSys)fishSys.cancel(msg);}
function updateFishing(dt){if(fishSys)fishSys.update(dt,player);}
function drawFishing(){
  if(!fishSys)return;
  fishSys.drawPreviewReticle(ctx,player,hasRod(),elapsed);
  fishSys.drawWorldLineAndBobber(ctx,player,elapsed);
}

// 6. MINIMAP & MAIN DRAW LOOP
let minimapTimer=0,minimapZoom=2.2;
function drawDungeonMinimap(mm){
  if(!mm||!PW.dungeon.DungeonManager)return;
  const mc=mm.getContext('2d'),size=PW.dungeon.DungeonManager.layout?.size||1;
  mc.clearRect(0,0,mm.width,mm.height);
  mc.save();
  mc.translate(mm.width/2-player.x/size*mm.width*minimapZoom,mm.height/2-player.y/size*mm.height*minimapZoom);
  mc.scale(minimapZoom,minimapZoom);
  PW.dungeon.DungeonManager.drawMinimap(mc,mm.width,mm.height,player);
  mc.restore();
}
function drawMinimap(force=false){
  if(!force&&minimapTimer>0)return;
  minimapTimer=0.08;
  const mm=$('minimap');
  if(!mm||!WM.minimapCache)return;
  const mc=mm.getContext('2d');
  mc.setTransform(1,0,0,1,0,0);
  mc.clearRect(0,0,mm.width,mm.height);
  mc.save();
  const px=Math.max(0,Math.min(MAP,player.x)),py=Math.max(0,Math.min(MAP,player.y));
  mc.translate(mm.width/2-px*minimapZoom,mm.height/2-py*minimapZoom);
  mc.scale(minimapZoom,minimapZoom);
  mc.drawImage(WM.minimapCache,0,0);

  mc.fillStyle='#fbbf24';mc.fillRect(48,11,5,5);
  mc.fillStyle='#22c55e';mc.fillRect(Math.round(npc.x)-1,Math.round(npc.y)-1,3,3);
  mc.fillStyle='#38bdf8';mc.fillRect(Math.round(anglerNpc.x)-1,Math.round(anglerNpc.y)-1,3,3);
  mc.fillStyle='#f472b6';mc.fillRect(Math.round(femaleNpc.x)-1,Math.round(femaleNpc.y)-1,3,3);
  mc.fillStyle='#f59e0b';mc.fillRect(Math.round(maleNpc.x)-1,Math.round(maleNpc.y)-1,3,3);

  if(PW.dungeon&&PW.dungeon.GateManager)PW.dungeon.GateManager.drawMinimap(mc);
  if(PW.bots)PW.bots.drawMinimap(mc);

  const tx=Math.round(player.x),ty=Math.round(player.y);
  mc.fillStyle='#ffffff';mc.fillRect(tx-2,ty-2,5,5);
  mc.fillStyle='#ef4444';mc.fillRect(tx-1,ty-1,3,3);
  mc.restore();
}

const renderQueue=[];
function depthBounds(item){
  const o=item.o;
  if(item.t===2&&o.kind==='building')return o.footprint;
  if(item.t===2&&(o.kind==='fenceSegment'||o.kind==='fenceGate'))return o.depthBounds;
  const x=Math.floor(o.x),y=Math.floor(o.y);
  return{minCol:x-.5,maxCol:x+.5,minRow:y-.5,maxRow:y+.5};
}
function behind(a,b){
  const A=depthBounds(a),B=depthBounds(b);
  return A.maxCol<B.minCol||A.maxRow<B.minRow;
}
function sortRenderQueue(){
  const count=renderQueue.length,edges=Array.from({length:count},()=>[]),incoming=new Uint32Array(count);
  for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
    const ij=behind(renderQueue[i],renderQueue[j]),ji=behind(renderQueue[j],renderQueue[i]);
    if(ij&&!ji){edges[i].push(j);incoming[j]++;}
    else if(ji&&!ij){edges[j].push(i);incoming[i]++;}
  }
  const ready=[];
  for(let i=0;i<count;i++)if(incoming[i]===0)ready.push(i);
  const ordered=[];
  while(ready.length){
    ready.sort((a,b)=>renderQueue[a].d-renderQueue[b].d||a-b);
    const i=ready.shift();
    ordered.push(renderQueue[i]);
    for(const j of edges[i])if(--incoming[j]===0)ready.push(j);
  }
  if(ordered.length<count){
    const included=new Set(ordered);
    const remainder=renderQueue.filter(item=>!included.has(item)).sort((a,b)=>a.d-b.d);
    ordered.push(...remainder);
  }
  renderQueue.length=0;
  renderQueue.push(...ordered);
}
function draw(){
  try{
    if(PW.dungeon&&PW.dungeon.active){
      if(typeof PW.dungeon.render==='function')PW.dungeon.render(ctx,player,elapsed);
      else if(PW.dungeon.DungeonManager)PW.dungeon.DungeonManager.render(ctx,player,elapsed);
      if(minimapTimer<=0){
        minimapTimer=0.08;
        const mm=$('minimap');
        drawDungeonMinimap(mm);
      }
      return;
    }
    ctx.clearRect(0,0,W,H);ctx.fillStyle='#18232b';ctx.fillRect(0,0,W,H);
    if(AS.ready)drawGround();
    else{
      const b=getVisibleBounds(2);
      for(let y=b.y0;y<=b.y1;y++){
        for(let x=b.x0;x<=b.x1;x++){
          const t=WM.tileGrid[y*MAP+x];
          if(!t||t.type==='water')continue;
          const p=screenPos(t.x,t.y);
          tile(t,ctx,Math.round(p.x),Math.round(p.y));
        }
      }
    }

    drawWater();
    if(fishSys&&fishSys.shadows)fishSys.shadows.drawAll(ctx,elapsed);
    drawBridges();
    for(let i=0;i<WM.farmPlots.length;i++){
      const fp=WM.farmPlots[i];
      if(onScreen(fp.x,fp.y))drawFarmPlot(fp);
    }

    renderQueue.length=0;
    for(let i=0;i<WM.decor.length;i++){const o=WM.decor[i];if(onScreen(o.x,o.y))renderQueue.push({d:o.x+o.y,t:0,o});}
    for(let i=0;i<WM.resources.length;i++){const o=WM.resources[i];if(onScreen(o.x,o.y))renderQueue.push({d:o.x+o.y,t:1,o});}
    for(let i=0;i<WM.structs.length;i++){const s=WM.structs[i];if(onScreen(s.x,s.y))renderQueue.push({d:s.x+s.y+(s.bias||0),t:2,o:s});}
    const wallSides=[
      {dx:1,dy:0,edge:[[32,0],[0,16]],shade:'#66513d'},
      {dx:0,dy:1,edge:[[0,16],[-32,0]],shade:'#806044'}
    ];
    const b=getVisibleBounds(2);
    for(let y=b.y0;y<=b.y1;y++)for(let x=b.x0;x<=b.x1;x++){
      for(const side of wallSides){
        const wall=elevationWallItem(x,y,side);
        if(wall)renderQueue.push({d:x+y+(side.dx+side.dy)*.5+.01,t:12,o:{...wall,side}});
      }
    }
    for(let i=0;i<WM.deer.length;i++){const d=WM.deer[i];if(onScreen(d.x,d.y))renderQueue.push({d:d.x+d.y,t:3,o:d,animalType:'deer'});}
    for(let i=0;i<WM.animals.length;i++){const a=WM.animals[i];if(onScreen(a.x,a.y))renderQueue.push({d:a.x+a.y,t:3,o:a,animalType:'fauna'});}
    if(PW.bots){
      const bots=PW.bots.bots;
      for(let i=0;i<bots.length;i++){const b=bots[i];if(onScreen(b.x,b.y))renderQueue.push({d:b.x+b.y,t:6,o:b});}
    }
    if(PW.dungeon&&PW.dungeon.GateManager){
      const gates=PW.dungeon.GateManager.gates;
      for(let i=0;i<gates.length;i++){const g=gates[i];if(onScreen(g.x,g.y))renderQueue.push({d:g.x+g.y,t:8,o:g});}
    }
    for(let i=0;i<BRIDGES.length;i++){
      const br=BRIDGES[i];if(!onScreen(br.x,br.y))continue;
      if(BRIDGE_ASSETS.completeDecks.includes(br.deckSprite))continue;
      const pts=railPoints(br),wid=(br.dir==='ns'?br.hw:br.hh)*.9;
      for(let k=0;k<pts.length-1;k++){
        const mid=(pts[k]+pts[k+1])/2;
        renderQueue.push({d:br.x+br.y+mid+wid+.01,t:11,o:{b:br,a0:pts[k],a1:pts[k+1]}});
      }
    }
    renderQueue.push({d:npc.x+npc.y,t:4,o:npc});
    renderQueue.push({d:anglerNpc.x+anglerNpc.y,t:7,o:anglerNpc});
    renderQueue.push({d:femaleNpc.x+femaleNpc.y,t:9,o:femaleNpc});
    renderQueue.push({d:maleNpc.x+maleNpc.y,t:10,o:maleNpc});
    renderQueue.push({d:player.x+player.y,t:5,o:player});
    sortRenderQueue();

    for(let i=0;i<renderQueue.length;i++){
      const item=renderQueue[i],o=item.o;
      switch(item.t){
        case 0:if(o.kind==='flora')drawFlora(o);else drawTree(o.x,o.y,false,(hash(o.y,o.x)&1)===1,o.variant);break;
        case 1:
          if(o.kind==='tree')drawTree(o.x,o.y,o.charges===0,(hash(o.y,o.x)&1)===1,o.variant);
          else if(o.kind==='rock')drawRock(o);
          else if(o.kind==='crystal')drawCrystal(o);
          else drawBush(o);
          break;
        case 2:drawStruct(o);break;
        case 3:if(item.animalType==='fauna')drawAnimal(o);else drawDeer(o);break;
        case 4:drawNpc();break;
        case 5:drawPlayer();break;
        case 6:PW.bots.drawBot(ctx,o);break;
        case 7:drawAngler();break;
        case 8:PW.dungeon.GateManager.drawGate(ctx,o,elapsed);break;
        case 9:drawFemaleNpc();break;
        case 10:drawMaleNpc();break;
        case 11:drawBridgeNearRail(o);break;
        case 12:drawElevationWall(o);break;
      }
    }

    drawFishing();

    for(const s of WM.structs)if(s.kind==='campfire'&&onScreen(s.x,s.y)){const p=screenPos(s.x,s.y);SP.glow(ctx,p.x,p.y-12,95,.22+.05*Math.sin(elapsed*9));}
    WM.flies.forEach((f,i)=>{if(onScreen(f.x,f.y)){const p=screenPos(f.x,f.y),pulse=.45+.35*Math.sin(elapsed*3.4+i*1.9);SP.glow(ctx,p.x,p.y-26,5,pulse,'rgba(140,255,190,1)');pixel(p.x-1,p.y-27,2,2,'#caffb2');}});
    for(const f of fx){const p=screenPos(f.x,f.y),k=f.t/.6;SP.still(ctx,'vfx_spark',p.x,p.y-22,{scale:(f.big?.9:.45)+.8*k,alpha:1-k});}
    drawCombatFx();
    vignette();
    if(PW.dungeon&&PW.dungeon.GateManager)PW.dungeon.GateManager.drawRadarIndicator(ctx,player);

    if(game.started){
      const pp=screenPos(player.x,player.y);
      ctx.font='bold 10px ui-monospace,monospace';ctx.textAlign='center';
      ctx.lineWidth=3;ctx.strokeStyle=C.outline;
      ctx.strokeText(game.profile.name,Math.round(pp.x),Math.round(pp.y)-72);
      ctx.fillStyle=C.cream;
      ctx.fillText(game.profile.name,Math.round(pp.x),Math.round(pp.y)-72);
      ctx.textAlign='left';
    }
    drawMinimap();
  }catch(err){
    if(PW.dungeon&&PW.dungeon.ErrorGuard)PW.dungeon.ErrorGuard.record('draw',err);
  }
}

// 7. INPUT, HOTBAR, QUESTS, FARMING & CAMPFIRE CRAFTING
const keys=new Set();let touchVec={x:0,y:0};
addEventListener('keydown',e=>{
  const k=e.key.toLowerCase(),tag=e.target&&e.target.tagName;
  if(k==='escape'){
    if(!e.repeat){
      if(craftOpen)closeCraft();
      else if(bagOpen)toggleBag();
      else if(questOpen)toggleQuestModal();
      else if(botsOpen)toggleBotsModal();
      else if(fishRevOpen)toggleFishReviewModal();
      else toggleMenu();
    }
    return;
  }
  if(tag==='INPUT'||tag==='TEXTAREA'||paused())return;
  if(['arrowup','arrowdown','arrowleft','arrowright',' ','tab'].includes(k))e.preventDefault();
  keys.add(k);
  if(!e.repeat){
    if(k>='1'&&k<='8')selectSlot(parseInt(k,10)-1);
    if(k==='e'||k===' ')interact();
    if(k==='k')triggerPlayerAttack();
    if(k==='r'&&fishSys&&fishSys.state==='IDLE')fishSys.cycleSpot(player);
    if(k==='i'||k==='tab')toggleBag();
    if(k==='q')toggleQuestModal();
    if(k==='b')toggleBotsModal();
    if(k==='f')useSelectedHotbar();
  }
});
addEventListener('keyup',e=>keys.delete(e.key.toLowerCase()));

function moveInput(){
  let x=(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);
  let y=(keys.has('s')||keys.has('arrowdown')?1:0)-(keys.has('w')||keys.has('arrowup')?1:0);
  if(!x&&!y){x=touchVec.x;y=touchVec.y;}
  let l=Math.hypot(x,y);if(l>1){x/=l;y/=l;}
  return{x,y};
}

function nearestFarmPlot(){
  let best=null,d=Infinity;
  for(const fp of WM.farmPlots){
    const dd=distIso(player,fp);
    if(dd<(fp.reach||34)&&dd<d){best=fp;d=dd;}
  }
  return best;
}

function nearest(){
  const list=[npc,anglerNpc,femaleNpc,maleNpc,...WM.structs.filter(s=>s.prompt)];
  const gx=Math.floor(player.x),gy=Math.floor(player.y);
  if(gx>=0&&gy>=0&&gx<MAP&&gy<MAP&&WM.resGrid){
    const nearby=WM.resGrid[gy*MAP+gx];
    for(let i=0;i<nearby.length;i++)if(nearby[i].charges>0)list.push(nearby[i]);
  }
  let best=null,d=Infinity;
  for(const o of list){
    const dd=distIso(player,o);
    if(dd<(o.reach||38)&&dd<d){best=o;d=dd;}
  }
  return best;
}

function farmPrompt(fp){
  if(fp.stage===4)return'Harvest Crop';
  if(fp.soil==='empty')return'Till Soil';
  if(fp.soil==='plowed')return'Water Soil';
  if(fp.stage===0)return have('berries')>0?'Plant Berry Seed':'Plant Seed (Need 1 Berry)';
  return`Crop Growing (${Math.min(100,Math.round(((fp.stage-1)*8+fp.grow)/24*100))}%)`;
}

function promptText(){
  if(PW.dungeon&&PW.dungeon.active)return PW.dungeon.DungeonManager.getPrompt(player);
  if(fishSys){
    if(fishSys.state==='BITE')return'HOOK! [E / Space / Tap]';
    if(fishSys.state==='FIGHT')return'PULL IN GREEN ZONE! [E / Space / Tap]';
    if(fishSys.state==='FISHING_IDLE'||fishSys.state==='CAST')return'Waiting for bite…';
  }
  if(PW.dungeon&&PW.dungeon.GateManager){
    const g=PW.dungeon.GateManager.findNearestGate(player.x,player.y,46);
    if(g)return`Enter [${g.difficulty}] Gate`;
  }
  const t=player.target;
  if(t){
    if(t.promptFn)return t.promptFn();
    if(t.prompt)return t.prompt;
    return(t===npc||t===anglerNpc||t===femaleNpc||t===maleNpc)?'Talk':t.kind==='tree'?'Chop tree':t.kind==='rock'?'Mine rock':t.kind==='crystal'?'Mine crystal':'Pick berries';
  }
  const fp=nearestFarmPlot();
  if(fp)return farmPrompt(fp);
  if(facingWaterSpot())return hasRod()?'Cast Fishing Rod [E] · [R] Aim':'Shoreline (Craft Rod at Campfire)';
  return'';
}

const ITEM_OF={tree:'wood',rock:'stone',bush:'berries',crystal:'crystal'};
const VERB={tree:'Chopping tree…',rock:'Mining rock…',bush:'Picking berries…',crystal:'Mining crystal…'};
const SFX_OF={tree:'chop',rock:'mine',bush:'rustle',crystal:'mine'};
const toolMult=k=>k==='tree'?(game.progress.tools.axe?.6:1):(k==='rock'||k==='crystal')?(game.progress.tools.pick?.6:1):1;

function interactFarmPlot(fp,complete=false){
  if(!complete&&(fp.stage===4||fp.soil==='empty')){
    const anim='player_harvest',action=AS.anim(anim);
    player.action={
      target:fp,time:0,total:action?action.e.n/(action.e.fps||10):0.8,
      label:fp.stage===4?'Harvesting crop…':'Tilling soil…',
      tick:-1,anim:action?anim:null,flip:false,farmPlot:true,sound:'rustle'
    };
    return true;
  }
  if(fp.stage===4){
    const qty=game.progress.blessed&&Math.random()<0.3?3:2;
    addItem('farm_crop',qty);
    fp.stage=0;fp.grow=0;fp.soil='plowed';
    AU.sfx('pickup');
    fx.push({x:fp.x,y:fp.y,t:0,big:true});
    toast(`Harvested +${qty} Golden Harvest!`,2400);
    autosave();
    return true;
  }
  if(fp.soil==='empty'){
    fp.soil='plowed';
    AU.sfx('rustle');
    fx.push({x:fp.x,y:fp.y,t:0});
    toast('Tilled soil plot! Water it next.',1800);
    autosave();
    return true;
  }
  if(fp.soil==='plowed'){
    fp.soil='watered';
    AU.sfx('pickup');
    fx.push({x:fp.x,y:fp.y,t:0});
    toast('Watered soil! Ready to plant a Berry Seed.',1800);
    autosave();
    return true;
  }
  if(fp.soil==='watered'&&fp.stage===0){
    if(have('berries')<=0){
      toast('You need 1 Wild Berry to plant a seed!',2200,true);
      AU.sfx('error');
      return true;
    }
    takeItems({berries:1});
    fp.stage=1;fp.grow=0;
    refreshBag();
    AU.sfx('pickup');
    fx.push({x:fp.x,y:fp.y,t:0});
    toast('Planted seeds! Watch them sprout and mature.',2200);
    autosave();
    return true;
  }
  toast('Crop is growing nicely in watered soil!',1600);
  return true;
}

function interact(){
  AU.unlock();
  if(paused())return;
  if(player.dialogue){advanceDialogue();return;}
  if(PW.dungeon&&PW.dungeon.active){
    PW.dungeon.DungeonManager.interact(player);
    return;
  }
  if(fishSys&&fishSys.state!=='IDLE'){reelFishing();return;}
  if(player.action)return;

  if(PW.dungeon&&PW.dungeon.GateManager){
    const g=PW.dungeon.GateManager.findNearestGate(player.x,player.y,46);
    if(g){PW.dungeon.DungeonManager.enterGate(g);return;}
  }

  const t=player.target||nearest();
  if(!t){
    const fp=nearestFarmPlot();
    if(fp){interactFarmPlot(fp);return;}
    if(castFishing())return;
    return;
  }
  if(t===npc){elderTalk();return;}
  if(t===anglerNpc){anglerTalk();return;}
  if(t===femaleNpc){femaleNpcTalk();return;}
  if(t===maleNpc){maleNpcTalk();return;}
  if(t.onUse){t.onUse(t);return;}
  if(t.lines){toast(t.lines[t.idx%t.lines.length],3500);t.idx++;fx.push({x:t.x,y:t.y-1.2,t:0});return;}
  if(t.charges<=0)return;

  const actPair=ACTION_ANIM[t.kind];
  let flip=player.sideDir==='left';
  if(actPair){
    const dx=((t.x-t.y)-(player.x-player.y))*32;
    if(dx<-4){flip=true;player.sideDir='left';player.face='left';}
    else if(dx>4){flip=false;player.sideDir='right';player.face='right';}
  }
  const anim=actPair?(flip?actPair.left:actPair.right):null;
  const validAnim=(anim&&AS.anim(anim))?anim:null;
  player.action={target:t,time:0,total:t.action*toolMult(t.kind),label:VERB[t.kind]||'Working…',tick:-1,anim:validAnim,flip};
}

function completeAction(a){
  const t=a.target;if(t.charges<=0)return;
  t.charges--;
  const item=ITEM_OF[t.kind],qty=game.progress.blessed&&Math.random()<.25?2:1;
  player.inventory[item]=(player.inventory[item]||0)+qty;
  addToHotbarIfSpace(item);
  toast('+'+qty+' '+item+(qty>1?' (blessed)':''));
  if(t.charges===0)t.respawn=RESPAWN[t.kind];
  game.stats.gathered[item]=(game.stats.gathered[item]||0)+qty;
  fx.push({x:t.x,y:t.y,t:0});
  AU.sfx('pickup');game.changed=true;refreshBag();autosave();
}

const domCache={promptShow:false,promptText:'',progShow:false,zone:'',status:''};
function update(dt){
  elapsed+=dt;
  if(minimapTimer>0)minimapTimer-=dt;
  if(player.invuln>0)player.invuln=Math.max(0,player.invuln-dt);
  try{
    if(!paused()){
      game.stats.playSeconds+=dt;
      simulate(dt);
      if(PW.dungeon&&PW.dungeon.active)PW.dungeon.DungeonManager.update(dt,player);
      else WM.update(dt,player,damagePlayer);
      if(PW.bots)PW.bots.update(dt);
      updateFishing(dt);
      for(const f of fx)f.t+=dt;
      fx=fx.filter(f=>f.t<.6);
      for(const f of floaters)f.t+=dt;floaters=floaters.filter(f=>f.t<.9);
      for(const f of slashes)f.t+=dt;slashes=slashes.filter(f=>f.t<.2);
    }else{
      if(domCache.promptShow){$('prompt').style.display='none';domCache.promptShow=false;}
      if(domCache.progShow){$('progressWrap').style.display='none';domCache.progShow=false;}
    }
  }catch(err){
    if(PW.dungeon&&PW.dungeon.ErrorGuard)PW.dungeon.ErrorGuard.record('update',err);
  }
  updateCamera(dt);
  const t0=performance.now();draw();perf.draw+=(performance.now()-t0-perf.draw)*.1;
  frames++;fpsTime+=rawDt;
  if(fpsTime>=.5){
    fps=Math.round(frames/fpsTime);frames=0;fpsTime=0;
    if(!document.hidden&&!paused()&&fps<38&&dpr>1){if(++perf.low>=6){dprCap=Math.max(1,dpr-.5);perf.low=0;perf.drops++;resize();}}else perf.low=0;
    const inDng=PW.dungeon&&PW.dungeon.active;
    const zn=inDng?`Dungeon [${PW.dungeon.DungeonManager.difficulty}]`:WM.getZoneLabel(player.x,player.y);
    if(zn!==domCache.zone){$('zoneName').textContent=zn;domCache.zone=zn;}
    if(botsOpen)renderBotsModal();
  }
  if(fishRevOpen&&fishSys)fishSys.renderReviewBoard($('fishReviewCanvas'),fishRevAnimIdx,elapsed);
  const st=`(${Math.round(player.x)}, ${Math.round(player.y)}) · ${fps} FPS`;
  if(st!==domCache.status){domCache.status=st;const dtEl=$('debugText');if(dtEl)dtEl.textContent=st;}
}

function simulate(dt){
  if(player.atkCd>0)player.atkCd=Math.max(0,player.atkCd-dt);
  if(player.attackAnim){
    player.attackAnim.time+=dt;
    if(!player.attackAnim.hit&&player.attackAnim.time>=player.attackAnim.hitAt){player.attackAnim.hit=true;applyAttackHit();}
    if(player.attackAnim.time>=player.attackAnim.total)player.attackAnim=null;
  }
  if(player.tonic>0){const b=Math.ceil(player.tonic);player.tonic=Math.max(0,player.tonic-dt);if(Math.ceil(player.tonic)!==b)updateQuestHud();if(player.tonic===0)toast('The tonic wears off.');}
  const inDng=PW.dungeon&&PW.dungeon.active;
  let nearWater=false;
  if(!inDng){
    const gx=Math.floor(player.x),gy=Math.floor(player.y);
    if(gx>=0&&gx<MAP){
      if(gy+2<MAP&&WM.waterDepth[(gy+2)*MAP+gx]>0)nearWater=true;
      else if(gy-2>=0&&WM.waterDepth[(gy-2)*MAP+gx]>0)nearWater=true;
    }
  }
  AU.water(nearWater?0.75:0.1);

  if(!player.dialogue){
    const v=moveInput();
    if((Math.abs(v.x)+Math.abs(v.y))>0.05){
      if(player.action)player.action=null;
      if(fishSys&&fishSys.state!=='IDLE')cancelFishing(null);
    }
    if(player.action){
      player.action.time+=dt;
      const k=Math.floor(player.action.time/.5);
      if(k!==player.action.tick){
        player.action.tick=k;
        const sound=player.action.sound||SFX_OF[player.action.target.kind];
        if(sound)AU.sfx(sound);
      }
      if(player.action.time>=player.action.total){
        const a=player.action;player.action=null;
        if(a.farmPlot)interactFarmPlot(a.target,true);else completeAction(a);
      }
    }else if(Math.abs(v.x)+Math.abs(v.y)>0.02){
      player.sprint=!!keys.has('shift');
      const speed=105*(player.sprint?1.6:1)*(player.tonic>0?1.3:1),sx=v.x*speed*dt,sy=v.y*.5*speed*dt;
      let nx=player.x+(sx/32+sy/16)/2,ny=player.y+(sy/16-sx/32)/2;
      const maxCoord=(PW.dungeon&&PW.dungeon.active)?PW.dungeon.DUNGEON_SIZE-1.5:MAP-1.7;
      nx=Math.max(0.7,Math.min(maxCoord,nx));ny=Math.max(0.7,Math.min(maxCoord,ny));
      const isCol=(px,py)=>(PW.dungeon&&PW.dungeon.active)?PW.dungeon.DungeonManager.blockedAt(px,py):WM.blockedAt(px,py);
      const canTraverse=(PW.dungeon&&PW.dungeon.active)?()=>true:(tx,ty)=>WM.canTraverse(player.x,player.y,tx,ty);
      if(isCol(nx,ny)||!canTraverse(nx,ny)){
        if(!isCol(nx,player.y)&&canTraverse(nx,player.y))ny=player.y;
        else if(!isCol(player.x,ny)&&canTraverse(player.x,ny))nx=player.x;
        else{nx=player.x;ny=player.y;}
      }
      player.x=nx;player.y=ny;player.walk+=dt;
      const dx8=Math.sign(v.x),dy8=Math.sign(v.y);
      const dir8Map={'0,1':'down','-1,1':'down_left','-1,0':'left','-1,-1':'up_left','0,-1':'up','1,-1':'up_right','1,0':'right','1,1':'down_right'};
      player.dir8=dir8Map[dx8+','+dy8]||player.dir8||'down';
      if((player.stepT=(player.stepT||0)-dt)<=0){AU.sfx('step');player.stepT=player.sprint?.2:.32;}
      player.wphase=(player.wphase||0)+dt*(player.sprint?SPRINT_ANIM_RATE:1);
      const ax=Math.abs(v.x),ay=Math.abs(v.y),fh=ax>.05?(v.x<0?'left':'right'):null,fv=ay>.05?(v.y<0?'up':'down'):null;
      if(fh)player.sideDir=fh;
      if(fv&&fh){if(player.face===fh&&ax>=ay*.6){}else if(player.face===fv&&ay>=ax*.6){}else player.face=ay>=ax?fv:fh;}
      else if(fv)player.face=fv;else if(fh)player.face=fh;
    }else{
      player.walk=0;player.wphase=0;player.sprint=false;
    }
  }
  player.target=nearest();
  const a=player.action,pt=promptText();
  const showP=Boolean((a||pt)&&!player.dialogue);
  const fullP=a?a.label:((isCoarse?'':'[E] ')+pt);
  if(showP!==domCache.promptShow){$('prompt').style.display=showP?'block':'none';domCache.promptShow=showP;}
  if(showP&&fullP!==domCache.promptText){$('prompt').textContent=fullP;domCache.promptText=fullP;}

  const showProg=Boolean(a);
  if(showProg!==domCache.progShow){$('progressWrap').style.display=showProg?'block':'none';domCache.progShow=showProg;}
  if(showProg)$('progress').style.width=Math.min(100,a.time/a.total*100)+'%';
}

// 8. HOTBAR, BAG & QUEST SYSTEM
const ITEM_META={
  wood:{name:'Oak Log',rarity:'common',icon:'vfx_fire_004'},
  stone:{name:'Stone',rarity:'common',icon:'rock_boulder'},
  berries:{name:'Wild Berries',rarity:'common',icon:'item_berries',edible:true,buff:20,heal:12},
  farm_crop:{name:'Golden Harvest',rarity:'rare',emoji:'🌾',edible:true,buff:35,heal:38},
  crystal:{name:'Crystal',rarity:'rare',icon:'crystal_ore'},
  crystal_pick:{name:'Crystal Pickaxe',rarity:'rare',emoji:'⛏️'},
  lantern:{name:'Crystal Lantern',rarity:'rare',emoji:'🏮'},
  dungeon_core:{name:'Dungeon Core',rarity:'legendary',emoji:'🔮'},
  ancient_coin:{name:'Ancient Coin',rarity:'rare',emoji:'🪙'},
  fishing_rod:{name:'Fishing Rod',rarity:'rare',emoji:'🎣'},
  fish_minnow:{name:'Silver Minnow',rarity:'common',emoji:'🐟',edible:true,buff:15,heal:15},
  fish_carp:{name:'River Carp',rarity:'common',emoji:'🐠',edible:true,buff:20,heal:20},
  fish_perch:{name:'Golden Perch',rarity:'common',emoji:'🐡',edible:true,buff:20,heal:22},
  fish_catfish:{name:'Mud Catfish',rarity:'common',emoji:'🐋',edible:true,buff:25,heal:28},
  fish_trout:{name:'Brook Trout',rarity:'rare',emoji:'🦈',edible:true,buff:35,heal:40},
  fish_eel:{name:'Electric Eel',rarity:'rare',emoji:'🐍',edible:true,buff:40,heal:45},
  fish_koi:{name:'Sunburst Koi',rarity:'rare',emoji:'🎏',edible:true,buff:45,heal:55},
  fish_crystal:{name:'Crystal Pike',rarity:'legendary',emoji:'💎',edible:true,buff:60,heal:75},
  fish_spirit:{name:'Spirit Leviathan',rarity:'legendary',emoji:'🐉',edible:true,buff:90,heal:100}
};

function addToHotbarIfSpace(id){
  if(player.hotbar.includes(id))return;
  const idx=player.hotbar.indexOf(null);
  if(idx!==-1)player.hotbar[idx]=id;
}

function renderHotbar(){
  const hb=$('hotbar');if(!hb)return;
  hb.innerHTML=player.hotbar.map((id,i)=>{
    const meta=id?ITEM_META[id]:null;
    const cnt=id?(player.inventory[id]||0):0;
    const rar=meta?`r-${meta.rarity}`:'';
    let inner='';
    if(meta){
      const u=itemIconUrl(meta.icon);
      inner=u?`<img src="${u}" alt="">`:`<span class="hemoji">${meta.emoji||'📦'}</span>`;
    }
    return `<div class="hslot ${rar} ${player.slot===i?'sel':''}" data-slot="${i}" title="${meta?meta.name:'Empty'}"><span class="hk">${i+1}</span>${inner}${cnt>0?`<span class="hc">${cnt}</span>`:''}</div>`;
  }).join('');
}
$('hotbar').addEventListener('click',e=>{
  const s=e.target.closest('[data-slot]');
  if(s){
    const idx=parseInt(s.dataset.slot,10);
    if(player.slot===idx)useSelectedHotbar();
    else selectSlot(idx);
  }
});

function useSelectedHotbar(){
  const id=player.hotbar[player.slot];
  if(!id)return;
  if(id==='fishing_rod'){
    if(!castFishing())toast('Face a lake or river shoreline to cast your Fishing Rod!',2400);
    return;
  }
  consumeItem(id);
}

function consumeItem(id){
  const meta=ITEM_META[id];
  if(!meta||!meta.edible||(player.inventory[id]||0)<=0)return;
  takeItems({[id]:1});
  player.tonic=Math.max(player.tonic,meta.buff||20);
  const healed=healPlayer(meta.heal||15);
  AU.sfx('tonic');
  toast(`Ate ${meta.name}! +${healed} HP & speed boost (${player.tonic}s)`,2400);
  refreshBag();autosave();
}

function updateHpHud(){
  const fill=$('hpFill'),txt=$('hpText');
  if(fill)fill.style.width=Math.max(0,Math.min(100,(player.hp/player.maxHp)*100))+'%';
  if(txt)txt.textContent=`HP ${Math.ceil(player.hp)}/${player.maxHp}`;
}

function healPlayer(amt){
  const before=player.hp;
  player.hp=Math.min(player.maxHp,player.hp+amt);
  updateHpHud();
  return Math.round(player.hp-before);
}

function damagePlayer(amt,source){
  if(player.invuln>0||player.hp<=0)return;
  player.invuln=0.85;
  player.hp=Math.max(0,player.hp-amt);
  updateHpHud();
  AU.sfx('error');
  toast(`-${amt} HP from ${source}!`,1800,true);
  if(player.hp<=0){
    player.hp=Math.round(player.maxHp*0.5);
    updateHpHud();
    if(PW.dungeon&&PW.dungeon.active)PW.dungeon.DungeonManager.exitDungeon(true);
  }
}

// ---- Combat: ATK swings the sword (animation), then at the strike frame hits the nearest valid target in range + facing cone.
const ATK={cd:.55,range:74,minDot:.1,hitAt:.45};
const DIR8_VEC={down:[0,1],up:[0,-1],left:[-1,0],right:[1,0],down_left:[-1,1],up_left:[-1,-1],up_right:[1,-1],down_right:[1,1]};
function faceScreenVec(){ // unit facing vector in screen px space (vertical axis is squashed 0.5 by the isometric view)
  const d=DIR8_VEC[player.dir8]||DIR8_VEC[player.face]||[0,1];
  const x=d[0],y=d[1]*.5,l=Math.hypot(x,y)||1;
  return{x:x/l,y:y/l};
}
let floaters=[],slashes=[];
function triggerPlayerAttack(){
  if(!game.started||paused()||player.dialogue||player.action||player.hp<=0)return;
  if(fishSys&&fishSys.state!=='IDLE')return;
  if(player.atkCd>0||player.attackAnim)return; // cooldown
  const a=AS.anim('player_attack_sword');
  if(!a){toast('Sword animation is not loaded.',1600,true);return;}
  const total=a.e.n/(a.e.fps||16);
  player.attackAnim={time:0,total,hitAt:total*ATK.hitAt,hit:false,flip:player.face==='left'||player.sideDir==='left'};
  player.atkCd=ATK.cd;
  AU.sfx('chop');
}
function applyAttackHit(){
  const f=faceScreenVec(),dmgBase=getAttackPower();
  const fp=screenPos(player.x,player.y);
  slashes.push({x:player.x,y:player.y,fx:f.x,fy:f.y,t:0});
  if(PW.dungeon&&PW.dungeon.active){
    const DE=PW.dungeon.DungeonEnemy,en=DE&&DE.findNearestEnemy(player.x,player.y,2.1);
    if(en){DE.damageEnemy(en,dmgBase,player.x,player.y);fx.push({x:en.x,y:en.y,t:0,big:true});AU.sfx('mine');}
    return;
  }
  const t=WM.findAttackTarget(player.x,player.y,f.x,f.y,ATK.range,ATK.minDot);
  if(!t)return; // whiff: the swing + slash arc still play
  const dmg=Math.max(1,Math.round(dmgBase*(.9+Math.random()*.2)));
  const name=(t.species||'target').replace(/^./,c=>c.toUpperCase());
  const killed=WM.damageTarget(t,dmg,player.x,player.y);
  fx.push({x:t.x,y:t.y,t:0,big:true});
  floaters.push({x:t.x,y:t.y,txt:'-'+dmg,t:0,kill:killed});
  AU.sfx(killed?'quest':'mine');
  if(killed){game.stats.kills=(game.stats.kills||0)+1;toast(`Defeated ${name}!`,1400);}
}
function drawCombatFx(){
  for(const s of slashes){
    const k=s.t/.2,p=screenPos(s.x,s.y),cx=p.x+s.fx*20,cy=p.y-22+s.fy*20,ang=Math.atan2(s.fy,s.fx);
    ctx.save();ctx.globalAlpha=Math.max(0,1-k);ctx.lineCap='round';
    for(const [r,w,col] of [[24,5,'rgba(255,255,255,.95)'],[20,2.5,'rgba(190,230,255,.9)']]){
      ctx.strokeStyle=col;ctx.lineWidth=w*(1-k*.6);
      ctx.beginPath();ctx.ellipse(cx,cy,r,r*.7,0,ang-1.05+k*.9,ang+.2+k*.9);ctx.stroke();
    }
    ctx.restore();
  }
  ctx.font='bold 13px ui-monospace,monospace';ctx.textAlign='center';
  for(const f of floaters){
    const k=f.t/.9,p=screenPos(f.x,f.y);
    ctx.globalAlpha=Math.max(0,1-k*k);
    ctx.lineWidth=3;ctx.strokeStyle=C.outline;ctx.strokeText(f.txt,Math.round(p.x),Math.round(p.y-48-k*26));
    ctx.fillStyle=f.kill?'#fde047':'#fecaca';ctx.fillText(f.txt,Math.round(p.x),Math.round(p.y-48-k*26));
  }
  ctx.globalAlpha=1;ctx.textAlign='left';
}

function getAttackPower(){
  let atk=18;
  if(game.progress.tools.axe)atk+=8;
  if(game.progress.tools.pick)atk+=12;
  if(game.progress.tools.crystal_pick)atk+=24;
  if(game.progress.blessed)atk+=10;
  return atk;
}

function addItem(id,qty=1){
  player.inventory[id]=(player.inventory[id]||0)+qty;
  addToHotbarIfSpace(id);
  game.changed=true;
  refreshBag();
}

let bagOpen=false,questOpen=false,botsOpen=false,fishRevOpen=false,fishRevAnimIdx=0;
function toggleBag(){
  if(!game.started||menuOpen||craftOpen)return;
  AU.sfx('ui');bagOpen=!bagOpen;questOpen=false;botsOpen=false;fishRevOpen=false;$('questModal').hidden=true;$('botsModal').hidden=true;$('fishReviewModal').hidden=true;
  $('inventory').style.display=bagOpen?'block':'none';refreshBag();
}
function toggleQuestModal(){
  if(!game.started||menuOpen||craftOpen)return;
  AU.sfx('ui');questOpen=!questOpen;questCardOpen=false;$('questBtn').classList.remove('on');updateQuestHud();bagOpen=false;botsOpen=false;fishRevOpen=false;$('inventory').style.display='none';$('botsModal').hidden=true;$('fishReviewModal').hidden=true;
  $('questModal').hidden=!questOpen;if(questOpen)renderQuestModal();
}
function toggleBotsModal(){
  if(!game.started||menuOpen||craftOpen)return;
  AU.sfx('ui');botsOpen=!botsOpen;bagOpen=false;questOpen=false;fishRevOpen=false;$('inventory').style.display='none';$('questModal').hidden=true;$('fishReviewModal').hidden=true;
  $('botsModal').hidden=!botsOpen;if(botsOpen)renderBotsModal();
}
function toggleFishReviewModal(){
  if(!game.started||menuOpen||craftOpen)return;
  AU.sfx('ui');fishRevOpen=!fishRevOpen;bagOpen=false;questOpen=false;botsOpen=false;
  $('inventory').style.display='none';$('questModal').hidden=true;$('botsModal').hidden=true;
  $('fishReviewModal').hidden=!fishRevOpen;
  if(fishRevOpen){
    const meta=$('fishReviewMeta');
    if(meta)meta.innerHTML='<b>Native Atlas Sheets:</b> player_idle_staff, player_fish_rod (autoGrid calibrated)<br><b>Shadow Classes (4):</b> Small (11px), Medium (16px), Large (23px), Rare (21px + Cyan Glow)';
    if(fishSys)fishSys.renderReviewBoard($('fishReviewCanvas'),fishRevAnimIdx,elapsed);
  }
}

function renderBotsModal(){
  const list=$('botsList');
  if(!list||!PW.bots)return;
  const compId=PW.bots.companionId;
  list.innerHTML=PW.bots.bots.map(b=>{
    const isComp=compId===b.id;
    const zn=isComp&&(PW.dungeon&&PW.dungeon.active)?'In Dungeon (Ally)':WM.getZoneLabel(b.x,b.y);
    const btn=isComp
      ?`<button type="button" data-dismiss-bot="${b.id}" style="background:#7f1d1d;border-color:#ef4444;padding:3px 7px;font-size:10px">Dismiss</button>`
      :`<button type="button" data-invite-bot="${b.id}" style="background:#14532d;border-color:#22c55e;padding:3px 7px;font-size:10px">Invite to Party</button>`;
    return `<div class="item" style="border-left:3px solid ${b.shirt.badge};flex-direction:column;align-items:flex-start">
      <div style="display:flex;width:100%;justify-content:space-between;align-items:center;font-weight:bold">
        <span style="color:${b.shirt.badge}">${b.name} ${isComp?'⭐':''}</span>
        ${btn}
      </div>
      <div style="font-size:10px;color:#94a3b8;margin-top:2px">Stage Q${b.questStage} · ${zn}</div>
      <div style="font-size:11px;color:#cbd5e1;margin-top:3px">Action: <b>${b.status}</b> · Wood ${b.inv.wood} · Stone ${b.inv.stone} · Crystal ${b.inv.crystal} · Fish ${b.inv.fish}</div>
    </div>`;
  }).join('');
}
$('botsList').addEventListener('click',e=>{
  const inv=e.target.closest('[data-invite-bot]');
  if(inv&&PW.bots){PW.bots.inviteCompanion(parseInt(inv.dataset.inviteBot,10));renderBotsModal();return;}
  const dis=e.target.closest('[data-dismiss-bot]');
  if(dis&&PW.bots){PW.bots.dismissCompanion();renderBotsModal();}
});
function selectSlot(i){player.slot=i;renderHotbar();}

let bagSel=null;
const ITEM_EMOJI={wood:'🪵',stone:'🪨',berries:'🫐',crystal:'💎'};
const iconCache={};
// Crops one atlas still (not the whole sheet) into a small data-URL icon; returns '' when the still is unavailable.
function itemIconUrl(id){
  if(!id)return'';
  if(id in iconCache)return iconCache[id];
  const st=AS.still(id);let url='';
  if(st&&st.im){
    const e=st.e,sx=e.sx||0,sy=e.sy||0,sw=e.sw||e.w||st.im.naturalWidth,sh=e.sh||e.h||st.im.naturalHeight;
    const cv=document.createElement('canvas');cv.width=sw;cv.height=sh;
    const g=cv.getContext('2d');g.imageSmoothingEnabled=false;g.drawImage(st.im,sx,sy,sw,sh,0,0,sw,sh);
    try{url=cv.toDataURL('image/png');}catch(err){url='';}
  }
  if(url||AS.ready)iconCache[id]=url;
  return url;
}
const BAG_MIN_SLOTS=20;
function refreshBag(){
  const entries=Object.entries(player.inventory).filter(([,v])=>v>0);
  if(bagSel&&!(player.inventory[bagSel]>0))bagSel=null;
  const cells=entries.map(([k,v])=>{
    const m=ITEM_META[k]||{name:k,rarity:'common'};
    const u=itemIconUrl(m.icon);
    const vis=u?`<img src="${u}" alt="${m.name}">`:`<span class="iem">${m.emoji||ITEM_EMOJI[k]||'📦'}</span>`;
    return `<button type="button" class="bslot r-${m.rarity||'common'}${bagSel===k?' sel':''}" data-slot="${k}" aria-label="${m.name} x${v}" title="${m.name}">${vis}<span class="bq">${v>1?v:''}</span></button>`;
  });
  const total=Math.max(BAG_MIN_SLOTS,Math.ceil(cells.length/5)*5);
  while(cells.length<total)cells.push('<span class="bslot empty"></span>');
  const tl=[game.progress.tools.axe&&'Stone Axe',game.progress.tools.pick&&'Stone Pickaxe',hasRod()&&'Fishing Rod',game.progress.blessed&&'Shrine Blessing'].filter(Boolean);
  let detail='<span style="color:#94a3b8">Tap an item to see its name</span>';
  if(bagSel){
    const m=ITEM_META[bagSel]||{name:bagSel},n=player.inventory[bagSel]||0;
    detail=`<span class="bd-name">${m.name}</span><span>×${n}</span>${m.edible?`<button type="button" data-eat="${bagSel}">Eat</button>`:''}`;
  }
  if(tl.length)detail+=`<span class="bd-gear">${tl.join(' · ')}</span>`;
  $('items').innerHTML=`<div class="bagGrid">${cells.join('')}</div><div id="bagDetail">${detail}</div>`;
  renderHotbar();
  updateQuestHud();
  if($('craft')&&!$('craft').hidden)renderCraft();
}
$('items').addEventListener('click',e=>{
  const b=e.target.closest('[data-eat]');
  if(b){consumeItem(b.dataset.eat);return;}
  const sl=e.target.closest('[data-slot]');
  if(sl){bagSel=bagSel===sl.dataset.slot?null:sl.dataset.slot;AU.sfx('ui');refreshBag();}
});

let toastTimer;
function toast(s,ms=1800,err=false){
  const e=$('toast');e.textContent=s;e.style.borderColor=err?'#e8806a':'#686e7a';
  e.style.opacity=1;clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.style.opacity=0,ms);
}

let dialogueIndex=0,dlg={lines:[],end:null};
function openDialogue(speaker,lines,end){
  player.dialogue=true;dialogueIndex=0;dlg={lines,end};$('speaker').textContent=speaker;
  const pu=speaker===npc.name&&AS.still('portrait_moss');$('portrait').hidden=!pu;if(pu)$('portrait').src=AS.url('portrait_moss');
  $('line').textContent=lines[0];$('dialogue').style.display='block';AU.sfx('ui');
}
function advanceDialogue(){
  dialogueIndex++;AU.sfx('ui');
  if(dialogueIndex>=dlg.lines.length){
    player.dialogue=false;npc.talking=false;anglerNpc.talking=false;$('dialogue').style.display='none';
    const e=dlg.end;dlg={lines:[],end:null};if(e)e();
  }else $('line').textContent=dlg.lines[dialogueIndex];
}

// ===================== QUESTS, SHRINE & CRAFTING =====================
const Q_NEED={wood:3,berries:2},SHRINE_NEED=2;
const newProgress=()=>({quest:0,tools:{axe:false,pick:false},blessed:false,crafted:0});
const have=k=>player.inventory[k]||0;
const totalFishCount=()=>Object.entries(player.inventory).filter(([k])=>k.startsWith('fish_')).reduce((s,[,v])=>s+v,0);
const rareFishCount=()=>Object.entries(player.inventory).filter(([k])=>{const m=ITEM_META[k];return m&&(m.rarity==='rare'||m.rarity==='legendary');}).reduce((s,[,v])=>s+v,0);

function getActiveQuestInfo(){
  const q=game.progress.quest;
  if(q===0)return{title:"Elder Moss's Welcome",objs:[{label:'Speak with Elder Moss in Village',cur:0,max:1}]};
  if(q===1)return{title:'Forest Supplies',objs:[
    {label:'Oak Logs',cur:Math.min(have('wood'),Q_NEED.wood),max:Q_NEED.wood},
    {label:'Wild Berries',cur:Math.min(have('berries'),Q_NEED.berries),max:Q_NEED.berries}
  ]};
  if(q===2)return{title:'Angler of the Twin Lakes',objs:[
    {label:'Craft Fishing Rod',cur:hasRod()?1:0,max:1},
    {label:'Catch Fish from Lakes',cur:Math.min(Math.max(totalFishCount(),game.stats.fishCaught||0),3),max:3}
  ]};
  if(q===3)return{title:'Awaken the Northern Shrine',objs:[
    {label:'Offer Crystals at Shrine',cur:Math.min(have('crystal'),SHRINE_NEED),max:SHRINE_NEED}
  ]};
  if(q===4)return{title:'Sacred Lake Offering',objs:[
    {label:'Catch Rare/Legendary Fish',cur:Math.min(Math.max(rareFishCount(),game.stats.rareFishCaught||0),1),max:1}
  ]};
  if(q===5)return{title:'Return to Elder Moss',objs:[{label:'Report Shrine Awakening',cur:0,max:1}]};
  return{title:'Master of Pixel World',objs:[{label:'Explore Rift Gates, Farm, Fish & Craft!',cur:1,max:1}]};
}

let questCardOpen=false;
function updateQuestHud(){
  const e=$('quest');if(!e)return;
  if(!game.started||!questCardOpen||questOpen){e.hidden=true;return;}
  e.hidden=false;
  const info=getActiveQuestInfo();
  const rows=info.objs.map(o=>`<div class="q-obj"><span>${o.label}</span><span class="q-cnt ${o.cur>=o.max?'done':''}">${o.cur}/${o.max}</span></div>`).join('');
  const buff=player.tonic>0?`<div class="q-obj" style="color:#4ade80"><span>⚡ Speed Boost</span><span>${Math.ceil(player.tonic)}s</span></div>`:'';
  e.innerHTML=`<div class="q-head"><span>CURRENT QUEST</span><span>Q${game.progress.quest}</span></div><b>${info.title}</b>${rows}${buff}<div class="q-tip">Double-tap Quest for the full list</div>`;
}
function toggleQuestCard(){
  if(!game.started||menuOpen)return;
  AU.sfx('ui');questCardOpen=!questCardOpen;$('questBtn').classList.toggle('on',questCardOpen);updateQuestHud();
}
function openFullQuest(){
  if(!game.started||menuOpen||craftOpen)return;
  questCardOpen=false;$('questBtn').classList.remove('on');updateQuestHud();
  if(!questOpen)toggleQuestModal();
}
// Quest button: single tap -> big current-quest card; double tap -> full quest journal.
let qTapAt=0,qTapTimer=null;
$('questBtn').addEventListener('click',()=>{
  const now=performance.now();
  if(qTapTimer&&now-qTapAt<320){clearTimeout(qTapTimer);qTapTimer=null;openFullQuest();return;}
  qTapAt=now;
  qTapTimer=setTimeout(()=>{qTapTimer=null;toggleQuestCard();},260);
});
$('quest').addEventListener('click',()=>{if(questCardOpen)toggleQuestCard();});

function renderQuestModal(){
  const list=$('questList');if(!list)return;
  const q=game.progress.quest;
  const stages=[
    {id:0,title:"Elder Moss's Welcome",desc:'Speak with Elder Moss near the Central Village plaza.'},
    {id:1,title:'Forest Supplies',desc:'Gather 3 Oak Logs and 2 Wild Berries and return to Elder Moss.'},
    {id:2,title:'Angler of the Twin Lakes',desc:'Craft a Fishing Rod at the campfire (2 Wood + 1 Stone) and catch 3 fish from the East or West lake.'},
    {id:3,title:'Awaken the Northern Shrine',desc:'Cross the South Main Bridge to mine 2 Crystals, then offer them at the Northern Shrine beneath the World Tree.'},
    {id:4,title:'Sacred Lake Offering',desc:'Catch at least 1 Rare or Legendary fish (Brook Trout, Electric Eel, Sunburst Koi, Crystal Pike, or Spirit Leviathan).'},
    {id:5,title:'Return to Elder Moss',desc:'Tell Elder Moss about the awakened World Tree Shrine.'}
  ];
  list.innerHTML=stages.map(s=>{
    const st=q>s.id?'✅ Completed':q===s.id?'🟡 Active':'🔒 Upcoming';
    return `<div class="item" style="flex-direction:column;align-items:flex-start">
      <div style="display:flex;width:100%;justify-content:space-between;font-weight:bold"><span>${s.title}</span><span style="font-size:10px">${st}</span></div>
      <div style="font-size:11px;color:#cbd5e1;margin-top:3px">${s.desc}</div>
    </div>`;
  }).join('');
}

function setQuest(n){game.progress.quest=n;game.changed=true;updateQuestHud();autosave();}
function takeItems(cost){for(const [k,v] of Object.entries(cost)){player.inventory[k]-=v;if(player.inventory[k]<=0)delete player.inventory[k];}}
const hasItems=cost=>Object.entries(cost).every(([k,v])=>have(k)>=v);

function elderTalk(){
  npc.talking=true;
  const q=game.progress.quest,n=npc.name;
  if(q===0)return openDialogue(n,npc.lines,()=>{setQuest(1);toast('New quest: Forest Supplies',3000);AU.sfx('quest');});
  if(q===1){
    if(hasItems(Q_NEED))return openDialogue(n,[
      'Fine oak wood and sweet berries — thank you!',
      'Next, craft a Fishing Rod at the village campfire (2 Wood + 1 Stone) and catch 3 fish from the East or West lakes!',
      'Talk to Angler Finn by the West Lake bridge if you need tips.'
    ],()=>{takeItems(Q_NEED);setQuest(2);refreshBag();toast('Quest updated: Angler of the Twin Lakes',3500);AU.sfx('quest');});
    return openDialogue(n,[`I still need ${Math.max(0,Q_NEED.wood-have('wood'))} wood and ${Math.max(0,Q_NEED.berries-have('berries'))} berries.`,'Chop the oak trees and pick berries around the woods.']);
  }
  if(q===2){
    if(Math.max(totalFishCount(),game.stats.fishCaught||0)>=3){
      return openDialogue(n,[
        'Impressive catch! You have mastered the lakes.',
        'Now cross the South Main Bridge to mine 2 Crystals, then carry them North to the World Tree Shrine!'
      ],()=>{setQuest(3);toast('Quest updated: Awaken the Northern Shrine',3500);AU.sfx('quest');});
    }
    return openDialogue(n,['Craft a Fishing Rod at the campfire and catch 3 fish in the East or West lakes!']);
  }
  if(q===3)return openDialogue(n,['Cross the South Main Bridge for Crystals, then offer 2 at the Northern Shrine beneath the World Tree.']);
  if(q===4){
    if(Math.max(rareFishCount(),game.stats.rareFishCaught||0)>=1){
      return openDialogue(n,[
        'A Rare creature of the deep! The World Tree resonates with your spirit.',
        'You have completed every trial in Pixel World. Explore the Rift Gates, farm plots, and 50x50 dungeons!'
      ],()=>{setQuest(6);AU.sfx('quest');});
    }
    return openDialogue(n,['The Shrine seeks the blessing of a Rare or Legendary fish from the lakes. Keep casting!']);
  }
  if(q===5)return openDialogue(n,['The World Tree Shrine shines across the entire valley! You are a true guardian of Pixel World.'],()=>{setQuest(6);AU.sfx('quest');});
  return openDialogue(n,['The World Tree glows brighter every day. Safe travels, friend!']);
}

function anglerTalk(){
  anglerNpc.talking=true;
  openDialogue(anglerNpc.name,anglerNpc.lines);
}

function femaleNpcTalk(){
  femaleNpc.talkTimer=4.5;
  openDialogue(femaleNpc.name,femaleNpc.lines,()=>{
    if(have('berries')===0){
      addItem('berries',2);
      toast('Villager Clara gifted +2 Wild Berries for planting!',2600);
      AU.sfx('pickup');
    }
  });
}

function maleNpcTalk(){
  maleNpc.talkTimer=4.5;
  openDialogue(maleNpc.name,maleNpc.lines,()=>{
    if(have('wood')===0){
      addItem('wood',2);
      toast('Forester Bram shared +2 Oak Logs!',2400);
      AU.sfx('pickup');
    }
  });
}

function shrinePrompt(){const q=game.progress.quest;return q===3?'Offer 2 crystals':q>=4?'Pray at shrine':'Examine shrine';}
function shrineUse(sh){
  const q=game.progress.quest;
  if(q===3){
    if(have('crystal')>=SHRINE_NEED){
      takeItems({crystal:SHRINE_NEED});
      game.progress.blessed=true;
      setQuest(4);
      refreshBag();
      fx.push({x:sh.x,y:sh.y-1.2,t:0,big:true});
      AU.sfx('shrine');
      toast('Shrine awakened! Blessing unlocked (+25% double harvest). Now catch 1 Rare fish!',4500);
    }else{
      toast(`The Shrine requires ${SHRINE_NEED} crystals (you have ${have('crystal')}).`,3500,true);
      AU.sfx('error');
    }
    return;
  }
  if(q>=4){
    fx.push({x:sh.x,y:sh.y-1.2,t:0});
    AU.sfx('shrine');
    toast('Warm emerald light surrounds you beneath the World Tree.',3000);
    return;
  }
  toast(sh.lines[sh.idx%sh.lines.length],3500);sh.idx++;fx.push({x:sh.x,y:sh.y-1.2,t:0});AU.sfx('shrine');
}

const RECIPES=[
  {id:'fishing_rod',name:'Fishing Rod',desc:'Cast into lakes & rivers to catch 9 fish species',cost:{wood:2,stone:1},once:true,isItem:true},
  {id:'axe',name:'Stone Axe',desc:'Chop trees 40% faster (+8 ATK)',cost:{wood:4,stone:2},once:true},
  {id:'pick',name:'Stone Pickaxe',desc:'Mine rocks & crystals 40% faster (+12 ATK)',cost:{wood:3,stone:4},once:true},
  {id:'crystal_pick',name:'Crystal Pickaxe',desc:'Heavy dungeon weapon & crystal breaker (+24 ATK)',cost:{crystal:3,stone:3},once:true},
  {id:'lantern',name:'Crystal Lantern',desc:'Illuminates dark 50×50 dungeon corridors',cost:{crystal:2,wood:2},once:true,isProgressFlag:'lantern'},
  {id:'tonic',name:'Berry Tonic',desc:'+30% move speed for 60 s & +35 HP',cost:{berries:3},once:false}
];
let craftOpen=false;
const owned=r=>r.once&&(r.isItem?hasRod():r.isProgressFlag?!!game.progress[r.isProgressFlag]:game.progress.tools[r.id]);
const canCraft=r=>!owned(r)&&hasItems(r.cost);

function openCraft(){
  craftOpen=true;keys.clear();touchVec={x:0,y:0};player.walk=0;$('craft').hidden=false;renderCraft();AU.sfx('ui');
}
function closeCraft(){craftOpen=false;$('craft').hidden=true;AU.sfx('ui');}
function renderCraft(){
  $('recipes').innerHTML=RECIPES.map(r=>{
    const cost=Object.entries(r.cost).map(([k,v])=>`<span style="color:${have(k)>=v?'#9fd88a':'#e8806a'}">${k} ${Math.min(have(k),v)}/${v}</span>`).join(' · ');
    return `<div class="recipe"><div><b>${r.name}</b><div class="note">${r.desc}</div><div class="note">${cost}</div></div><button type="button" data-craft="${r.id}" ${canCraft(r)?'':'disabled'}>${owned(r)?'Crafted':'Craft'}</button></div>`;
  }).join('');
}
function craft(id){
  const r=RECIPES.find(x=>x.id===id);if(!r)return false;
  if(!canCraft(r)){toast(owned(r)?'You already have that.':'Not enough materials.',2000,true);AU.sfx('error');return false;}
  takeItems(r.cost);
  if(r.isItem){player.inventory[r.id]=(player.inventory[r.id]||0)+1;addToHotbarIfSpace(r.id);}
  else if(r.isProgressFlag){game.progress[r.isProgressFlag]=true;}
  else if(r.once)game.progress.tools[r.id]=true;
  else{player.tonic=60;healPlayer(35);AU.sfx('tonic');}
  game.progress.crafted++;game.changed=true;
  toast('Crafted: '+r.name,2500);
  if(r.once)AU.sfx('craft');
  refreshBag();renderCraft();autosave();
  return true;
}

$('recipes').addEventListener('click',e=>{const b=e.target.closest('[data-craft]');if(b)craft(b.dataset.craft);});
$('craftClose').addEventListener('click',closeCraft);
$('bagCloseBtn').addEventListener('click',toggleBag);
$('questCloseBtn').addEventListener('click',toggleQuestModal);
function setTools(open){$('toolsMenu').hidden=!open;$('toolsBtn').setAttribute('aria-expanded',open?'true':'false');$('toolsBtn').textContent=open?'🛠 Tools ▴':'🛠 Tools';}
$('toolsBtn').addEventListener('click',()=>setTools($('toolsMenu').hidden));
$('toolsMenu').addEventListener('click',e=>{if(e.target.closest('button'))setTools(false);}); // collapse again once a tool is picked
$('botsBtn').addEventListener('click',toggleBotsModal);
$('botsCloseBtn').addEventListener('click',toggleBotsModal);
$('fishRevBtn').addEventListener('click',toggleFishReviewModal);
$('fishRevCloseBtn').addEventListener('click',toggleFishReviewModal);
$('fishRevAnimBtn').addEventListener('click',()=>{fishRevAnimIdx=(fishRevAnimIdx+1)%4;if(fishSys)fishSys.renderReviewBoard($('fishReviewCanvas'),fishRevAnimIdx,elapsed);});
$('fhTrack').addEventListener('pointerdown',e=>{e.preventDefault();if(fishSys)fishSys.pullAction();});

// 9. MOBILE TOUCH CONTROLS
const isCoarse=matchMedia('(pointer:coarse)').matches;
const stick=$('stick'),knob=$('knob');let stickPointer=null;
function setStick(e){
  const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,max=34,l=Math.hypot(dx,dy),s=l>max?max/l:1;
  touchVec={x:dx*s/max,y:dy*s/max};knob.style.left=`calc(50% + ${dx*s}px)`;knob.style.top=`calc(50% + ${dy*s}px)`;
}
stick.addEventListener('pointerdown',e=>{stickPointer=e.pointerId;stick.setPointerCapture(e.pointerId);setStick(e);});
stick.addEventListener('pointermove',e=>{if(e.pointerId===stickPointer)setStick(e);});
function releaseStick(e){if(e.pointerId===stickPointer){stickPointer=null;touchVec={x:0,y:0};knob.style.left='50%';knob.style.top='50%';}}
stick.addEventListener('pointerup',releaseStick);stick.addEventListener('pointercancel',releaseStick);
// pointerdown + touchstart + click all wired (embedded webviews such as Messenger drop some of them); a click that follows
// a pointer/touch press within 800ms is the same tap and is ignored.
function bindTap(el,fn){
  let lastDown=-1e9;
  const down=e=>{if(e.cancelable)e.preventDefault();const now=performance.now();if(now-lastDown<60)return;lastDown=now;fn(e);};
  el.addEventListener('pointerdown',down);
  el.addEventListener('touchstart',down,{passive:false});
  el.addEventListener('click',e=>{if(performance.now()-lastDown<800)return;fn(e);});
}
bindTap($('act'),interact);
bindTap($('atk'),triggerPlayerAttack);
bindTap($('bag'),toggleBag);
let lastTap=0;
canvas.addEventListener('pointerdown',e=>{if(!isCoarse)return;const now=Date.now();if(now-lastTap<280)interact();lastTap=now;});

// 10. PROFILE, BACKWARD-COMPATIBLE SAVE/LOAD & AUTOSAVE
const SAVE_FORMAT='pixel-world-save',SAVE_VERSION=6,MIN_VERSION=2,AUTOSAVE_KEY='pixelworld.autosave',SETTINGS_KEY='pixelworld.settings';
const ITEM_IDS=['wood','stone','berries','farm_crop','crystal','fishing_rod','crystal_pick','lantern','dungeon_core','ancient_coin',...FISH_TABLE.map(f=>f.id)];
const RESPAWN={tree:30,rock:40,bush:20,crystal:60};
const SHIRTS=[{name:'Blue',main:C.cloth,dark:C.clothDark},{name:'Green',main:C.grass,dark:C.grassDark},{name:'Gray',main:C.stone,dark:C.stoneDark},{name:'Sand',main:C.dirt,dark:C.dirtDark}];
const FACES=['up','down','left','right'];
const NAME_MAX=16,MAX_STACK=999999,MAX_OFFLINE=7*86400,MAX_FILE_BYTES=1e6;
const newStats=()=>({playSeconds:0,gathered:{wood:0,stone:0,berries:0,crystal:0},fishCaught:0,rareFishCaught:0});
const game={started:false,profile:{name:'Traveler',shirt:0},stats:newStats(),progress:newProgress(),fileSavedAt:0,changed:false,storageOk:true,settings:{autosave:true,music:true,sfx:true,volume:.6}};
let menuOpen=false;
const paused=()=>!game.started||menuOpen||craftOpen||bagOpen||questOpen||botsOpen||fishRevOpen;

function checksum(str){
  let h1=0xdeadbeef,h2=0x41c6ce57;
  for(let i=0;i<str.length;i++){const ch=str.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return(4294967296*(2097151&h2)+(h1>>>0)).toString(16).padStart(14,'0');
}
const clampNum=(v,min,max,def)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(min,v)):def;
const clampInt=(v,min,max,def)=>Math.floor(clampNum(v,min,max,def));
const round2=v=>Math.round(v*100)/100;
function cleanName(v){return String(v==null?'':v).replace(/[\u0000-\u001f\u007f<>]/g,'').trim().slice(0,NAME_MAX)||'Traveler';}

function snapshot(){
  const inv={};for(const id of ITEM_IDS)if(player.inventory[id]>0)inv[id]=player.inventory[id];
  return{
    game:'pixel-world',version:SAVE_VERSION,savedAt:Date.now(),
    profile:{name:game.profile.name,shirt:game.profile.shirt},
    player:{x:round2(player.x),y:round2(player.y),face:player.face,hp:Math.round(player.hp),maxHp:player.maxHp},
    inventory:inv,hotbar:player.hotbar,
    stats:{playSeconds:Math.floor(game.stats.playSeconds),gathered:{...game.stats.gathered},fishCaught:game.stats.fishCaught||0,rareFishCaught:game.stats.rareFishCaught||0},
    progress:{quest:game.progress.quest,tools:{...game.progress.tools},blessed:game.progress.blessed,lantern:!!game.progress.lantern,crafted:game.progress.crafted},
    dungeon:PW.dungeon?PW.dungeon.DungeonManager.serialize():null,
    farm:WM.farmPlots.map(fp=>({soil:fp.soil,stage:fp.stage,grow:round2(fp.grow)})),
    world:{seed:SEED,mapSize:MAP,resources:WM.resources.map(r=>({kind:r.kind,charges:r.charges,respawn:round2(Math.max(0,r.respawn))}))}
  };
}
function pack(data){return JSON.stringify({format:SAVE_FORMAT,checksum:checksum(JSON.stringify(data)),data},null,1);}

const fail=error=>({ok:false,error});
function parseSave(text){
  let o;try{o=JSON.parse(text);}catch(e){return fail('Not a valid save file (could not read it as JSON).');}
  if(!o||o.format!==SAVE_FORMAT||typeof o.data!=='object'||o.data===null)return fail('This is not a Pixel World save file.');
  const d=o.data;
  if(d.game!=='pixel-world'||!Number.isInteger(d.version))return fail('This is not a Pixel World save file.');
  if(d.version>SAVE_VERSION)return fail('This save was made by a newer version of the game.');
  if(d.version<MIN_VERSION)return fail('This save is from an old version that is no longer supported.');
  if(o.checksum!==checksum(JSON.stringify(d)))return fail('Save file is damaged or was edited (checksum mismatch).');
  return{ok:true,data:sanitize(d)};
}

function sanitize(d){
  const pr=d.profile||{},p=d.player||{},st=d.stats||{},g=st.gathered||{},w=d.world||{},pg=d.progress||{},tl=pg.tools||{};
  const inventory={};for(const id of ITEM_IDS){const n=clampInt(d.inventory&&d.inventory[id],0,MAX_STACK,0);if(n>0)inventory[id]=n;}
  const gathered={};for(const id of ['wood','stone','berries','crystal'])gathered[id]=clampInt(g[id],0,1e9,0);
  let res=null;
  if(w.seed===SEED&&Array.isArray(w.resources)&&w.resources.length>=1&&w.resources.length<=WM.resources.length){
    res=[];
    for(let i=0;i<w.resources.length;i++){
      const s=w.resources[i],b=WM.resources[i];if(!s||s.kind!==b.kind){res=null;break;}
      const charges=clampInt(s.charges,0,b.max,b.max);let respawn=clampNum(s.respawn,0,RESPAWN[b.kind],0);
      if(charges===0&&respawn<=0)respawn=RESPAWN[b.kind];
      res.push({charges,respawn:charges===0?respawn:0});
    }
  }
  const oldMapSize=Number.isInteger(w.mapSize)&&w.mapSize>=2?w.mapSize:100;
  const isLegacyMap=oldMapSize!==MAP;
  const migrated=isLegacyMap&&typeof migrateLegacyPosition==='function'
    ?migrateLegacyPosition(p.x,p.y,oldMapSize)
    :{x:clampNum(p.x,.7,MAP-1.7,SPAWN.x),y:clampNum(p.y,.7,MAP-1.7,SPAWN.y)};
  const px=clampNum(migrated.x,.7,MAP-1.7,SPAWN.x);
  const py=clampNum(migrated.y,.7,MAP-1.7,SPAWN.y);
  const hb=Array.isArray(d.hotbar)&&d.hotbar.length===8?d.hotbar.map(x=>ITEM_IDS.includes(x)?x:null):['fishing_rod','berries',null,null,null,null,null,null];

  return{
    savedAt:clampNum(d.savedAt,0,Date.now(),Date.now()),
    profile:{name:cleanName(pr.name),shirt:Number.isInteger(pr.shirt)&&pr.shirt>=0&&pr.shirt<SHIRTS.length?pr.shirt:0},
    player:{x:px,y:py,face:FACES.includes(p.face)?p.face:'down',hp:clampInt(p.hp,1,999,100),maxHp:clampInt(p.maxHp,50,999,100)},
    inventory,hotbar:hb,
    stats:{playSeconds:clampInt(st.playSeconds,0,1e9,0),gathered,fishCaught:clampInt(st.fishCaught,0,1e9,0),rareFishCaught:clampInt(st.rareFishCaught,0,1e9,0)},
    resources:res,
    farm:Array.isArray(d.farm)?d.farm:null,
    dungeon:d.dungeon||null,
    progress:{quest:clampInt(pg.quest,0,6,0),tools:{axe:tl.axe===true,pick:tl.pick===true,crystal_pick:tl.crystal_pick===true},blessed:pg.blessed===true,lantern:pg.lantern===true,crafted:clampInt(pg.crafted,0,1e6,0)}
  };
}

function ensureGraphicsReady(){
  resize();
  if(AS&&!AS.ready&&AS.total===0)AS.start();
  groundChunks.clear();
  waterFr=null;
}

function applySave(c){
  ensureGraphicsReady();
  buildWorld();cam.init=false;
  game.profile={...c.profile};
  game.stats={playSeconds:c.stats.playSeconds,gathered:{...c.stats.gathered},fishCaught:c.stats.fishCaught||0,rareFishCaught:c.stats.rareFishCaught||0};
  game.progress={quest:c.progress.quest,tools:{...c.progress.tools},blessed:c.progress.blessed,lantern:!!c.progress.lantern,crafted:c.progress.crafted};
  player.tonic=0;
  player.hp=c.player.hp||100;player.maxHp=c.player.maxHp||100;
  updateHpHud();
  for(const k of Object.keys(player.inventory))delete player.inventory[k];
  Object.assign(player.inventory,c.inventory);
  player.hotbar=[...c.hotbar];
  if(c.resources)c.resources.forEach((s,i)=>{WM.resources[i].charges=s.charges;WM.resources[i].respawn=s.respawn;});
  if(c.farm&&c.farm.length===WM.farmPlots.length){
    c.farm.forEach((sf,i)=>{
      if(sf&&['empty','plowed','watered'].includes(sf.soil)){
        WM.farmPlots[i].soil=sf.soil;
        WM.farmPlots[i].stage=clampInt(sf.stage,0,4,0);
        WM.farmPlots[i].grow=clampNum(sf.grow,0,8,0);
      }
    });
  }
  const away=Math.min(MAX_OFFLINE,Math.max(0,(Date.now()-c.savedAt)/1000));let regrown=0;
  for(const r of WM.resources)if(r.charges===0){r.respawn-=away;if(r.respawn<=0){r.charges=r.max;r.respawn=0;regrown++;}}
  let x=c.player.x,y=c.player.y;
  if(WM.blockedAt(x,y)){
    const safe=WM.safePointNear(x,y);
    x=safe.x;y=safe.y;
  }
  player.x=x;player.y=y;player.face=c.player.face;player.sideDir=c.player.face==='left'?'left':'right';player.walk=0;player.action=null;player.attackAnim=null;player.dialogue=false;player.target=null;
  cancelFishing(null);
  $('dialogue').style.display='none';closeCraft0();bagOpen=false;questOpen=false;botsOpen=false;fishRevOpen=false;
  $('inventory').style.display='none';$('questModal').hidden=true;$('botsModal').hidden=true;$('fishReviewModal').hidden=true;
  game.changed=false;game.started=true;refreshBag();
  if(PW.bots)PW.bots.reset(game.profile.name);
  if(PW.dungeon)PW.dungeon.DungeonManager.restore(c.dungeon);
  drawMinimap(true);
  return{away,regrown};
}

function startNew(name,shirt){
  ensureGraphicsReady();
  buildWorld();cam.init=false;game.profile={name:cleanName(name),shirt};game.stats=newStats();game.progress=newProgress();player.tonic=0;
  player.hp=100;player.maxHp=100;updateHpHud();
  for(const k of Object.keys(player.inventory))delete player.inventory[k];
  player.hotbar=['fishing_rod','berries',null,null,null,null,null,null];
  Object.assign(player,{x:SPAWN.x,y:SPAWN.y,face:'down',sideDir:'right',walk:0,action:null,attackAnim:null,dialogue:false,target:null});
  cancelFishing(null);
  $('dialogue').style.display='none';closeCraft0();bagOpen=false;questOpen=false;botsOpen=false;fishRevOpen=false;
  $('inventory').style.display='none';$('questModal').hidden=true;$('botsModal').hidden=true;$('fishReviewModal').hidden=true;
  game.fileSavedAt=0;game.changed=false;game.started=true;refreshBag();
  if(PW.bots)PW.bots.reset(game.profile.name);
  if(PW.dungeon)PW.dungeon.DungeonManager.resetOverworld(SEED+777);
  drawMinimap(true);autosave();
}

// ---- browser storage ----
function readSettings(){try{const s=JSON.parse(localStorage.getItem(SETTINGS_KEY));if(s){if(typeof s.autosave==='boolean')game.settings.autosave=s.autosave;if(typeof s.music==='boolean')game.settings.music=s.music;if(typeof s.sfx==='boolean')game.settings.sfx=s.sfx;if(typeof s.volume==='number'&&isFinite(s.volume))game.settings.volume=Math.min(1,Math.max(0,s.volume));}}catch(e){}AU.configure(game.settings);}
function writeSettings(){try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(game.settings));}catch(e){}}
function autosave(){if(!game.started||!game.settings.autosave)return;try{localStorage.setItem(AUTOSAVE_KEY,pack(snapshot()));game.storageOk=true;}catch(e){game.storageOk=false;}}
function loadAutosave(){try{const t=localStorage.getItem(AUTOSAVE_KEY);if(!t)return null;const r=parseSave(t);return r.ok?r.data:null;}catch(e){return null;}}

// ---- save file export / import ----
function fileName(){const d=new Date(),p=n=>String(n).padStart(2,'0');
 const slug=game.profile.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'player';
 return `pixelworld-${slug}-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;}
function downloadSave(){
 const url=URL.createObjectURL(new Blob([pack(snapshot())],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download=fileName();document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);
 game.fileSavedAt=Date.now();game.changed=false;autosave();toast('Save file downloaded');refreshMenu();
}
async function importFile(file){
 if(!file)return;
 if(file.size>MAX_FILE_BYTES){toast('That file is too large to be a save file.',4000,true);return;}
 let text;try{text=await file.text();}catch(e){toast('Could not read that file.',4000,true);return;}
 const r=parseSave(text);
 if(!r.ok){toast(r.error,4500,true);return;}
 const info=applySave(r.data);closeMenu();$('title').hidden=true;autosave();
 toast(`Loaded ${game.profile.name}`+(info.regrown>0?` · ${info.regrown} resource${info.regrown>1?'s':''} regrew`:''),3500);
}

// ---- status text / menus ----
function fmtDur(s){s=Math.floor(s);if(s<60)return s+'s';if(s<3600)return Math.floor(s/60)+'m';return Math.floor(s/3600)+'h '+Math.floor(s%3600/60)+'m';}
function ago(ms){return ms?fmtDur((Date.now()-ms)/1000)+' ago':'never';}
function saveStatus(){return `Autosave ${game.settings.autosave?(game.storageOk?'ON':'ON (blocked)'):'OFF'} · File save: ${ago(game.fileSavedAt)}`;}
function refreshMenu(){$('musicChk').checked=game.settings.music;$('sfxChk').checked=game.settings.sfx;$('volRange').value=Math.round(game.settings.volume*100);$('menuInfo').textContent=`${game.profile.name} · played ${fmtDur(game.stats.playSeconds)}`;$('menuStatus').textContent=saveStatus();$('autosaveChk').checked=game.settings.autosave;}
function closeCraft0(){craftOpen=false;$('craft').hidden=true;}
function openMenu(){if(!game.started||menuOpen||craftOpen)return;AU.sfx('ui');menuOpen=true;keys.clear();touchVec={x:0,y:0};player.walk=0;$('menu').hidden=false;refreshMenu();}
function closeMenu(){if(menuOpen)AU.sfx('ui');menuOpen=false;$('menu').hidden=true;}
function toggleMenu(){menuOpen?closeMenu():openMenu();}
function showTitleMain(){
  const a=loadAutosave();
  $('titleMain').hidden=false;$('titleCreate').hidden=true;
  const card=$('indexProfile');card.hidden=!a;
  if(a){$('indexName').textContent=a.profile.name;$('indexAvatar').textContent='🧑🏻‍🌾';$('indexAvatar').style.borderColor=(SHIRTS[a.profile.shirt]||SHIRTS[0]).main;$('indexStats').textContent=`${fmtDur(a.stats.playSeconds)} đã chơi · ${a.stats.fishCaught||0} cá · ${a.stats.rareFishCaught||0} cá hiếm`;}
  $('btnContinue').hidden=!a;$('continueInfo').hidden=!a;
  if(a)$('continueInfo').textContent=`${a.profile.name} · played ${fmtDur(a.stats.playSeconds)} · saved ${ago(a.savedAt)}`;
}
function showTitle(){
  closeMenu();
  if(PW.dungeon&&PW.dungeon.active)PW.dungeon.DungeonManager.exitDungeon(false);
  $('title').hidden=false;
  showTitleMain();
}
let pickShirt=0;
function renderSwatches(){
  const box=$('swatches');box.innerHTML='';
  SHIRTS.forEach((s,i)=>{
    const b=document.createElement('button');b.type='button';b.className='sw'+(i===pickShirt?' sel':'');
    b.style.background=s.main;b.title=s.name;b.setAttribute('aria-label',s.name);
    b.addEventListener('click',()=>{pickShirt=i;renderSwatches();});
    box.appendChild(b);
  });
  $('shirtName').textContent=SHIRTS[pickShirt].name;
}
function beginCreate(){
  $('titleMain').hidden=true;$('titleCreate').hidden=false;pickShirt=0;renderSwatches();$('nameIn').value='';$('nameIn').focus();
}
function finishCreate(){
  try{
    startNew($('nameIn').value,pickShirt);
    $('title').hidden=true;
    toast(`Welcome to Pixel World, ${game.profile.name}`);
  }catch(err){
    if(PW.dungeon&&PW.dungeon.ErrorGuard)PW.dungeon.ErrorGuard.record('finishCreate',err);
    $('title').hidden=true;
  }
}

$('btnContinue').addEventListener('click',()=>{const a=loadAutosave();if(!a){showTitleMain();return;}applySave(a);$('title').hidden=true;toast(`Welcome back, ${game.profile.name}`);});
$('btnNew').addEventListener('click',beginCreate);
$('btnImport').addEventListener('click',()=>$('fileIn').click());
$('btnStart').addEventListener('click',finishCreate);
$('btnBack').addEventListener('click',showTitleMain);
$('nameIn').addEventListener('keydown',e=>{if(e.key==='Enter')finishCreate();});
$('menuBtn').addEventListener('click',toggleMenu);
$('mapZoomOut').addEventListener('click',()=>{minimapZoom=Math.max(1.2,minimapZoom-.4);drawMinimap(true);});
$('mapZoomIn').addEventListener('click',()=>{minimapZoom=Math.min(4.2,minimapZoom+.4);drawMinimap(true);});
$('fullscreenBtn').addEventListener('click',async()=>{try{if(!document.fullscreenElement){await document.documentElement.requestFullscreen();$('fullscreenBtn').textContent='⤢';}else{await document.exitFullscreen();$('fullscreenBtn').textContent='⛶';}}catch(e){toast('Thiết bị hoặc trình duyệt không hỗ trợ toàn màn hình.',2200,true);}});
document.addEventListener('fullscreenchange',()=>{$('fullscreenBtn').textContent=document.fullscreenElement?'⤢':'⛶';});
$('btnSaveFile').addEventListener('click',downloadSave);
$('btnLoadFile').addEventListener('click',()=>$('fileIn').click());
$('btnClose').addEventListener('click',closeMenu);
$('btnTitle').addEventListener('click',()=>{autosave();showTitle();});

const audioChanged=()=>{writeSettings();AU.configure(game.settings);};
$('musicChk').addEventListener('change',e=>{game.settings.music=e.target.checked;audioChanged();});
$('sfxChk').addEventListener('change',e=>{game.settings.sfx=e.target.checked;audioChanged();if(e.target.checked)AU.sfx('ui');});
$('volRange').addEventListener('input',e=>{game.settings.volume=e.target.value/100;audioChanged();});
$('volRange').addEventListener('change',()=>AU.sfx('ui'));
addEventListener('pointerdown',()=>AU.unlock(),{capture:true});addEventListener('keydown',()=>AU.unlock(),{capture:true});
$('autosaveChk').addEventListener('change',e=>{game.settings.autosave=e.target.checked;writeSettings();if(e.target.checked)autosave();refreshMenu();});
$('fileIn').addEventListener('change',e=>{importFile(e.target.files[0]);e.target.value='';});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();importFile(e.dataTransfer&&e.dataTransfer.files[0]);});
document.addEventListener('click',e=>{if(e.target.tagName==='BUTTON')e.target.blur();});
setInterval(autosave,15000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)autosave();});
addEventListener('pagehide',autosave);

PW.worldApi={
  MAP,SPAWN,BRIDGES,FISH_TABLE,SHIRTS,npc,anglerNpc,femaleNpc,maleNpc,
  get resources(){return WM.resources;},
  get farmPlots(){return WM.farmPlots;},
  get fx(){return fx;},
  get elapsed(){return elapsed;},
  get W(){return W;},
  get H(){return H;},
  cam,game,AU,
  iso,screenPos,distIso,
  blockedAt:(x,y)=>WM.blockedAt(x,y),
  inWater,onBridge,
  getZoneLabel:(x,y)=>WM.getZoneLabel(x,y),
  getPlayer:()=>player,
  drawPlayerFn:drawPlayer,
  cancelFishing,
  damagePlayer,healPlayer,getAttackPower,addItem,toast,autosave
};

if(PW.dungeon&&PW.dungeon.DungeonManager)PW.dungeon.DungeonManager.resetOverworld(SEED+777);
readSettings();showTitleMain();renderHotbar();

if(new URLSearchParams(location.search).has('test')){
  window.__pixelWorld={
    playerAnim,ACTION_ANIM,triggerPlayerAttack,nearest,game,player,checksum,pack,snapshot,parseSave,autosave,SEED,MAP,
    get resources(){return WM.resources;},get farmPlots(){return WM.farmPlots;},teleport(x,y){player.x=x;player.y=y;},
    blockedAt:(x,y)=>WM.blockedAt(x,y),PW,cam,
    get structs(){return WM.structs;},get deer(){return WM.deer;},get fx(){return fx;},inWater,onBridge,BRIDGES,
    craft,RECIPES,setQuest,elderTalk,shrineUse,refreshBag,perf,AU,fishing:fishSys,FISH_TABLE,
    get groundChunks(){return groundChunks;},get dpr(){return dpr;},get craftOpen(){return craftOpen;},get waterTiles(){return WM.waterTiles;}
  };
}

function loop(t){rawDt=Math.min((t-last)/1000||0,1);const dt=Math.min(rawDt,0.05);last=t;update(dt);requestAnimationFrame(loop);}
AS.start();
requestAnimationFrame(loop);
})();