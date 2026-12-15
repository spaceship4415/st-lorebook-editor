// 화면: 책 고르기 → 엔트리 목록 → 엔트리 편집.
// 휴대폰은 한 번에 한 칸만, 넓은 화면은 같은 칸을 나란히 보여 준다(style.css 의 미디어 쿼리).

import {
    ctx, bookNames, escapeHtml as esc, activeLinks, allLinks, isGlobal, setGlobal, peek, forEachBook, entriesOf,
    openBookData, Saver, isOwnSave, setField, touchRecent, togglePins, exportBooks, positionText, stateOf, titleOf, sortEntries,
} from './data.js';
import { settings, saveSettings, loadSettings, flushSettings } from './settings.js';
import { icon, checkbox, iconButton, toggle, chips, options, mark, snippet } from './view.js';
import { renderEditor, bindEditor } from './editor.js';
import { closeDrawers } from './drawer.js';
import { settingsSheet, bookMenu, entryMenu, newBookSheet, moveSheet, removeBooks } from './sheets.js';
import { applyTheme } from './theme.js';
import { createWorldInfoEntry, deleteWIOriginalDataValue, getFreeWorldEntryUid } from '../../../../world-info.js';
import { fixToastrForDialogs } from '../../../../popup.js';

const LONG_PRESS = 450;
const DEEP_LIMIT = 200;
const BOOK_SORTS = [['recent', '최근 연 순'], ['name', '이름순'], ['count', '엔트리 많은 순']];
const ENTRY_SORTS = [['priority', '우선순위'], ['order', '순서 높은 순'], ['custom', '직접 정한 순'], ['title', '제목순'], ['length', '긴 순'], ['newest', '최근 만든 순']];
const BOOK_FILTERS = [['all', '전체'], ['use', '사용 중'], ['pin', '고정'], ['none', '미연결']];
const ENTRY_FILTERS = [['all', '전체'], ['constant', '상시'], ['normal', '키워드'], ['vectorized', '벡터'], ['off', '꺼짐']];
const SAVE_TEXT = { saved: '저장됨', dirty: '저장 대기', saving: '저장 중…', error: '저장 실패 · 다시 시도' };

export let root = null;
let closing = false;
let observer = null;
let deepRun = 0;

const fresh = () => ({
    view: 'books', book: null, data: null, uid: null, tab: 'content',
    q: '', filter: 'all', deep: false, eq: '', efilter: 'all',
    pickBooks: null, pickEntries: null, sheet: null,
});
export const S = fresh();

export const $q = selector => root.querySelector(selector);
const columns = () => matchMedia('(min-width: 1100px)').matches ? 3 : matchMedia('(min-width: 700px)').matches ? 2 : 1;

export const saver = new Saver(state => {
    if (!root) return;
    const label = $q('.lbed-save');
    label.textContent = SAVE_TEXT[state];
    label.dataset.state = state;
});

export const changed = () => saver.schedule(S.book, S.data);

// ---------- 책 고르기 ----------

const counts = name => {
    const data = peek(name);
    return data ? entriesOf(data).length : null;
};

function bookMeta(name, links) {
    const count = counts(name);
    const where = links.get(name);
    const label = where ? where.slice(0, 2).join(', ') + (where.length > 2 ? ` 외 ${where.length - 2}` : '') : '연결 없음';
    return `${count === null ? '…' : `${count}개`} · ${esc(label)}`;
}

function bookRow(name, active, links) {
    const picking = S.pickBooks;
    const picked = !!picking?.has(name);
    const pinned = settings().pins.includes(name);
    const lead = picking ? checkbox(picked) : icon(active.has(name) ? 'fa-book-open' : 'fa-book');
    return `
        <div class="lbed-row lbed-book" data-book="${esc(name)}" ${picked ? 'data-picked' : ''} ${S.book === name ? 'data-current' : ''}>
            <button type="button" class="lbed-row-main" data-act="book" ${picking ? `aria-pressed="${picked}"` : ''}>
                <span class="lbed-lead ${active.has(name) || picked ? 'lbed-accent' : ''}">${lead}</span>
                <span class="lbed-text"><b>${mark(name, S.q)}</b><small class="lbed-book-meta">${bookMeta(name, links)}</small></span>
            </button>
            ${picking ? '' : iconButton('pin', 'fa-thumbtack', pinned ? '고정 풀기' : '고정', `aria-pressed="${pinned}"`) + iconButton('row-book-menu', 'fa-ellipsis-vertical', '로어북 메뉴')}
        </div>`;
}

function filteredBooks(active, links) {
    const query = S.q.toLowerCase();
    const s = settings();
    const matches = {
        all: () => true,
        use: name => active.has(name),
        pin: name => s.pins.includes(name),
        none: name => !links.has(name),
    }[S.filter];
    const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true });
    const sorter = {
        name: byName,
        recent: (a, b) => (s.recent[b] ?? 0) - (s.recent[a] ?? 0) || byName(a, b),
        count: (a, b) => (counts(b) ?? -1) - (counts(a) ?? -1) || byName(a, b),
    }[s.bookSort] ?? byName;
    return bookNames().filter(name => name.toLowerCase().includes(query) && matches(name)).sort(sorter);
}

