.PHONY: up up-d down reload-go logs

# Build and start both services in the foreground
up:
	docker compose up --build

# Build and start both services in the background
up-d:
	docker compose up -d --build

# Stop and remove containers
down:
	docker compose down

# Rebuild only the Go worker container
reload-go:
	docker compose up -d --build go-worker

# Stream logs from both services
logs:
	docker compose logs -f
