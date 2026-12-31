# Stage 1: Build static binary with Go 1.23
FROM golang:1.23-alpine AS builder

WORKDIR /app

COPY go.mod ./
COPY . .

RUN CGO_ENABLED=0 GOOS=linux go build -o /go-worker ./cmd/server

# Stage 2: Minimal runtime image
FROM alpine:3.20

WORKDIR /app

COPY --from=builder /go-worker /app/go-worker

EXPOSE 8080

CMD ["/app/go-worker"]

