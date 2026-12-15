'use strict';
// Slot coordinates are fractions of the canvas. Distances use the shorter side
// as one unit, so inner shapes and photo crops stay true to their proportions.
const Geometry = (() => {
  const TAU = Math.PI * 2;
  const colors = ['#f9c9b8','#c6d9fc','#c8decf','#ded6ff','#f2d3f0',
                  '#f1dbab','#bce3e0','#f8c7d7','#ccd9f5','#dce8bc'];
  function radius(shape, rx, ry, angle) {
    const x=Math.sin(angle)/rx, y=Math.cos(angle)/ry;
    return 1/(shape==='circle'? Math.hypot(x,y) : Math.max(Math.abs(x),Math.abs(y)));
  }
  function dimensions(s, longest=3000) {
    const ratio=s.aspectW/s.aspectH;
    return {width:Math.round(longest*Math.min(1,ratio)),height:Math.round(longest*Math.min(1,1/ratio))};
  }
  function layout(s) {
    const {width,height}=dimensions(s);
    const short=Math.min(width,height), W=width/short,H=height/short;
    const inner=s.inside;
    // Coincident outlines have no outer band. Keep the saved photos in the editor.
    const hasOuter=s.frame && !(s.ratio===100 && width===height && inner===s.shape);
    const half=s.ratio/200/(inner==='square' && s.shape==='circle'?Math.SQRT2:1);
    const outerRadius=t=>radius(s.shape,W/2,H/2,t);
    const innerRadius=t=>radius(inner,half,half,t);
    const point=(t,r)=>({x:.5+Math.sin(t)*r/W,y:.5-Math.cos(t)*r/H});
    const slots=[];
    const corners=Math.atan2(W,H);
    const extrema=[0,Math.PI/2,Math.PI,3*Math.PI/2,corners,Math.PI-corners,
      Math.PI+corners,TAU-corners,Math.PI/4,3*Math.PI/4,5*Math.PI/4,7*Math.PI/4];
    function band(outer,count) {
      const far=outer || !s.frame ? outerRadius : innerRadius;
      const near=outer ? innerRadius : ()=>0;
      // Space outer spokes in normalized coordinates so panoramic canvases
      // still distribute sections along the whole perimeter.
      const angle=t=>{
        if(!outer && s.frame || t===0 || t===TAU) return t;
        const a=Math.atan2(W*Math.sin(t),H*Math.cos(t));
        return a<0?a+TAU:a;
      };
      for(let i=0;i<count;i++) {
        const a=angle(i*TAU/count), b=angle((i+1)*TAU/count);
        const angles=[a,b,...extrema.filter(t=>t>a && t<b)];
        const points=angles.flatMap(t=>[point(t,near(t)),point(t,far(t))]);
        const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
        const x=Math.min(...xs),y=Math.min(...ys);
        const w=Math.max(...xs)-x,h=Math.max(...ys)-y;
        let mid=angle((i+.5)*TAU/count);
        // At tangency a sector's midpoint can land on the canvas boundary.
        // Move the add button into the visible part of that sector.
        if(outer && s.ratio===100 && far(mid)-near(mid)<.04) {
          let best=0;
          for(let j=1;j<64;j++) {
            const t=a+(b-a)*j/64;
            const room=Math.min(far(t)-near(t),t-a,b-t);
            if(room>best) {best=room;mid=t;}
          }
          if(best<1e-10) continue;
        }
        const r=outer?(near(mid)+far(mid))/2:count===1?0:far(mid)*(count===2?.47:.63);
        const label=outer?'Outer':s.frame?'Inner':'Section';
        const edge=count===1?1:2*r*Math.sin(Math.min(mid-a,b-mid,Math.PI/2));
        slots.push({id:(outer?'o':'i')+i,outer,count,i,a,b,x,y,w,h,
          name:label+' '+(i+1),color:colors[(i+(outer?3:0))%colors.length],
          marker:point(mid,r),space:Math.min(far(mid)-near(mid),edge,1)/W});
      }
    }
    band(false,s.count);
    if(hasOuter) band(true,s.outside);
    function hit(x,y) {
      const dx=(x-.5)*W,dy=(y-.5)*H,d=Math.hypot(dx,dy);
      const angle=(Math.atan2(dx,-dy)+TAU)%TAU;
      if(d>outerRadius(angle)+1e-10) return;
      const outer=hasOuter && d>innerRadius(angle)+1e-10;
      return slots.find(slot=>slot.outer===outer && angle>=slot.a && angle<slot.b);
    }
    return {slots,hit,inner,half,width,height,hasOuter};
  }
  return {layout,dimensions};
})();
