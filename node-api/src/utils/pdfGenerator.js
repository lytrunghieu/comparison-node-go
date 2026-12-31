const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

/**
 * Generates a valid multi-page sample PDF for benchmarking.
 */
async function generateSamplePdf(rawPageCount = 100) {
  const pageCount = Math.max(1, Math.min(1000, Math.floor(Number(rawPageCount) || 100)));
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const generatedAt = new Date().toISOString();

  for (let i = 1; i <= pageCount; i++) {
    const page = pdfDoc.addPage([595.28, 841.89]); // A4
    const { height } = page.getSize();

    page.drawText('NODE.JS VS GO - PDF BENCHMARK REPORT', {
      x: 50,
      y: height - 60,
      size: 16,
      font: boldFont,
      color: rgb(0.08, 0.24, 0.45),
    });

    page.drawText(`Page ${i} of ${pageCount}   |   Generated: ${generatedAt}`, {
      x: 50,
      y: height - 85,
      size: 10,
      font,
      color: rgb(0.35, 0.38, 0.42),
    });

    page.drawLine({
      start: { x: 50, y: height - 98 },
      end: { x: 545, y: height - 98 },
      thickness: 1,
      color: rgb(0.75, 0.8, 0.86),
    });

    const lines = [
      `Document Section: AUDIT-BATCH-${String(i).padStart(4, '0')}`,
      `Transaction Ref: TXN-2026-${String(i * 137).padStart(7, '0')}-VN`,
      `Customer Account: ENTERPRISE-NODE-GO-DEMO-${String((i % 25) + 1).padStart(3, '0')}`,
      `Currency: VND   |   Amount: ${((i * 1250000) % 98000000 + 2500000).toLocaleString('en-US')} VND`,
      `Line Item 1: Cloud Compute & Worker Offload Service - Qty ${(i % 5) + 1} - Status: VERIFIED`,
      `Line Item 2: PDF Compression (Zlib Deflate Level 9) - Batch Slice #${i}`,
      `Line Item 3: Repeated SHA-256 Cryptographic Signing - Integrity Check Pending`,
      `Audit Note: Comparing single-threaded Node.js Event Loop against Go Goroutine Worker Pool.`,
      `Security Digest Scope: Deterministic per-page byte partition -> Merkle document root hash.`,
      `Compliance Record: ISO-27001 / Digital Signature Demo / Region ap-southeast-1`,
      `Remarks: Larger page counts amplify CPU-bound blocking on Node.js main thread.`,
      `End of page payload #${i} - hash verification ensures 100% apples-to-apples benchmark.`,
    ];

    let y = height - 135;
    for (const line of lines) {
      page.drawText(line, {
        x: 50,
        y,
        size: 10,
        font,
        color: rgb(0.15, 0.17, 0.2),
      });
      y -= 28;
    }

    page.drawText(`Footer signature slot - Page ${i}/${pageCount}`, {
      x: 50,
      y: 48,
      size: 9,
      font,
      color: rgb(0.45, 0.48, 0.52),
    });
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

/**
 * Reads the actual page count of a PDF buffer, falling back to a byte-size
 * estimate if the uploaded file is encrypted or non-standard.
 */
async function getPdfMetadata(pdfBuffer) {
  try {
    const pdfDoc = await PDFDocument.load(pdfBuffer, { ignoreEncryption: true });
    const pageCount = Math.max(1, pdfDoc.getPageCount());
    return {
      pageCount,
      sizeBytes: pdfBuffer.length,
      isEstimated: false,
    };
  } catch {
    const estimated = Math.max(1, Math.ceil(pdfBuffer.length / 16384));
    return {
      pageCount: estimated,
      sizeBytes: pdfBuffer.length,
      isEstimated: true,
    };
  }
}

module.exports = {
  generateSamplePdf,
  getPdfMetadata,
};

