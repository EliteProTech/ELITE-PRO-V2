import axios from 'axios'

const API_URL = 'https://api.eliteprotech.site/download/facebook1'
const ALLOWED_DOWNLOAD_HOSTS = ['snapcdn.app', 'fbcdn.net']

function isFacebookUrl(value) {
    try {
        const url = new URL(value)
        const host = url.hostname.toLowerCase()
        return url.protocol === 'https:' && (
            host === 'facebook.com' ||
            host.endsWith('.facebook.com') ||
            host === 'fb.watch'
        )
    } catch {
        return false
    }
}

function isTrustedDownloadUrl(value) {
    try {
        const url = new URL(value)
        const host = url.hostname.toLowerCase()
        return url.protocol === 'https:' &&
            !url.username &&
            !url.password &&
            ALLOWED_DOWNLOAD_HOSTS.some(domain => host === domain || host.endsWith(`.${domain}`))
    } catch {
        return false
    }
}

function qualityHeight(result) {
    return Number(String(result?.quality || '').match(/\b(360|480)p\b/i)?.[1]) || 0
}

function apiError(data, fallback) {
    if (typeof data === 'string' && data.trim()) return data.trim().slice(0, 200)
    if (typeof data?.error === 'string') return data.error.slice(0, 200)
    if (data?.message) return String(data.message).slice(0, 200)
    return fallback
}

let handler = async (m, { text = '', command, EliteProTech }) => {
    const parts = String(text).trim().split(/\s+/).filter(Boolean)
    const qualityIndex = parts.findIndex(part => /^(?:360|480)p?$/i.test(part))
    const requestedQuality = qualityIndex >= 0 ? parts[qualityIndex].replace(/p$/i, '') : '480'
    const url = parts.filter((_, index) => index !== qualityIndex).join(' ')

    if (!url) {
        return await m.reply(`Usage: ${global.prefix || '.'}${command} <Facebook video link> [360|480]`)
    }
    if (!isFacebookUrl(url)) {
        return await m.reply('Send a valid HTTPS Facebook video or Reel link.')
    }
    if (!['360', '480'].includes(requestedQuality)) {
        return await m.reply(`Choose 360 or 480 quality.\nUsage: ${global.prefix || '.'}${command} <Facebook video link> [360|480]`)
    }

    try {
        const response = await axios.get(API_URL, {
            params: { url },
            timeout: 90000,
            validateStatus: () => true,
            headers: { Accept: 'application/json' }
        })
        const data = response.data
        if (response.status < 200 || response.status >= 300 || data?.success !== true || !Array.isArray(data.results)) {
            return await m.reply(`Facebook download failed: ${apiError(data, `HTTP ${response.status}`)}`)
        }

        const available = data.results.filter(result => [360, 480].includes(qualityHeight(result)))
        const selected = available.find(result => qualityHeight(result) === Number(requestedQuality)) ||
            (requestedQuality === '480' ? available.find(result => qualityHeight(result) === 360) : null)
        if (!selected?.url || !isTrustedDownloadUrl(selected.url)) {
            const choices = requestedQuality === '480' ? '480p or 360p' : '360p'
            return await m.reply(`That Facebook video has no safe ${choices} download option.`)
        }

        return await EliteProTech.sendMessage(m.chat, {
            video: { url: selected.url },
            mimetype: 'video/mp4',
            caption: `📹 Facebook video · ${qualityHeight(selected)}p`
        }, { quoted: m })
    } catch (error) {
        return await m.reply(`Facebook download failed: ${apiError(error.response?.data, error.message || 'Unable to reach the Facebook download service.')}`)
    }
}

handler.command = ['facebook', 'facbook', 'fb']

export default handler
