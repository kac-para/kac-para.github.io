"""Yıllık bilgi sayfaları (ör. '2027 asgari ücret'). İçerik derleme anında data/parameters.json'dan üretilir,
böylece Google sayfayı rakamlarıyla birlikte okur. Rakam açıklanmamışsa 'henüz açıklanmadı' yazılır;
tahmin asla yazılmaz. Veri güncellenince GitHub siteyi yeniden ürettiği için sayfa kendiliğinden güncellenir.

Yeni yıl eklemek: site.json'a aynı sayfayı yeni yılla ekleyin (ör. "/2028-asgari-ucret/", "year": "2028").
"""
import datetime
import html
import math

USABLE = ("verified", "announced")
esc = html.escape


# ---------- Türkçe sayı biçimi ----------
def _group(int_part):
    s = str(int_part)
    out = ""
    while len(s) > 3:
        out = "." + s[-3:] + out
        s = s[:-3]
    return s + out


def tl(v):
    if v is None:
        return "–"
    v = round(float(v) + 1e-9, 2)
    neg = v < 0
    whole, frac = f"{abs(v):.2f}".split(".")
    return ("-" if neg else "") + _group(int(whole)) + "," + frac + " TL"


def pct(rate):
    if rate is None:
        return "–"
    p = round(rate * 100, 4)
    s = f"{p:.4f}".rstrip("0").rstrip(".")
    return "%" + s.replace(".", ",")


MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]


def date_tr(iso):
    if not iso:
        return "–"
    y, m, d = (int(x) for x in iso.split("-"))
    return f"{d} {MONTHS[m - 1]} {y}"


def release_day(year, month):
    """TÜİK enflasyonu ayın 3'ünde, hafta sonuna gelirse ilk iş günü açıklar."""
    wd = datetime.date(year, month, 3).weekday()
    return 3 + {5: 2, 6: 1}.get(wd, 0)


# ---------- veri yardımcıları ----------
def entry(data, year, section, key):
    return (data.get("years", {}).get(str(year), {}).get(section, {}) or {}).get(key)


def usable(e):
    return bool(e) and e.get("status") in USABLE and e.get("value") is not None


def val(data, year, section, key):
    e = entry(data, year, section, key)
    return e["value"] if usable(e) else None


def sources_html(entries):
    seen, links = set(), []
    for e in entries:
        if not e:
            continue
        for s in e.get("sources") or ([{"name": "Kaynak", "url": e["source_url"]}] if e.get("source_url") else []):
            if s["url"] in seen:
                continue
            seen.add(s["url"])
            links.append(f'<a href="{esc(s["url"])}" rel="nofollow noopener" target="_blank">{esc(s["name"])}</a>')
    return ", ".join(links)


def last_checked(entries):
    dates = [e.get("last_checked") for e in entries if e and e.get("last_checked")]
    return max(dates) if dates else None


def fill(s, **kw):
    for k, v in kw.items():
        s = s.replace("{" + k + "}", str(v))
    return s


def table(caption, head, rows):
    th = "".join(f'<th scope="col">{esc(h)}</th>' for h in head)
    body = "".join("<tr>" + "".join(rows_cell(i, c) for i, c in enumerate(r)) + "</tr>" for r in rows)
    cap = f"<caption>{esc(caption)}</caption>" if caption else ""
    return f'<div class="table-wrap"><table class="params">{cap}<thead><tr>{th}</tr></thead><tbody>{body}</tbody></table></div>'


def rows_cell(i, c):
    # (metin, sınıf, html_mi)
    text, cls, raw = c if isinstance(c, tuple) else (c, "", False)
    content = text if raw else esc(str(text))
    if i == 0:
        return f'<th scope="row">{content}</th>'
    return f'<td class="{cls}">{content}</td>' if cls else f"<td>{content}</td>"


def lead_box(text, kind="hl"):
    return f'<p class="guide-answer {kind}">{text}</p>'


def latest_salary_year(data, year):
    """Asgari ücreti açıklanmış en yeni yıl (istenen yıl dahil, geriye doğru)."""
    for y in range(int(year), int(year) - 5, -1):
        if val(data, y, "salary", "minimum_wage_gross_monthly") is not None:
            return y
    return None


