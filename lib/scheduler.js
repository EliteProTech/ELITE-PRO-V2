import { randomBytes } from 'crypto'
import fs from 'fs'
import path from 'path'
import { getDatabasePath, readDatabaseJson, writeDatabaseJson } from './persistence.js'

const TASKS_FILE = 'scheduled-tasks.json'
const TASK_LIMIT = 500
const RETRY_LIMIT = 5
const RETRY_DELAY_MS = 60_000
const MEDIA_DIRECTORY = getDatabasePath('scheduled-media')
const MEDIA_FILE_LIMIT = 20 * 1024 * 1024
const MEDIA_STORAGE_LIMIT = 100 * 1024 * 1024

function mediaPath(id) {
    return path.join(MEDIA_DIRECTORY, `${id}.bin`)
}

function deleteMedia(id) {
    try {
        fs.unlinkSync(mediaPath(id))
    } catch {}
}

function storedMediaBytes() {
    try {
        return fs.readdirSync(MEDIA_DIRECTORY)
            .filter(file => file.endsWith('.bin'))
            .reduce((total, file) => total + fs.statSync(path.join(MEDIA_DIRECTORY, file)).size, 0)
    } catch {
        return 0
    }
}

function cleanupOrphanedMedia(taskList) {
    try {
        const activeIds = new Set(taskList.filter(task => task.media).map(task => `${task.id}.bin`))
        for (const file of fs.readdirSync(MEDIA_DIRECTORY)) {
            if (file.endsWith('.bin') && !activeIds.has(file)) {
                try {
                    fs.unlinkSync(path.join(MEDIA_DIRECTORY, file))
                } catch {}
            }
        }
    } catch {}
}

function readTasks() {
    const value = readDatabaseJson(TASKS_FILE, [])
    if (!Array.isArray(value)) return []
    return value.filter(task =>
        task &&
        typeof task.id === 'string' &&
        ['reminder', 'channel-post'].includes(task.type) &&
        typeof task.createdBy === 'string' &&
        typeof task.target === 'string' &&
        typeof task.message === 'string' &&
        (task.message.trim() || ['image', 'video', 'audio'].includes(task.media?.type)) &&
        Number.isFinite(task.dueAt)
    )
}

let tasks = readTasks()
cleanupOrphanedMedia(tasks)
let activeSocket = null
let timer = null
let draining = false

function persist() {
    writeDatabaseJson(TASKS_FILE, tasks)
}

function connectedSocket() {
    return activeSocket && activeSocket.ws?.isOpen !== false ? activeSocket : null
}

function armTimer() {
    if (timer) clearTimeout(timer)
    timer = null
    if (!connectedSocket() || draining || !tasks.length) return

    const next = tasks.reduce((earliest, task) => task.dueAt < earliest.dueAt ? task : earliest)
    const delay = Math.max(0, Math.min(next.dueAt - Date.now(), 2_147_000_000))
    timer = setTimeout(() => {
        timer = null
        void runDueTasks()
    }, delay)
}

function removeTask(id) {
    const index = tasks.findIndex(task => task.id === id)
    if (index < 0) return false
    const [task] = tasks.splice(index, 1)
    try {
        persist()
    } catch (error) {
        tasks.splice(index, 0, task)
        throw error
    }
    if (task.media) deleteMedia(id)
    return true
}

async function notifyFailure(socket, task) {
    try {
        await socket.sendMessage(task.createdBy, {
            text: `⚠️ Scheduled ${task.type === 'reminder' ? 'reminder' : 'channel post'} ${task.id} could not be sent after ${RETRY_LIMIT} attempts. You can schedule it again.`
        })
    } catch {}
}

