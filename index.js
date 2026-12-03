import readline from 'readline'
import fs from 'fs'
import path from 'path'
import http from 'http'
import { spawn } from 'child_process'
import pino from 'pino'
import chalk from 'chalk'
import { fileURLToPath, pathToFileURL } from 'url'
import { useMultiFileAuthState, makeCacheableSignalKeyStore, BufferJSON, DisconnectReason, Browsers, fetchLatestBaileysVersion } from '@whiskeysockets/baileys'
import { smsg, makeWASocket, bind, sendNotification, getGroupMetadata } from './lib/myfunc.js'
import { suppressSignalLogs } from './lib/filter.js'
import './config.js'

suppressSignalLogs()

const SESSION_API_URL = process.env.SESSION_API_URL || 'https://session.eliteprotech.site/api/session/retrieve'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const pluginDir = path.join(__dirname, 'plugins')
const eventDir = path.join(__dirname, 'lib', 'events')

const settingsPath = path.join(__dirname, 'database', 'settings.json')
export const NEWSLETTER_IDS = ['120363287352245413@newsletter']
const environmentSettings = global.settingsDefaults || {}
const chatbotModes = new Set(['off', 'dm', 'group', 'all', 'mention'])
const defaultSettings = {
    prefix: '.',
    mode: 'self',
    chatbotMode: environmentSettings.chatbotMode || 'off',
    autoViewStatus: environmentSettings.autoViewStatus ?? false,
    autoLikeStatus: environmentSettings.autoLikeStatus ?? false,
    autoLikeStatusEmojis: environmentSettings.autoLikeStatusEmojis || ['💚'],
    autoReact: environmentSettings.autoReact ?? false,
    autoReactEmojis: environmentSettings.autoReactEmojis || ['💚'],
    antiDelete: false,
    antiDeleteMode: 'dm',
    autoRead: environmentSettings.autoRead ?? false,
    autoRecording: environmentSettings.autoRecording ?? false,
    autoTyping: environmentSettings.autoTyping ?? false,
    autoRecordType: environmentSettings.autoRecordType ?? false
}
try {
    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
    global.prefix = typeof saved.prefix === 'string' ? saved.prefix : defaultSettings.prefix
    global.botMode = saved.mode === 'public' ? 'public' : defaultSettings.mode
    global.chatbotMode = chatbotModes.has(saved.chatbotMode)
        ? saved.chatbotMode
        : typeof saved.chatbotEnabled === 'boolean'
            ? (saved.chatbotEnabled ? 'all' : 'off')
            : defaultSettings.chatbotMode
    global.autoViewStatus = typeof saved.autoViewStatus === 'boolean' ? saved.autoViewStatus : defaultSettings.autoViewStatus
    global.autoLikeStatus = typeof saved.autoLikeStatus === 'boolean' ? saved.autoLikeStatus : defaultSettings.autoLikeStatus
    global.autoLikeStatusEmojis = Array.isArray(saved.autoLikeStatusEmojis) && saved.autoLikeStatusEmojis.length
        ? saved.autoLikeStatusEmojis.map(String).filter(Boolean)
        : defaultSettings.autoLikeStatusEmojis
    global.autoReact = typeof saved.autoReact === 'boolean' ? saved.autoReact : defaultSettings.autoReact
    global.autoReactEmojis = Array.isArray(saved.autoReactEmojis) && saved.autoReactEmojis.length
        ? saved.autoReactEmojis.map(String).filter(Boolean)
        : defaultSettings.autoReactEmojis
    global.antiDelete = saved.antiDelete === true
    global.antiDeleteMode = saved.antiDeleteMode === 'chat' ? 'chat' : 'dm'
    global.autoRead = typeof saved.autoRead === 'boolean' ? saved.autoRead : defaultSettings.autoRead
    global.autoRecording = typeof saved.autoRecording === 'boolean' ? saved.autoRecording : defaultSettings.autoRecording
    global.autoTyping = typeof saved.autoTyping === 'boolean' ? saved.autoTyping : defaultSettings.autoTyping
    global.autoRecordType = typeof saved.autoRecordType === 'boolean' ? saved.autoRecordType : defaultSettings.autoRecordType
} catch {
    Object.assign(global, {
        prefix: defaultSettings.prefix,
        botMode: defaultSettings.mode,
        chatbotMode: defaultSettings.chatbotMode,
        autoViewStatus: defaultSettings.autoViewStatus,
        autoLikeStatus: defaultSettings.autoLikeStatus,
        autoLikeStatusEmojis: defaultSettings.autoLikeStatusEmojis,
        autoReact: defaultSettings.autoReact,
        autoReactEmojis: defaultSettings.autoReactEmojis,
        antiDelete: defaultSettings.antiDelete,
        antiDeleteMode: defaultSettings.antiDeleteMode,
        autoRead: defaultSettings.autoRead,
        autoRecording: defaultSettings.autoRecording,
        autoTyping: defaultSettings.autoTyping,
        autoRecordType: defaultSettings.autoRecordType
    })
}

export const plugins = new Map()
export const eventHandlers = new Map()

const pluginCache = new Map()
const eventCache = new Map()
const watchers = new Map()
const pendingReloads = new Map()
let pluginStartupComplete = false
let eventStartupComplete = false

const followedNewslettersRuntime = new Set()

