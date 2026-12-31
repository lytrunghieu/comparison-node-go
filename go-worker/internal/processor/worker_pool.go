package processor

import (
	"bytes"
	"compress/zlib"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"runtime"
	"strings"
	"sync"
	"time"
)

// Result holds the JSON payload returned to the Node.js API after processing.
type Result struct {
	PageCount            int     `json:"pageCount"`
	Iterations           int     `json:"iterations"`
	WorkersUsed          int     `json:"workersUsed"`
	TotalCompressedBytes int     `json:"totalCompressedBytes"`
	DocumentHash         string  `json:"documentHash"`
	GoComputeMs          float64 `json:"goComputeMs"`
}

type pageJob struct {
	PageIndex  int
	Data       []byte
	Iterations int
}

type pageResult struct {
	PageIndex      int
	CompressedSize int
	Hash           string
}

// processSinglePage compresses a page slice with zlib (best compression)
// and computes repeated SHA-256 hashes matching the Node.js implementation.
func processSinglePage(job pageJob) pageResult {
	var buf bytes.Buffer
	zw, err := zlib.NewWriterLevel(&buf, zlib.BestCompression)
	if err == nil {
		_, _ = zw.Write(job.Data)
		_ = zw.Close()
	}

	h := sha256.New()
	_, _ = h.Write([]byte(fmt.Sprintf("page:%d:", job.PageIndex)))
	_, _ = h.Write(job.Data)
	var digest [32]byte
	copy(digest[:], h.Sum(nil))

	for i := 1; i < job.Iterations; i++ {
		digest = sha256.Sum256(digest[:])
	}

	return pageResult{
		PageIndex:      job.PageIndex,
		CompressedSize: buf.Len(),
		Hash:           hex.EncodeToString(digest[:]),
	}
}

// ProcessPDF partitions pdfBytes across pageCount slices and processes them
// concurrently using a bounded worker pool of goroutines.
func ProcessPDF(pdfBytes []byte, pageCount int, iterations int, workers int) (*Result, error) {
	startTime := time.Now()

	if pageCount < 1 {
		pageCount = 1
	}
	if iterations < 1 {
		iterations = 1
	}
	if workers <= 0 {
		workers = runtime.NumCPU()
	}
	if workers > pageCount {
		workers = pageCount
	}

	jobs := make(chan pageJob, pageCount)
	results := make(chan pageResult, pageCount)

	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for job := range jobs {
				results <- processSinglePage(job)
			}
		}()
	}

	totalBytes := len(pdfBytes)
	for p := 0; p < pageCount; p++ {
		start := int(int64(p) * int64(totalBytes) / int64(pageCount))
		end := int(int64(p+1) * int64(totalBytes) / int64(pageCount))
		jobs <- pageJob{
			PageIndex:  p,
			Data:       pdfBytes[start:end],
			Iterations: iterations,
		}
	}
	close(jobs)

	wg.Wait()
	close(results)

	pageHashes := make([]string, pageCount)
	totalCompressed := 0
	for res := range results {
		totalCompressed += res.CompressedSize
		pageHashes[res.PageIndex] = res.Hash
	}

	docSum := sha256.Sum256([]byte(strings.Join(pageHashes, "\n")))
	documentHash := hex.EncodeToString(docSum[:])
	elapsedMs := float64(time.Since(startTime).Microseconds()) / 1000.0

	return &Result{
		PageCount:            pageCount,
		Iterations:           iterations,
		WorkersUsed:          workers,
		TotalCompressedBytes: totalCompressed,
		DocumentHash:         documentHash,
		GoComputeMs:          elapsedMs,
	}, nil
}
