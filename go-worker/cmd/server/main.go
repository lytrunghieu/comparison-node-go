package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"runtime"
	"strconv"

	"go-worker/internal/processor"
)

const maxPDFSize = 100 << 20 // 100 MB

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func parsePositiveInt(raw string, fallback int) int {
	if raw == "" {
		return fallback
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < 1 {
		return fallback
	}
	return v
}

func handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"goVersion": runtime.Version(),
		"cpuCores":  runtime.NumCPU(),
	})
}

func handleProcess(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{
			"error": "Method not allowed; use POST",
		})
		return
	}

	q := r.URL.Query()
	pages := parsePositiveInt(q.Get("pages"), 1)
	if pages > 2000 {
		pages = 2000
	}
	iterations := parsePositiveInt(q.Get("iterations"), 15000)
	if iterations > 200000 {
		iterations = 200000
	}

	workers := 0
	if rawWorkers := q.Get("workers"); rawWorkers != "" {
		if parsed, err := strconv.Atoi(rawWorkers); err == nil && parsed > 0 {
			workers = parsed
			if workers > 64 {
				workers = 64
			}
		}
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxPDFSize)
	data, err := io.ReadAll(r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error": fmt.Sprintf("Failed to read PDF payload: %v", err),
		})
		return
	}
	if len(data) == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error": "PDF payload is empty",
		})
		return
	}

	result, err := processor.ProcessPDF(data, pages, iterations, workers)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"error": err.Error(),
		})
		return
	}

	writeJSON(w, http.StatusOK, result)
}

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/health", handleHealth)
	mux.HandleFunc("/process", handleProcess)

	addr := ":" + port
	log.Printf("Go worker started on %s | version=%s | cpuCores=%d", addr, runtime.Version(), runtime.NumCPU())
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("Go worker failed to start: %v", err)
	}
}