# ---------- sayfalar ----------
def asgari_facts(data, year):
    """Asgari ücret açıklandıysa sayfa metinlerinde kullanılan değerler; açıklanmadıysa None."""
    e = entry(data, year, "salary", "minimum_wage_gross_monthly")
    net = val(data, year, "salary", "minimum_wage_net_monthly")
    prev_y = str(int(year) - 1)
    prev = val(data, prev_y, "salary", "minimum_wage_net_monthly") if prev_y in data["years"] else None
    if not usable(e) or not net or not prev:
        return None
    return {"gross": tl(e["value"]), "net": tl(net).replace(",00 TL", " TL"), "prev": tl(prev), "diff": tl(net - prev),
            "raise": pct(round(net / prev - 1, 4)), "date": date_tr(e.get("effective_date"))}


def page_texts(kind, data, year, T):
    """Rakam açıklanınca başlık, açıklama, giriş ve SSS "açıklandı" hâline döner."""
    if kind == "asgaridegisen":
        a = degisen_amounts(data, year)
        k = f"guide.{kind}.faq"
        return {**T, k: [{"q": q["q"], "a": fill(q["a"], **degisen_texts(a))} for q in T[k]] if a else []}
    f = asgari_facts(data, year) if kind == "asgari" else None
    if not f:
        return T
    k = "guide.asgari."
    new = {k + n: fill(T[k + "done." + n], **f) for n in ("title", "description", "lead")}
    new[k + "faq"] = [{"q": q["q"], "a": fill(q["a"], **f)} for q in T[k + "done.faq"]] + T[k + "faq"][1:]
    return {**T, **new}


def guide_asgari(data, year, T):
    g =lambda k: T[f"guide.asgari.{k}"]
    parts = []
    gross_e = entry(data, year, "salary", "minimum_wage_gross_monthly")
    if usable(gross_e):
        net = val(data, year, "salary", "minimum_wage_net_monthly")
        parts.append(lead_box(esc(fill(g("announced"), year=year, gross=tl(gross_e["value"]), net=tl(net),
                                       date=date_tr(gross_e.get("effective_date"))))))
        f = asgari_facts(data, year)
        if f:
            p = str(int(year) - 1)
            parts.append(f'<p>{esc(fill(g("done.raise_line"), **f))}</p>')
            rows = []
            for key, label in (("minimum_wage_net_monthly", g("r_net")), ("minimum_wage_gross_monthly", g("r_gross"))):
                old, new = val(data, p, "salary", key), val(data, year, "salary", key)
                rows.append((label, num(old), num(new, True), num(new - old)))
            parts.append(f'<h2>{esc(g("done.compare"))}</h2>')
            parts.append(table("", ["", p, str(year), g("done.diff")], rows))
            if gross_e.get("status") != "verified":
                parts.append(f'<p class="muted">{esc(g("done.rounding"))}</p>')
    else:
        parts.append(lead_box(esc(fill(g("pending"), year=year)) + " " + esc(T["guide.common.no_estimate"]), "wait"))

    y = latest_salary_year(data, year)
    if y is not None:
        keys = ["minimum_wage_gross_monthly", "minimum_wage_net_monthly", "sgk_employee_rate", "unemployment_employee_rate",
                "sgk_employer_rate", "sgk_employer_incentive_rate", "unemployment_employer_rate"]
        es = [entry(data, y, "salary", k) for k in keys]
        v = {k: val(data, y, "salary", k) for k in keys}
        gross = v["minimum_wage_gross_monthly"]
        rows = [(g("r_gross"), (tl(gross), "num strong", False))]
        sgk = unemp = None
        if v["sgk_employee_rate"] is not None:
            sgk = round(gross * v["sgk_employee_rate"], 2)
            rows.append((fill(g("r_sgk"), rate=pct(v["sgk_employee_rate"])), ("−" + tl(sgk), "num", False)))
        if v["unemployment_employee_rate"] is not None:
            unemp = round(gross * v["unemployment_employee_rate"], 2)
            rows.append((fill(g("r_unemp"), rate=pct(v["unemployment_employee_rate"])), ("−" + tl(unemp), "num", False)))
        rows.append((g("r_tax"), (g("r_tax_val"), "num", False)))
        net = v["minimum_wage_net_monthly"]
        if net is None and sgk is not None and unemp is not None:
            net = round(gross - sgk - unemp, 2)
        rows.append((g("r_net"), (tl(net), "num strong", False)))
        if net:
            rows.append((g("r_daily"), (tl(net / 30), "num", False)))
        rows.append((g("r_hourly"), (tl(gross / 225), "num", False)))
        if all(v[k] is not None for k in ("sgk_employer_rate", "unemployment_employer_rate")):
            inc = v["sgk_employer_incentive_rate"] or 0
            cost = gross * (1 + v["sgk_employer_rate"] - inc + v["unemployment_employer_rate"])
            rows.append((g("r_cost"), (tl(cost), "num", False)))
        parts.append(f"<h2>{esc(fill(g('current_heading'), y=y))}</h2>")
        parts.append(table("", [T["js.param"], T["js.value"]], rows))
        parts.append(f'<p class="muted">{esc(T["js.sources"])}: {sources_html(es)}. '
                     f'{esc(fill(T["guide.common.checked"], date=date_tr(last_checked(es))))}</p>')
    return "\n".join(parts), last_checked([gross_e])


