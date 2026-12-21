# Disposable qualification image only. No app, Apple, or hosted DB.
FROM postgres:17-bookworm
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 nodejs \
 && rm -rf /var/lib/apt/lists/*
USER postgres
WORKDIR /lab
ENTRYPOINT ["python3", "-B"]
