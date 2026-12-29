"""Optional end-to-end check using synthetic files. No connector or live network required."""
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import json
import os
import sys
from unittest.mock import patch

from playwright.sync_api import sync_playwright
from PIL import Image
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import offline
import server


def fixtures(directory):
    bitmap = Image.new('RGB',(450,225),'#197777')
    bitmap.save(directory/'example.jpg',quality=96)
    bitmap.save(directory/'example.png',dpi=(600,600))
    pdf = Canvas(str(directory/'figure.pdf'),pagesize=(510,330),invariant=True)
    for page,labels in enumerate(('ABCC','ABCD')):
        pdf.setFont('Helvetica-Bold',14)
        for index,letter in enumerate(labels):
            pdf.drawString(20+250*(index%2),302-(index//2)*150,letter)
        if page == 0:
            pdf.drawImage(ImageReader(bitmap),50,170,204,102)
            pdf.saveState()
            pdf.translate(300,175)
            pdf.scale(2,2)
            pdf.drawImage(ImageReader(bitmap),0,0,90,45)
            pdf.restoreState()
        pdf.setFont('Helvetica',5 if page == 0 else 10)
        pdf.drawString(55,158,'Illustration')
        pdf.showPage()
    pdf.save()


def exercise(browser, address, mode, directory):
    tab = browser.new_page(viewport={'width':1340,'height':900}, locale='en-US')
    tab.set_default_timeout(10000)
    errors,requests = [],[]
    tab.on('pageerror',lambda message:errors.append(str(message)))
    tab.on('request',lambda request:requests.append((request.method,request.url)))
    tab.goto(address)

    def verdict(expected):
        tab.wait_for_selector('#editor[aria-busy=false]')
        assert not tab.is_visible('#warning'),tab.inner_text('#warning')
        assert tab.get_attribute('#status','data-verdict') == expected,tab.inner_text('#status')

    def download(button,filename):
        with tab.expect_download() as event:
            tab.click(button)
        event.value.save_as(directory/filename)
        return directory/filename

    verdict('fix')
    assert tab.locator('.pin').count() == 3
    pixels = tab.eval_on_selector('#preview canvas','el=>el.toDataURL()')
    tab.click('#appearance')
    assert tab.get_attribute('html','data-look') == 'graphite'
    assert pixels == tab.eval_on_selector('#preview canvas','el=>el.toDataURL()')
    tab.click('#appearance')
    assert tab.get_attribute('html','data-look') == 'paper'
    tab.locator('.pin').last.click()
    assert tab.locator('#pins .region').count() == 1
    for target in ['column','line','a4','spread']:
        tab.select_option('#preset',target)
        tab.click('#draft')
        verdict('fix')
        tab.click('#act')
        verdict('clear')
        value = json.loads(download('#save','result.json').read_bytes())
        assert value['labels']=='ABCD' and value['before']['labels']=='ABCC'
        assert 'Time (min)' not in str(value)
        if mode=='hosted':
            assert value['replay']['matched'] is True
        else:
            assert 'replay' not in value
    tab.set_input_files('#input',download('#act','rebuilt.svg'))
    verdict('clear')
    tab.set_input_files('#input',directory/'figure.pdf')
    verdict('fix')
    assert '168' in tab.inner_text('#numbers')
    assert tab.inner_text('#page')=='1 / 2'
    tab.click('#next')
    verdict('clear')
    tab.click('#prev')
    verdict('fix')
    for name in ['example.png','example.jpg']:
        tab.set_input_files('#input',directory/name)
        verdict('fix')
        assert '67' in tab.inner_text('#numbers')
        tab.click('#act')
        verdict('review')
        assert float(tab.input_value('#mm'))==38.1
        tab.click('[data-width="170"]')
    mixed = b'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="360"><text font-size="24" font-family="Arial" x="20" y="42">A</text><text font-family="Georgia" font-size="24" x="540" y="47">B</text></svg>'
    tab.set_input_files('#input',{'name':'labels.svg','mimeType':'image/svg+xml','buffer':mixed})
    verdict('review')
    assert 'different type styles' in tab.inner_text('#issues')
    assert 'misaligned' in tab.inner_text('#issues')
    report = json.loads(download('#save','mixed.json').read_bytes())
    assert sorted(report['review']) == ['baselines','letterStyle']
    assert not any(fragment in str(report) for fragment in ['Arial','Georgia','labels.svg'])
    tab.click('#locale')
    assert '科研图表' in tab.inner_text('h1')
    assert not errors,errors
    assert all(verb=='GET' and (not url.startswith('http') or
               (mode=='hosted' and url.startswith(address))) for verb,url in requests)
    tab.close()
    print(mode,'passed. No external requests.')


def main():
    service = server.ThreadingHTTPServer(('127.0.0.1',0), server.Web)
    thread = Thread(target=service.serve_forever,daemon=True)
    thread.start()
    try:
        with TemporaryDirectory() as root, sync_playwright() as playwright, \
             patch.object(server,'resolve',return_value=server.resolve(lambda:None)):
            directory = Path(root)
            fixtures(directory)
            offline.build(directory/'Paperproof.html')
            browser = playwright.chromium.launch(executable_path=os.getenv('CHROME_PATH'),headless=True)
            try:
                exercise(browser,(directory/'Paperproof.html').as_uri(),'offline',directory)
                exercise(browser,f'http://127.0.0.1:{service.server_port}/','hosted',directory)
            finally:
                browser.close()
    finally:
        service.shutdown()
        service.server_close()
        thread.join(timeout=2)


if __name__=='__main__':
    main()