def guide_emekli(data, year, T):
    prev = str(int(year) - 1)
    g = lambda k: T[f"guide.emekli.{k}"]
    parts = []
    ssk = entry(data, year, "retiree", "ssk_bagkur_increase_rate_jan")
    mem = entry(data, year, "retiree", "civil_servant_retiree_increase_rate_jan")
    if usable(ssk):
        txt = fill(g("announced"), year=year, ssk=pct(ssk["value"]),
                   memur=pct(mem["value"]) if usable(mem) else T["js.not_announced"].lower())
        parts.append(lead_box(esc(txt)))
    else:
        parts.append(lead_box(esc(fill(g("pending"), year=year, prev=prev)) + " " + esc(T["guide.common.no_estimate"]), "wait"))

    keys = ["ssk_bagkur_increase_rate_jan", "ssk_bagkur_increase_rate_jul", "civil_servant_retiree_increase_rate_jan",
            "civil_servant_retiree_increase_rate_jul", "minimum_pension_monthly", "holiday_bonus_amount"]
    years = [prev, str(year)]
    rows, all_e = [], []
    for k in keys:
        cells = [T[f"params.{k}"]]
        for y in years:
            e = entry(data, y, "retiree", k)
            all_e.append(e)
            if usable(e):
                cells.append((pct(e["value"]) if e.get("unit") == "rate" else tl(e["value"]), "num strong", False))
            else:
                cells.append((T["js.not_announced"], "num", False))
        rows.append(tuple(cells))
    parts.append(f"<h2>{esc(fill(g('table_heading'), prev=prev, year=year))}</h2>")
    parts.append(table("", [T["js.param"], prev, year], rows))
    parts.append(f'<p class="muted">{esc(T["js.sources"])}: {sources_html(all_e)}. '
                 f'{esc(fill(T["guide.common.checked"], date=date_tr(last_checked(all_e))))}</p>')

    # Örnek: en son açıklanan SSK zammı
    for y, k, label in ((year, "ssk_bagkur_increase_rate_jul", "Temmuz"), (year, "ssk_bagkur_increase_rate_jan", "Ocak"),
                        (prev, "ssk_bagkur_increase_rate_jul", "Temmuz"), (prev, "ssk_bagkur_increase_rate_jan", "Ocak")):
        r = val(data, y, "retiree", k)
        if r is not None:
            parts.append(f"<h2>{esc(T['common.example'])}</h2>")
            parts.append(f'<p class="example">{esc(fill(g("example"), period=f"{label} {y}", rate=pct(r), new=tl(20000 * (1 + r))))}</p>')
            break
    return "\n".join(parts), last_checked(all_e)


def rent_months(data):
    out = {}
    for y, secs in data.get("years", {}).items():
        e = (secs.get("rent") or {}).get("cpi_12m_average_change")
        if e and isinstance(e.get("value"), dict):
            for k, v in e["value"].items():
                if isinstance(v, (int, float)):
                    m = (e.get("months") or {}).get(k) or {}
                    out[k] = {"rate": v, "status": m.get("status", e.get("status")), "sources": m.get("sources") or [],
                              "last_checked": m.get("last_checked") or e.get("last_checked")}
    return out


