# RealSim as one service: FastAPI serves the API and the built React app.
#   docker build -t realsim .
#   docker run -p 8000:8000 realsim                       # AI off (free hosting)
#   docker run -p 8000:8000 -e REALSIM_LLM_PROVIDER=anthropic -e ANTHROPIC_API_KEY=... realsim

FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 \
    REALSIM_LLM_PROVIDER=none
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./
COPY --from=frontend /app/frontend/dist /app/frontend/dist
EXPOSE 8000
# Hosts such as Render set PORT; default to 8000 otherwise.
CMD ["sh", "-c", "uvicorn api:app --host 0.0.0.0 --port ${PORT:-8000}"]
