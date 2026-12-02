window.createQrScanner = function (container, onScan, onError) {
  var scanner = null;
  var active = false;

  async function clearScanner() {
    if (!scanner) return;
    var current = scanner;
    scanner = null;
    try {
      if (active) await current.stop();
    } finally {
      active = false;
      current.clear();
      container.hidden = true;
    }
  }

  async function start() {
    if (!window.Html5Qrcode) {
      throw new Error('Pemindai QR gagal dimuat. Muat ulang halaman atau masukkan kode manual.');
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Akses kamera memerlukan HTTPS atau localhost. Masukkan kode manual jika halaman belum aman.');
    }
    if (scanner) await clearScanner();

    container.hidden = false;
    scanner = new window.Html5Qrcode(container.id, { verbose: false });
    var current = scanner;
    try {
      await current.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async function (value) {
          if (!active || scanner !== current) return;
          await clearScanner();
          onScan(value);
        },
        function () {}
      );
      active = true;
    } catch (error) {
      await clearScanner();
      container.hidden = true;
      throw new Error('Kamera tidak dapat dibuka. Periksa izin kamera dan gunakan HTTPS atau localhost.');
    }
  }

  return {
    start: start,
    stop: async function () {
      await clearScanner();
      container.hidden = true;
    },
  };
};