def guide_kira(data, year, T):
    g = lambda k: T[f"guide.kira.{k}"]
    months = rent_months(data)
    parts = []
    keys = sorted(months)
    if keys:
        k = keys[-1]
        dy, dm = (int(x) for x in k.split("-"))
        ry, rm = (dy + 1, 1) if dm == 12 else (dy, dm + 1)
        r = months[k]["rate"]
        parts.append(lead_box(esc(fill(g("latest"), month=f"{MONTHS[rm - 1]} {ry}", rate=pct(r), rent=tl(20000 * (1 + r))))))

    def year_rows(y):
        rows, any_rate = [], False
        for rm in range(1, 13):
            dy, dm = (y - 1, 12) if rm == 1 else (y, rm - 1)
            k = f"{dy}-{dm:02d}"
            m = months.get(k)
            if m:
                any_rate = True
                src = ", ".join(f'<a href="{esc(s["url"])}" rel="nofollow noopener" target="_blank">{esc(s["name"])}</a>'
                                for s in m["sources"])
                rows.append((f"{MONTHS[rm - 1]} {y}", (pct(m["rate"]), "num strong", False),
                             f"{MONTHS[dm - 1]} {dy}", (src or "–", "src", True)))
            else:
                rows.append((f"{MONTHS[rm - 1]} {y}", (fill(g("on_date"), date=f"{release_day(y, rm)} {MONTHS[rm - 1]} {y}"), "num", False),
                             f"{MONTHS[dm - 1]} {dy}", "–"))
        return rows, any_rate

    head = [T["kira.col_renewal"], T["kira.col_rate"], T["kira.col_data"], T["kira.col_sources"]]
    rows, _ = year_rows(int(year))
    parts.append(f"<h2>{esc(fill(g('table_heading'), year=year))}</h2>")
    parts.append(table("", head, rows))
    prev_rows, any_prev = year_rows(int(year) - 1)
    if any_prev:
        parts.append(f"<h2>{esc(fill(g('table_heading'), year=int(year) - 1))}</h2>")
        parts.append(table("", head, prev_rows))
    lc = last_checked(list(months.values()))
    if lc:
        parts.append(f'<p class="muted">{esc(fill(T["guide.common.checked"], date=date_tr(lc)))}</p>')
    return "\n".join(parts), lc


# ---------- konu anlatımları (metin i18n'de, rakamlar parametrelerden) ----------
ARTICLE_DATE = "2026-12-07"  # metinlerin son elden geçirildiği gün


def article(kind, T, values, tables, entries):
    """i18n'deki bölümleri rakamlarla doldurup sayfaya çevirir."""
    g = lambda k: T[f"guide.{kind}.{k}"]
    f = lambda s: esc(fill(s, **values))
    parts = [lead_box(f(g("answer")))]
    for s in g("sections"):
        if s.get("h"):
            parts.append(f"<h2>{f(s['h'])}</h2>")
        parts += [f"<p>{f(p)}</p>" for p in s.get("p", [])]
        if s.get("ul"):
            parts.append("<ul>" + "".join(f"<li>{f(x)}</li>" for x in s["ul"]) + "</ul>")
        if s.get("table"):
            parts.append(tables[s["table"]])
    links = "".join(f'<li><a href="{esc(x["u"])}" rel="noopener" target="_blank">{esc(x["n"])}</a></li>' for x in g("legal"))
    parts.append(f"<h2>{esc(T['guide.common.legal'])}</h2><ul>{links}</ul>")
    lc = last_checked(entries)
    src = sources_html(entries)
    if src:
        parts.append(f'<p class="muted">{esc(T["guide.common.data_sources"])}: {src}. '
                     f'{esc(fill(T["guide.common.checked"], date=date_tr(lc)))}</p>')
    parts.append(f'<p class="muted">{esc(T["guide.common.not_legal"])}</p>')
    return "\n".join(parts), max(lc or ARTICLE_DATE, ARTICLE_DATE)


def latest_entry(data, section, key):
    """Bugün yürürlükte olan en yeni yılın kaydı: (yıl, kayıt)."""
    today = datetime.date.today().isoformat()
    for y in sorted(data["years"], reverse=True):
        e = entry(data, y, section, key)
        # Açıklanmış ama henüz yürürlüğe girmemiş değer (ör. Aralık'ta açıklanan yeni asgari ücret) kullanılmaz.
        if usable(e) and (e.get("effective_date") or "") <= today:
            return y, e
    raise KeyError(f"{section}.{key} için kullanılabilir değer yok")


def num(v, strong=False):
    return (tl(v), "num strong" if strong else "num", False)


