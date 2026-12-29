import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audit, plan, receipt, parseWidth, panelLetters, pixelPitch, validProfile } from '../public/preflight.mjs';

const profile={id:'spread', width:170, pt:7, dpi:300};
const approx=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-6, String(value));

function example(repaired=false) {
  const labels=Array.from(repaired?'ABCD':'ABCC', (str,index)=>({
    str, x:28+490*(index%2), y:26+319*Math.floor(index/2), size:28, w:21, h:31
  }));
  return {format:'SVG',sample:true,rebuilt:repaired,w:1000,h:660,
    text:[...labels,{str:'private note',size:repaired?15:10,x:245,y:299,w:50,h:11}],
    images:[{x:558,y:76,w:400,h:180,px:repaired?1600:480,py:repaired?720:216,axes:[400,0,0,180]}]};
}

test('a width change cannot improve resolution and legibility together',()=>{
  const result=plan(example(),profile);
  assert.equal(result.next,'regenerate');
  assert.equal(result.decision,'fix');
  assert.deepEqual(result.issues.map(item=>item.kind),['pixels','type','letters']);
  assert.deepEqual([result.labels,result.expected],['ABCC','ABCD']);
  assert.deepEqual([result.issues[2].x,result.issues[2].y],[518,345]);
  assert.deepEqual([result.images[0].neededX,result.images[0].neededY],[804,362]);
  assert.deepEqual([result.interval.low,result.interval.high,result.interval.compatible],[247,101.6,false]);
  approx(result.minPt,4.8188976378);
  approx(result.minDpi,179.294117647);
  const half=audit(example(),{...profile,width:85});
  approx(half.minDpi,2*result.minDpi);
  approx(half.minPt,result.minPt/2);
  assert.equal(plan({...example(),sample:false},profile).next,'source');
});

test('a fresh reading of the rebuilt source meets the two-column limits',()=>{
  const result=plan(example(true),profile);
  assert.equal(result.decision,'clear');
  assert.equal(result.labels,'ABCD');
  assert.equal(result.next,'done');
  assert.deepEqual(result.review,[]);
  approx(result.minPt,7.2283464567);
  approx(result.minDpi,597.647058823);
  assert.deepEqual([result.interval.low,result.interval.high],[164.7,220]);
});

test('the proposed size is measured again and missing information stays visible',()=>{
  const bitmap={format:'PNG',w:450,h:225,images:[{axes:[450,0,0,225],px:450,py:225}]};
  const result=plan(bitmap,profile);
  assert.equal(result.next,'resize');
  assert.equal(result.proof.width,38.1);
  approx(result.proof.minDpi,300);
  const after=plan(bitmap,{...profile,width:result.proof.width});
  assert.equal(after.decision,'review');
  assert.deepEqual(after.review,['text','panels']);
  assert.equal(after.minPt,null);
  assert.equal(after.minDpi,result.proof.minDpi);
  assert.equal(after.next,'review');
});

test('width simulation never claims it corrected panel order',()=>{
  const page={...example(true),sample:false};
  page.text[3].str='C';
  const result=plan(page,{...profile,width:120});
  assert.equal(result.proof.width,164.7);
  assert.equal(result.proof.remaining,1);
  const repeat=audit(page,{...profile,width:result.proof.width});
  assert.deepEqual(repeat.issues.map(item=>item.kind),['letters']);
});

test('rotation and non-uniform placement preserve the limiting resolution',()=>{
  const bitmap={px:400,py:100};
  approx(pixelPitch({...bitmap,axes:[200,0,0,100]}),1);
  approx(pixelPitch({...bitmap,axes:[0,200,-100,0]}),1);
  approx(pixelPitch({...bitmap,axes:[400,0,100,100]}),(1+Math.sqrt(5))/2);
});

test('blank pages, partial image data and unmeasured text require review',()=>{
  const page={format:'PDF',w:612,h:792,number:3,images:[{px:10,py:0}]};
  const reading=plan(page,profile);
  assert.equal(reading.page,3);
  assert.equal(reading.decision,'review');
  assert.equal(reading.interval.unknown,true);
  assert.equal(reading.interval.suggested,null);
  assert.deepEqual(reading.review,['images','text','panels']);
  assert.equal(plan({...example(true),review:['images']},profile).decision,'review');
});

