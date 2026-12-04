import { readOwnerList } from '../../lib/persistence.js'

let handler = async (m, { EliteProTech }) => {
    const owners = readOwnerList()
    const botNumber = EliteProTech.decodeJid(EliteProTech.user.id).split('@')[0]

    let text = `*Owner List*\n\n`
    text += `➤ ${botNumber} (primary)\n`

    if (owners.length) {
        for (const number of owners) {
            text += `➤ ${number}\n`
        }
    }

    text += `\n*Total:* ${owners.length + 1} owner(s)`

    await m.reply(text)
}

handler.command = ['listowner', 'owners']
handler.owner = true

export default handler
