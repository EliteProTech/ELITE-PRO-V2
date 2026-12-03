import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const SETTINGS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'database', 'settings.json')

const settingsKey = {
    autorecording: 'autoRecording',
    autotyping: 'autoTyping',
    autorecordtype: 'autoRecordType',
    autopresence: 'autoRecordType'
}

const label = {
    autorecording: 'Auto-recording',
    autotyping: 'Auto-typing',
    autorecordtype: 'Auto-record/type',
    autopresence: 'Auto-presence (recording then typing)'
}
const presenceKeys = ['autoRecording', 'autoTyping', 'autoRecordType']

function readSettings() {
    try {
        return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'))
    } catch {
        return {}
    }
}

let handler = async (m, { args, command }) => {
    const choice = args[0]?.toLowerCase()
    const key = settingsKey[command]

    if (!choice || !['on', 'off', 'enable', 'disable'].includes(choice)) {
        return await m.reply(`${label[command]} is *${global[key] ? 'ON' : 'OFF'}*.\n\nUsage: ${global.prefix || ''}${command} on | off`)
    }

    const enabled = choice === 'on' || choice === 'enable'
    const settings = readSettings()

    if (enabled || command === 'autopresence') {
        for (const presenceKey of presenceKeys) {
            const active = enabled && presenceKey === key
            global[presenceKey] = active
            settings[presenceKey] = active
        }
    } else {
        global[key] = false
        settings[key] = false
    }

    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2))

    const message = command === 'autopresence'
        ? `Auto-presence is now *${enabled ? 'ON' : 'OFF'}*${enabled ? ' (recording, then typing)' : ''}.`
        : `${label[command]} is now *${enabled ? 'ON' : 'OFF'}*.`
    await m.reply(message)
}

handler.command = ['autorecording', 'autotyping', 'autorecordtype', 'autopresence']
handler.owner = true

export default handler
