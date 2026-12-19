const { createApp } = require('./app');
const app = createApp();
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';

app.listen(port, host, () => {
  console.log(`App is listening on ${host}:${port}`);
});
