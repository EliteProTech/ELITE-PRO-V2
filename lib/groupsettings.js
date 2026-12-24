import fs from 'fs'
import { getDatabaseSourcePath, readDatabaseJson, writeDatabaseJson } from './persistence.js'

export const defaultGroupSettings = {
    antiLink: 'off',
    antiLinkLimit: 3,
    antiLinkUsers: {},
    antiChannel: 'off',
    antiChannelLimit: 3,
    antiChannelUsers: {},
    antiGroupStatus: 'off',
    antiGroupStatusLimit: 3,
    antiGroupStatusUsers: {},
    antiBot: 'off',
    antiBotLimit: 3,
    antiBotUsers: {},
    antiBadWord: 'off',
    antiBadWordLimit: 3,
    antiBadWordUsers: {},
    badWords: [],
    autoDeleteUsers: [],
    antiGroupEvents: false,
    welcome: false,
    goodbye: false,
    captchaVerification: false,
    captchaTimeoutMs: 120000,
    welcomeMessage: 'Welcome {user} to *{group}*!\n\nMembers: *{count}*',
    goodbyeMessage: 'Goodbye {user} from *{group}*.'
}

let cache = null
let cachedMtime = 0

function readAll() {
    try {
        const { mtimeMs } = fs.statSync(getDatabaseSourcePath('groupsettings.json'))
        if (!cache || mtimeMs !== cachedMtime) {
            const data = readDatabaseJson('groupsettings.json', {})
            cache = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
            cachedMtime = fs.statSync(getDatabaseSourcePath('groupsettings.json')).mtimeMs
        }
    } catch {
        if (!cache) cache = {}
    }
    return cache
}

function writeAll(settings) {
    writeDatabaseJson('groupsettings.json', settings)
    cache = settings
    cachedMtime = fs.statSync(getDatabaseSourcePath('groupsettings.json')).mtimeMs
}

export function getGroupSettings(chat) {
    return { ...defaultGroupSettings, ...(readAll()[chat] || {}) }
}

export function updateGroupSettings(chat, changes) {
    const all = readAll()
    all[chat] = { ...defaultGroupSettings, ...(all[chat] || {}), ...changes }
    writeAll(all)
    return all[chat]
}

export function formatGroupTemplate(template, { jid, group, count }) {
    return String(template)
        .replaceAll('{user}', `@${jid.split('@')[0]}`)
        .replaceAll('{group}', group || 'this group')
        .replaceAll('{count}', String(count ?? 0))
}
