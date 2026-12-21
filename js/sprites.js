/* Pixel World P3 - sprite & animation drawing. Pure rendering; no game logic. */
(function(){
'use strict';
const PW=window.PW,A=PW.assets;
const S=PW.sprites={};
// Draw a still anchored at its ground point (x,y in logical px). Returns false if the asset is unavailable.
// Cached tinted copies ('dim' / 'grey') used for depleted resources. Replaces ctx.filter (slow, unsupported on older Safari).
const VAR={};
S.variant=function(id,kind){const key=id+':'+kind;if(VAR[key])return VAR[key];const s=A.still(id);if(!s)return null;
  const e=s.e,sx=e.sx||0,sy=e.sy||0,sw=e.sw||s.im.naturalWidth,sh=e.sh||s.im.naturalHeight;
  const c=document.createElement('canvas');c.width=sw;c.height=sh;const g=c.getContext('2d');g.imageSmoothingEnabled=false;g.drawImage(s.im,sx,sy,sw,sh,0,0,sw,sh);g.globalCompositeOperation='source-atop';
  g.fillStyle=kind==='dim'?'rgba(8,12,16,.22)':'rgba(88,96,92,.62)';g.fillRect(0,0,c.width,c.height);return VAR[key]={e:Object.assign({},e,{sx:0,sy:0,sw,sh,w:sw,h:sh}),im:c};};
S.still=function(ctx,id,x,y,o){
  o=o||{};const s=(o.variant&&S.variant(id,o.variant))||A.still(id);if(!s)return false;const e=s.e,k=(o.scale||1)/(e.scale||1),sx=e.sx||0,sy=e.sy||0,sw=e.sw||e.w,sh=e.sh||e.h;
  const dw=sw*k,dh=sh*k;
  ctx.imageSmoothingEnabled=false;
  if(!o.flip&&o.alpha==null&&!o.filter&&o.sway==null){ctx.drawImage(s.im,sx,sy,sw,sh,Math.round(x)-e.ax*k,Math.round(y)-e.ay*k,dw,dh);return true;} // fast path: no save/restore
  const f=o.flip?-1:1;
  ctx.save();if(o.alpha!=null)ctx.globalAlpha=o.alpha;if(o.filter&&'filter' in ctx)ctx.filter=o.filter;
  ctx.translate(Math.round(x),Math.round(y));if(o.sway!=null)ctx.rotate(Number(o.sway)||0);if(f<0)ctx.scale(-1,1);
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(s.im,sx,sy,sw,sh,-e.ax*k,-e.ay*k,dw,dh);ctx.restore();return true;
};
// Draw frame of an animation. t = seconds; o.phase offsets the loop.
// P5: mode 'once' clamps to the last frame (no wrap-around); o.fps (optional) overrides the atlas fps for this call.
S.frame=function(id,t,fps){
  const a=A.anim(id);if(!a)return null;
  const e=a.e;
  if(!e||!Number.isInteger(e.fw)||!Number.isInteger(e.fh)||!Number.isInteger(e.cols)||
     !Number.isInteger(e.n)||e.fw<=0||e.fh<=0||e.cols<=0||e.n<=0)return null;
  const r=Number(fps||e.fps||10),k=Math.floor(Math.max(0,Number(t)||0)*r);
  if(e.mode==='once')return {a,i:Math.max(0,Math.min(e.n-1,k)),done:k>=e.n-1};
  const i=k%e.n;return {a,i:i<0?i+e.n:i};
};
S.anim=function(ctx,id,t,x,y,o){
  const f=S.frame(id,t+((o&&o.phase)||0),o&&o.fps);if(!f)return false;o=o||{};
  const e=f.a.e,col=f.i%e.cols,row=((f.i/e.cols)|0)+(e.row0||0);
  // Per-frame foot pivots are measured from the largest opaque sprite component.
  const k=(o.scale||1)/(e.scale||1),axf=(e.fax&&e.fax[f.i]!=null)?e.fax[f.i]:e.ax,ayf=(e.fay&&e.fay[f.i]!=null)?e.fay[f.i]:e.ay;
  let alpha=o.alpha==null?1:o.alpha;
  if(e.fade){const d=Math.min(f.i,e.n-1-f.i);if(d<e.fade)alpha*=(d+1)/(e.fade+1);}
  ctx.save();ctx.globalAlpha=alpha;if(e.blend==='add')ctx.globalCompositeOperation='lighter';
  ctx.translate(Math.round(x),Math.round(y));
  // o.flip = 'game wants the character looking LEFT'. Legacy sheets look right; sheets tagged faces:'left' (player_walk_side, chop, mine, ...) are mirrored the other way round.
  if(e.faces==='left'?!o.flip:o.flip)ctx.scale(-1,1);
  const fr=e.frames&&e.frames[f.i];
  const sx=fr?(Array.isArray(fr)?fr[0]:fr.sx):col*e.fw;
  const sy=fr?(Array.isArray(fr)?fr[1]:fr.sy):row*e.fh;
  const sw=fr?(Array.isArray(fr)?fr[2]:fr.sw):e.fw;
  const sh=fr?(Array.isArray(fr)?fr[3]:fr.sh):e.fh;
  const drawAx=fr?(Array.isArray(fr)?fr[4]:sw*fr.pivotX-fr.offsetX):axf;
  const drawAy=fr?(Array.isArray(fr)?fr[5]:sh*fr.pivotY-fr.offsetY):ayf;
  if(sx<0||sy<0||sw<=0||sh<=0||sx+sw>f.a.im.naturalWidth||sy+sh>f.a.im.naturalHeight){ctx.restore();return false;}
  const dw=sw*k,dh=sh*k;
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(f.a.im,sx,sy,sw,sh,-drawAx*k,-drawAy*k,dw,dh);ctx.restore();return true;
};
S.shadow=function(ctx,x,y,rx,a){ctx.save();ctx.globalAlpha=a==null?.28:a;ctx.fillStyle='#0b1410';ctx.beginPath();ctx.ellipse(Math.round(x),Math.round(y),rx,rx*.4,0,0,6.2832);ctx.fill();ctx.restore();};
S.glow=function(ctx,x,y,r,a,col){const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col||'rgba(255,170,70,1)');g.addColorStop(1,'rgba(255,120,30,0)');ctx.save();ctx.globalCompositeOperation='lighter';ctx.globalAlpha=a;ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.restore();};
})();
