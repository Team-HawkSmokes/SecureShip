# Shortcuts. "make up" starts the whole system locally.
.PHONY: up down ps logs restart recovery

up:        ## build and start everything
	@test -f .env || cp .env.example .env
	docker compose up -d --build
	@echo "Open http://localhost:$${HTTP_PORT:-80}  |  Grafana: http://localhost:$${HTTP_PORT:-80}/grafana/"

down:      ## stop everything (data volumes are kept)
	docker compose down

ps:        ## health of every container
	docker compose ps

logs:      ## follow logs, e.g. make logs s=event-1
	docker compose logs -f $(s)

recovery:  ## kill event-1 and time the self-healing
	./loadtest/recovery-time.sh event-1
