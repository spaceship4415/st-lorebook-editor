// 시트: 로어북 메뉴, 엔트리 메뉴, 새 로어북, 이동·복사, 그리고 로어북 삭제 확인.

import {
    ctx, bookNames, escapeHtml as esc, activeLinks, allLinks, isGlobal, setGlobal, chatBook, setChatBook,
    currentCharacter, characterLink, setCharacterExtra, filterPeople, checkNewName, createBook, importBook, duplicateBook,
    renameBook, deleteBook, exportBooks, titleOf,
} from './data.js';
import { settings, saveSettings } from './settings.js';
import { openNative } from './drawer.js';
import { GLOBAL_FIELDS, getGlobal, setGlobalValue } from './global.js';
import { icon, avatar, mark, menuItem, options, toggle } from './view.js';
import {
    S, $q, root, saver, changed, openSheet, closeSheet, openBook, closeBook, openEntry, leaveEntry,
    renderBooks, renderEntries, removeEntries, entryNode, nextIndex, closeEditor, drawEditor,
} from './ui.js';
import { duplicateWorldInfoEntry, deleteWIOriginalDataValue, getFreeWorldEntryUid, loadWorldInfo, saveWorldInfo } from '../../../../world-info.js';

// ---------- 설정 ----------

export function settingsSheet() {
    const { openFromTab } = settings();
    openSheet('설정', `
        ${menuItem('global', 'fa-globe', '로어북 전역 설정', { note: '스캔 깊이, 토큰 한도, 재귀, 대소문자 구분' })}
        ${menuItem('tab', 'fa-book-atlas', '로어북 탭에서 바로 열기', { on: !!openFromTab, note: openFromTab ? '켜짐 · 위쪽 로어북 탭을 누르면 편집기가 열려요' : '꺼짐 · 위쪽 로어북 탭을 누르면 기본 화면이 열려요' })}
        ${menuItem('native', 'fa-sliders', '기본 로어북 화면 열기', { note: 'SillyTavern 의 원래 화면' })}`, async id => {
        if (id === 'global') return globalSheet();
        if (id === 'native') {
            if (await closeEditor()) openNative();
            return;
        }
        settings().openFromTab = !openFromTab;
        saveSettings();
        settingsSheet();
    });
}

/** ST 의 로어북 전역 설정. 모든 로어북과 '전역 설정 따름' 인 엔트리에 적용된다 */
export function globalSheet() {
    const control = f => {
        if (f.items) return `<select class="lbed-input" data-global-id="${f.id}" aria-label="${f.label}">${options(f.items, getGlobal(f.id))}</select>`;
        if (f.max === undefined) return toggle(`data-global-id="${f.id}"`, getGlobal(f.id), f.label);
        return `<input type="number" inputmode="numeric" class="lbed-input lbed-number" data-global-id="${f.id}" min="${f.min}" max="${f.max}" value="${getGlobal(f.id)}" aria-label="${f.label}">`;
    };
    openSheet('로어북 전역 설정', `
        <p class="lbed-note">모든 로어북에 적용돼요. 엔트리에서 따로 정한 값이 있으면 그 값이 먼저예요.</p>
        <div class="lbed-globals">${GLOBAL_FIELDS.map(f => f.title ? `<h4>${f.title}</h4>`
        : `<div class="lbed-check"><span>${f.label}${f.note ? `<small>${f.note}</small>` : ''}</span>${control(f)}</div>`).join('')}</div>`);
    const box = $q('.lbed-globals');
    box.addEventListener('change', event => {
        const el = event.target;
        const f = GLOBAL_FIELDS.find(x => x.id === el.dataset.globalId);
        if (!f) return;
        if (el.type === 'checkbox') setGlobalValue(f.id, el.checked);
        else if (f.items) setGlobalValue(f.id, el.value);
        else if (el.value.trim() !== '') setGlobalValue(f.id, Math.min(f.max, Math.max(f.min, Math.round(Number(el.value)))));
        // ST 가 다른 칸까지 바꾸기도 하므로(최소 발동 수 ↔ 최대 재귀 단계) 전부 실제 값으로 맞춘다
        for (const other of box.querySelectorAll('[data-global-id]')) {
            const value = getGlobal(other.dataset.globalId);
            if (other.type === 'checkbox') other.checked = value;
            else other.value = value;
        }
        drawEditor();
    });
}

