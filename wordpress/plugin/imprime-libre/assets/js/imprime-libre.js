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
        jobsList.innerHTML = '<div class="il-empty">Aún no hay trabajos pagados en esta estación. Sube un documento o foto y paga con CoDi para verlo aparecer aquí en tiempo real.</div>';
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
              <span>📄 ${esc(j.pages)} pág. × ${esc(j.copies)} copia(s) (${j.colorMode === 'color' ? 'Color' : 'B/N'}${j.duplex ? ' · Doble cara' : ''})</span>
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
  const imageInput = document.getElementById('il-image-file');
  const dropzone = document.getElementById('il-dropzone');
  const dropzoneBadge = document.getElementById('il-dropzone-badge');
  const formatsBadge = document.getElementById('il-formats-badge');
  const tabDocs = document.getElementById('il-tab-docs');
  const tabImages = document.getElementById('il-tab-images');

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

  // Estudio de imágenes
  const studioControls = document.getElementById('il-studio-controls');
  const thumbStrip = document.getElementById('il-thumb-strip');
  const btnAddImages = document.getElementById('il-btn-add-images');
  const btnPresetIne = document.getElementById('il-preset-ine');
  const btnPresetPhotos = document.getElementById('il-preset-photos');
  const studioOrient = document.getElementById('il-studio-orient');
  const studioFit = document.getElementById('il-studio-fit');

  const fileNameEl = document.getElementById('il-file-name');
  const fileMetaEl = document.getElementById('il-file-meta');
  const pagesInput = document.getElementById('il-pages');
  const pagesDisplay = document.getElementById('il-pages-display');
  const copiesInput = document.getElementById('il-copies');
  const copiesDisplay = document.getElementById('il-copies-display');
  const btnCopiesDec = document.getElementById('il-copies-dec');
  const btnCopiesInc = document.getElementById('il-copies-inc');
  const colorSelect = document.getElementById('il-color');
  const duplexInput = document.getElementById('il-duplex');
  const duplexHint = document.getElementById('il-duplex-hint');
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

  let currentTab = 'docs'; // 'docs' | 'images'
  let selectedFile = null;
  let pdfDoc = null;
  let docTextPages = null; // Array de páginas (cada una array de líneas) para DOCX / TXT
  let currentPreviewPage = 1;

  // Estado del Estudio de Imágenes
  let studioImages = []; // [{ id, file, img, url, rotation }]
  let studioPerPage = 1;
  let studioOrientation = 'portrait';
  let studioFitMode = 'contain';

  const isDuplex = () => duplexInput && duplexInput.value === '1';

  const updateQuote = () => {
    const pages = Math.max(1, parseInt(pagesInput.value || '1', 10));
    const copies = Math.max(1, parseInt(copiesInput.value || '1', 10));
    const isColor = colorSelect.value === 'color';
    const unit = isColor ? (cfg.priceColor || 0.05) : (cfg.priceBw || 0.01);
    const total = pages * copies * unit;
    totalEl.textContent = `$${total.toFixed(2)} MXN`;
    if (breakdownEl) {
      breakdownEl.textContent = `${pages} pág. × ${copies} · $${unit.toFixed(2)} ${isColor ? 'Color' : 'B/N'}${isDuplex() ? ' · Doble cara' : ''}`;
    }
    if (duplexHint) {
      if (isDuplex() && pages > 1) {
        const sheets = Math.ceil(pages / 2);
        duplexHint.textContent = `${pages} pág. = ${sheets} hoja(s)`;
      } else {
        duplexHint.textContent = 'Lado y lado';
      }
    }
  };

  updateQuote();

  // Cambiar entre pestaña Documentos y Estudio de Imágenes
  const switchTab = (tab) => {
    currentTab = tab === 'images' ? 'images' : 'docs';
    const isImg = currentTab === 'images';
    tabDocs?.classList.toggle('is-active', !isImg);
    tabImages?.classList.toggle('is-active', isImg);
    if (dropzone) dropzone.setAttribute('for', isImg ? 'il-image-file' : 'il-pdf-file');
    if (formatsBadge) formatsBadge.textContent = isImg ? 'JPG · PNG · WEBP' : 'PDF · DOCX · TXT';
    if (dropzoneBadge) dropzoneBadge.textContent = isImg ? 'JPG · PNG · WEBP' : 'PDF · DOCX · TXT';
    if (fileNameEl) fileNameEl.textContent = isImg ? 'Toca o arrastra tus fotos aquí' : 'Toca o arrastra tu documento aquí';
    if (fileMetaEl) fileMetaEl.textContent = isImg ? 'Puedes elegir varias imágenes y unirlas en 1 hoja' : 'PDF, Word (.docx) o Texto (.txt) · Máx. 25 MB';
    if (studioControls) studioControls.style.display = isImg ? 'block' : 'none';

    if (isImg) {
      if (studioImages.length > 0) {
        if (dropzone) dropzone.style.display = 'none';
        if (pdfStage) pdfStage.style.display = 'block';
        renderStudioSheet(1);
      } else {
        if (dropzone) dropzone.style.display = 'flex';
        if (pdfStage) pdfStage.style.display = 'none';
      }
    } else {
      if (selectedFile || docTextPages) {
        if (dropzone) dropzone.style.display = 'none';
        if (pdfStage) pdfStage.style.display = 'block';
        if (pdfDoc) renderPdfPage(1);
        else if (docTextPages) renderTextPage(1);
      } else {
        if (dropzone) dropzone.style.display = 'flex';
        if (pdfStage) pdfStage.style.display = 'none';
      }
    }
  };

  tabDocs?.addEventListener('click', () => switchTab('docs'));
  tabImages?.addEventListener('click', () => switchTab('images'));

  // Controles táctiles +/- de copias
  const setCopies = (n) => {
    const clamped = Math.min(50, Math.max(1, n));
    copiesInput.value = String(clamped);
    if (copiesDisplay) copiesDisplay.textContent = String(clamped);
    updateQuote();
  };
  btnCopiesDec?.addEventListener('click', () => setCopies(parseInt(copiesInput.value || '1', 10) - 1));
  btnCopiesInc?.addEventListener('click', () => setCopies(parseInt(copiesInput.value || '1', 10) + 1));

  // Modo de tinta B/N vs Color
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

  // Caras de impresión (Una cara / Doble cara)
  const setSidesMode = (val) => {
    const duplex = val === 'duplex';
    if (duplexInput) duplexInput.value = duplex ? '1' : '0';
    document.getElementById('il-sides-single')?.classList.toggle('is-selected', !duplex);
    document.getElementById('il-sides-duplex')?.classList.toggle('is-selected', duplex);
    const rSingle = document.querySelector('input[name="il_sides_opt"][value="single"]');
    const rDuplex = document.querySelector('input[name="il_sides_opt"][value="duplex"]');
    if (rSingle) rSingle.checked = !duplex;
    if (rDuplex) rDuplex.checked = duplex;
    updateQuote();
  };
  document.querySelectorAll('input[name="il_sides_opt"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) setSidesMode(r.value);
    });
  });

  // ===================== RENDERIZADORES DE VISTA PREVIA =====================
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

  const paginateText = (rawText) => {
    const clean = String(rawText || '').replace(/\r\n/g, '\n');
    const paragraphs = clean.split('\n');
    const maxChars = 78;
    const wrapped = [];
    for (const para of paragraphs) {
      if (!para.trim()) {
        wrapped.push('');
        continue;
      }
      let line = '';
      for (const word of para.split(/\s+/)) {
        if ((line + ' ' + word).trim().length > maxChars) {
          if (line) wrapped.push(line);
          line = word;
        } else {
          line = (line + ' ' + word).trim();
        }
      }
      if (line) wrapped.push(line);
    }
    const linesPerPage = 44;
    const pages = [];
    for (let i = 0; i < wrapped.length; i += linesPerPage) {
      pages.push(wrapped.slice(i, i + linesPerPage));
    }
    return pages.length ? pages : [['(Documento vacío)']];
  };

  const drawTextSheetToCanvas = (canvas, lines) => {
    canvas.width = 794;
    canvas.height = 1028; // Proporción Carta (8.5 x 11)
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#18181B';
    ctx.font = '15px "JetBrains Mono", monospace';
    let y = 64;
    for (const line of lines) {
      ctx.fillText(line, 56, y);
      y += 20;
    }
  };

  const renderTextPage = (pageNum) => {
    if (!docTextPages || !pdfCanvas) return;
    currentPreviewPage = Math.min(docTextPages.length, Math.max(1, pageNum));
    if (pdfPageInd) pdfPageInd.textContent = `Página ${currentPreviewPage} / ${docTextPages.length}`;
    if (pdfPrev) pdfPrev.disabled = currentPreviewPage <= 1;
    if (pdfNext) pdfNext.disabled = currentPreviewPage >= docTextPages.length;
    pdfCanvas.style.display = 'block';
    if (pdfFallback) pdfFallback.style.display = 'none';
    drawTextSheetToCanvas(pdfCanvas, docTextPages[currentPreviewPage - 1]);
  };

  const getStudioGrid = (perPage, orientation) => {
    if (perPage === 1) return [1, 1];
    if (perPage === 2) return orientation === 'landscape' ? [2, 1] : [1, 2];
    if (perPage === 4) return [2, 2];
    return orientation === 'landscape' ? [3, 2] : [2, 3];
  };

  const drawStudioSheetToCanvas = (canvas, sheetIndex) => {
    const isLand = studioOrientation === 'landscape';
    canvas.width = isLand ? 1100 : 850;
    canvas.height = isLand ? 850 : 1100;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const [cols, rows] = getStudioGrid(studioPerPage, studioOrientation);
    const margin = 34;
    const gap = 18;
    const cellW = (canvas.width - margin * 2 - gap * (cols - 1)) / cols;
    const cellH = (canvas.height - margin * 2 - gap * (rows - 1)) / rows;

    const start = sheetIndex * studioPerPage;
    const slice = studioImages.slice(start, start + studioPerPage);

    slice.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = margin + col * (cellW + gap);
      const y = margin + row * (cellH + gap);

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cellW, cellH);
      ctx.clip();

      // Marco sutil de corte para multi-imagen
      if (studioPerPage > 1) {
        ctx.strokeStyle = '#E4E4E7';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cellW, cellH);
      }

      const rot = (item.rotation || 0) % 360;
      const swap = rot === 90 || rot === 270;
      const iw = swap ? item.img.naturalHeight : item.img.naturalWidth;
      const ih = swap ? item.img.naturalWidth : item.img.naturalHeight;
      const scale =
        studioFitMode === 'cover'
          ? Math.max(cellW / iw, cellH / ih)
          : Math.min(cellW / iw, cellH / ih);

      const drawW = item.img.naturalWidth * scale;
      const drawH = item.img.naturalHeight * scale;

      ctx.translate(x + cellW / 2, y + cellH / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(item.img, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    });
  };

  const renderThumbStrip = () => {
    if (!thumbStrip) return;
    thumbStrip.innerHTML = studioImages
      .map(
        (item, idx) => `
        <div class="il-thumb-item">
          <img src="${esc(item.url)}" alt="Foto ${idx + 1}" style="transform:rotate(${item.rotation}deg);" />
          <div class="il-thumb-actions">
            <button type="button" class="il-thumb-btn" data-act="rot" data-idx="${idx}" title="Rotar 90°">↻</button>
            <button type="button" class="il-thumb-btn is-del" data-act="del" data-idx="${idx}" title="Quitar">×</button>
          </div>
        </div>`
      )
      .join('');

    thumbStrip.querySelectorAll('.il-thumb-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.idx, 10);
        const act = btn.dataset.act;
        if (act === 'rot' && studioImages[idx]) {
          studioImages[idx].rotation = (studioImages[idx].rotation + 90) % 360;
          renderThumbStrip();
          renderStudioSheet(currentPreviewPage);
        } else if (act === 'del' && studioImages[idx]) {
          URL.revokeObjectURL(studioImages[idx].url);
          studioImages.splice(idx, 1);
          if (studioImages.length === 0) {
            switchTab('images');
            pagesInput.value = '1';
            if (pagesDisplay) pagesDisplay.textContent = '-';
            updateQuote();
            return;
          }
          renderThumbStrip();
          renderStudioSheet(currentPreviewPage);
        }
      });
    });
  };

  const renderStudioSheet = (sheetNum) => {
    if (studioImages.length === 0 || !pdfCanvas) return;
    const totalSheets = Math.max(1, Math.ceil(studioImages.length / studioPerPage));
    currentPreviewPage = Math.min(totalSheets, Math.max(1, sheetNum));

    if (pagesInput) pagesInput.value = String(totalSheets);
    if (pagesDisplay) pagesDisplay.textContent = String(totalSheets);
    if (stageFilename) stageFilename.textContent = `estudio-imagenes.pdf (${studioImages.length} foto${studioImages.length > 1 ? 's' : ''})`;
    if (stageFilemeta) stageFilemeta.textContent = `${totalSheets} hoja(s) · ${studioPerPage} por hoja (${studioOrientation === 'landscape' ? 'Horizontal' : 'Vertical'})`;
    if (pdfPageInd) pdfPageInd.textContent = `Hoja ${currentPreviewPage} / ${totalSheets}`;
    if (pdfPrev) pdfPrev.disabled = currentPreviewPage <= 1;
    if (pdfNext) pdfNext.disabled = currentPreviewPage >= totalSheets;

    pdfCanvas.style.display = 'block';
    if (pdfFallback) pdfFallback.style.display = 'none';
    drawStudioSheetToCanvas(pdfCanvas, currentPreviewPage - 1);
    updateQuote();
  };

  pdfPrev?.addEventListener('click', () => {
    if (currentTab === 'images') renderStudioSheet(currentPreviewPage - 1);
    else if (pdfDoc) renderPdfPage(currentPreviewPage - 1);
    else if (docTextPages) renderTextPage(currentPreviewPage - 1);
  });
  pdfNext?.addEventListener('click', () => {
    if (currentTab === 'images') renderStudioSheet(currentPreviewPage + 1);
    else if (pdfDoc) renderPdfPage(currentPreviewPage + 1);
    else if (docTextPages) renderTextPage(currentPreviewPage + 1);
  });

  // ===================== CARGA DE DOCUMENTOS Y FOTOS =====================
  const handleSelectedDocument = async (file) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp')) {
      switchTab('images');
      await addStudioImages([file]);
      return;
    }

    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx') && !lower.endsWith('.txt')) {
      showError('Formato no soportado. Usa PDF, DOCX, TXT o cambia a Estudio de Imágenes.');
      return;
    }

    currentTab = 'docs';
    selectedFile = file;
    pdfDoc = null;
    docTextPages = null;
    errEl.style.display = 'none';

    if (studioControls) studioControls.style.display = 'none';
    if (dropzone) dropzone.style.display = 'none';
    if (pdfStage) pdfStage.style.display = 'block';
    if (stageFilename) stageFilename.textContent = file.name;
    if (stageFilemeta) stageFilemeta.textContent = `${(file.size / 1024).toFixed(1)} KB · Analizando documento...`;

    let pageCount = 1;
    if (lower.endsWith('.pdf')) {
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
    } else if (lower.endsWith('.txt')) {
      const text = await file.text();
      docTextPages = paginateText(text);
      pageCount = docTextPages.length;
      renderTextPage(1);
    } else if (lower.endsWith('.docx')) {
      if (!window.mammoth) {
        showError('No se cargó el lector DOCX. Recarga la página o exporta tu archivo a PDF.');
        return;
      }
      try {
        const buf = await file.arrayBuffer();
        const result = await window.mammoth.extractRawText({ arrayBuffer: buf });
        docTextPages = paginateText(result.value || '');
        pageCount = docTextPages.length;
        renderTextPage(1);
      } catch (_) {
        showError('No se pudo leer este archivo .docx. Intenta guardarlo como PDF.');
        return;
      }
    }

    pagesInput.value = String(pageCount);
    if (pagesDisplay) pagesDisplay.textContent = String(pageCount);
    if (stageFilemeta) stageFilemeta.textContent = `${(file.size / 1024).toFixed(1)} KB · ${pageCount} página(s)`;
    updateQuote();
  };

  const loadImageObj = (file) =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ id: Math.random().toString(36).slice(2), file, img, url, rotation: 0 });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`No se pudo abrir la imagen ${file.name}`));
      };
      img.src = url;
    });

  const addStudioImages = async (fileList) => {
    errEl.style.display = 'none';
    const valid = Array.from(fileList || []).filter((f) => /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name) || f.type.startsWith('image/'));
    if (valid.length === 0) {
      showError('Selecciona imágenes válidas (JPG, PNG o WEBP).');
      return;
    }
    try {
      const loaded = await Promise.all(valid.map(loadImageObj));
      studioImages = studioImages.concat(loaded);
      currentTab = 'images';
      tabDocs?.classList.remove('is-active');
      tabImages?.classList.add('is-active');
      if (studioControls) studioControls.style.display = 'block';
      if (dropzone) dropzone.style.display = 'none';
      if (pdfStage) pdfStage.style.display = 'block';
      renderThumbStrip();
      renderStudioSheet(1);
    } catch (e) {
      showError(e.message || 'Error cargando imágenes');
    }
  };

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) handleSelectedDocument(fileInput.files[0]);
  });
  imageInput?.addEventListener('change', () => {
    if (imageInput.files && imageInput.files.length > 0) addStudioImages(imageInput.files);
    imageInput.value = '';
  });
  btnAddImages?.addEventListener('click', () => imageInput?.click());
  btnChangeFile?.addEventListener('click', () => {
    if (currentTab === 'images') {
      studioImages.forEach((x) => URL.revokeObjectURL(x.url));
      studioImages = [];
      switchTab('images');
      imageInput?.click();
    } else {
      fileInput.click();
    }
  });

  // Controles de layout del Estudio de Imágenes
  const setPerPage = (n) => {
    studioPerPage = n;
    document.querySelectorAll('.il-pill-opt[data-per-page]').forEach((b) => {
      b.classList.toggle('is-active', parseInt(b.dataset.perPage, 10) === n);
    });
    renderStudioSheet(1);
  };
  document.querySelectorAll('.il-pill-opt[data-per-page]').forEach((b) => {
    b.addEventListener('click', () => setPerPage(parseInt(b.dataset.perPage, 10)));
  });
  studioOrient?.addEventListener('change', () => {
    studioOrientation = studioOrient.value;
    renderStudioSheet(currentPreviewPage);
  });
  studioFit?.addEventListener('change', () => {
    studioFitMode = studioFit.value;
    renderStudioSheet(currentPreviewPage);
  });

  // Presets rápidos de kiosko
  btnPresetIne?.addEventListener('click', () => {
    studioOrientation = 'portrait';
    studioFitMode = 'contain';
    if (studioOrient) studioOrient.value = 'portrait';
    if (studioFit) studioFit.value = 'contain';
    setPerPage(2);
  });
  btnPresetPhotos?.addEventListener('click', () => {
    studioOrientation = 'portrait';
    studioFitMode = 'cover';
    if (studioOrient) studioOrient.value = 'portrait';
    if (studioFit) studioFit.value = 'cover';
    setPerPage(4);
  });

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
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length === 0) return;
      if (files.length > 1 || files[0].type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(files[0].name)) {
        switchTab('images');
        addStudioImages(files);
      } else {
        handleSelectedDocument(files[0]);
      }
    });
  }

  // ===================== COMPILADOR A PDF (PDFLib) =====================
  const buildPdfBlobFromCanvases = async (totalSheets, drawFn) => {
    if (!window.PDFLib) {
      throw new Error('No se cargó el generador PDF (pdf-lib). Recarga la página.');
    }
    const { PDFDocument } = window.PDFLib;
    const outPdf = await PDFDocument.create();
    const offscreen = document.createElement('canvas');

    for (let i = 0; i < totalSheets; i++) {
      drawFn(offscreen, i);
      const dataUrl = offscreen.toDataURL('image/jpeg', 0.92);
      const jpgBytes = await fetch(dataUrl).then((r) => r.arrayBuffer());
      const embedded = await outPdf.embedJpg(jpgBytes);
      const isLand = offscreen.width > offscreen.height;
      const pageW = isLand ? 792 : 612;
      const pageH = isLand ? 612 : 792;
      const page = outPdf.addPage([pageW, pageH]);
      page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
    }
    const pdfBytes = await outPdf.save();
    return new Blob([pdfBytes], { type: 'application/pdf' });
  };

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
        stationStatusEl.textContent = '○ En espera';
        stationStatusEl.classList.add('is-offline');
      }
    })
    .catch(() => {
      stationStatusEl.textContent = '○ ...';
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

    selectedFile = null;
    pdfDoc = null;
    docTextPages = null;
    currentPreviewPage = 1;
    studioImages.forEach((x) => URL.revokeObjectURL(x.url));
    studioImages = [];
    studioPerPage = 1;
    studioOrientation = 'portrait';
    studioFitMode = 'contain';
    if (studioOrient) studioOrient.value = 'portrait';
    if (studioFit) studioFit.value = 'contain';
    document.querySelectorAll('.il-pill-opt[data-per-page]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.perPage === '1');
    });
    if (thumbStrip) thumbStrip.innerHTML = '';
    if (fileInput) fileInput.value = '';
    if (imageInput) imageInput.value = '';
    if (pdfCanvas) {
      const ctx = pdfCanvas.getContext('2d');
      ctx && ctx.clearRect(0, 0, pdfCanvas.width, pdfCanvas.height);
    }
    if (pagesInput) pagesInput.value = '1';
    if (pagesDisplay) pagesDisplay.textContent = '-';
    setCopies(1);
    setInkMode('bw');
    setSidesMode('single');
    switchTab('docs');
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
    btnPay.textContent = 'Continuar y pagar con CoDi';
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
      const sidesLbl = ordData.duplex ? ' · Doble cara' : '';
      fileEl.textContent = `${fName} · ${pages} pág. × ${copies} copia(s) (${modeLbl}${sidesLbl})`;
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

  const saved = loadActiveOrder();
  if (saved && saved.orderId && !saved.terminal) {
    showPaymentView(saved);
  }

  btnPay.addEventListener('click', async () => {
    errEl.style.display = 'none';

    if (currentTab === 'images' && studioImages.length === 0) {
      showError('Agrega al menos una imagen en el Estudio de Imágenes.');
      return;
    }
    if (currentTab === 'docs' && !selectedFile && !(fileInput.files && fileInput.files[0])) {
      showError('Selecciona o arrastra un documento (PDF, DOCX o TXT) primero.');
      return;
    }

    const mode = document.querySelector('input[name="il_mode"]:checked').value;
    const phone = (phoneInput.value || '').replace(/\D+/g, '');
    if (mode === 'pn' && phone.length !== 10) {
      showError('Ingresa tu número celular a exactamente 10 dígitos para recibir la notificación Push CoDi.');
      return;
    }

    btnPay.disabled = true;
    btnPay.textContent = currentTab === 'images' || docTextPages ? 'Generando PDF y cobro CoDi...' : 'Subiendo archivo y generando cobro CoDi...';

    try {
      let uploadBody = null;
      let uploadName = 'documento.pdf';

      if (currentTab === 'images') {
        const totalSheets = Math.max(1, Math.ceil(studioImages.length / studioPerPage));
        uploadBody = await buildPdfBlobFromCanvases(totalSheets, drawStudioSheetToCanvas);
        uploadName = 'estudio-imagenes.pdf';
      } else {
        const docFile = selectedFile || fileInput.files[0];
        if (docFile.size > 25 * 1024 * 1024) {
          throw new Error('El archivo excede el tamaño máximo permitido de 25 MB.');
        }
        if (docFile.name.toLowerCase().endsWith('.pdf')) {
          uploadBody = docFile;
          uploadName = docFile.name;
        } else if (docTextPages) {
          uploadBody = await buildPdfBlobFromCanvases(docTextPages.length, (c, i) => drawTextSheetToCanvas(c, docTextPages[i]));
          uploadName = docFile.name.replace(/\.(docx|txt)$/i, '') + '.pdf';
        } else {
          throw new Error('Formato de archivo no válido.');
        }
      }

      if (uploadBody.size > 25 * 1024 * 1024) {
        throw new Error('El PDF generado excede el límite de 25 MB.');
      }

      const upRes = await fetch(restUrl + '/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: uploadName }),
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
        body: uploadBody,
      });
      if (!s3Res.ok) throw new Error('Error subiendo el PDF al almacenamiento privado');

      const pages = parseInt(pagesInput.value || '1', 10);
      const copies = parseInt(copiesInput.value || '1', 10);
      const colorMode = colorSelect.value;
      const duplex = isDuplex();

      const ordRes = await fetch(restUrl + '/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stationId,
          s3Key: upData.s3Key,
          filename: uploadName,
          pages,
          copies,
          colorMode,
          duplex,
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
        filename: ordData.filename || uploadName,
        pages,
        copies,
        colorMode,
        duplex,
        mode,
      });
    } catch (e) {
      showError(e.message || 'Ocurrió un error', e.errorType);
      btnPay.disabled = false;
      btnPay.textContent = 'Continuar y pagar con CoDi';
    }
  });
})();
