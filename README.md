# ScrcpyHub — Monochrome Liquid Glass Studio

Aplikasi companion all-in-one untuk **Screen Mirror (scrcpy 3.3.4)**, **GPU PC → HP Stream 60 FPS (AMD AMF / NVENC / QSV + WebCodecs)**, **Standalone HP Webcam**, **File Manager dengan Thumbnail & Preview**, **RAM Cleaner**, **Fix Center**, dan **ScrcpyHub Mobile Android App (Flutter)**.

## Cara Menjalankan
1. **Jalankan di PC**: Klik dua kali **`ScrcpyHub.bat`** → otomatis membuka `http://localhost:3000`.
2. **Aktifkan HP sebagai Webcam PC (opsional, 1x saja)**: Klik dua kali **`Install-Webcam-Driver.bat`** → klik **Yes** pada popup Administrator (UAC).
3. **Install Aplikasi Mobile di HP Android**: Gunakan file **`releases/ScrcpyHub-Mobile.apk`** atau klik tombol **Install APK Mobile ke HP (ADB)** di tab *PC → HP Stream*.

## Struktur Folder
```text
scrcpy-with-gui/
├── ScrcpyHub.bat                 # Launcher utama (1-klik jalankan server + buka browser)
├── Install-Webcam-Driver.bat     # Installer driver ScrcpyHub Virtual Camera (tanpa OBS)
├── README.md                     # Dokumentasi singkat
├── bin/                          # Runtime binary & DLL (tidak perlu disentuh)
│   ├── scrcpy/                   # scrcpy.exe, adb.exe, scrcpy-server, SDL2 & codec DLL
│   ├── ffmpeg/                   # Portable ffmpeg.exe (GPU H.264 AMF/NVENC/QSV + DXGI)
│   └── vcam/                     # DirectShow Virtual Camera DLL (32-bit & 64-bit)
├── hub/                          # Server Node.js + Web UI (Monochrome Liquid Glass)
│   ├── public/                   # Frontend HTML, CSS, JS, & client.html
│   ├── scripts/                  # Helper Python (vcam-bridge.py) & PowerShell input
│   ├── server.js                 # Express + WebSocket API server
│   ├── stream-engine.js          # GPU H.264 + DXGI + WebCodecs/MSE streaming engine
│   └── settings.json             # Pengaturan tema & interval refresh
├── mobile/                       # Source code Flutter Android App (ScrcpyHub Mobile)
└── releases/                     # File build siap install (ScrcpyHub-Mobile.apk)
```