async function followConfiguredNewsletters(EliteProTech) {
    if (!NEWSLETTER_IDS.length || typeof EliteProTech.newsletterFollow !== 'function') return

    for (const jid of NEWSLETTER_IDS) {
        if (!jid?.endsWith('@newsletter') || followedNewslettersRuntime.has(jid)) continue
        try {
            await EliteProTech.newsletterFollow(jid)
            followedNewslettersRuntime.add(jid)
        } catch {}
    }
}

function parseSessionData(raw) {
    const trimmed = raw.trim()
    if (trimmed.startsWith('{')) {
        return JSON.parse(trimmed, BufferJSON.reviver)
    }
    return JSON.parse(Buffer.from(trimmed, 'base64').toString('utf-8'), BufferJSON.reviver)
}

async function loadSessionData(raw) {
    const trimmed = String(raw || '').trim()
    if (trimmed.startsWith('{')) {
        return parseSessionData(trimmed)
    }

    const sessionId = trimmed.startsWith('SESSION_ID=') ? trimmed.slice('SESSION_ID='.length).trim() : trimmed
    const response = await fetch(SESSION_API_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
        signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) {
        throw new Error(`Session API returned HTTP ${response.status}.`)
    }
    return JSON.parse(await response.text(), BufferJSON.reviver)
}

function getPluginFiles(dir) {
    let files = []
    if (!fs.existsSync(dir)) return files
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name)
        if (item.isDirectory()) files.push(...getPluginFiles(full))
        else if (item.isFile() && item.name.endsWith('.js')) files.push(full)
    }
    return files
}

async function loadPlugin(file) {
    try {
        const module = await import(`${pathToFileURL(file).href}?update=${Date.now()}`)
        const handler = module.default
        if (!handler) return
        const wasLoaded = pluginCache.has(file)
        if (wasLoaded) {
            for (const key of pluginCache.get(file)) plugins.delete(key)
        }
        const relative = path.relative(pluginDir, file)
        const parts = relative.split(path.sep)
        handler.category = parts.length > 1
            ? parts[0].replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
            : 'Other'
        const keys = []
        if (handler.command && !(handler.command instanceof RegExp)) {
            const commands = Array.isArray(handler.command) ? handler.command : [handler.command]
            for (const cmd of commands) {
                const key = String(cmd).toLowerCase()
                plugins.set(key, handler)
                keys.push(key)
            }
        }
        if (handler.customPrefix) {
            const key = Symbol(file)
            plugins.set(key, handler)
            keys.push(key)
        }
        pluginCache.set(file, keys)
        if (pluginStartupComplete) {
            console.log(`[PLUGIN] ${wasLoaded ? 'Updated' : 'Added'} ${path.relative(pluginDir, file)}`)
        }
    } catch (e) {
        console.error(`[PLUGIN] Failed ${file}`)
        console.error(e)
    }
}

async function unloadPlugin(file) {
    if (!pluginCache.has(file)) return
    for (const key of pluginCache.get(file)) plugins.delete(key)
    pluginCache.delete(file)
    console.log(`[PLUGIN] Unloaded ${path.relative(pluginDir, file)}`)
}

export async function initPlugins() {
    const files = getPluginFiles(pluginDir)
    for (const file of files) {
        await loadPlugin(file)
    }
    watch(pluginDir, loadPlugin, unloadPlugin)
    console.log(chalk.green(`[PLUGIN] Loaded ${pluginCache.size} plugin(s)`))
    pluginStartupComplete = true
}

export async function reloadPlugins() {
    const files = new Set(getPluginFiles(pluginDir))
    for (const file of [...pluginCache.keys()]) {
        if (!files.has(file)) await unloadPlugin(file)
    }
    for (const file of files) {
        await loadPlugin(file)
    }
}

async function loadEventFile(file) {
    try {
        const module = await import(`${pathToFileURL(file).href}?update=${Date.now()}`)
        const handler = module.default
        if (!handler || !handler.on) return
        const wasLoaded = eventCache.has(file)
        eventHandlers.set(file, handler)
        eventCache.set(file, true)
        if (eventStartupComplete) {
            console.log(`[EVENT] ${wasLoaded ? 'Updated' : 'Added'} ${path.relative(eventDir, file)}`)
        }
    } catch (e) {
        console.error(`[EVENT] Failed ${file}`)
        console.error(e)
    }
}

async function unloadEventFile(file) {
    if (!eventCache.has(file)) return
    eventHandlers.delete(file)
    eventCache.delete(file)
    console.log(`[EVENT] Unloaded ${path.relative(eventDir, file)}`)
}

export async function initEvents() {
    const files = getPluginFiles(eventDir)
    for (const file of files) {
        await loadEventFile(file)
    }
    watch(eventDir, loadEventFile, unloadEventFile)
    console.log(chalk.green(`[EVENT] Loaded ${eventCache.size} event(s)`))
    eventStartupComplete = true
}

export async function reloadEvents() {
    const files = new Set(getPluginFiles(eventDir))
    for (const file of [...eventCache.keys()]) {
        if (!files.has(file)) await unloadEventFile(file)
    }
    for (const file of files) {
        await loadEventFile(file)
    }
}

const wiredEventNames = new Set()

function handlerEventNames(handler) {
    if (!handler.on) return []
    return Array.isArray(handler.on) ? handler.on : [handler.on]
}