def guide_kidemnasil(data, year, T):
    periods = []
    for y in sorted(data["years"]):
        for k, label in (("severance_ceiling_jan", "Ocak–Haziran"), ("severance_ceiling_jul", "Temmuz–Aralık")):
            e = entry(data, y, "severance", k)
            if usable(e):
                periods.append((f"{label} {y}", e))
    period, ce = periods[-1]
    ceiling = ce["value"]
    _, se = latest_entry(data, "salary", "stamp_tax_rate")
    stamp = se["value"]
    high = math.ceil(ceiling * 1.3 / 5000) * 5000  # her dönemde tavanın üstünde kalan örnek ücret
    y3, m4, d15 = 50000 * 3, round(50000 * 4 / 12, 2), round(50000 * 15 / 365, 2)
    g1 = round(y3 + m4 + d15, 2)
    g2 = round(ceiling * 10, 2)
    s1, s2 = round(g1 * stamp, 2), round(g2 * stamp, 2)
    head = ["Adım", "Tutar"]
    tables = {
        "ex1": table("", head, [
            ("3 tam yıl: 50.000 × 3", num(y3)), ("4 ay: 50.000 × 4 ÷ 12", num(m4)), ("15 gün: 50.000 × 15 ÷ 365", num(d15)),
            ("Brüt kıdem tazminatı", num(g1, True)), (f"Damga vergisi ({pct(stamp)})", num(-s1)), ("Eline geçecek net tutar", num(g1 - s1, True))]),
        "ex2": table("", head, [
            (f"Tavan olmasaydı: {tl(high)} × 10", num(high * 10)), (f"Tavanla: {tl(ceiling)} × 10", num(g2, True)),
            (f"Damga vergisi ({pct(stamp)})", num(-s2)), ("Eline geçecek net tutar", num(g2 - s2, True))]),
        "ceilings": table("", ["İşten ayrılma tarihi", "Bir yıl için tavan"], [(p, num(e["value"], True)) for p, e in periods]),
        "notice": table("", ["Çalışma süresi", "Bildirim süresi"], [
            ("6 aydan az", "2 hafta"), ("6 ay – 1,5 yıl", "4 hafta"), ("1,5 yıl – 3 yıl", "6 hafta"), ("3 yıldan fazla", "8 hafta")]),
    }
    return article("kidemnasil", T, {"period": period, "ceiling": tl(ceiling), "high": tl(high), "stamp": pct(stamp)},
                   tables, [e for _, e in periods] + [se])


def guide_kiranasil(data, year, T):
    months = rent_months(data)
    k = max(months)
    m = months[k]
    dy, dm = (int(x) for x in k.split("-"))
    ry, rm = (dy + 1, 1) if dm == 12 else (dy, dm + 1)
    r = m["rate"]
    rows = [(tl(x), num(x * r), num(x * (1 + r), True)) for x in (10000, 15000, 20000, 30000, 50000)]
    tables = {"rents": table("", ["Mevcut kira", "En fazla artış", "En fazla yeni kira"], rows)}
    return article("kiranasil", T, {"month": f"{MONTHS[rm - 1]} {ry}", "rate": pct(r), "rent20": tl(20000 * (1 + r))}, tables, [m])


def loan(principal, rate, n, tax):
    r = rate * (1 + tax)
    return principal * r / (1 - (1 + r) ** -n)


def guide_kredinasil(data, year, T):
    _, ke = latest_entry(data, "loans", "loan_kkdf_consumer_rate")
    _, be = latest_entry(data, "loans", "loan_bsmv_consumer_rate")
    P, rate, tax = 100000, 0.03, ke["value"] + be["value"]
    p12 = loan(P, rate, 12, tax)
    r = rate * (1 + tax)
    last_balance = p12 / (1 + r)  # son taksitten önce kalan borç
    split = lambda bal: (num(p12 - bal * r), num(bal * rate), num(bal * rate * tax), num(p12, True))
    tables = {
        "split": table("", ["Taksit", "Anapara", "Faiz", "KKDF + BSMV", "Toplam"],
                       [("1.00a0taksit", *split(P)), ("12.00a0taksit", *split(last_balance))]),
        "terms": table("", ["Vade", "Aylık taksit", "Toplam geri ödeme", "Faiz ve vergi"],
                       [(f"{n}00a0ay", num(loan(P, rate, n, tax)), num(loan(P, rate, n, tax) * n, True), num(loan(P, rate, n, tax) * n - P))
                        for n in (6, 12, 24, 36)]),
    }
    values = {"kkdf": pct(ke["value"]), "bsmv": pct(be["value"]), "taxed": pct(r), "tax100": tl(100 * tax),
              "p12": tl(p12), "t12": tl(p12 * 12), "p12h": tl(loan(P, rate, 12, 0))}
    return article("kredinasil", T, values, tables, [ke, be])


