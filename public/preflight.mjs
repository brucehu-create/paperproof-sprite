// All lengths in a measured page use the preview's logical coordinates.
// A crop to 85 mm and a scaling to 85 mm are different operations. Only scale.
export const MM_PER_PT = 25.4 / 72;
export const MIN_WIDTH = 30;
export const MAX_WIDTH = 220;
const EPS = 1e-8;

export function validProfile(p) {
  return !!p && Number.isFinite(p.width) && p.width >= MIN_WIDTH && p.width <= MAX_WIDTH &&
    Number.isFinite(p.pt) && p.pt >= 3 && p.pt <= 20 &&
    Number.isFinite(p.dpi) && p.dpi >= 72 && p.dpi <= 2400;
}
export function parseWidth(value) {
  const width = Number(value);
  if (!Number.isFinite(width) || width < MIN_WIDTH || width > MAX_WIDTH) throw new Error('width');
  return width;
}

// The scale of one source pixel on each image axis is independent of clipping.
// For a sheared placement the largest singular value is conservative in every direction.
export function pixelPitch(image) {
  const [a,b,c,d] = image.axes;
  const [u,v,w,z] = [a/image.px,b/image.px,c/image.py,d/image.py];
  const sx = u*u+v*v, sy = w*w+z*z;
  return Math.sqrt((sx+sy+Math.hypot(sx-sy,2*(u*w+v*z)))/2);
}

export function panelLetters(text,width,height) {
  const candidates = [];
  for (const item of text) {
    const match = item.str.trim().match(/^(?:\(?([A-Ha-h])\)?[.:]?)$/);
    if (!match || item.x < -0.01*width || item.y < -0.04*height ||
        item.x > .91*width || item.y > .94*height) continue;
    const letter = match[1].toUpperCase();
    const repeatedGlyph = candidates.some(r=>r.letter===letter && Math.abs(r.x-item.x)<.5 && Math.abs(r.y-item.y)<.5);
    if (!repeatedGlyph) candidates.push({...item, letter});
  }
  if (candidates.length < 2 || candidates.length > 12 || !candidates.some(t=>t.letter==='A')) return [];
  const rows=[];
  for (const item of candidates.sort((left,right)=>left.y-right.y)) {
    const row=rows.find(r=>Math.abs(r[0].y-item.y)<Math.max(.025*height,.55*item.size));
    if (row) row.push(item); else rows.push([item]);
  }
  const ordered=rows.flatMap(r=>r.sort((left,right)=>left.x-right.x));
  if (ordered[0].letter!=='A' || ordered.length>8) return [];
  return ordered;
}

// Review similarly placed labels, without assuming every scientific layout is a grid.
// Family names are document content. Only aggregate counts leave this calculation.
export function lettering(letters,scale) {
  if(!letters.length)return null;
  const sizes=letters.map(item=>item.size*scale/MM_PER_PT);
  const families=new Set(letters.map(item=>item.family?.trim().toLowerCase()).filter(Boolean));
  const min=Math.min(...sizes),max=Math.max(...sizes);
  let baselineMm=0;
  // Limit baseline comparisons to close horizontal pairs of unrotated labels.
  // Intentionally staggered panels are never moved or counted as hard failures.
  for(let left=0;left<letters.length;left++)for(let right=left+1;right<letters.length;right++){
    const a=letters[left],b=letters[right];
    if(!Number.isFinite(a.baseline)||!Number.isFinite(b.baseline))continue;
    const line=Math.max(a.size,b.size);
    const gap=Math.abs(a.baseline-b.baseline);
    if(Math.abs(a.x-b.x)>2.5*line && gap<line*.55)baselineMm=Math.max(baselineMm,gap*scale);
  }
  return {families:families.size,min,max,baselineMm};
}