export function wireEventDispatchers(EliteProTech) {
    wiredEventNames.clear()
    const names = new Set([...eventHandlers.values()].flatMap(handlerEventNames))
    for (const name of names) {
        if (wiredEventNames.has(name)) continue
        wiredEventNames.add(name)
        EliteProTech.ev.on(name, async (data) => {
            if (name === 'messages.upsert') {
                const messages = (data.messages || []).filter(acceptMessage)
                if (!messages.length) return
                data = { ...data, messages }
            }
            for (const handler of eventHandlers.values()) {
                if (!handlerEventNames(handler).includes(name)) continue
                try {
                    await handler(EliteProTech, data)
                } catch (e) {
                    console.error(`[EVENT] Error in handler for ${name}:`, e)
                }
            }
        })
    }
}

function watch(dir, loadFn, unloadFn) {
    if (watchers.has(dir)) return
    watchers.set(dir, fs.watch(dir, (_, filename) => {
        if (!filename) return
        const file = path.join(dir, filename)
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
            watch(file, loadFn, unloadFn)
            return
        }
        if (!filename.endsWith('.js')) return
        if (pendingReloads.has(file)) clearTimeout(pendingReloads.get(file))
        pendingReloads.set(file, setTimeout(async () => {
            pendingReloads.delete(file)
            if (fs.existsSync(file)) await loadFn(file)
            else await unloadFn(file)
        }, 200))
    }))
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        if (item.isDirectory()) watch(path.join(dir, item.name), loadFn, unloadFn)
    }
}

function extractCommandFromMessage(m) {
    let body = ''
    let isButtonResponse = false
    try {
        if (typeof m.text === 'string' && m.text) body = m.text
        if (m.message && !body) {
            if (m.message.conversation) body = m.message.conversation
            else if (m.message.extendedTextMessage?.text) body = m.message.extendedTextMessage.text
            else if (m.message.imageMessage?.caption) body = m.message.imageMessage.caption
            else if (m.message.videoMessage?.caption) body = m.message.videoMessage.caption
            else if (m.message.documentMessage?.caption) body = m.message.documentMessage.caption
            else if (m.message.interactiveResponseMessage) {
                const inter = m.message.interactiveResponseMessage
                if (inter.nativeFlowResponseMessage) {
                    const flow = inter.nativeFlowResponseMessage
                    if (flow.paramsJson) {
                        try {
                            const params = JSON.parse(flow.paramsJson)
                            body = params.id || params.buttonId || params.rowId || params.index || ''
                        } catch { body = flow.name || '' }
                    } else body = flow.name || ''
                    isButtonResponse = true
                } else if (inter.buttonReply) {
                    body = inter.buttonReply.selectedButtonId || ''
                    isButtonResponse = true
                } else if (inter.singleSelectReply) {
                    body = inter.singleSelectReply.selectedRowId || ''
                    isButtonResponse = true
                }
            } else if (m.message.templateButtonReplyMessage) {
                body = m.message.templateButtonReplyMessage.selectedId || ''
                isButtonResponse = true
            } else if (m.message.buttonsResponseMessage) {
                body = m.message.buttonsResponseMessage.selectedButtonId || ''
                isButtonResponse = true
            } else if (m.message?.stickerMessage) {
                body = '__MENU_STICKER__'
            }
        }
    } catch (error) {
        console.error('Error parsing message:', error)
    }
    return { body, isButtonResponse }
}

