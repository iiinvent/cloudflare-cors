# Build stage
FROM golang:1.21-alpine AS build
WORKDIR /app

# Enable Go modules and download deps
COPY go.mod ./
RUN go mod download

# Copy source
COPY . .

# Build statically linked binary
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o server ./

# Runtime stage
FROM alpine:3.19
WORKDIR /app

# Non-root user
RUN adduser -D appuser
USER appuser

COPY --from=build /app/server /app/server

EXPOSE 8080

CMD ["/app/server"]
