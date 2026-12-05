# 服务器版（试用版 / 以后上线）：依赖和 Logo 锁定的 Python 在打包时装好，运行时不装
# 数据放在 /app/data 和 /app/uploads，用 volume 挂出来，重新打包不会丢
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv build-essential ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY scripts/video/requirements.txt scripts/video/requirements.txt
RUN python3 -m venv /opt/video-python && /opt/video-python/bin/pip install -q --only-binary=:all: -r scripts/video/requirements.txt

FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PD_VIDEO_PYTHON=/opt/video-python/bin/python
COPY --from=deps /opt/video-python /opt/video-python
COPY --from=build /app /app
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