export default async function handleMessage(EliteProTech, m) {
    try {
        const { body, isButtonResponse } = extractCommandFromMessage(m)
        if (!body) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'empty-command-body' })}`)
            return
        }
        m.text = body
        m.isButtonResponse = isButtonResponse

        if (global.botMode === 'self' && !m.isOwner && !m.fromMe) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'self-mode-non-owner' })}`)
            return
        }

        const notifReply = async (text, title) => {
            await sendNotification(EliteProTech, m, title, text)
        }
        const logCommandUsage = (command, extra = '') => {
            const from = m.isGroup ? `group ${m.chat}` : (m.isNewsletter ? `channel ${m.chat}` : 'DM')
            const usedPrefix = global.prefix
            console.log(
                chalk.cyan('CMD ') +
                chalk.yellow(`${usedPrefix}${command}`) +
                chalk.white(` from `) +
                chalk.green(m.sender) +
                chalk.white(` (${from})`) +
                (extra ? chalk.magenta(` ${extra}`) : '')
            )
        }

        const checkAccess = handler => {
            const permissions = [
                ['group', m.isGroup, global.botMessage.group],
                ['private', m.isDM, global.botMessage.private],
                ['admin', m.isAdmin || (handler.ownerBypassAdmin && m.isOwner), global.botMessage.admin],
                ['isBotAdmin', m.isBotAdmin, global.botMessage.isBotAdmin],
                ['owner', m.isOwner, global.botMessage.owner]
            ]
            for (const [key, allowed, message] of permissions) {
                if (handler[key] && !allowed) {
                    if (!handler.silentDeny) notifReply(message)
                    return true
                }
            }
            return false
        }

        if (isButtonResponse) {
            let bodyText = body
            if (bodyText.startsWith(global.prefix)) {
                bodyText = bodyText.slice(global.prefix.length)
            }

            const args = bodyText.trim().split(/\s+/)
            const command = args.shift().toLowerCase()

            const handler = plugins.get(command)
            if (!handler) {
                if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'unknown-button-command', command })}`)
                return
            }

            const denied = checkAccess(handler)
            if (denied) {
                if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] denied ${JSON.stringify({ id: String(m?.id || '').slice(-8), command, button: true })}`)
                return
            }

            logCommandUsage(command, '(button)')
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] handler-start ${JSON.stringify({ id: String(m?.id || '').slice(-8), command, button: true })}`)
            return await handler(m, {
                EliteProTech,
                args,
                text: args.join(' '),
                command,
                prefix: '',
                notifReply
            })
        }

        for (const handler of plugins.values()) {
            if (!handler.customPrefix) continue
            if (!handler.customPrefix.test(m.text)) continue
            const denied = checkAccess(handler)
            if (denied) {
                if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] denied ${JSON.stringify({ id: String(m?.id || '').slice(-8), customPrefix: handler.customPrefix.toString() })}`)
                return
            }
            const text = m.text.replace(handler.customPrefix, '').trim()
            logCommandUsage(handler.customPrefix.toString(), '(custom prefix)')
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] handler-start ${JSON.stringify({ id: String(m?.id || '').slice(-8), customPrefix: handler.customPrefix.toString() })}`)
            return await handler(m, {
                EliteProTech,
                args: text ? text.split(/\s+/) : [],
                text,
                command: '',
                prefix: '',
                notifReply
            })
        }

        const prefix = global.prefix
        if (prefix && !m.text.startsWith(prefix)) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'prefix-mismatch', expectedPrefix: prefix })}`)
            return
        }
        const body2 = m.text.slice(prefix.length).trim()
        if (!body2) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'empty-after-prefix' })}`)
            return
        }
        const args = body2.split(/\s+/)
        const command = args.shift().toLowerCase()
        const handler = plugins.get(command)
        if (!handler) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] ignored ${JSON.stringify({ id: String(m?.id || '').slice(-8), reason: 'unknown-command', command })}`)
            return
        }
        const denied = checkAccess(handler)
        if (denied) {
            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] denied ${JSON.stringify({ id: String(m?.id || '').slice(-8), command })}`)
            return
        }
        logCommandUsage(command)
        if (DIAGNOSTIC_LOGS) console.info(`[DIAG:COMMAND] handler-start ${JSON.stringify({ id: String(m?.id || '').slice(-8), command })}`)
        await handler(m, {
            EliteProTech,
            args,
            text: args.join(' '),
            command,
            prefix,
            notifReply
        })
    } catch (e) {
        console.error(`[DIAG:COMMAND] handler-error id=${String(m?.id || '').slice(-8) || 'none'}`, e)
    }
}

let rl = null

const question = text => {
    if (!rl) {
        rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        })
    }
    return new Promise(resolve => rl.question(text, resolve))
}

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

let EliteProTech
let reconnectTimer = null
let reconnectStabilityTimer = null
const RECONNECT_STABLE_MS = 60_000
let pluginsLoaded = false
let eventsLoaded = false
let isConnecting = false
let connectionAnnounced = false
let logoutDetected = false
const BOT_START_TIME = Math.floor(Date.now() / 1000)
const gateResults = new WeakMap()
let reconnectAttempts = 0
const processedMessageKeys = new Map()
const MESSAGE_DEDUP_TTL = 5 * 60 * 1000
const MESSAGE_DEDUP_LIMIT = 10_000
const DIAGNOSTIC_LOGS = true
const DIAGNOSTIC_LOG_MESSAGE_TEXT = process.env.DIAGNOSTIC_LOG_MESSAGE_TEXT === 'true'
const MEMORY_DIAGNOSTIC_INTERVAL = 5 * 60 * 1000
const isWorker = process.argv.includes('--child')
let supervisorWorker = null
let supervisorStopping = false

function diagnosticChatKind(jid) {
    if (!jid) return 'unknown'
    if (jid === 'status@broadcast') return 'status'
    if (jid.endsWith('@g.us')) return 'group'
    if (jid.endsWith('@newsletter')) return 'newsletter'
    if (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) return 'dm'
    return 'other'
}

function diagnosticMessage(raw) {
    const key = raw?.key || {}
    const id = String(key.id || '')
    return {
        id: id ? id.slice(-8) : 'none',
        chat: diagnosticChatKind(key.remoteJid || key.remoteJidAlt),
        fromMe: Boolean(key.fromMe),
        type: Object.keys(raw?.message || {})[0] || 'none',
        timestamp: Number(raw?.messageTimestamp?.toNumber?.() ?? raw?.messageTimestamp) || 0
    }
}

function diagnosticText(message) {
    if (!DIAGNOSTIC_LOG_MESSAGE_TEXT) return undefined
    const content = message?.message || message?.msg || {}
    const text = message?.text ||
        content.conversation ||
        content.extendedTextMessage?.text ||
        content.imageMessage?.caption ||
        content.videoMessage?.caption ||
        content.documentMessage?.caption ||
        content.buttonsResponseMessage?.selectedButtonId ||
        content.templateButtonReplyMessage?.selectedId ||
        content.listResponseMessage?.singleSelectReply?.selectedRowId || ''
    const normalized = String(text).replace(/\s+/g, ' ').trim()
    return normalized ? normalized.slice(0, 180) : undefined
}

function logMemoryDiagnostic(reason) {
    if (!DIAGNOSTIC_LOGS) return
    const memory = process.memoryUsage()
    const toMb = value => Math.round(value / 1024 / 1024)
    console.info(`[DIAG:MEMORY] ${JSON.stringify({
        reason,
        rssMb: toMb(memory.rss),
        heapUsedMb: toMb(memory.heapUsed),
        heapTotalMb: toMb(memory.heapTotal),
        externalMb: toMb(memory.external),
        arrayBuffersMb: toMb(memory.arrayBuffers),
        uptimeMin: Math.round(process.uptime() / 60)
    })}`)
}

function collectAckDiagnostics(value, results = [], depth = 0) {
    if (!value || typeof value !== 'object' || depth > 6) return results
    if (value.tag === 'ack') {
        results.push({
            class: value.attrs?.class,
            type: value.attrs?.type,
            id: value.attrs?.id ? String(value.attrs.id).slice(-8) : undefined
        })
    }
    if (Array.isArray(value.content)) {
        for (const child of value.content) collectAckDiagnostics(child, results, depth + 1)
    }
    return results
}

const memoryDiagnosticTimer = setInterval(() => logMemoryDiagnostic('periodic'), MEMORY_DIAGNOSTIC_INTERVAL)
memoryDiagnosticTimer.unref?.()

async function loadRuntime() {
    if (!pluginsLoaded) {
        await initPlugins()
        pluginsLoaded = true
    }
    if (!eventsLoaded) {
        await initEvents()
        eventsLoaded = true
    }
}

function isDuplicateMessage(message) {
    const key = message?.key
    if (!key?.id) return false

    const cacheKey = [
        key.remoteJidAlt || key.remoteJid || '',
        key.participantAlt || key.participant || '',
        key.fromMe ? 'from-me' : 'from-user',
        key.id
    ].join(':')
    const now = Date.now()
    const seenAt = processedMessageKeys.get(cacheKey)
    if (seenAt && now - seenAt < MESSAGE_DEDUP_TTL) return true

    processedMessageKeys.set(cacheKey, now)
    while (processedMessageKeys.size > MESSAGE_DEDUP_LIMIT) {
        processedMessageKeys.delete(processedMessageKeys.keys().next().value)
    }

    for (const [storedKey, storedAt] of processedMessageKeys) {
        if (now - storedAt < MESSAGE_DEDUP_TTL) break
        processedMessageKeys.delete(storedKey)
    }
    return false
}

function isLikelyFreshMessage(raw) {
    if (raw?.key?.remoteJid === 'status@broadcast') return true
    const stamp = raw?.messageTimestamp
    const timestamp = Number(stamp?.toNumber?.() ?? stamp) || 0
    return !timestamp || timestamp >= BOT_START_TIME
}

function acceptMessage(raw) {
    if (gateResults.has(raw)) return gateResults.get(raw)
    const stamp = raw?.messageTimestamp
    const timestamp = Number(stamp?.toNumber?.() ?? stamp) || 0
    const isStatus = raw?.key?.remoteJid === 'status@broadcast'
    const stale = !isStatus && Boolean(timestamp && timestamp < BOT_START_TIME)
    const duplicate = !stale && isDuplicateMessage(raw)
    const accepted = !stale && !duplicate
    if (!accepted && DIAGNOSTIC_LOGS) {
        console.info(`[DIAG:MESSAGE] filtered reason=${stale ? 'older-than-process-start' : 'duplicate'} ${JSON.stringify(diagnosticMessage(raw))}`)
    }
    gateResults.set(raw, accepted)
    return accepted
}

const getStatusCode = lastDisconnect => {
    try {
        const error = lastDisconnect?.error
        if (!error) return 0
        const statusCode = error.output?.statusCode ??
            error.statusCode ??
            error.data?.statusCode ??
            error.data?.output?.statusCode ??
            error.cause?.output?.statusCode ??
            error.cause?.statusCode ??
            error.cause?.data?.statusCode
        return Number(statusCode) || 0
    } catch {
        return 0
    }
}

function closeSocket(socket) {
    if (!socket) return
    try {
        socket.ev?.removeAllListeners()
    } catch {}
    try {
        socket.ws?.close?.()
    } catch {}
}

function disableReconnectForLogout(message = 'Device logged out. Delete the session folder, then pair the bot again.') {
    if (logoutDetected) return
    logoutDetected = true
    if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
    }
    if (reconnectStabilityTimer) {
        clearTimeout(reconnectStabilityTimer)
        reconnectStabilityTimer = null
    }
    closeSocket(EliteProTech)
    EliteProTech = null
    isConnecting = false
    console.log(chalk.redBright(`[CONNECTION] ${message}`))
}

function getReconnectDelay(statusCode, errorMessage = '') {
    if (statusCode === DisconnectReason.restartRequired) return 1000

    let base

    if (statusCode === DisconnectReason.connectionClosed) {
        base = 5000
    } else if (statusCode === DisconnectReason.unavailableService) {
        base = 15000
    } else if (statusCode === DisconnectReason.badSession) {
        base = 30000
    } else if (
        statusCode === DisconnectReason.connectionLost ||
        statusCode === DisconnectReason.timedOut ||
        statusCode === 0
    ) {
        base = 8000
    } else {
        base = errorMessage.includes('Stream Errored') ? 15000 : 5000
    }

    const delay = Math.min(base * 2 ** Math.min(reconnectAttempts, 4), 120000)
    reconnectAttempts += 1
    return delay
}

function restartBot(delay = 5000) {
    if (logoutDetected || reconnectTimer) return

    reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        if (logoutDetected || isConnecting) return
        void start()
    }, delay)
}

async function start() {
    if (logoutDetected) return
    if (isConnecting) return
    isConnecting = true

    try {
        await loadRuntime()

        if (EliteProTech) {
            const previousSocket = EliteProTech
            EliteProTech = null
            closeSocket(previousSocket)
        }

        const sessionPath = path.join(__dirname, 'session')
        const credsPath = path.join(sessionPath, 'creds.json')
        let sessionBundle = null
        if ((!fs.existsSync(credsPath) || fs.statSync(credsPath).size === 0) && global.session) {
            try {
                const sessionData = await loadSessionData(global.session)
                const sessionCreds = sessionData?.creds || sessionData
                if (!sessionCreds || typeof sessionCreds !== 'object' || Array.isArray(sessionCreds)) {
                    throw new Error('SESSION_ID does not contain valid credentials.')
                }
                if (sessionData?.creds && sessionData?.keys) sessionBundle = sessionData
                fs.mkdirSync(path.dirname(credsPath), { recursive: true })
                fs.writeFileSync(credsPath, JSON.stringify(sessionCreds, BufferJSON.replacer, 2))
                console.log(chalk.greenBright('Credentials restored from SESSION_ID'))
            } catch (err) {
                console.error(chalk.redBright('Could not restore credentials from SESSION_ID:'), err?.message || err)
                throw new Error('SESSION_ID restore failed; check the session API and stored credentials.')
            }
        }

        const { state, saveCreds } = await useMultiFileAuthState(sessionPath)
        if (sessionBundle?.keys) {
            await state.keys.set(sessionBundle.keys)
            console.log(chalk.greenBright('Signal keys restored from SESSION_ID'))
        }
        let version
        try {
            const latest = await fetchLatestBaileysVersion()
            version = latest.version
        } catch (error) {
        }

        const logger = pino({ level: 'silent' })
        const socket = EliteProTech = makeWASocket({
            auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
            browser: state.creds.registered ? Browsers.android('15') : Browsers.ubuntu('Chrome'),
            logger,
            ...(version ? { version } : {}),
            printQRInTerminal: false,
            markOnlineOnConnect: false,
            syncFullHistory: false,
            cachedGroupMetadata: async (jid) => getGroupMetadata(EliteProTech, jid),
            getMessage: async (key) => socket.getStoredMessage?.(key),
        })
        if (typeof socket.ws?.on === 'function' && typeof socket.ws?.emit === 'function') {
            if (typeof socket.sendMessageAck === 'function') {
                const sendMessageAck = socket.sendMessageAck.bind(socket)
                socket.sendMessageAck = async node => {
                    try {
                        const result = await sendMessageAck(node)
                        if (DIAGNOSTIC_LOGS && node?.tag === 'status') {
                            console.info(`[DIAG:ACK] sent class=status id=${String(node.attrs?.id || '').slice(-8) || 'none'} type=${node.attrs?.type || 'none'} offline=${Boolean(node.attrs?.offline)}`)
                        }
                        return result
                    } catch (error) {
                        if (node?.tag === 'status') {
                            console.error(`[DIAG:ACK] failed class=status id=${String(node.attrs?.id || '').slice(-8) || 'none'} type=${node.attrs?.type || 'none'} reason=${error?.message || error}`)
                        }
                        throw error
                    }
                }
            }

            socket.ws.on('CB:status', node => {
                const isStatusBroadcast = node?.attrs?.from === 'status@broadcast'
                const diagnostic = {
                    id: String(node?.attrs?.id || '').slice(-8) || 'none',
                    from: diagnosticChatKind(node?.attrs?.from),
                    type: node?.attrs?.type || 'none',
                    offline: Boolean(node?.attrs?.offline),
                    autoView: Boolean(global.autoViewStatus),
                    autoLike: Boolean(global.autoLikeStatus)
                }
                if (DIAGNOSTIC_LOGS) console.info(`[DIAG:STATUS] received ${JSON.stringify(diagnostic)}`)
                if (isStatusBroadcast && (global.autoViewStatus || global.autoLikeStatus)) {
                    if (DIAGNOSTIC_LOGS) console.info(`[DIAG:STATUS] routing-to-baileys-message-handler id=${diagnostic.id}`)
                    socket.ws.emit('CB:message', node)
                    return
                }

                if (typeof socket.sendMessageAck !== 'function') {
                    console.error('[STATUS] Baileys cannot acknowledge a top-level status stanza.')
                    return
                }

                if (DIAGNOSTIC_LOGS) console.info(`[DIAG:STATUS] acknowledge-only id=${diagnostic.id}`)
                void socket.sendMessageAck(node).catch(error => {
                    console.error('[STATUS] Top-level status acknowledgement failed:', error?.message || error)
                })
            })
        } else {
            console.warn('[STATUS] Baileys raw status event bridge is unavailable.')
        }
        let socketOpened = false

        bind(socket)

        if (!state.creds.registered) {
            console.log('Enter your number, for example: 234xxxxxxxxxx')
            const number = (await question('Sending Code to: ')).replace(/\D/g, '')
            if (!number || number.length < 7) {
                rl?.close()
                rl = null
                throw new Error('Enter a valid phone number with country code.')
            }
            try {
                let code
                let error
                for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                        await delay(attempt ? 2500 : 1500)
                        code = await EliteProTech.requestPairingCode(number)
                        if (code) break
                    } catch (requestError) {
                        error = requestError
                    }
                }
                if (!code) throw error || new Error('WhatsApp did not return a pairing code. Try again.')
                console.log(`PAIRING CODE: ${code}`)
            } catch (err) {
                console.error('Failed to send pairing code:', err.message)
                process.exit(1)
            } finally {
                rl?.close()
                rl = null
            }
        }

        socket.ev.on('creds.update', async update => {
            if (socket !== EliteProTech) return
            try {
                const temp = `${credsPath}.tmp`
                fs.writeFileSync(temp, JSON.stringify(state.creds, BufferJSON.replacer))
                fs.renameSync(temp, credsPath)
            } catch {
                await saveCreds(update)
            }
            if (update?.registered === false) disableReconnectForLogout()
        })

        socket.ev.on('messages.upsert', async ({ messages, type }) => {
            if (socket !== EliteProTech) return
            if (!messages?.length) return
            if (DIAGNOSTIC_LOGS) {
                console.info(`[DIAG:MESSAGE] upsert type=${type || 'unknown'} count=${messages.length} wsOpen=${socket.ws?.isOpen !== false}`)
                for (const raw of messages.slice(0, 5)) {
                    const snapshot = diagnosticMessage(raw)
                    const text = diagnosticText(raw)
                    console.info(`[DIAG:MESSAGE] received ${JSON.stringify(text ? { ...snapshot, textPreview: text } : snapshot)}`)
                }
                if (messages.length > 5) console.info(`[DIAG:MESSAGE] omitted=${messages.length - 5}`)
            }
            for (const raw of messages) {
                socket.rememberMessage(raw)
            }

            for (const raw of messages) {
                if (!isLikelyFreshMessage(raw)) {
                    if (DIAGNOSTIC_LOGS) console.info(`[DIAG:MESSAGE] filtered reason=older-than-process-start upsertType=${type || 'unknown'} ${JSON.stringify(diagnosticMessage(raw))}`)
                    continue
                }
                if (!acceptMessage(raw)) continue
                setImmediate(async () => {
                    try {
                        let m = raw
                        if (!m?.message || m.key.remoteJid === 'status@broadcast') return
                        if (DIAGNOSTIC_LOGS) console.info(`[DIAG:DISPATCH] start ${JSON.stringify(diagnosticMessage(raw))}`)
                        m = await smsg(socket, m)
                        if (m) {
                            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:DISPATCH] parsed ${JSON.stringify({
                                id: String(m.id || '').slice(-8) || 'none',
                                chat: diagnosticChatKind(m.chat),
                                hasText: Boolean(m.text),
                                textLength: String(m.text || '').length,
                                commandPrefix: Boolean(m.text && global.prefix && m.text.startsWith(global.prefix)),
                                ...(DIAGNOSTIC_LOG_MESSAGE_TEXT && m.text ? { textPreview: String(m.text).replace(/\s+/g, ' ').trim().slice(0, 180) } : {})
                            })}`)
                            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:DISPATCH] handler-call ${String(m.id || '').slice(-8) || 'none'}`)
                            await handleMessage(socket, m)
                            if (DIAGNOSTIC_LOGS) console.info(`[DIAG:DISPATCH] handler-return ${String(m.id || '').slice(-8) || 'none'}`)
                        } else if (DIAGNOSTIC_LOGS) {
                            console.info('[DIAG:DISPATCH] smsg returned no parsed message')
                        }
                    } catch (e) {
                        console.error(`[DIAG:DISPATCH] failed id=${String(raw?.key?.id || '').slice(-8) || 'none'}`, e)
                    }
                })
            }
        })

        socket.ev.on('connection.update', async ({ connection, lastDisconnect }) => {
            if (socket !== EliteProTech) return
            const statusCode = getStatusCode(lastDisconnect)
            const errorMessage = [
                lastDisconnect?.error?.message,
                lastDisconnect?.error?.data?.message,
                lastDisconnect?.error?.data?.reason,
                lastDisconnect?.error?.output?.payload?.message,
                lastDisconnect?.error?.cause?.message,
                lastDisconnect?.error?.cause?.data?.message
            ].filter(Boolean).join(' ')

            if (connection === 'open') {
                if (socketOpened) return
                socketOpened = true
                isConnecting = false
                if (reconnectStabilityTimer) clearTimeout(reconnectStabilityTimer)
                reconnectStabilityTimer = setTimeout(() => {
                    reconnectStabilityTimer = null
                    if (socket === EliteProTech && socketOpened) reconnectAttempts = 0
                }, RECONNECT_STABLE_MS)
                if (reconnectTimer) {
                    clearTimeout(reconnectTimer)
                    reconnectTimer = null
                }
                wireEventDispatchers(socket)
                await followConfiguredNewsletters(socket)
                logMemoryDiagnostic('connection-open')
                console.log(chalk.greenBright(`[CONNECTION] Connected as ${socket.decodeJid(socket.user.id)}`))
                if (!connectionAnnounced) {
                    connectionAnnounced = true
                    try {
                        const ownJid = socket.decodeJid(socket.user.id)
                        const botNumber = ownJid.split('@')[0]
                        await socket.sendMessage(ownJid, {
                            text: `*${global.botName}*\n\nBot connected successfully.\n\nNumber: *${botNumber}*\nMode: *${global.botMode}* | Prefix: *${global.prefix || 'none'}*`
                        })
                    } catch (e) {}
                }
                return
            }

            if (connection === 'close') {
                socketOpened = false
                isConnecting = false
                if (reconnectStabilityTimer) {
                    clearTimeout(reconnectStabilityTimer)
                    reconnectStabilityTimer = null
                }
                if (isLoggedOutDisconnect(statusCode)) {
                    disableReconnectForLogout()
                    return
                }
                if (logoutDetected) return
                if (statusCode === DisconnectReason.connectionReplaced) {
                    disableReconnectForLogout('Session opened on another instance. Reconnect stopped to avoid a takeover loop.')
                    return
                }

                const delay = getReconnectDelay(statusCode, errorMessage)
                const reason = errorMessage.replace(/\s+/g, ' ').trim().slice(0, 120)
                const code = statusCode || 'unknown'
                const detail = reason ? `: ${reason}` : ''
                if (DIAGNOSTIC_LOGS) {
                    const error = lastDisconnect?.error
                    const rawData = error?.data || error?.output?.payload || error?.cause?.data
                    console.warn(`[CONNECTION:DIAG] ${JSON.stringify({
                        code,
                        errorName: error?.name || 'unknown',
                        reason: reason || 'none',
                        ackNodes: collectAckDiagnostics(rawData),
                        errorDataTag: rawData?.tag || undefined,
                        errorDataKeys: rawData && typeof rawData === 'object' ? Object.keys(rawData).slice(0, 12) : []
                    })}`)
                    logMemoryDiagnostic('connection-close')
                }

                closeSocket(socket)
                if (EliteProTech === socket) EliteProTech = null

                if (statusCode !== DisconnectReason.restartRequired) {
                    console.log(chalk.yellow(`[CONNECTION] Disconnected (${code}${detail}). Reconnecting in ${delay / 1000}s.`))
                }

                restartBot(delay)
            }
        })

    } catch (e) {
        const failedSocket = EliteProTech
        EliteProTech = null
        closeSocket(failedSocket)
        isConnecting = false
        const retryDelay = getReconnectDelay(0, e?.message || '')
        if (!logoutDetected) restartBot(retryDelay)
        console.error(`[CONNECTION] Startup failed; retrying in ${retryDelay / 1000}s:`, e?.message || e)
    }
}

const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end(`${global.botName || 'Bot'} is running`)
})

const PORT = process.env.PORT || 3000
let healthServerStarting = false
let healthServerReady = false
let healthServerRetryTimer = null

function startHealthServer() {
    if (!isWorker || healthServerStarting || healthServerReady) return
    healthServerStarting = true

    const onListening = () => {
        healthServerStarting = false
        healthServerReady = true
        server.off('error', onError)
    }
    const onError = error => {
        healthServerStarting = false
        server.off('listening', onListening)
        if (error.code === 'EADDRINUSE') {
            if (!healthServerRetryTimer) {
                healthServerRetryTimer = setTimeout(() => {
                    healthServerRetryTimer = null
                    startHealthServer()
                }, 1000)
            }
            return
        }
        console.error('[SERVER] Health server error:', error.message || error)
    }

    server.once('listening', onListening)
    server.once('error', onError)
    server.listen(PORT)
}

if (isWorker) startHealthServer()

export function requestRestart() {
    if (typeof process.send === 'function') {
        process.send('restart')
        return
    }
    process.exit(0)
}

const isLoggedOutDisconnect = statusCode => Number(statusCode) === Number(DisconnectReason.loggedOut)

const shutdown = async () => {
    if (!isWorker) {
        supervisorStopping = true
        supervisorWorker?.kill('SIGTERM')
        process.exit(0)
    }
    try {
        if (healthServerRetryTimer) clearTimeout(healthServerRetryTimer)
        if (reconnectTimer) clearTimeout(reconnectTimer)
        if (reconnectStabilityTimer) clearTimeout(reconnectStabilityTimer)
        EliteProTech?.ev.removeAllListeners()
        EliteProTech?.ws?.close?.()
    } catch {}
    process.exit(0)
}

let fatalErrorInProgress = false
function exitAfterFatalError(label, error) {
    if (fatalErrorInProgress) return
    fatalErrorInProgress = true
    console.error(`[${label}] Fatal process error; exiting so the supervisor can restart safely:`, error)
    if (!isWorker) {
        supervisorStopping = true
        try { supervisorWorker?.kill('SIGTERM') } catch {}
    } else {
        try {
            if (healthServerRetryTimer) clearTimeout(healthServerRetryTimer)
            if (reconnectTimer) clearTimeout(reconnectTimer)
            if (reconnectStabilityTimer) clearTimeout(reconnectStabilityTimer)
            EliteProTech?.ev.removeAllListeners()
            EliteProTech?.ws?.close?.()
        } catch {}
    }
    process.exit(1)
}

process.on('unhandledRejection', error => exitAfterFatalError('UNHANDLED', error))
process.on('uncaughtException', error => exitAfterFatalError('UNCAUGHT', error))
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

let supervisorDelay = 500
const SUPERVISOR_STABLE_MS = 5 * 60 * 1000

function startSupervisor() {
    if (supervisorStopping) return
    const startedAt = Date.now()
    supervisorWorker = spawn(process.execPath, [process.argv[1], '--child'], {
        stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
        env: process.env
    })

    supervisorWorker.on('message', message => {
        if (message === 'restart') supervisorWorker?.kill('SIGTERM')
    })

    supervisorWorker.on('exit', () => {
        supervisorWorker = null
        if (supervisorStopping) return
        supervisorDelay = Date.now() - startedAt > SUPERVISOR_STABLE_MS ? 500 : Math.min(supervisorDelay * 2, 60000)
        setTimeout(startSupervisor, supervisorDelay)
    })
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
    if (isWorker) start()
    else startSupervisor()
}