function booksHtml(active, links) {
    const list = filteredBooks(active, links);
    if (!list.length) {
        return `<div class="lbed-empty"><p>${bookNames().length ? '맞는 로어북이 없어요.' : '아직 로어북이 없어요.'}</p>${S.q ? `<button type="button" class="lbed-primary" data-act="new-book-query">${icon('fa-plus')}<span>'${esc(S.q)}' 새로 만들기</span></button>` : ''}</div>`;
    }
    const pins = settings().pins;
    const groups = S.filter === 'all' && !S.q
        ? [
            ['지금 사용 중', list.filter(n => active.has(n))],
            ['고정', list.filter(n => !active.has(n) && pins.includes(n))],
            ['나머지', list.filter(n => !active.has(n) && !pins.includes(n))],
        ]
        : [[`${list.length}권`, list]];
    const note = S.filter === 'none' ? '<p class="lbed-note">다른 채팅에만 연결된 책도 여기 나올 수 있어요. 지우기 전에 확인하세요.</p>' : '';
    return note + groups.filter(([, names]) => names.length)
        .map(([label, names]) => `<h4>${label}</h4>${names.map(n => bookRow(n, active, links)).join('')}`).join('');
}

export function renderBooks({ keepScroll = true } = {}) {
    const active = activeLinks();
    const links = allLinks();
    for (const [name, labels] of active) if (!links.has(name)) links.set(name, labels);
    const picking = S.pickBooks;
    const pane = $q('.lbed-books');
    const body = pane.querySelector('.lbed-scroll');
    const top = keepScroll ? body.scrollTop : 0;

    pane.querySelector('.lbed-head').innerHTML = picking
        ? `${iconButton('pick-end', 'fa-xmark', '선택 끝내기')}<h3>${picking.size}권 선택</h3><button type="button" class="lbed-link" data-act="pick-all">전체</button>`
        : `<h3>로어북 <small>${bookNames().length}</small></h3>${iconButton('pick-start', 'fa-list-check', '여러 권 선택')}${iconButton('settings', 'fa-gear', '설정')}${iconButton('close', 'fa-xmark', '닫기')}`;

    const deepBar = $q('.lbed-deep');
    deepBar.innerHTML = chips([['', '책 이름'], ['1', '엔트리까지']], S.deep ? '1' : '', 'deep');
    deepBar.hidden = !S.q || !!picking;
    const filterBar = $q('.lbed-filter');
    filterBar.innerHTML = chips(BOOK_FILTERS, S.filter, 'book-filter');
    filterBar.hidden = !!S.q && S.deep;

    const every = test => picking.size && [...picking].every(test);
    pane.querySelector('.lbed-foot').innerHTML = picking
        ? `<div class="lbed-actions">
            <button type="button" data-act="books-global">${icon('fa-globe')}<span>${every(isGlobal) ? '전역 끄기' : '전역 켜기'}</span></button>
            <button type="button" data-act="books-pin">${icon('fa-thumbtack')}<span>${every(n => settings().pins.includes(n)) ? '고정 풀기' : '고정'}</span></button>
            <button type="button" data-act="books-export">${icon('fa-file-export')}<span>내보내기</span></button>
            <button type="button" class="lbed-danger" data-act="books-delete">${icon('fa-trash-can')}<span>삭제</span></button>
        </div>`
        : `<select class="lbed-sort" data-act="book-sort" aria-label="책 정렬">${options(BOOK_SORTS, settings().bookSort)}</select><button type="button" class="lbed-primary" data-act="new-book">${icon('fa-plus')}새 로어북</button>`;

    if (S.q && S.deep && !picking) return void renderDeep(active, links);
    deepRun++;
    body.innerHTML = booksHtml(active, links);
    body.scrollTop = top;
    watchCounts(links);
}

/** 엔트리 수는 책 파일을 읽어야 안다. 화면에 들어온 줄부터 채운다 */
function watchCounts(links) {
    observer?.disconnect();
    observer = new IntersectionObserver(items => {
        const names = [];
        for (const item of items) {
            if (!item.isIntersecting) continue;
            observer.unobserve(item.target);
            names.push(item.target.dataset.book);
        }
        forEachBook(names, 4, name => {
            const meta = $q(`.lbed-book[data-book="${CSS.escape(name)}"] .lbed-book-meta`);
            if (meta) meta.innerHTML = bookMeta(name, links);
        }, () => !root);
    }, { root: $q('.lbed-books .lbed-scroll'), rootMargin: '200px' });
    for (const row of root.querySelectorAll('.lbed-book')) if (counts(row.dataset.book) === null) observer.observe(row);
}

