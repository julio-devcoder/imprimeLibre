(function () {
  const cfg = window.ImprimeLibreConfig || {};

  // Render QR en Thank You de WooCommerce si existe
  const wcQrEl = document.getElementById('il-wc-qr');
  if (wcQrEl && wcQrEl.dataset.qr && window.QRCode) {
    new QRCode(wcQrEl, { text: wcQrEl.dataset.qr, width: 220, height: 220 });
  }

  // Monitor Kiosko
  if (cfg.isMonitor) {
    const qrMonEl = document.getElementById('il-monitor-qr');
    if (qrMonEl && qrMonEl.dataset.stationUrl && window.QRCode) {
      new QRCode(qrMonEl, { text: qrMonEl.dataset.stationUrl, width: 200, height: 200 });
    }
    const monEl = document.getElementById('il-monitor-stations');
    const jobsEl = document.getElementById('il-monitor-jobs');
    const refreshMonitor = async () => {
      try {
        const res = await fetch(cfg.restUrl + '/stations');
        const data = await res.json();
        if (monEl) monEl.textContent = JSON.stringify(data, null, 2);
      } catch (e) {
        if (monEl) monEl.textContent = 'Error consultando estaciones';
      }
      try {
        const jRes = await fetch(cfg.restUrl + '/station-jobs/' + encodeURIComponent(cfg.stationId || 'estacion-01'));
        const jData = await jRes.json();
        if (jobsEl) jobsEl.textContent = JSON.stringify(jData, null, 2);
      } catch (e) {
        if (jobsEl) jobsEl.textContent = 'Error consultando trabajos';
      }
    };
    refreshMonitor();
    setInterval(refreshMonitor, 4000);
    return;
  }

  const fileInput = document.getElementById('il-pdf-file');
  const pagesInput = document.getElementById('il-pages');
  const copiesInput = document.getElementById('il-copies');
  const colorSelect = document.getElementById('il-color');
  const totalEl = document.getElementById('il-total-mxn');
  const phoneWrap = document.getElementById('il-phone-wrap');
  const phoneInput = document.getElementById('il-phone');
  const btnPay = document.getElementById('il-btn-pay');
  const errEl = document.getElementById('il-error-msg');
  const stationStatusEl = document.getElementById('il-station-status');

  if (!btnPay) return;

  const updateQuote = () => {
    const pages = Math.max(1, parseInt(pagesInput.value || '1', 10));
    const copies = Math.max(1, parseInt(copiesInput.value || '1', 10));
    const unit = colorSelect.value === 'color' ? (cfg.priceColor || 5) : (cfg.priceBw || 2);
    totalEl.textContent = `$${(pages * copies * unit).toFixed(2)} MXN`;
  };

  [pagesInput, copiesInput, colorSelect].forEach((el) => el.addEventListener('input', updateQuote));
  updateQuote();

  // Conteo rápido aproximado de páginas PDF en cliente (el backend/agente valida el archivo real)
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const matches = text.match(/\/Type\s*\/Page[^s]/g);
      if (matches && matches.length > 0) {
        pagesInput.value = String(matches.length);
        updateQuote();
      }
    } catch (_) {}
  });

  document.querySelectorAll('input[name="il_mode"]').forEach((r) => {
    r.addEventListener('change', () => {
      phoneWrap.style.display = r.value === 'pn' && r.checked ? 'flex' : 'none';
    });
  });

  // Verificar estado de estación
  fetch(cfg.restUrl + '/stations')
    .then((r) => r.json())
    .then((d) => {
      const st = (d.stations || []).find((s) => s.stationId === cfg.stationId);
      stationStatusEl.textContent = st && st.online ? '● En línea' : '○ En espera de agente';
    })
    .catch(() => {
      stationStatusEl.textContent = '○ Desconocido';
    });

  btnPay.addEventListener('click', async () => {
    errEl.style.display = 'none';
    const file = fileInput.files[0];
    if (!file) {
      errEl.textContent = 'Selecciona un archivo PDF primero.';
      errEl.style.display = 'block';
      return;
    }
    const mode = document.querySelector('input[name="il_mode"]:checked').value;
    const phone = (phoneInput.value || '').replace(/\D+/g, '');
    if (mode === 'pn' && phone.length < 10) {
      errEl.textContent = 'Ingresa tu número celular a 10 dígitos para recibir la notificación Push CoDi.';
      errEl.style.display = 'block';
      return;
    }

    btnPay.disabled = true;
    btnPay.textContent = 'Subiendo PDF y creando orden...';

    try {
      // 1. Obtener URL prefirmada S3 y subir PDF privado
      const upRes = await fetch(cfg.restUrl + '/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name }),
      });
      const upData = await upRes.json();
      if (!upRes.ok || !upData.uploadUrl) throw new Error(upData.message || 'No se pudo preparar la subida del PDF');

      const s3Res = await fetch(upData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      });
      if (!s3Res.ok) throw new Error('Error subiendo el PDF al almacenamiento privado');

      // 2. Crear orden WooCommerce + cobro CoDi vía Pey
      const ordRes = await fetch(cfg.restUrl + '/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId: cfg.stationId,
          s3Key: upData.s3Key,
          pages: parseInt(pagesInput.value || '1', 10),
          copies: parseInt(copiesInput.value || '1', 10),
          colorMode: colorSelect.value,
          mode,
          phoneNumber: phone,
        }),
      });
      const ordData = await ordRes.json();
      if (!ordRes.ok || !ordData.orderId) throw new Error(ordData.message || 'Error generando cobro CoDi');

      document.getElementById('il-step-upload').style.display = 'none';
      document.getElementById('il-step-payment').style.display = 'block';
      document.getElementById('il-order-id').textContent = ordData.orderId;
      document.getElementById('il-order-amount').textContent = `$${Number(ordData.amount).toFixed(2)} MXN`;
      document.getElementById('il-order-ref').textContent = ordData.numRef || '-';

      if (mode === 'qr' && ordData.qrString && window.QRCode) {
        const qrBox = document.getElementById('il-qr-container');
        qrBox.style.display = 'flex';
        qrBox.innerHTML = '';
        new QRCode(qrBox, { text: ordData.qrString, width: 220, height: 220 });
      } else {
        document.getElementById('il-push-msg').style.display = 'block';
      }

      // 3. Polling de estado hasta confirmación e impresión
      const statusEl = document.getElementById('il-live-status');
      const btnVerify = document.getElementById('il-btn-verify');
      const applyStatus = (stData) => {
        if (stData.paymentStatus === 'PAID') {
          statusEl.textContent = `Pago confirmado · Estado de impresión: ${stData.jobStatus}`;
          if (stData.jobStatus === 'COMPLETED' || stData.jobStatus === 'SENT_TO_SPOOLER') {
            statusEl.classList.add('is-done');
            return true;
          }
        }
        return false;
      };
      if (btnVerify) {
        btnVerify.addEventListener('click', async () => {
          btnVerify.disabled = true;
          btnVerify.textContent = 'Consultando Pey...';
          try {
            const vRes = await fetch(cfg.restUrl + '/verify/' + encodeURIComponent(ordData.orderId), { method: 'POST' });
            const vData = await vRes.json();
            applyStatus(vData);
          } catch (_) {}
          btnVerify.disabled = false;
          btnVerify.textContent = 'Ya pagué, verificar estado';
        });
      }
      const timer = setInterval(async () => {
        try {
          const stRes = await fetch(cfg.restUrl + '/status/' + encodeURIComponent(ordData.orderId));
          const stData = await stRes.json();
          if (applyStatus(stData)) clearInterval(timer);
        } catch (_) {}
      }, 3000);
    } catch (e) {
      errEl.textContent = e.message || 'Ocurrió un error';
      errEl.style.display = 'block';
      btnPay.disabled = false;
      btnPay.textContent = 'Generar orden y cobrar con CoDi';
    }
  });
})();
