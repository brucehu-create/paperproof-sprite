"""Paperproof. Serve a bounded set of files plus one read-only rule source."""
import base64
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
from threading import Lock
from time import monotonic
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

from planner import plan_profiles

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / 'public'
RULE_FILE = ROOT / 'rules' / 'print.json'
REPO = 'brucehu-create/paperproof-sprite'
RESOURCE = '/repos/' + REPO + '/contents/rules/print.json?ref=main'
CACHE_SECONDS = 1200
STATIC = {
    '/': 'index.html', '/index.html': 'index.html', '/app.css': 'app.css',
    '/app.mjs': 'app.mjs', '/readers.mjs': 'readers.mjs', '/preflight.mjs': 'preflight.mjs',
    '/specimen.mjs': 'specimen.mjs', '/mark.svg': 'mark.svg',
    '/vendor/pdf.min.mjs': 'vendor/pdf.min.mjs',
    '/vendor/pdf.worker.min.mjs': 'vendor/pdf.worker.min.mjs',
    '/vendor/LICENSE': 'vendor/LICENSE',
}
MIME = {'.html':'text/html; charset=utf-8','.css':'text/css','.mjs':'text/javascript',
        '.svg':'image/svg+xml'}
CSP = ("default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; "
       "script-src 'self'; worker-src 'self' blob:; connect-src 'self'; "
       "img-src blob: data: 'self'; style-src 'self' 'unsafe-inline'; font-src blob: data: 'self'")

def validate(data):
    # The connector is a data source, never a source of markup, executable code or URLs.
    if (not isinstance(data,dict) or set(data) != {'schema','revision','profiles'}
        or type(data['schema']) is not int or data['schema'] != 1):
        raise ValueError('schema')
    if not isinstance(data['revision'],str) or not re.fullmatch(r'\d{4}\.\d{2}\.\d{2}(?:\.\d{1,3})?', data['revision']):
        raise ValueError('revision')
    items = data['profiles']
    if not isinstance(items,list) or not 1 <= len(items) <= 10:
        raise ValueError('profile count')
    seen=set()
    for item in items:
        if not isinstance(item,dict) or set(item) != {'id','width','pt','dpi','title','zh'}:
            raise ValueError('shape')
        if not re.fullmatch('[a-z0-9-]{1,24}',item['id']) or item['id'] in seen:
            raise ValueError('id')
        seen.add(item['id'])
        for key,lower,upper in [('width',30,220),('pt',3,20),('dpi',72,2400)]:
            val = item[key]
            if type(val) not in (int,float) or not math.isfinite(val) or not lower <= val <= upper:
                raise ValueError(key)
        for key in ('title','zh'):
            if not re.fullmatch(r'[\w .()/–-]{1,36}',item[key]):
                raise ValueError(key)
    return data

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def discover():
    executable=shutil.which('sprite-env')
    if not executable:
        return None
    response = subprocess.run([executable,'connectors','find','github'], check=True, capture_output=True,
                              timeout=3, text=True, encoding='utf-8')
    return json.loads(response.stdout)

def read_connector(gateway):
    parsed=urlsplit(gateway)
    # Sprites 2 provides a link-local HTTP gateway. Sprites 1 uses the HTTPS endpoint.
    supported = {('http','sprite.internal'), ('https','api.sprites.dev')}
    if ((parsed.scheme,parsed.netloc) not in supported
        or parsed.query or parsed.fragment or '..' in parsed.path
        or not re.fullmatch(r'/v1/gateway/github/[a-zA-Z0-9._-]+/?', parsed.path)):
        raise ValueError("Unrecognized Sprites gateway")
    url=gateway.rstrip('/')+RESOURCE
    # The gateway authenticates the calling Sprite. No user input, files, secrets or auth header.
    req=Request(url,headers={'Accept':'application/vnd.github+json','User-Agent':'paperproof-sprite/1'})
    with build_opener(ProxyHandler({}),NoRedirect()).open(req,timeout=4) as res:
        raw=res.read(32769)
    if len(raw)>32768:
        raise ValueError('size')
    return json.loads(raw)

def resolve(find=discover, fetch=read_connector):
    fallback=validate(json.loads(RULE_FILE.read_bytes()))
    state='offline'
    try:
        info=find()
        if info is not None:
            state=info.get('match')
            if state=='connected':
                result=fetch(info['connector']['gateway_base_url'])
                if (result.get('encoding')!='base64' or result.get('path')!='rules/print.json'
                    or not re.fullmatch('[a-f0-9]{40,64}',result.get('sha',''))):
                    raise ValueError('unexpected resource')
                raw=base64.b64decode(''.join(result['content'].split()),validate=True)
                data=validate(json.loads(raw))
                return {'rules':data,'source':{'mode':'connector','repo':REPO,'revision':data['revision'],
                    'blob':result['sha'],'checked':datetime.now(timezone.utc).isoformat(timespec='seconds')}}
            if state not in ('available','restricted','none'):
                state='unavailable'
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, AttributeError, KeyError, OverflowError, RecursionError):
        # Neither a gateway URL nor the provider's error body belongs in public logs.
        state='unavailable'
    return {'rules':fallback,'source':{'mode':'bundled','status':state,'revision':fallback['revision']}}

class PolicyCache:
    def __init__(self):
        self.lock=Lock()
        self.deadline=0
        self.payload=None
    def get(self):
        with self.lock:
            if self.payload is None or monotonic() >= self.deadline:
                result=resolve()
                result['plans']=plan_profiles(result['rules'])
                self.payload=json.dumps(result,ensure_ascii=False).encode()
                self.deadline=monotonic()+(CACHE_SECONDS if result['source']['mode']=='connector' else 90)
            return self.payload

POLICY=PolicyCache()
class Web(BaseHTTPRequestHandler):
    server_version='Paperproof'
    sys_version=''
    def setup(self):
        super().setup()
        self.connection.settimeout(15)
    def log_message(self,*args):
        pass
    def reply(self, status, content, mime='text/plain', cache='no-store'):
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control',cache)
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',CSP)
        self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
        self.send_header('Content-Length',str(len(content)))
        self.end_headers()
        if self.command!='HEAD':
            self.wfile.write(content)
    def do_GET(self):
        route=self.path.partition('?')[0]
        if route=='/api/rules':
            return self.reply(200,POLICY.get(),'application/json; charset=utf-8')
        if route=='/health':
            return self.reply(200,b'ready\n')
        if route not in STATIC:
            return self.reply(404,b'Not found')
        path=PUBLIC / STATIC[route]
        if not path.is_file():
            return self.reply(404,b'Run python setup.py to enable the local PDF reader.')
        cache='public, max-age=3600' if route.startswith('/vendor/') else 'no-cache'
        return self.reply(200,path.read_bytes(),MIME.get(path.suffix,'text/plain'),cache)
    do_HEAD=do_GET
    def do_POST(self):
        self.close_connection=True
        self.reply(405,b'No uploads. Open this file in your browser instead.')

if __name__=='__main__':
    bind=os.environ.get('PAPERPROOF_HOST','127.0.0.1')
    port=int(os.environ.get('PORT','8080'))
    print(f'Paperproof listening on {bind}:{port}',flush=True)
    ThreadingHTTPServer((bind,port),Web).serve_forever()
