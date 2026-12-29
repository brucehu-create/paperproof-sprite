import {specimen,localRecipe,validRecipe} from './specimen.mjs';
import {inspect,readSvg} from './readers.mjs';
import {plan,receipt,validProfile} from './preflight.mjs';

const $=id=>document.getElementById(id);
let zh=(new URLSearchParams(location.search).get('lang')||navigator.language).toLowerCase().startsWith('zh');
const t=(en,cn)=>zh?cn:en;
const fmt=(n,d=1)=>Number(n.toFixed(d)).toString();
const dict={
  private:['Figures stay on this device','图片仅在本机处理'], open:['Open figure','打开图件'],
  heading:['Figure preflight','科研图表排印检查'],
  summary:['Image resolution, type size and panel labels at the selected print width.','按印刷宽度核对图像分辨率、字号和分图编号。'],
  preset:['Layout','版式'],draft:['Original','原图'],after:['Rebuilt','修订图'],back:['Example','示例'],
  reading:['Reading the figure…','正在读取图件…'],width:['Print width','印刷宽度'],results:['Preflight report','检查结果'],
  history:['Agent log & rules','检查过程与参数'],steps:['Inspection steps','检查步骤'],
  policy:['Print requirements','排印要求'],resolution:['Image detail','最低分辨率'],font:['Text size','最小字号'],
  reset:['Restore preset','恢复预设值'],filetypes:['Drop a PDF, SVG, PNG or JPEG here · Up to 18 MB','支持拖入 PDF、SVG、PNG、JPEG 文件，最大 18 MB。'],
  method:['Methods & privacy','检查方法与隐私'],drop:['Drop one figure to check it','松开鼠标，检查这张图'],receipt:['Save report','导出报告']
};
const errors={
  budget:['Neither example layout meets these limits. Adjust the settings or use a new source.','示例的两种版式均无法满足当前要求。请调整参数或更换源文件。'],
  unsafe:['This SVG contains links, scripts or unsupported elements. Export a static SVG with embedded PNG or JPEG images.','此 SVG 含外部链接、脚本或暂不支持的元素。请将位图嵌入静态 SVG 后重新导出。'],
  locked:['Password-protected PDF. Open an unlocked copy on your device.','这份 PDF 设有密码。请在本地解锁后重新打开。'],
  format:['Choose a valid PDF, SVG, PNG or JPEG.','请选择有效的 PDF、SVG、PNG 或 JPEG 文件。'],
  large:['The file is too large. Use a single figure under 18 MB and 35 megapixels.','图片过大。请将单幅文件控制在 18 MB 以内，单张位图不超过 3500 万像素。'],
  dimensions:['The file has no usable page size, or the aspect ratio exceeds 12:1.','无法确定图件尺寸，或长宽比超过支持范围。'],
  pdf:['The PDF reader is missing. The server owner needs to run python setup.py.','未加载 PDF 读取组件，请在服务端运行 python setup.py。'],
  one:['Please select only one figure at a time.','请一次选择一份文件。'],
  generic:['Could not read this file. The previous result is still shown. Try a fresh export.','无法读取此文件。下方保留上次结果，请重新导出后再试。']
};
const manual={
 text:['Check lettering in the source','核对原文件中的字号'],
 panels:['Panel letters need visual review','请人工核对分图编号'],
 symbols:['Reused shapes may contain outlined text','复用的图形中可能包含已转曲的文字'],
 letterStyle:['Panel labels use different type styles','分图编号的字体或字号不一致'],
 baselines:['Panel labels may be misaligned','同一行的分图编号可能未对齐'],
 images:['Inspect image masks and repeated bitmaps','需核实图像蒙版和重复嵌入的位图']
};
let configs,source,profile,page,result,original,file=null,serial=0,chosen=-1;
const cache=new Map();
let recipes={};
function hostedRecipe(){
  const preset=configs.find(item=>item.id===profile.id);
  if(!preset || ['width','pt','dpi'].some(key=>profile[key]!==preset[key]))return null;
  const recipe=recipes[profile.id];
  return validRecipe(recipe)&&Number.isFinite(recipe.expectedPt)&&Number.isFinite(recipe.expectedPpi)?recipe:null;
}
function element(tag,cls,text){
  const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
}
function updateAppearance(graphite) {
  document.documentElement.dataset.look=graphite?'graphite':'paper';
  const control=$('appearance');
  control.setAttribute('aria-pressed',String(graphite));
  control.setAttribute('aria-label',t('Dark interface','深色界面'));
  control.title=graphite?t('Use light interface','切换至浅色外观'):t('Use graphite interface','切换至深色外观');
}
function translate(){
  updateAppearance(document.documentElement.dataset.look==='graphite');
  document.documentElement.lang=zh?'zh-CN':'en';
  document.title=t('Paperproof · Figure preflight','Paperproof · 科研图表排印检查');
  for(const entry of document.querySelectorAll('[data-t]'))entry.textContent=t(...dict[entry.dataset.t]);
  $('locale').textContent=t('中文','EN');
  for(const [id,en,cn] of [['close','Close','关闭'],['mm','Print width in mm','印刷宽度，毫米'],['prev','Previous page','上一页'],['next','Next page','下一页'],['split','Compare versions','版本对照'],['privacy','Privacy','隐私说明'],['preset','Choose layout','选择排印版式']])$(id).setAttribute('aria-label',t(en,cn));
  $('preset').replaceChildren(...configs.map(p=>new Option(t(p.title,p.zh)+' · '+p.width+' mm',p.id)));
  $('preset').value=profile.id;
  const copy=[
    t('Your file is processed in this tab. There is no file upload, analytics script or remote model call. The page retrieves a shared print profile on startup. The Sprites GitHub connector reads one public JSON file. When that connection is unavailable, a bundled profile is clearly marked.','文件在当前浏览器标签页内处理。页面不上传图件，不使用访问统计或云端模型。启动时，服务器通过 Sprites 的 GitHub 连接器读取一个公开的排印规则文件。连接不可用时会标明采用随附规则。'),
    t('Paperproof is a deterministic agent. It chooses a reader, measures the page, finds a feasible print interval and tries a width change before recommending a new export. A green result covers the measured checks only. It is not a publication certificate.','程序按照文件格式选取读取方式，测量页面，计算可用宽度，再模拟调整后的结果。检查通过仅表示已测项目达到当前设定值，不能代替出版审核。'),
    t('Previews are fitted to the screen. Measurements use the entire printed page width, including margins. PPI = pixels ÷ printed inches. Font size is the transformed em size in points. Vector lines have no raster PPI. Embedded images are measured separately.','预览按屏幕大小缩放。排印宽度指包含白边的整个页面宽度。像素数除以印刷长度（英寸）即为有效分辨率。字号按变换后的字身高度折算为磅。矢量线条无位图分辨率，内嵌位图逐张计算。'),
    t('One PDF page at a time. Only readable text layers are measured. Outlined letters, masks, patterns, clipping, annotations and font substitution can affect visual results. Panel detection looks for stand-alone A–H labels in row order and is advisory. There is no OCR or scientific content review.','PDF 每次检查一页。只测量可读取的文字层。转曲文字、蒙版、图案、裁切、批注及字体替换均需人工核实。程序按从上到下、从左到右的顺序识别独立的 A 至 H 标签。程序不识别位图文字，也不判断研究结论。'),
    t('The example uses synthetic shapes. Rebuild regenerates it from its source. Your own file is never rewritten. Reports omit filenames, file contents and text snippets. The illustration is not experimental data.','示例由程序绘制，全部为模拟图形。仅示例可从源文件重新生成。个人文件不会被改写，报告不包含原图、文件名和正文片段。')
  ];
  $('infoText').replaceChildren(...copy.map(line=>element('p','',line)));
}
function error(code){
  $('warning').hidden=!code;
  $('warning').textContent=code?t(...(errors[code]||errors.generic)):'';
}
function busy(flag){
  $('busy').hidden=!flag;
  $('editor').setAttribute('aria-busy',String(flag));
  for(const id of ['save','act','prev','next','new','draft'])$(id).disabled=flag;
}
async function loadPage(input=null,number=1,rebuilt=false) {
  const ticket=++serial;
  error();busy(true);
  try{
    let loaded;
    if(input)loaded=await inspect(input,number);
    else {
      const key=rebuilt?[profile.id,profile.width,profile.pt,profile.dpi].join('/'):false;
      if(!cache.has(key)){
        const instruction=rebuilt?hostedRecipe():null;
        const svg=specimen(rebuilt,profile,instruction||localRecipe(profile));
        const rendered=await readSvg(svg);
        if(ticket!==serial)return;
        if(rebuilt) for(const k of cache.keys())if(k!==false)cache.delete(k);
        cache.set(key,{...rendered,sample:true,rebuilt,svg,instruction});
      }
      loaded=cache.get(key);
    }
    if(ticket!==serial)return;
    page=loaded;file=input;chosen=-1;
    if(!page.sample)original=null;
    const switched=$('preview').firstChild && $('preview').firstChild!==page.canvas;
    $('preview').replaceChildren(page.canvas);
    if(switched && motion.matches)page.canvas.animate([{opacity:.72},{opacity:1}],{duration:160,easing:'ease-out'});
    $('paper').style.maxWidth='min(920px, calc(clamp(330px, 48vh, 490px) * '+(page.w/page.h).toFixed(5)+'))';
  }catch(e){if(ticket===serial)error(e.message)}
  finally{if(ticket===serial){busy(false);if(page)render()}}
}
function infoRow(value,unit,label) {
  const group=element('div'),number=element('b');
  number.append(element('span','reading',value));
  if(unit)number.append(element('span','',unit));
  group.append(number,element('small','',label));return group;
}
function describe(issue) {
  if(issue.kind==='pixels'){
    const size=issue.neededX+' × '+issue.neededY+' px';
    return [t('Low image resolution','位图分辨率不足'),
      t('At '+fmt(issue.widthMM)+' mm, use a source of at least '+size+'.','印刷宽度 '+fmt(issue.widthMM)+' 毫米，原图至少需 '+size.replaceAll(' ','\u00a0')+'。')];
  }
  if(issue.kind==='type'){
    const frag=issue.str.slice(0,22)+(issue.str.length>22?'…':'');
    return [t('Small text · '+issue.count+' '+(issue.count===1?'label':'labels'),'字号偏小 · '+issue.count+' 处'),
      t('“'+frag+'” prints at '+fmt(issue.pt,2)+' pt. Increase it by '+Math.ceil((issue.factor-1)*100)+'% or more.','“'+frag+'”印刷后为 '+fmt(issue.pt,2)+' 磅，建议将原字号调大 '+Math.ceil((issue.factor-1)*100)+'%。')];
  }
  return [t('Check panel order','分图编号需核对'),
    t('Read '+issue.sequence.split('').join(' · ')+'. Check against '+issue.expected.split('').join(' · ')+'.','图中为 '+issue.sequence.split('').join('、')+'，预期顺序为 '+issue.expected.split('').join('、')+'。')];
}
function focusIssue(index) {
  chosen=index;
  for(const row of document.querySelectorAll('[data-n]')){
    const active=+row.dataset.n===index;
    row.classList.toggle('current',active);
    row.setAttribute('aria-pressed',String(active));
  }
  $('pins').querySelector('.region')?.remove();
  if(index<0)return;
  const issue=result.issues[index], box=element('div','region');
  const left=Math.max(0,100*issue.x/page.w-1.2),top=Math.max(0,100*issue.y/page.h-1.3);
  Object.assign(box.style,{left:left+'%',top:top+'%',width:Math.min(100-left,100*issue.w/page.w+2.4)+'%',height:Math.min(100-top,100*issue.h/page.h+2.6)+'%'});
  $('pins').prepend(box);
}
function issueRow(head,line,icon,kind,n=-1) {
  const row=element(n<0?'div':'button','finding '+kind),copy=element('span','copy');
  copy.append(element('strong','',head),document.createTextNode(line));
  row.append(element('span','index',icon),copy);
  if(n>=0){
    const item=result.issues[n],pin=element('button','pin',n+1);
    pin.setAttribute('aria-label',head+' · '+line);pin.title=line;
    const nearLeft=item.x<.075*page.w && item.w<.7*page.w;
    const x=100*(nearLeft?item.x+item.w:item.x)/page.w;
    pin.style.left='max(0px, min(100%, calc('+x+'% '+(nearLeft?'+':'-')+' 15px)))';
    pin.style.top=Math.max(2,Math.min(98,100*(item.y+Math.min(item.h*.5,page.h*.013))/page.h))+'%';
    pin.dataset.n=row.dataset.n=String(n);
    row.onclick=()=>focusIssue(chosen===n?-1:n);
    pin.onclick=()=>{focusIssue(n);row.scrollIntoView({block:'nearest'})};
    $('pins').append(pin);
  }
  $('issues').append(row);
}
// Show why text and bitmap requirements can pull in opposite directions.
function widthBands(i) {
  const host=$('band');host.replaceChildren();
  if(i.unknown)return;
  const domain=Math.max(225,Math.min(360,Math.ceil(Math.max(i.lower,i.upper||0)/25)*25+10));
  const pc=value=>Math.max(0,Math.min(100,value/domain*100));
  const heading=element('div','band-head',t('Width limits','宽度限制'));
  heading.append(element('span','',t('Target ','目标 ')+fmt(profile.width)+' mm'));
  host.append(heading);
  for(const [name,start,end,hint] of [
    [t('Type','文字'),i.lower,domain,i.lower?'≥ '+fmt(Math.ceil(i.lower*10-1e-8)/10)+' mm':null],
    [t('Image','位图'),0,i.upper,i.upper?'≤ '+fmt(Math.floor(i.upper*10+1e-8)/10)+' mm':null]
  ]){
    if(!hint)continue;
    const row=element('div','band-row'),bar=element('span','track');
    const fill=element('i'),cursor=element('em');
    fill.style.left=pc(start)+'%';fill.style.width=Math.max(0,pc(end)-pc(start))+'%';
    cursor.style.left=pc(profile.width)+'%';
    if(profile.width<start-1e-7||profile.width>end+1e-7)cursor.className='miss';
    bar.append(fill,cursor);row.append(element('span','',name),bar,element('span','',hint));host.append(row);
  }
}
const motion=matchMedia('(prefers-reduced-motion: no-preference)');
let lastReadingsAt=0;
function displayMeasurements(...rows){
  const host=$('numbers');
  const previous=Array.from(host.querySelectorAll('.reading'),node=>node.textContent);
  host.replaceChildren(...rows);
  const now=performance.now();
  if(motion.matches && previous.length && now-lastReadingsAt>95){
    host.querySelectorAll('.reading').forEach((node,index)=>{
      const before=previous[index];
      if(before===node.textContent)return;
      const distance=Number(node.textContent)<Number(before)?-6:6;
      node.animate([{transform:'translateY('+distance+'px)',opacity:.34},{transform:'translateY(0)',opacity:1}],
        {duration:190,easing:'cubic-bezier(.2,.8,.2,1)'});
    });
  }
  lastReadingsAt=now;
}
function findings(){
  $('pins').replaceChildren();$('issues').replaceChildren();
  const {interval:i,minDpi,minPt,labels,review,issues,decision,proof}=result;
  widthBands(i);
  const snapshot=page.sample && page.rebuilt && original && original.issues.length>0;
  const titles={
    fix:t(issues.length+' '+(issues.length===1?'issue':'issues'),issues.length+' 项待调整'),
    clear:t('Checks passed','已测项目通过'), review:t('Review needed','需人工核对')
  };
  $('status').dataset.verdict=decision;$('status').textContent=titles[decision];
  const labelValue=labels?labels.length===result.expected.length&&labels===result.expected?'A–'+labels.at(-1):labels:'—';
  displayMeasurements(
    infoRow(minDpi===null?'—':fmt(minDpi,0),minDpi===null?'':'ppi',t('Min. resolution','最低分辨率')),
    infoRow(minPt===null?'—':fmt(minPt,2),minPt===null?'':'pt',t('Min. type size','最小字号')),
    infoRow(labelValue,'',t('Panel labels','分图编号')));
  const range=fmt(i.low)+'–'+fmt(i.high)+' mm';
  let heading,note;
  if(i.unknown){
    heading=t('No measurable layer','缺少可测量的图层');
    note=t('Check the source document. Some exports convert all content to paths.','请检查源文件，部分导出方式会将文字全部转为路径。');
  }else if(!i.compatible){
    heading=t('No common print width','字号与分辨率无法同时满足要求');
    if(i.upper!==null&&i.lower>i.upper)
      note=t('Text needs at least '+fmt(i.low)+' mm. The bitmap needs '+fmt(i.high)+' mm or less. Rebuild at the source.','按最小字号计算，图宽至少为 '+fmt(i.low)+' 毫米。按位图分辨率计算，图宽应在 '+fmt(i.high)+' 毫米以内。');
    else note=t('No width from 30 to 220 mm meets your limits. Try a higher resolution source or larger text.','在 30 至 220 毫米范围内没有合适的宽度。请提高原图分辨率或增大字号。');
  }else if(proof){
    heading=t('Try '+fmt(proof.width)+' mm','建议宽度为 '+fmt(proof.width)+' 毫米');
    note=t('I checked the new width. It meets the measured size limits.'+(proof.remaining?' Panel order still needs review.':''),'已模拟该宽度，已测的分辨率和字号满足设定要求。'+(proof.remaining?'编号仍需人工核实。':''));
  }else{
    heading=snapshot&&decision==='clear'?t('Rechecked at '+fmt(profile.width)+' mm','已按 '+fmt(profile.width)+' 毫米复核'):t('Print range · '+range,'可用宽度 '+range);
    note=snapshot&&decision==='clear'?t('The source was redrawn and checked again. The measured range is '+range+'.','按示例源文件重新绘制并复核后，可用宽度为 '+range+'。'):
      t('Within this range, the measurable sizes meet your limits. Check any items marked for review.','在此范围内，已测项目符合要求。其余项目请对照原图核实。');
  }
  $('assessment').textContent=heading;$('note').textContent=note;
  issues.slice(0,12).forEach((issue,n)=>issueRow(...describe(issue),n+1,'warn',n));
  if(issues.length>12)issueRow(t('Additional issues','其余项目'),t('Save the report to see all measurements.','完整数值见导出的检查报告。'),'+','question');
  if(!issues.length){
    if(minDpi!==null)issueRow(t('Bitmap resolution','位图分辨率'),(snapshot&&original.minDpi?fmt(original.minDpi,0)+' → ':'')+fmt(minDpi,1)+' ppi · '+t('minimum ','下限 ')+profile.dpi+' ppi','✓','good');
    if(minPt!==null)issueRow(t('Readable text layer','文字层字号'),(snapshot&&original.minPt?fmt(original.minPt,2)+' → ':'')+fmt(minPt,2)+' pt · '+t('minimum ','下限 ')+profile.pt+' pt','✓','good');
    if(labels)issueRow(t('Panel order','分图顺序'),(snapshot?original.labels+' → ':'')+labels.split('').join(' · '),'✓','good');
  }
  for(const item of review){
    if(!(item in manual))continue;
    const tip=item==='text'?t('No measurable text. Outlines and image pixels do not reveal font size.','未发现可测文字。转曲文字和位图无法直接读取字号。'):
      item==='panels'?t('No reliable A–H sequence found. Ignore for a single panel.','未识别到可靠的 A 至 H 序列。单幅图可略过。'):
      item==='letterStyle'?t('Compare the extracted panel label fonts and sizes in the original.','请对照原图核实各分图编号的字体和字号。'):
      item==='baselines'?t('The largest baseline offset is '+fmt(result.panelStyle.baselineMm,2)+' mm. Check the intended layout.','编号基线的最大偏移为 '+fmt(result.panelStyle.baselineMm,2)+' 毫米，请核对排版。'):
      t('Some layers were excluded. Inspect the original.','部分对象未纳入测量，请核对原图。');
    issueRow(t(...manual[item]),tip,'?','question');
  }
  focusIssue(chosen>=issues.length?-1:chosen);
  const options={
    regenerate:t('Rebuild example & recheck','重绘示例并复核'),
    resize:t('Try '+fmt(proof?.width||0)+' mm','试用 '+fmt(proof?.width||0)+' 毫米'),
    source:t('See export targets','查看导出参数'),done:t('Open another figure','打开另一幅图'),
    review:t('Read review notes','查看核对说明')};
  $('act').textContent=page.sample&&page.rebuilt&&decision==='clear'?t('Save rebuilt SVG','保存修订图'):options[result.next];
  $('minor').textContent=page.sample?t('Synthetic example. Only this example can be rebuilt.','重绘仅适用于示例，导入的图件保持原样。'):t('Source files stay unchanged. Only this page was checked.','原文件未改动。结果只适用于当前页。');
}
function log() {
  const linked=source.mode==='connector';
  $('source').textContent=linked?'GitHub · '+source.blob.slice(0,7):t('Bundled rules','随附规则');
  $('mode').textContent=linked?t('Read on the Sprite via the GitHub connector','由 Sprite 通过 GitHub 连接器读取')+' · '+source.repo+' / rules/print.json · '+source.checked:
    t('Using the bundled file. No live GitHub check.','本次采用随附规则，未通过 GitHub 在线核验。')+' '+source.revision;
  $('limits').textContent=t('Adjust the example limits to your publisher’s instructions. The presets are illustrative.','请按目标期刊的投稿要求调整参数。预设值仅供演示。');
  const steps={
    policy:t('Select rules','选择规则')+' · '+profile.width+' mm, '+profile.dpi+' ppi, '+profile.pt+' pt',
    readSvg:t('Inspect SVG objects and embedded images.','读取 SVG 图元和内嵌位图。'),
    readRaster:t('Read native pixels, ignoring the stored DPI tag.','读取真实像素数，忽略文件中记录的 DPI 标签。'),
    readPdf:t('Inspect PDF page ','读取 PDF 页码 ')+(page.number||1),
    measure:t('Text runs measured','测得的文字片段')+' '+result.textCount+' · '+t('bitmaps','位图')+' '+result.images.length,
    letters:t('Read panel order','识别分图顺序')+' · '+(result.labels||t('inconclusive','无法确定')),
    bounds:t('Intersect width limits for type and images.','计算可同时满足字号和位图分辨率的宽度范围。'),
    simulate:t('Recheck projected width','复算拟用宽度')+' '+(result.proof?.width||0)+' mm',
    regenerate:t('Wait for approval to rebuild the sample from source.','等待确认是否按源文件重绘示例。'),
    resize:t('Offer the checked width without changing your file.','给出已复算的宽度，原文件保持不变。'),
    done:t('Measured checks pass. Verify content visually.','已测项目达到设定值，图中内容仍需人工核对。'),
    source:t('Request a revised source file.','需要调整并重新导出原图。'),
    review:t('Stop for human review.','等待人工核实。')
  };
  $('trace').replaceChildren(...result.trace.map(key=>element('li','',steps[key])));
  if(result.panelStyle){
    const {families,min,max}=result.panelStyle;
    const range=fmt(min,2)+(max-min>.005?'–'+fmt(max,2):'')+' pt';
    const count=families?t('Panel label font families · '+families,'识别出 '+families+' 种分图编号字体'):t('Font family unavailable','无法读取分图编号字体');
    $('trace').append(element('li','',count+' · '+range));
  }
  if(result.replay){
    const layout=result.replay.layout==='stack'?t('stacked panels','单列排列'):t('two by two','两行两列');
    $('trace').append(element('li','',t('Server plan','服务端排版方案')+' · '+layout+' · '+result.replay.pixels+' px · '+
      (result.replay.matched?t('Rechecked in this browser','浏览器复测结果与预期一致'):t('Measurements differ. Check the source.','复测值有差异，请核实源文件。'))));
  }
  const bit=result.images[0];
  $('calculation').textContent=bit?t('First embedded image','首幅位图')+' · '+bit.px+' × '+bit.py+' px · '+fmt(bit.widthMM,2)+' mm · '+fmt(bit.dpi,2)+' ppi':t('No bitmap measured. Vector shapes have no pixel density.','未测得位图。矢量图形本身没有像素密度。');
}
function render(){
  if(!page)return;
  $('filename').textContent=file?file.name:t('Example figure','示例图件');
  $('filename').title=$('filename').textContent;
  $('ext').textContent=page.format;
  $('split').hidden=!page.sample;$('sample').hidden=!!page.sample;
  $('pager').hidden=!(page.pages>1);
  $('page').textContent=(page.number||1)+' / '+(page.pages||1);
  $('prev').disabled=page.number<=1;$('next').disabled=page.number>=page.pages;
  $('draft').setAttribute('aria-pressed',String(!page.rebuilt));$('new').setAttribute('aria-pressed',String(!!page.rebuilt));
  $('scale').value=$('mm').value=profile.width;
  $('scale').style.setProperty('--pc',(profile.width-30)/190*100+'%');
  $('dpi').value=profile.dpi;$('pt').value=profile.pt;
  original=page.sample&&page.rebuilt&&cache.has(false)?plan(cache.get(false),profile):null;
  result=plan(page,profile);
  const instruction=hostedRecipe();
  if(instruction && page.instruction===instruction) {
    const {layout,pixels,expectedPt,expectedPpi}=instruction;
    const matched=Math.abs(expectedPt-result.minPt)<.01 && Math.abs(expectedPpi-result.minDpi)<.05;
    result.replay={layout,pixels,expectedPt,expectedPpi,matched};
    if(!matched&&result.decision==='clear'){
      result.decision='review';result.next='review';result.trace[result.trace.length-1]='review';
    }
  }
  findings();log();
}
function save(name,content,mime){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:mime}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
function bind(){
  $('appearance').onclick=()=>updateAppearance(document.documentElement.dataset.look!=='graphite');
  $('locale').onclick=()=>{zh=!zh;translate();render()};
  $('privacy').onclick=$('method').onclick=()=>$('info').showModal();
  $('close').onclick=()=>$('info').close();
  $('input').onchange=e=>{const selected=e.target.files[0];if(selected)loadPage(selected);e.target.value=''};
  $('pick').onclick=()=>$('input').click();
  $('prev').onclick=()=>loadPage(file,page.number-1);
  $('next').onclick=()=>loadPage(file,page.number+1);
  $('sample').onclick=$('draft').onclick=()=>loadPage();
  $('new').onclick=()=>loadPage(null,1,true);
  $('save').onclick=()=>{
    if(!result)return;
    const value=receipt(result,profile,source);
    if(original)value.before=receipt(original,profile,source);
    save('paperproof-page-'+result.page+'.json',JSON.stringify(value,null,2),'application/json');
  };
  $('act').onclick=()=>{
    if(page.sample&&page.rebuilt&&result.decision==='clear')return save('paperproof-rebuilt.svg',page.svg,'image/svg+xml');
    if(result.next==='regenerate')loadPage(null,1,true);
    else if(result.next==='resize')resize(result.proof.width);
    else if(result.next==='source'){$('details').open=true;$('details').scrollIntoView({block:'nearest'})}
    else if(result.next==='review')$('info').showModal();
    else $('input').click();
  };
  const resize=width=>{if(Number.isFinite(width)&&width>=30&&width<=220){profile.width=width;chosen=-1}render()};
  for(const element of document.querySelectorAll('[data-width]'))element.onclick=()=>resize(+element.dataset.width);
  $('scale').oninput=e=>resize(e.target.valueAsNumber);
  for(const id of ['mm','pt','dpi']){
    const field=$(id);
    field.onchange=()=>{
      const change={...profile,[id==='mm'?'width':id]:field.valueAsNumber};
      if(validProfile(change)&&field.checkValidity()){profile=change;chosen=-1}
      render();
    };
    field.onkeydown=e=>{if(e.key==='Enter')field.blur()};
  }
  $('preset').onchange=$('reset').onclick=()=>{
    profile={...configs.find(c=>c.id===$('preset').value)};chosen=-1;render();
  };
  let depth=0;
  document.addEventListener('dragenter',evt=>{evt.preventDefault();depth++;$('drop').hidden=false});
  document.addEventListener('dragover',evt=>evt.preventDefault());
  document.addEventListener('dragleave',()=>{depth=Math.max(0,depth-1);$('drop').hidden=!!(depth===0)});
  document.addEventListener('drop',evt=>{
    evt.preventDefault();depth=0;$('drop').hidden=true;
    const files=evt.dataTransfer.files;if(files.length!==1)return error('one');loadPage(files[0]);
  });
}

async function start(){
  const look=new URLSearchParams(location.search).get('look');
  updateAppearance(look==='graphite'||(!look&&matchMedia('(prefers-color-scheme: dark)').matches));
  try{
    const response=await fetch('./api/rules',{cache:'no-store',signal:AbortSignal.timeout(9500)});
    if(!response.ok) throw new Error('policy');
    const value=await response.json();
    if(!value.rules?.profiles?.length||!value.rules.profiles.every(validProfile))throw new Error('invalid');
    configs=value.rules.profiles;source=value.source;recipes=value.plans||{};
  }catch{
    configs=[{id:'spread',title:'Two columns',zh:'双栏图',width:170,pt:7,dpi:300}];
    source={mode:'bundled',revision:'local',status:'unavailable'};
  }
  profile={...configs[0]};translate();bind();
  await loadPage();
}
start();
