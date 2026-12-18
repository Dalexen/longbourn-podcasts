# =============================================================================
# Longbourn Podcasts container image. Plain Node.js: no other programs needed.
# =============================================================================
# Small official Node.js image (Alpine Linux).
FROM node:22-alpine
# Run the app from /app.
WORKDIR /app
# Copy the application code (see .dockerignore for what's left out).
COPY app/ /app/
# Settings and covers (/data); downloaded episodes (/podcasts).
RUN mkdir -p /data /podcasts
# The web pages.
EXPOSE 8088
# Ask the app whether it's healthy every 30 seconds.
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8088/health || exit 1
# Start the server.
CMD ["node", "server.js"]