/** 모든 책의 제목·키워드·본문에서 찾는다 */
async function renderDeep(active, links) {
    const run = ++deepRun;
    const query = S.q;
    const needle = query.toLowerCase();
    const body = $q('.lbed-books .lbed-scroll');
    const stopped = () => run !== deepRun || !root;
    const found = new Map();
    let done = 0;
    body.innerHTML = '<p class="lbed-note">찾는 중…</p>';
    await forEachBook(bookNames(), 6, (name, data) => {
        const hits = [];
        for (const entry of entriesOf(data)) {
            const keys = [entry.key, entry.keysecondary].flatMap(k => Array.isArray(k) ? k : []).join(', ');
            const inHead = titleOf(entry).toLowerCase().includes(needle) || keys.toLowerCase().includes(needle);
            if (inHead) hits.push({ entry, where: keys });
            else if (String(entry.content ?? '').toLowerCase().includes(needle)) hits.push({ entry, where: entry.content });
        }
        if (hits.length) found.set(name, hits);
        if (++done % 10 === 0) body.innerHTML = `<p class="lbed-note">찾는 중… ${done} / ${bookNames().length}</p>`;
    }, stopped);
    if (stopped()) return;

    const named = bookNames().filter(n => n.toLowerCase().includes(needle));
    const total = [...found.values()].reduce((sum, hits) => sum + hits.length, 0);
    let shown = 0;
    let html = named.length ? `<h4>책 이름 ${named.length}</h4>${named.slice(0, 20).map(n => bookRow(n, active, links)).join('')}` : '';
    for (const name of bookNames()) {
        const hits = found.get(name);
        if (!hits || shown >= DEEP_LIMIT) continue;
        html += `<h4>${esc(name)} · ${hits.length}</h4>`;
        for (const { entry, where } of hits.slice(0, DEEP_LIMIT - shown)) {
            html += `<button type="button" class="lbed-row lbed-hit" data-act="hit" data-book="${esc(name)}" data-uid="${entry.uid}"><span class="lbed-text"><b>${mark(titleOf(entry), query)}</b><small>${where ? snippet(where, query) : '키워드 없음'}</small></span></button>`;
            shown++;
        }
    }
    if (!total && !named.length) html = `<div class="lbed-empty"><p>'${esc(query)}' 검색 결과가 없어요.</p></div>`;
    if (total > shown) html += `<p class="lbed-note">${total}개 중 ${shown}개만 보여요. 검색어를 더 길게 써 보세요.</p>`;
    body.innerHTML = html;
    body.scrollTop = 0;
}

// ---------- 엔트리 목록 ----------

function visibleEntries() {
    if (!S.data) return [];
    const query = S.eq.toLowerCase();
    const list = entriesOf(S.data).filter(entry => {
        if (S.efilter === 'off' ? !entry.disable : S.efilter !== 'all' && (entry.disable || stateOf(entry) !== S.efilter)) return false;
        return !query || [titleOf(entry), ...entry.key, ...entry.keysecondary, entry.content ?? ''].some(t => String(t).toLowerCase().includes(query));
    });
    return sortEntries(list, settings().entrySort);
}

function entryRow(entry) {
    const picking = S.pickEntries;
    const picked = !!picking?.has(entry.uid);
    const state = stateOf(entry);
    const keys = entry.key.filter(Boolean).join(', ');
    const second = state === 'constant' ? '상시' : state === 'vectorized' ? `벡터${keys ? ` · ${keys}` : ''}` : keys;
    const needle = S.eq.toLowerCase();
    const onlyInContent = needle && !`${titleOf(entry)} ${second}`.toLowerCase().includes(needle) && String(entry.content).toLowerCase().includes(needle);
    return `
        <div class="lbed-row lbed-entry" data-uid="${entry.uid}" data-state="${state}" ${entry.disable ? 'data-off' : ''} ${picked ? 'data-picked' : ''} ${S.uid === entry.uid ? 'data-current' : ''}>
            ${picking ? '' : toggle('data-act="entry-toggle"', !entry.disable, '켜기')}
            <button type="button" class="lbed-row-main" data-act="entry" ${picking ? `aria-pressed="${picked}"` : ''}>
                <span class="lbed-lead ${picked ? 'lbed-accent' : ''}">${picking ? checkbox(picked) : '<span class="lbed-dot"></span>'}</span>
                <span class="lbed-text">
                    <b>${mark(titleOf(entry), S.eq)}</b>
                    <small>${onlyInContent ? snippet(entry.content, S.eq) : second ? mark(second, S.eq) : '<span class="lbed-warn">키워드 없음</span>'}</small>
                    <small>${esc(positionText(entry))} · 순서 ${esc(entry.order ?? 100)} · ${(entry.content?.length ?? 0).toLocaleString()}자</small>
                </span>
            </button>
            ${picking ? '' : iconButton('row-entry-menu', 'fa-ellipsis-vertical', '엔트리 메뉴')}
        </div>`;
}

