// 로어북 데이터: 어디에 연결됐는지, 읽기·저장, 이름 변경·삭제 같은 책 단위 작업.

import {
    world_names, world_info, selected_world_info, METADATA_KEY, worldInfoCache, world_info_position,
    loadWorldInfo, saveWorldInfo, updateWorldInfoList, deleteWorldInfo, createNewWorldInfo, importWorldInfo,
    showWorldEditor, reloadEditor, charSetAuxWorlds, getFreeWorldName, parseRegexFromString,
    setWIOriginalDataValue, originalWIDataKeyMap, newWorldInfoEntryTemplate,
} from '../../../../world-info.js';
import { download, getSanitizedFilename, getCharaFilename } from '../../../../utils.js';
import { settings, saveSettings } from './settings.js';

export const ctx = () => SillyTavern.getContext();
export const bookNames = () => world_names ?? [];

export function escapeHtml(text) {
    return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------- 연결 ----------

const fileOf = character => getCharaFilename(null, { manualAvatarKey: character?.avatar });
const hasChat = () => !!ctx().getCurrentChatId?.();

/** 지금 1:1 채팅 중인 캐릭터. 그룹이거나 없으면 null */
export function currentCharacter() {
    const c = ctx();
    return c.groupId ? null : c.characters[c.characterId] ?? null;
}

function collect(add) {
    return (book, label) => {
        if (!book) return;
        if (!add.has(book)) add.set(book, []);
        if (!add.get(book).includes(label)) add.get(book).push(label);
    };
}

/** 지금 채팅에 걸린 로어북 → 걸린 곳 */
export function activeLinks() {
    const c = ctx();
    const map = new Map();
    const add = collect(map);
    if (hasChat()) add(c.chatMetadata?.[METADATA_KEY], '채팅');
    const members = c.groupId
        ? (c.groups.find(g => g.id == c.groupId)?.members ?? []).map(avatar => c.characters.find(ch => ch.avatar === avatar))
        : [c.characters[c.characterId]];
    for (const character of members.filter(Boolean)) {
        add(character.data?.extensions?.world, '캐릭터');
        for (const book of world_info.charLore?.find(e => e.name === fileOf(character))?.extraBooks ?? []) add(book, '캐릭터');
    }
    add(c.powerUserSettings?.persona_description_lorebook, '페르소나');
    for (const book of selected_world_info ?? []) add(book, '전역');
    return map;
}

/** 지금 채팅과 상관없이 전역·모든 캐릭터·모든 페르소나에 연결된 곳. 다른 채팅의 연결은 채팅 파일을 다 열어야 알 수 있어 뺀다 */
export function allLinks() {
    const c = ctx();
    const map = new Map();
    const add = collect(map);
    for (const [book, labels] of activeLinks()) labels.filter(l => l !== '캐릭터' && l !== '페르소나').forEach(l => add(book, l));
    for (const character of c.characters ?? []) add(character.data?.extensions?.world, character.name);
    for (const lore of world_info.charLore ?? []) {
        const name = c.characters?.find(ch => fileOf(ch) === lore.name)?.name ?? lore.name;
        for (const book of lore.extraBooks ?? []) add(book, name);
    }
    add(c.powerUserSettings?.persona_description_lorebook, '페르소나');
    for (const persona of Object.values(c.powerUserSettings?.persona_descriptions ?? {})) add(persona?.lorebook, '페르소나');
    return map;
}

export const isGlobal = name => (selected_world_info ?? []).includes(name);

export function setGlobal(names, on) {
    const select = document.getElementById('world_info');
    for (const option of select.options) {
        const book = bookNames()[Number(option.value)];
        if (option.value !== '' && names.includes(book)) option.selected = on;
    }
    $(select).trigger('change');
}

export const chatBook = () => hasChat() ? ctx().chatMetadata?.[METADATA_KEY] || '' : null;

export async function setChatBook(name) {
    const meta = ctx().chatMetadata;
    if (name) meta[METADATA_KEY] = name;
    else delete meta[METADATA_KEY];
    $('.chat_lorebook_button').toggleClass('world_set', !!name);
    await ctx().saveMetadata();
}

export function characterLink(name) {
    const character = currentCharacter();
    if (!character) return null;
    const extra = world_info.charLore?.find(e => e.name === fileOf(character))?.extraBooks ?? [];
    return { primary: character.data?.extensions?.world === name, extra: extra.includes(name) };
}

/** 캐릭터 카드의 기본 로어북은 건드리지 않고 '추가 로어북'으로만 넣고 뺀다 */
export function setCharacterExtra(name, on) {
    const file = fileOf(currentCharacter());
    const extra = world_info.charLore?.find(e => e.name === file)?.extraBooks ?? [];
    charSetAuxWorlds(file, on ? [...new Set([...extra, name])] : extra.filter(b => b !== name));
}

// ---------- 읽기 ----------

/** 캐시를 복제하지 않고 들여다본다. 읽기만 할 것 */
export const peek = name => Map.prototype.get.call(worldInfoCache, name);

export async function loadForRead(name) {
    if (!worldInfoCache.has(name)) await loadWorldInfo(name);
    return peek(name);
}

export async function forEachBook(names, limit, work, stopped = () => false) {
    let next = 0;
    const worker = async () => {
        while (next < names.length && !stopped()) {
            const name = names[next++];
            let data = null;
            try {
                data = await loadForRead(name);
            } catch (error) {
                console.warn('[Lorebook Editor] 로어북을 읽지 못했습니다', name, error);
            }
            if (!stopped()) work(name, data);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, names.length) }, worker));
}

