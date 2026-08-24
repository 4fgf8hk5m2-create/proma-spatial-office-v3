import { defaultHermesHome } from './buildSnapshot.mjs'
import { MIN_PASSWORD_CHARS, writeGate } from './auth.mjs'

const username = process.argv[2] || process.env.PFLOOR_USERNAME || 'CEO'
const password = process.argv[3] || process.env.PFLOOR_PASSWORD || ''
if (!password || password.length < MIN_PASSWORD_CHARS) {
  process.stderr.write(`usage: node server/adapter/setPassword.mjs <username> <password>\npassword must be at least ${MIN_PASSWORD_CHARS} characters\n`)
  process.exit(1)
}

const result = writeGate(defaultHermesHome(), username, password)
if (!result.ok) {
  process.stderr.write(`${result.error}\n`)
  process.exit(1)
}
process.stdout.write(`saved ${result.username} → ${process.env.HERMES_HOME || '~/.hermes'}/pfloor-gate.json\nexisting browser sessions will need to log in again\n`)
