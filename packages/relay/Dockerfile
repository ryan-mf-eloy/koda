# The relay of Koda (L24 §5.8). Build it in the folder of the packed program: `docker build -t koda-relay .`
# It runs without root, reads files and writes none: Node itself refuses a write.
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json koda-relay.js LICENSE THIRD_PARTY_NOTICES.txt ./
COPY shell ./shell
USER node
EXPOSE 8443
ENTRYPOINT ["node", "--permission", "--allow-fs-read=*", "/app/koda-relay.js"]
