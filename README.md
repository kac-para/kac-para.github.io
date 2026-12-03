# Kaç Para

Maaş ve asgari ücret, kira artışı, ev alım-satım masrafı ve emlakçı komisyonu, kurye kazancı ve emekli maaş zammı hesaplama sitesi. Sadece HTML, CSS ve JavaScript; sunucu ve veritabanı yok.

## Nasıl çalışır?
- Bütün oranlar tek dosyada: `data/parameters.json`. Her değerin kaynağı, tarihi ve durumu yanında yazar.
- `tools/update_data.py` Bakanlık, Resmî Gazete ve haber kaynaklarını okur. Yalnızca kesinleşmiş rakamları alır ("beklenen", "talep" gibi ifadeleri asla almaz). Kaynaklar aynı rakamı söylerse günceller, çelişirse hiçbir şeyi değiştirmez ve GitHub'da bildirim açar.
- GitHub bu işi kendi sunucularında yapar (`.github/workflows/update-and-deploy.yml`): 15-31 Aralık ve 1-10 Ocak arasında 15 dakikada bir, diğer zamanlarda saatte bir. Testlerden biri bile başarısız olursa site yayınlanmaz.

## Hangi veri nereden gelir?
| Veri | Kaynak | Kural |
|---|---|---|
| Asgari ücret (net/brüt) | Çalışma Bakanlığı, Resmî Gazete, 6 haber kuruluşu | Resmî kaynak veya 3 haber aynı rakam; net-brüt çapraz kontrol |
| Gelir vergisi dilimleri | Resmî Gazete tebliği | Yalnızca resmî metin; metindeki vergi tutarları yeniden hesaplanarak doğrulanır |
| SGK tavanı | Hesaplanır | Brüt asgari ücret x kanundaki kat sayı |
| Kira artış oranı (TÜFE 12 ay ort.) | TCMB EVDS (anahtar gerekir) + haberler | TCMB endeksinden kanuni formülle; haberler 3 kaynakla |
| SSK/Bağ-Kur emekli zammı | TCMB EVDS + haberler | 6 aylık TÜFE değişimi; ara dönem ("5 aylık") rakamlar alınmaz |
| Memur emeklisi zammı, en düşük emekli aylığı, bayram ikramiyesi | Resmî Gazete + haberler | Asgari ücretle aynı kural |
| Tapu döner sermaye | Resmî Gazete + haberler | Asgari ücretle aynı kural |
| Tapu harcı oranı, KDV, emlakçı sınırı | Kanun/yönetmelik | Resmî Gazete'de ilgili düzenleme çıkarsa GitHub'da bildirim açılır |
| Akaryakıt (İstanbul) | Opet, Petrol Ofisi | İki şirket en fazla %4 farklıysa ortalama |

**TCMB anahtarı:** evds3.tcmb.gov.tr adresinden ücretsiz alınır, GitHub deposunda Settings → Secrets → Actions altına `EVDS_API_KEY` adıyla eklenir.
**Alan adı:** Alındığında Settings → Variables → Actions altına `CUSTOM_DOMAIN` (ör. `kacpara.com`) eklenir.

## Bilgisayarda deneme
```
python serve.py                              # site: http://localhost:8080  testler: /_tests/
python -m unittest discover -s tests_py      # güncelleme testleri
python tools/update_data.py                  # kaynakları oku (deneme, dosyaya yazmaz)
python tools/new_year.py 2028                # yeni yıl ekle
```

## Durum değerleri
- `verified`: resmî kaynakla doğrulandı
- `announced`: en az 3 haber kuruluşu aynı rakamı verdi; resmî yayın bekleniyor (sitede etiketle gösterilir)
- `needs_verification`: henüz yok; hesaplamada kullanılmaz

Sonuçlar bilgilendirme amaçlıdır; resmî belge değildir.
