import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()
    if (choice !== 'on' && choice !== 'off') {
        return await m.reply(`Auto-view-once is currently *${global.autoViewOnce ? 'on' : 'off'}*.\n\nUsage: ${global.prefix || '.'}autoviewonce on | off`)
    }

    global.autoViewOnce = choice === 'on'
    const settings = readDatabaseJson('settings.json', {})
    settings.autoViewOnce = global.autoViewOnce
    writeDatabaseJson('settings.json', settings)
    await m.reply(`Auto-view-once turned *${choice}*.`)
}

handler.command = ['autoviewonce', 'avv']
handler.owner = true

export default handler
