import { spawn } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'

const directory = path.dirname(fileURLToPath(import.meta.url))
const workerPath = path.join(directory, 'ElitePro.js')
const stableRuntimeMs = 5 * 60 * 1000
let worker = null
let restartTimer = null
let stopping = false
let restartDelay = 500

function startWorker() {
    if (stopping || worker) return
    const startedAt = Date.now()
    const child = spawn(process.execPath, [workerPath, '--child'], {
        cwd: directory,
        stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
        env: process.env
    })
    worker = child

    child.on('message', message => {
        if (message === 'restart' && worker === child) child.kill('SIGTERM')
    })

    child.on('error', error => {
        console.error('[SUPERVISOR] Worker launch failed:', error.message || error)
    })

    child.on('close', (code, signal) => {
        if (worker === child) worker = null
        if (stopping) return
        if (Date.now() - startedAt >= stableRuntimeMs) restartDelay = 500
        else restartDelay = Math.min(restartDelay * 2, 60000)
        console.error(`[SUPERVISOR] Worker exited (code=${code ?? 'none'}, signal=${signal || 'none'}); restarting in ${Math.ceil(restartDelay / 1000)}s.`)
        restartTimer = setTimeout(() => {
            restartTimer = null
            startWorker()
        }, restartDelay)
    })
}

function shutdown(signal) {
    if (stopping) return
    stopping = true
    if (restartTimer) clearTimeout(restartTimer)
    if (worker) worker.kill(signal)
    else process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

startWorker()
