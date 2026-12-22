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
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import guides

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def git_date(*paths):
    """Dosyaların son değiştiği gün (git geçmişinden). Site haritasındaki tarih her gün değişmesin diye."""
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", *paths], cwd=ROOT,
                             capture_output=True, text=True, timeout=20).stdout.strip()
        return out or None
    except (OSError, subprocess.SubprocessError):
        return None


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


def localize(translations, year):
    """{yil} ve {onceki} yer tutucularını sayfanın yılıyla doldurur (listeler ve SSS dahil)."""
    y, p = str(year), str(int(year) - 1)
    ocak = str(guides.release_day(int(year), 1))  # TÜİK'in Ocak'taki açıklama günü

    def sub(v):
        if isinstance(v, str):
            return v.replace("{yil}", y).replace("{onceki}", p).replace("{ocak_gun}", ocak)
        if isinstance(v, list):
            return [sub(x) for x in v]
        if isinstance(v, dict):
            return {k: sub(x) for k, x in v.items()}
        return v
    return {k: sub(v) for k, v in translations.items()}


def json_for_html(obj):
    """<script> içine güvenle konacak JSON."""
    return json.dumps(obj, ensure_ascii=False).replace("</", "<\\/")


def page_extras(page, translations, base, site_name, modified=None):
    """Sayfanın SSS, 'nasıl hesaplanır' listesi ve Google için yapılandırılmış verisi (JSON-LD)."""
    key = f"guide.{page['guide']}" if page.get("guide") else page.get("key", "")
    esc = html.escape
    how = translations.get(f"{key}.how") or []
    faq = translations.get(f"{key}.faq") or []
    how_html = "<ol class=\"how\">" + "".join(f"<li>{esc(s)}</li>" for s in how) + "</ol>" if how else ""
    faq_html = "".join(
        f"<details class=\"faq\"><summary>{esc(q['q'])}</summary><p>{esc(q['a'])}</p></details>" for q in faq
    )
    url = base + page["path"]
    graph = []
    if page.get("guide"):
        art = {
            "@type": "Article", "headline": translations[f"{key}.h1"], "url": url, "inLanguage": "tr-TR",
            "description": translations[page["description_key"]],
            "author": {"@type": "Organization", "name": site_name, "url": base + "/"},
            "publisher": {"@type": "Organization", "name": site_name, "url": base + "/"},
        }
        if modified:
            art["dateModified"] = modified
        graph.append(art)
    elif key:
        graph.append({
            "@type": "WebApplication", "name": translations[f"{key}.h1"], "url": url,
            "description": translations[page["description_key"]], "applicationCategory": "FinanceApplication",
            "operatingSystem": "Tüm cihazlar", "inLanguage": "tr-TR",
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "TRY"},
        })
    if key:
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


# Kategori simgeleri (çizgi ikonlar, currentColor ile renklenir)
ICONS = {
    "calisma": '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
    "finans": '<path d="M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>',
    "ev": '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    "arac": '<path d="M5 16h14M6 16l1.5-5h9L18 16M7 19v-3M17 19v-3"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/>',
    "gunluk": '<path d="M5 3h14v18H5zM8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h2"/>',
}


def icon(cat):
    return ('<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
            f'stroke-linecap="round" stroke-linejoin="round">{ICONS.get(cat, "")}</svg>')


def tool_blocks(site, T, base, current_key=""):
    """Ana sayfa kategorileri, menü ve sayfa altı bağlantıları; tek listeden üretilir."""
    esc = html.escape
    paths = {p["key"]: p["path"] for p in site["pages"] if p.get("key")}
    nav, home, links = [], [], []
    for c in site.get("categories", []):
        cid = c["id"]
        name = T[f"cat.{cid}.name"]
        nav.append(f'<a href="{base}/#{cid}">{esc(name)}</a>')
        rows = "".join(
            f'<li><a href="{base}{paths[k]}" data-search="{esc((T[f"tools.{k}.name"] + " " + T[f"tools.{k}.desc"] + " " + T.get(f"tools.{k}.keywords", "")).lower())}">'
            f'<strong>{esc(T[f"tools.{k}.name"])}</strong><span>{esc(T[f"tools.{k}.desc"])}</span></a></li>'
            for k in c["tools"])
        home.append(f'<section class="cat" id="{cid}" aria-labelledby="h-{cid}"><h2 id="h-{cid}">{esc(name)}</h2>'
                    f'<p class="cat-desc">{esc(T[f"cat.{cid}.desc"])}</p><ul class="tool-list">{rows}</ul></section>')
        items = "".join(
            f'<li><a href="{base}{paths[k]}"' + (' aria-current="page"' if k == current_key else "") + f'>{esc(T[f"tools.{k}.name"])}</a></li>'
            for k in c["tools"])
        links.append(f'<div class="link-group"><h3>{esc(name)}</h3><ul>{items}</ul></div>')
    return "".join(nav), "".join(home), '<div class="link-groups">' + "".join(links) + "</div>"


