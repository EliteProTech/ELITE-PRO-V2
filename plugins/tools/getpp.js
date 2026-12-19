let handler = async (m, { EliteProTech, text }) => {
    let target = m.quoted?.sender || m.mentionedJid?.[0]

    if (!target && text?.trim()) {
        const number = text.trim().replace(/\D/g, '')
        if (!number || number.length < 5) {
            return await m.reply('Provide a valid phone number, mention someone, or reply to their message.')
        }
        target = `${number}@s.whatsapp.net`
    }

    target ||= m.chat

    try {
        const image = await EliteProTech.profilePictureUrl(target, 'image')
        await EliteProTech.sendMessage(m.chat, {
            image: { url: image },
            caption: target.endsWith('@g.us') ? 'Group profile picture' : `Profile picture: @${target.split('@')[0]}`,
            mentions: target.endsWith('@g.us') ? [] : [target]
        }, { quoted: m })
    } catch {
        await m.reply('That profile picture is unavailable. The person may have no picture or their privacy settings block it.')
    }
}

handler.command = ['getpp', 'pp']

export default handler