def guide_issizliknasil(data, year, T):
    my, me = latest_entry(data, "salary", "minimum_wage_gross_monthly")
    _, se = latest_entry(data, "salary", "stamp_tax_rate")
    cap, stamp = round(me["value"] * 0.8, 2), se["value"]
    rows = []
    for avg in (30000, 80000):
        raw = round(avg * 0.4, 2)
        gross = min(raw, cap)
        rows.append((tl(avg), num(raw), num(gross, True), num(-round(gross * stamp, 2)), num(gross - round(gross * stamp, 2), True)))
    tables = {
        "amounts": table("", ["Son 4 ay ortalama brüt", "%40'ı", "Ödenecek brüt", "Damga vergisi", "Aylık net"], rows),
        "durations": table("", ["Son 3 yıldaki prim günü", "Ödenek süresi"], [
            ("600 gün", "180 gün (6 ay)"), ("900 gün", "240 gün (8 ay)"), ("1080 gün", "300 gün (10 ay)")]),
    }
    return article("issizliknasil", T, {"cap": tl(cap), "minwage": tl(me["value"]), "year": my, "stamp": pct(stamp)}, tables, [me, se])


def guide_izinnasil(data, year, T):
    tables = {"days": table("", ["Aynı işverende çalışma süresi", "En az yıllık izin"], [
        ("1 yıldan 5 yıla kadar (5 yıl dahil)", "14 gün"), ("5 yıldan fazla, 15 yıldan az", "20 gün"), ("15 yıl ve daha fazla", "26 gün")])}
    return article("izinnasil", T, {}, tables, [])


def guide_mesainasil(data, year, T):
    w = 45000
    h = w / 225
    r50, r25 = round(10 * h * 1.5, 2), round(4 * h * 1.25, 2)
    tables = {"example": table("", ["Adım", "Tutar"], [
        ("Saatlik ücret: 45.000 ÷ 225", num(h)), ("10 saat fazla mesai: 10 × saatlik × 1,5", num(r50)),
        ("4 saat fazla sürelerle çalışma: 4 × saatlik × 1,25", num(r25)), ("Toplam brüt ek ödeme", num(r50 + r25, True))])}
    return article("mesainasil", T, {"hourly": tl(h), "ot1": tl(h * 1.5), "day": tl(w / 30)}, tables, [])


def guide_rapornasil(data, year, T):
    _, me = latest_entry(data, "salary", "minimum_wage_gross_monthly")
    _, ce = latest_entry(data, "salary", "sgk_ceiling_monthly")
    floor, ceil = me["value"] / 30, ce["value"] / 30
    earn = 540000  # 360 günde (ayda 45.000 TL brüt)
    daily = min(max(earn / 360, floor), ceil)
    pay = round(daily * 2 / 3, 2)
    tables = {
        "types": table("", ["Rapor türü", "Prim şartı", "Ödeme başlangıcı", "Oran"], [
            ("Hastalık", "Son 1 yılda en az 90 gün", "Raporun 3. günü", "Ayakta 2/3, yatarak 1/2"),
            ("İş kazası, meslek hastalığı", "Yok", "İlk gün", "Ayakta 2/3, yatarak 1/2"),
            ("Doğum (analık)", "Doğumdan önceki 1 yılda en az 90 gün", "Doğum izni boyunca", "2/3")]),
        "example": table("", ["Adım", "Tutar"], [
            (f"Günlük kazanç: {tl(earn)} ÷ 360", num(daily)), ("Günlük ödenek (ayakta tedavi, 2/3)", num(pay)),
            ("Ödenen gün: 10 − 2 bekleme günü", "8 gün"), ("Toplam rapor parası", num(pay * 8, True))]),
    }
    return article("rapornasil", T, {"earn": tl(earn)}, tables, [me, ce])


