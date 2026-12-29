// File bytes remain in this tab. All decoders operate on memory, never a submitted URL.
const SVG='http://www.w3.org/2000/svg';
const cap=18*1024*1024;
const failure=code=>{throw new Error(code)};
function checkFrame(w,h) {
  if(!Number.isFinite(w+h)||Math.min(w,h)<=0||Math.max(w,h)>300000||Math.max(w/h,h/w)>12) failure('dimensions');
}
function preview(w,h) {
  checkFrame(w,h);
  const scale=Math.min(1900/w,1900/h);
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const context=canvas.getContext('2d',{alpha:false});
  context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);
  return canvas;
}
const xy=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
function bounds(m,x,y,w,h) {
  const pts=[xy(m,x,y),xy(m,x+w,y),xy(m,x,y+h),xy(m,x+w,y+h)];
  const xx=pts.map(p=>p[0]),yy=pts.map(p=>p[1]);
  return {x:Math.min(...xx),y:Math.min(...yy),w:Math.max(...xx)-Math.min(...xx),h:Math.max(...yy)-Math.min(...yy)};
}
function header(data) {
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if(data.length>=24&&view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&view.getUint32(12)===0x49484452)
    return ['PNG',view.getUint32(16),view.getUint32(20)];
  if(data[0]===255&&data[1]===216) {
    let pos=2;
    while(pos+8<data.length){
      if(data[pos++]!==255)break;
      while(data[pos]===255)pos++;
      const id=data[pos++];
      if(id===0xda||id===0xd9)break;
      if(id>=0xd0&&id<=0xd7)continue;
      const size=view.getUint16(pos);
      if(size<2||pos+size>data.length) break;
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(id))
        return ['JPEG',view.getUint16(pos+5),view.getUint16(pos+3)];
      pos+=size;
    }
  }
  return null;
}
function pixelsSafe(frame) {
  if(!frame)failure('format');
  const [,px,py]=frame;checkFrame(px,py);
  if(px*py>35000000 || Math.max(px,py)>20000)failure('large');
}
async function raster(file,data){
  const dim=header(data);pixelsSafe(dim);
  const image=await createImageBitmap(file);
  try{
    const {width:w,height:h}=image;
    const canvas=preview(w,h);
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    return {format:dim[0],w,h,canvas,text:[],images:[{px:w,py:h,x:0,y:0,w,h,axes:[w,0,0,h]}]};
  }finally{image.close()}
}

