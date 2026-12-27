Нүд амраах сануулагчийн анхны хувилбар.

## Аль файлыг татах вэ

| Систем | Файл |
|---|---|
| Windows, суулгах | `EyeOwl-Setup-1.0.0.exe` |
| Windows, суулгахгүй ажиллуулах | `EyeOwl-Portable-1.0.0.exe` |
| macOS, Apple Silicon (M1 ба түүнээс хойш) | `EyeOwl-1.0.0-arm64.dmg` |
| macOS, Intel | `EyeOwl-1.0.0.dmg` |
| Ubuntu, Debian | `.deb` |
| Бусад Linux | `.AppImage` |

## Анх нээхэд

Файлууд тоон гарын үсэггүй тул систем анхааруулж магадгүй.

- **Windows**: SmartScreen гарвал "More info", дараа нь "Run anyway" дарна.
- **macOS**: Applications руу хуулаад нээгдэхгүй бол Terminal дээр `xattr -cr /Applications/EyeOwl.app` ажиллуулна.
- **Linux**: AppImage файлд `chmod +x` өгнө.

## Туршилтын байдал

Үндсэн ажиллагааг Windows 11 дээр шалгасан. macOS болон Linux хувилбар build, автомат тестээ давсан ч жинхэнэ төхөөрөмж дээр хараахан туршигдаагүй. Алдаа олбол Issues хэсэгт бичнэ үү.
