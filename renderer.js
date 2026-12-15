'use strict';
const Renderer = (() => {
  function surface(w,h) {
    const c=document.createElement('canvas');
    c.width=w; c.height=h;
    return c.getContext('2d');
  }
  function shapePath(shape,cx,cy,rx,ry=rx) {
    const path=new Path2D();
    if(shape==='circle') path.ellipse(cx,cy,rx,ry,0,0,Math.PI*2);
    else path.rect(cx-rx,cy-ry,2*rx,2*ry);
    return path;
  }
  function blurSize(s) {
    return s.feather ? s.width / 400 : 0;
  }
  function makeMask(w,h,s,layout,slot) {
    const n=Math.min(w,h),blur=blurSize(s)*n;
    const pad=Math.ceil(3*blur)+2;
    const cx=w/2+pad,cy=h/2+pad;
    const source=surface(w+pad*2,h+pad*2);
    if(slot.count>1) {
      source.beginPath();
      source.moveTo(cx,cy);
      source.arc(cx,cy,Math.hypot(cx,cy)+1,slot.a-Math.PI/2,slot.b-Math.PI/2);
      source.closePath();
      source.clip();
    }
    // Extend the outermost band past the canvas so feathering never fades the perimeter.
    const area = new Path2D();
    if(slot.outer || !layout.hasOuter) area.rect(0,0,2*cx,2*cy);
    if(layout.hasOuter) area.addPath(shapePath(layout.inner,cx,cy,layout.half*n));
    source.fill(area,'evenodd');
    const dest=surface(w,h);
    if(blur && 'filter' in dest) {
      dest.filter='blur('+blur+'px)';
    } else if(blur) {
      // Canvas filters may be missing in older browsers. Blur the opacity in two axes.
      const sw=source.canvas.width,sh=source.canvas.height,pixels=source.getImageData(0,0,sw,sh);
      const data=pixels.data, radius=Math.max(1,Math.round(blur));
      const tmp=new Uint8ClampedArray(sw*sh);
      for(let pass=0;pass<2;pass++) {
        const size=pass?sh:sw,lines=pass?sw:sh;
        for(let y=0;y<lines;y++) {
          const index=x=>pass ? x*sw+y : y*sw+x;
          const alpha=x=>data[index(Math.max(0,Math.min(size-1,x)))*4+3];
          let sum=0;
          for(let k=-radius;k<=radius;k++) sum+=alpha(k);
          for(let x=0;x<size;x++) {
            tmp[index(x)]=sum/(2*radius+1);
            sum+=alpha(x+radius+1)-alpha(x-radius);
          }
        }
        for(let i=0;i<tmp.length;i++) data[4*i+3]=tmp[i];
      }
      source.putImageData(pixels,0,0);
    }
    dest.drawImage(source.canvas,-pad,-pad);
    source.canvas.width=0;
    return dest.canvas;
  }
  function photoRect(W,H,slot,photo) {
    const x=slot.x*W,y=slot.y*H,w=slot.w*W,h=slot.h*H;
    const extra=.07*Math.min(W,H);
    const {image,zoom}=photo;
    const scale=Math.max((w+extra)/image.naturalWidth,(h+extra)/image.naturalHeight)*zoom/100;
    const pw=image.naturalWidth*scale, ph=image.naturalHeight*scale;
    return {x:x+(w-pw)/2+photo.x*w/100,y:y+(h-ph)/2+photo.y*h/100,w:pw,h:ph};
  }
  let cacheKey='',masks=new Map(),layer;
  function paint(canvas,s,layout,photos,preview=true) {
    const {width:w,height:h}=canvas, ctx=canvas.getContext('2d');
    const key=JSON.stringify([w,h,s.shape,s.inside,s.count,s.outside,s.frame,s.ratio,s.feather,s.width]);
    if(preview && key!==cacheKey) {
      masks.forEach(m=>m.width=0);
      masks.clear();
      cacheKey=key;
    }
    if(preview && (!layer || layer.canvas.width!==w || layer.canvas.height!==h)) layer=surface(w,h);
    const work=preview?layer:surface(w,h);
    ctx.clearRect(0,0,w,h);
    ctx.save();
    // Add premultiplied colors with complementary masks. This keeps both sides of
    // a soft edge equally bright, including at the junction of several sections.
    ctx.globalCompositeOperation='lighter';
    for(const slot of layout.slots) {
      const mask=(preview && masks.get(slot.id)) || makeMask(w,h,s,layout,slot);
      if(preview) masks.set(slot.id,mask);
      const photo=photos.get(slot.id);
      work.globalCompositeOperation='source-over';
      work.fillStyle=slot.color;
      work.fillRect(0,0,w,h);
      if(photo) {
        const rect=photoRect(w,h,slot,photo);
        work.imageSmoothingQuality=preview?'medium':'high';
        work.drawImage(photo.image,rect.x,rect.y,rect.w,rect.h);
      }
      work.globalCompositeOperation='destination-in';
      work.drawImage(mask,0,0);
      ctx.drawImage(work.canvas,0,0);
      if(!preview) mask.width=0;
    }
    // Correct rounding between neighboring alpha masks without filling circle corners.
    ctx.globalCompositeOperation='destination-over';
    ctx.fillStyle='white';
    ctx.fillRect(0,0,w,h);
    if(s.shape==='circle') {
      ctx.globalCompositeOperation='destination-in';
      ctx.fillStyle='black';
      ctx.fill(shapePath('circle',w/2,h/2,w/2,h/2));
    }
    ctx.restore();
    if(!preview) work.canvas.width=0;
  }
  // The selection outline lives on its own transparent overlay. It never
  // enters the photo compositing or PNG output path.
  function selection(canvas,s,layout,slot) {
    const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(!slot) return;
    const w=canvas.width,h=canvas.height,cx=w/2,cy=h/2;
    const bounds=shapePath(s.shape,cx,cy,cx,cy);
    const region=new Path2D();
    if(slot.outer || !layout.hasOuter) region.addPath(bounds);
    if(layout.hasOuter) region.addPath(shapePath(layout.inner,cx,cy,layout.half*Math.min(w,h)));
    const wedge=new Path2D();
    wedge.moveTo(cx,cy);
    wedge.arc(cx,cy,Math.hypot(w,h),slot.a-Math.PI/2,slot.b-Math.PI/2);
    wedge.closePath();
    ctx.save();
    ctx.clip(region,'evenodd');
    if(slot.count>1) ctx.clip(wedge);
    const unit=w/Math.max(1,canvas.getBoundingClientRect().width);
    for(const [color,line] of [['#ffffffee',6],['#6143dc',3]]) {
      ctx.lineWidth=line*unit;
      ctx.strokeStyle=color;
      ctx.stroke(region);
      if(slot.count>1) ctx.stroke(wedge);
    }
    ctx.restore();
  }
  return {paint,selection};
})();
