const handler = async (m, { EliteProTech, args, command }) => {
    const explicitTarget = m.quoted?.sender || m.mentionedJid?.[0] || args[0]
    let target = explicitTarget || (command === 'lid' ? m.sender : m.chat)
    const lidCandidates = explicitTarget
        ? [m.quoted?.senderLid, m.quoted?.key?.participant, m.quoted?.key?.participantAlt, target.endsWith('@lid') ? target : null]
        : [m.senderLid, m.key?.participant, m.key?.participantAlt, target.endsWith('@lid') ? target : null]
    let targetLid = lidCandidates.find(jid => typeof jid === 'string' && jid.endsWith('@lid')) || null

    if (command === 'chatid') return m.reply(`jid\n${m.chat}`)

    if (/^\+?[\d\s().-]+$/.test(target)) {
        const number = target.replace(/\D/g, '')
        if (!number) return m.reply('Provide a valid phone number, mention someone, or reply to their message.')
        target = `${number}@s.whatsapp.net`
    }

    if (target.endsWith('@g.us')) {
        return m.reply(`jid\n${target}`)
    }

    if (target.endsWith('@newsletter')) return m.reply(`jid\n${target}`)
    if (!target.endsWith('@s.whatsapp.net') && !target.endsWith('@lid')) {
        return m.reply(`I could not determine that user. Mention them, reply to their message, or provide a phone number.\nUsage: ${global.prefix || '.'}jid [number]`)
    }

    if (target.endsWith('@lid')) {
        targetLid ||= target
        const resolved = await EliteProTech.resolveLidToJid(target)
        if (resolved && !resolved.endsWith('@lid')) target = resolved
    }

    if (target.endsWith('@s.whatsapp.net')) {
        try {
            const mappedLid = await EliteProTech.signalRepository?.lidMapping?.getLIDForPN(target)
            if (typeof mappedLid === 'string' && mappedLid.endsWith('@lid')) targetLid ||= mappedLid
        } catch {}
    }

    if (m.isGroup && explicitTarget && target.endsWith('@s.whatsapp.net')) {
        try {
            const metadata = await EliteProTech.groupMetadata(m.chat)
            const participant = metadata?.participants?.find(item =>
                [item.phoneNumber, item.id, item.lid].filter(Boolean).some(id =>
                    EliteProTech.decodeJid(id) === target || id === targetLid
                )
            )
            const lid = [participant?.id, participant?.lid].find(id => id?.endsWith('@lid'))
            if (lid) targetLid ||= lid
        } catch {}
    }

    return m.reply(`jid\n${target}\nlid\n${targetLid || ''}`)
}

handler.command = ['jid', 'lid', 'chatid']
handler.category = 'tools'

export default handler