export const entriesOf = data => Object.values(data?.entries ?? {}).filter(e => e && typeof e === 'object' && !Array.isArray(e));

/** 편집용 사본. 빠진 필수 칸만 채운다 */
export async function openBookData(name) {
    const data = await loadWorldInfo(name);
    if (!data?.entries) return null;
    for (const entry of entriesOf(data)) {
        if (!Array.isArray(entry.key)) entry.key = [];
        if (!Array.isArray(entry.keysecondary)) entry.keysecondary = [];
        entry.displayIndex ??= entry.uid;
    }
    return data;
}

// ---------- 저장 ----------

const ownSaves = new WeakSet();
export const isOwnSave = data => ownSaves.has(data);

/** ST 의 저장 디바운스는 책을 가리지 않고 하나뿐이라, 책을 빨리 바꾸면 앞 책 저장이 사라진다. 그래서 디바운스는 직접 한다 */
export class Saver {
    #timer = null;
    #pending = null;
    #chain = Promise.resolve();
    touched = new Set();

    constructor(onState) {
        this.onState = onState;
    }

    get dirty() {
        return !!this.#pending;
    }

    schedule(name, data) {
        this.#pending = { name, data };
        this.onState('dirty');
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => this.flush(), 700);
    }

    discard() {
        clearTimeout(this.#timer);
        this.#pending = null;
    }

    flush() {
        clearTimeout(this.#timer);
        const job = this.#pending;
        if (!job) return this.#chain;
        this.#pending = null;
        this.onState('saving');
        const copy = structuredClone(job.data);
        ownSaves.add(copy);
        this.#chain = this.#chain.then(async () => {
            try {
                await saveWorldInfo(job.name, copy, true);
                this.touched.add(job.name);
                if (!this.#pending) this.onState('saved');
            } catch (error) {
                console.error('[Lorebook Editor] 저장 실패', error);
                // 그새 새 편집이 없으면 다시 저장할 수 있게 되돌려 둔다
                this.#pending ??= job;
                this.onState('error');
            }
        });
        return this.#chain;
    }

    /** 기본 편집기가 같은 책을 띄워 두었으면 새 내용으로 다시 그린다 */
    syncNative() {
        for (const name of this.touched) reloadEditor(name);
        this.touched.clear();
    }
}

const EXTRA_KEYS = {
    outletName: 'extensions.outlet_name',
    group: 'extensions.group',
    characterFilter: 'character_filter',
};

/** 값을 바꾸고, 캐릭터 카드에서 온 책이면 원본(originalData)에도 같은 값을 적는다 */
export function setField(data, entry, field, value) {
    entry[field] = value;
    if (field === 'disable') {
        setWIOriginalDataValue(data, entry.uid, 'enabled', !value);
        return;
    }
    if (field === 'position') setWIOriginalDataValue(data, entry.uid, 'position', value === 0 ? 'before_char' : 'after_char');
    const key = EXTRA_KEYS[field] ?? originalWIDataKeyMap[field];
    if (key) setWIOriginalDataValue(data, entry.uid, key, value);
}

// ---------- 책 단위 작업 ----------

function moveMeta(from, to) {
    const s = settings();
    s.pins = s.pins.flatMap(n => n === from ? (to ? [to] : []) : [n]);
    if (to && s.recent[from]) s.recent[to] = s.recent[from];
    delete s.recent[from];
    saveSettings();
}

export function touchRecent(name) {
    const s = settings();
    s.recent[name] = Date.now();
    saveSettings();
}

export function togglePins(names, on) {
    const s = settings();
    s.pins = on ? [...new Set([...s.pins, ...names])] : s.pins.filter(n => !names.includes(n));
    saveSettings();
}

const sameName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/** 파일 이름으로 쓸 수 있게 다듬고 겹치는지 본다 */
export async function checkNewName(raw) {
    const name = String(await getSanitizedFilename(raw.trim()) ?? '').trim();
    if (!name) return { error: '쓸 수 있는 이름을 입력해 주세요.' };
    const same = bookNames().find(n => sameName(n, name));
    if (same) return { error: `'${same}' 로어북이 이미 있어요.` };
    return { name };
}

export async function createBook(name) {
    await createNewWorldInfo(name);
    return bookNames().includes(name);
}

export async function importBook(file) {
    const before = new Set(bookNames());
    await importWorldInfo(file);
    return bookNames().find(n => !before.has(n)) ?? null;
}

export async function duplicateBook(name) {
    const copy = getFreeWorldName(name);
    await saveWorldInfo(copy, await loadWorldInfo(name), true);
    await updateWorldInfoList();
    return copy;
}

