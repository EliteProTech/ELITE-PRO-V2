import { readDatabaseJson, writeDatabaseJson } from '../../lib/persistence.js'

let handler = async (m, { args }) => {
    const choice = args[0]?.toLowerCase()
    const modes = new Set(['dm', 'group', 'all', 'mention', 'off'])
    if (!choice || (!modes.has(choice) && choice !== 'on')) {
        return await m.reply(
            `Chatbot mode: *${global.chatbotMode || 'off'}*.\n\n` +
            `Usage: ${global.prefix || ''}chatbot dm | group | all | mention | off\n` +
            `• dm: answer in private chats\n` +
            `• group: answer every group message\n` +
            `• all: answer in DMs and groups\n` +
            `• mention: answer when mentioned or replied to in groups`
        )
    }

    global.chatbotMode = choice === 'on' ? 'all' : choice
    const settings = readDatabaseJson('settings.json', {})
    delete settings.chatbotEnabled
    settings.chatbotMode = global.chatbotMode
    writeDatabaseJson('settings.json', settings)

    return await m.reply(`Chatbot mode set to *${global.chatbotMode}*.`)
}

handler.command = ['chatbot']
handler.owner = true

export default handler
