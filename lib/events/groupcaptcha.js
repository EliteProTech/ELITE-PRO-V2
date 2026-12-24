import { processCaptchaEvent, shouldHandleCaptchaEvent } from '../groupcaptcha.js'

let handler = async (EliteProTech, update) => {
    await processCaptchaEvent(EliteProTech, update)
}

handler.on = ['group-participants.update', 'connection.update', 'messages.upsert']
handler.shouldHandle = (_EliteProTech, eventName, update) => shouldHandleCaptchaEvent(eventName, update)

export default handler