def llms_txt(site, translations, base):
    """Yapay zekâ araçlarının siteyi hızlıca anlaması için düz metin özet (llmstxt.org biçimi)."""
    T = localize(translations, str(site.get("default_year")))
    line = lambda p: f"- [{T[p['title_key']].split(' | ')[0]}]({base}{p['path']}): {T[p['description_key']]}"
    tools = [p for p in site["pages"] if p.get("key")]
    guides_ = [p for p in site["pages"] if p.get("guide")]
    other = [p for p in site["pages"] if not p.get("key") and not p.get("guide") and p["path"] not in ("/", "/404.html")]
    out = [f"# {T['site.name']}", "", f"> {T['llms.intro']}", ""] + [f"- {r}" for r in T["llms.rules"]]
    for head, pages in ((T["llms.tools"], tools), (T["llms.guides"], guides_), (T["llms.other"], other)):
        out += ["", f"## {head}", ""] + [line(p) for p in pages]
    return "\n".join(out) + "\n"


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

    data = load_json(ROOT / "data" / "parameters.json")
    default_year = str(site.get("default_year", today[:4]))
    ga_id = os.environ.get("GA_ID") or site.get("ga_id", "")
    adsense = site.get("adsense_client", "")
    adsense_head = ""
    if adsense:
        a = html.escape(adsense)
        # Çerez izni yoksa kişiselleştirilmemiş reklam istenir; izin verilince kişiselleştirilmiş reklam açılır.
        adsense_head = (
            f'<meta name="google-adsense-account" content="{a}">\n'
            "<script>(function(){var c=null;try{c=localStorage.getItem('consent')}catch(e){}"
            "if(c!=='granted'){(window.adsbygoogle=window.adsbygoogle||[]).requestNonPersonalizedAds=1}})();</script>\n"
            f'<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={a}" crossorigin="anonymous"></script>'
        )
    # Yeni asgari ücret açıklandıysa ana sayfa ve maaş aracında duyuru bağlantısı çıkar.
    facts = guides.asgari_facts(data, str(default_year))
    news = guides.fill(localize(translations, str(default_year))["guide.asgari.done.news"], **facts) if facts else ""
    news_html = f'<p class="news"><a href="{base_path}/{default_year}-asgari-ucret/">{html.escape(news)} →</a></p>' if news else ""
    lastmods = {}

    for page in site["pages"]:
        tpl = (SRC / "pages" / page["template"]).read_text(encoding="utf-8")
        year = str(page.get("year") or default_year)
        T = localize(translations, year)
        guide_html, tool_path, modified = "", "", None
        body_class = ""
        if page.get("guide"):
            kind = page["guide"]
            key = f"guide.{kind}"
            T = guides.page_texts(kind, data, year, T)
            guide_html, modified = guides.render_guide(kind, data, year, T)
            tool_key, tool_path = guides.TOOL[kind]
        else:
            key = page.get("key", "")
        inputs = [f"src/pages/{page['template']}", "src/partials", "i18n/tr.json", "site.json"]
        if page.get("key"):
            inputs.append(f"src/js/pages/{page['key']}.js")
        if page.get("guide"):
            inputs.append("guides.py")
        changed = git_date(*inputs)
        lastmods[page["path"]] = max(d for d in (modified, changed) if d) if (modified or changed) else today
        how_html, faq_html, jsonld = page_extras(page, T, base, site_name, lastmods[page["path"]] if page.get("guide") else None)
        # Tarayıcıdaki JavaScript'in kullandığı metinler (yalnızca gerekenler)
        i18n = {k: v for k, v in T.items() if isinstance(v, str) and k.split(".")[0] in ("js", "params", "status", "site", "consent", "saved")}
        if not page.get("guide"):
            i18n.update({k: v for k, v in T.items() if key and k.startswith(key + ".") and isinstance(v, str)})
        i18n.update({k: v for k, v in T.items() if k.startswith("maas.total")})
        nav_html, categories_html, tool_links_html = tool_blocks(site, T, base_path, page.get("key", ""))
        ctx = {
            "nav_html": nav_html,
            "categories_html": categories_html,
            "tool_links_html": tool_links_html,
            "page_key": key,
            "how_html": how_html,
            "faq_html": faq_html,
            "guide_html": guide_html,
            "tool_path": tool_path,
            "body_class": body_class,
            "guide_year": year,
            "news_html": news_html,
            "page_updated": guides.date_tr(lastmods[page["path"]]),
            "jsonld": jsonld,
            "i18n_json": json_for_html(i18n),
            "default_year": default_year,
            "ga_id": html.escape(ga_id),
            "adsense_head": adsense_head,
            "lang": lang,
            "page_title": html.escape(T[page["title_key"]]),
            "page_description": html.escape(T[page["description_key"]]),
            "canonical": base + page["path"],
            "version": version,
            "build_date": today,
            "base": base_path,
        }
        if page.get("file"):
            (DIST / page["file"]).write_text(render(tpl, ctx, T, partials), encoding="utf-8")
            continue
        out_dir = DIST / page["path"].strip("/")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "index.html").write_text(render(tpl, ctx, T, partials), encoding="utf-8")

    urls = "\n".join(
        f"  <url><loc>{html.escape(base + p['path'])}</loc><lastmod>{lastmods[p['path']]}</lastmod></url>"
        for p in site["pages"] if not p.get("file")
    )
    (DIST / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + "\n</urlset>\n",
        encoding="utf-8",
    )
    if adsense:
        (DIST / "ads.txt").write_text(
            f"google.com, {adsense.replace('ca-pub-', 'pub-')}, DIRECT, f08c47fec0942fa0\n", encoding="utf-8")
    (DIST / "llms.txt").write_text(llms_txt(site, translations, base), encoding="utf-8")
    key = site.get("indexnow_key", "")
    if key:
        (DIST / f"{key}.txt").write_text(key, encoding="utf-8")
    (DIST / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n", encoding="utf-8")
    return len(site["pages"])


if __name__ == "__main__":
    n = build()
    print(f"Tamam: {n} sayfa dist/ klasörüne üretildi.")
