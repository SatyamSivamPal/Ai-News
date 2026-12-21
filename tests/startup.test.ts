import { execFile, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const scripts = path.resolve(import.meta.dirname, '../scripts')
const LINK = 'AI News Dashboard.lnk'
const URL_FILE = 'AI News.url'

function ps(script: string, args: string[] = []) {
  const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], {
    encoding: 'utf8', timeout: 20_000,
  })
  expect(run.status, run.stderr).toBe(0)
  return run.stdout
}

let dir: string, startup: string, desktop: string
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'startup test '))
  startup = path.join(dir, 'Start Up')
  desktop = path.join(dir, 'My Desktop')
  mkdirSync(startup)
  mkdirSync(desktop)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const install = () => ps(path.join(scripts, 'install-startup.ps1'), ['-StartupDir', startup, '-DesktopDir', desktop, '-NoStart'])
const remove = () => ps(path.join(scripts, 'remove-startup.ps1'), ['-StartupDir', startup, '-DesktopDir', desktop])

describe.runIf(process.platform === 'win32')('Windows startup', { timeout: 60_000 }, () => {
  it('creates a hidden start shortcut and a desktop link, in folders with spaces', () => {
    install()
    expect(readdirSync(startup)).toEqual([LINK])
    expect(readdirSync(desktop)).toEqual([URL_FILE])
    expect(readFileSync(path.join(desktop, URL_FILE), 'utf8')).toContain('URL=http://127.0.0.1:4310/')
    const link = ps(path.join(scripts, 'read-shortcut.ps1'), ['-Path', path.join(startup, LINK)])
    expect(link).toMatch(/powershell\.exe/i)
    expect(link).toContain('-WindowStyle Hidden')
    expect(link).toContain(path.join(scripts, 'start.ps1'))
  })

  it('installing twice leaves one of each', () => {
    install()
    install()
    expect(readdirSync(startup)).toEqual([LINK])
    expect(readdirSync(desktop)).toEqual([URL_FILE])
  })

  it('remove deletes only its own two files, and is safe when nothing is installed', () => {
    writeFileSync(path.join(startup, 'Other.lnk'), 'x')
    writeFileSync(path.join(desktop, 'notes.txt'), 'x')
    install()
    remove()
    expect(readdirSync(startup)).toEqual(['Other.lnk'])
    expect(readdirSync(desktop)).toEqual(['notes.txt'])
    remove()
    expect(existsSync(path.join(startup, 'Other.lnk'))).toBe(true)
  })

  it('a second start finds the running dashboard, says so and leaves its log alone', async () => {
    const data = path.join(dir, 'data folder')
    mkdirSync(data)
    const log = path.join(data, 'server.log')
    writeFileSync(log, 'output of the running copy\n')
    // A stand-in for a running dashboard on a spare port, so this never touches the real one
    const running = createServer((req, res) => {
      res.setHeader('content-type', 'application/json')
      res.end(req.url === '/api/news' ? JSON.stringify({ lastRefreshAt: null, categories: [], top: [] }) : '{}')
    })
    await new Promise<void>((r) => running.listen(0, '127.0.0.1', r))
    const port = (running.address() as AddressInfo).port
    try {
      // Not spawnSync: the stand-in server needs this process free to answer.
      const run = await new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(scripts, 'start.ps1')], {
          encoding: 'utf8', timeout: 20_000, env: { ...process.env, DASHBOARD_DATA_DIR: data, DASHBOARD_PORT: String(port) },
        }, (err, stdout, stderr) => done({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }))
      })
      expect(run.stderr).toBe('')
      expect(run.status).toBe(0)
      expect(run.stdout).toContain(`already running at http://127.0.0.1:${port}`)
      expect(readFileSync(log, 'utf8')).toBe('output of the running copy\n')
    } finally {
      running.close()
    }
  })
})
