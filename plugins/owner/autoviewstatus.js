import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()

    if (choice !== 'on' && choice !== 'off') {
        return await m.reply(`Auto view status is currently *${global.autoViewStatus ? 'on' : 'off'}*.\n\nUsage: ${global.prefix || ''}autoviewstatus on | ${global.prefix || ''}autoviewstatus off`)
    }

    global.autoViewStatus = choice === 'on'

    const settings = readDatabaseJson('settings.json', {})
    settings.autoViewStatus = global.autoViewStatus
    writeDatabaseJson('settings.json', settings)

    await m.reply(`Auto view status turned *${choice}*.`)
}

handler.command = ['autoviewstatus', 'avs']
handler.owner = true

export default handler
