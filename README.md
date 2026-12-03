# Kaç Para

Maaş ve asgari ücret, kira artışı, ev alım-satım masrafı ve emlakçı komisyonu, kurye kazancı ve emekli maaş zammı hesaplama sitesi. Sadece HTML, CSS ve JavaScript; sunucu ve veritabanı yok.

## Nasıl çalışır?
- Bütün oranlar tek dosyada: `data/parameters.json`. Her değerin kaynağı, tarihi ve durumu yanında yazar.
- `tools/update_data.py` Bakanlık, Resmî Gazete ve haber kaynaklarını okur. Yalnızca kesinleşmiş rakamları alır ("beklenen", "talep" gibi ifadeleri asla almaz). Kaynaklar aynı rakamı söylerse günceller, çelişirse hiçbir şeyi değiştirmez ve GitHub'da bildirim açar.
- GitHub bu işi kendi sunucularında yapar (`.github/workflows/update-and-deploy.yml`): 15-31 Aralık ve 1-10 Ocak arasında 15 dakikada bir, diğer zamanlarda saatte bir. Testlerden biri bile başarısız olursa site yayınlanmaz.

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
