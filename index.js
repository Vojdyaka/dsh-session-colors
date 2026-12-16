/**
 * Host half of the chat-colors bundle: keeps the session-id -> color map in
 * the profile directory and serves it over one same-origin route:
 *   GET  /api/session-colors  -> { colors: { [sessionId]: '<preset>' | '#rrggbb' } }
 *   POST /api/session-colors  { sessionId, color: '<preset>' | '#rrggbb' | null }
 *
 * Preset names stay strings ('red', 'blue', ...) for backward compatibility
 * with files written by earlier versions. Custom colors are lowercase '#rrggbb'.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROUTE = '/api/session-colors'
const PRESET_COLORS = new Set([
  'red', 'orange', 'yellow', 'green', 'teal',
  'sky', 'blue', 'purple', 'pink', 'gray',
])
const HEX_COLOR = /^#[0-9a-f]{6}$/i
const MAX_BODY_BYTES = 64 * 1024

function normalizeColor(value) {
  if (typeof value !== 'string') return null
  if (PRESET_COLORS.has(value)) return value
  if (HEX_COLOR.test(value)) return value.toLowerCase()
  return null
}

function dataFile() {
  const profile = process.env.DSH_PROFILE_DIR
  const dir = typeof profile === 'string' && profile.trim() !== ''
    ? profile
    : path.join(os.homedir(), '.dsh')
  return path.join(dir, 'session-colors.json')
}

function loadColors() {
  try {
    const parsed = JSON.parse(fs.readFileSync(dataFile(), 'utf8'))
    const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    const clean = {}
    for (const [sessionId, color] of Object.entries(source)) {
      const normalized = normalizeColor(color)
      if (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 200
        && normalized !== null) {
        clean[sessionId] = normalized
      }
    }
    return clean
  } catch (error) {
    if (!error || error.code !== 'ENOENT') console.warn('[session-colors] load failed:', error)
    return {}
  }
}

function persistColors(colors) {
  const file = dataFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(colors, null, 2), 'utf8')
  fs.renameSync(temp, file)
}

export function apply(ctx) {
  let colors = loadColors()

  ctx.inject(['webServer'], (serverCtx) => {
    serverCtx.effect(() => {
      let disposeRoute
      try {
        disposeRoute = serverCtx.webServer.register({
          kind: 'exact',
          path: ROUTE,
          handler: async (req, res) => {
            const json = (status, payload, extra = {}) => {
              res.writeHead(status, {
                'content-type': 'application/json; charset=utf-8',
                'cache-control': 'no-store',
                ...extra,
              })
              res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload))
            }
            try {
              if (req.method === 'GET' || req.method === 'HEAD') {
                json(200, { colors })
                return
              }
              if (req.method !== 'POST') {
                json(405, { error: 'method not allowed' }, { allow: 'GET, HEAD, POST' })
                return
              }
              let size = 0
              const chunks = []
              for await (const chunk of req) {
                size += chunk.length
                if (size > MAX_BODY_BYTES) {
                  json(413, { error: 'payload too large' })
                  return
                }
                chunks.push(chunk)
              }
              let body
              try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
              } catch {
                json(400, { error: 'invalid json' })
                return
              }
              const sessionId = body && typeof body === 'object' ? body.sessionId : undefined
              const color = body && typeof body === 'object' ? body.color : undefined
              if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 200) {
                json(400, { error: 'invalid sessionId' })
                return
              }
              if (color === null) {
                const next = { ...colors }
                delete next[sessionId]
                persistColors(next)
                colors = next
                json(200, { ok: true, colors })
                return
              }
              const normalized = normalizeColor(color)
              if (normalized === null) {
                json(400, { error: 'invalid color' })
                return
              }
              const next = { ...colors, [sessionId]: normalized }
              persistColors(next)
              colors = next
              json(200, { ok: true, colors })
            } catch (error) {
              console.warn('[session-colors] request failed:', error)
              json(500, { error: 'internal error' })
            }
          },
        })
      } catch (error) {
        console.warn('[session-colors] route registration failed:', error)
      }
      return () => {
        try {
          disposeRoute?.()
        } catch {
          /* already disposed */
        }
      }
    }, 'session-colors: http')
  })
}