export function renderEntries({ keepScroll = true } = {}) {
    const pane = $q('.lbed-entries');
    pane.toggleAttribute('data-empty', !S.data);
    if (!S.data) return;
    const picking = S.pickEntries;
    const all = entriesOf(S.data);
    const body = pane.querySelector('.lbed-scroll');
    const top = keepScroll ? body.scrollTop : 0;

    pane.querySelector('.lbed-head').innerHTML = picking
        ? `${iconButton('pick-end', 'fa-xmark', '선택 끝내기')}<h3>${picking.size}개 선택</h3><button type="button" class="lbed-link" data-act="pick-all">전체</button>`
        : `${iconButton('back', 'fa-arrow-left', '뒤로')}<h3>${esc(S.book)}</h3>${iconButton('pick-start', 'fa-list-check', '여러 개 선택')}${iconButton('book-menu', 'fa-ellipsis-vertical', '로어북 메뉴')}${iconButton('close', 'fa-xmark', '닫기')}`;

    const tally = { all: all.length, off: all.filter(e => e.disable).length };
    for (const [id] of ENTRY_FILTERS.slice(1, 4)) tally[id] = all.filter(e => !e.disable && stateOf(e) === id).length;
    const filters = ENTRY_FILTERS.filter(([id]) => id === 'all' || tally[id] || id === S.efilter).map(([id, label]) => [id, `${label} ${tally[id]}`]);
    pane.querySelector('.lbed-chips').innerHTML = chips(filters, S.efilter, 'entry-filter');

    pane.querySelector('.lbed-foot').innerHTML = picking
        ? `<div class="lbed-actions">
            <button type="button" data-act="entries-on">${icon('fa-toggle-on')}<span>켜기</span></button>
            <button type="button" data-act="entries-off">${icon('fa-toggle-off')}<span>끄기</span></button>
            <button type="button" data-act="entries-move">${icon('fa-right-left')}<span>이동·복사</span></button>
            <button type="button" class="lbed-danger" data-act="entries-delete">${icon('fa-trash-can')}<span>삭제</span></button>
        </div>`
        : `<select class="lbed-sort" data-act="entry-sort" aria-label="엔트리 정렬">${options(ENTRY_SORTS, settings().entrySort)}</select><button type="button" class="lbed-primary" data-act="new-entry">${icon('fa-plus')}새 엔트리</button>`;

    const list = visibleEntries();
    body.innerHTML = list.length
        ? list.map(entryRow).join('')
        : `<div class="lbed-empty"><p>${all.length ? '맞는 엔트리가 없어요.' : '아직 엔트리가 없어요. 아래 버튼으로 첫 엔트리를 만드세요.'}</p></div>`;
    body.scrollTop = top;
}

export const entryNode = uid => $q(`.lbed-entry[data-uid="${uid}"]`);

// ---------- 편집 ----------

export const currentEntry = () => S.data?.entries[S.uid] ?? null;

export function drawEditor() {
    const pane = $q('.lbed-edit');
    const entry = currentEntry();
    pane.toggleAttribute('data-empty', !entry);
    if (!entry) return;
    pane.querySelector('.lbed-head').innerHTML = `${iconButton('back', 'fa-arrow-left', '뒤로')}<span class="lbed-mode"><i class="lbed-dot"></i></span><h3>${esc(titleOf(entry))}</h3>${toggle('data-act="edit-toggle"', !entry.disable, '켜기')}${iconButton('entry-menu', 'fa-ellipsis-vertical', '엔트리 메뉴')}${iconButton('close', 'fa-xmark', '닫기')}`;
    drawMode(entry);
    renderEditor(pane, S, entry);
    drawPlace();
}

/** 제목 앞의 발동 방식 점. 목록과 같은 색이고, 꺼진 엔트리는 빈 원 */
function drawMode(entry) {
    const mode = $q('.lbed-mode');
    mode.dataset.state = stateOf(entry);
    mode.toggleAttribute('data-off', !!entry.disable);
    mode.title = { constant: '상시', normal: '키워드', vectorized: '벡터' }[stateOf(entry)] + (entry.disable ? ' (꺼짐)' : '');
}

/** 아래 막대의 '3 / 42' 와 이전·다음 버튼 */
function drawPlace() {
    const list = visibleEntries();
    const at = list.findIndex(e => e.uid === S.uid);
    $q('.lbed-count').textContent = at < 0 ? '' : `${at + 1} / ${list.length}`;
    $q('[data-act="prev"]').disabled = at <= 0;
    $q('[data-act="next"]').disabled = at < 0 || at >= list.length - 1;
}

