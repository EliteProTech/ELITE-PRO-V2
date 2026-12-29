import path from 'path';
import fs from 'fs';
import { fileTypeFromBuffer } from 'file-type';
import * as baileys from '@whiskeysockets/baileys';
import { readOwnerList } from './persistence.js';

let _makeWaSocket = baileys.default;
if (typeof _makeWaSocket !== 'function') {
    _makeWaSocket = baileys.makeWASocket;
}
if (typeof _makeWaSocket !== 'function') {
    _makeWaSocket = baileys.makeSocket;
}
if (typeof _makeWaSocket !== 'function' && baileys.default && typeof baileys.default === 'object') {
    _makeWaSocket = baileys.default.default || baileys.default.makeWASocket || baileys.default.makeSocket;
}
if (typeof _makeWaSocket !== 'function') {
    throw new Error(`makeWASocket not found in Baileys. Available exports: ${Object.keys(baileys).join(', ')}`);
}

const { downloadContentFromMessage, jidDecode, areJidsSameUser, generateWAMessage } = baileys;

let ownerCache;

function getOwners() {
    if (!ownerCache) ownerCache = readOwnerList();
    return ownerCache;
}

export function refreshOwnerCache() {
    ownerCache = readOwnerList();
    return ownerCache;
}

const smsgCache = new WeakMap();
const groupMetadataCache = new Map();
const groupMetadataRequests = new Map();
const GROUP_METADATA_TTL = 5 * 60 * 1000;
const GROUP_METADATA_CACHE_LIMIT = 500;
const GROUP_METADATA_TIMEOUT = 2500;

const lidCache = new Map();
const LID_CACHE_TTL = 30 * 60 * 1000;
const LID_CACHE_LIMIT = 5000;
const MESSAGE_CACHE_LIMIT = 2000;
const CONTACT_CACHE_LIMIT = 5000;
const CHAT_CACHE_LIMIT = 1000;

function trimCache(cache, limit) {
    while (cache.size > limit) {
        cache.delete(cache.keys().next().value);
    }
}

function trimObjectCache(cache, limit, preserve = []) {
    let keys = Object.keys(cache);
    while (keys.length > limit) {
        const key = keys.find(candidate => !preserve.includes(candidate));
        if (!key) break;
        delete cache[key];
        keys = Object.keys(cache);
    }
}

export function setGroupMetadataCache(id, metadata) {
    groupMetadataCache.delete(id);
    groupMetadataCache.set(id, { data: metadata, fetchedAt: Date.now() });
    trimCache(groupMetadataCache, GROUP_METADATA_CACHE_LIMIT);
}

export async function getGroupMetadata(EliteProTech, id, forceRefresh = false) {
    const cached = groupMetadataCache.get(id);
    const isFresh = cached && (Date.now() - cached.fetchedAt) < GROUP_METADATA_TTL;
    if (!forceRefresh && isFresh) {
        return cached.data;
    }

    const existingRequest = groupMetadataRequests.get(id);
    if (cached && !forceRefresh) {
        if (!existingRequest) startGroupMetadataRefresh(EliteProTech, id, cached.data);
        return cached.data;
    }
    const request = existingRequest || startGroupMetadataRefresh(EliteProTech, id, cached?.data || null);
    return waitForGroupMetadata(request, cached?.data || null);
}

function waitForGroupMetadata(request, fallback) {
    return new Promise(resolve => {
        const timeout = setTimeout(() => resolve(fallback), GROUP_METADATA_TIMEOUT);
        request.then(
            metadata => {
                clearTimeout(timeout);
                resolve(metadata);
            },
            () => {
                clearTimeout(timeout);
                resolve(fallback);
            }
        );
    });
}

function startGroupMetadataRefresh(EliteProTech, id, fallback) {
    const refresh = Promise.resolve()
        .then(() => EliteProTech.groupMetadata(id))
        .then(metadata => {
            if (metadata) setGroupMetadataCache(id, metadata);
            return metadata || fallback;
        })
        .catch(() => {
            return fallback;
        });

    let request;
    request = refresh.finally(() => {
        if (groupMetadataRequests.get(id) === request) groupMetadataRequests.delete(id);
    });

    groupMetadataRequests.set(id, request);
    return request;
}

