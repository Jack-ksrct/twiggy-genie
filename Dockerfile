FROM node:24-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/ /usr/local/
WORKDIR /srv/twiggy
ENV NEXT_TELEMETRY_DISABLED=1 CPU_ONLY=1 BIND_HOST=0.0.0.0 COOKIE_SECURE=1 PORT=8080
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates libstdc++6 && apt-get clean
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY frontend/package*.json frontend/
RUN cd frontend && npm ci
RUN mkdir -p runtime/deps && cd runtime/deps && npm install --ignore-scripts --omit=optional node-llama-cpp@3.22.4 @node-llama-cpp/linux-x64@3.22.4
COPY runtime/assets.py runtime/
RUN python runtime/assets.py
COPY runtime/deps/model.mjs runtime/deps/
COPY runtime/gateway.mjs runtime/launch.py runtime/
COPY backend backend
COPY frontend/app frontend/app
RUN cd frontend && npm run build
RUN useradd -m twiggy && chown -R twiggy frontend/.next
USER twiggy
EXPOSE 8080
CMD ["python","runtime/launch.py"]
