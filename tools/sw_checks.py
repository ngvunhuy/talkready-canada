"""End-to-end service-worker checks against a real browser (fresh profile per check, own logging server).

  python3 tools/sw_checks.py --cdp http://localhost:29229 [--base DIR]

Measures first-visit bytes, offline placement on a fresh install, offline caching of a pack fetched before the
worker controlled the page, Simple mode never downloading the map module, and (with --base, a checkout of the
previous version) update activation time on a slow connection, previous worker vs this one, and that an update
does not carry the map module over for a learner nobody asked it for.
"""
import argparse, functools, http.server, json, os, re, shutil, sys, tempfile, threading, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Server:
    def __init__(self, root, port):
        self.root, self.delay, self.log, self.reval, self.lock = root, 0.0, [], [], threading.Lock()
        srv = self

        class H(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, path):
                self.directory = srv.root
                return super().translate_path(path)

            def send_response(self, code, message=None):
                self._code = code
                super().send_response(code, message)

            def send_header(self, k, v):
                if k.lower() == "content-length" and getattr(self, "_code", 0) == 200:
                    with srv.lock: srv.log.append((self.path.split("?")[0], int(v)))
                super().send_header(k, v)

            def do_GET(self):
                # Roots are swapped mid-run, so a file's date is not its version: always send the worker script.
                if self.path.split("?")[0] == "/sw.js": del self.headers["If-Modified-Since"]
                elif self.headers.get("If-Modified-Since") or self.headers.get("If-None-Match"):
                    with srv.lock: srv.reval.append(self.path.split("?")[0])
                if srv.delay: time.sleep(srv.delay)
                super().do_GET()

            def log_message(self, *a): pass

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), H)
        self.url = "http://127.0.0.1:%d/" % port
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def reset(self):
        with self.lock: self.log, self.reval = [], []

    def fetched(self, frag): return [p for p, _ in self.log if frag in p]


CONTROLLED = "() => !!navigator.serviceWorker.controller"


def fresh(browser, srv, hash_=""):
    ctx = browser.new_context()
    page = ctx.new_page()
    page.goto(srv.url + hash_)
    return ctx, page


def wait_controlled(page):
    page.wait_for_function(CONTROLLED, timeout=30000)
    page.wait_for_timeout(1500)


