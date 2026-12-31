# Node.js vs Node.js + Go — Heavy PDF Processing Benchmark

A Docker-ready interactive benchmark comparing two architectures on the exact same CPU-bound PDF workload:

- **Node.js Only (Single-threaded Event Loop):** Runs zlib compression and repeated SHA-256 hashing directly on the main thread, blocking all concurrent HTTP requests.
- **Node.js + Go Worker (Goroutines + Worker Pool):** Node.js acts as a non-blocking API gateway and offloads CPU-intensive work to a Go sidecar service that executes in parallel across all available CPU cores.

---

## Architecture

```mermaid
flowchart LR
    UI["Browser Dashboard\nhttp://localhost:3000"] --> Node["Node.js API\n(Express, port 3000)"]
    Node -- "Path A: Without Go\n(Blocks Event Loop)" --> NodeCPU["Node.js Main Thread\n(zlib + SHA-256)"]
    Node -- "Path B: With Go\n(Non-blocking HTTP Offload)" --> Go["Go Worker Pool\n(Goroutines, port 8080)"]
    Go --> CPU["CPU Cores 1..N\n(True Parallelism)"]
```

---

## Quick Start with Docker

1. Make sure **Docker Desktop** is running.
2. From the project root, start both services:

```bash
docker compose up --build
```

3. Open **http://localhost:3000** in your browser.

---

## How the Benchmark Works (Apples-to-Apples)

Both implementations execute the exact same deterministic algorithm so results are directly comparable:

1. **Partition:** Split the PDF byte buffer into `pageCount` slices using identical integer floor division (`floor(p * totalBytes / pageCount)`).
2. **Compress (CPU-bound #1):** Compress each slice with zlib at maximum level (`level: 9` in Node.js, `zlib.BestCompression` in Go).
3. **Repeated Signing (CPU-bound #2):** Compute `digest = SHA256("page:" + p + ":" + slice)`, then iteratively re-hash `digest` for `iterations - 1` rounds.
4. **Verify:** Join the ordered per-page hex hashes with `"\n"` and hash the result into a single `documentHash`. The dashboard checks both hashes match 100%.
5. **Measure Event Loop Lag:** Node.js uses `monitorEventLoopDelay` alongside a 10ms timer drift probe, while the dashboard polls `GET /api/ping` every 150ms to visualize real-time responsiveness.

*(Note: compressed byte totals can differ slightly between Node's C `zlib` and Go's pure-Go `compress/zlib`, while the SHA-256 `documentHash` matches bit-for-bit.)*

---

## Suggested Experiments

- **Standard comparison:** Run **100 pages / 15,000 iterations** with **Race Both** to compare total duration, throughput, and event loop lag.
- **Feel the freeze:** Click **Send Test Ping** repeatedly while Node.js runs alone vs while Go handles the job.
- **Isolate runtime vs parallelism:** Change **Go Workers** from `Auto` to `1 worker` to separate single-core Go speed from multi-core goroutine scaling.
- **Observe HTTP overhead:** Try **40 pages / 5,000 iterations** and inspect the **Go Compute / Network OH** metric.

---

## Project Structure

```text
.
├── docker-compose.yml
├── Makefile
├── node-api/
│   ├── Dockerfile
│   ├── package.json
│   ├── public/                 # Interactive benchmark dashboard (HTML/CSS/JS)
│   └── src/
│       ├── server.js           # Express API gateway & benchmark endpoints
│       ├── services/
│       │   ├── nodeProcessor.js # Single-threaded Node.js PDF processor
│       │   └── goClient.js      # Non-blocking HTTP client for the Go worker
│       └── utils/
│           ├── eventLoopMonitor.js # Event loop delay & timer drift measurement
│           └── pdfGenerator.js     # Sample PDF generator & metadata parser
└── go-worker/
    ├── Dockerfile
    ├── go.mod                  # Pure Go 1.23 stdlib (zero external dependencies)
    ├── cmd/server/main.go      # Go HTTP server (/health, /process)
    └── internal/processor/
        └── worker_pool.go      # Bounded Goroutine Worker Pool implementation
```

---

## Makefile Commands

| Command | Description |
|---|---|
| `make up` | Build and start both services in the foreground |
| `make up-d` | Build and start both services in the background |
| `make reload-go` | Rebuild only the `go-worker` container |
| `make logs` | Stream logs from both containers |
| `make down` | Stop and remove containers |
