// 엔트리 편집 탭 4개: 내용 · 발동 · 삽입 · 고급.

import { ctx, escapeHtml as esc, entriesOf, stateOf, positionValue, filterPeople, keyKind, defaultOf, POSITIONS } from './data.js';
import { icon, avatar, toggle, options } from './view.js';
import { filterSheet, globalSheet } from './sheets.js';
import { getGlobal } from './global.js';
import { splitKeywordsAndRegexes } from '../../../../world-info.js';
import { getTokenCountAsync } from '../../../../tokenizers.js';

const TABS = [['content', '내용'], ['trigger', '발동'], ['insert', '삽입'], ['advanced', '고급']];
const STATES = [['normal', '키워드'], ['constant', '상시'], ['vectorized', '벡터']];
const LOGIC = [['0', '하나라도 있으면'], ['3', '모두 있으면'], ['1', '하나라도 없으면'], ['2', '모두 없으면']];
const TRIGGERS = [['normal', '일반'], ['continue', '이어쓰기'], ['impersonate', '대필'], ['swipe', '스와이프'], ['regenerate', '재생성'], ['quiet', '백그라운드']];
const TRI = [['null', '전역 설정 따름'], ['true', '예'], ['false', '아니요']];
/** '전역 설정 따름' 에 지금 전역 값을 붙인다 */
const tri = (id, on, off) => [['null', `전역 설정 따름 (지금: ${getGlobal(id) ? on : off})`], ...TRI.slice(1)];
const SOURCES = [['matchPersonaDescription', '페르소나 설명'], ['matchCharacterDescription', '캐릭터 설명'], ['matchCharacterPersonality', '캐릭터 성격'], ['matchCharacterDepthPrompt', '캐릭터 노트'], ['matchScenario', '시나리오'], ['matchCreatorNotes', '제작자 노트']];

const ADVANCED_FIELDS = ['excludeRecursion', 'preventRecursion', 'delayUntilRecursion', 'ignoreBudget', 'group', 'groupOverride', 'groupWeight', 'useGroupScoring', 'sticky', 'cooldown', 'delay', 'triggers', 'automationId', ...SOURCES.map(s => s[0])];

const COPY_LABEL = `${icon('fa-copy')}복사`;

const GLOBAL_BUTTON = `<button type="button" class="lbed-secondary lbed-global" data-global>${icon('fa-globe')}전역 설정 보기</button>`;

const listOf = value => Array.isArray(value) ? value : [];

/** 고급 탭에서 기본값과 다른 항목 수. 숨은 설정을 놓치지 않게 탭에 적는다 */
function advancedCount(entry) {
    const filter = entry.characterFilter;
    const filtered = filter && (filter.isExclude || filter.names?.length || filter.tags?.length) ? 1 : 0;
    return filtered + ADVANCED_FIELDS.filter(field => {
        const value = entry[field];
        if (value === undefined) return false;
        if (Array.isArray(value)) return value.length > 0;
        // 0, false, null, '' 는 모두 '안 씀'으로 같다
        return (value || 0) !== (defaultOf(field) || 0);
    }).length;
}

// ---------- 조각 ----------

const field = (label, control, note = '') => `<label class="lbed-field"><span>${label}${note ? `<small>${note}</small>` : ''}</span>${control}</label>`;
const text = (name, value, placeholder = '', extra = '') => `<input type="text" class="lbed-input" data-field="${name}" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}" autocomplete="off" ${extra}>`;
const number = (name, value, { min = 0, max = 999999, placeholder = '', empty = 'null' } = {}) => `<input type="number" inputmode="numeric" class="lbed-input lbed-number" data-field="${name}" data-type="number" data-empty="${empty}" min="${min}" max="${max}" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}">`;
const select = (name, items, value, type = '') => `<select class="lbed-input" data-field="${name}" data-type="${type}">${options(items, value)}</select>`;
const check = (name, entry, label, note = '') => `<div class="lbed-check"><span>${label}${note ? `<small>${note}</small>` : ''}</span>${toggle(`data-field="${name}" data-type="boolean"`, !!entry[name], label)}</div>`;
const segment = (name, items, value) => `<div class="lbed-segment">${items.map(([id, label]) => `<label data-state="${id}"><input type="radio" name="lbed-${name}" data-field="${name}" data-type="state" value="${id}" ${id === value ? 'checked' : ''}><span><i class="lbed-dot" aria-hidden="true"></i>${label}</span></label>`).join('')}</div>`;
const suggest = (name, values) => `<datalist id="lbed-${name}-list">${[...new Set(values.filter(Boolean))].map(v => `<option value="${esc(v)}"></option>`).join('')}</datalist>`;