/**
 * 이름 변경은 캐릭터·페르소나·채팅 연결까지 옮겨야 하는데 ST 가 그 함수를 내보내지 않는다.
 * 기본 편집기에 책을 띄운 뒤 이름 변경 버튼의 처리기를 그대로 부른다.
 */
export async function renameBook(name) {
    const before = new Set(bookNames());
    document.getElementById('world_editor_select').value = String(bookNames().indexOf(name));
    await showWorldEditor(name);
    const button = document.getElementById('world_popup_name_button');
    const handler = $._data(button, 'events')?.click?.[0]?.handler;
    if (!handler) throw new Error('이름 변경 버튼을 찾지 못했습니다');
    await handler.call(button, $.Event('click'));
    if (bookNames().includes(name)) return null;
    const renamed = bookNames().find(n => !before.has(n)) ?? null;
    moveMeta(name, renamed);
    return renamed;
}

export async function deleteBook(name) {
    if (!await deleteWorldInfo(name)) return false;
    if (world_info.charLore) {
        world_info.charLore = world_info.charLore
            .map(lore => ({ ...lore, extraBooks: (lore.extraBooks ?? []).filter(b => b !== name) }))
            .filter(lore => lore.extraBooks.length);
    }
    if (hasChat() && ctx().chatMetadata?.[METADATA_KEY] === name) await setChatBook('');
    moveMeta(name, null);
    return true;
}

export async function exportBooks(names) {
    for (const name of names) {
        const data = await loadForRead(name);
        if (data) download(JSON.stringify(data), `${name}.json`, 'application/json');
        // 연달아 부르면 브라우저가 뒤쪽 내려받기를 버린다
        if (names.length > 1) await new Promise(resolve => setTimeout(resolve, 300));
    }
}

// ---------- 엔트리 표시 ----------

export const POSITIONS = [
    ['0', '캐릭터 앞', '↑Char'], ['1', '캐릭터 뒤', '↓Char'],
    ['5', '예시 대화 앞', '↑EM'], ['6', '예시 대화 뒤', '↓EM'],
    ['2', '작가 노트 앞', '↑AN'], ['3', '작가 노트 뒤', '↓AN'],
    ['4:0', '깊이 지정 · 시스템', '@D'], ['4:1', '깊이 지정 · 유저', '@D'], ['4:2', '깊이 지정 · 캐릭터', '@D'],
    ['7', '아웃렛', '➡️'],
];

export const positionValue = entry => entry.position === world_info_position.atDepth ? `4:${entry.role ?? 0}` : String(entry.position ?? 0);

export function positionText(entry) {
    if (entry.position === world_info_position.atDepth) return `깊이 ${entry.depth ?? 4}`;
    if (entry.position === world_info_position.outlet) return `아웃렛 ${entry.outletName || '(이름 없음)'}`;
    return POSITIONS.find(p => p[0] === positionValue(entry))?.[1] ?? '';
}

export const stateOf = entry => entry.constant ? 'constant' : entry.vectorized ? 'vectorized' : 'normal';
export const titleOf = entry => entry.comment?.trim() || entry.key?.filter(Boolean).join(', ') || `제목 없음 #${entry.uid}`;

/** 정규식 키 판정. ST 와 같은 함수로 본다 → 'regex' | 'broken' | 'text' */
export function keyKind(key) {
    if (parseRegexFromString(key)) return 'regex';
    return /^\/[\w\W]+\/[a-z]*$/i.test(key) ? 'broken' : 'text';
}

export function sortEntries(list, sort) {
    const rank = e => e.disable ? 2 : e.constant ? 0 : 1;
    const primary = {
        priority: (a, b) => rank(a) - rank(b),
        custom: (a, b) => a.displayIndex - b.displayIndex,
        title: (a, b) => titleOf(a).localeCompare(titleOf(b)),
        order: () => 0,
        length: (a, b) => (b.content?.length ?? 0) - (a.content?.length ?? 0),
        newest: (a, b) => b.uid - a.uid,
    }[sort] ?? (() => 0);
    return list.sort((a, b) => primary(a, b) || (b.order - a.order) || (a.uid - b.uid));
}

export const defaultOf = field => newWorldInfoEntryTemplate[field];

// ---------- 캐릭터·태그 제한 ----------

/** 제한에 고를 수 있는 캐릭터. id 는 ST 가 필터에 적는 값(확장자 뺀 카드 파일 이름), twin 은 이름이 같은 카드가 더 있는지 */
export function filterPeople() {
    const { characters = [], tags = [], tagMap = {} } = ctx();
    const labels = new Map(tags.map(tag => [tag.id, tag.name]));
    const same = new Map();
    for (const c of characters) same.set(c.name, (same.get(c.name) ?? 0) + 1);
    return characters.map(c => ({
        id: getCharaFilename(null, { manualAvatarKey: c.avatar }),
        name: c.name,
        image: c.avatar,
        twin: same.get(c.name) > 1,
        creator: c.data?.creator || '',
        version: c.data?.character_version || '',
        tagIds: tagMap[c.avatar] ?? [],
        tags: (tagMap[c.avatar] ?? []).map(id => labels.get(id)).filter(Boolean),
    }));
}