test('panel candidates use row order, ignore coincident copies and omit ambiguous sets',()=>{
  const labels=example(true).text.slice(0,4);
  const cells=[labels[2],{...labels[1],str:'(b)'},labels[3],labels[0],labels[0]];
  assert.deepEqual(panelLetters(cells,1000,660).map(item=>item.letter),['A','B','C','D']);
  assert.deepEqual(panelLetters(labels.slice(1),1000,660),[]);
  assert.deepEqual(panelLetters([labels[0]],1000,660),[]);
});

test('reports omit the filename, extracted words and original image bytes',()=>{
  const page=example();
  page.images[0].bytes='private raster';
  page.filename='private file.svg';
  const report=receipt(plan(page,profile),profile,{mode:'bundled'});
  assert.doesNotMatch(JSON.stringify(report),/private|filename|bytes|str"/);
  assert.equal(report.issues[1].count,1);
  assert.equal(report.schema,'paperproof/1');
});

test('numeric limits include boundary values and reject unphysical sizes',()=>{
  assert.equal(parseWidth('30'),30);
  assert.equal(parseWidth(220),220);
  for(const value of ['-1',0,29.9,220.1,'abc',Infinity]) assert.throws(()=>parseWidth(value));
  for(const patch of [{pt:0},{dpi:NaN},{width:'170'}]) assert.ok(!validProfile({...profile,...patch}));
  assert.throws(()=>audit({...example(),w:0},profile));
});

test('every proposed tenth of a millimetre satisfies the measured scale constraints',()=>{
  let proposals=0;
  for(const dpi of [150,300,600]) for(const pt of [6,7,8]) {
    for(const width of [30,55,85,116,170,180,220]) for(const px of [400,600,800,1600,2400]) {
      const page={...example(true),sample:false};
      Object.assign(page.images[0],{px,py:px*.45});
      const settings={...profile,dpi,pt,width};
      const result=plan(page,settings);
      if(result.next==='resize') {
        proposals++;
        const verify=audit(page,{...settings,width:result.proof.width});
        assert.equal(verify.decision,'clear');
        approx(result.proof.width*10,Math.round(result.proof.width*10));
      } else if(result.next==='source') {
        assert.equal(result.interval.compatible,false);
      }
    }
  }
  assert.ok(proposals>30);
});

test('inconsistent panel type leads to human review without exporting family names',()=>{
  const page=example(true);
  for(const item of page.text.slice(0,4))item.family='Private typeface';
  page.text[3].family='Different typeface';
  const result=plan(page,profile);
  assert.equal(result.decision,'review');
  assert.deepEqual(result.review,['letterStyle']);
  assert.equal(result.panelStyle.families,2);
  assert.doesNotMatch(JSON.stringify(receipt(result,profile,{mode:'bundled'})),/typeface/);
  page.text[3].family='Private typeface';
  page.text[3].size=24;
  assert.deepEqual(plan(page,profile).review,['letterStyle']);
});

test('only close horizontal pairs are compared for panel baseline shifts',()=>{
  const page=example(true);
  for(const item of page.text.slice(0,4))item.baseline=item.y+20;
  assert.equal(plan(page,profile).panelStyle.baselineMm,0);
  page.text[1].baseline+=5;
  const shifted=plan(page,profile);
  approx(shifted.panelStyle.baselineMm,.85);
  assert.deepEqual(shifted.review,['baselines']);
  assert.equal(shifted.decision,'review');
  page.text[1].baseline=null;
  assert.deepEqual(plan(page,profile).review,[]);
});

test('a request beyond the example artwork budget goes to manual review',async()=>{
  const {localRecipe,validRecipe,specimen}=await import('../public/specimen.mjs');
  const narrow=localRecipe({...profile,width:85});
  assert.equal(narrow.layout,'stack');
  assert.ok(validRecipe(narrow));
  assert.ok(!validRecipe({...narrow,pixels:-1}));
  const extreme={width:30,pt:20,dpi:2400};
  assert.equal(localRecipe(extreme).layout,'manual');
  assert.throws(()=>specimen(true,extreme),/budget/);
});
