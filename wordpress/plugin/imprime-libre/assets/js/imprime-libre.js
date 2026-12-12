(function () {
  const cfg = window.ImprimeLibreConfig || {};
  const restUrl = (cfg.restUrl || (window.location.origin + '/wp-json/imprime-libre/v1')).replace(/\/+$/, '');
  const stationId = cfg.stationId || 'estacion-01';

  const parseJsonSafe = async (res) => {
    const raw = await res.text();
    try {
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      throw new Error(`El servidor devolvió una respuesta inesperada (HTTP ${res.status}). Recarga la página e intenta de nuevo.`);
    }
  };

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const timeAgo = (unixSec) => {
    if (!unixSec) return '-';
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
    if (diff < 60) return `hace ${diff}s`;
    if (diff < 3600) return `hace ${Math.floor(diff / 60)}m`;
    return `hace ${Math.floor(diff / 3600)}h`;
  };

  // Render QR en Thank You de WooCommerce si existe
  const wcQrEl = document.getElementById('il-wc-qr');
  if (wcQrEl && wcQrEl.dataset.qr && window.QRCode) {
    new QRCode(wcQrEl, { text: wcQrEl.dataset.qr, width: 220, height: 220 });
  }

  // ===================== MONITOR KIOSKO EN VIVO =====================
  if (cfg.isMonitor) {
    const qrMonEl = document.getElementById('il-monitor-qr');
    if (qrMonEl && qrMonEl.dataset.stationUrl && window.QRCode) {
      new QRCode(qrMonEl, { text: qrMonEl.dataset.stationUrl, width: 196, height: 196 });
    }
    const stationsList = document.getElementById('il-monitor-stations-list');
    const jobsList = document.getElementById('il-monitor-jobs-list');

    const renderStations = (stations) => {
      if (!stationsList) return;
      if (!stations || stations.length === 0) {
        stationsList.innerHTML = '<div class="il-empty">Ninguna estación ha enviado heartbeat todavía.</div>';
        return;
      }
      stationsList.innerHTML = stations
        .map(
          (st) => `
          <div class="il-station-card">
            <div class="il-station-card-top">
              <strong>${esc(st.name || st.stationId)}</strong>
              <span class="il-pill ${st.online ? 'il-pill-online' : 'il-pill-offline'}">${st.online ? 'En línea' : 'Offline'}</span>
            </div>
            <div class="il-job-meta" style="margin-top:6px;">
              <span>🖨️ ${esc(st.printerName || 'Spooler')}</span>
              <span>⏱️ ${timeAgo(st.lastSeen)}</span>
            </div>
          </div>`
        )
        .join('');
    };

    const statusLabel = {
      QUEUED: 'En cola (Pagado)',
      CLAIMED: 'Reclamado por agente',
      PRINTING: 'Imprimiendo',
      SENT_TO_SPOOLER: 'Enviado a impresora',
      COMPLETED: 'Completado',
      ERROR: 'Error',
    };

    const renderJobs = (jobs) => {
      if (!jobsList) return;
      if (!jobs || jobs.length === 0) {
        jobsList.innerHTML = '<div class="il-empty">Aún no hay trabajos pagados en esta estación. Sube un PDF y paga con CoDi para verlo aparecer aquí en tiempo real.</div>';
        return;
      }
      jobsList.innerHTML = jobs
        .map(
          (j) => `
          <div class="il-job-card">
            <div class="il-job-top">
              <div>
                <strong>Orden WooCommerce #${esc(j.orderId)}</strong>
                <small class="il-mono-xs" style="margin-left:6px;">Job ${esc(j.jobId)}</small>
              </div>
              <span class="il-pill il-pill-${esc(j.status)}">${esc(statusLabel[j.status] || j.status)}</span>
            </div>
            <div class="il-job-meta">
              <span>📄 ${esc(j.pages)} pág. × ${esc(j.copies)} copia(s) (${j.colorMode === 'color' ? 'Color' : 'B/N'})</span>
              <span class="il-mono-sm">$${Number(j.amount || 0).toFixed(2)} MXN</span>
              <span>🏦 Txn: <code>${esc((j.transactionId || '').slice(0, 14))}</code></span>
              <span>⏱️ ${timeAgo(j.updatedAt)}</span>
            </div>
            ${j.detail ? `<div class="il-job-detail">✓ ${esc(j.detail)}</div>` : ''}
          </div>`
        )
        .join('');
    };

    const refreshMonitor = async () => {
      try {
        const res = await fetch(restUrl + '/stations');
        const data = await parseJsonSafe(res);
        renderStations(data.stations || []);
      } catch (_) {}
      try {
        const jRes = await fetch(restUrl + '/station-jobs/' + encodeURIComponent(stationId));
        const jData = await parseJsonSafe(jRes);
        renderJobs(jData.jobs || []);
      } catch (_) {}
    };

    refreshMonitor();
    setInterval(refreshMonitor, 4000);
    return;
  }

  // ===================== ESTACIÓN MÓVIL DE IMPRESIÓN =====================
  const fileInput = document.getElementById('il-pdf-file');
  const dropzone = document.getElementById('il-dropzone');
  const pdfStage = document.getElementById('il-pdf-stage');
  const stageFilename = document.getElementById('il-stage-filename');
  const stageFilemeta = document.getElementById('il-stage-filemeta');
  const btnChangeFile = document.getElementById('il-btn-change-file');
  const pdfCanvas = document.getElementById('il-pdf-canvas');
  const pdfFallback = document.getElementById('il-pdf-fallback');
  const pdfPrev = document.getElementById('il-pdf-prev');
  const pdfNext = document.getElementById('il-pdf-next');
  const pdfPageInd = document.getElementById('il-pdf-page-ind');
  const previewModeTag = document.getElementById('il-preview-mode-tag');

  const fileNameEl = document.getElementById('il-file-name');
  const fileMetaEl = document.getElementById('il-file-meta');
  const pagesInput = document.getElementById('il-pages');
  const pagesDisplay = document.getElementById('il-pages-display');
  const copiesInput = document.getElementById('il-copies');
  const copiesDisplay = document.getElementById('il-copies-display');
  const btnCopiesDec = document.getElementById('il-copies-dec');
  const btnCopiesInc = document.getElementById('il-copies-inc');
  const colorSelect = document.getElementById('il-color');
  const totalEl = document.getElementById('il-total-mxn');
  const breakdownEl = document.getElementById('il-quote-breakdown');
  const phoneWrap = document.getElementById('il-phone-wrap');
  const phoneInput = document.getElementById('il-phone');
  const btnPay = document.getElementById('il-btn-pay');
  const errEl = document.getElementById('il-error-msg');
  const stationStatusEl = document.getElementById('il-station-status');

  if (!btnPay) return;

  if (window.pdfjsLib && cfg.pdfWorkerUrl) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = cfg.pdfWorkerUrl;
  }

  let selectedFile = null;
  let pdfDoc = null;
  let currentPreviewPage = 1;

  const updateQuote = () => {
    const pages = Math.max(1, parseInt(pagesInput.value || '1', 10));
    const copies = Math.max(1, parseInt(copiesInput.value || '1', 10));
    const isColor = colorSelect.value === 'color';
    const unit = isColor ? (cfg.priceColor || 0.05) : (cfg.priceBw || 0.01);
    const total = pages * copies * unit;
    totalEl.textContent = `$${total.toFixed(2)} MXN`;
    if (breakdownEl) {
      breakdownEl.textContent = `${pages} pág. × ${copies} copia(s) × $${unit.toFixed(2)} (${isColor ? 'Color' : 'B/N'})`;
    }
  };

  updateQuote();

  // Controles táctiles +/- de copias
  const setCopies = (n) => {
    const clamped = Math.min(50, Math.max(1, n));
    copiesInput.value = String(clamped);
    if (copiesDisplay) copiesDisplay.textContent = String(clamped);
    updateQuote();
  };
  if (btnCopiesDec) btnCopiesDec.addEventListener('click', () => setCopies(parseInt(copiesInput.value || '1', 10) - 1));
  if (btnCopiesInc) btnCopiesInc.addEventListener('click', () => setCopies(parseInt(copiesInput.value || '1', 10) + 1));

  // Tarjetas visuales Blanco/Negro vs Full Color (actualizan preview en vivo)
  const setInkMode = (modeVal) => {
    const isColor = modeVal === 'color';
    colorSelect.value = isColor ? 'color' : 'bw';
    document.getElementById('il-ink-bw')?.classList.toggle('is-selected', !isColor);
    document.getElementById('il-ink-color')?.classList.toggle('is-selected', isColor);
    const bwRadio = document.querySelector('input[name="il_color_opt"][value="bw"]');
    const colRadio = document.querySelector('input[name="il_color_opt"][value="color"]');
    if (bwRadio) bwRadio.checked = !isColor;
    if (colRadio) colRadio.checked = isColor;
    if (pdfCanvas) pdfCanvas.classList.toggle('is-bw', !isColor);
    if (previewModeTag) {
      previewModeTag.textContent = isColor ? 'FULL COLOR CMYK' : 'BLANCO Y NEGRO';
      previewModeTag.classList.toggle('is-color', isColor);
    }
    updateQuote();
  };

  document.querySelectorAll('input[name="il_color_opt"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) setInkMode(r.value);
    });
  });

  // Renderizado real con PDF.js
  const renderPdfPage = async (pageNum) => {
    if (!pdfDoc || !pdfCanvas) return;
    currentPreviewPage = Math.min(pdfDoc.numPages, Math.max(1, pageNum));
    if (pdfPageInd) pdfPageInd.textContent = `Página ${currentPreviewPage} / ${pdfDoc.numPages}`;
    if (pdfPrev) pdfPrev.disabled = currentPreviewPage <= 1;
    if (pdfNext) pdfNext.disabled = currentPreviewPage >= pdfDoc.numPages;

    try {
      const page = await pdfDoc.getPage(currentPreviewPage);
      const viewport = page.getViewport({ scale: 1.25 });
      const ctx = pdfCanvas.getContext('2d');
      pdfCanvas.width = viewport.width;
      pdfCanvas.height = viewport.height;
      pdfCanvas.style.display = 'block';
      if (pdfFallback) pdfFallback.style.display = 'none';
      await page.render({ canvasContext: ctx, viewport }).promise;
    } catch (_) {
      pdfCanvas.style.display = 'none';
      if (pdfFallback) pdfFallback.style.display = 'block';
    }
  };

  if (pdfPrev) pdfPrev.addEventListener('click', () => renderPdfPage(currentPreviewPage - 1));
  if (pdfNext) pdfNext.addEventListener('click', () => renderPdfPage(currentPreviewPage + 1));

  const handleSelectedPdf = async (file) => {
    if (!file) return;
    selectedFile = file;
    errEl.style.display = 'none';

    if (dropzone) dropzone.style.display = 'none';
    if (pdfStage) pdfStage.style.display = 'block';
    if (stageFilename) stageFilename.textContent = file.name;
    if (stageFilemeta) stageFilemeta.textContent = `${(file.size / 1024).toFixed(1)} KB · Analizando PDF...`;

    let pageCount = 1;
    pdfDoc = null;
    if (window.pdfjsLib) {
      try {
        const buf = await file.arrayBuffer();
        pdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;
        pageCount = pdfDoc.numPages || 1;
        await renderPdfPage(1);
      } catch (_) {
        pdfDoc = null;
      }
    }

    if (!pdfDoc) {
      if (pdfCanvas) pdfCanvas.style.display = 'none';
      if (pdfFallback) pdfFallback.style.display = 'block';
      if (pdfPageInd) pdfPageInd.textContent = 'Vista previa';
      try {
        const text = await file.text();
        const matches = text.match(/\/Type\s*\/Page[^s]/g);
        if (matches && matches.length > 0) pageCount = matches.length;
      } catch (_) {}
    }

    pagesInput.value = String(pageCount);
    if (pagesDisplay) pagesDisplay.textContent = String(pageCount);
    if (stageFilemeta) stageFilemeta.textContent = `${(file.size / 1024).toFixed(1)} KB · ${pageCount} página(s) detectada(s)`;
    updateQuote();
  };

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) handleSelectedPdf(fileInput.files[0]);
  });
  if (btnChangeFile) {
    btnChangeFile.addEventListener('click', () => fileInput.click());
  }

  // Drag & Drop en mesa de trabajo
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((ev) =>
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      })
    );
    dropzone.addEventListener('drop', (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) handleSelectedPdf(f);
    });
  }

  document.querySelectorAll('input[name="il_mode"]').forEach((r) => {
    r.addEventListener('change', () => {
      const isPn = document.querySelector('input[name="il_mode"]:checked').value === 'pn';
      phoneWrap.style.display = isPn ? 'flex' : 'none';
      document.getElementById('il-card-pn')?.classList.toggle('is-selected', isPn);
      document.getElementById('il-card-qr')?.classList.toggle('is-selected', !isPn);
    });
  });

  fetch(restUrl + '/stations')
    .then(parseJsonSafe)
    .then((d) => {
      const st = (d.stations || []).find((s) => s.stationId === stationId);
      if (st && st.online) {
        stationStatusEl.textContent = '● En línea';
        stationStatusEl.classList.remove('is-offline');
      } else {
        stationStatusEl.textContent = '○ En espera de agente';
        stationStatusEl.classList.add('is-offline');
      }
    })
    .catch(() => {
      stationStatusEl.textContent = '○ Verificando';
    });

  const setStepState = (paymentStatus, jobStatus) => {
    const steps = {
      created: document.querySelector('[data-step="created"]'),
      payment: document.querySelector('[data-step="payment"]'),
      queued: document.querySelector('[data-step="queued"]'),
      done: document.querySelector('[data-step="done"]'),
    };
    if (!steps.payment) return;
    if (paymentStatus === 'PAID') {
      steps.payment.className = 'il-pstep is-done';
      steps.queued.className = 'il-pstep is-active';
    }
    if (jobStatus === 'CLAIMED' || jobStatus === 'PRINTING') {
      steps.queued.className = 'il-pstep is-done';
      steps.done.className = 'il-pstep is-active';
    }
    if (jobStatus === 'COMPLETED' || jobStatus === 'SENT_TO_SPOOLER') {
      steps.queued.className = 'il-pstep is-done';
      steps.done.className = 'il-pstep is-done';
    }
  };

  const showError = (message, errorType) => {
    errEl.innerHTML = '';
    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;
    errEl.appendChild(msgSpan);

    const isCodiPhoneErr =
      errorType === 'CREATE_CODI_PN_ERROR' ||
      /Banxico|registrado en CoDi/i.test(message);
    if (isCodiPhoneErr) {
      const switchBtn = document.createElement('button');
      switchBtn.type = 'button';
      switchBtn.className = 'il-btn-secondary';
      switchBtn.style.marginTop = '8px';
      switchBtn.style.width = '100%';
      switchBtn.textContent = 'Cambiar a Código QR CoDi';
      switchBtn.addEventListener('click', () => {
        const qrRadio = document.querySelector('input[name="il_mode"][value="qr"]');
        if (qrRadio) {
          qrRadio.checked = true;
          qrRadio.dispatchEvent(new Event('change'));
        }
        errEl.style.display = 'none';
      });
      errEl.appendChild(switchBtn);
    }
    errEl.style.display = 'block';
  };

  const storageKey = `il_active_order_${stationId}`;
  let activeOrder = null;
  let pollTimer = null;
  let countdownTimer = null;
  let autoResetTimer = null;

  const saveActiveOrder = (ord) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(ord));
    } catch (_) {}
  };
  const loadActiveOrder = () => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  };
  const clearActiveOrder = () => {
    activeOrder = null;
    if (pollTimer) clearInterval(pollTimer);
    if (countdownTimer) clearInterval(countdownTimer);
    if (autoResetTimer) clearInterval(autoResetTimer);
    pollTimer = null;
    countdownTimer = null;
    autoResetTimer = null;
    try {
      localStorage.removeItem(storageKey);
    } catch (_) {}
  };

  const resetToUpload = () => {
    clearActiveOrder();
    document.getElementById('il-step-payment').style.display = 'none';
    document.getElementById('il-step-upload').style.display = 'grid';

    const qrBox = document.getElementById('il-qr-container');
    if (qrBox) {
      qrBox.innerHTML = '';
      qrBox.style.display = 'none';
    }
    const pushMsg = document.getElementById('il-push-msg');
    if (pushMsg) pushMsg.style.display = 'none';
    const receiptBox = document.getElementById('il-receipt-box');
    if (receiptBox) receiptBox.style.display = 'none';
    const btnVerify = document.getElementById('il-btn-verify');
    if (btnVerify) btnVerify.style.display = '';
    const btnStay = document.getElementById('il-btn-stay');
    if (btnStay) btnStay.style.display = 'none';
    const btnCancel = document.getElementById('il-btn-cancel');
    if (btnCancel) {
      btnCancel.disabled = false;
      btnCancel.className = 'il-btn-secondary';
      btnCancel.textContent = 'Cancelar / Nuevo archivo';
    }

    // Limpiar archivo, canvas, controles y pasos
    selectedFile = null;
    pdfDoc = null;
    currentPreviewPage = 1;
    if (fileInput) fileInput.value = '';
    if (pdfCanvas) {
      const ctx = pdfCanvas.getContext('2d');
      ctx && ctx.clearRect(0, 0, pdfCanvas.width, pdfCanvas.height);
    }
    if (pdfStage) pdfStage.style.display = 'none';
    if (dropzone) dropzone.style.display = 'flex';
    if (fileNameEl) fileNameEl.textContent = 'Arrastra tu PDF aquí o toca para elegir';
    if (fileMetaEl) fileMetaEl.textContent = 'Máximo 25 MB · Conteo real de páginas en pantalla';
    if (pagesInput) pagesInput.value = '1';
    if (pagesDisplay) pagesDisplay.textContent = '-';
    setCopies(1);
    setInkMode('bw');
    if (phoneInput) phoneInput.value = '';
    if (errEl) errEl.style.display = 'none';
    const pPay = document.querySelector('[data-step="payment"]');
    const pQueue = document.querySelector('[data-step="queued"]');
    const pDone = document.querySelector('[data-step="done"]');
    if (pPay) pPay.className = 'il-pstep is-active';
    if (pQueue) pQueue.className = 'il-pstep';
    if (pDone) pDone.className = 'il-pstep';
    updateQuote();
    btnPay.disabled = false;
    btnPay.textContent = 'Generar orden WooCommerce y cobrar con CoDi';
  };

  const showPaymentView = (ordData) => {
    activeOrder = ordData;
    saveActiveOrder(ordData);

    const stepUpload = document.getElementById('il-step-upload');
    const stepPayment = document.getElementById('il-step-payment');
    const statusEl = document.getElementById('il-live-status');
    const headingEl = document.getElementById('il-payment-heading');
    const fileEl = document.getElementById('il-order-file');
    const timerEl = document.getElementById('il-order-timer');
    const qrBox = document.getElementById('il-qr-container');
    const pushMsg = document.getElementById('il-push-msg');
    const receiptBox = document.getElementById('il-receipt-box');
    const receiptTitle = document.getElementById('il-receipt-title');
    const receiptDesc = document.getElementById('il-receipt-desc');
    const receiptTxn = document.getElementById('il-receipt-txn');
    const receiptPrivacy = document.getElementById('il-receipt-privacy');
    const btnVerify = document.getElementById('il-btn-verify');
    const btnCancel = document.getElementById('il-btn-cancel');
    const btnStay = document.getElementById('il-btn-stay');

    stepUpload.style.display = 'none';
    stepPayment.style.display = 'block';
    if (receiptBox) receiptBox.style.display = 'none';
    if (btnStay) btnStay.style.display = 'none';
    if (autoResetTimer) {
      clearInterval(autoResetTimer);
      autoResetTimer = null;
    }

    document.getElementById('il-order-id').textContent = ordData.orderId;
    document.getElementById('il-order-amount').textContent = `$${Number(ordData.amount).toFixed(2)} MXN`;
    document.getElementById('il-order-ref').textContent = ordData.numRef || '-';
    if (fileEl) {
      const fName = ordData.filename || 'documento.pdf';
      const pages = ordData.pages || 1;
      const copies = ordData.copies || 1;
      const modeLbl = ordData.colorMode === 'color' ? 'Color' : 'B/N';
      fileEl.textContent = `${fName} · ${pages} pág. × ${copies} copia(s) (${modeLbl})`;
    }
    if (headingEl) headingEl.textContent = 'Autoriza tu pago CoDi';
    statusEl.className = 'il-status-pill';
    statusEl.style.background = '';
    statusEl.style.color = '';
    statusEl.textContent = 'Esperando confirmación de pago CoDi vía webhook de Pey...';
    if (btnVerify) btnVerify.style.display = '';
    if (btnCancel) {
      btnCancel.className = 'il-btn-secondary';
      btnCancel.textContent = 'Cancelar / Nuevo archivo';
    }

    if (ordData.mode === 'qr' && ordData.qrString && window.QRCode) {
      qrBox.style.display = 'flex';
      qrBox.innerHTML = '';
      new QRCode(qrBox, { text: ordData.qrString, width: 220, height: 220 });
      pushMsg.style.display = 'none';
    } else if (ordData.mode === 'pn') {
      qrBox.style.display = 'none';
      pushMsg.style.display = 'block';
    }

    const applyStatus = (stData) => {
      if (!stData || !stData.paymentStatus) return false;
      setStepState(stData.paymentStatus, stData.jobStatus);

      if (stData.paymentStatus === 'EXPIRED' || stData.paymentStatus === 'CANCELLED') {
        const isExp = stData.paymentStatus === 'EXPIRED';
        if (headingEl) headingEl.textContent = isExp ? 'Cobro CoDi expirado' : 'Orden cancelada';
        if (timerEl) timerEl.textContent = isExp ? 'Expirado' : 'Cancelada';
        qrBox.style.display = 'none';
        pushMsg.style.display = 'none';
        if (btnVerify) btnVerify.style.display = 'none';
        if (btnCancel) btnCancel.textContent = 'Crear nueva orden';
        statusEl.className = 'il-status-pill';
        statusEl.style.background = '#fef3c7';
        statusEl.style.color = '#92400e';
        statusEl.textContent = isExp
          ? 'Este cobro CoDi expiró sin pago. Ninguna impresión fue enviada.'
          : 'Esta orden fue cancelada antes del pago. Ninguna impresión fue enviada.';
        activeOrder.terminal = true;
        saveActiveOrder(activeOrder);
        if (countdownTimer) clearInterval(countdownTimer);
        return true;
      }

      if (stData.paymentStatus === 'PAID') {
        if (timerEl) timerEl.textContent = 'Pagado';
        if (countdownTimer) clearInterval(countdownTimer);
        qrBox.style.display = 'none';
        qrBox.innerHTML = '';
        pushMsg.style.display = 'none';
        if (btnVerify) btnVerify.style.display = 'none';

        if (receiptBox) receiptBox.style.display = 'block';
        if (receiptTxn && stData.transactionId) {
          receiptTxn.textContent = `Referencia CoDi (Pey): ${stData.transactionId}`;
        }

        if (stData.jobStatus === 'COMPLETED' || stData.jobStatus === 'SENT_TO_SPOOLER') {
          if (headingEl) headingEl.textContent = '¡Impresión completada!';
          if (receiptTitle) receiptTitle.textContent = '¡Listo! Tu documento ya se imprimió';
          if (receiptDesc) receiptDesc.textContent = `Procesado en la estación ${stationId}.`;
          if (receiptPrivacy) receiptPrivacy.textContent = '🔒 Archivo temporal eliminado de la nube por privacidad.';
          statusEl.textContent = `✓ Pago confirmado e impresión completada (${stData.jobStatus})`;
          statusEl.classList.add('is-done');
          activeOrder.terminal = true;
          saveActiveOrder(activeOrder);

          if (btnCancel && !autoResetTimer) {
            btnCancel.className = 'il-btn-primary';
            if (btnStay) btnStay.style.display = '';
            let secs = 15;
            btnCancel.textContent = `Imprimir otro archivo (vuelve en ${secs}s)`;
            autoResetTimer = setInterval(() => {
              secs -= 1;
              if (secs <= 0) {
                resetToUpload();
                return;
              }
              btnCancel.textContent = `Imprimir otro archivo (vuelve en ${secs}s)`;
            }, 1000);
          }
          return true;
        } else {
          if (headingEl) headingEl.textContent = 'Pago confirmado · Imprimiendo...';
          if (receiptTitle) receiptTitle.textContent = 'Pago CoDi confirmado';
          if (receiptDesc) receiptDesc.textContent = `Enviando tu documento a la estación ${stationId}...`;
          if (receiptPrivacy) receiptPrivacy.textContent = 'Por seguridad el QR fue ocultado.';
          if (btnCancel) btnCancel.textContent = 'Imprimir otro archivo';
          statusEl.textContent = `Pago CoDi confirmado · Estado de impresión: ${stData.jobStatus}`;
        }
      }
      return false;
    };

    const pollOnce = async () => {
      try {
        const stRes = await fetch(restUrl + '/status/' + encodeURIComponent(ordData.orderId));
        const stData = await parseJsonSafe(stRes);
        if (applyStatus(stData) && pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      } catch (_) {}
    };

    if (pollTimer) clearInterval(pollTimer);
    if (countdownTimer) clearInterval(countdownTimer);

    const expAt = Number(ordData.expiresAt || 0);
    if (expAt > 0 && timerEl) {
      const tick = () => {
        const left = expAt - Math.floor(Date.now() / 1000);
        if (left <= 0) {
          timerEl.textContent = 'Expirado';
          clearInterval(countdownTimer);
          pollOnce();
          return;
        }
        const mm = String(Math.floor(left / 60)).padStart(2, '0');
        const ss = String(left % 60).padStart(2, '0');
        timerEl.textContent = `Expira en ${mm}:${ss}`;
      };
      tick();
      countdownTimer = setInterval(tick, 1000);
    } else if (timerEl) {
      timerEl.textContent = '';
    }

    pollOnce();
    pollTimer = setInterval(pollOnce, 3000);
  };

  const btnVerifyEl = document.getElementById('il-btn-verify');
  if (btnVerifyEl) {
    btnVerifyEl.addEventListener('click', async () => {
      if (!activeOrder) return;
      const statusEl = document.getElementById('il-live-status');
      btnVerifyEl.disabled = true;
      btnVerifyEl.textContent = 'Consultando Pey...';
      try {
        const vRes = await fetch(restUrl + '/verify/' + encodeURIComponent(activeOrder.orderId), { method: 'POST' });
        const vData = await parseJsonSafe(vRes);
        if (!vRes.ok) {
          throw new Error(vData.message || vData.error || 'No se pudo consultar el pago en este momento.');
        }
        if (vData.paymentStatus === 'PAID' || vData.paymentStatus === 'EXPIRED' || vData.paymentStatus === 'CANCELLED') {
          showPaymentView({ ...activeOrder, ...vData });
        } else if (statusEl) {
          statusEl.className = 'il-status-pill';
          statusEl.style.background = '#fef3c7';
          statusEl.style.color = '#92400e';
          statusEl.textContent = vData.message || 'Aún no recibimos confirmación de pago en Pey. Completa el pago en tu banco e intenta de nuevo.';
        }
      } catch (err) {
        if (statusEl) {
          statusEl.className = 'il-status-pill';
          statusEl.style.background = '#fef2f2';
          statusEl.style.color = '#b91c1c';
          statusEl.textContent = err.message || 'No se pudo consultar el estado en este momento. Intenta nuevamente.';
        }
      }
      btnVerifyEl.disabled = false;
      btnVerifyEl.textContent = 'Ya pagué, verificar ahora';
    });
  }

  const btnCancelEl = document.getElementById('il-btn-cancel');
  if (btnCancelEl) {
    btnCancelEl.addEventListener('click', async () => {
      if (!activeOrder || activeOrder.terminal) {
        resetToUpload();
        return;
      }
      btnCancelEl.disabled = true;
      btnCancelEl.textContent = 'Cancelando orden...';
      try {
        await fetch(restUrl + '/cancel/' + encodeURIComponent(activeOrder.orderId), { method: 'POST' });
      } catch (_) {}
      resetToUpload();
    });
  }

  const btnStayEl = document.getElementById('il-btn-stay');
  if (btnStayEl) {
    btnStayEl.addEventListener('click', () => {
      if (autoResetTimer) {
        clearInterval(autoResetTimer);
        autoResetTimer = null;
      }
      btnStayEl.style.display = 'none';
      if (btnCancelEl) btnCancelEl.textContent = 'Imprimir otro archivo';
    });
  }

  // Restaurar orden pendiente si el usuario recarga o regresa desde otra pestaña
  const saved = loadActiveOrder();
  if (saved && saved.orderId && !saved.terminal) {
    showPaymentView(saved);
  }

  btnPay.addEventListener('click', async () => {
    errEl.style.display = 'none';
    const file = selectedFile || (fileInput.files && fileInput.files[0]);
    if (!file) {
      showError('Selecciona o arrastra un archivo PDF primero.');
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      showError('Solo se permiten archivos con extensión .pdf.');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      showError('El archivo PDF excede el tamaño máximo permitido de 25 MB.');
      return;
    }
    const mode = document.querySelector('input[name="il_mode"]:checked').value;
    const phone = (phoneInput.value || '').replace(/\D+/g, '');
    if (mode === 'pn' && phone.length !== 10) {
      showError('Ingresa tu número celular a exactamente 10 dígitos para recibir la notificación Push CoDi.');
      return;
    }

    btnPay.disabled = true;
    btnPay.textContent = 'Subiendo PDF privado y generando cobro CoDi...';

    try {
      const upRes = await fetch(restUrl + '/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name }),
      });
      const upData = await parseJsonSafe(upRes);
      if (!upRes.ok || !upData.uploadUrl) {
        const err = new Error(upData.message || upData.error || 'No se pudo preparar la subida del PDF');
        err.errorType = upData.data?.errorType || upData.errorType;
        throw err;
      }

      const s3Res = await fetch(upData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: file,
      });
      if (!s3Res.ok) throw new Error('Error subiendo el PDF al almacenamiento privado');

      const pages = parseInt(pagesInput.value || '1', 10);
      const copies = parseInt(copiesInput.value || '1', 10);
      const colorMode = colorSelect.value;

      const ordRes = await fetch(restUrl + '/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId,
          s3Key: upData.s3Key,
          filename: file.name,
          pages,
          copies,
          colorMode,
          mode,
          phoneNumber: phone,
        }),
      });
      const ordData = await parseJsonSafe(ordRes);
      if (!ordRes.ok || !ordData.orderId) {
        const err = new Error(ordData.message || ordData.error || 'Error generando cobro CoDi');
        err.errorType = ordData.data?.errorType || ordData.errorType;
        throw err;
      }

      showPaymentView({
        ...ordData,
        filename: ordData.filename || file.name,
        pages,
        copies,
        colorMode,
        mode,
      });
    } catch (e) {
      showError(e.message || 'Ocurrió un error', e.errorType);
      btnPay.disabled = false;
      btnPay.textContent = 'Generar orden WooCommerce y cobrar con CoDi';
    }
  });
})();
