FROM node:20-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
# Node 20 binary lets yt-dlp solve YouTube JS challenges (better format lists)
COPY --from=frontend-build /usr/local/bin/node /usr/local/bin/node
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt yt-dlp
COPY backend/ ./
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist
ENV DATA_DIR=/tmp/gta_ai_data
RUN mkdir -p /tmp/gta_ai_data && chmod 777 /tmp/gta_ai_data
EXPOSE 7860 10000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