def degisen_amounts(data, year):
    """Asgari ücrete bağlı tutarlar. Oranlar: 5510 md. 41/52/81/82, 4447 md. 50, 3308 md. 25; GSS %6 (Cumhurbaşkanı kararı)."""
    gross = val(data, year, "salary", "minimum_wage_gross_monthly")
    net = val(data, year, "salary", "minimum_wage_net_monthly")
    stamp = val(data, year, "salary", "stamp_tax_rate")
    mult = val(data, year, "salary", "sgk_ceiling_multiplier")
    if None in (gross, net, stamp, mult):
        return None
    return {"imin": gross * 0.4 * (1 - stamp), "imax": gross * 0.8 * (1 - stamp), "gss": gross * 0.06, "gelir": gross / 3,
            "istege": gross * 0.33, "ask": gross / 30 * 0.45, "dog": gross / 30 * 0.32, "st30": net * 0.30,
            "st15": net * 0.15, "kalfa": net * 0.50, "ceil": gross * mult, "gross": gross}


def guide_asgaridegisen(data, year, T):
    prev = str(int(year) - 1)
    new, old = degisen_amounts(data, year), degisen_amounts(data, prev)
    if not new or not old:
        return lead_box(esc(fill(T["guide.asgari.pending"], year=year)) + " " + esc(T["guide.common.no_estimate"]), "wait"), None
    whole = lambda v: tl(round(v)).replace(",00 TL", " TL")
    show = lambda k, v: tl(v) if k in ("ask", "dog") else whole(v)
    labels = [("imin", "İşsizlik maaşı, asgari ücretli (net)"), ("imax", "En yüksek işsizlik maaşı (net)"), ("gss", "GSS primi (aylık)"),
              ("istege", "İsteğe bağlı sigorta primi (aylık, en az)"), ("ask", "Askerlik borçlanması (1 gün, en az)"),
              ("dog", "Doğum borçlanması (1 gün, en az)"), ("st30", "Stajyer ücreti (20 ve üzeri çalışan)"),
              ("st15", "Stajyer ücreti (20'den az çalışan)"), ("kalfa", "Kalfa, 12. sınıf öğrencisi ücreti"), ("ceil", "SGK tavanı (aylık brüt)")]
    cell = lambda k, v, strong=False: (show(k, v), "num strong" if strong else "num", False)
    debt = [(n, *(((whole(a[k] * days)), "num", False) for a in (old, new)), (whole((new[k] - old[k]) * days), "num strong", False))
            for n, k, days in (("Askerlik, 12 ay (360 gün)", "ask", 360), ("Doğum, 1 yıl (360 gün)", "dog", 360),
                               ("Doğum, 2 yıl (720 gün)", "dog", 720))]
    tables = {"all": table("", ["Ödeme", prev, str(year)], [(n, cell(k, old[k]), cell(k, new[k], True)) for k, n in labels]),
              "debt": table("", ["Borçlanma", prev, str(year), "Fark"], debt)}
    return article("asgaridegisen", T, degisen_texts(new), tables, [entry(data, year, "salary", "minimum_wage_gross_monthly")])


def degisen_texts(a):
    return {k: tl(v) if k in ("ask", "dog", "gross") else tl(round(v)).replace(",00 TL", " TL") for k, v in a.items()}


GUIDES = {"asgari": guide_asgari, "asgaridegisen": guide_asgaridegisen, "emekli": guide_emekli, "kira": guide_kira,
          "kidemnasil": guide_kidemnasil, "kiranasil": guide_kiranasil, "kredinasil": guide_kredinasil,
          "issizliknasil": guide_issizliknasil, "izinnasil": guide_izinnasil, "mesainasil": guide_mesainasil,
          "rapornasil": guide_rapornasil}
TOOL = {"asgari": ("maas", "/maas-hesaplama/"), "asgaridegisen": ("maas", "/maas-hesaplama/"), "emekli": ("emekli", "/emekli-maas-zammi-hesaplama/"),
        "kira": ("kira", "/kira-artis-hesaplama/"), "kidemnasil": ("kidem", "/kidem-tazminati-hesaplama/"),
        "kiranasil": ("kira", "/kira-artis-hesaplama/"), "kredinasil": ("kredi", "/kredi-hesaplama/"),
        "issizliknasil": ("issizlik", "/issizlik-maasi-hesaplama/"), "izinnasil": ("izin", "/yillik-izin-hesaplama/"), "mesainasil": ("mesai", "/fazla-mesai-hesaplama/"), "rapornasil": ("rapor", "/rapor-parasi-hesaplama/")}


def render_guide(kind, data, year, T):
    return GUIDES[kind](data, year, T)
