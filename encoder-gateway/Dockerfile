FROM bluenviron/mediamtx:1.15.6 AS media
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=media /mediamtx /mediamtx
WORKDIR /app
COPY gateway.py control.py mediamtx.yml /app/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
ENTRYPOINT ["python3", "/app/gateway.py"]
CMD ["serve"]
