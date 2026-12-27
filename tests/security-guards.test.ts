import assert from "node:assert/strict";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it, mock } from "node:test";
import {
  assertInsideOutputDir,
  assertInsideOutputDirReal,
  assertSafePublicUrl,
  isPrivateIp,
  readBodyWithLimit,
  safePublicFetchText,
  sanitizeUrlForLog,
} from "../src/utils.js";
import { PUBLIC_ORIGIN, stubFetch } from "./support.js";

afterEach(() => mock.restoreAll());

const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { headers: { "content-type": "text/html" }, ...init });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

function stubDns(addresses: string[]): void {
  mock.method(dns, "lookup", async () => addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
}

describe("SSRF guard", () => {
  const blocked = [
    "http://2130706433/",
    "http://0x7f.1/",
    "http://0177.0.0.1/",
    "http://127.1/",
    "http://１２７.0.0.1/",
    "http://example.com@127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::]/",
    "http://[::127.0.0.1]/",
    "http://[::ffff:10.0.0.1]/",
    "http://[64:ff9b::a9fe:a9fe]/",
    "http://[2002:7f00:1::]/",
    "http://[fd00:ec2::254]/",
    "http://[::ffff:0:127.0.0.1]/",
    "http://[::ffff:0:a9fe:a9fe]/",
    "http://[64:ff9b:1::7f00:1]/",
    "http://[2001:4860::5efe:10.0.0.5]/",
    "http://[2001:4860::200:5efe:192.168.1.1]/",
    "http://[::1:127.0.0.1]/",
    "http://[4000::1]/",
    "http://LOCALHOST/",
    "http://app.localhost/",
    "http://printer.local/",
    "gopher://93.184.215.14/",
    "data:text/html,hi",
    "not a url",
  ];
  for (const url of blocked) {
    it(`blocks ${url}`, () => assert.rejects(() => assertSafePublicUrl(url)));
  }

  it("allows public IPv4 and IPv6 hosts", async () => {
    await assertSafePublicUrl(`${PUBLIC_ORIGIN}/`);
    await assertSafePublicUrl("https://[2606:4700:4700::1111]/");
    assert.equal(isPrivateIp("172.15.0.1"), false);
    assert.equal(isPrivateIp("172.32.0.1"), false);
  });

  it("blocks a hostname when any of its DNS answers is private", async () => {
    stubDns(["93.184.215.14", "10.0.0.5"]);
    await assert.rejects(() => assertSafePublicUrl("https://rebind.example/"), /private IP/);
    mock.restoreAll();
    stubDns(["93.184.215.14"]);
    await assertSafePublicUrl("https://ok.example/");
  });

  it("allows public IPv6, including forms that embed a public IPv4", () => {
    for (const ip of ["2606:4700:4700::1111", "2a00:1450:4003:80f::2004", "::ffff:93.184.215.14", "64:ff9b::5db8:d70e", "2002:5db8:d70e::1"]) {
      assert.equal(isPrivateIp(ip), false, ip);
    }
  });

  it("treats malformed addresses as private", () => {
    for (const ip of ["", "999.1.1.1", "1.2.3", "::gg", "example.com"]) assert.equal(isPrivateIp(ip), true, ip);
  });
});

describe("safe public fetch", () => {
  for (const target of ["http://127.0.0.1/admin", "http://[::1]/", "//169.254.169.254/", "file:///etc/passwd"]) {
    it(`never requests a redirect to ${target}`, async () => {
      const calls = stubFetch(() => redirect(target));
      await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/`));
      assert.deepEqual(calls, [`${PUBLIC_ORIGIN}/`]);
    });
  }

  it("validates every hop, not only the first redirect", async () => {
    const calls = stubFetch((url) => redirect(url.endsWith("/2") ? "http://192.168.1.1/" : "/2"));
    await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/1`), /private IP/);
    assert.deepEqual(calls, [`${PUBLIC_ORIGIN}/1`, `${PUBLIC_ORIGIN}/2`]);
  });

  it("follows relative redirects and reports the final URL", async () => {
    stubFetch((url) => (url.endsWith("/es/") ? html("hola") : redirect("/es/")));
    const res = await safePublicFetchText(`${PUBLIC_ORIGIN}/`);
    assert.equal(res.finalUrl, `${PUBLIC_ORIGIN}/es/`);
    assert.equal(res.text, "hola");
  });

  it("stops redirect loops", async () => {
    const calls = stubFetch(() => redirect("/"));
    await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/`, { maxRedirects: 3 }), /maximum redirects/);
    assert.equal(calls.length, 4);
  });

  it("rejects non-HTML downloads", async () => {
    stubFetch(() => new Response("%PDF", { headers: { "content-type": "application/pdf" } }));
    await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/`), /content-type/i);
  });

  it("aborts oversized responses without reading them to the end", async () => {
    let produced = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        produced++;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    stubFetch(() => new Response(endless, { headers: { "content-type": "text/html" } }));
    await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/`, { maxBytes: 10 * 1024 }), /max size/);
    assert.ok(produced < 30, `read ${produced} KB of an endless body`);
  });

  it("counts bytes, not characters, and accepts a body exactly at the limit", async () => {
    assert.equal(await readBodyWithLimit(new Response("ñññ"), 6), "ñññ");
    await assert.rejects(() => readBodyWithLimit(new Response("ñññ"), 5));
  });

  it("times out when the server never answers", async () => {
    stubFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
    await assert.rejects(() => safePublicFetchText(`${PUBLIC_ORIGIN}/`, { timeoutMs: 20 }), /no response within 20 ms/);
  });
});

describe("page charset", () => {
  const latin = (text: string) => Buffer.from(text, "latin1");
  const fetchText = async (body: Buffer, contentType: string, maxBytes?: number) => {
    stubFetch(() => new Response(new Uint8Array(body), { headers: { "content-type": contentType } }));
    return (await safePublicFetchText(`${PUBLIC_ORIGIN}/`, { maxBytes })).text;
  };

  it("honours the Content-Type charset", async () => {
    assert.equal(await fetchText(latin("Clínica Peñón"), "text/html; charset=ISO-8859-1"), "Clínica Peñón");
    assert.equal(await fetchText(latin("Clínica"), 'text/html; charset="Windows-1252"'), "Clínica");
    assert.equal(await fetchText(Buffer.from([0x82, 0xb7, 0x82, 0xb5]), "text/html; charset=Shift_JIS"), "すし");
    assert.equal(await fetchText(Buffer.from([0xea, 0xe0, 0xf4, 0xe5]), "text/html; charset=windows-1251"), "кафе");
  });

  it("decodes the windows-1252 punctuation and euro sign that ISO-8859-1 pages really use", async () => {
    const bytes = Buffer.from([0x93, 0x4d, 0x65, 0x6e, 0xfa, 0x94, 0x20, 0x31, 0x32, 0x80, 0x92, 0x81]);
    for (const charset of ["iso-8859-1", "windows-1252"]) {
      assert.equal(await fetchText(bytes, `text/html; charset=${charset}`), "“Menú” 12€’\u0081");
    }
  });

  it("falls back to the charset declared in the page", async () => {
    for (const head of [
      '<meta charset="iso-8859-1">',
      "<META HTTP-EQUIV='Content-Type' CONTENT='text/html; charset=windows-1252'>",
      '<?xml version="1.0" encoding="ISO-8859-1"?>',
      '<!-- <meta charset="utf-8"> --><meta charset=latin1>',
    ]) {
      const html = `${head}<title>Clínica</title>`;
      assert.equal(await fetchText(latin(html), "text/html"), html);
    }
  });

  it("prefers a byte order mark, then the header, over the page declaration", async () => {
    const html = '<meta charset="iso-8859-1">Clínica';
    assert.equal(await fetchText(Buffer.from(html), "text/html; charset=utf-8"), html);
    assert.equal(await fetchText(Buffer.from(`\ufeff${html}`), "text/html; charset=iso-8859-1"), html);
  });

  it("uses UTF-8 when the charset is unknown, missing or impossible", async () => {
    for (const type of ["text/html", "text/html; charset=klingon-8", "text/html; charset="]) {
      assert.equal(await fetchText(Buffer.from("Clínica"), type), "Clínica");
    }
    // A meta tag that could be read as ASCII cannot be UTF-16
    const html = '<meta charset="utf-16">Clínica';
    assert.equal(await fetchText(Buffer.from(html), "text/html"), html);
  });

  it("still counts raw bytes against the limit", async () => {
    assert.equal(await fetchText(latin("ñññ"), "text/html; charset=iso-8859-1", 3), "ñññ");
    await assert.rejects(() => fetchText(latin("ññññ"), "text/html; charset=iso-8859-1", 3), /max size/);
  });
});

describe("path containment and log redaction", () => {
  it("accepts run folders and rejects siblings, parents and the root itself", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-path-"));
    const base = path.join(tmp, "runs");
    try {
      const inside = path.join(base, "es-test", "2026-01-02");
      assert.equal(assertInsideOutputDir(base, inside), inside);
      assert.equal(assertInsideOutputDir(base, path.join(base, "..foo")), path.join(base, "..foo"));
      for (const bad of [base, tmp, `${base}-evil`, path.join(base, "a", "..", "..", "x")]) {
        assert.throws(() => assertInsideOutputDir(base, bad), /Access denied/, bad);
      }
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("rejects a not-yet-created folder below a symlink that escapes", async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mzm-link-"));
    try {
      await fs.mkdir(path.join(tmp, "runs"));
      await fs.mkdir(path.join(tmp, "outside"));
      // "junction" needs no special privileges on Windows and is ignored elsewhere
      await fs.symlink(path.join(tmp, "outside"), path.join(tmp, "runs", "link"), "junction");
      await assert.rejects(
        () => assertInsideOutputDirReal(path.join(tmp, "runs"), path.join(tmp, "runs", "link", "new", "dir")),
        /symlink/
      );
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("accepts back the real path of a run when the output folder is reached through a symlink", async () => {
    const tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mzm-base-")));
    try {
      const run = path.join(tmp, "real", "zone", "2026-01-01");
      await fs.mkdir(run, { recursive: true });
      await fs.mkdir(path.join(tmp, "elsewhere"));
      await fs.symlink(path.join(tmp, "real"), path.join(tmp, "alias"), "junction");
      const base = path.join(tmp, "alias");
      assert.equal(await assertInsideOutputDirReal(base, path.join(base, "zone", "2026-01-01")), run);
      assert.equal(await assertInsideOutputDirReal(base, run), run);
      await assert.rejects(() => assertInsideOutputDirReal(base, path.join(tmp, "elsewhere")), /Access denied/);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it("removes credentials from valid and malformed URLs", () => {
    for (const url of ["https://user:hunter2@a.es/?API_KEY=hunter2&q=1", "https://user:hunter2@[bad/?token=hunter2"]) {
      assert.ok(!sanitizeUrlForLog(url).includes("hunter2"), url);
    }
    assert.ok(sanitizeUrlForLog("https://a.es/?API_KEY=x&q=1").includes("q=1"));
  });
});