// ---------- 로어북 메뉴 ----------

// 목록의 ⋮ 에서 부른 작업(fromList)은 끝나도 목록에 그대로 머문다
const MANAGE = {
    async rename(name, fromList) {
        const renamed = await renameBook(name);
        if (!root || bookNames().includes(name)) return;
        saver.touched.delete(name);
        if (S.book !== name) renderBooks();
        else if (renamed && !(fromList && S.view === 'books')) {
            renderBooks();
            await openBook(renamed);
        } else closeBook();
    },
    async duplicate(name, fromList) {
        const copy = await duplicateBook(name);
        if (!root) return;
        renderBooks();
        if (!fromList) await openBook(copy);
        toastr.success(`'${esc(copy)}' 로어북을 만들었어요.`);
    },
    export: name => exportBooks([name]),
    delete: name => removeBooks([name]),
};

export function bookMenu(name, { fromList = false } = {}) {
    const chat = chatBook();
    const character = characterLink(name);
    openSheet(name, `
        <h4>연결</h4>
        ${menuItem('global', 'fa-globe', '전역', { on: isGlobal(name), note: '모든 채팅에서 사용' })}
        ${chat === null ? '' : menuItem('chat', 'fa-comments', '지금 채팅', { on: chat === name, note: chat && chat !== name ? `지금은 '${chat}' 연결됨. 누르면 바뀝니다` : '' })}
        ${character ? menuItem('character', 'fa-user', currentCharacter().name, { on: character.primary || character.extra, note: character.primary ? '카드의 기본 로어북. 캐릭터 화면에서 바꿀 수 있어요' : '추가 로어북으로 연결' }) : ''}
        <h4>관리</h4>
        ${menuItem('rename', 'fa-pen', '이름 바꾸기')}
        ${menuItem('duplicate', 'fa-copy', '복제')}
        ${menuItem('export', 'fa-file-export', '내보내기')}
        ${menuItem('delete', 'fa-trash-can', '삭제', { danger: true })}`, async id => {
        if (MANAGE[id]) {
            closeSheet();
            await saver.flush();
            if (saver.dirty) return void toastr.error('먼저 저장이 끝나야 해요. 다시 시도해 주세요.');
            return MANAGE[id](name, fromList);
        }
        if (id === 'global') setGlobal([name], !isGlobal(name));
        else if (id === 'chat') await setChatBook(chat === name ? '' : name);
        else if (character.primary) return;
        else setCharacterExtra(name, !character.extra);
        if (!root) return;
        renderBooks();
        bookMenu(name, { fromList });
    });
}

/** 여러 권 또는 한 권 삭제. 어딘가에 연결된 책은 이름과 연결된 곳을 보여 준다 */
export async function removeBooks(names) {
    const links = allLinks();
    const used = names.filter(n => links.has(n));
    const list = used.slice(0, 8).map(n => `<li>${esc(n)} <small>(${esc(links.get(n).slice(0, 3).join(', '))})</small></li>`).join('');
    const warning = used.length ? `<p>지금 연결된 책이 있어요.</p><ul class="justifyLeft">${list}${used.length > 8 ? `<li>외 ${used.length - 8}권</li>` : ''}</ul>` : '';
    const ok = await ctx().Popup.show.confirm(
        names.length === 1 ? `'${esc(names[0])}' 로어북을 삭제할까요?` : `로어북 ${names.length}권을 삭제할까요?`,
        `${warning}<p>되돌릴 수 없습니다.</p>`,
        { okButton: '삭제', cancelButton: '취소' });
    if (!ok || !root) return;
    await saver.flush();
    const failed = [];
    for (const name of names) {
        if (await deleteBook(name)) saver.touched.delete(name);
        else failed.push(name);
    }
    if (!root) return;
    S.pickBooks = null;
    if (S.book && !bookNames().includes(S.book)) closeBook();
    else renderBooks();
    if (failed.length) toastr.error(`${failed.length}권을 삭제하지 못했습니다.`);
    else toastr.success(`${names.length}권을 삭제했어요.`);
}