async function resolveLidCached(EliteProTech, lid) {
    if (!lid || !lid.endsWith('@lid')) return lid;

    const cached = lidCache.get(lid);
    if (cached && (Date.now() - cached.fetchedAt) < LID_CACHE_TTL) {
        return cached.jid;
    }

    let resolved = lid;
    try {
        const pn = await EliteProTech.signalRepository?.lidMapping?.getPNForLID(lid);
        if (pn) resolved = pn;
    } catch {}

    // Do not cache unresolved LIDs: the signal mapping or group participant
    // metadata may become available after the first message arrives.
    if (resolved !== lid && resolved?.endsWith('@s.whatsapp.net')) {
        lidCache.delete(lid);
        lidCache.set(lid, { jid: resolved, fetchedAt: Date.now() });
        trimCache(lidCache, LID_CACHE_LIMIT);
    }
    return resolved;
}

export function makeWASocket(connectionOptions, options = {}) {
    let EliteProTech = _makeWaSocket(connectionOptions);
    const messageCache = new Map();
    const messageIds = new Map();
    const generatedMessageIds = new Map();

    EliteProTech.markBotGeneratedMessage = key => {
        const id = typeof key === 'string' ? key : key?.id;
        if (!id) return;
        const now = Date.now();
        generatedMessageIds.set(id, now);
        for (const [storedId, createdAt] of generatedMessageIds) {
            if (now - createdAt <= 10 * 60 * 1000 && generatedMessageIds.size <= 10_000) break;
            generatedMessageIds.delete(storedId);
        }
    };

    EliteProTech.isBotGeneratedMessage = key => {
        const id = typeof key === 'string' ? key : key?.id;
        if (!id) return false;
        const createdAt = generatedMessageIds.get(id);
        if (!createdAt) return false;
        if (Date.now() - createdAt > 10 * 60 * 1000) {
            generatedMessageIds.delete(id);
            return false;
        }
        return true;
    };

    const forgetMessage = cacheKey => {
        const stored = messageCache.get(cacheKey);
        if (!stored) return;
        const keys = messageIds.get(stored.key.id);
        keys?.delete(cacheKey);
        if (!keys?.size) messageIds.delete(stored.key.id);
        messageCache.delete(cacheKey);
    };

    EliteProTech.rememberMessage = (message) => {
        const key = message?.key;
        if (!key?.id || !message?.message) return;
        const cacheKey = `${key.remoteJid || key.remoteJidAlt || ''}:${key.participant || key.participantAlt || ''}:${key.fromMe === true ? '1' : '0'}:${key.id}`;
        forgetMessage(cacheKey);
        messageCache.set(cacheKey, message);
        if (!messageIds.has(key.id)) messageIds.set(key.id, new Set());
        messageIds.get(key.id).add(cacheKey);
        while (messageCache.size > MESSAGE_CACHE_LIMIT) {
            forgetMessage(messageCache.keys().next().value);
        }
    };

    EliteProTech.getStoredMessage = (key) => {
        if (!key?.id) return null;
        const chats = [...new Set([key.remoteJid, key.remoteJidAlt].filter(Boolean))];
        const participants = [...new Set([key.participant, key.participantAlt].filter(Boolean))];
        for (const chat of chats) {
            for (const cacheKey of messageIds.get(key.id) || []) {
                const stored = messageCache.get(cacheKey);
                const storedKey = stored?.key;
                if (!storedKey || (storedKey.remoteJid !== chat && storedKey.remoteJidAlt !== chat)) continue;
                if (key.fromMe !== undefined && storedKey.fromMe !== key.fromMe) continue;
                if (participants.length && !participants.some(participant =>
                    storedKey.participant === participant || storedKey.participantAlt === participant
                )) continue;
                return stored.message || null;
            }
        }
        return null;
    };

    const sendMessage = EliteProTech.sendMessage.bind(EliteProTech);
    EliteProTech.sendMessage = async (...args) => {
        const sent = await sendMessage(...args);
        EliteProTech.rememberMessage(sent);
        EliteProTech.markBotGeneratedMessage(sent?.key);
        return sent;
    };

    const relayMessage = EliteProTech.relayMessage.bind(EliteProTech);
    EliteProTech.relayMessage = async (jid, message, options = {}) => {
        const result = await relayMessage(jid, message, options);
        const messageId = options.messageId || result;

        if (jid && typeof messageId === 'string' && message) {
            EliteProTech.markBotGeneratedMessage(messageId);
            EliteProTech.rememberMessage({
                key: { remoteJid: jid, fromMe: true, id: messageId },
                message
            });
        }

        return result;
    };

    EliteProTech.decodeJid = (jid) => {
        if (!jid) return jid;
        if (/:\d+@/gi.test(jid)) {
            const decode = jidDecode(jid) || {};
            return (decode.user && decode.server && decode.user + '@' + decode.server) || jid;
        } else return jid;
    };

    EliteProTech.reply = (jid, text, m, options) => {
        return EliteProTech.sendMessage(jid, { text: text }, { quoted: m, ...options });
    };

    EliteProTech.resolveLidToJid = EliteProTech.resolveLidToJid || (async (lid) => resolveLidCached(EliteProTech, lid));

    EliteProTech.getFile = async (PATH, saveToFile = false) => {
        let res, filename;
        const data = Buffer.isBuffer(PATH)
            ? PATH
            : PATH instanceof ArrayBuffer
                ? Buffer.from(PATH)
                : /^data:.*?\/.*?;base64,/i.test(PATH)
                    ? Buffer.from(PATH.split(',')[1], 'base64')
                    : /^https?:\/\//.test(PATH)
                        ? (res = await fetch(PATH), Buffer.from(await res.arrayBuffer()))
                        : fs.existsSync(PATH)
                            ? (filename = PATH, fs.readFileSync(PATH))
                            : typeof PATH === 'string'
                                ? Buffer.from(PATH)
                                : Buffer.alloc(0);
        if (!Buffer.isBuffer(data)) throw new TypeError('Result is not a buffer');
        const type = await fileTypeFromBuffer(data) || { mime: 'application/octet-stream', ext: '.bin' };
        if (data && saveToFile && !filename) {
            const tmpDir = './tmp';
            if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir);
            filename = path.join(tmpDir, `${Date.now()}.${type.ext}`);
            fs.writeFileSync(filename, data);
        }
        return {
            res,
            filename,
            ...type,
            data,
            deleteFile() {
                return filename && fs.unlinkSync(filename);
            }
        };
    };

    EliteProTech.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
        let type = await EliteProTech.getFile(path, true);
        let { res, data: file, filename: pathFile } = type;
        if (res && res.status !== 200) {
            try {
                const errJson = JSON.parse(file.toString());
                throw { json: errJson };
            } catch (e) {
                throw e;
            }
        }
        const fileSize = fs.statSync(pathFile).size / 1024 / 1024;
        if (fileSize >= 100) throw new Error('File size is too big!');
        let opt = {};
        if (quoted) opt.quoted = quoted;
        if (!type.mime || type.mime === 'application/octet-stream') options.asDocument = true;
        let mtype = '', mimetype = options.mimetype || type.mime;
        if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker';
        else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image';
        else if (/video/.test(type.mime)) mtype = 'video';
        else if (/audio/.test(type.mime)) mtype = 'audio';
        else mtype = 'document';
        if (options.asDocument) mtype = 'document';

        let message = {
            ...options,
            caption,
            ptt,
            [mtype]: { url: pathFile },
            mimetype,
            fileName: filename || pathFile.split('/').pop()
        };
        let m;
        try {
            m = await EliteProTech.sendMessage(jid, message, { ...opt, ...options });
        } catch (e) {
            m = null;
        } finally {
            if (!m) m = await EliteProTech.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
            return m;
        }
    };

    EliteProTech.downloadM = async (m, type, saveToFile) => {
        let M = m.msg || m;
        let mtype = M.mtype ? M.mtype.replace(/Message/i, '') : type;
        let message = M.message ? M.message[mtype] : M;
        let stream = await downloadContentFromMessage(message, mtype);
        const chunks = [];
        let totalLength = 0;
        for await (const chunk of stream) {
            chunks.push(chunk);
            totalLength += chunk.length;
        }
        const buffer = Buffer.concat(chunks, totalLength);
        if (saveToFile) {
            let ran = Math.floor(Math.random() * 100000);
            let ext = message.mimetype?.split('/')[1] || 'bin';
            if (!fs.existsSync('./tmp')) fs.mkdirSync('./tmp', { recursive: true });
            let filename = path.join('./tmp', `${ran}.${ext}`);
            fs.writeFileSync(filename, buffer);
            return filename;
        }
        return buffer;
    };

    return EliteProTech;
}

