import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()
    if (!choice || !['on', 'off', 'enable', 'disable'].includes(choice)) {
        const state = global.autoViewStatus && global.autoLikeStatus ? 'ON' : 'OFF'
        return await m.reply(`Auto-view and auto-like status are *${state}*.\n\nUsage: ${global.prefix || ''}autoviewlike on | off`)
    }

    const enabled = choice === 'on' || choice === 'enable'
    global.autoViewStatus = enabled
    global.autoLikeStatus = enabled

    const settings = readDatabaseJson('settings.json', {})
    settings.autoViewStatus = enabled
    settings.autoLikeStatus = enabled
    writeDatabaseJson('settings.json', settings)

    await m.reply(`Auto-view and auto-like status are now *${enabled ? 'ON' : 'OFF'}*.`)
}

handler.command = ['autoviewlike', 'avl']
handler.owner = true

export default handler
