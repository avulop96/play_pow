(() => {
  'use strict';
  const PW=window.PW=window.PW||{},AS=PW.assets,manifest=window.PW_CONSTRUCTION;
  const images=new Map();

  for(const [id,entry] of Object.entries(manifest.entries)){
    if(!entry.runtime_png)continue;
    const image=new Image();
    image.src='assets/'+entry.runtime_png;
    images.set(id,image);
  }

  PW.construction={
    manifest,
    entry:id=>manifest.entries[id]||null,
    runtimeId:id=>manifest.entries[id]?.runtime_id||null,
    draw(ctx,id,x,y,width,height){
      const entry=manifest.entries[id];
      if(!entry)return false;
      const image=images.get(id);
      if(image?.complete&&image.naturalWidth){
        ctx.imageSmoothingEnabled=false;
        ctx.drawImage(image,x,y,width,height);
        return true;
      }
      const runtimeId=entry.runtime_id,frame=runtimeId&&AS.still(runtimeId);
      if(!frame)return false;
      const e=frame.e;
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(frame.im,e.sx||0,e.sy||0,e.sw||e.w,e.sh||e.h,x,y,width,height);
      return true;
    },
    frame(id){
      const entry=manifest.entries[id];
      return entry?.runtime_id?AS.still(entry.runtime_id):null;
    }
  };
})();
