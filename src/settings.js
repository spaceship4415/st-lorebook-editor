// 확장 설정(고정, 최근 연 시각, 정렬, 탭에서 바로 열기). ST 의 settings.json 에는 아무것도 쓰지 않고
// 사용자 폴더의 user/files/st-lorebook-editor.json 파일 하나에만 둔다. 확장을 지우면 이 파일도 지운다.

const FILE = 'st-lorebook-editor.json';
const PATH = `/user/files/${FILE}`;
const DEFAULTS = { pins: [], recent: {}, bookSort: 'recent', entrySort: 'priority', openFromTab: true };

let current = structuredClone(DEFAULTS);
// 읽기에 실패했으면 false. 이때 저장하면 남아 있는 파일을 빈 값으로 덮어쓰게 된다
let writable = false;
let removed = false;
let timer = null;

const post = (url, body) => fetch(url, {
    method: 'POST',
    headers: SillyTavern.getContext().getRequestHeaders(),
    body: JSON.stringify(body),
});

export const settings = () => current;

/** 편집기를 열 때마다 다시 읽는다. PC 와 휴대폰을 번갈아 써도 서로의 설정을 본다 */
export async function loadSettings() {
    if (timer) await writeNow();
    try {
        const check = await post('/api/files/verify', { urls: [PATH] });
        if (!check.ok) throw new Error(`verify ${check.status}`);
        let saved = {};
        if ((await check.json())[PATH]) {
            const response = await fetch(PATH, { cache: 'no-store' });
            if (!response.ok) throw new Error(`read ${response.status}`);
            saved = await response.json();
        }
        current = { ...structuredClone(DEFAULTS), ...saved };
        writable = true;
    } catch (error) {
        console.warn('[Lorebook Editor] 설정 파일을 읽지 못했습니다. 이번에는 설정을 저장하지 않습니다', error);
        writable = false;
    }
}

async function writeNow() {
    clearTimeout(timer);
    timer = null;
    if (!writable || removed) return;
    const bytes = new TextEncoder().encode(JSON.stringify(current, null, 2));
    const data = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
    try {
        const response = await post('/api/files/upload', { name: FILE, data });
        if (!response.ok) throw new Error(`write ${response.status}`);
    } catch (error) {
        console.warn('[Lorebook Editor] 설정을 저장하지 못했습니다', error);
    }
}

export function saveSettings() {
    clearTimeout(timer);
    timer = setTimeout(writeNow, 400);
}

export const flushSettings = () => timer ? writeNow() : undefined;

/** 확장 삭제·데이터 정리 때 ST 가 부른다 (manifest.json 의 hooks) */
export async function removeSettings({ forever }) {
    clearTimeout(timer);
    timer = null;
    removed = forever;
    current = structuredClone(DEFAULTS);
    const response = await post('/api/files/delete', { path: PATH });
    if (!response.ok && response.status !== 404) console.warn('[Lorebook Editor] 설정 파일을 지우지 못했습니다', response.status);
}
