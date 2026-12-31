const express = require('express');
const multer = require('multer');
const os = require('os');
const path = require('path');

const { generateSamplePdf, getPdfMetadata } = require('./utils/pdfGenerator');
const { measureWithEventLoopLag } = require('./utils/eventLoopMonitor');
const { processPdfInNode } = require('./services/nodeProcessor');
const { processPdfViaGo, GO_WORKER_URL } = require('./services/goClient');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 },
});

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function parseIterations(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 1) return 15000;
  return Math.min(200000, Math.floor(num));
}

function parseWorkers(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(64, Math.floor(num));
}

function handleError(res, err) {
  const status = err && err.status >= 400 && err.status < 600 ? err.status : 500;
  return res.status(status).json({
    code: err?.code || 'INTERNAL_ERROR',
    error: err?.message || 'Unexpected error while processing PDF',
  });
}

// Lightweight endpoint polled by the dashboard to measure live event loop latency.
app.get('/api/ping', (req, res) => {
  res.json({
    ok: true,
    serverTime: Date.now(),
  });
});

app.get('/api/health', async (req, res) => {
  const nodeInfo = {
    status: 'ok',
    nodeVersion: process.version,
    cpuCores: os.cpus().length,
  };

  let goInfo = {
    status: 'offline',
    url: GO_WORKER_URL,
  };

  try {
    const response = await fetch(`${GO_WORKER_URL}/health`, {
      signal: AbortSignal.timeout(1500),
    });
    if (response.ok) {
      const data = await response.json();
      goInfo = {
        status: data.status || 'ok',
        goVersion: data.goVersion,
        cpuCores: data.cpuCores,
        url: GO_WORKER_URL,
      };
    } else {
      goInfo.error = `HTTP ${response.status}`;
    }
  } catch (err) {
    goInfo.error = err.message;
  }

  res.json({ node: nodeInfo, go: goInfo });
});

app.get('/api/pdf/sample', async (req, res) => {
  try {
    const rawPages = Number(req.query.pages) || 100;
    const pages = Math.max(5, Math.min(1000, Math.floor(rawPages)));
    const pdfBuffer = await generateSamplePdf(pages);
    const filename = `sample-report-${pages}-pages.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('X-PDF-Pages', String(pages));
    res.setHeader('X-PDF-Filename', filename);
    res.send(pdfBuffer);
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/process/node', upload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please select or generate a PDF file first.' });
    }

    const iterations = parseIterations(req.body.iterations);
    const meta = await getPdfMetadata(req.file.buffer);

    const { result, durationMs, eventLoopLag } = await measureWithEventLoopLag(() =>
      processPdfInNode(req.file.buffer, meta.pageCount, iterations)
    );

    const pagesPerSecond =
      durationMs > 0 ? Number(((meta.pageCount / durationMs) * 1000).toFixed(2)) : 0;
    const compressionRatio =
      meta.sizeBytes > 0
        ? Number((((meta.sizeBytes - result.totalCompressedBytes) / meta.sizeBytes) * 100).toFixed(2))
        : 0;

    return res.json({
      mode: 'node',
      filename: req.file.originalname || 'document.pdf',
      sizeBytes: meta.sizeBytes,
      pageCount: meta.pageCount,
      isEstimatedPages: meta.isEstimated,
      iterations,
      durationMs,
      goComputeMs: null,
      networkOverheadMs: 0,
      pagesPerSecond,
      workersUsed: result.workersUsed || 1,
      totalCompressedBytes: result.totalCompressedBytes,
      compressionRatio,
      documentHash: result.documentHash,
      eventLoopLag,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.post('/api/process/go', upload.single('file'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please select or generate a PDF file first.' });
    }

    const iterations = parseIterations(req.body.iterations);
    const workers = parseWorkers(req.body.workers);
    const meta = await getPdfMetadata(req.file.buffer);

    const { result, durationMs, eventLoopLag } = await measureWithEventLoopLag(() =>
      processPdfViaGo(req.file.buffer, {
        pageCount: meta.pageCount,
        iterations,
        workers,
      })
    );

    const goComputeMs = Number((result.goComputeMs || 0).toFixed(2));
    const networkOverheadMs = Math.max(0, Number((durationMs - goComputeMs).toFixed(2)));
    const pagesPerSecond =
      durationMs > 0 ? Number(((meta.pageCount / durationMs) * 1000).toFixed(2)) : 0;
    const compressionRatio =
      meta.sizeBytes > 0
        ? Number((((meta.sizeBytes - result.totalCompressedBytes) / meta.sizeBytes) * 100).toFixed(2))
        : 0;

    return res.json({
      mode: 'go',
      filename: req.file.originalname || 'document.pdf',
      sizeBytes: meta.sizeBytes,
      pageCount: meta.pageCount,
      isEstimatedPages: meta.isEstimated,
      iterations,
      durationMs,
      goComputeMs,
      networkOverheadMs,
      pagesPerSecond,
      workersUsed: result.workersUsed,
      totalCompressedBytes: result.totalCompressedBytes,
      compressionRatio,
      documentHash: result.documentHash,
      eventLoopLag,
    });
  } catch (err) {
    return handleError(res, err);
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Node.js API & Dashboard listening on http://localhost:${PORT}`);
  console.log(`CPU cores: ${os.cpus().length} | Node: ${process.version} | GO_WORKER_URL: ${GO_WORKER_URL}`);
});