const finitePositive = value => Number.isFinite(value) && value > 0;
const snapUp = mm => Math.ceil(mm*10-EPS)/10;
const snapDown = mm => Math.floor(mm*10+EPS)/10;
export function audit(page, profile) {
  if (!validProfile(profile)) throw new Error('profile');
  if (!finitePositive(page.w) || !finitePositive(page.h)) throw new Error('dimensions');
  const scale = profile.width/page.w;
  let lower=0, upper=Infinity, minPt=Infinity, minDpi=Infinity;
  const issues=[], skip=new Set(page.review || []), images=[], type=[];
  const safeText=(page.text||[]).filter(t=>t.str.trim() && finitePositive(t.size));
  let smallest;
  for(const item of safeText) {
    const pt=item.size*scale/MM_PER_PT;
    if (pt<minPt) {minPt=pt;smallest=item}
    lower=Math.max(lower,profile.pt*MM_PER_PT*page.w/item.size);
    if(pt+EPS<profile.pt) type.push({...item,pt});
  }
  for (const image of page.images||[]) {
    if(!finitePositive(image.px)||!finitePositive(image.py)||!image.axes?.every(Number.isFinite)) {skip.add('images');continue}
    const pitch=pixelPitch(image);
    if(!finitePositive(pitch)) {skip.add('images');continue}
    const dpi=25.4/(pitch*scale);
    upper=Math.min(upper,25.4*page.w/(pitch*profile.dpi));
    const measured={...image,dpi,widthMM:Math.hypot(...image.axes.slice(0,2))*scale,
      neededX:Math.ceil(image.px*profile.dpi/dpi-EPS),neededY:Math.ceil(image.py*profile.dpi/dpi-EPS)};
    images.push(measured);
    minDpi=Math.min(minDpi,dpi);
    if (dpi+EPS<profile.dpi) issues.push({kind:'pixels',...measured});
  }
  if(type.length) issues.push({kind:'type',...smallest,pt:minPt,count:type.length,
    factor:profile.pt/minPt});
  if(!safeText.length) skip.add('text');
  const letters=panelLetters(safeText,page.w,page.h);
  const style=lettering(letters,scale);
  if(style && (style.families>1 || style.max-style.min>Math.max(.5,style.min*.1)))skip.add('letterStyle');
  if(style && style.baselineMm>.6)skip.add('baselines');
  const sequence=letters.map(t=>t.letter).join('');
  const expected='ABCDEFGH'.slice(0,letters.length);
  if(!sequence) skip.add('panels');
  else if(sequence!==expected) {
    let index=letters.findIndex((item,i)=>sequence.indexOf(item.letter)<i);
    if(index<0) index=letters.findIndex((item,i)=>item.letter!==expected[i]);
    issues.push({kind:'letters',...letters[index],sequence,expected});
  }
  const low=snapUp(Math.max(MIN_WIDTH,lower)), high=snapDown(Math.min(MAX_WIDTH,upper));
  const unknown=!images.length && !safeText.length;
  const compatible=low<=high && !unknown;
  const suggested=compatible ? Math.max(low,Math.min(high,profile.width)) : null;
  const interval={low,high,compatible,unknown,suggested,lower,upper:finitePositive(upper)?upper:null};
  return {page:page.number||1,format:page.format,width:profile.width,height:scale*page.h,
    minDpi:finitePositive(minDpi)?minDpi:null, minPt:finitePositive(minPt)?minPt:null,
    sample:!!page.sample,images,labels:sequence,expected,textCount:safeText.length,
    panelStyle:style,
    issues,review:[...skip],interval,decision:issues.length?'fix':skip.size?'review':'clear'};
}

// Plan only reversible actions. Never reconstruct pixels or infer a panel's scientific identity.
export function plan(page, profile) {
  const result=audit(page,profile);
  const trace=['policy', page.format==='PDF'?'readPdf':page.format==='SVG'?'readSvg':'readRaster',
    'measure', 'letters', 'bounds'];
  let next='done', proof=null;
  if (result.issues.length) {
    const goal=result.interval.suggested;
    if (goal!==null && goal!==profile.width) {
      const check=audit(page,{...profile,width:goal});
      if(!check.issues.some(issue=>issue.kind==='type'||issue.kind==='pixels')) {
        proof={width:goal,minPt:check.minPt,minDpi:check.minDpi,remaining:check.issues.length};
        next='resize';trace.push('simulate');
      }
    }
    if(!proof) next='source';
  } else if (result.review.length) next='review';
  if(page.sample && result.issues.length && !page.rebuilt) next='regenerate';
  trace.push(next);
  return {...result,next,trace,proof};
}

export function receipt(result, profile, source) {
  // Export measurements, not text snippets, filenames, browser data or file contents.
  const {issues,images,...rest}=result;
  const allowed=['kind','x','y','w','h','dpi','pt','px','py','widthMM','neededX','neededY','factor','count','sequence','expected'];
  const select=item=>Object.fromEntries(allowed.filter(key=>key in item).map(key=>[key,item[key]]));
  return {schema:'paperproof/1',rules:source,profile:{id:profile.id,width:profile.width,pt:profile.pt,dpi:profile.dpi},
    ...rest,images:images.map(select),issues:issues.map(select)};
}
