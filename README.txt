SIMULASI BENGKEL (Pemodelan dan Simulasi - Modul 5 / TA-05)
Website statis (HTML + CSS + JavaScript), tanpa instalasi dan berjalan langsung di browser.

Cara menjalankan:
  1. Buka index.html langsung di browser (Chrome/Edge/Firefox).
  Opsional: python -m http.server 8000  lalu buka http://localhost:8000

Struktur & Fitur (5 Tab):
  1. Beranda        - Showcase editorial dengan animasi mobil sport & 4 pilihan trim
  2. Simulasi       - Floorplan bengkel 2D interaktif (animasi mulus, step, timeline scrubber, inspeksi mobil)
  3. Grafik         - 4 grafik analitik DES (dinamika antrean, utilitas server + komparasi mode, breakdown per mobil, histogram)
  4. Hitung Manual  - Trace rumus per mobil + ekspor CSV, worksheet input manual, dan kalkulator distribusi + teori M/M/2
  5. Event Log      - Kalender kejadian terurut dengan filter tipe event dan pencarian mobil

File:
  index.html   - struktur 5 scene & backdrop atmosfer
  style.css    - tata letak kartu editorial & animasi transisi
  sim.js       - mesin DES, simulasi manual, pembangkit distribusi & M/M/2 Erlang-C
  workshop.js  - renderer Canvas 2D interaktif untuk panggung simulasi bengkel
  charts.js    - suite 4 grafik analitik berbasis Canvas dengan hover tooltip
  manual.js    - modul hitung manual (trace, worksheet editabel, distribusi & teori)
  app.js       - pengatur navigasi, animasi showroom, playback, dan sinkronisasi data