// ---------- 새 로어북 ----------

export function newBookSheet(name = '') {
    const character = currentCharacter();
    const chat = chatBook();
    const radio = (id, label, note = '') => `<label class="lbed-menu"><input type="radio" name="link" value="${id}" ${id ? '' : 'checked'}><span>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span></label>`;
    openSheet('새 로어북', `
        <form class="lbed-form">
            <label class="lbed-field"><span>이름</span><input type="text" class="lbed-input" name="book" value="${esc(name)}" autocomplete="off" enterkeyhint="done"></label>
            <p class="lbed-error" role="alert"></p>
            <h4>만든 뒤 연결할 곳</h4>
            ${radio('', '연결 안 함')}
            ${chat === null ? '' : radio('chat', '지금 채팅', chat ? `지금 연결된 '${chat}' 대신 연결` : '')}
            ${character ? radio('character', character.name, '추가 로어북으로 연결') : ''}
            ${radio('global', '전역', '모든 채팅에서 사용')}
            <div class="lbed-buttons">
                <label class="lbed-secondary">${icon('fa-file-import')}파일 가져오기<input type="file" accept=".json,.lorebook,.png" hidden></label>
                <button type="submit" class="lbed-primary">만들고 열기</button>
            </div>
        </form>`);
    const form = $q('.lbed-form');
    const input = form.elements.book;
    const error = form.querySelector('.lbed-error');
    input.focus();
    input.addEventListener('input', () => error.textContent = '');

    const finish = async book => {
        const to = form.elements.link.value;
        if (to === 'global') setGlobal([book], true);
        else if (to === 'chat') await setChatBook(book);
        else if (to === 'character') setCharacterExtra(book, true);
        if (!root) return;
        closeSheet();
        Object.assign(S, { q: '', filter: 'all', deep: false });
        $q('[data-act="book-search"]').value = '';
        renderBooks({ keepScroll: false });
        await openBook(book);
    };

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
            const checked = await checkNewName(input.value);
            if (checked.error) {
                error.textContent = checked.error;
                input.focus();
                return;
            }
            if (!await createBook(checked.name)) throw new Error(`만든 책이 목록에 없습니다: ${checked.name}`);
            await finish(checked.name);
        } catch (reason) {
            console.error('[Lorebook Editor] 로어북 만들기 실패', reason);
            toastr.error('로어북을 만들지 못했습니다.');
        } finally {
            submit.disabled = false;
        }
    });

    form.querySelector('[type="file"]').addEventListener('change', async event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        await saver.flush();
        const book = await importBook(file);
        if (!root) return;
        if (book) await finish(book);
        else renderBooks();
    });
}

// ---------- 엔트리 메뉴와 이동 ----------

export function entryMenu(uid, { fromList = false } = {}) {
    openSheet(titleOf(S.data.entries[uid]), `
        ${menuItem('duplicate', 'fa-copy', '복제')}
        ${menuItem('move', 'fa-right-left', '다른 로어북으로 이동·복사')}
        ${menuItem('delete', 'fa-trash-can', '삭제', { danger: true })}`, id => {
        closeSheet();
        if (id === 'move') return moveSheet([uid]);
        if (id === 'delete') return removeEntries([uid]);
        const index = nextIndex(S.data);
        const copy = duplicateWorldInfoEntry(S.data, uid);
        if (!copy) return;
        copy.displayIndex = index;
        if (copy.comment) copy.comment += ' (복사본)';
        changed();
        renderEntries();
        if (fromList) entryNode(copy.uid)?.scrollIntoView({ block: 'center' });
        else openEntry(copy.uid);
    });
}

