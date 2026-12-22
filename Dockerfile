FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node
FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
COPY --from=node /usr/local/ /usr/local/
WORKDIR /srv/twiggy
ENV NEXT_TELEMETRY_DISABLED=1 CPU_ONLY=1 BIND_HOST=0.0.0.0 COOKIE_SECURE=1 PORT=8080
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates libstdc++6 && apt-get clean
COPY runtime/installer.txt runtime/
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r runtime/installer.txt
COPY requirements.txt .
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r requirements.txt && python -m pip check
COPY frontend/package*.json frontend/
RUN cd frontend && npm ci
COPY runtime/linux/package*.json runtime/deps/
RUN cd runtime/deps && npm ci --ignore-scripts --omit=optional
COPY runtime/assets.py runtime/
RUN python runtime/assets.py
COPY runtime/deps/model.mjs runtime/deps/
COPY runtime/gateway.mjs runtime/launch.py runtime/
COPY backend backend
COPY frontend/app frontend/app
COPY frontend/proxy.js frontend/next.config.mjs frontend/
RUN cd frontend && npm run build
RUN useradd -m twiggy && chown -R twiggy frontend/.next
USER twiggy
EXPOSE 8080
CMD ["python","runtime/launch.py"]
