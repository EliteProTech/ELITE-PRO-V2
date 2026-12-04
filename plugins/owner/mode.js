import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()

    if (!choice) {
        return await m.reply(`Current mode: *${global.botMode}*\n\nUsage: ${global.prefix || ''}mode self | ${global.prefix || ''}mode public`)
    }

    if (choice !== 'self' && choice !== 'public') {
        return await m.reply(`Invalid mode. Usage: ${global.prefix || ''}mode self | ${global.prefix || ''}mode public`)
    }

    global.botMode = choice

    const settings = readDatabaseJson('settings.json', {})
    settings.mode = choice
    writeDatabaseJson('settings.json', settings)

    await m.reply(`Bot mode set to *${choice}*.${choice === 'self' ? ' Only the owner can use commands now.' : ' Anyone can use commands now.'}`)
}

handler.command = ['mode']
handler.owner = true

export default handler