function extractRealMessage(msg) {
    if (!msg) return null;
    if (msg.ephemeralMessage) return extractRealMessage(msg.ephemeralMessage.message);
    if (msg.viewOnceMessage) return extractRealMessage(msg.viewOnceMessage.message);
    if (msg.viewOnceMessageV2) return extractRealMessage(msg.viewOnceMessageV2.message);
    if (msg.viewOnceMessageV2Extension) return extractRealMessage(msg.viewOnceMessageV2Extension.message);
    if (msg.documentWithCaptionMessage) return extractRealMessage(msg.documentWithCaptionMessage.message);
    if (msg.editedMessage) return extractRealMessage(msg.editedMessage.message);
    if (msg.botForwardedMessage) return extractRealMessage(msg.botForwardedMessage.message);
    if (msg.deviceSentMessage) return extractRealMessage(msg.deviceSentMessage.message);
    return msg;
}

function getMessageType(message) {
    if (!message || typeof message !== 'object') return null;
    const metadata = new Set(['messageContextInfo', 'senderKeyDistributionMessage']);
    return Object.keys(message).find(key => !metadata.has(key) && message[key] != null) || null;
}

function getInteractiveMedia(message) {
    const header = message?.interactiveMessage?.header;
    if (!header || typeof header !== 'object') return null;

    for (const type of ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage']) {
        if (header[type] && typeof header[type] === 'object') {
            return { type, content: header[type] };
        }
    }

    return null;
}

