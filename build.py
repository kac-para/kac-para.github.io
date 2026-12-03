"""Siteyi 'dist' klasörüne üretir. Yalnızca Python'un kendi kütüphanelerini kullanır.

Çalıştırma:  python build.py
Sonuç:       dist/ klasörü = yayına konacak statik site (ücretsiz hostinglere yüklenir)
"""
import datetime
import hashlib
import html
import json
import os
import re
import shutil
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def flatten(d, prefix=""):
    out = {}
    for k, v in d.items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(flatten(v, key + "."))
        else:
            out[key] = v
    return out


def render(template, ctx, translations, partials, depth=0):
    if depth > 5:
        raise RuntimeError("Parça (partial) iç içe çok derin.")

    def partial(m):
        name = m.group(1)
        if name not in partials:
            raise KeyError(f"Bilinmeyen parça: {name}")
        return render(partials[name], ctx, translations, partials, depth + 1)

    def translate(m):
        key = m.group(1)
        if key not in translations:
            raise KeyError(f"Çeviri anahtarı yok: {key}")
        return html.escape(str(translations[key]))

    def var(m):
        key = m.group(1)
        if key not in ctx:
            raise KeyError(f"Bilinmeyen değişken: {key}")
        return str(ctx[key])

    out = re.sub(r"\{\{>\s*([\w-]+)\s*\}\}", partial, template)
    out = out.replace("{{@}}", str(ctx.get("page_key", "")))  # sayfa anahtarı: {{t:{{@}}.h1}} → {{t:maas.h1}}
    out = re.sub(r"\{\{t:([\w.]+)\}\}", translate, out)
    out = re.sub(r"\{\{(\w+)\}\}", var, out)
    return out


def json_for_html(obj):
    """<script> içine güvenle konacak JSON."""
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def page_extras(page, translations, base, site_name):
    """Sayfanın SSS, 'nasıl hesaplanır' listesi ve Google için yapılandırılmış verisi (JSON-LD)."""
    key = page.get("key", "")
    esc = html.escape
    how = translations.get(f"{key}.how") or []
    faq = translations.get(f"{key}.faq") or []
    how_html = "<ol class=\"how\">" + "".join(f"<li>{esc(s)}</li>" for s in how) + "</ol>" if how else ""
    faq_html = "".join(
        f"<details class=\"faq\"><summary>{esc(q['q'])}</summary><p>{esc(q['a'])}</p></details>" for q in faq
    )
    url = base + page["path"]
    graph = []
    if key:
        graph.append({
            "@type": "WebApplication", "name": translations[f"{key}.h1"], "url": url,
            "description": translations[page["description_key"]], "applicationCategory": "FinanceApplication",
            "operatingSystem": "Tüm cihazlar", "inLanguage": "tr-TR",
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "TRY"},
        })
        graph.append({"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": site_name, "item": base + "/"},
            {"@type": "ListItem", "position": 2, "name": translations[f"{key}.h1"], "item": url},
        ]})
        if faq:
            graph.append({"@type": "FAQPage", "mainEntity": [
                {"@type": "Question", "name": q["q"], "acceptedAnswer": {"@type": "Answer", "text": q["a"]}} for q in faq
            ]})
    else:
        graph.append({"@type": "WebSite", "name": site_name, "url": base + "/", "inLanguage": "tr-TR"})
    jsonld = json_for_html({"@context": "https://schema.org", "@graph": graph})
    return how_html, faq_html, jsonld


def build():
    site = load_json(ROOT / "site.json")
    lang = site["lang"]
    translations = flatten(load_json(ROOT / "i18n" / f"{lang}.json"))
    # Site adı tek yerde (site.name); diğer metinlerde {site_name} olarak kullanılır
    site_name = translations["site.name"]
    translations = {k: v.replace("{site_name}", site_name) if isinstance(v, str) else v for k, v in translations.items()}
    partials = {p.stem: p.read_text(encoding="utf-8") for p in (SRC / "partials").glob("*.html")}
    # Yayın adresi: GitHub'da SITE_BASE_URL ortam değişkeniyle verilir, yoksa site.json'daki
    base = (os.environ.get("SITE_BASE_URL") or site["base_url"]).rstrip("/")
    base_path = urlparse(base).path.rstrip("/") if os.environ.get("SITE_BASE_URL") else ""
    today = datetime.date.today().isoformat()

    # Önbellek kırıcı sürüm: CSS/JS/veri değişince değişir
    h = hashlib.sha1()
    for p in sorted(list((SRC / "css").rglob("*")) + list((SRC / "js").rglob("*")) + [ROOT / "data" / "parameters.json"]):
        if p.is_file():
            h.update(p.read_bytes())
    version = h.hexdigest()[:8]

    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()
    shutil.copytree(SRC / "css", DIST / "css")
    shutil.copytree(SRC / "js", DIST / "js")
    shutil.copytree(ROOT / "data", DIST / "data")

    # Tarayıcıdaki JavaScript'in kullandığı metinler (yalnızca gerekenler)
    js_common = {k: v for k, v in translations.items()
                 if isinstance(v, str) and k.split(".")[0] in ("js", "params", "status", "site")}

    for page in site["pages"]:
        tpl = (SRC / "pages" / page["template"]).read_text(encoding="utf-8")
        key = page.get("key", "")
        how_html, faq_html, jsonld = page_extras(page, translations, base, site_name)
        i18n = dict(js_common)
        i18n.update({k: v for k, v in translations.items() if key and k.startswith(key + ".") and isinstance(v, str)})
        i18n.update({k: v for k, v in translations.items() if k.startswith("maas.total")})
        ctx = {
            "page_key": key,
            "how_html": how_html,
            "faq_html": faq_html,
            "jsonld": jsonld,
            "i18n_json": json_for_html(i18n),
            "default_year": site.get("default_year", ""),
            "lang": lang,
            "page_title": html.escape(translations[page["title_key"]]),
            "page_description": html.escape(translations[page["description_key"]]),
            "canonical": base + page["path"],
            "version": version,
            "build_date": today,
            "base": base_path,
        }
        out_dir = DIST / page["path"].strip("/")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "index.html").write_text(render(tpl, ctx, translations, partials), encoding="utf-8")

    urls = "\n".join(
        f"  <url><loc>{html.escape(base + p['path'])}</loc><lastmod>{today}</lastmod></url>" for p in site["pages"]
    )
    (DIST / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + "\n</urlset>\n",
        encoding="utf-8",
    )
    (DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n", encoding="utf-8")
    return len(site["pages"])


if __name__ == "__main__":
    n = build()
    print(f"Tamam: {n} sayfa dist/ klasörüne üretildi.")
