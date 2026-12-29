// This fixture is an illustration created from curves and a synthetic color field.
// The rebuilt state re-evaluates the field on a larger grid. It never upscales the thumbnail.
function field(px) {
  const canvas=document.createElement('canvas');
  canvas.width=px;canvas.height=px*0.45;
  const ctx=canvas.getContext('2d');
  const grid=ctx.createImageData(canvas.width,canvas.height);
  const palette=[[243,246,250],[192,213,234],[116,158,202],[61,108,162],[30,56,92]];
  for(let y=0;y<canvas.height;y++) for(let x=0;x<px;x++){
    const u=x/px,v=y/canvas.height;
    const outside=Math.sin(u*13+v*3.4)+Math.cos(v*7.1-u*5.7)+.6*Math.sin(v*11+u*6.5);
    const curl=Math.sin(8.8*u+3.5*Math.sin(3.4*v))*.18;
    const waves=Math.cos((u+v*0.37+curl)*28);
    let level=Math.min(3.99,Math.max(.01,1.88+.72*outside+.31*waves+.12*Math.sin(300*(u+v*.4+curl))));
    const pos=Math.floor(level),strength=level-pos;
    const offset=4*(y*px+x);
    for(let j=0;j<3;j++)grid.data[offset+j]=palette[pos][j]*(1-strength)+palette[pos+1][j]*strength;
    grid.data[offset+3]=255;
  }
  ctx.putImageData(grid,0,0);
  return canvas.toDataURL('image/png');
}
// Offline and custom settings use the same constraints as the hosted planner.
export function localRecipe(target) {
  for(const [layout,units] of [['grid',1000],['stack',500]]) {
    const font=Math.max(15,Math.ceil(target.pt*25.4*units/(72*target.width)));
    const pixels=Math.max(1600,20*Math.ceil(400*target.width*target.dpi/(units*25.4*20)));
    if(font<=21&&pixels<=3200)return {layout,font,pixels};
  }
  return {layout:'manual'};
}
export function validRecipe(recipe) {
  return recipe && ['grid','stack'].includes(recipe.layout) &&
    Number.isInteger(recipe.font) && recipe.font>=15 && recipe.font<=21 &&
    Number.isInteger(recipe.pixels) && recipe.pixels>=1600 && recipe.pixels<=3200 && recipe.pixels%20===0;
}
export function specimen(rebuilt=false,target={width:170,pt:7,dpi:300},recipe=localRecipe(target)) {
  if(rebuilt&&!validRecipe(recipe))throw new Error('budget');
  const narrow=rebuilt && recipe.layout==='stack';
  const pageWidth=narrow?500:1000, pageHeight=narrow?1292:660;
  const floor=rebuilt?recipe.font:0;
  const detail=rebuilt?recipe.pixels:480;
  const seriesA='#396b9f',seriesB='#ad6b50',ink='#303640',grid='#e2e5e9';
  const list=['<svg xmlns="http://www.w3.org/2000/svg" width="'+pageWidth+'" height="'+pageHeight+'" viewBox="0 0 '+pageWidth+' '+pageHeight+'" font-family="Arial, sans-serif">','<rect width="100%" height="100%" fill="white"/>'];
  const put=svg=>list.push(svg);
  const label=(x,y,txt,size=16,anchor='start',weight=400,color=ink)=>
    put('<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+Math.max(size,floor)+'" font-weight="'+weight+'" fill="'+color+'">'+txt+'</text>');
  const line=(x1,y1,x2,y2,color=grid,sw=1)=>put('<path d="M'+x1+' '+y1+' L'+x2+' '+y2+'" stroke="'+color+'" stroke-width="'+sw+'" fill="none"/>');
  const dot=(x,y,r,tone,alpha=1)=>put('<circle cx="'+x.toFixed(2)+'" cy="'+y.toFixed(2)+'" r="'+r+'" fill="'+tone+'" opacity="'+alpha+'"/>');
  function axes(x,y,title,small=false) {
    for(let i=0;i<=3;i++){
      line(x,y+i*60,x+400,y+i*60);label(x-12,y+i*60+5,[90,60,30,0][i],15,'end');
    }
    line(x,y,x,y+180,ink,1.5); line(x,y+180,x+400,y+180,ink,1.5);
    for(let i=0;i<=4;i++) label(x+i*100,y+204,i*5,15,'middle');
    label(x+200,y+232,title,small?10:17,'middle',500);
  }
  for(let i=0;i<4;i++){
    const x=narrow?28:i%2===0?28:518,y=narrow?48+i*318:i<2?48:370;
    label(x,y,['A','B','C',rebuilt?'D':'C'][i],28,'start',700);
    label(x+42,y-1,['Signal over time','Spatial pattern','Response by interval','Paired observations'][i],20,'start',600);
  }
  axes(70,76,'Time (min)',!rebuilt);
  for(let idx=0;idx<2;idx++){
    const color=[seriesA,seriesB][idx];
    const values=idx===0?[18,21,34,31,39,47,50,62,69,70,81]:[10,18,20,26,24,32,37,35,44,48,52];
    const coords=values.map((n,i)=>[70+i*40,256-2*n]);
    const ribbon=coords.map(([x,y],i)=>x+','+(y-9-i%3*2)).concat(coords.map(([x,y],i)=>x+','+(y+9+i%3*2)).reverse());
    put('<polygon points="'+ribbon.join(' ')+'" fill="'+color+'" opacity=".12"/>');
    put('<polyline points="'+coords.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="'+color+'" stroke-width="3.5" stroke-linejoin="round"/>');
    for(const [x,y] of coords)dot(x,y,4,color);
  }
  if(narrow)put('<g transform="translate(-488 318)">');
  put('<image x="558" y="76" width="400" height="180" href="'+field(detail)+'"/>');
  for(let i=0;i<9;i++)put('<rect x="'+(675+i*18)+'" y="272" width="18.2" height="9" fill="'+['#f3f6fa','#dae5f2','#c0d5ea','#9abadd','#749eca','#5985b6','#3d6ca2','#2e5280','#1e385c'][i]+'"/>');
  label(661,282,'Low',15,'end');label(850,282,'High',15);
  if(narrow)put('</g><g transform="translate(0 314)">');
  axes(70,398,'Interval (min)');
  [14,26,48,71,80,64,51,29,19,9].forEach((val,i)=>{
    const x=80+i*39;
    put('<rect x="'+x+'" y="'+(578-2*val)+'" width="26" height="'+(val*2)+'" rx="3" fill="'+seriesA+'" opacity="'+(.42+.55*val/80)+'"/>');
    line(x+13,578-val*2-9,x+13,578-val*2+9,ink,1.4);
    line(x+8,578-val*2-9,x+18,578-val*2-9,ink,1.4);
  });
  if(narrow)put('</g><g transform="translate(-488 632)">');
  axes(558,398,'Reference value');
  line(562,559,953,422,'#a2a8ad',2.2);
  for(let i=0;i<61;i++) {
    const t=((i*37)%61)/62;
    dot(570+375*t,551-126*t+Math.sin(34*i)*13+Math.sin(61*i)*11+(i%2?7:-8),4.8,i%2?seriesB:seriesA,.8);
  }
  if(narrow)put('</g>');
  put('</svg>');
  return list.join('');
}
