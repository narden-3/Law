import { createApp } from './app.js'
const port = Number(process.env.PORT) || 4000
createApp().listen(port, () => console.log(`kanon api on :${port}`))
