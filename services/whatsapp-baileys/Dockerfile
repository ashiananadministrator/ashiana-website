FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src
RUN mkdir -p /data/auth && chmod 700 /data/auth
ENV BAILEYS_AUTH_DIR=/data/auth
ENV PORT=4100
EXPOSE 4100
CMD ["npm", "start"]