/** 편집 칸에서 값이 바뀌었을 때. 목록은 순서를 흔들지 않고 그 줄만 고친다 */
function onEdit(entry, field, value) {
    setField(S.data, entry, field, value);
    const row = entryNode(entry.uid);
    if (row) row.outerHTML = entryRow(entry);
    if (entry.uid === S.uid) drawMode(entry);
    if (entry.uid === S.uid && (field === 'comment' || field === 'key')) $q('.lbed-edit .lbed-head h3').textContent = titleOf(entry);
    changed();
}

// ---------- 이동 ----------

function setView(view) {
    S.view = view;
    root.dataset.view = view;
}

export async function openBook(name, uid = null) {
    await saver.flush();
    if (!root) return;
    if (saver.dirty) return void toastr.error('앞의 로어북을 아직 저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
    const data = await openBookData(name);
    if (!root) return;
    if (!data) return void toastr.error('로어북을 읽지 못했습니다.');
    hideUndo();
    Object.assign(S, { book: name, data, uid: null, eq: '', efilter: 'all', pickEntries: null });
    $q('[data-act="entry-search"]').value = '';
    touchRecent(name);
    for (const row of root.querySelectorAll('.lbed-book')) row.toggleAttribute('data-current', row.dataset.book === name);
    renderEntries({ keepScroll: false });
    setView('entries');
    if (uid !== null && data.entries[uid]) openEntry(uid);
    else drawEditor();
}

export function openEntry(uid, tab) {
    entryNode(S.uid)?.removeAttribute('data-current');
    S.uid = Number(uid);
    if (tab) S.tab = tab;
    const row = entryNode(S.uid);
    row?.setAttribute('data-current', '');
    setView('edit');
    drawEditor();
    $q('.lbed-edit .lbed-scroll').scrollTop = 0;
    row?.scrollIntoView({ block: 'nearest' });
}

export function leaveEntry() {
    S.uid = null;
    if (S.view === 'edit') setView('entries');
    drawEditor();
}

export function closeBook() {
    hideUndo();
    Object.assign(S, { book: null, data: null, uid: null, pickEntries: null });
    renderEntries();
    drawEditor();
    renderBooks();
    setView('books');
}

/** 한 단계 뒤로. 더 갈 데가 없으면 false */
function goBack() {
    if (S.sheet) {
        closeSheet();
        return true;
    }
    if (S.pickEntries) {
        S.pickEntries = null;
        renderEntries();
        return true;
    }
    if (S.pickBooks) {
        S.pickBooks = null;
        renderBooks();
        return true;
    }
    const cols = columns();
    if (cols === 3 || S.view === 'books') return false;
    if (S.view === 'edit' && cols === 1) {
        setView('entries');
        renderEntries();
        entryNode(S.uid)?.scrollIntoView({ block: 'nearest' });
        return true;
    }
    setView('books');
    renderBooks();
    return true;
}

// ---------- 아래에서 올라오는 시트 ----------

export function openSheet(title, html, handler) {
    S.sheet = { handler };
    const wrap = $q('.lbed-sheet-wrap');
    wrap.innerHTML = `<div class="lbed-sheet" role="dialog" aria-label="${esc(title)}"><div class="lbed-head"><h3>${esc(title)}</h3>${iconButton('sheet-close', 'fa-xmark', '닫기')}</div><div class="lbed-sheet-body">${html}</div></div>`;
    wrap.hidden = false;
}

export function closeSheet() {
    S.sheet = null;
    $q('.lbed-sheet-wrap').hidden = true;
    $q('.lbed-sheet-wrap').innerHTML = '';
}

// ---------- 엔트리 삭제와 되돌리기 ----------

let undoTimer = null;

function hideUndo() {
    clearTimeout(undoTimer);
    const bar = $q('.lbed-undo');
    bar.hidden = true;
    bar.onclick = null;
}

export function removeEntries(uids) {
    const book = S.book;
    const originals = S.data.originalData?.entries;
    const removed = uids.map(uid => ({
        entry: S.data.entries[uid],
        original: Array.isArray(originals) ? originals.find(x => x.uid == uid) : null,
    }));
    for (const uid of uids) {
        delete S.data.entries[uid];
        deleteWIOriginalDataValue(S.data, uid);
    }
    S.pickEntries = null;
    if (uids.includes(S.uid)) leaveEntry();
    renderEntries();
    changed();

    const bar = $q('.lbed-undo');
    bar.querySelector('span').textContent = removed.length === 1 ? `'${titleOf(removed[0].entry)}' 삭제함` : `${removed.length}개 삭제함`;
    bar.hidden = false;
    bar.onclick = event => {
        if (!event.target.closest('button') || S.book !== book) return;
        for (const { entry, original } of removed) {
            // 그새 같은 번호로 새 엔트리가 생겼으면 빈 번호를 준다
            if (entry.uid in S.data.entries) entry.uid = getFreeWorldEntryUid(S.data);
            S.data.entries[entry.uid] = entry;
            if (original) S.data.originalData.entries.push({ ...original, uid: entry.uid });
        }
        hideUndo();
        renderEntries();
        drawPlace();
        changed();
    };
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => root && hideUndo(), 7000);
}

