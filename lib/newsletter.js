export async function resolveNewsletterInvite(socket, inviteCode) {
    if (typeof socket?.query !== 'function' || typeof socket?.generateMessageTag !== 'function') {
        throw new Error('This Baileys connection cannot resolve channel invite links.')
    }

    const variables = {
        fetch_creation_time: true,
        fetch_full_image: true,
        fetch_viewer_metadata: true,
        input: { key: inviteCode, type: 'INVITE' }
    }
    const response = await socket.query({
        tag: 'iq',
        attrs: {
            id: socket.generateMessageTag(),
            type: 'get',
            to: 's.whatsapp.net',
            xmlns: 'w:mex'
        },
        content: [{
            tag: 'query',
            attrs: { query_id: '6563316087068696' },
            content: Buffer.from(JSON.stringify({ variables }), 'utf8')
        }]
    })

    const result = response?.content?.find(node => node.tag === 'result')
    if (!result?.content || Array.isArray(result.content)) {
        throw new Error('WhatsApp returned no channel metadata.')
    }

    const bytes = typeof result.content === 'string'
        ? Buffer.from(result.content, 'binary')
        : Buffer.from(result.content)
    const text = bytes.toString('latin1')
    const channelId = text.match(/\d{10,}@newsletter/)?.[0]
    if (channelId) return channelId

    throw new Error('Could not read a channel JID from WhatsApp’s metadata response.')
}
