"""Build one double-clickable file, including the verified PDF reader, for private use."""
from base64 import b64encode
from pathlib import Path
import html
import json
import sys

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / 'public'

def build(destination):
    page=(PUBLIC/'index.html').read_text(encoding='utf-8')
    rules=json.loads((ROOT/'rules/print.json').read_text(encoding='utf-8'))
    source={'rules':rules,'source':{'mode':'bundled','status':'offline','revision':rules['revision']}}
    csp=("default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; "
         "img-src data: blob:; script-src 'unsafe-inline' blob:; worker-src blob:; "
         "style-src 'unsafe-inline'; font-src data: blob:")
    page=page.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+csp+'">')
    page=page.replace('./mark.svg','data:image/svg+xml;base64,'+b64encode((PUBLIC/'mark.svg').read_bytes()).decode())
    page=page.replace('<link rel="stylesheet" href="./app.css">','<style>'+(PUBLIC/'app.css').read_text(encoding='utf-8')+'</style>')
    payload={}
    for path in ['vendor/pdf.min.mjs','vendor/pdf.worker.min.mjs','preflight.mjs','specimen.mjs','readers.mjs','app.mjs']:
        module=(PUBLIC/path).read_text(encoding='utf-8')
        if path=='app.mjs':
            start=module.index("    const response=await fetch('./api/rules'")
            end=module.index('    if(!value.rules?',start)
            module=module[:start]+'    const value='+json.dumps(source,ensure_ascii=True)+';\n'+module[end:]
        if path=='readers.mjs':
            module=module.replace("new URL('./vendor/pdf.worker.min.mjs',import.meta.url).href","'./vendor/pdf.worker.min.mjs'")
        payload[path]=b64encode(module.encode()).decode('ascii')
    bundle="""const files=__PAYLOAD__;
const urls=new Map();
for(const [name,encoded] of Object.entries(files)){
  let src=new TextDecoder().decode(Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0)));
  if(!name.startsWith('vendor/')){
    for(const [path,url] of urls)src=src.replaceAll("'./"+path+"'","'"+url+"'");
  }
  const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
  urls.set(name,url);
}
await import(urls.get('app.mjs'));""".replace('__PAYLOAD__',json.dumps(payload))
    license_text=(PUBLIC/'vendor/LICENSE').read_text(encoding='utf-8')
    page=page.replace('<script type="module" src="./app.mjs"></script>',
                      '<script type="module">'+bundle+'</script>')
    page=page.replace('</main>','<details><summary>Mozilla PDF.js · Apache License 2.0</summary><pre style="overflow:auto;padding:15px">'+html.escape(license_text)+'</pre></details></main>')
    destination.write_text(page,encoding='utf-8')
    print("Offline bundle:",destination.name,destination.stat().st_size,"bytes")

if __name__=='__main__':
    build(Path(sys.argv[1]) if len(sys.argv)>1 else Path("Paperproof.html"))