// ---------- 이벤트 ----------

const isBooksPane = target => !!target.closest('.lbed-books');

function togglePick(set, value) {
    if (!set.delete(value)) set.add(value);
}

function setPick(books, value) {
    if (books) {
        S.pickBooks = value;
        renderBooks();
    } else {
        S.pickEntries = value;
        renderEntries();
    }
}

function withPicked(set, work) {
    if (!set.size) return void toastr.info('먼저 하나 이상 선택해 주세요.');
    return work([...set]);
}

function bulkToggle(uids, on) {
    for (const uid of uids) setField(S.data, S.data.entries[uid], 'disable', !on);
    S.pickEntries = null;
    renderEntries();
    drawEditor();
    changed();
}

function step(by) {
    const list = visibleEntries();
    const next = list[list.findIndex(e => e.uid === S.uid) + by];
    if (next) openEntry(next.uid);
}

export const nextIndex = data => entriesOf(data).reduce((max, e) => Math.max(max, e.displayIndex ?? e.uid ?? -1), -1) + 1;

const ACTIONS = {
    close: () => closeEditor(),
    settings: () => settingsSheet(),
    back: () => goBack(),
    'sheet-close': () => closeSheet(),
    'book-filter': el => {
        S.filter = el.dataset.id;
        renderBooks({ keepScroll: false });
    },
    deep: el => {
        S.deep = !!el.dataset.id;
        renderBooks({ keepScroll: false });
    },
    book: el => {
        const name = el.closest('[data-book]').dataset.book;
        if (!S.pickBooks) return openBook(name);
        togglePick(S.pickBooks, name);
        renderBooks();
    },
    pin: el => {
        const name = el.closest('[data-book]').dataset.book;
        togglePins([name], !settings().pins.includes(name));
        renderBooks();
    },
    hit: el => openBook(el.dataset.book, Number(el.dataset.uid)),
    'new-book': () => newBookSheet(),
    'new-book-query': () => newBookSheet(S.q),
    'pick-start': el => setPick(isBooksPane(el), new Set()),
    'pick-end': el => setPick(isBooksPane(el), null),
    'pick-all': el => {
        const books = isBooksPane(el);
        const all = books ? filteredBooks(activeLinks(), allLinks()) : visibleEntries().map(e => e.uid);
        const now = books ? S.pickBooks : S.pickEntries;
        setPick(books, new Set(all.every(x => now.has(x)) ? [] : all));
    },
    'books-global': () => withPicked(S.pickBooks, names => {
        setGlobal(names, !names.every(isGlobal));
        setPick(true, null);
    }),
    'books-pin': () => withPicked(S.pickBooks, names => {
        togglePins(names, !names.every(n => settings().pins.includes(n)));
        setPick(true, null);
    }),
    'books-export': () => withPicked(S.pickBooks, exportBooks),
    'books-delete': () => withPicked(S.pickBooks, removeBooks),
    'book-menu': () => bookMenu(S.book),
    'row-book-menu': el => bookMenu(el.closest('[data-book]').dataset.book, { fromList: true }),
    'entry-filter': el => {
        S.efilter = el.dataset.id;
        renderEntries({ keepScroll: false });
        drawPlace();
    },
    entry: el => {
        const uid = Number(el.closest('[data-uid]').dataset.uid);
        if (!S.pickEntries) return openEntry(uid);
        togglePick(S.pickEntries, uid);
        renderEntries();
    },
    'new-entry': () => {
        const entry = createWorldInfoEntry(S.book, S.data);
        if (!entry) return;
        entry.displayIndex = nextIndex(S.data);
        S.eq = '';
        S.efilter = 'all';
        $q('[data-act="entry-search"]').value = '';
        changed();
        renderEntries();
        openEntry(entry.uid, 'content');
        $q('.lbed-edit [data-field="comment"]').focus();
    },
    'entries-on': () => withPicked(S.pickEntries, uids => bulkToggle(uids, true)),
    'entries-off': () => withPicked(S.pickEntries, uids => bulkToggle(uids, false)),
    'entries-move': () => withPicked(S.pickEntries, moveSheet),
    'entries-delete': () => withPicked(S.pickEntries, removeEntries),
    'entry-menu': () => entryMenu(S.uid),
    'row-entry-menu': el => entryMenu(Number(el.closest('[data-uid]').dataset.uid), { fromList: true }),
    tab: el => {
        S.tab = el.dataset.id;
        drawEditor();
        $q('.lbed-edit .lbed-scroll').scrollTop = 0;
    },
    prev: () => step(-1),
    next: () => step(1),
    'save-retry': () => saver.flush(),
};

