const GO_WORKER_URL = process.env.GO_WORKER_URL || 'http://go-worker:8080';

/**
 * Offloads CPU-bound PDF processing to the Go worker service over HTTP
 * so the Node.js event loop stays responsive while Go executes in parallel.
 */
async function processPdfViaGo(pdfBuffer, { pageCount, iterations, workers = 0 }) {
  const url = `${GO_WORKER_URL}/process?pages=${encodeURIComponent(pageCount)}&iterations=${encodeURIComponent(iterations)}&workers=${encodeURIComponent(workers || 0)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: pdfBuffer,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const err = new Error(data.error || `Go worker returned HTTP ${response.status}`);
    err.status = response.status;
    err.code = data.code;
    throw err;
  }

  return data;
}

module.exports = {
  processPdfViaGo,
  GO_WORKER_URL,
};

