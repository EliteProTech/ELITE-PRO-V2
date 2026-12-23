import { fileURLToPath } from 'url'
import fs from 'fs'
import chalk from 'chalk'
import 'dotenv/config'

global.ownerName = 'EliteProTech'
global.botName = 'ELITE-PRO-V2'
global.repo = 'https://github.com/EliteProTech/ELITE-PRO-V2'

global.databaseConfig = {
    mongodbUri: process.env.MONGODB_URI || '',
    mongoDatabaseName: process.env.MONGODB_DATABASE || 'eliteprov2data'
}

global.botMessage = {
    owner: 'This feature is for the Owner only.',
    admin: 'This feature is for group Admins only.',
    group: 'This command can only be used in a group.',
    private: 'This command can only be used in a private chat.',
    isBotAdmin: 'I need to be an admin in this group to do that.'
}
global.stickerPack = {
    packname: 'ELITE-PRO-V2',
    author: 'EliteProTech'
}

const envBoolean = (name, fallback = false) => {
    const value = process.env[name]?.trim().toLowerCase()
    if (value === undefined || value === '') return fallback
    if (['true', '1', 'yes', 'on'].includes(value)) return true
    if (['false', '0', 'no', 'off'].includes(value)) return false
    return fallback
}

const envEmojis = (name, fallback) => {
    const emojis = process.env[name]
        ?.split(',')
        .map(emoji => emoji.trim())
        .filter(Boolean)
        .slice(0, 20)
    return emojis?.length ? emojis : fallback
}

const envChoice = (name, choices, fallback) => {
    const value = process.env[name]?.trim().toLowerCase()
    return choices.includes(value) ? value : fallback
}

global.settingsDefaults = {
    chatbotMode: envChoice('CHATBOT_MODE', ['off', 'dm', 'group', 'all', 'mention'], 'off'),
    autoViewStatus: envBoolean('AUTO_VIEW_STATUS'),
    autoViewOnce: envBoolean('AUTO_VIEW_ONCE'),
    autoLikeStatus: envBoolean('AUTO_LIKE_STATUS'),
    autoLikeStatusEmojis: envEmojis('AUTO_LIKE_STATUS_EMOJIS', ['💚']),
    autoReact: envBoolean('AUTO_REACT'),
    autoReactEmojis: envEmojis('AUTO_REACT_EMOJIS', ['💚']),
    autoRead: envBoolean('AUTO_READ'),
    autoRecording: envBoolean('AUTO_RECORDING'),
    autoTyping: envBoolean('AUTO_TYPING'),
    autoRecordType: envBoolean('AUTO_RECORD_TYPE')
}

global.viewOnceReactionEmoji = process.env.VIEW_ONCE_REACTION_EMOJI?.trim() || '👀'

const file = fileURLToPath(import.meta.url)
global.session = process.env.SESSION_ID || ''
fs.watchFile(file, () => {
    fs.unwatchFile(file)
    console.log(chalk.redBright(`Update 'config.js'`))
    import(`${file}?update=${Date.now()}`)
})
