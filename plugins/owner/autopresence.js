import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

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

let handler = async (m, { args, command }) => {
    const choice = args[0]?.toLowerCase()
    const key = settingsKey[command]

    if (!choice || !['on', 'off', 'enable', 'disable'].includes(choice)) {
        return await m.reply(`${label[command]} is *${global[key] ? 'ON' : 'OFF'}*.\n\nUsage: ${global.prefix || ''}${command} on | off`)
    }

    const enabled = choice === 'on' || choice === 'enable'
    const settings = readDatabaseJson('settings.json', {})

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

    writeDatabaseJson('settings.json', settings)

    const message = command === 'autopresence'
        ? `Auto-presence is now *${enabled ? 'ON' : 'OFF'}*${enabled ? ' (recording, then typing)' : ''}.`
        : `${label[command]} is now *${enabled ? 'ON' : 'OFF'}*.`
    await m.reply(message)
}

handler.command = ['autorecording', 'autotyping', 'autorecordtype', 'autopresence']
handler.owner = true

export default handler