// 캐릭터가 수백 명이어도 사진을 한꺼번에 받지 않게, 이만큼씩만 그리고 스크롤하면 잇는다
const PICK_PAGE = 30;

/** 엔트리를 쓸 캐릭터·태그 고르기. 이름이 같은 카드는 사진·파일 이름·제작자·태그로 구분한다 */
export function filterSheet(getFilter, flip) {
    const people = filterPeople();
    const now = currentCharacter()?.avatar;
    const picked = key => !!getFilter()?.[key.startsWith('c:') ? 'names' : 'tags']?.includes(key.slice(2));
    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
    const tags = (ctx().tags ?? []).map(tag => ({ id: tag.id, name: tag.name, users: people.filter(p => p.tagIds.includes(tag.id)) }));
    // 지금 캐릭터와 이미 고른 것을 위로. 순서는 열 때 한 번만 정해, 누를 때마다 줄이 움직이지 않게 한다
    const lists = {
        c: people.map(p => ({ ...p, key: `c:${p.id}`, here: p.image === now })).sort((a, b) => b.here - a.here || picked(b.key) - picked(a.key) || byName(a, b)),
        t: tags.map(t => ({ ...t, key: `t:${t.id}` })).sort((a, b) => picked(b.key) - picked(a.key) || b.users.length - a.users.length || byName(a, b)),
    };
    let kind = 'c';
    let query = '';

    const row = (key, lead, title, note) => `<button type="button" class="lbed-menu" data-menu="${esc(key)}" aria-pressed="${picked(key)}">${lead}<span>${title}<small>${note}</small></span>${picked(key) ? icon('fa-check') : ''}</button>`;
    const rows = {
        c: p => row(p.key, avatar(p.image), `${mark(p.name, query)}${p.here ? ' <em class="lbed-tag">지금 캐릭터</em>' : ''}${p.twin ? ' <em class="lbed-tag">같은 이름 있음</em>' : ''}`,
            [mark(p.id, query), p.creator && mark(p.creator, query), p.version && `v${esc(p.version.replace(/^v/i, ''))}`, ...p.tags.slice(0, 3).map(t => mark(`#${t}`, query))].filter(Boolean).join(' · ')),
        t: t => row(t.key, icon('fa-hashtag'), mark(t.name, query),
            t.users.length ? `${t.users.length}명 · ${esc(t.users.slice(0, 3).map(p => p.name).join(', '))}${t.users.length > 3 ? ' …' : ''}` : '붙은 캐릭터 없음'),
    };
    const words = { c: p => [p.name, p.id, p.creator, ...p.tags.map(t => `#${t}`)], t: t => [t.name] };

    let found = [];
    let shown = 0;
    const more = () => {
        $q('.lbed-pick').insertAdjacentHTML('beforeend', found.slice(shown, shown + PICK_PAGE).map(rows[kind]).join(''));
        shown += PICK_PAGE;
    };
    const draw = () => {
        const wanted = query.toLowerCase();
        found = lists[kind].filter(item => words[kind](item).some(w => String(w).toLowerCase().includes(wanted)));
        shown = 0;
        $q('.lbed-pick').innerHTML = found.length ? '' : `<p class="lbed-note">맞는 ${kind === 'c' ? '캐릭터가' : '태그가'} 없어요.</p>`;
        $q('.lbed-sheet-body').scrollTop = 0;
        more();
    };
    const radio = (id, label) => `<label><input type="radio" name="lbed-kind" value="${id}" ${id === kind ? 'checked' : ''}><span>${label}</span></label>`;

    openSheet('캐릭터·태그 고르기', `
        <div class="lbed-pick-head">
            <div class="lbed-segment">${radio('c', `캐릭터 ${people.length}`)}${radio('t', `태그 ${tags.length}`)}</div>
            <input type="search" class="lbed-input" placeholder="이름·파일 이름·제작자·#태그 검색" aria-label="캐릭터나 태그 검색" autocomplete="off" enterkeyhint="search">
        </div>
        <div class="lbed-targets lbed-pick"></div>`, key => {
        flip(key);
        // 누른 줄만 바꾼다. 목록을 다시 그리면 사진이 깜빡이고 스크롤이 튄다
        const item = lists[key[0]].find(x => x.key === key);
        const old = [...$q('.lbed-pick').children].find(el => el.dataset.menu === key);
        if (old) old.outerHTML = rows[key[0]](item);
    });
    draw();
    const body = $q('.lbed-sheet-body');
    body.addEventListener('scroll', () => {
        if (shown < found.length && body.scrollTop + body.clientHeight > body.scrollHeight - 400) more();
    }, { passive: true });
    const search = $q('.lbed-pick-head [type="search"]');
    search.addEventListener('input', () => {
        query = search.value.trim();
        draw();
    });
    $q('.lbed-pick-head .lbed-segment').addEventListener('change', event => {
        kind = event.target.value;
        search.placeholder = kind === 'c' ? '이름·파일 이름·제작자·#태그 검색' : '태그 이름 검색';
        draw();
    });
}