function keyChips(name, entry) {
    return listOf(entry[name]).map((key, index) => {
        const kind = keyKind(key);
        const hint = { regex: '정규식', broken: '정규식 문법 오류: 글자 그대로 찾습니다', text: '' }[kind];
        return `<span class="lbed-key" data-kind="${kind}" title="${hint}"><button type="button" data-key-edit="${name}" data-index="${index}" aria-label="${esc(key)} ${hint} 고치기">${kind === 'regex' ? '<em>.*</em>' : kind === 'broken' ? icon('fa-triangle-exclamation') : ''}${esc(key)}</button><button type="button" class="lbed-key-x" data-key-remove="${name}" data-index="${index}" aria-label="${esc(key)} 지우기">${icon('fa-xmark')}</button></span>`;
    }).join('');
}

const broken = (name, entry) => listOf(entry[name]).some(key => keyKind(key) === 'broken') ? '정규식 문법이 잘못된 키워드는 글자 그대로 찾습니다.' : '';

function keyBox(name, entry, label) {
    return `
        <div class="lbed-field" data-keys="${name}">
            <span>${label}</span>
            <div class="lbed-keys">${keyChips(name, entry)}</div>
            <form class="lbed-key-form">
                <input type="text" class="lbed-input" data-key-input="${name}" placeholder="쉼표로 여러 개, /정규식/i 가능" aria-label="${label} 추가" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done">
                <button type="submit" class="lbed-secondary">추가</button>
            </form>
            <small class="lbed-warn" data-key-warn>${broken(name, entry)}</small>
        </div>`;
}

/** 지금 제한이 무슨 뜻인지. ST 는 '만' 일 때 캐릭터와 태그를 둘 다 만족해야 쓰고, '빼고' 일 때는 하나만 맞아도 뺀다 */
function filterMeaning(names, tags, isExclude) {
    if (!names.length && !tags.length) return '모든 캐릭터에게 사용해요.';
    const same = new Map();
    for (const name of names) same.set(name, (same.get(name) ?? 0) + 1);
    const listed = [...same].slice(0, 3);
    const others = names.length - listed.reduce((sum, [, count]) => sum + count, 0);
    const who = listed.map(([name, count]) => count > 1 ? `${name}(${count}명)` : name).join(', ') + (others ? ` 외 ${others}명` : '');
    const tagged = tags.length > 3 ? `고른 태그 ${tags.length}개 중 하나라도` : `${tags.map(t => `#${t}`).join(' 또는 ')} 태그가`;
    if (isExclude) {
        if (!tags.length) return `${who}만 빼고 모두에게 사용해요.`;
        if (!names.length) return `${tagged} 붙은 캐릭터만 빼고 모두에게 사용해요.`;
        return `${who}, 그리고 ${tagged} 붙은 캐릭터를 빼고 모두에게 사용해요.`;
    }
    if (!tags.length) return `${who}에게만 사용해요.`;
    if (!names.length) return `${tagged} 붙은 캐릭터에게만 사용해요.`;
    return `${who}에게만 사용해요. 단, ${tagged} 붙어 있어야 해요.`;
}