// A deliberately small passive SVG subset. Reject external resources before attaching any nodes.
function parseSvg(xml) {
  if(xml.length>cap || /<!DOCTYPE[^>]*\[|<!ENTITY|<\?xml-stylesheet/i.test(xml))failure('unsafe');
  xml=xml.replace(/<!DOCTYPE\s+svg[^>]*>/ig,'');
  const doc=new DOMParser().parseFromString(xml,'image/svg+xml');
  const root=doc.documentElement;
  if(root.localName!=='svg'||root.namespaceURI!==SVG||doc.querySelector('parsererror'))failure('format');
  const all=[root,...root.querySelectorAll('*')];
  if(all.length>30000)failure('large');
  const allowed=new Set('svg title desc defs g path rect circle polygon polyline ellipse line text tspan image clipPath linearGradient radialGradient stop style use symbol marker pattern'.split(' '));
  const refs=[];
  for (const node of all) {
    if(node.closest('metadata')){node.closest('metadata').remove();continue}
    if(node.namespaceURI!==SVG||!allowed.has(node.localName))failure('unsafe');
    if(node.localName==='style') safeCss(node.textContent);
    if(node.localName==='svg' && node!==root)failure('unsafe');
    for (const {localName:key,value} of [...node.attributes]){
      if(/^on|^base$|^src$/i.test(key))failure('unsafe');
      if(key==='href'){
        if(node.localName==='image' && /^data:image\/(png|jpeg);base64,[\s\w+/=]+$/i.test(value))continue;
        if(!/^#[\w.-]+$/.test(value))failure('unsafe');
        if(node.localName==='use')refs.push(value.slice(1));
      }else if(key==='style'||/url\s*\(|\\|@import/i.test(value))safeCss(value);
    }
  }
  if(refs.length>6000) failure('large');
  let expanded=0;
  for(const id of refs){
    const dest=doc.getElementById(id);
    if(!dest||dest.localName==='use'||dest.querySelector('use')) failure('unsafe');
    expanded+=dest.querySelectorAll('*').length+1;
    if(expanded>35000)failure('large');
  }
  return root;
}
function safeCss(raw) {
  if(/@|\\|\/\*|:host|:\s*has\s*\(|image-set\s*\(|(?:^|[;\s{])(?:animation|transition|position|filter)\s*:|url\s*\(/i.test(
    raw.replace(/url\(\s*['"]?#[\w.-]+['"]?\s*\)/gi,'')))failure('unsafe');
}
function ratioStyle(value) {
  if(!value||value.endsWith('%'))return 0;
  const match=value.match(/^(\d+(?:\.\d+)?)\s*(cm|mm|pt|pc|px|in)?$/i);
  if(!match)return 0;
  return Number(match[1])*({mm:96/25.4,cm:96/2.54,pt:96/72,pc:16,in:96,px:1}[match[2]?.toLowerCase()||'px']);
}
function svgMatrix(node,base) {
  const m=node.getScreenCTM();
  if(!m) return null;
  const r=base.multiply(m);
  return [r.a,r.b,r.c,r.d,r.e,r.f];
}
function svgBitmap(node,matrix){
  const uri=node.getAttribute('href')||node.getAttributeNS('http://www.w3.org/1999/xlink','href');
  if(!uri||!uri.startsWith('data:'))failure('unsafe');
  const binary=atob(uri.slice(uri.indexOf(',')+1).replace(/\s/g,''));
  const pixels=header(Uint8Array.from(binary.slice(0,512000),ch=>ch.charCodeAt(0)));
  pixelsSafe(pixels);
  const [,px,py]=pixels;
  let x=node.x.baseVal.value,y=node.y.baseVal.value,w=node.width.baseVal.value,h=node.height.baseVal.value;
  if(w<=0||h<=0)return null;
  const fit=node.getAttribute('preserveAspectRatio')||'xMidYMid meet';
  if(!fit.includes('none')){
    const scale=(fit.includes('slice')?Math.max:Math.min)(w/px,h/py);
    x+=(w-scale*px)*(fit.includes('xMin')?0:fit.includes('xMax')?1:.5);
    y+=(h-scale*py)*(fit.includes('YMin')?0:fit.includes('YMax')?1:.5);
    w=px*scale;h=py*scale;
  }
  return {...bounds(matrix,x,y,w,h),px,py,axes:[matrix[0]*w,matrix[1]*w,matrix[2]*h,matrix[3]*h]};
}
export async function readSvg(xml) {
  const root=parseSvg(xml);
  let view=root.viewBox.baseVal;
  let w=ratioStyle(root.getAttribute('width')),h=ratioStyle(root.getAttribute('height'));
  if(!w||!h){w=view.width;h=view.height}
  checkFrame(w,h);
  if(!view.width||!view.height)root.setAttribute('viewBox','0 0 '+w+' '+h);
  const canvas=preview(w,h);
  root.setAttribute('width',String(w));root.setAttribute('height',String(h));
  root.style.setProperty('width',w+'px','important');root.style.setProperty('height',h+'px','important');
  root.style.setProperty('display','block','important');
  const holder=document.createElement('div');
  holder.style.cssText='all:initial;color-scheme:light;color:#000;position:fixed;left:0;top:0;z-index:-10;opacity:0;pointer-events:none;overflow:hidden;contain:strict;width:1px;height:1px;';
  const shadow=holder.attachShadow({mode:'closed'});
  const text=[],images=[],review=new Set();
  let imagePixels=0;
  try{
    shadow.appendChild(document.importNode(root,true));document.body.appendChild(holder);
    const svg=shadow.querySelector('svg');
    const area=svg.getBoundingClientRect();
    const base=new DOMMatrix().translate(-area.left,-area.top);
    for(const n of svg.querySelectorAll('text,tspan,image')){
      if(n.closest('defs,clipPath,symbol,marker,pattern'))continue;
      const style=getComputedStyle(n);
      if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0)continue;
      const m=svgMatrix(n,base);
      if(!m)continue;
      if(n.localName==='image'){
        const raster=svgBitmap(n,m);
        if(raster){
          images.push(raster);imagePixels+=raster.px*raster.py;
          if(images.length>96||imagePixels>45000000)failure('large');
        } else review.add('images');
        continue;
      }
      const str=[...n.childNodes].filter(t=>t.nodeType===3).map(t=>t.textContent).join('').trim();
      if(!str||!n.getNumberOfChars())continue;
      const box=n.getBBox();
      if(!box.width||!box.height)continue;
      const size=parseFloat(style.fontSize)*Math.hypot(m[2],m[3]);
      const rect=bounds(m,box.x,box.y,box.width,box.height);
      if(rect.x+rect.w<=0||rect.y+rect.h<=0||rect.x>=w||rect.y>=h)continue;
      const family=style.fontFamily.split(',')[0].replace(/["']/g,'').trim();
      const baseline=Math.abs(m[1])<.001 && m[0]>0 ? xy(m,0,n.getStartPositionOfChar(0).y)[1] : null;
      text.push({...rect,str,size,family,baseline});
    }
    if(svg.querySelector('use'))review.add('symbols');
  }finally{holder.remove()}
  const bytes=new XMLSerializer().serializeToString(root);
  const url=URL.createObjectURL(new Blob([bytes],{type:'image/svg+xml'}));
  try{
    const previewImage=new Image();previewImage.src=url;
    await previewImage.decode();
    canvas.getContext('2d').drawImage(previewImage,0,0,canvas.width,canvas.height);
  }finally{URL.revokeObjectURL(url)}
  return {format:'SVG',w,h,canvas,text,images,review:[...review]};
}

export function pdfPictures(ops, startMatrix, codes, multiply) {
  const images=[],stack=[],review=new Set();
  let m=startMatrix;
  const add=(px,py)=>{
    if(!(px>0&&py>0)){review.add('images');return}
    images.push({...bounds(m,0,0,1,1),px,py,axes:m.slice(0,4)});
  };
  for(let j=0;j<ops.fnArray.length;j++){
    const op=ops.fnArray[j],args=ops.argsArray[j]||[];
    if(op===codes.save)stack.push(m);
    else if(op===codes.restore || op===codes.paintFormXObjectEnd)m=stack.pop()||startMatrix;
    else if(op===codes.transform)m=multiply(m,args);
    else if(op===codes.paintFormXObjectBegin){stack.push(m);if(args[0])m=multiply(m,args[0])}
    else if(op===codes.paintImageXObject)add(args[1],args[2]);
    else if(op===codes.paintInlineImageXObject)add(args[0]?.width,args[0]?.height);
    else if([codes.paintImageMaskXObject,codes.paintImageMaskXObjectGroup,codes.paintImageXObjectRepeat,
      codes.paintInlineImageXObjectGroup,codes.paintImageMaskXObjectRepeat].includes(op)) review.add('images');
    if(images.length>5000)failure('large');
  }
  return {images,review:[...review]};
}
async function pdf(fileBytes,index) {
  const lib=await import('./vendor/pdf.min.mjs').catch(()=>failure('pdf'));
  lib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',import.meta.url).href;
  const task=lib.getDocument({data:fileBytes,isEvalSupported:false,enableXfa:false,useWasm:false,
    isOffscreenCanvasSupported:false,maxImageSize:35000000,stopAtErrors:true,useSystemFonts:true,
    verbosity:0});
  try{
    const doc=await task.promise;
    if(index<1||index>doc.numPages)failure('page');
    const pg=await doc.getPage(index);
    const vp=pg.getViewport({scale:1});
    const w=vp.width,h=vp.height,canvas=preview(w,h),text=[];
    const [content,operations]=await Promise.all([pg.getTextContent(),pg.getOperatorList({annotationMode:0})]);
    for(const item of content.items){
      if(!item.str?.trim())continue;
      const matrix=lib.Util.transform(vp.transform,item.transform);
      const size=Math.hypot(matrix[2],matrix[3]);
      const style=content.styles[item.fontName]||{};
      const units=Math.hypot(matrix[0],matrix[1]);
      if(!units||!size)continue;
      const ascent=Number.isFinite(style.ascent)?style.ascent:.85;
      const glyphWidth=Math.max(1,item.width*Math.hypot(vp.transform[0],vp.transform[1]));
      const rect=bounds(matrix,0,ascent-1,glyphWidth/units,1);
      if(rect.x+rect.w<0||rect.y+rect.h<0||rect.x>w||rect.y>h)continue;
      const family=style.fontFamily||'';
      const baseline=Math.abs(matrix[1])<.001 && matrix[0]>0 && !style.vertical?matrix[5]:null;
      text.push({...rect,str:item.str,size,family,baseline});
    }
    const measured=pdfPictures(operations,vp.transform,lib.OPS,lib.Util.transform);
    const scaled=pg.getViewport({scale:canvas.width/w});
    await pg.render({canvas,canvasContext:canvas.getContext('2d'),viewport:scaled,annotationMode:0}).promise;
    return {format:'PDF',number:index,pages:doc.numPages,w,h,canvas,text,...measured};
  }catch(err){
    if(err.name==='PasswordException')failure('locked');
    throw err;
  }finally{await task.destroy()}
}
export async function inspect(file,number=1) {
  if(!file.size||file.size>cap)failure('large');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(header(bytes))return raster(file,bytes);
  const start=new TextDecoder().decode(bytes.subarray(0,2048));
  if(start.includes('%PDF-'))return pdf(bytes,number);
  if(/<svg(?:\s|>)/i.test(start)||/\.svg$/i.test(file.name))return readSvg(new TextDecoder().decode(bytes));
  failure('format');
}
