export function isNewsletterForward(message) {
    const stack = [{ value: message, depth: 0 }]
    const seen = new WeakSet()
    let visited = 0

    while (stack.length && visited < 1500) {
        const { value, depth } = stack.pop()
        if (!value || typeof value !== 'object' || depth > 14 || seen.has(value)) continue
        seen.add(value)
        visited += 1

        if (value.forwardedNewsletterMessageInfo) return true
        if (typeof value.newsletterJid === 'string' && value.newsletterJid.endsWith('@newsletter')) return true

        for (const [key, child] of Object.entries(value)) {
            if (key === 'forwardedNewsletterMessageInfo' && child) return true
            if (child && typeof child === 'object' && !Buffer.isBuffer(child) && !(child instanceof Uint8Array)) {
                stack.push({ value: child, depth: depth + 1 })
            }
        }
    }

    return false
}
