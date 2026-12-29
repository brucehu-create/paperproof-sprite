# Paperproof

[Watch the 27-second demo](https://github.com/brucehu-create/paperproof-sprite/raw/refs/heads/main/examples/Paperproof-demo.mp4) · [Download the offline app](https://github.com/brucehu-create/paperproof-sprite/raw/refs/heads/main/examples/Paperproof-offline.zip)

At 85 mm, the bitmap in panel B clears 300 ppi but the smallest label shrinks to 2.41 pt. At 170 mm, neither passes. Paperproof is a personal preflight agent that checks whether any print width can satisfy both requirements. When it needs a new layout, it can rebuild the example from source and measure the result.

To try it without a server, unzip the download and open `Paperproof.html` in Chrome or Edge. The offline copy includes the print profiles and PDF reader. It sends no network requests and does not demonstrate a live connector. Choose English or Chinese in the toolbar. The half-circle switches between paper and graphite without recolouring the figure.

![Synthetic four-panel illustration with three flagged regions](examples/original.png)

### Try the example

1. Start with **Two columns** at 170 mm. Select each of the three numbered pins. The image in B has only 480 pixels across 68 mm. The time label would print at 4.82 pt. Two panels are marked C.
2. Try 85 mm. Resolution doubles, but the small label shrinks to 2.41 pt. To reach 7 pt the original needs 247.0 mm, while 300 ppi requires at most 101.6 mm. No width satisfies both requirements.
3. Return to 170 mm and choose **Rebuild example & recheck**. The source redraws the pattern on a new grid and regenerates the labels. A fresh SVG reading checks the result. Save the SVG and open it again, or [inspect a local example report](examples/report.json).
4. Switch to **Single column**, choose **Original**, then rebuild. The agent tries a two-by-two grid, rejects its type budget and stacks the panels instead. Expand **Agent log & rules** to see the checks.

| At 170 mm | Lowest resolution | Smallest type | Panel order |
| --- | ---: | ---: | --- |
| Original | 179.3 ppi | 4.82 pt | A B C C |
| New source export | 597.6 ppi | 7.23 pt | A B C D |

Only the synthetic illustration has a source generator. For your own PDFs, SVGs, PNGs and JPEGs the agent can simulate a new width or give export targets. It never rewrites the original file.

### Where the agent runs

On 29 December at 08:02 UTC, the private Sprite fetched the [four print profiles](https://github.com/brucehu-create/paperproof-sprite/blob/94517ddf20efd82d34dc78bcf7c718505ce76c2f/rules/print.json) through the GitHub connector. The [recorded check](examples/connector-check.json) contains the returned Git blob ID and the layout selected for each profile. All four plans matched an independent run of the planner on the same rules. The video demonstrates the browser workflow with bundled profiles. The check records a single server run.

* A Fly.io Sprite runs [the policy reader](server.py) and [the layout planner](planner.py). The GitHub connector reads the versioned [print profiles](rules/print.json). On refresh, the planner tries alternative arrangements under the type and pixel budgets of each profile. A change to a profile changes these plans without a deployment.
* The browser reads one page in memory. It derives a lower width bound from type and an upper bound from bitmaps. It remeasures a candidate at a tenth of a millimetre before proposing a size change. If the two bounds conflict, it asks for a source edit. For the built-in example, it can execute the server plan on approval and compare an independent measurement with the forecast.
* The decision loop is deterministic and requires no model subscription. The sample consists of synthetic curves and a procedural colour field. It contains no study data.

**How to verify the connector.** Check `/api/rules` for `source.mode` equal to `connector`, the rules blob ID and the check time. The same ID appears in the agent log. A live result can be cached for 20 minutes. An unavailable or unconfigured connection uses bundled profiles and retries on a request after 90 seconds. A bundled result does not establish a live connection. Offline and custom settings use the local planner.

To reproduce the layout choices without a Sprite, run `git rev-parse HEAD:rules/print.json` in this checkout and compare the output to the recorded blob. Then run

```sh
python -c "import json,planner,pathlib; rules=json.loads(pathlib.Path('rules/print.json').read_bytes()); print({k:v['layout'] for k,v in planner.plan_profiles(rules).items()})"
```

### Run on your computer

Use Python 3.11+ and a recent Chromium-based browser. From the repository root run

```sh
python setup.py
python server.py
```

Open [localhost on port 8080](http://127.0.0.1:8080/). The first command downloads Mozilla PDF.js 6.5.438 from npm, verifies the pinned archive digest and copies two modules and the Apache 2.0 license. An already downloaded archive works with `python setup.py path/to/pdfjs-dist-6.5.438.tgz`. Only PDF support needs the dependency when running the server.

For a standalone copy, run `python offline.py Paperproof.html` after setup. Open the resulting file directly. The offline bundle embeds the reader and disables network connections.

### Reproduce the checks

```sh
node --test tests/preflight.test.mjs
python -m unittest discover -s tests
```

The standard tests use Node 22 and Python with no installed packages. They cover contradictory limits, bounding calculations, a 315-case sweep, skipped checks, report contents, server planning and simulated connector states. For the optional browser test, install Playwright, Pillow and ReportLab in an isolated environment, run `python -m playwright install chromium` or set `CHROME_PATH` to a local Chrome binary, then run `python tests/browser_check.py` after setup. The test creates its own two-page PDF and image fixtures and checks both hosted and offline modes.

### Deploy on a Sprite

1. On a computer with Fly CLI and a Sprite, run `python setup.py` and `python bundle.py`. The resulting archive contains only 13 runtime files. See [Fly's quickstart](https://docs.fly.io/sprites/quickstart).
2. Configure a [GitHub connector](https://docs.fly.io/sprites/sprites-2/connectors) for that Sprite. Only a read of `/repos/brucehu-create/paperproof-sprite/contents/rules/print.json?ref=main` is needed. Check the connection with `fly sprites connectors find github -s YOUR_SPRITE`. The service discovers the gateway inside the Sprite. It supplies no personal token or authorization header.
3. Copy the archive into a fresh application directory on the Sprite, unpack it and run `python3 -B server.py` there as an HTTP service with `PAPERPROOF_HOST=0.0.0.0` and port 8080. Verify the private URL and connector result before making a demo public.

### Interpretation and privacy

Widths refer to the full page including its margins. Ppi is computed from the placed pixel size. The largest scale of the placement matrix handles rotated, sheared and stretched bitmaps conservatively. Font size is estimated from transformed type height. The label heuristic looks for standalone A–H in reading order. It suggests a visual review when panel labels use multiple reported families, their sizes differ by more than both 0.5 pt and 10%, or nearby horizontal labels have a baseline offset above 0.6 mm. These are local heuristics. PDF readers may return generic font families. The report omits font family names. Check clipping, masks, outlined text, substitutions and scientific content by eye. There is no OCR. The profiles illustrate common layout constraints. Follow the requirements of your publisher.

The service accepts no figure uploads. The browser requests the application and rules, then inspects files locally. The JSON report omits filenames, document text and image bytes. It still includes geometry, measurement results and detected panel letters. Review it before sharing.

Built during Fly.io Hack-mas 2026 with OpenAI Codex assistance in implementation, testing and documentation. Third-party PDF.js files installed by the setup script carry [Mozilla's Apache 2.0 license](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
