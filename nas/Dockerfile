# Not needed on the UGREEN NAS: docker-compose.yml uses the plain python image and fetches the code itself.
# Kept for building a self-contained image elsewhere (docker build -t gearizo-post .).
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates tzdata && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY *.py ./
ENV GEARIZO_CONFIG=/config/gearizo.json TZ=Asia/Kuala_Lumpur
CMD ["sh", "-c", "while true; do python /app/post_job.py; sleep 180; done"]
