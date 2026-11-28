#!/usr/bin/env python3
# Copyright (c) 2026 Gian Paolo Franceschini. All rights reserved.
# [Codex] Actual static PWA gate. No mock, no build, no public server.
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
import struct
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps/web/dist"
ASSETS = {"index.html", "client.js", "worker.js", "register.js", "sw.js",
          "manifest.webmanifest", "icon.svg", "LICENSE", "RIGHTS_NOTICE.md",
          "THIRD_PARTY_NOTICES.txt", "icon-180.png", "icon-192.png", "icon-512.png"}
SCENARIOS = ("fusion", "division", "new_construction", "internal_distribution",
             "destination_change", "enlargement")
CSP = "default-src 'none'; script-src 'self'; connect-src 'none'; worker-src 'self'"
NODE = """
import {dispatchWorkbench as dispatch} from './packages/workbench/api-dispatch.mjs';
import {readFileSync} from 'node:fs';
const session=JSON.parse(readFileSync(0,'utf8'));
const report=dispatch('POST','/api/report',session.request.draft);
const zip=dispatch('POST','/api/archive',session);
const dossier=dispatch('POST','/api/dossier',session.request);
if(report.status!==200||zip.status!==200||dossier.status!==200)throw Error('Node comparison failed');
process.stdout.write(JSON.stringify({report:JSON.parse(report.body),zip:Buffer.from(zip.body).toString('base64'),html:JSON.parse(dossier.body).html}));
"""


