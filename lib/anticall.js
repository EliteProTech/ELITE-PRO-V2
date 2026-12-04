import { readDatabaseJson, writeDatabaseJson } from './persistence.js'

const defaults = {
    action: 'off',
    scope: 'all',
    numbers: [],
    groups: []
}

export const getAntiCallSettings = () => {
    try {
        const saved = readDatabaseJson('anticall.json', {})
        return {
            ...defaults,
            ...saved,
            numbers: Array.isArray(saved.numbers) ? saved.numbers : [],
            groups: Array.isArray(saved.groups) ? saved.groups : []
        }
    } catch {
        return { ...defaults }
    }
}

export const setAntiCallSettings = changes => {
    const settings = { ...getAntiCallSettings(), ...changes }
    writeDatabaseJson('anticall.json', settings)
    return settings
}
