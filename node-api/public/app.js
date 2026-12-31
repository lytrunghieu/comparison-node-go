const state = {
  pdfBlob: null,
  pdfFilename: '',
  pdfPages: 0,
  pdfObjectUrl: null,
  isBusy: false,
  lastNodeResult: null,
  lastGoResult: null,
  lagSamples: [],
  peakPingMs: 0,
  maxSamples: 56,
  history: [],
};

const $ = (id) => document.getElementById(id);

function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMs(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  return `${Number(ms).toLocaleString('en-US', { maximumFractionDigits: 2 })} ms`;
}

function showCallout({ title, message, hint }) {
  $('calloutTitle').textContent = title || 'Request Failed';
  $('calloutMessage').textContent = message || '';
  $('calloutHint').textContent = hint || '';
  $('errorBanner').classList.remove('hidden');
}

function hideCallout() {
  $('errorBanner').classList.add('hidden');
}

function setBusy(busy, label = 'Ready') {
  state.isBusy = busy;
  $('btnRunNode').disabled = busy;
  $('btnRunGo').disabled = busy;
  $('btnRunRace').disabled = busy;
  $('btnGenerate').disabled = busy;
  $('runState').textContent = label;
}

function setSelectedPdf(blob, filename, pageCountText) {
  if (state.pdfObjectUrl) {
    URL.revokeObjectURL(state.pdfObjectUrl);
  }
  state.pdfBlob = blob;
  state.pdfFilename = filename;
  state.pdfObjectUrl = URL.createObjectURL(blob);

  $('fileName').textContent = filename;
  $('fileInfo').textContent = `${formatBytes(blob.size)} • ${pageCountText}`;

  const dl = $('downloadPdf');
  dl.href = state.pdfObjectUrl;
  dl.download = filename;
  dl.classList.remove('hidden');
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();

    const nodeDot = $('nodeStatus').querySelector('.dot');
    nodeDot.className = `dot ${data.node?.status === 'ok' ? 'online' : 'offline'}`;
    $('nodeMeta').textContent = `${data.node.nodeVersion} • ${data.node.cpuCores} CPU cores`;

    const goDot = $('goStatus').querySelector('.dot');
    if (data.go?.status === 'ok') {
      goDot.className = 'dot online';
      $('goMeta').textContent = `${data.go.goVersion} • ${data.go.cpuCores} CPU cores`;
    } else {
      goDot.className = 'dot offline';
      $('goMeta').textContent = 'Offline (check go-worker container)';
    }
  } catch {
    $('nodeStatus').querySelector('.dot').className = 'dot offline';
    $('nodeMeta').textContent = 'API disconnected';
  }
}

