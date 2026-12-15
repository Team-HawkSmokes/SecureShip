# Shortcuts. "make up" starts the whole system locally.
.PHONY: up down ps logs restart recovery certs

up:        ## build and start everything
	@test -f .env || cp .env.example .env
	@./gateway/gen-cert.sh
	docker compose up -d --build
	@echo "Open https://localhost:$${HTTPS_PORT:-443}  |  Grafana: https://localhost:$${HTTPS_PORT:-443}/grafana/  (self-signed certificate: the browser warning is expected)"

certs:     ## create the self-signed TLS certificate in gateway/certs (once)
	./gateway/gen-cert.sh

down:      ## stop everything (data volumes are kept)
	docker compose down

ps:        ## health of every container
	docker compose ps

logs:      ## follow logs, e.g. make logs s=event-1
	docker compose logs -f $(s)

recovery:  ## kill event-1 and time the self-healing
	./loadtest/recovery-time.sh event-1
