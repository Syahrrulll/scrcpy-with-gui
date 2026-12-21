/* ── Language: Bahasa Indonesia (source) or English ──────────────────────────
   The page and the scripts are written in Indonesian. In English mode every
   interface text node, placeholder, title and alt is looked up here and swapped;
   text added later (toasts, status lines, lists) is caught by a MutationObserver.
   Device data, file and app names, logs and terminal output are never touched. */
(function () {
  const STORE_KEY = 'scrcpyhub-lang';

  // Whole-string translations. Keys are the Indonesian text with spaces collapsed.
  const EXACT = {
    // sidebar
    'ADB dan scrcpy, v2.0': 'ADB and scrcpy, v2.0',
    'Memuat device…': 'Loading devices…',
    'Tidak ada device': 'No device',
    'Device terhubung': 'Device connected',
    'Tidak ada device terhubung': 'No devices connected',
    'Putuskan device': 'Disconnect device',
    'Device USB: cabut kabel untuk memutus': 'USB device: unplug the cable to disconnect',
    'Merekam': 'Recording',

    // dashboard
    'Status perangkat dan aksi cepat': 'Device status and quick actions',
    'Mendeteksi…': 'Detecting…',
    'Hubungkan perangkat via USB': 'Connect a device over USB',
    'Baterai': 'Battery',
    'Baterai, mengisi': 'Battery, charging',
    'RAM terpakai': 'RAM in use',
    'Storage terpakai': 'Storage in use',
    'CPU dan sistem': 'CPU and system',
    'Suhu': 'Temperature',
    'Jaringan': 'Network',
    'Sinyal': 'Signal',
    'Layar': 'Display',
    'Resolusi': 'Resolution',
    'Kecerahan': 'Brightness',
    'Orientasi': 'Orientation',
    'Aksi cepat': 'Quick actions',
    'Nyalakan layar': 'Wake screen',
    'Kunci layar': 'Lock screen',
    'Redup': 'Dim',
    'Paling terang': 'Brightest',
    'Mulai mirror': 'Start mirror',
    'Navigasi': 'Navigation',
    'Suara dan koneksi': 'Sound and connectivity',
    'Mode pesawat': 'Airplane mode',
    'Senter': 'Flashlight',
    'Musik': 'Music',
    'Aplikasi': 'Apps',
    'Aplikasi kamera': 'Camera app',
    'Pengaturan HP': 'Phone settings',
    'Salin notifikasi': 'Copy notification',
    'Buka folder': 'Open folder',
    'Buka file': 'Open file',
    'Sistem': 'System',
    'Hapus cache': 'Clear cache',
    'Bersihkan RAM': 'Free up RAM',
    'File tersimpan di Desktop': 'Files saved to Desktop',
    'Muat ulang': 'Reload',
    'Kirim teks ke HP': 'Send text to phone',
    'Teks untuk diketik di HP': 'Text to type on the phone',
    'Kirim': 'Send',
    'Buka di Explorer': 'Open in Explorer',

    // screen mirror
    'Tampilkan dan kendalikan layar HP di PC dengan scrcpy': 'Show and control your phone screen on the PC with scrcpy',
    'Video dan tampilan': 'Video and display',
    'Resolusi maksimal': 'Max resolution',
    'FPS maksimal': 'Max FPS',
    'Rotasi': 'Rotation',
    'Opsi tambahan': 'More options',
    'Tanpa audio': 'No audio',
    'Hanya lihat': 'View only',
    'Tidak berjalan': 'Not running',
    'Perintah': 'Command',

    // webcam
    'Pakai kamera HP sebagai webcam PC di Zoom, Discord atau OBS': 'Use the phone camera as a PC webcam in Zoom, Discord or OBS',
    'Mengecek…': 'Checking…',
    'Tidak terhubung': 'Not connected',
    'Terhubung': 'Connected',
    'Terhubung (Virtual Cam aktif)': 'Connected (Virtual Cam on)',
    'Tes koneksi OBS': 'Test OBS connection',
    'Metode virtual camera': 'Virtual camera method',
    'ScrcpyHub Direct Driver (mandiri, tanpa OBS)': 'ScrcpyHub Direct Driver (standalone, no OBS)',
    'OBS Studio Bridge (perlu OBS Studio)': 'OBS Studio Bridge (needs OBS Studio)',
    'Web preview saja (hanya tampil di dashboard)': 'Web preview only (shown in the dashboard)',
    'Pilih': 'Choose',
    'untuk mendaftarkan kamera langsung ke Windows. Pilih OBS Studio Bridge jika gambar perlu lewat OBS Studio.': 'to register the camera directly with Windows. Choose OBS Studio Bridge if the picture has to go through OBS Studio.',
    '0° (portrait)': '0° (portrait)',
    'Flip kamera': 'Flip camera',
    'Vertikal': 'Vertical',
    '1.0x normal, 4.0x maksimal': '1.0x normal, 4.0x maximum',
    'Kamera HP': 'Phone camera',
    'Kamera belakang utama (ID 0)': 'Main rear camera (ID 0)',
    'Kamera depan (ID 1)': 'Front camera (ID 1)',
    'Kamera belakang 2 (ID 2)': 'Rear camera 2 (ID 2)',
    'Kamera belakang 3 (ID 3)': 'Rear camera 3 (ID 3)',
    'Kamera belakang 4 (ID 4)': 'Rear camera 4 (ID 4)',
    'Kamera Belakang Utama (ID 0)': 'Main rear camera (ID 0)',
    'Kamera Depan (ID 1)': 'Front camera (ID 1)',
    'Kamera Belakang 2 (ID 2)': 'Rear camera 2 (ID 2)',
    'Muat ulang daftar kamera': 'Reload camera list',
    'Mendeteksi kamera HP…': 'Detecting phone cameras…',
    'Resolusi kamera': 'Camera resolution',
    '720p (1280×720), disarankan': '720p (1280×720), recommended',
    'Frame rate kamera': 'Camera frame rate',
    '15 FPS (stabil)': '15 FPS (stable)',
    '24 FPS (sinematik)': '24 FPS (cinematic)',
    'Tampilkan jendela scrcpy': 'Show the scrcpy window',
    'Munculkan jendela scrcpy di desktop untuk melihat status kamera atau debugging. Biarkan kosong untuk berjalan tersembunyi.': 'Show the scrcpy window on the desktop to see the camera status or debug. Leave unchecked to run hidden.',
    'URL stream preview (MJPEG)': 'Preview stream URL (MJPEG)',
    'Klik Mulai webcam, OBS Virtual Camera aktif otomatis, lalu pilih kamera itu di Zoom atau Discord.': 'Click Start webcam, OBS Virtual Camera turns on by itself, then pick that camera in Zoom or Discord.',
    'Perintah scrcpy': 'scrcpy command',
    'Status webcam': 'Webcam status',
    'Tidak aktif': 'Off',
    'Aktif': 'On',
    'Preview webcam': 'Webcam preview',
    'Cara kerja': 'How it works',
    'Pastikan HP terhubung lewat USB atau Wireless ADB': 'Make sure the phone is connected over USB or Wireless ADB',
    'Pastikan ffmpeg tersedia (lihat status di atas)': 'Make sure ffmpeg is available (see the status above)',
    'Pilih kamera, lalu klik Mulai webcam': 'Pick a camera, then click Start webcam',
    'OBS Virtual Camera aktif otomatis. Pilih "OBS Virtual Camera" di Zoom atau Discord.': 'OBS Virtual Camera turns on by itself. Pick "OBS Virtual Camera" in Zoom or Discord.',
    'Cek ulang status': 'Check status again',
    'Mengecek driver…': 'Checking the driver…',
    'Mengecek status driver...': 'Checking the driver…',
    'Install driver perlu hak Administrator': 'Installing the driver needs Administrator rights',
    'Kamera DirectShow di Windows': 'DirectShow cameras on Windows',
    'Mengecek kamera…': 'Checking cameras…',
    'Mengecek kamera di Windows…': 'Checking cameras on Windows…',
    'Mulai webcam': 'Start webcam',
    'Stop webcam': 'Stop webcam',
    'Pilih HP terlebih dahulu di Dashboard': 'Pick a phone on the Dashboard first',
    'Driver terinstall — Virtual Camera siap digunakan': 'Driver installed, Virtual Camera is ready',
    'DLL tersedia tapi belum diregister. Klik Install Driver.': 'The DLL is there but not registered yet. Click Install.',
    'DLL tidak ditemukan': 'DLL not found',
    'Tidak ada kamera terdeteksi di Windows': 'No cameras found on Windows',
    'ffmpeg tidak ditemukan.': 'ffmpeg not found.',
    'Install ffmpeg dan tambahkan ke PATH Windows.': 'Install ffmpeg and add it to the Windows PATH.',
    'Pastikan OBS Studio berjalan & WebSocket aktif': 'Make sure OBS Studio is running and WebSocket is on',
    'Driver berhasil diinstall': 'Driver installed',
    'Driver diuninstall': 'Driver uninstalled',
    'Webcam aktif': 'Webcam on',
    'Webcam dihentikan': 'Webcam stopped',
    'Webcam aktif. OBS Virtual Camera siap digunakan di Zoom/Discord.': 'Webcam on. OBS Virtual Camera is ready in Zoom/Discord.',
    'Webcam aktif. OBS terhubung tapi Virtual Camera gagal start. Cek OBS Studio.': 'Webcam on. OBS is connected but Virtual Camera did not start. Check OBS Studio.',
    'Webcam aktif. Preview tersedia, tapi OBS tidak terhubung.': 'Webcam on. Preview is available, but OBS is not connected.',
    'Webcam aktif. Preview tersedia di browser.': 'Webcam on. Preview is available in the browser.',
    'ffmpeg tidak tersedia. Install ffmpeg dan tambahkan ke PATH dulu.': 'ffmpeg is not available. Install ffmpeg and add it to the PATH first.',
    'OBS terhubung': 'OBS connected',
    'WebSocket tidak terhubung': 'WebSocket not connected',
    'Menginstal Driver Webcam...': 'Installing the webcam driver…',
    'Menghapus Driver Webcam...': 'Removing the webcam driver…',
    'Driver Webcam berhasil diinstal': 'Webcam driver installed',
    'Driver Webcam berhasil dihapus': 'Webcam driver removed',
    'Gunakan OBS Automation jika OBS sudah terinstall. Atau gunakan OBS Driver untuk solusi standalone.': 'Use OBS Automation if OBS is installed. Or use the OBS Driver for a standalone setup.',
    'OBS Virtual Camera driver harus terinstall terlebih dahulu. Klik "Install Driver" jika belum.': 'The OBS Virtual Camera driver must be installed first. Click "Install Driver" if it is not.',
    'Mode preview only. Video hanya muncul di browser, tidak ada virtual camera untuk Zoom/Discord.': 'Preview only. Video shows in the browser only, with no virtual camera for Zoom/Discord.',

    // toolbox
    'Kecerahan, volume, APK, reboot dan tombol fisik HP': 'Brightness, volume, APKs, reboot and the phone\'s hardware keys',
    'Kecerahan layar': 'Screen brightness',
    'Volume media': 'Media volume',
    'Tarik file': 'Drop an',
    'ke sini': 'file here',
    'atau klik untuk memilih': 'or click to choose',
    'Tombol dan media': 'Keys and media',
    'Putar paksa': 'Force rotate',
    'Pilih file .apk yang valid': 'Choose a valid .apk file',

    // fix center
    'Perbaikan sekali klik dan toggle fitur Android lewat ADB': 'One-click fixes and Android feature toggles over ADB',
    'Favorit (Sony)': 'Favourites (Sony)',
    'Favorit': 'Favourite',
    'Matikan safe mode': 'Turn off safe mode',
    'Cegah masuk safe mode walau tombol volume tertekan saat boot': 'Stop safe mode from starting even if a volume key is held at boot',
    'Perbaiki layar blank': 'Fix blank screen',
    'Nonaktifkan sensor lid atau magnet yang mematikan layar': 'Turn off the lid or magnet sensor that switches the screen off',
    'Layar selalu menyala': 'Screen always on',
    'Set screen timeout ke maksimum': 'Set the screen timeout to maximum',
    'Lewati keyguard': 'Skip keyguard',
    'Buka lock screen tanpa PIN atau swipe': 'Open the lock screen without a PIN or swipe',
    'Layar dan tampilan': 'Screen and display',
    'Putar layar otomatis mengikuti posisi HP': 'Rotate the screen to follow how the phone is held',
    'Tema gelap sistem (night mode)': 'System dark theme (night mode)',
    'Kecerahan otomatis dari sensor cahaya': 'Automatic brightness from the light sensor',
    'Sembunyikan status bar dan navigasi': 'Hide the status bar and navigation',
    'Ukuran font': 'Font size',
    'Kecil (0.85x)': 'Small (0.85x)',
    'Perkecil teks sistem': 'Make system text smaller',
    'Kembalikan ukuran teks default': 'Reset text to the default size',
    'Besar (1.15x)': 'Large (1.15x)',
    'Perbesar teks sistem': 'Make system text larger',
    'Sangat besar (1.3x)': 'Extra large (1.3x)',
    'Teks sistem paling besar': 'Largest system text',
    'Sensor dan input': 'Sensors and input',
    'Tampilkan sentuhan': 'Show touches',
    'Titik visual di tempat layar disentuh': 'A dot wherever the screen is touched',
    'Getaran haptic': 'Haptic feedback',
    'Getaran saat mengetik atau menekan': 'Vibrate when typing or tapping',
    'GPS / lokasi': 'GPS / location',
    'Layanan lokasi GPS': 'GPS location services',
    'Lokasi pointer': 'Pointer location',
    'Garis bantu dan koordinat X/Y sentuhan di atas layar': 'Guide lines and X/Y touch coordinates on top of the screen',
    'Performa dan developer': 'Performance and developer',
    'Penghemat daya': 'Battery saver',
    'Batasi aktivitas background untuk hemat baterai': 'Limit background activity to save battery',
    'Animasi mati': 'Animations off',
    'Matikan animasi transisi, HP terasa instan': 'Turn off transition animations so the phone feels instant',
    'Animasi 0.5x': 'Animations 0.5x',
    'Animasi sistem dua kali lebih cepat': 'System animations twice as fast',
    'Animasi normal (1x)': 'Normal animations (1x)',
    'Kembalikan kecepatan animasi bawaan': 'Restore the default animation speed',
    'Tutup aplikasi background': 'Close background apps',
    'Bebaskan RAM dengan menutup aplikasi latar belakang': 'Free RAM by closing apps in the background',
    'Paksa sistem membebaskan memori yang tidak terpakai': 'Make the system release unused memory',
    'Matikan USB debugging': 'Turn off USB debugging',
    'Koneksi USB debug putus, perlu diaktifkan lagi di HP': 'Cuts the USB debug connection; turn it back on from the phone',
    'Koneksi': 'Connectivity',
    'Koneksi jaringan WiFi': 'WiFi network connection',
    'Audio dan transfer Bluetooth': 'Bluetooth audio and transfer',
    'Data seluler': 'Mobile data',
    'Internet dari kartu SIM': 'Internet from the SIM card',
    'Transfer jarak dekat dan e-money': 'Short-range transfer and e-money',
    'Bagikan internet HP ke PC lewat WiFi hotspot': 'Share the phone\'s internet with the PC over a WiFi hotspot',
    'Matikan semua radio nirkabel HP': 'Turn off all of the phone\'s wireless radios',
    'Catatan': 'Notes',
    'Fingerprint dan gyroscope': 'Fingerprint and gyroscope',
    'tidak bisa di-toggle lewat ADB tanpa root. Ini batasan Android.': 'cannot be toggled over ADB without root. This is an Android limit.',
    'mengubah fitur rotasi, bukan menyalakan atau mematikan sensornya.': 'changes the rotation feature, it does not turn the sensor on or off.',
    'Semua perubahan di Fix center tetap ada setelah reboot, kecuali Immersive mode.': 'Every change in Fix center survives a reboot, except Immersive mode.',
    'Ini akan menonaktifkan USB Debugging. Koneksi PC ke HP langsung putus. Lanjutkan?': 'This turns off USB debugging. The PC loses its connection to the phone right away. Continue?',
    'Berhasil': 'Done',
    'Berhasil diubah': 'Changed',
    'Font Kecil': 'Small font',
    'Font Normal': 'Normal font',
    'Font Besar': 'Large font',
    'Font Sangat Besar': 'Extra large font',
    'Animasi Mati': 'Animations off',
    'Animasi 1x': 'Animations 1x',
    'Tutup Background Apps': 'Close background apps',
    'Matikan USB Debugging': 'Turn off USB debugging',

    // app manager
    'Aplikasi yang terinstall di perangkat': 'Apps installed on the device',
    'Semua': 'All',
    'Cari package': 'Search packages',
    'Pilih filter di atas untuk memuat daftar aplikasi': 'Pick a filter above to load the app list',
    'Memuat daftar aplikasi...': 'Loading apps…',
    'Gagal memuat apps. Pastikan device terhubung.': 'Could not load apps. Make sure a device is connected.',
    'Tidak ada aplikasi ditemukan': 'No apps found',

    // file manager
    'Jelajahi dan kelola file di perangkat': 'Browse and manage files on the device',
    'Kembali': 'Back',
    'Memuat file…': 'Loading files…',
    'Memuat...': 'Loading…',
    'Folder kosong': 'Empty folder',
    'Mendownload file...': 'Downloading file…',
    'Membuka Desktop...': 'Opening Desktop…',

    // logcat
    'Log sistem Android, live': 'Android system log, live',
    'Verbose (semua)': 'Verbose (all)',
    'Error saja': 'Errors only',
    'Filter tag, misal ActivityManager': 'Filter tag, e.g. ActivityManager',
    'Unduh log': 'Download log',
    'Klik Start untuk mulai membaca logcat': 'Click Start to begin reading logcat',

    // wireless
    'Hubungkan perangkat tanpa kabel USB': 'Connect a device without a USB cable',
    '1. Aktifkan wireless (lewat USB dulu)': '1. Turn on wireless (over USB first)',
    'Pastikan HP terhubung lewat USB, lalu aktifkan ADB wireless di port 5555.': 'Make sure the phone is connected over USB, then turn on wireless ADB on port 5555.',
    'Aktifkan wireless ADB': 'Turn on wireless ADB',
    'Aktifkan ADB wireless': 'Turn on ADB wireless',
    'ADB wireless aktif': 'ADB wireless on',
    'Scan device': 'Scan devices',
    'Cabut USB, lalu isi form Connect di bawah': 'Unplug USB, then fill in the Connect form below',
    '2. Connect ke device': '2. Connect to the device',
    'Langkah-langkah': 'Steps',
    'Hubungkan HP ke PC dengan kabel USB': 'Connect the phone to the PC with a USB cable',
    'Klik Aktifkan wireless ADB untuk membuka port 5555': 'Click Turn on wireless ADB to open port 5555',
    'Catat IP address yang muncul, lalu cabut USB': 'Note the IP address that appears, then unplug USB',
    'Masukkan IP ke form Connect dan klik Connect': 'Enter the IP in the Connect form and click Connect',
    'Pastikan HP dan PC ada di WiFi yang sama': 'Make sure the phone and the PC are on the same WiFi',
    'Mengaktifkan wireless ADB...': 'Turning on wireless ADB…',
    'Gagal dapat IP. Pastikan HP terhubung ke WiFi.': 'Could not get an IP. Make sure the phone is on WiFi.',
    'Masukkan IP address': 'Enter an IP address',

    // shell
    'Shell interaktif langsung ke perangkat': 'Interactive shell straight to the device',
    'Klik Connect untuk memulai sesi ADB shell': 'Click Connect to start an ADB shell session',
    'ADB Shell siap. Ketik perintah di bawah.': 'ADB shell ready. Type a command below.',
    '— Session ditutup': '— Session closed',
    'Klik "Connect" dulu': 'Click "Connect" first',

    // settings
    'Konfigurasi ScrcpyHub': 'ScrcpyHub configuration',
    'Tampilan': 'Appearance',
    'Warna aksen': 'Accent colour',
    'Oranye': 'Orange',
    'Hijau': 'Green',
    'Kuning': 'Yellow',
    'Interval refresh dashboard': 'Dashboard refresh interval',
    'Simpan': 'Save',
    'Informasi': 'About',
    'Daftarkan ScrcpyHub Webcam': 'Register ScrcpyHub Webcam',
    'Hapus ScrcpyHub Webcam': 'Remove ScrcpyHub Webcam',
    'Mendaftarkan "ScrcpyHub Webcam" ke Windows agar bisa dipilih langsung di Zoom atau Discord. Perlu hak Administrator.': 'Registers "ScrcpyHub Webcam" with Windows so you can pick it directly in Zoom or Discord. Needs Administrator rights.',
    'Settings disimpan': 'Settings saved',

    // other messages from the scripts
    'Pilih device dulu di dropdown': 'Pick a device in the dropdown first',
    'Teks terkirim ke HP': 'Text sent to the phone',
    'Device tidak terhubung': 'Device not connected',
    'Gagal set brightness': 'Could not set brightness',
    'Gagal set volume': 'Could not set volume',
    'Hotspot aktif': 'Hotspot on',
    'Hotspot nonaktif': 'Hotspot off',
    'Recording dimulai': 'Recording started',
    'Menghentikan recording...': 'Stopping recording…',
    'Scrcpy berhasil dijalankan': 'scrcpy started',
    'Scrcpy dihentikan': 'scrcpy stopped',

    // server messages that are in Indonesian
    '⚠️ Kamera HP diblokir sistem Android. Beralih otomatis ke Screen Mirroring! Silakan BUKA aplikasi Kamera di HP Anda.': 'Android blocked the phone camera, so this switched to screen mirroring. Open the Camera app on your phone.',
    'ffmpeg tidak ditemukan di PATH. Install ffmpeg terlebih dahulu.': 'ffmpeg was not found in PATH. Install ffmpeg first.',
    'Gagal launch OBS. Pastikan obsPath di obs-config.json benar.': 'Could not start OBS. Check that obsPath in obs-config.json is correct.',
    'Pastikan OBS Studio berjalan dan WebSocket server aktif di Tools > WebSocket Server Settings': 'Make sure OBS Studio is running and the WebSocket server is on in Tools > WebSocket Server Settings',
    'OBS Virtual Camera aktif': 'OBS Virtual Camera on',
    'OBS Virtual Camera dihentikan': 'OBS Virtual Camera stopped',
  };

  // Messages built around a value. Each captured part is translated too, so a
  // server message inside "Gagal: …" comes out in English as well.
  const PREFIXES = [
    ['Gagal kirim teks: ', 'Could not send text: '],
    ['Device tidak terhubung: ', 'Device not connected: '],
    ['Gagal toggle flashlight: ', 'Could not toggle the flashlight: '],
    ['Gagal toggle hotspot: ', 'Could not toggle the hotspot: '],
    ['Gagal rotate: ', 'Could not rotate: '],
    ['Gagal mulai recording: ', 'Could not start recording: '],
    ['Gagal stop recording: ', 'Could not stop recording: '],
    ['Gagal buka folder: ', 'Could not open the folder: '],
    ['Gagal reboot: ', 'Could not reboot: '],
    ['Gagal download: ', 'Could not download: '],
    ['Gagal hapus: ', 'Could not delete: '],
    ['Gagal launch scrcpy: ', 'Could not start scrcpy: '],
    ['Gagal terhubung ke OBS: ', 'Could not connect to OBS: '],
    ['Gagal start webcam: ', 'Could not start the webcam: '],
    ['Gagal stop webcam: ', 'Could not stop the webcam: '],
    ['Gagal simpan: ', 'Could not save: '],
    ['Gagal install driver: ', 'Could not install the driver: '],
    ['Gagal cek driver: ', 'Could not check the driver: '],
    ['Gagal cek ffmpeg: ', 'Could not check ffmpeg: '],
    ['Gagal memuat: ', 'Could not load: '],
    ['Gagal memutus: ', 'Could not disconnect: '],
    ['Gagal: ', 'Failed: '],
    ['Menerapkan: ', 'Applying: '],
    ['Disimpan ke Desktop: ', 'Saved to Desktop: '],
    ['Wireless aktif. IP: ', 'Wireless on. IP: '],
  ];
  const PATTERNS = [
    [/^(\d+%), mengisi$/, (m) => `${m[1]}, charging`],
    [/^Reboot ke mode "(.+)"\?$/, (m) => `Reboot into ${m[1]} mode?`],
    [/^Rebooting ke (.+)\.\.\.$/, (m) => `Rebooting to ${m[1]}…`],
    [/^Mengubah status (.+)\.\.\.$/, (m) => `Changing ${t(m[1])}…`],
    [/^(\d+) device terhubung$/, (m) => `${m[1]} device${m[1] === '1' ? '' : 's'} connected`],
    [/^(\d+) aplikasi$/, (m) => `${m[1]} app${m[1] === '1' ? '' : 's'}`],
    [/^(.+) berhasil diinstall$/, (m) => `${m[1]} installed`],
    [/^(.+) diuninstall$/, (m) => `${m[1]} uninstalled`],
    [/^Putuskan (.+)\?$/, (m) => `Disconnect ${m[1]}?`],
    [/^(.+) diputus$/, (m) => `${m[1]} disconnected`],
    [/^Hapus "(.+)"\?$/, (m) => `Delete "${m[1]}"?`],
    [/^"(.+)" dihapus$/, (m) => `"${m[1]}" deleted`],
    [/^Connecting ke (.+)\.\.\.$/, (m) => `Connecting to ${m[1]}…`],
    [/^Terhubung ke (.+)$/, (m) => `Connected to ${m[1]}`],
    [/^Berjalan \(PID: (.+)\)$/, (m) => `Running (PID: ${m[1]})`],
    [/^Webcam aktif \(PID: (.+)\)$/, (m) => `Webcam on (PID: ${m[1]})`],
    [/^Mendeteksi kamera HP \((.+)\)\.\.\.$/, (m) => `Detecting phone cameras (${m[1]})…`],
    [/^Terdeteksi (\d+) kamera untuk HP (.+)$/, (m) => `Found ${m[1]} camera${m[1] === '1' ? '' : 's'} on ${m[2]}`],
    [/^Gagal mendeteksi kamera HP (.+), menggunakan fallback list\.$/, (m) => `Could not detect cameras on ${m[1]}, using the fallback list.`],
    [/^ffmpeg (.+) tersedia$/, (m) => `ffmpeg ${m[1]} available`],
    [/^(.+) berhasil$/, (m) => `${t(m[1])} done`],
  ];

  const norm = (s) => s.replace(/\s+/g, ' ').trim();

  // Indonesian -> English, or null when nothing matches (the text is left alone).
  function lookup(src) {
    const key = norm(src);
    if (!key) return null;
    if (Object.prototype.hasOwnProperty.call(EXACT, key)) return EXACT[key];
    for (const [id, en] of PREFIXES) if (key.startsWith(id)) return en + t(key.slice(id.length));
    for (const [re, fn] of PATTERNS) { const m = key.match(re); if (m) return fn(m); }
    const dots = key.match(/^(.+?)(\.\.\.|…)$/);           // 'Something...' -> 'Translated…'
    if (dots) { const inner = lookup(dots[1]); if (inner != null) return inner + '…'; }
    return null;
  }
  // Translate if possible, otherwise return the text unchanged.
  function t(src) { const out = lookup(src); return out == null ? src : out; }

  let lang = 'id';
  try { lang = localStorage.getItem(STORE_KEY) === 'en' ? 'en' : 'id'; } catch {}

  // Places whose text is data, not interface.
  const SKIP = '[data-no-i18n], script, style, code, .code-block, .breadcrumb, .file-name, .app-name, .saved-file-name, .driver-row .name, #dash-kernel, #wireless-ip-text';
  function skipText(node) {
    const el = node.parentElement;
    if (!el || el.closest(SKIP)) return true;
    const term = el.closest('.terminal-output');
    return !!term && !el.closest('.term-line.info'); // in terminals only our own info lines translate
  }

  const original = new WeakMap(); // text node -> Indonesian source
  const written = new WeakMap();  // text node -> what we last wrote
  function applyText(node) {
    if (skipText(node)) return;
    const current = node.nodeValue;
    if (written.get(node) !== current) original.set(node, current); // new source text from the app
    const src = original.get(node);
    let next = src;
    if (lang === 'en') {
      const en = lookup(src);
      if (en != null) {
        const lead = src.match(/^\s*/)[0], trail = src.match(/\s*$/)[0];
        next = lead + en + trail;
      }
    }
    if (next !== current) { written.set(node, next); node.nodeValue = next; }
    else written.set(node, current);
  }

  const ATTRS = ['placeholder', 'title', 'alt'];
  function applyAttrs(el) {
    if (el.closest(SKIP)) return;
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const store = 'data-i18n-' + a;
      const current = el.getAttribute(a);
      if (el.getAttribute(store + '-w') !== current) el.setAttribute(store, current);
      const src = el.getAttribute(store);
      const next = lang === 'en' ? t(src) : src;
      el.setAttribute(store + '-w', next);
      if (next !== current) el.setAttribute(a, next);
    }
  }

  function walk(root) {
    if (root.nodeType === Node.TEXT_NODE) return applyText(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    applyAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) applyText(n); else applyAttrs(n);
    }
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(walk);
      else if (r.type === 'characterData') applyText(r.target);
      else if (r.type === 'attributes' && ATTRS.includes(r.attributeName)) applyAttrs(r.target);
    }
  });

  // confirm() and alert() messages come from the scripts too.
  const nativeConfirm = window.confirm.bind(window);
  const nativeAlert = window.alert.bind(window);
  window.confirm = (msg) => nativeConfirm(lang === 'en' ? t(String(msg)) : msg);
  window.alert = (msg) => nativeAlert(lang === 'en' ? t(String(msg)) : msg);

  function syncSwitch() {
    document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('active', b.dataset.lang === lang));
  }

  function setLanguage(next) {
    lang = next === 'en' ? 'en' : 'id';
    try { localStorage.setItem(STORE_KEY, lang); } catch {}
    document.documentElement.lang = lang;
    walk(document.body);
    syncSwitch();
  }

  window.i18n = { t: (s) => (lang === 'en' ? t(s) : s), setLanguage, get language() { return lang; } };

  document.documentElement.lang = lang;
  walk(document.body);
  syncSwitch();
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => setLanguage(b.dataset.lang)));
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
})();