export function moveSheet(uids) {
    const targets = bookNames().filter(n => n !== S.book);
    if (!targets.length) return void toastr.info('옮길 다른 로어북이 없어요.');
    const active = activeLinks();
    const { recent } = settings();
    targets.sort((a, b) => active.has(b) - active.has(a) || (recent[b] ?? 0) - (recent[a] ?? 0) || a.localeCompare(b, undefined, { numeric: true }));
    const list = query => targets.filter(n => n.toLowerCase().includes(query.trim().toLowerCase()))
        .map(n => menuItem(n, active.has(n) ? 'fa-book-open' : 'fa-book', n)).join('') || '<p class="lbed-note">맞는 로어북이 없어요.</p>';
    openSheet(`엔트리 ${uids.length}개 보내기`, `
        <div class="lbed-segment"><label><input type="radio" name="lbed-mode" value="move" checked><span>이동</span></label><label><input type="radio" name="lbed-mode" value="copy"><span>복사</span></label></div>
        <input type="search" class="lbed-input" placeholder="받을 로어북 검색" aria-label="받을 로어북 검색">
        <div class="lbed-targets">${list('')}</div>`, async target => {
        const copyOnly = $q('[name="lbed-mode"]:checked').value === 'copy';
        closeSheet();
        await moveEntries(uids, target, copyOnly);
    });
    $q('.lbed-sheet [type="search"]').addEventListener('input', event => $q('.lbed-targets').innerHTML = list(event.target.value));
}

async function moveEntries(uids, target, copyOnly) {
    const data = await loadWorldInfo(target);
    if (!data?.entries) return void toastr.error('받을 로어북을 읽지 못했습니다.');
    let index = nextIndex(data);
    for (const uid of uids) {
        const entry = structuredClone(S.data.entries[uid]);
        entry.uid = getFreeWorldEntryUid(data);
        entry.displayIndex = index++;
        data.entries[entry.uid] = entry;
    }
    // 받는 책이 먼저 저장된 다음에만 원래 책에서 뺀다
    await saveWorldInfo(target, data, true);
    saver.touched.add(target);
    if (!root) return;
    if (!copyOnly) {
        for (const uid of uids) {
            delete S.data.entries[uid];
            deleteWIOriginalDataValue(S.data, uid);
        }
        if (uids.includes(S.uid)) leaveEntry();
        changed();
        await saver.flush();
        if (!root) return;
    }
    S.pickEntries = null;
    renderEntries();
    renderBooks();
    toastr.success(`엔트리 ${uids.length}개를 '${esc(target)}' 로어북으로 ${copyOnly ? '복사' : '이동'}했어요.`);
}