function findQuoteContext(value, seen = new Set()) {
    if (!value || typeof value !== 'object' || seen.has(value)) return null;
    seen.add(value);

    if (value.contextInfo?.quotedMessage) return value.contextInfo;
    if (value.messageContextInfo?.quotedMessage) return value.messageContextInfo;

    for (const [key, child] of Object.entries(value)) {
        if (key === 'quotedMessage') continue;
        const context = findQuoteContext(child, seen);
        if (context) return context;
    }
    return null;
}

export function smsg(EliteProTech, m) {
    if (!m || typeof m !== 'object') return Promise.resolve(m);
    let task = smsgCache.get(m);
    if (!task) {
        task = parseMessage(EliteProTech, m);
        smsgCache.set(m, task);
    }
    return task;
}

async function parseMessage(EliteProTech, m) {
    if (m.key) {
        m.id = m.key.id;
        m.isBaileys = m.id.startsWith('BAE5') && m.id.length === 16;
        m.chat = m.key.remoteJidAlt || m.key.remoteJid;
        m.fromMe = m.key.fromMe;
        m.isGroup = m.chat.endsWith('@g.us');
        m.isNewsletter = m.chat.endsWith('@newsletter');
        m.isDM = !m.isGroup && !m.isNewsletter;

        const rawSender = m.key.participantAlt || m.key.participant || m.chat;
        m.sender = EliteProTech.decodeJid(m.fromMe && EliteProTech.user.id || rawSender || '');

        let groupMetadata = null;
        if (m.isGroup) {
            groupMetadata = await getGroupMetadata(EliteProTech, m.chat);
        }

        if (m.chat.endsWith('@lid') && !m.isGroup) {
            m.chat = EliteProTech.decodeJid(await EliteProTech.resolveLidToJid(m.chat));
        }

        if (m.sender.endsWith('@lid')) {
            m.senderLid = m.sender;
            if (m.isGroup) {
                const p = groupMetadata?.participants?.find(u => u.id === m.sender);
                m.sender = EliteProTech.decodeJid(
                    p?.phoneNumber || await EliteProTech.resolveLidToJid(m.sender)
                );
            } else {
                m.sender = EliteProTech.decodeJid(
                    await EliteProTech.resolveLidToJid(m.sender)
                );
            }
        }

        const owners = getOwners();
        const senderNumber = m.sender.split('@')[0];
        const botNumber = EliteProTech.decodeJid(EliteProTech.user.id).split('@')[0];
        const participants = groupMetadata?.participants || [];
        const senderIds = [m.sender, m.senderLid, m.key.participant, m.key.participantAlt]
            .filter(Boolean)
            .map(id => EliteProTech.decodeJid(id));
        const senderParticipant = m.isGroup
            ? participants.find(participant => {
                const ids = [participant.id, participant.lid, participant.phoneNumber]
                    .filter(Boolean)
                    .map(id => EliteProTech.decodeJid(id));
                return senderIds.some(candidate => ids.includes(candidate));
            })
            : null;
        const ownerCandidates = [
            m.sender,
            m.senderLid,
            senderNumber,
            senderParticipant?.id,
            senderParticipant?.lid,
            senderParticipant?.phoneNumber,
            senderParticipant?.phoneNumber?.split('@')[0]
        ].filter(Boolean);
        m.isOwner = ownerCandidates.some(candidate => owners.includes(candidate)) || senderNumber === botNumber;

        if (m.isGroup) {
            const matchParticipant = (...candidates) => {
                const ids = new Set(candidates.filter(Boolean).flatMap(id => [id, EliteProTech.decodeJid(id)]));
                return participants.find(p => [p.id, p.lid, p.phoneNumber]
                    .filter(Boolean)
                    .some(id => ids.has(id) || ids.has(EliteProTech.decodeJid(id))));
            };

            const adminParticipant = senderParticipant || matchParticipant(m.sender, m.key.participant, m.key.participantAlt);
            m.isAdmin = adminParticipant?.admin === 'admin' || adminParticipant?.admin === 'superadmin';

            const botId = EliteProTech.decodeJid(EliteProTech.user.id);
            const botLid = EliteProTech.user.lid ? EliteProTech.decodeJid(EliteProTech.user.lid) : null;
            const botParticipant = matchParticipant(botId, botLid);
            m.isBotAdmin = botParticipant?.admin === 'admin' || botParticipant?.admin === 'superadmin';
        } else {
            m.isAdmin = false;
            m.isBotAdmin = false;
        }
    }

    if (m.message) {
        const messageContent = extractRealMessage(m.message);
        m.mtype = getMessageType(messageContent);
        if (!m.mtype) {
            m.reply = (text, chatId, options) => EliteProTech.reply(chatId ? chatId : m.chat, text, m, options);
            return m;
        }
        m.msg = messageContent[m.mtype] ?? {};
        let text = m.msg.text || m.msg.caption || m.message.conversation || m.msg.contentText || m.msg.selectedDisplayText || m.msg.title || m.msg.body?.text || m.msg.header?.title || '';
        m.text = typeof m.msg === 'string' ? m.msg : text;
        m.download = (saveToFile = false) => EliteProTech.downloadM(m, m.mtype.replace(/Message/i, ''), saveToFile);
        m.mimetype = m.msg?.mimetype;

        let mentioned = [];
        if (m.msg?.contextInfo?.mentionedJid) {
            mentioned = m.msg.contextInfo.mentionedJid;
        } else if (m.message?.[m.mtype]?.contextInfo?.mentionedJid) {
            mentioned = m.message[m.mtype].contextInfo.mentionedJid;
        }
        m.mentionedJid = mentioned.map(jid => EliteProTech.decodeJid(jid));

        const contexts = [m.msg?.contextInfo, m.msg?.messageContextInfo].filter(Boolean);
        const quoteContext = findQuoteContext(messageContent) || findQuoteContext(m.message);
        let quotedRaw = quoteContext?.quotedMessage || null;

        m.quoteDebug = {
            mtype: m.mtype,
            contentKeys: Object.keys(messageContent || {}),
            contextCount: contexts.length,
            hasQuotedMessage: Boolean(quotedRaw),
            stanzaId: quoteContext?.stanzaId || null,
            participant: quoteContext?.participant || null
        };

        if (!quotedRaw && m.msg?.botForwardedMessage) {
            const botMsg = m.msg.botForwardedMessage.message;
            if (botMsg?.richResponseMessage?.contextInfo?.quotedMessage) {
                quotedRaw = botMsg.richResponseMessage.contextInfo.quotedMessage;
            }
        }

        if (quotedRaw) {
            let realQuoted = extractRealMessage(quotedRaw);
            if (!realQuoted) {
                m.quoted = null;
            } else {
                const containerType = getMessageType(realQuoted);
                const interactiveMedia = containerType === 'interactiveMessage'
                    ? getInteractiveMedia(realQuoted)
                    : null;
                const type = interactiveMedia?.type || containerType;
                const quotedContent = interactiveMedia?.content || realQuoted[containerType];
                if (!type || !quotedContent) {
                    m.quoted = null;
                } else {
                    let quotedObj = {};
                    if (typeof quotedContent === 'string') {
                        quotedObj = { text: quotedContent };
                    } else if (quotedContent && typeof quotedContent === 'object') {
                        quotedObj = { ...quotedContent };
                    } else {
                        quotedObj = { text: '' };
                    }

                    quotedObj.containerMtype = containerType;
                    quotedObj.mtype = type;
                    quotedObj.msg = quotedContent;
                    quotedObj.message = realQuoted;
                    if (quotedContent.mimetype) quotedObj.mimetype = quotedContent.mimetype;
                    quotedObj.rawMessage = quotedRaw;
                    quotedObj.id = quoteContext?.stanzaId || null;
                    quotedObj.chat = quoteContext?.remoteJid || m.chat;
                    quotedObj.sender = EliteProTech.decodeJid(quoteContext?.participant);
                    quotedObj.participant = quoteContext?.participant || null;

                    if (quotedObj.sender?.endsWith('@lid')) {
                        if (m.isGroup) {
                            const meta = await getGroupMetadata(EliteProTech, m.chat);
                            const p = meta?.participants?.find(u => u.id === quotedObj.sender);
                            quotedObj.sender = EliteProTech.decodeJid(
                                p?.phoneNumber || await EliteProTech.resolveLidToJid(quotedObj.sender)
                            );
                        } else {
                            quotedObj.sender = EliteProTech.decodeJid(
                                await EliteProTech.resolveLidToJid(quotedObj.sender)
                            );
                        }
                    }

                    quotedObj.fromMe = areJidsSameUser(quotedObj.sender, EliteProTech.decodeJid(EliteProTech.user.id));
                    quotedObj.isBaileys = Boolean(quotedObj.id?.startsWith('BAE5') && quotedObj.id.length === 16);
                    quotedObj.text = quotedObj.text || quotedObj.caption || quotedObj.body?.text || quotedObj.header?.title || '';
                    quotedObj.fakeObj = {
                        key: {
                            remoteJid: quotedObj.chat,
                            fromMe: quotedObj.fromMe,
                            id: quotedObj.id,
                            participant: quotedObj.participant || undefined
                        },
                        message: realQuoted,
                        rawMessage: quotedRaw
                    };
                    quotedObj.reply = (text, chatId, options) => EliteProTech.reply(chatId ? chatId : m.chat, text, m.quoted, options);
                    quotedObj.download = (saveToFile = false) => EliteProTech.downloadM(quotedObj, quotedObj.mtype.replace(/Message/i, ''), saveToFile);
                    quotedObj.delete = () => EliteProTech.sendMessage(m.chat, { delete: quotedObj.fakeObj.key });

                    m.quoted = quotedObj;
                }
            }
        } else {
            m.quoted = null;
        }
    }
    m.reply = (text, chatId, options) => EliteProTech.reply(chatId ? chatId : m.chat, text, m, options);
    return m;
}