const CHANGES = {
    'book-sort': el => {
        settings().bookSort = el.value;
        saveSettings();
        renderBooks({ keepScroll: false });
        // 개수로 줄 세우려면 안 읽은 책을 마저 읽어야 한다
        if (el.value === 'count') forEachBook(bookNames().filter(n => counts(n) === null), 6, () => {}, () => !root).then(() => root && renderBooks());
    },
    'entry-sort': el => {
        settings().entrySort = el.value;
        saveSettings();
        renderEntries({ keepScroll: false });
        drawPlace();
    },
    'entry-toggle': el => {
        const entry = S.data.entries[el.closest('[data-uid]').dataset.uid];
        onEdit(entry, 'disable', !el.checked);
        if (entry.uid === S.uid) $q('[data-act="edit-toggle"]').checked = !entry.disable;
    },
    'edit-toggle': el => onEdit(currentEntry(), 'disable', !el.checked),
};

/** 길게 누르면 선택 모드. 손가락이 움직이면(스크롤) 취소한다 */
function bindLongPress() {
    let timer = null;
    let start = null;
    let swallow = false;
    const cancel = () => clearTimeout(timer);

    root.addEventListener('pointerdown', event => {
        swallow = false;
        cancel();
        const row = event.target.closest('.lbed-row-main')?.parentElement;
        if (!row || event.button !== 0) return;
        start = [event.clientX, event.clientY];
        timer = setTimeout(() => {
            const books = row.matches('.lbed-book');
            if (books ? S.pickBooks : S.pickEntries) return;
            setPick(books, new Set([books ? row.dataset.book : Number(row.dataset.uid)]));
            navigator.vibrate?.(10);
            swallow = true;
        }, LONG_PRESS);
    });
    root.addEventListener('pointermove', event => {
        if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 10) cancel();
    });
    root.addEventListener('pointerup', cancel);
    root.addEventListener('pointercancel', cancel);
    root.addEventListener('contextmenu', event => {
        if (event.target.closest('.lbed-row-main')) event.preventDefault();
    });
    // 선택 모드를 켠 그 손가락을 뗄 때 나는 클릭은 버린다
    root.addEventListener('click', event => {
        if (!swallow) return;
        swallow = false;
        event.preventDefault();
        event.stopImmediatePropagation();
    }, true);
}

function bindEvents() {
    bindLongPress();

    // 글자를 긁다가 창 밖에서 손을 떼도 닫히지 않게, 누르기 시작한 곳도 바깥이어야 닫는다
    let pressedOutside = false;
    root.addEventListener('pointerdown', event => pressedOutside = event.target === root);

    root.addEventListener('click', async event => {
        if (event.target === root) return void (pressedOutside && closeEditor());
        if (event.target.matches('.lbed-sheet-wrap')) return closeSheet();
        const menu = event.target.closest('[data-menu]');
        const button = event.target.closest('button[data-act]');
        try {
            if (menu) await S.sheet?.handler?.(menu.dataset.menu);
            else if (button) await ACTIONS[button.dataset.act]?.(button);
        } catch (error) {
            console.error('[Lorebook Editor]', error);
            toastr.error('작업을 끝내지 못했습니다. 콘솔을 확인해 주세요.');
        }
    });

    let searchTimer = null;
    root.addEventListener('input', event => {
        const { act } = event.target.dataset;
        if (act !== 'book-search' && act !== 'entry-search') return;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            if (!root) return;
            if (act === 'book-search') {
                S.q = event.target.value.trim();
                renderBooks({ keepScroll: false });
            } else {
                S.eq = event.target.value.trim();
                renderEntries({ keepScroll: false });
                drawPlace();
            }
        }, 160);
    });
    root.addEventListener('change', event => CHANGES[event.target.dataset.act]?.(event.target));

    bindEditor($q('.lbed-edit'), { S, entry: currentEntry, onEdit });

    // ST 전역 단축키(좌우 화살표 스와이프 등)와 '바깥 누르면 서랍 닫기'가 편집 중에 끼어들지 않게
    for (const type of ['keydown', 'keyup', 'mousedown', 'touchstart']) root.addEventListener(type, event => event.stopPropagation(), { passive: true });

    // Esc 와 안드로이드 뒤로가기
    root.addEventListener('cancel', event => {
        if (event.target !== root) return;
        event.preventDefault();
        if (!goBack()) closeEditor();
    });
    // 안드로이드는 화면을 누르지 않고 뒤로가기를 거듭하면 cancel 을 막아도 창을 닫는다. 아직 돌아갈 단계가 있으면 다시 연다
    root.addEventListener('close', event => {
        if (event.target !== root || closing) return;
        if (goBack()) root.showModal();
        else closeEditor();
    });
}

// ---------- 열고 닫기 ----------

const searchBox = (act, label) => `<div class="lbed-search">${icon('fa-magnifying-glass')}<input type="search" class="lbed-input" data-act="${act}" placeholder="${label}" aria-label="${label}" autocomplete="off" enterkeyhint="search"></div>`;