async function runDueTasks() {
    if (draining || !connectedSocket()) return
    draining = true

    try {
        while (connectedSocket()) {
            const task = tasks
                .filter(item => item.dueAt <= Date.now())
                .sort((left, right) => left.dueAt - right.dueAt)[0]
            if (!task) break

            const socket = connectedSocket()
            try {
                let content
                if (task.type === 'reminder') {
                    content = { text: `⏰ Reminder\n\n${task.message}` }
                } else if (task.media) {
                    const mediaBuffer = await fs.promises.readFile(mediaPath(task.id))
                    if (task.media.type === 'image') {
                        content = { image: mediaBuffer, mimetype: task.media.mimetype }
                        if (task.message) content.caption = task.message
                    } else if (task.media.type === 'video') {
                        content = { video: mediaBuffer, mimetype: task.media.mimetype }
                        if (task.message) content.caption = task.message
                    } else {
                        content = {
                            audio: mediaBuffer,
                            mimetype: 'audio/ogg; codecs=opus',
                            ptt: true
                        }
                    }
                } else {
                    content = { text: task.message }
                }
                await socket.sendMessage(task.target, content)
                removeTask(task.id)
            } catch (error) {
                task.attempts = (Number(task.attempts) || 0) + 1
                if (task.attempts >= RETRY_LIMIT) {
                    removeTask(task.id)
                    console.error(`[SCHEDULER] Giving up on task ${task.id} after ${RETRY_LIMIT} attempts:`, error?.message || error)
                    await notifyFailure(socket, task)
                } else {
                    task.dueAt = Date.now() + RETRY_DELAY_MS
                    persist()
                    console.error(`[SCHEDULER] Task ${task.id} failed; retry ${task.attempts}/${RETRY_LIMIT} in ${RETRY_DELAY_MS / 1000}s:`, error?.message || error)
                    break
                }
            }
        }
    } finally {
        draining = false
        armTimer()
    }
}

export function resumeScheduledTasks(socket) {
    activeSocket = socket
    void runDueTasks()
    armTimer()
}

let addTaskQueue = Promise.resolve()

export function addScheduledTask(options) {
    const taskPromise = addTaskQueue.then(() => addScheduledTaskInternal(options))
    addTaskQueue = taskPromise.catch(() => {})
    return taskPromise
}

async function addScheduledTaskInternal({ type, createdBy, target, message = '', dueAt, media }) {
    if (!['reminder', 'channel-post'].includes(type)) throw new Error('Unsupported scheduled task type.')
    if (typeof createdBy !== 'string' || !createdBy) throw new Error('Could not determine who created this task.')
    if (typeof target !== 'string' || !target) throw new Error('Could not determine where this task should be sent.')
    if (typeof message !== 'string' || (!message.trim() && !media)) throw new Error('Add post text or attach media.')
    if (message.trim().length > 4000) throw new Error('Scheduled messages are limited to 4,000 characters.')
    if (media) {
        if (!['image', 'video', 'audio'].includes(media.type)) throw new Error('Scheduled media must be an image, video, or audio file.')
        if (!Buffer.isBuffer(media.buffer) || !media.buffer.length) throw new Error('The media attachment could not be read.')
        if (media.buffer.length > MEDIA_FILE_LIMIT) throw new Error(`Scheduled media is limited to ${MEDIA_FILE_LIMIT / 1024 / 1024} MB per post.`)
        if (storedMediaBytes() + media.buffer.length > MEDIA_STORAGE_LIMIT) throw new Error('Scheduled media storage is full. Cancel older media posts first.')
    }
    if (!Number.isFinite(dueAt) || dueAt <= Date.now()) throw new Error('Choose a future time.')
    if (tasks.length >= TASK_LIMIT) throw new Error(`The scheduler is full (${TASK_LIMIT} pending tasks).`)

    const ownerCount = tasks.filter(task => task.createdBy === createdBy && task.type === type).length
    if (ownerCount >= (type === 'reminder' ? 50 : 20)) {
        throw new Error(`You already have the maximum number of pending ${type === 'reminder' ? 'reminders' : 'channel posts'}.`)
    }

    let id
    do {
        id = randomBytes(3).toString('hex').toUpperCase()
    } while (tasks.some(task => task.id === id))

    const task = {
        id,
        type,
        createdBy,
        target,
        message: message.trim(),
        ...(media ? { media: { type: media.type, mimetype: media.mimetype || '' } } : {}),
        dueAt,
        createdAt: Date.now(),
        attempts: 0
    }
    if (media) {
        await fs.promises.mkdir(MEDIA_DIRECTORY, { recursive: true })
        await fs.promises.writeFile(mediaPath(id), media.buffer, { flag: 'wx' })
    }
    tasks.push(task)
    try {
        persist()
    } catch (error) {
        tasks.pop()
        if (media) deleteMedia(id)
        throw error
    }
    armTimer()
    return task
}

export function listScheduledTasks({ type, createdBy }) {
    return tasks
        .filter(task => task.type === type && task.createdBy === createdBy)
        .sort((left, right) => left.dueAt - right.dueAt)
        .map(({ id, target, message, dueAt, media }) => ({ id, target, message, dueAt, mediaType: media?.type || null }))
}

export function cancelScheduledTask({ id, type, createdBy }) {
    const task = tasks.find(item =>
        item.id.toLowerCase() === String(id || '').toLowerCase() &&
        item.type === type &&
        item.createdBy === createdBy
    )
    if (!task) return false
    removeTask(task.id)
    armTimer()
    return true
}