export function bind(EliteProTech) {
    if (!EliteProTech.chats) EliteProTech.chats = {};
    if (!EliteProTech.contacts) EliteProTech.contacts = {};

    function updateNameToDb(contacts) {
        if (!contacts) return;
        try {
            contacts = contacts.contacts || contacts;
            for (const contact of contacts) {
                const id = EliteProTech.decodeJid(contact.id);
                if (!id || id === 'status@broadcast') continue;

                let chats = EliteProTech.chats[id];
                if (!chats) chats = EliteProTech.chats[id] = { ...contact, id };
                EliteProTech.chats[id] = {
                    ...chats,
                    ...contact,
                    ...(id.endsWith('@g.us') ?
                        { subject: contact.subject || contact.name || chats.subject || '' } :
                        { name: contact.notify || contact.name || chats.name || chats.notify || '' })
                };

                EliteProTech.contacts[id] = {
                    ...EliteProTech.contacts[id],
                    ...contact
                };
            }
        } catch (e) {}
        trimObjectCache(EliteProTech.contacts, CONTACT_CACHE_LIMIT, [EliteProTech.user?.id]);
        trimObjectCache(EliteProTech.chats, CHAT_CACHE_LIMIT);
    }

    EliteProTech.ev.on('contacts.upsert', updateNameToDb);
    EliteProTech.ev.on('contacts.update', updateNameToDb);
    EliteProTech.ev.on('contacts.set', updateNameToDb);
    EliteProTech.ev.on('groups.update', updateNameToDb);

    EliteProTech.ev.on('messages.reaction', (reactions) => {
        try {
            for (const reaction of reactions) {
                if (reaction.key?.participant) {
                    const jid = EliteProTech.decodeJid(reaction.key.participant);
                    if (jid && !EliteProTech.contacts[jid]) {
                        EliteProTech.contacts[jid] = { id: jid };
                    }
                }
            }
        } catch (e) {}
        trimObjectCache(EliteProTech.contacts, CONTACT_CACHE_LIMIT, [EliteProTech.user?.id]);
    });

    EliteProTech.ev.on('chats.set', ({ chats }) => {
        try {
            for (let { id, name, readOnly } of chats) {
                id = EliteProTech.decodeJid(id);
                if (!id || id === 'status@broadcast') continue;
                const isGroup = id.endsWith('@g.us');
                let localChats = EliteProTech.chats[id];
                if (!localChats) localChats = EliteProTech.chats[id] = { id };
                localChats.isChats = !readOnly;
                if (name) localChats[isGroup ? 'subject' : 'name'] = name;
                if (isGroup) {
                    const metadata = groupMetadataCache.get(id)?.data;
                    if (metadata) {
                        if (name || metadata.subject) localChats.subject = name || metadata.subject;
                        localChats.metadata = metadata;
                    }
                }
            }
        } catch (e) {}
        trimObjectCache(EliteProTech.chats, CHAT_CACHE_LIMIT);
    });

    EliteProTech.ev.on('group-participants.update', async function updateParticipantsToDb(update = {}) {
        try {
            let { id } = update;
            if (!id) return;
            id = EliteProTech.decodeJid(id);
            if (id === 'status@broadcast') return;
            if (!(id in EliteProTech.chats)) EliteProTech.chats[id] = { id };
            const localChats = EliteProTech.chats[id];
            localChats.isChats = true;
            const groupMetadata = await getGroupMetadata(EliteProTech, id, true);
            if (!groupMetadata) return;
            localChats.subject = groupMetadata.subject;
            localChats.metadata = groupMetadata;
            trimObjectCache(EliteProTech.chats, CHAT_CACHE_LIMIT);
        } catch (error) {
            console.warn('[EVENT] Group participant cache update failed:', error?.message || error);
        }
    });

    if (EliteProTech.user) {
        EliteProTech.contacts[EliteProTech.user.id] = {
            id: EliteProTech.user.id,
            name: EliteProTech.user.name,
            notify: EliteProTech.user.name
        };
    }
}

export async function sendNotification(EliteProTech, m, title, body) {
    const textMessage = title ? `*${title}*\n\n${body}` : body
    const quotedMessage = {
        key: {
            remoteJid: 'status@broadcast',
            fromMe: false,
            id: 'EliteProTech',
            participant: '13135550002@s.whatsapp.net'
        },
        message: {
            locationMessage: {
                degreesLatitude: -6.200000,
                degreesLongitude: 106.816666,
                name: 'ELITE-PRO-V2',
                address: 'EliteProTech',
                jpegThumbnail: null
            }
        }
    }
    const msg = await generateWAMessage(
        m.chat,
        { text: textMessage },
        {
            userJid: EliteProTech.user.id,
            quoted: quotedMessage
        }
    )
    await EliteProTech.relayMessage(msg.key.remoteJid, msg.message, {
        messageId: msg.key.id
    })
}
