const crypto = require('crypto');
const zlib = require('zlib');

/**
 * Processes a PDF buffer sequentially on the Node.js main thread.
 * Each page slice is compressed with zlib (level 9) and hashed repeatedly with SHA-256.
 */
async function processPdfInNode(pdfBuffer, pageCount, iterations) {
  const safePages = Math.max(1, Math.floor(pageCount));
  const safeIterations = Math.max(1, Math.floor(iterations));
  const totalBytes = pdfBuffer.length;

  let totalCompressedBytes = 0;
  const pageHashes = [];

  for (let p = 0; p < safePages; p++) {
    const start = Math.floor((p * totalBytes) / safePages);
    const end = Math.floor(((p + 1) * totalBytes) / safePages);
    const slice = pdfBuffer.subarray(start, end);

    const compressed = zlib.deflateSync(slice, { level: 9 });
    totalCompressedBytes += compressed.length;

    let digest = crypto
      .createHash('sha256')
      .update(`page:${p}:`)
      .update(slice)
      .digest();

    for (let i = 1; i < safeIterations; i++) {
      digest = crypto.createHash('sha256').update(digest).digest();
    }

    pageHashes.push(digest.toString('hex'));
  }

  const documentHash = crypto
    .createHash('sha256')
    .update(pageHashes.join('\n'))
    .digest('hex');

  return {
    pageCount: safePages,
    iterations: safeIterations,
    workersUsed: 1,
    totalCompressedBytes,
    documentHash,
  };
}

module.exports = {
  processPdfInNode,
};

