import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()

    if (!choice || !['on', 'off', 'enable', 'disable'].includes(choice)) {
        return await m.reply(`Auto-read is *${global.autoRead ? 'ON' : 'OFF'}*.\n\nUsage: ${global.prefix || ''}autoread on | off`)
    }

    const enabled = choice === 'on' || choice === 'enable'
    global.autoRead = enabled
    const settings = readDatabaseJson('settings.json', {})
    settings.autoRead = enabled
    writeDatabaseJson('settings.json', settings)

    await m.reply(`Auto-read is now *${enabled ? 'ON' : 'OFF'}*.`)
}

handler.command = ['autoread']
handler.owner = true

export default handler
