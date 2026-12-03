# Doldurulacak parametreler (TODO)

Bütün değerler `data/parameters.json` dosyasındadır. Bu listedeki **hiçbir değer tahmin edilmedi**.
Hepsi `needs_verification` (doğrulanması gerekiyor) durumunda bekliyor.

Her değer için yapılacaklar:
1. Resmî kaynağı bulun (Resmî Gazete, GİB, SGK, TÜİK, Tapu ve Kadastro).
2. `value` alanına değeri yazın. Oranlar ondalık yazılır: yüzde 15 için `0.15`.
3. `source_url` alanına kaynağın bağlantısını yazın.
4. `effective_date` alanına yürürlük tarihini yazın (YYYY-AA-GG).
5. `last_checked` alanına kontrol ettiğiniz günü yazın.
6. `status` alanını `"verified"` yapın.

> Site, `verified` olmayan bir değer kullanırsa sayfada uyarı gösterir.
> Bir değer boşsa (`null`) o hesaplama yapılmaz ve hangi değerin eksik olduğu yazılır.

## Maaş (salary): 2026 ve 2027
- [ ] `minimum_wage_gross_monthly`: brüt asgari ücret (2026 için 33.030 TL girildi, yalnızca kaynak bağlantısı eksik)
- [ ] `sgk_employee_rate`: SGK işçi payı
- [ ] `unemployment_employee_rate`: işsizlik sigortası işçi payı
- [ ] `sgk_employer_rate`: SGK işveren payı
- [ ] `sgk_employer_incentive_rate`: işveren teşvik indirimi (teşvik yoksa 0)
- [ ] `unemployment_employer_rate`: işsizlik sigortası işveren payı
- [ ] `sgk_ceiling_monthly`: SGK prime esas kazanç üst sınırı
- [ ] `stamp_tax_rate`: damga vergisi oranı
- [ ] `income_tax_brackets_wage`: ücret gelirleri için gelir vergisi dilimleri

## Kira (rent): 2026 ve 2027
- [ ] `cpi_12m_average_change`: her ay için TÜFE 12 aylık ortalama değişim oranı (TÜİK)
- [ ] `residential_rent_increase_cap_rate`: konut kirası için yasal üst sınır (yoksa `null` bırakıp `verified` yapın)

## Ev alım-satım (property): 2026 ve 2027
- [ ] `title_deed_fee_rate_buyer`: tapu harcı alıcı oranı
- [ ] `title_deed_fee_rate_seller`: tapu harcı satıcı oranı
- [ ] `revolving_fund_fee_amount`: döner sermaye bedeli
- [ ] `agent_commission_cap_total_rate`: emlakçı hizmet bedeli yasal toplam üst sınırı
- [ ] `agent_commission_buyer_share`: toplam bedelin alıcıya düşen payı
- [ ] `agent_commission_vat_rate`: hizmet bedeline uygulanan KDV oranı

## Site ayarı
- [ ] `site.json` içindeki `base_url`: alan adınızı aldığınızda yazın (sitemap.xml için gerekli)