async function generateSamplePdf(pages) {
  const clamped = Math.max(5, Math.min(1000, Math.floor(Number(pages) || 100)));
  $('customPages').value = clamped;
  setBusy(true, `Generating ${clamped}-page PDF...`);

  try {
    const res = await fetch(`/api/pdf/sample?pages=${clamped}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const filename = res.headers.get('X-PDF-Filename') || `sample-report-${clamped}-pages.pdf`;
    state.pdfPages = Number(res.headers.get('X-PDF-Pages')) || clamped;
    setSelectedPdf(blob, filename, `${state.pdfPages} pages (generated sample)`);
  } catch (err) {
    $('fileInfo').textContent = `Failed to generate sample PDF: ${err.message}`;
  } finally {
    setBusy(false, 'Ready');
  }
}

function renderLagChart() {
  const canvas = $('lagCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const samples = state.lagSamples;

  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = '#1f2d4f';
  ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((ratio) => {
    const y = h - ratio * (h - 24) - 10;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  });

  if (samples.length === 0) return;

  const maxVal = Math.max(180, ...samples);
  const gap = 3;
  const barW = Math.max(3, (w - gap * (state.maxSamples - 1)) / state.maxSamples);

  samples.forEach((val, idx) => {
    const x = w - (samples.length - idx) * (barW + gap);
    const barH = Math.max(4, Math.min(h - 24, (val / maxVal) * (h - 24)));
    const y = h - barH - 8;

    if (val > 150) {
      ctx.fillStyle = '#ef4444';
    } else if (val >= 30) {
      ctx.fillStyle = '#f59e0b';
    } else {
      ctx.fillStyle = '#22c55e';
    }

    ctx.fillRect(x, y, barW, barH);
  });

  ctx.fillStyle = '#93a3c7';
  ctx.font = '11px monospace';
  ctx.fillText(`Scale max: ${Math.round(maxVal)} ms`, 8, 16);
}

let pingInFlight = false;
async function heartbeatTick() {
  if (pingInFlight) return;
  pingInFlight = true;
  const t0 = performance.now();
  try {
    await fetch('/api/ping', { cache: 'no-store' });
    const latency = performance.now() - t0;
    state.lagSamples.push(latency);
    if (state.lagSamples.length > state.maxSamples) {
      state.lagSamples.shift();
    }
    if (latency > state.peakPingMs) {
      state.peakPingMs = latency;
    }

    $('currentPing').textContent = `${latency.toFixed(1)} ms`;
    $('currentPing').style.color =
      latency > 150 ? '#ef4444' : latency >= 30 ? '#f59e0b' : '#22c55e';
    $('peakPing').textContent = `${state.peakPingMs.toFixed(1)} ms`;
    renderLagChart();
  } catch {
    // Ignore transient network errors during container restart.
  } finally {
    pingInFlight = false;
  }
}

async function manualPing() {
  const t0 = performance.now();
  $('manualPingResult').textContent = 'Waiting...';
  $('manualPingResult').style.color = '#f59e0b';
  try {
    await fetch('/api/ping', { cache: 'no-store' });
    const ms = performance.now() - t0;
    $('manualPingResult').textContent = `${ms.toFixed(1)} ms`;
    $('manualPingResult').style.color =
      ms > 150 ? '#ef4444' : ms >= 30 ? '#f59e0b' : '#22c55e';
  } catch {
    $('manualPingResult').textContent = 'Error';
  }
}

function updateComparisonUI() {
  const n = state.lastNodeResult;
  const g = state.lastGoResult;

  if (n) {
    $('nodeWorkersTag').textContent = `${n.workersUsed} thread`;
    $('nodeDuration').textContent = formatMs(n.durationMs);
    $('nodeThroughput').textContent = `${n.pagesPerSecond} p/s`;
    $('nodeLagMax').textContent = formatMs(n.eventLoopLag.maxMs);
    $('nodeLagMax').style.color = n.eventLoopLag.maxMs > 100 ? '#ef4444' : '#fde68a';
    $('nodeCompression').textContent = `${n.compressionRatio}%`;
    $('nodeHash').textContent = n.documentHash;
  }

  if (g) {
    $('goWorkersTag').textContent = `${g.workersUsed} goroutines`;
    $('goDuration').textContent = formatMs(g.durationMs);
    $('goThroughput').textContent = `${g.pagesPerSecond} p/s`;
    $('goLagMax').textContent = formatMs(g.eventLoopLag.maxMs);
    $('goLagMax').style.color = g.eventLoopLag.maxMs < 50 ? '#22c55e' : '#f59e0b';
    $('goBreakdown').textContent = `${g.goComputeMs} / ${g.networkOverheadMs} ms`;
    $('goHash').textContent = g.documentHash;
  }

  const maxTime = Math.max(n?.durationMs || 0, g?.durationMs || 0, 1);
  if (n) {
    $('barNodeTime').style.width = `${Math.max(4, (n.durationMs / maxTime) * 100)}%`;
    $('barNodeTimeVal').textContent = formatMs(n.durationMs);
  }
  if (g) {
    $('barGoTime').style.width = `${Math.max(4, (g.durationMs / maxTime) * 100)}%`;
    $('barGoTimeVal').textContent = formatMs(g.durationMs);
  }

  const maxLag = Math.max(n?.eventLoopLag.maxMs || 0, g?.eventLoopLag.maxMs || 0, 1);
  if (n) {
    $('barNodeLag').style.width = `${Math.max(4, (n.eventLoopLag.maxMs / maxLag) * 100)}%`;
    $('barNodeLagVal').textContent = formatMs(n.eventLoopLag.maxMs);
  }
  if (g) {
    $('barGoLag').style.width = `${Math.max(3, (g.eventLoopLag.maxMs / maxLag) * 100)}%`;
    $('barGoLagVal').textContent = formatMs(g.eventLoopLag.maxMs);
  }

  if (n && g) {
    $('heroBanner').classList.remove('hidden');

    const ratio = g.durationMs > 0 ? n.durationMs / g.durationMs : 1;
    if (ratio >= 1) {
      $('heroSpeedup').textContent = `🚀 Go is ${ratio.toFixed(2)}x faster`;
      $('heroSpeedup').className = 'hero-value accent-blue';
      $('heroSpeedup').style.color = '';
    } else {
      $('heroSpeedup').textContent = `⚖️ Node is ${(1 / ratio).toFixed(2)}x faster`;
      $('heroSpeedup').className = 'hero-value';
      $('heroSpeedup').style.color = '#fcd34d';
    }

    const lagRatio =
      g.eventLoopLag.maxMs > 0 ? n.eventLoopLag.maxMs / g.eventLoopLag.maxMs : n.eventLoopLag.maxMs;
    $('heroSmooth').textContent =
      lagRatio >= 1 ? `🛡️ ${lagRatio.toFixed(1)}x smoother` : `${lagRatio.toFixed(1)}x`;

    const badge = $('hashVerifyBadge');
    if (n.documentHash && g.documentHash && n.documentHash === g.documentHash) {
      badge.textContent = '✅ Output hashes match 100%';
      badge.className = 'hero-badge';
    } else {
      badge.textContent = '⚠️ Hash mismatch';
      badge.className = 'hero-badge mismatch';
    }
  }
}

function appendHistory(item) {
  state.history.unshift(item);
  const tbody = $('historyBody');
  tbody.innerHTML = '';

  state.history.slice(0, 20).forEach((row) => {
    const tr = document.createElement('tr');
    const modeLabel =
      row.mode === 'node'
        ? '<span class="tag tag-node">Node.js Only</span>'
        : '<span class="tag tag-go">Node + Go</span>';
    const breakdown =
      row.mode === 'go' ? `${row.goComputeMs} / ${row.networkOverheadMs}` : '—';

    tr.innerHTML = `
      <td>${row.time}</td>
      <td>${modeLabel}</td>
      <td>${row.pageCount} pages (${formatBytes(row.sizeBytes)})</td>
      <td>${Number(row.iterations).toLocaleString('en-US')}</td>
      <td>${row.workersUsed}</td>
      <td><strong>${formatMs(row.durationMs)}</strong></td>
      <td>${breakdown}</td>
      <td style="color:${row.eventLoopLag.maxMs > 100 ? '#ef4444' : '#22c55e'}"><strong>${formatMs(row.eventLoopLag.maxMs)}</strong></td>
      <td>${row.pagesPerSecond} p/s</td>
    `;
    tbody.appendChild(tr);
  });
}

async function runBenchmark(mode) {
  if (!state.pdfBlob) {
    showCallout({
      title: 'No PDF Selected',
      message: 'Please generate a sample PDF or upload a .pdf file before running a benchmark.',
      hint: '',
    });
    return null;
  }

  hideCallout();
  const iterations = Number($('iterationsSelect').value) || 15000;
  const workers = Number($('workersSelect').value) || 0;

  const formData = new FormData();
  formData.append('file', state.pdfBlob, state.pdfFilename || 'sample.pdf');
  formData.append('iterations', String(iterations));
  if (mode === 'go') {
    formData.append('workers', String(workers));
  }

  setBusy(true, mode === 'node' ? '🟡 Running on Node.js...' : '🔵 Running on Go Worker...');
  const endpoint = mode === 'node' ? '/api/process/node' : '/api/process/go';

  try {
    const res = await fetch(endpoint, { method: 'POST', body: formData });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      showCallout({
        title: `Request Failed (${res.status})`,
        message: data.error || 'An unexpected error occurred.',
        hint: 'Check container logs with: docker compose logs -f',
      });
      return null;
    }

    if (mode === 'node') {
      state.lastNodeResult = data;
    } else {
      state.lastGoResult = data;
    }

    appendHistory({
      ...data,
      time: new Date().toLocaleTimeString('en-US'),
    });
    updateComparisonUI();
    return data;
  } catch (err) {
    showCallout({
      title: 'Connection Error',
      message: err.message,
      hint: 'Ensure both containers are running with: docker compose up --build',
    });
    return null;
  } finally {
    setBusy(false, 'Ready');
  }
}

async function runRaceBoth() {
  state.peakPingMs = 0;
  $('peakPing').textContent = '0.0 ms';
  const nodeRes = await runBenchmark('node');
  if (!nodeRes) return;
  await new Promise((r) => setTimeout(r, 350));
  await runBenchmark('go');
}

function initEvents() {
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.tab;
      $('tabSample').classList.toggle('hidden', target !== 'sample');
      $('tabUpload').classList.toggle('hidden', target !== 'upload');
    });
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      generateSamplePdf(btn.dataset.pages);
    });
  });

  $('btnGenerate').addEventListener('click', () => {
    generateSamplePdf($('customPages').value);
  });

  const pdfInput = $('pdfInput');
  const dropzone = $('dropzone');

  const handleFile = (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      showCallout({
        title: 'Invalid File Type',
        message: 'Please select a valid PDF (.pdf) file.',
        hint: '',
      });
      return;
    }
    hideCallout();
    setSelectedPdf(file, file.name, 'Uploaded PDF (page count parsed on server)');
  };

  pdfInput.addEventListener('change', (e) => handleFile(e.target.files?.[0]));
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFile(e.dataTransfer.files?.[0]);
  });

  $('btnRunNode').addEventListener('click', () => runBenchmark('node'));
  $('btnRunGo').addEventListener('click', () => runBenchmark('go'));
  $('btnRunRace').addEventListener('click', runRaceBoth);
  $('btnManualPing').addEventListener('click', manualPing);
  $('closeCallout').addEventListener('click', hideCallout);
  $('btnClearHistory').addEventListener('click', () => {
    state.history = [];
    $('historyBody').innerHTML =
      '<tr><td colspan="9" class="empty-row">History cleared.</td></tr>';
  });
}

(async function boot() {
  initEvents();
  await checkHealth();
  await generateSamplePdf(100);
  setInterval(checkHealth, 5000);
  setInterval(heartbeatTick, 150);
})();
