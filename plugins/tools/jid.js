function isJid(value) {
    return typeof value === 'string' && /@(s\.whatsapp\.net|lid|g\.us|newsletter)$/.test(value)
}

function phoneToJid(value) {
    if (!value || !/^\+?[\d\s().-]+$/.test(value)) return null
    const number = value.replace(/\D/g, '')
    return number ? `${number}@s.whatsapp.net` : null
}

async function findLid(socket, jid, hints = []) {
    const knownLid = hints.find(value => typeof value === 'string' && value.endsWith('@lid'))
    if (knownLid) return knownLid
    if (jid?.endsWith('@lid')) return jid

    try {
        const mapped = await socket.signalRepository?.lidMapping?.getLIDForPN(jid)
        if (typeof mapped === 'string' && mapped.endsWith('@lid')) return mapped
    } catch {}

    return null
}

const handler = async (m, { EliteProTech, args, command }) => {
    const explicit = m.quoted?.sender || m.mentionedJid?.[0] || args[0]
    const suppliedJid = phoneToJid(explicit)
    let target = suppliedJid || explicit
    const hints = explicit ? [
        m.quoted?.senderLid,
        m.quoted?.participant,
        m.quoted?.key?.participant,
        m.quoted?.key?.participantAlt
    ] : [m.senderLid, m.key?.participant, m.key?.participantAlt]

    if (target && !isJid(target)) {
        return m.reply('Invalid user ID.')
    }

    if (command === 'jid' || command === 'chatid') {
        target ||= m.chat
        if (target.endsWith('@lid')) {
            try {
                const resolved = await EliteProTech.resolveLidToJid(target)
                if (typeof resolved === 'string' && resolved.endsWith('@s.whatsapp.net')) target = resolved
            } catch {}
        }
        if (target.endsWith('@lid')) return m.reply('Could not determine this JID.')
        return m.reply(target)
    }

    if (!explicit) {
        target = m.isGroup ? m.sender : m.chat
    }

    const lid = await findLid(EliteProTech, target, hints)
    return lid ? m.reply(lid) : m.reply('Could not determine this LID.')
}

handler.command = ['jid', 'lid', 'chatid']
handler.category = 'tools'

export default handler