def compare_node(session_bytes):
    return json.loads(subprocess.run(
        ["node", "--input-type=module", "-e", NODE], cwd=ROOT, input=session_bytes,
        capture_output=True, check=True, timeout=45).stdout)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def run(engine, executable, width=390, corpus=False):
    if not __debug__:
        raise RuntimeError("Run without Python optimization; assertions are acceptance gates")
    expect.set_options(timeout=30000)
    # Refuse missing inputs rather than silently generate a new artifact.
    lock = ROOT / "apps/web/package-lock.json"
    if not lock.is_file() or not all((DIST / f).is_file() for f in ASSETS):
        raise RuntimeError("Reviewed lockfile and existing complete static build required")
    assets = {f: (DIST / f).read_bytes() for f in ASSETS}
    if any(not data for data in assets.values()):
        raise RuntimeError("Empty static asset")
    for size in (180, 192, 512):
        png = assets[f"icon-{size}.png"]
        assert png[:8] == bytes.fromhex("89504e470d0a1a0a")
        assert png[12:16] == b"IHDR" and struct.unpack(">II", png[16:24]) == (size, size)
    manifest = json.loads(assets["manifest.webmanifest"])
    assert all(any(i["src"] == f"./icon-{size}.png" and i["sizes"] == f"{size}x{size}" for i in manifest["icons"]) for size in (192, 512))
    requests, rejected = [], []
    types = {".js": "text/javascript", ".html": "text/html; charset=utf-8",
             ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png"}

    class StaticOnly(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            rejected.append(("POST", self.path))
            self.send_error(405)

        def do_GET(self):
            name = "index.html" if self.path == "/pilot/" else self.path.removeprefix("/pilot/")
            if not self.path.startswith("/pilot/") or name not in assets:
                rejected.append(("GET", self.path))
                self.send_error(404)
                return
            requests.append(self.path)
            self.send_response(200)
            self.send_header("Content-Type", types.get(Path(name).suffix, "text/plain"))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            if name == "worker.js":
                self.send_header("Content-Security-Policy", CSP)
            self.send_header("Content-Length", str(len(assets[name])))
            self.end_headers()
            self.wfile.write(assets[name])

    server = ThreadingHTTPServer(("127.0.0.1", 0), StaticOnly)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    url = f"http://127.0.0.1:{server.server_port}/pilot/"
    result = {"engine": engine, "lockSha256": sha(lock.read_bytes()),
              "assets": {f: sha(data) for f, data in sorted(assets.items())}, "cases": []}
    try:
        with tempfile.TemporaryDirectory() as tmp, sync_playwright() as playwright:
            launcher = getattr(playwright, engine)
            browser = launcher.launch(**({"executable_path": executable} if executable else {}))
            result["browserVersion"] = browser.version
            result["viewportWidth"] = width
            context = browser.new_context(accept_downloads=True, viewport={"width": width, "height": 844 if width < 760 else 900})
            unexpected, errors = [], []
            allowed = {url, *(url + name for name in ASSETS)}

            def observe(request):
                if not request.url.startswith(("blob:", "data:")) and (
                    request.method != "GET" or request.url not in allowed
                ):
                    unexpected.append((request.method, request.url))

            context.on("request", observe)
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(30000)
            page.goto(url)
            page.wait_for_function("async () => Boolean((await navigator.serviceWorker.getRegistration())?.active)", timeout=30000)
            page.reload()
            page.wait_for_function("navigator.serviceWorker.controller !== null")

            def status(text):
                expect(page.locator("#status")).to_contain_text(text)

            def click(id):
                control = page.locator("#" + id)
                expect(control).to_be_enabled()
                control.click()

            last_download = 0.0

            def download(id):
                nonlocal last_download
                # Chromium limits bursts of automatic downloads. No retry or assertion removal.
                time.sleep(max(0, 0.25 - (time.monotonic() - last_download)))
                last_download = time.monotonic()
                with page.expect_download() as item:
                    click(id)
                path = Path(tmp) / item.value.suggested_filename
                item.value.save_as(path)
                return path

            def load(scenario):
                page.locator("#scenario").select_option(scenario)
                click("load")
                status("Esempio sintetico caricato")
                click("analyze")
                status("Analisi diagnostica completata")
                expect(page.locator("#save-session")).to_be_enabled()

            def reopen(path, message):
                page.locator("#import-session").set_input_files(str(path))
                status(message)

            for scenario in SCENARIOS:
                load(scenario)
                report = json.loads(download("download").read_bytes())
                assert report["state"] == "research_candidate" and report["canExport"] is False
                session = download("save-session")
                session_bytes = session.read_bytes()
                assert json.loads(session_bytes)["request"]["draft"]["input"]["scenario"] == scenario
                reference = compare_node(session_bytes)
                assert report == reference["report"], scenario + ": report differs from Node"
                click("download-dossier")
                status("Dossier pronto")
                html = download("save-prepared-dossier").read_bytes()
                assert html == reference["html"].encode("utf-8"), scenario + ": HTML differs"
                click("download-archive")
                status("Archivio pronto")
                archive = download("save-prepared-archive")
                data = archive.read_bytes()
                assert data == base64.b64decode(reference["zip"]), scenario + ": ZIP differs"
                reopen(session, "Sessione sintetica ripristinata")
                reopen(archive, "Archivio sintetico verificato e ripristinato")
                assert json.loads(download("download").read_bytes()) == report
                corrupted = Path(tmp) / "altered.zip"
                altered = bytearray(data)
                altered[len(altered)//2] ^= 1
                corrupted.write_bytes(altered)
                reopen(corrupted, "Sessione non valida")
                assert json.loads(download("download").read_bytes()) == report
                result["cases"].append({"scenario": scenario, "archiveSha256": sha(data),
                                        "reportParity": True, "htmlParity": True,
                                        "jsonZipReopen": True, "tamperRejected": True})


            if corpus:
                # The very same fixtures and independent expectations as the Node 108+108 gate.
                # No synthetic worker, no endpoint mock and no alternate browser build.
                reference = subprocess.run(
                    ["node", "apps/web/corpus-reference.mjs"], cwd=ROOT,
                    capture_output=True, check=True, timeout=180)
                matrix = [json.loads(line) for line in reference.stdout.splitlines() if line]
                assert len(matrix) == 108 and len({row["id"] for row in matrix}) == 108
                corpus_results = []
                for row in matrix:
                    session_path = Path(tmp) / "corpus-session.json"
                    session_path.write_text(json.dumps(row["session"], ensure_ascii=False), encoding="utf-8")
                    reopen(session_path, "Sessione sintetica ripristinata")
                    click("download-archive")
                    status("Archivio pronto")
                    archive = download("save-prepared-archive")
                    data = archive.read_bytes()
                    assert sha(data) == row["archiveSha256"], row["id"] + ": ZIP differs from Node"
                    reopen(archive, "Archivio sintetico verificato e ripristinato")
                    assert json.loads(download("download").read_bytes()) == row["report"]
                    altered = bytearray(data)
                    altered[-1] ^= 1
                    altered_path = Path(tmp) / "corpus-altered.zip"
                    altered_path.write_bytes(altered)
                    reopen(altered_path, "Sessione non valida")
                    # Independently exercise the shipped worker with contradictory evidence.
                    # The response must block the proposal, archive and geometry handoff.
                    result_bad = page.evaluate("""async (bad) => {
                      const w = new Worker('./worker.js', {type:'module'});
                      let id=0;
                      const call=(path,body)=>new Promise((resolve,reject)=>{
                        const current=++id;
                        const timer=setTimeout(()=>reject(Error('worker timeout')),20000);
                        w.onmessage=e=>{
                          if(e.data.id!==current)return;
                          clearTimeout(timer);resolve(e.data);
                        };
                        w.onerror=e=>{clearTimeout(timer);reject(Error(e.message||'worker error'));};
                        w.postMessage({id:current,method:'POST',path,body:JSON.stringify(body)});
                      });
                      try{
                        const report=await call('/api/report',bad.request.draft);
                        const archive=await call('/api/archive',bad);
                        const handoff=await call('/api/geometry-handoff',{target:'mpe',session:bad});
                        return {reportStatus:report.status,report:JSON.parse(report.body),
                                archiveStatus:archive.status,handoffStatus:handoff.status};
                      }finally{w.terminate();}
                    }""", row["bad"])
                    assert result_bad == {"reportStatus": 200, "report": row["blocked"],
                                          "archiveStatus": 400, "handoffStatus": 400}, row["id"]
                    # Rejection must leave the previously verified practice unchanged.
                    assert json.loads(download("download").read_bytes()) == row["report"]
                    corpus_results.append({"id": row["id"], "archiveSha256": sha(data),
                                           "reportParity": True, "zipReopen": True,
                                           "tamperRejected": True, "contradictionBlocked": True})
                result["corpus"] = corpus_results

            before = len(requests)
            context.set_offline(True)
            page.reload(wait_until="load")
            load("fusion")
            assert json.loads(download("download").read_bytes())["state"] == "research_candidate"
            offline_session = download("save-session")
            click("download-archive")
            status("Archivio pronto")
            offline_archive = download("save-prepared-archive")
            reopen(offline_session, "Sessione sintetica ripristinata")
            reopen(offline_archive, "Archivio sintetico verificato e ripristinato")
            assert len(requests) == before, "Offline generated a server request"
            assert not rejected and not unexpected and not errors, (rejected, unexpected, errors)
            result["offline"] = True
            result["unexpectedRequests"] = 0
            result["pageErrors"] = 0
            context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", choices=("chromium", "firefox", "webkit"), default="chromium")
    parser.add_argument("--executable", default=os.environ.get("CATASTO_BROWSER"))
    parser.add_argument("--width", type=int, choices=(390, 1280), default=390)
    parser.add_argument("--corpus", action="store_true", help="Run exact 108+108 acceptance matrix in real browser")
    args = parser.parse_args()
    print(json.dumps(run(args.engine, args.executable, args.width, args.corpus), indent=2))