def seed(page, simple):
    page.evaluate("""async simple => {
      const s = await import("./js/storage.js"), c = await import("./js/admin-config.js");
      const id = s.createProfile({ name: "Check", avatar: "a1" });
      s.activate(id); s.state.onboarded = true; s.save();
      c.setProfile(id, "simple_mode", simple || undefined);
    }""", simple)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cdp", default="http://localhost:29229")
    ap.add_argument("--base", help="checkout of the previous version, for the activation-time comparison")
    ap.add_argument("--delay", type=float, default=0.15, help="per-request delay (s) for the slow connection")
    a = ap.parse_args()
    srv = Server(HERE, 8093)
    results = []

    def check(name, ok, info=""):
        results.append(ok)
        print(("PASS " if ok else "FAIL ") + name + (" " + json.dumps(info) if info != "" else ""))

    with sync_playwright() as p:
        b = p.chromium.connect_over_cdp(a.cdp)

        # 1. First visit: every byte the browser downloads until the worker controls the page and settles.
        srv.reset()
        ctx, page = fresh(b, srv)
        wait_controlled(page)
        total, packs = sum(n for _, n in srv.log), [x for x in srv.log if "/packs/" in x[0]]
        check("first visit under 1.5 MB", total < 1.5e6,
              {"bytes": total, "requests": len(srv.log), "packs": len(packs), "packBytes": sum(n for _, n in packs),
               "mapModule": bool(srv.fetched("/js/ui/map.js"))})

        # 2. Fresh install, then offline: placement still starts (tier packs precached).
        ctx.set_offline(True)
        page.click("#pk-guest")
        page.wait_for_selector("#pl-start, #pl-not-ready", timeout=10000)
        ready = page.is_visible("#pl-start")
        if ready:
            page.click("#pl-start")
            page.wait_for_selector(".placement .counter", timeout=10000)
        check("offline placement after a fresh install", ready and page.inner_text(".placement .counter").startswith("1 /"),
              {"ready": ready})
        ctx.close()

        # 3. A pack fetched before the worker controls the page is cached, so it opens offline later.
        idx = json.load(open(os.path.join(HERE, "packs/index.json")))
        pid = idx["packs"][-1]
        ctx = b.new_context()
        page = ctx.new_page()
        page.goto(srv.url)
        early = page.evaluate("async id => { const m = await import('./js/content-loader.js'); const c = !!navigator.serviceWorker.controller; await m.loadPack(id); return !c; }", pid)
        wait_controlled(page)
        cached = page.evaluate("id => caches.match('packs/' + id + '.json').then(r => !!r)", pid)
        ctx.set_offline(True)
        page.reload()
        offline = page.evaluate("id => fetch('packs/' + id + '.json').then(r => r.ok, () => false)", pid)
        check("a pack fetched before worker control is cached and opens offline", early and cached and offline,
              {"pack": pid, "beforeControl": early, "cached": cached, "offlineAfterReload": offline})
        ctx.close()

        # 3b. Recordings downloaded before worker control are stored from the page's fresh copy (no second request).
        srv.reset()
        ctx, page = fresh(b, srv)
        aud = page.evaluate("""async () => {
          const a = await import('./js/speech/audio.js'), m = await a.loadManifest(), id = 'cafe-06-sizes-milk';
          const urls = [...new Set(Object.values(m.packs[id].lines).map(a.urlFor))];
          const early = !navigator.serviceWorker.controller;
          await a.warmPack(id);
          return { early, urls: urls.map(u => new URL(u, location.href).pathname) };
        }""")
        wait_controlled(page)
        page.wait_for_timeout(1500)
        stored = page.evaluate("us => Promise.all(us.map(u => caches.match(u, { ignoreSearch: true }).then(r => !!r)))", aud["urls"])
        again = [u for u in srv.reval if u in aud["urls"]] + [u for u in aud["urls"] if len(srv.fetched(u)) > 1]
        check("recordings fetched before worker control are cached without a second request", aud["early"] and all(stored) and not again,
              {"files": len(aud["urls"]), "beforeControl": aud["early"], "cached": sum(stored), "refetched": len(again)})
        ctx.close()

        # 4. Simple mode never downloads the map module (not even when #/map is typed in). Full mode keeps it offline in
        # the background: the page never opens the map online, so only the "keep" request can have cached it.
        for simple in (True, False):
            srv.reset()
            ctx, page = fresh(b, srv)
            wait_controlled(page)
            seed(page, simple)
            page.reload()
            for h in ("#/home", "#/packs", "#/map", "#/me") if simple else ("#/home", "#/packs", "#/me"):
                page.evaluate("h => location.hash = h", h)
                page.wait_for_timeout(500)
            page.wait_for_timeout(1000)
            got = bool(srv.fetched("/js/ui/map.js"))
            kept = page.evaluate("caches.match('js/ui/map.js').then(r => !!r)")
            if simple:
                check("Simple mode: map module never downloaded or cached", not got and not kept, {"fetched": got, "cached": kept})
            else:
                imported = page.evaluate("performance.getEntriesByType('resource').some(e => e.name.includes('/js/ui/map.js'))")
                ctx.set_offline(True)
                page.evaluate("location.hash = '#/map'")
                page.wait_for_timeout(1500)
                shown = page.is_visible(".map-screen")
                check("full mode: map module cached in the background, opens offline", got and kept and not imported and shown,
                      {"fetchedByWorker": got, "importedByPage": imported, "cached": kept, "offlineMap": shown})
            ctx.close()

        # 4b. The picker keeps the map while a saved profile uses full mode (an update's reload can land there).
        srv.reset()
        ctx, page = fresh(b, srv)
        wait_controlled(page)
        page.evaluate("""async () => {
          const s = await import("./js/storage.js"), c = await import("./js/admin-config.js");
          const a = s.createProfile({ name: "Simple", avatar: "a1" }), f = s.createProfile({ name: "Full", avatar: "a2" });
          c.setProfile(a, "simple_mode", true);
        }""")
        page.reload()
        page.wait_for_timeout(2000)
        kept = page.evaluate("caches.match('js/ui/map.js').then(r => !!r)")
        picker = page.is_visible(".screen.picker")
        check("profile picker with a full-mode profile keeps the map offline", picker and kept, {"picker": picker, "cached": kept})
        ctx.close()

        # 5. Update activation time on a slow connection, all packs cached: previous worker vs this one.
        if a.base:
            tmp = tempfile.mkdtemp()
            prev = os.path.join(tmp, "prev")
            shutil.copytree(a.base, prev, ignore=shutil.ignore_patterns(".git"))
            sw = os.path.join(prev, "sw.js")
            src = open(sw).read()
            open(sw, "w").write(re.sub(r'const VERSION = "([^"]+)"', r'const VERSION = "\1-next"', src, count=1))
            base_ids = json.load(open(os.path.join(a.base, "packs/index.json")))["packs"]
            timing = {}
            for label, target in (("previous worker", prev), ("this worker", HERE)):
                srv.root, srv.delay = a.base, 0
                ctx, page = fresh(b, srv, "#/placement")
                wait_controlled(page)
                page.evaluate("ids => Promise.all(ids.map(id => fetch('packs/' + id + '.json')))", base_ids)
                page.wait_for_timeout(1000)
                srv.root, srv.delay = target, a.delay
                srv.reset()
                # Activation is done once the previous version's cache is deleted (activate handler).
                ms = page.evaluate("""async () => {
                  const before = (await caches.keys())[0], reg = await navigator.serviceWorker.getRegistration(), t0 = performance.now();
                  reg.update().catch(() => {});
                  while (performance.now() - t0 < 120000) {
                    const k = await caches.keys();
                    if (k.length === 1 && k[0] !== before) return Math.round(performance.now() - t0);
                    await new Promise(r => setTimeout(r, 50));
                  }
                  return -1;
                }""")
                n = page.evaluate("async () => (await (await caches.open((await caches.keys())[0])).keys()).filter(r => r.url.includes('/packs/')).length")
                # No learner is active, so nothing asks for the map: the update must neither request nor store it (Simple mode).
                page.wait_for_timeout(1500)
                m = page.evaluate("caches.match('js/ui/map.js').then(r => !!r)")
                timing[label] = {"ms": ms, "packsCached": n, "mapCached": m, "mapRequests": len(srv.fetched("/js/ui/map.js"))}
                ctx.close()
            srv.root, srv.delay = HERE, 0
            shutil.rmtree(tmp)
            check("update activation on a slow connection (%d ms/request)" % int(a.delay * 1000),
                  0 < timing["this worker"]["ms"] < timing["previous worker"]["ms"] and timing["this worker"]["packsCached"] >= len(base_ids)
                  and not timing["this worker"]["mapCached"] and timing["this worker"]["mapRequests"] == 0, timing)
        b.close()
    print("\n%d/%d passed" % (sum(results), len(results)))
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
