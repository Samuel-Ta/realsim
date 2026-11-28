# RealSim on a Hugging Face Space: builds the app from its GitHub repository (free CPU hardware).
# The local AI (Ollama) can't run here; with a GEMINI_API_KEY secret, Gemini's free tier plans films and voices them.
FROM node:22-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 https://github.com/Samuel-Ta/realsim.git .
RUN cd frontend && npm ci && npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 user
ENV PYTHONUNBUFFERED=1 REALSIM_LLM_PROVIDER=none HOME=/home/user
COPY --from=build --chown=user /src/backend /app/backend
COPY --from=build --chown=user /src/frontend/dist /app/frontend/dist
WORKDIR /app/backend
RUN pip install --no-cache-dir -r requirements.txt
USER user
EXPOSE 7860
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "7860"]