function characterFilter(entry) {
    const { names = [], tags = [], isExclude = false } = entry.characterFilter ?? {};
    const people = new Map(filterPeople().map(p => [p.id, p]));
    const labels = new Map((ctx().tags ?? []).map(tag => [tag.id, tag.name]));
    const chip = (id, label, lead = '') => `<span class="lbed-key"><span>${lead}${label}</span><button type="button" class="lbed-key-x" data-filter-remove="${esc(id)}" aria-label="빼기">${icon('fa-xmark')}</button></span>`;
    const person = name => {
        const found = people.get(name);
        if (!found) return chip(`c:${name}`, `${esc(name)} <small>없는 캐릭터</small>`);
        return chip(`c:${name}`, `${esc(found.name)}${found.twin ? ` <small>${esc(name)}</small>` : ''}`, avatar(found.image));
    };
    return `
        <div class="lbed-field" data-filter>
            <span>캐릭터·태그 제한<button type="button" class="lbed-copy" data-filter-pick>${icon('fa-plus')}고르기</button></span>
            <div class="lbed-keys">${names.map(person).join('')}${tags.map(t => chip(`t:${t}`, labels.has(t) ? `#${esc(labels.get(t))}` : '# <small>없는 태그</small>')).join('')}</div>
            <div class="lbed-check"><span>고른 대상만 빼고 사용</span>${toggle('data-filter-exclude', isExclude, '고른 대상만 빼고 사용')}</div>
            <small>${esc(filterMeaning(names.map(n => people.get(n)?.name ?? n), tags.map(t => labels.get(t) ?? '없는 태그'), isExclude))}</small>
        </div>`;
}

// [해당하는 위치 값들, 이름, 언제 쓰는지]
const POSITION_GUIDE = [
    [['0'], '캐릭터 앞', '세계관, 시대 배경, 종족처럼 바탕이 되는 설정'],
    [['1'], '캐릭터 뒤', '다른 인물, 장소, 물건 정보. 고르기 어려우면 여기'],
    [['5', '6'], '예시 대화 앞 / 뒤', '말투 예시를 더 넣을 때. 잘 안 써요'],
    [['2', '3'], '작가 노트 앞 / 뒤', '작가 노트 옆에 붙이고 싶을 때. 노트가 빠지는 차례엔 같이 빠져요'],
    [['4:0'], '깊이 지정 · 시스템', '지금 상태, 현재 장면의 규칙, AI가 자꾸 무시하는 설정'],
    [['4:1', '4:2'], '깊이 지정 · 유저 / 캐릭터', '내가 한 말이나 캐릭터가 한 말처럼 넣을 때. 특별한 경우만'],
    [['7'], '아웃렛', '프리셋의 원하는 자리에 넣을 때. 복사한 문구를 거기 붙여넣어야 나와요'],
];

const positionGuide = entry => `
    <div class="lbed-field">
        <span>언제 어떤 위치를 쓸까</span>
        <dl class="lbed-guide">${POSITION_GUIDE.map(([ids, label, when]) => `<div ${ids.includes(positionValue(entry)) ? 'aria-current="true"' : ''}><dt>${label}</dt><dd>${when}</dd></div>`).join('')}</dl>
    </div>`;

const outletMacro = entry => entry.outletName?.trim() ? `{{outlet::${entry.outletName.trim()}}}` : '';
const outletHint = entry => outletMacro(entry) ? `프리셋에 ${outletMacro(entry)} 를 넣은 자리에 나와요.` : '이름을 정하면 프리셋에 넣을 문구를 복사할 수 있어요.';

const outletBox = entry => `
    <div class="lbed-field">
        <span>아웃렛 이름<button type="button" class="lbed-copy" data-copy="outlet">${COPY_LABEL}</button></span>
        ${text('outletName', entry.outletName, '예: 인물정보', 'list="lbed-outletName-list" aria-label="아웃렛 이름"')}
        <small data-outlet-hint>${esc(outletHint(entry))}</small>
    </div>`;

// ---------- 탭 ----------

const VIEWS = {
    content: entry => `
        ${field('제목', text('comment', entry.comment, listOf(entry.key).join(', ') || '제목·메모'))}
        ${keyBox('key', entry, '키워드')}
        <div class="lbed-field lbed-grow"><span>내용<small class="lbed-tokens"></small><button type="button" class="lbed-copy" data-copy>${COPY_LABEL}</button></span><textarea class="lbed-input" data-field="content" aria-label="내용" placeholder="키워드가 나오면 AI에게 그대로 전달할 내용">${esc(entry.content)}</textarea></div>`,

    trigger: entry => `
        <div class="lbed-field"><span>발동 방식</span>${segment('state', STATES, stateOf(entry))}</div>
        ${field('확률', number('probability', entry.probability ?? 100, { max: 100, empty: 'keep' }), '%')}
        ${keyBox('keysecondary', entry, '보조 키워드')}
        ${field('보조 키워드 조건', select('selectiveLogic', LOGIC, entry.selectiveLogic ?? 0, 'integer'))}
        ${field('스캔 깊이', number('scanDepth', entry.scanDepth, { max: 1000, placeholder: `전역 설정 따름 (지금: ${getGlobal('world_info_depth')})` }), '최근 메시지 수')}
        ${field('대소문자 구분', select('caseSensitive', tri('world_info_case_sensitive', '구분함', '구분 안 함'), entry.caseSensitive ?? null, 'tri'))}
        ${field('단어 전체 일치', select('matchWholeWords', tri('world_info_match_whole_words', '켜짐', '꺼짐'), entry.matchWholeWords ?? null, 'tri'))}
        ${GLOBAL_BUTTON}`,

    insert: (entry, data) => `
        ${field('위치', select('position', POSITIONS.map(([id, label]) => [id, label]), positionValue(entry), 'position'))}
        ${entry.position === 4 ? field('깊이', number('depth', entry.depth ?? 4, { max: 10000, empty: 'keep' }), '작을수록 강함, 0이 맨 끝') : ''}
        ${entry.position === 7 ? outletBox(entry) + suggest('outletName', entriesOf(data).map(e => e.outletName)) : ''}
        ${field('순서', number('order', entry.order ?? 100, { min: -999999, empty: 'keep' }), '클수록 우선')}
        ${positionGuide(entry)}`,

    advanced: (entry, data) => `
        <h4>재귀</h4>
        ${check('excludeRecursion', entry, '재귀로 발동 안 함', '다른 엔트리 내용에 키워드가 있어도 무시')}
        ${check('preventRecursion', entry, '재귀 일으키지 않음', '이 내용으로 다른 엔트리를 부르지 않음')}
        <div class="lbed-check"><span>재귀 때만 발동</span>${toggle('data-field="delayUntilRecursion" data-type="recursion"', !!entry.delayUntilRecursion, '재귀 때만 발동')}</div>
        ${entry.delayUntilRecursion ? field('재귀 단계', number('delayUntilRecursion', entry.delayUntilRecursion === true ? 1 : entry.delayUntilRecursion, { min: 1, empty: 'keep' })) : ''}
        ${check('ignoreBudget', entry, '토큰 한도 무시')}
        <h4>지속 시간</h4>
        <div class="lbed-trio">
            ${field('유지', number('sticky', entry.sticky, { placeholder: '없음' }))}
            ${field('쉬기', number('cooldown', entry.cooldown, { placeholder: '없음' }))}
            ${field('지연', number('delay', entry.delay, { placeholder: '없음' }))}
        </div>
        <p class="lbed-note">단위는 메시지 수예요.</p>
        <h4>그룹</h4>
        ${field('포함 그룹', text('group', entry.group, '같은 이름 중 하나만 발동', 'list="lbed-group-list"'))}
        ${suggest('group', entriesOf(data).flatMap(e => String(e.group ?? '').split(/,\s*/)))}
        ${field('그룹 가중치', number('groupWeight', entry.groupWeight ?? 100, { min: 1, empty: 'keep' }))}
        ${check('groupOverride', entry, '그룹에서 우선')}
        ${field('그룹 점수 사용', select('useGroupScoring', tri('world_info_use_group_scoring', '켜짐', '꺼짐'), entry.useGroupScoring ?? null, 'tri'))}
        ${GLOBAL_BUTTON}
        <h4>사용 조건</h4>
        ${characterFilter(entry)}
        <div class="lbed-field"><span>생성 종류<small>안 고르면 전부</small></span><div class="lbed-keys">${TRIGGERS.map(([id, label]) => `<button type="button" class="lbed-chip" data-trigger="${id}" aria-pressed="${listOf(entry.triggers).includes(id)}">${label}</button>`).join('')}</div></div>
        <h4>키워드를 더 찾을 곳</h4>
        ${SOURCES.map(([id, label]) => check(id, entry, label)).join('')}
        <h4>기타</h4>
        ${field('자동화 ID', text('automationId', entry.automationId, '없음'))}`,
};

let tokenTimer = null;

function countTokens(pane, entry, wait) {
    clearTimeout(tokenTimer);
    tokenTimer = setTimeout(async () => {
        const count = entry.content ? await getTokenCountAsync(entry.content) : 0;
        const label = pane.querySelector('.lbed-tokens');
        if (label && Number(pane.dataset.uid) === entry.uid) label.textContent = `${count.toLocaleString()} 토큰`;
    }, wait);
}

function drawTabs(pane, tab, entry) {
    const extra = advancedCount(entry);
    pane.querySelector('.lbed-tabs').innerHTML = TABS.map(([id, label]) => `<button type="button" data-act="tab" data-id="${id}" ${id === tab ? 'aria-current="page"' : ''}>${label}${id === 'advanced' && extra ? `<small>${extra}</small>` : ''}</button>`).join('');
}

export function renderEditor(pane, S, entry) {
    pane.dataset.uid = entry.uid;
    drawTabs(pane, S.tab, entry);
    const body = pane.querySelector('.lbed-scroll');
    body.dataset.tab = S.tab;
    body.innerHTML = VIEWS[S.tab](entry, S.data);
    if (S.tab === 'content') countTokens(pane, entry, 0);
}

// ---------- 복사 ----------

/**
 * http 로 접속한 휴대폰에는 navigator.clipboard 가 없다. 그때는 창 안에 임시 칸을 만들어 복사한다.
 * (모달 창 바깥에 만든 칸은 선택되지 않고, readonly 여야 키보드가 안 올라온다)
 */
async function copy(value, pane) {
    try {
        if (navigator.clipboard) {
            await navigator.clipboard.writeText(value);
            return true;
        }
    } catch (error) {
        console.debug('[Lorebook Editor] 클립보드 API 실패, 예전 방식으로 복사합니다', error);
    }
    const before = document.activeElement;
    const area = document.createElement('textarea');
    area.value = value;
    area.readOnly = true;
    area.style.cssText = 'position: fixed; top: 0; left: 0; opacity: 0;';
    pane.append(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    before?.focus?.({ preventScroll: true });
    return done;
}

/** 내용 칸의 복사는 본문을, 아웃렛 칸의 복사는 프리셋에 넣을 {{outlet::이름}} 을 복사한다 */
async function copyFrom(button, entry, pane) {
    const outlet = button.dataset.copy === 'outlet';
    const value = outlet ? outletMacro(entry) : entry.content;
    if (!value) return void toastr.info(outlet ? '아웃렛 이름을 먼저 적어 주세요.' : '복사할 내용이 없어요.');
    if (!await copy(value, pane)) return void toastr.error('복사하지 못했습니다. 길게 눌러 직접 복사해 주세요.');
    button.innerHTML = `${icon('fa-check')}복사됨`;
    setTimeout(() => button.innerHTML = COPY_LABEL, 1500);
}

// ---------- 값 읽기 ----------

/** 저장하면 안 되는 값(지우는 중인 숫자 등)이면 undefined */
function readValue(el) {
    switch (el.dataset.type) {
        case 'boolean': return el.checked;
        case 'recursion': return el.checked;
        case 'integer': return Number(el.value);
        case 'tri': return el.value === 'null' ? null : el.value === 'true';
        case 'number': {
            if (el.value.trim() === '') return el.dataset.empty === 'null' && !el.validity.badInput ? null : undefined;
            const value = Math.trunc(Number(el.value));
            return Number.isFinite(value) ? Math.min(Number(el.max), Math.max(Number(el.min), value)) : undefined;
        }
        default: return el.value;
    }
}

export function bindEditor(pane, { S, entry: current, onEdit }) {
    const redraw = () => {
        const body = pane.querySelector('.lbed-scroll');
        const top = body.scrollTop;
        renderEditor(pane, S, current());
        body.scrollTop = top;
    };

    const setKeys = (name, keys) => {
        const entry = current();
        onEdit(entry, name, keys);
        // 보조 키워드는 selective 가 켜져 있어야 쓰인다
        if (name === 'keysecondary' && keys.length && !entry.selective) onEdit(entry, 'selective', true);
        const box = pane.querySelector(`[data-keys="${name}"]`);
        box.querySelector('.lbed-keys').innerHTML = keyChips(name, entry);
        box.querySelector('[data-key-warn]').textContent = broken(name, entry);
    };

    const commitKeys = input => {
        const name = input.dataset.keyInput;
        const added = splitKeywordsAndRegexes(input.value).map(k => k.trim()).filter(Boolean);
        input.value = '';
        if (added.length) setKeys(name, [...new Set([...listOf(current()[name]), ...added])]);
    };

    const setFilter = change => {
        const entry = current();
        const next = { isExclude: false, names: [], tags: [], ...structuredClone(entry.characterFilter ?? {}) };
        change(next);
        onEdit(entry, 'characterFilter', next);
        redraw();
    };

    /** 'c:파일이름' 이나 't:태그id' 를 넣거나 뺀다 */
    const flipFilter = key => setFilter(f => {
        const list = key.startsWith('c:') ? 'names' : 'tags';
        const id = key.slice(2);
        f[list] = f[list].includes(id) ? f[list].filter(x => x !== id) : [...f[list], id];
    });

    pane.addEventListener('input', event => {
        const el = event.target;
        if (el.dataset.keyInput) {
            // 정규식 안의 쉼표일 수 있으면 나누지 않고 '추가'를 기다린다
            if (!event.isComposing && el.value.includes(',') && !el.value.includes('/')) commitKeys(el);
            return;
        }
        const name = el.dataset.field;
        const entry = current();
        if (!name || !entry) return;

        if (name === 'state') {
            onEdit(entry, 'constant', el.value === 'constant');
            onEdit(entry, 'vectorized', el.value === 'vectorized');
            return;
        }
        if (name === 'position') {
            const [position, role] = el.value.split(':').map(Number);
            onEdit(entry, 'role', role ?? null);
            onEdit(entry, 'position', position);
            redraw();
            return;
        }
        const value = readValue(el);
        if (value === undefined) return;
        if (name === 'probability') onEdit(entry, 'useProbability', true);
        onEdit(entry, name, value);
        if (name === 'content') countTokens(pane, entry, 500);
        if (name === 'outletName') pane.querySelector('[data-outlet-hint]').textContent = outletHint(entry);
        if (el.dataset.type === 'recursion') redraw();
        else if (S.tab === 'advanced') drawTabs(pane, S.tab, entry);
    });

    pane.addEventListener('change', event => {
        const el = event.target;
        if (el.dataset.type === 'number') {
            // 범위를 벗어나거나 비운 칸은 실제 저장된 값으로 되돌려 보여 준다
            const saved = current()?.[el.dataset.field];
            el.value = saved === true ? 1 : saved ?? '';
        } else if (el.dataset.field === 'outletName' && el.value !== el.value.trim()) {
            // 매크로는 이름의 앞뒤 공백을 떼고 찾으므로, 공백이 남으면 영영 안 맞는다
            el.value = el.value.trim();
            onEdit(current(), 'outletName', el.value);
        } else if ('filterExclude' in el.dataset) {
            setFilter(f => f.isExclude = el.checked);
        }
    });

    pane.addEventListener('submit', event => {
        event.preventDefault();
        const input = event.target.querySelector('[data-key-input]');
        commitKeys(input);
        input.focus();
    });

    // 쓰다 만 키워드를 두고 다른 곳을 눌러도 잃어버리지 않게
    pane.addEventListener('focusout', event => {
        if (event.target.dataset?.keyInput && event.target.value.trim() && current()) commitKeys(event.target);
    });

    // 본문을 쓰던 중에 눌러도 포커스(키보드)가 풀려 화면이 밀리지 않게
    pane.addEventListener('mousedown', event => {
        if (event.target.closest('[data-copy]')) event.preventDefault();
    });

    pane.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button) return;
        if ('global' in button.dataset) return void globalSheet();
        if ('copy' in button.dataset) return void copyFrom(button, current(), pane);
        const { keyRemove, keyEdit, index, trigger, filterRemove } = button.dataset;
        const entry = current();
        if (keyRemove) {
            setKeys(keyRemove, entry[keyRemove].filter((_, i) => i !== Number(index)));
        } else if (keyEdit) {
            const key = entry[keyEdit][Number(index)];
            setKeys(keyEdit, entry[keyEdit].filter((_, i) => i !== Number(index)));
            const input = pane.querySelector(`[data-key-input="${keyEdit}"]`);
            input.value = key;
            input.focus();
        } else if (trigger) {
            const now = listOf(entry.triggers);
            onEdit(entry, 'triggers', now.includes(trigger) ? now.filter(t => t !== trigger) : [...now, trigger]);
            redraw();
        } else if (filterRemove) {
            flipFilter(filterRemove);
        } else if ('filterPick' in button.dataset) {
            filterSheet(() => current()?.characterFilter, flipFilter);
        }
    });
}