const SHELL = `
    <section class="lbed-pane lbed-books" tabindex="-1" autofocus>
        <header class="lbed-head"></header>
        <div class="lbed-tools">${searchBox('book-search', '로어북 검색')}<div class="lbed-chips lbed-deep" hidden></div><div class="lbed-chips lbed-filter"></div></div>
        <div class="lbed-scroll"></div>
        <footer class="lbed-foot"></footer>
    </section>
    <section class="lbed-pane lbed-entries" data-empty>
        <div class="lbed-blank">${icon('fa-book-open')}<p>왼쪽에서 로어북을 고르세요.</p></div>
        <header class="lbed-head"></header>
        <div class="lbed-tools">${searchBox('entry-search', '제목·키워드·내용 검색')}<div class="lbed-chips"></div></div>
        <div class="lbed-scroll"></div>
        <footer class="lbed-foot"></footer>
    </section>
    <section class="lbed-pane lbed-edit" data-empty>
        <div class="lbed-blank">${icon('fa-pen-to-square')}<p>편집할 엔트리를 고르세요.</p></div>
        <header class="lbed-head"></header>
        <nav class="lbed-tabs"></nav>
        <div class="lbed-scroll"></div>
        <footer class="lbed-foot">
            ${iconButton('prev', 'fa-chevron-left', '이전 엔트리')}
            <span class="lbed-status"><span class="lbed-count"></span><button type="button" class="lbed-save" data-act="save-retry">저장됨</button></span>
            ${iconButton('next', 'fa-chevron-right', '다음 엔트리')}
        </footer>
    </section>
    ${iconButton('close', 'fa-xmark', '닫기').replace('lbed-ib', 'lbed-ib lbed-close')}
    <div class="lbed-undo" role="status" hidden><span></span><button type="button">되돌리기</button></div>
    <div class="lbed-sheet-wrap" hidden></div>`;

/** 휴대폰에서 다른 앱으로 넘어가면 브라우저가 언제 죽을지 모른다. 바로 저장한다 */
function onHide() {
    if (document.visibilityState !== 'hidden') return;
    saver.flush();
    flushSettings();
}

/** 다른 확장이 열려 있는 책을 바꿨으면, 저장할 내 편집이 없을 때만 새로 읽는다 */
async function onOutsideUpdate(name, data) {
    if (!root || name !== S.book || isOwnSave(data) || saver.dirty) return;
    const next = await openBookData(name);
    if (!root || !next || saver.dirty || name !== S.book) return;
    S.data = next;
    if (S.uid !== null && !next.entries[S.uid]) leaveEntry();
    renderEntries();
    drawEditor();
}

export async function openEditor(name) {
    if (root) return;
    Object.assign(S, fresh());
    const mine = root = document.createElement('dialog');
    root.className = 'lbed';
    root.setAttribute('aria-label', '로어북 편집기');
    root.innerHTML = SHELL;
    applyTheme(root);
    document.body.append(root);
    bindEvents();
    setView('books');
    root.showModal();
    closeDrawers();
    fixToastrForDialogs();
    document.addEventListener('visibilitychange', onHide);
    const { eventSource, eventTypes } = ctx();
    eventSource.on(eventTypes.WORLDINFO_UPDATED, onOutsideUpdate);

    await loadSettings();
    if (root !== mine) return;
    renderBooks();
    const book = name && bookNames().find(n => n.toLowerCase() === name.toLowerCase());
    if (book) await openBook(book);
    else if (name) toastr.warning(`'${esc(name)}' 로어북이 없어요.`);
}

/** 닫았으면 true. 저장 못 한 내용 때문에 계속 편집하기로 했으면 false */
export async function closeEditor() {
    if (!root || closing) return false;
    closing = true;
    await saver.flush();
    if (saver.dirty) {
        const leave = await ctx().Popup.show.confirm('저장하지 못한 내용이 있어요.', '닫으면 마지막 편집이 사라집니다.', { okButton: '그래도 닫기', cancelButton: '계속 편집' });
        if (!leave) {
            closing = false;
            if (!root.open) root.showModal();
            return false;
        }
        saver.discard();
    }
    flushSettings();
    document.removeEventListener('visibilitychange', onHide);
    const { eventSource, eventTypes } = ctx();
    eventSource.removeListener(eventTypes.WORLDINFO_UPDATED, onOutsideUpdate);
    observer?.disconnect();
    deepRun++;
    hideUndo();
    const dialog = root;
    root = null;
    dialog.close();
    // 알림 상자는 ST 가 열린 dialog 안으로 옮겨 둔다. 창과 함께 지워지지 않게 돌려보낸다
    fixToastrForDialogs();
    const toasts = dialog.querySelector('#toast-container');
    if (toasts) document.body.append(toasts);
    dialog.remove();
    saver.syncNative();
    closing = false;
    return true;
}
